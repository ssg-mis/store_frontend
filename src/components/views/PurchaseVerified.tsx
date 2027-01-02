import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ClipboardCheck } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import Heading from '../element/Heading';
import ReceiveItems from './ReceiveItems';
import { useAuth } from '@/context/AuthContext';
import { useSheets } from '@/context/SheetsContext';
import { deleteReceiveDraft, fetchReceiveDrafts, submitReceiveDraft, type ReceiveDraft, type ReceiveDraftLine } from '@/lib/fetchers';
import { formatDate } from '@/lib/utils';

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const lineValue = (l: ReceiveDraftLine) => Number(l.rate || l.poRate || 0) * (Number(l.quantity) || 0);
// Every one of these has to be ticked on every item before the draft can be submitted.
const CHECKS = ['make', 'poRate', 'rate', 'quantity', 'value'] as const;
type CheckKey = (typeof CHECKS)[number];
const total = (lines: ReceiveDraftLine[]) => lines.reduce((sum, l) => sum + lineValue(l), 0);

export default function PurchaseVerified() {
    const { user } = useAuth();
    const { updateIndentSheet, updateReceivedSheet, updateRelatedSheets } = useSheets();
    const canVerify = !!(user as any)?.purchaseCheck || (user as any)?.role === 'ADMIN';

    const [drafts, setDrafts] = useState<ReceiveDraft[]>([]);
    const [loading, setLoading] = useState(true);
    const [open, setOpen] = useState<ReceiveDraft | null>(null);
    const [lines, setLines] = useState<ReceiveDraftLine[]>([]);
    const [verified, setVerified] = useState(false);
    const [saving, setSaving] = useState(false);
    const [ticks, setTicks] = useState<Record<string, boolean>>({});
    const [search, setSearch] = useState('');

    const draftedIndentIds = useMemo(() => new Set(drafts.flatMap((d) => d.payload.lines.map((l) => l.indentId))), [drafts]);

    const load = () => {
        setLoading(true);
        return fetchReceiveDrafts()
            .then(setDrafts)
            .catch((e) => toast.error(e.message))
            .finally(() => setLoading(false));
    };
    useEffect(() => { load(); }, []);

    const openDraft = (draft: ReceiveDraft) => {
        setOpen(draft);
        setLines(draft.payload.lines);
        setVerified(false);
        setTicks({});
    };

    // A changed rate or qty has to be checked again, along with its value.
    const change = (indentId: number, patch: Partial<ReceiveDraftLine>) => {
        setLines((prev) => prev.map((l) => (l.indentId === indentId ? { ...l, ...patch } : l)));
        const stale: CheckKey[] = [];
        if ('rate' in patch) stale.push('rate', 'value');
        if ('quantity' in patch) stale.push('quantity', 'value');
        if (stale.length) setTicks((prev) => ({ ...prev, ...Object.fromEntries(stale.map((k) => [`${indentId}:${k}`, false])) }));
    };

    const allTicked = lines.every((l) => CHECKS.every((k) => ticks[`${l.indentId}:${k}`]));
    const tick = (l: ReceiveDraftLine, key: CheckKey, label: string) => (
        <input type="checkbox" className="size-4 shrink-0 cursor-pointer disabled:cursor-default" disabled={!canVerify}
            aria-label={`${label} checked for ${l.product}`} checked={!!ticks[`${l.indentId}:${key}`]}
            onChange={(e) => setTicks((prev) => ({ ...prev, [`${l.indentId}:${key}`]: e.target.checked }))} />
    );

    async function submit() {
        if (!open) return;
        setSaving(true);
        try {
            await submitReceiveDraft(open.id, lines.map(({ indentId, quantity, rate, purchaseRemark, varianceReason }) => ({ indentId, quantity, rate, purchaseRemark, varianceReason })));
            toast.success('Items received successfully');
            updateIndentSheet();
            updateReceivedSheet();
            updateRelatedSheets();
            setOpen(null);
            await load();
        } catch (e: any) {
            toast.error(e.message);
        } finally {
            setSaving(false);
        }
    }

    async function remove(draft: ReceiveDraft) {
        if (!window.confirm(`Delete the draft of PO ${draft.poNumber}? The items will have to be received again.`)) return;
        try {
            await deleteReceiveDraft(draft.id);
            toast.success('Draft deleted');
            setOpen(null);
            await load();
        } catch (e: any) {
            toast.error(e.message);
        }
    }

    if (open) {
        const { header } = open.payload;
        const hasWeight = lines.some((l) => l.actualReceivedWeight != null);
        return (
            <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                    <Button variant="outline" size="sm" onClick={() => setOpen(null)}>← Back</Button>
                    <span className="font-mono text-xs font-semibold text-primary">{open.poNumber}</span>
                </div>

                <div className="flex flex-wrap gap-x-8 gap-y-2 rounded-lg border p-4 text-sm">
                    <span>Vendor: <b>{open.vendor}</b></span>
                    <span>Receive type: <b>{header.receiveType === 'Full' ? 'Fully' : 'Partially'}</b></span>
                    <span>Bill status: <b>{header.billStatus}</b></span>
                    {header.billNumber && <span>Bill no: <b>{header.billNumber}</b></span>}
                    {!!header.billAmount && <span>Bill amount: <b>{money(header.billAmount)}</b></span>}
                    {header.photoOfProduct && <a className="font-semibold text-primary underline" href={header.photoOfProduct} target="_blank" rel="noreferrer">Item photo</a>}
                    {header.photoOfBill && <a className="font-semibold text-primary underline" href={header.photoOfBill} target="_blank" rel="noreferrer">Bill photo</a>}
                </div>

                <div className="overflow-hidden rounded-lg border shadow-sm">
                    <div className="border-b bg-muted px-4 py-2 text-sm font-semibold">Purchase Verified</div>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Item</TableHead>
                                <TableHead>Make</TableHead>
                                <TableHead className="text-right">PO Rate</TableHead>
                                <TableHead className="text-right">Receiving Rate</TableHead>
                                <TableHead className="text-right">Receive Qty</TableHead>
                                <TableHead className="text-right">Value</TableHead>
                                {hasWeight && <TableHead>Weight (kg) / Variance Reason</TableHead>}
                                <TableHead className="min-w-[220px]">Remark</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {lines.map((l) => (
                                <TableRow key={l.indentId}>
                                    <TableCell className="max-w-[320px] whitespace-normal font-medium">
                                        {l.product}
                                        {l.remark && <p className="text-[11px] font-normal text-muted-foreground">Store: {l.remark}</p>}
                                        {(l.purchaseReturn > 0 || l.damagedQuantity > 0) && <p className="text-[11px] font-normal text-orange-600">Return {l.purchaseReturn} · Damaged {l.damagedQuantity}</p>}
                                    </TableCell>
                                    <TableCell><div className="flex items-center gap-2">{l.make || '—'}{tick(l, 'make', 'Make')}</div></TableCell>
                                    <TableCell><div className="flex items-center justify-end gap-2 tabular-nums">{l.poRate ? money(l.poRate) : '—'}{tick(l, 'poRate', 'PO rate')}</div></TableCell>
                                    <TableCell>
                                        <div className="flex items-center justify-end gap-2">
                                        <Input type="number" step="any" min={0} disabled={!canVerify}
                                            className={`h-8 w-32 text-right ${l.poRate && Number(l.rate) !== l.poRate ? 'border-amber-400 font-bold text-amber-600' : ''}`}
                                            value={l.rate} onChange={(e) => change(l.indentId, { rate: e.target.value })} />
                                        {tick(l, 'rate', 'Receiving rate')}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex items-center justify-end gap-2">
                                        <Input type="number" step="any" min={0} disabled={!canVerify} className="h-8 w-24 text-right"
                                            value={l.quantity} onChange={(e) => change(l.indentId, { quantity: Number(e.target.value) || 0 })} />
                                        {tick(l, 'quantity', 'Receive qty')}
                                        </div>
                                    </TableCell>
                                    <TableCell><div className="flex items-center justify-end gap-2 tabular-nums">{money(lineValue(l))}{tick(l, 'value', 'Value')}</div></TableCell>
                                    {hasWeight && (
                                        <TableCell>
                                            {l.actualReceivedWeight != null ? (
                                                <div className="flex items-center gap-2">
                                                    <span className="tabular-nums">{l.actualReceivedWeight}</span>
                                                    <Input className="h-8 min-w-[160px] text-xs" disabled={!canVerify} placeholder="Variance reason" value={l.varianceReason || ''} onChange={(e) => change(l.indentId, { varianceReason: e.target.value })} />
                                                </div>
                                            ) : '—'}
                                        </TableCell>
                                    )}
                                    <TableCell>
                                        <Input className="h-8 text-xs" placeholder="Remark (optional)" disabled={!canVerify} value={l.purchaseRemark} onChange={(e) => change(l.indentId, { purchaseRemark: e.target.value })} />
                                    </TableCell>
                                </TableRow>
                            ))}
                            <TableRow className="bg-muted/30 font-semibold">
                                <TableCell colSpan={5}>Items Total</TableCell>
                                <TableCell className="text-right tabular-nums">{money(total(lines))}</TableCell>
                                <TableCell colSpan={hasWeight ? 2 : 1} />
                            </TableRow>
                        </TableBody>
                    </Table>
                    <div className="space-y-2 p-4">
                        <label className={`flex items-center gap-2 text-sm font-semibold ${canVerify && allTicked ? 'cursor-pointer' : 'opacity-60'}`}>
                            <input type="checkbox" className="size-4" disabled={!canVerify || !allTicked} checked={verified && allTicked} onChange={(e) => setVerified(e.target.checked)} />
                            Purchase Verified
                        </label>
                        {!canVerify && <p className="text-xs text-muted-foreground">Only the Purchase department can verify and submit this draft.</p>}
                        {canVerify && !allTicked && <p className="text-xs text-amber-700">Tick every checkbox on every item to enable Purchase Verified.</p>}
                    </div>
                </div>

                <div className="flex justify-between gap-2">
                    <Button variant="ghost" className="text-red-600" disabled={saving} onClick={() => remove(open)}>Delete Draft</Button>
                    <Button disabled={!canVerify || !allTicked || !verified || saving} onClick={submit}>{saving ? 'Processing...' : 'Submit & Process'}</Button>
                </div>
            </div>
        );
    }

    const indentNos = (d: ReceiveDraft) => [...new Set(d.payload.lines.map((l) => l.indentNumber))].join(', ');
    const term = search.trim().toLowerCase();
    const shown = drafts.filter((d) => !term || `${indentNos(d)} ${d.poNumber} ${d.vendor}`.toLowerCase().includes(term));

    return (
        <div className="space-y-4">
            <Heading heading="Purchase Verified" subtext="Store In the items first, then verify the entry below. Stock is updated when you submit.">
                <ClipboardCheck size={50} className="text-primary" />
            </Heading>
            <h3 className="text-sm font-semibold">1. Store In</h3>
            <ReceiveItems embedded onDraftSaved={load} draftedIndentIds={draftedIndentIds} />
            <h3 className="border-t pt-4 text-sm font-semibold">2. Purchase Verification</h3>
            <Input className="h-8 max-w-xs text-xs" placeholder="Search indent, PO or vendor..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="overflow-x-auto rounded-lg border">
                <Table>
                    <TableHeader className="bg-muted/40">
                        <TableRow>
                            <TableHead>Action</TableHead>
                            <TableHead>Indent No</TableHead>
                            <TableHead>PO Number</TableHead>
                            <TableHead>Vendor</TableHead>
                            <TableHead>Firm</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead className="text-right">Items</TableHead>
                            <TableHead className="text-right">Value</TableHead>
                            <TableHead>Stock In By</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {loading || shown.length === 0 ? (
                            <TableRow><TableCell colSpan={9} className="h-32 text-center text-muted-foreground">{loading ? 'Loading…' : 'No drafts waiting for verification'}</TableCell></TableRow>
                        ) : shown.map((d) => (
                            <TableRow key={d.id}>
                                <TableCell><Button size="sm" variant="outline" data-view-only-allow="true" onClick={() => openDraft(d)}>Open</Button></TableCell>
                                <TableCell className="text-xs">{indentNos(d)}</TableCell>
                                <TableCell className="font-mono text-xs">{d.poNumber}</TableCell>
                                <TableCell>{d.vendor}</TableCell>
                                <TableCell>{d.payload.header.firm || '—'}</TableCell>
                                <TableCell>{formatDate(new Date(d.createdAt))}</TableCell>
                                <TableCell className="text-right">{d.payload.lines.length}</TableCell>
                                <TableCell className="text-right tabular-nums">{money(total(d.payload.lines))}</TableCell>
                                <TableCell>{d.createdBy || '—'}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}
