import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BadgeCheck, Eye } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { purchaseVerifyApi } from '@/lib/fetchers';
import { smartMatch } from '@/lib/smartSearch';

export interface PurchaseCheckRow {
    id: number;
    poNumber: string;
    poPdf: string;
    vendor: string;
    firm: string;
    grnNumber: string;
    product: string;
    make: string;
    uom: string;
    poQty: number;
    poRate: number | null;
    receivedRate: number | null;
    receivedQty: number;
    purchaseReturn: number;
    damagedQty: number;
    receivedDate: string;
    billStatus: string;
    billNumber: string;
    billAmount: number;
    typeOfBill: string;
    paymentType: string;
    discountAmount: number;
    advanceAmount: number;
    receiveType: string;
    remark: string;
    purchaseVerified: boolean;
    purchaseVerifiedBy: string;
    purchaseVerifiedAt: string;
    purchaseRemark: string;
}

interface PoGroup {
    key: string;
    poNumber: string;
    poPdf: string;
    vendor: string;
    firm: string;
    rows: PurchaseCheckRow[];
    verified: boolean;
}

const money = (n: number | null | undefined) =>
    n === null || n === undefined ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const Field = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div className="space-y-0.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">{label}</p>
        <p className="text-sm font-semibold text-slate-800 break-words">{value || '—'}</p>
    </div>
);

export default function PurchaseCheckTab({ rows, loading, canVerify, onSaved }: {
    rows: PurchaseCheckRow[]; loading: boolean; canVerify: boolean; onSaved: () => void;
}) {
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState<'pending' | 'verified' | 'all'>('pending');
    const [openKey, setOpenKey] = useState<string | null>(null);
    const [remark, setRemark] = useState('');
    const [saving, setSaving] = useState(false);

    const groups = useMemo<PoGroup[]>(() => {
        const map = new Map<string, PoGroup>();
        rows.forEach((r) => {
            const key = r.poNumber;
            if (!map.has(key)) map.set(key, { key, poNumber: r.poNumber, poPdf: r.poPdf, vendor: r.vendor, firm: r.firm, rows: [], verified: true });
            const g = map.get(key)!;
            g.rows.push(r);
            if (!g.poPdf && r.poPdf) g.poPdf = r.poPdf;
            if (!r.purchaseVerified) g.verified = false;
        });
        return Array.from(map.values());
    }, [rows]);

    const visible = groups.filter((g) => {
        if (status === 'pending' && g.verified) return false;
        if (status === 'verified' && !g.verified) return false;
        return smartMatch([g.poNumber, g.vendor, g.firm, ...g.rows.flatMap((r) => [r.product, r.billNumber, r.grnNumber])], search);
    });

    const active = groups.find((g) => g.key === openKey) || null;
    const first = active?.rows[0];

    const open = (g: PoGroup) => {
        setOpenKey(g.key);
        setRemark(g.rows.find((r) => r.purchaseRemark)?.purchaseRemark || '');
    };

    const submit = async (verified: boolean) => {
        if (!active) return;
        setSaving(true);
        try {
            await purchaseVerifyApi({ ids: active.rows.map((r) => r.id), remark, verified });
            toast.success(verified ? 'Marked as Purchase Verified' : 'Purchase verification removed');
            setOpenKey(null);
            onSaved();
        } catch (e: any) {
            toast.error(e.message || 'Failed to save');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <Input placeholder="Search PO, vendor, product, bill..." className="h-7 text-xs w-[240px]" value={search} onChange={(e) => setSearch(e.target.value)} />
                <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
                    <SelectTrigger className="h-7 w-[150px] text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="pending">Pending Verification</SelectItem>
                        <SelectItem value="verified">Purchase Verified</SelectItem>
                        <SelectItem value="all">All</SelectItem>
                    </SelectContent>
                </Select>
            </div>

            {loading ? (
                <div className="space-y-2">{[...Array(5)].map((_, i) => <div key={i} className="h-10 bg-muted animate-pulse rounded" />)}</div>
            ) : visible.length === 0 ? (
                <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">No records found</div>
            ) : (
                <div className="rounded-md border">
                    <Table containerClassName="max-h-[70dvh] overflow-auto overscroll-contain" className="min-w-[900px]">
                        <TableHeader>
                            <TableRow>
                                <TableHead className="sticky left-0 z-30 bg-muted">Action</TableHead>
                                <TableHead>PO Number</TableHead>
                                <TableHead>Vendor</TableHead>
                                <TableHead>Firm</TableHead>
                                <TableHead>Items</TableHead>
                                <TableHead>Bill No</TableHead>
                                <TableHead className="text-right">Bill Amount</TableHead>
                                <TableHead>Status</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.map((g) => (
                                <TableRow key={g.key}>
                                    <TableCell className="sticky left-0 z-20 bg-background">
                                        <Button size="sm" variant={g.verified || !canVerify ? 'outline' : 'default'} className="h-7 text-xs gap-1" onClick={() => open(g)}>
                                            <Eye size={12} /> {g.verified || !canVerify ? 'View' : 'Verify'}
                                        </Button>
                                    </TableCell>
                                    <TableCell className="text-xs sm:text-sm whitespace-nowrap">{g.poNumber}</TableCell>
                                    <TableCell className="text-xs sm:text-sm">{g.vendor}</TableCell>
                                    <TableCell className="text-xs sm:text-sm">{g.firm}</TableCell>
                                    <TableCell className="text-xs sm:text-sm">{g.rows.length}</TableCell>
                                    <TableCell className="text-xs sm:text-sm">{Array.from(new Set(g.rows.map((r) => r.billNumber).filter(Boolean))).join(', ') || '—'}</TableCell>
                                    <TableCell className="text-xs sm:text-sm text-right tabular-nums">
                                        {money(Array.from(new Map(g.rows.map((r) => [r.billNumber + r.receivedDate, r.billAmount])).values()).reduce((a, b) => a + (Number(b) || 0), 0))}
                                    </TableCell>
                                    <TableCell>
                                        {g.verified ? (
                                            <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700"><BadgeCheck size={12} /> Purchase Verified</span>
                                        ) : (
                                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Pending Verification</span>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}

            {/* Same double-screen layout as receiving: PO copy on the left, received data on the right */}
            <Dialog open={!!active} onOpenChange={(o) => !o && setOpenKey(null)}>
                <DialogContent className="w-full max-w-[95vw] lg:max-w-[min(95vw,84rem)] max-h-[90dvh] overflow-y-auto">
                    {active && first && (
                        <div className="grid items-start gap-4 lg:grid-cols-2">
                            <div className="rounded-lg border shadow-sm overflow-hidden">
                                <div className="bg-muted px-4 py-2 border-b flex items-center justify-between">
                                    <h3 className="text-sm font-semibold">PO Details</h3>
                                    <span className="text-xs font-mono font-semibold text-primary">{active.poNumber}</span>
                                </div>
                                <div className="grid grid-cols-2 gap-3 p-4">
                                    <Field label="Vendor" value={active.vendor} />
                                    <Field label="Firm" value={active.firm} />
                                </div>
                                <Table>
                                    <TableHeader>
                                        <TableRow className="bg-muted/20">
                                            <TableHead className="text-xs">Item</TableHead>
                                            <TableHead className="text-xs text-right">PO Qty</TableHead>
                                            <TableHead className="text-xs text-right">Rate</TableHead>
                                            <TableHead className="text-xs text-right">Amount</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {active.rows.map((r) => (
                                            <TableRow key={r.id}>
                                                <TableCell className="text-xs font-medium">{r.product}</TableCell>
                                                <TableCell className="text-xs text-right whitespace-nowrap">{r.poQty} {r.uom}</TableCell>
                                                <TableCell className="text-xs text-right tabular-nums">{money(r.poRate)}</TableCell>
                                                <TableCell className="text-xs text-right tabular-nums">{r.poRate != null ? money(r.poRate * r.poQty) : '—'}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                                {active.poPdf && (
                                    <div className="p-3 border-t">
                                        <a href={active.poPdf} target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-700 hover:underline">View PO Copy</a>
                                    </div>
                                )}
                            </div>
                            <div className="min-w-0 space-y-4">
                                <DialogHeader className="space-y-1">
                                    <DialogTitle>Purchase Verified</DialogTitle>
                                    <DialogDescription>
                                        Check the received data against PO <span className="font-medium text-primary">{active.poNumber}</span>
                                    </DialogDescription>
                                </DialogHeader>

                                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 rounded-xl border border-blue-100/60 bg-[#f0f7ff]/50 p-4">
                                    <Field label="Vendor" value={active.vendor} />
                                    <Field label="Firm" value={active.firm} />
                                    <Field label="GRN" value={Array.from(new Set(active.rows.map((r) => r.grnNumber).filter(Boolean))).join(', ')} />
                                    <Field label="Received On" value={first.receivedDate} />
                                    <Field label="Bill Status" value={first.billStatus} />
                                    <Field label="Bill Number" value={first.billNumber} />
                                    <Field label="Bill Amount" value={money(first.billAmount)} />
                                    <Field label="Type of Bill" value={first.typeOfBill} />
                                    <Field label="Payment Type" value={first.paymentType} />
                                    <Field label="Discount" value={money(first.discountAmount)} />
                                    <Field label="Advance" value={money(first.advanceAmount)} />
                                    <Field label="Receive Type" value={first.receiveType === 'Full' ? 'Fully' : first.receiveType === 'Partial' ? 'Partially' : ''} />
                                </div>

                                <div className="rounded-md border overflow-x-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow className="bg-muted/20">
                                                <TableHead className="text-xs">Product</TableHead>
                                                <TableHead className="text-xs text-right">PO Qty</TableHead>
                                                <TableHead className="text-xs text-right">PO Rate</TableHead>
                                                <TableHead className="text-xs text-right">Received Rate</TableHead>
                                                <TableHead className="text-xs text-right">Received</TableHead>
                                                <TableHead className="text-xs text-right text-orange-600">Return</TableHead>
                                                <TableHead className="text-xs text-right">Damaged</TableHead>
                                                <TableHead className="text-xs text-right">Item Value</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {active.rows.map((r) => {
                                                const rate = r.receivedRate ?? r.poRate;
                                                const differs = r.receivedRate != null && r.poRate != null && Number(r.receivedRate) !== Number(r.poRate);
                                                return (
                                                    <TableRow key={r.id}>
                                                        <TableCell className="text-xs font-medium">{r.product}{r.make && <span className="block text-[10px] text-muted-foreground">Make: {r.make}</span>}</TableCell>
                                                        <TableCell className="text-xs text-right">{r.poQty} {r.uom}</TableCell>
                                                        <TableCell className="text-xs text-right tabular-nums">{money(r.poRate)}</TableCell>
                                                        <TableCell className={`text-xs text-right tabular-nums ${differs ? 'font-bold text-amber-600' : ''}`}>{money(rate)}</TableCell>
                                                        <TableCell className="text-xs text-right font-semibold text-green-700">{r.receivedQty}</TableCell>
                                                        <TableCell className="text-xs text-right text-orange-600">{r.purchaseReturn}</TableCell>
                                                        <TableCell className="text-xs text-right">{r.damagedQty}</TableCell>
                                                        <TableCell className="text-xs text-right tabular-nums">{rate != null ? money(rate * r.receivedQty) : '—'}</TableCell>
                                                    </TableRow>
                                                );
                                            })}
                                        </TableBody>
                                    </Table>
                                </div>
                                {first.remark && <p className="text-xs text-muted-foreground">Store remark: <span className="text-foreground">{first.remark}</span></p>}

                                {active.verified && (
                                    <p className="flex items-center gap-1.5 rounded-md bg-green-50 px-3 py-2 text-xs font-semibold text-green-700">
                                        <BadgeCheck size={14} /> Purchase Verified{first.purchaseVerifiedBy ? ` by ${first.purchaseVerifiedBy}` : ''}
                                        {first.purchaseVerifiedAt ? ` on ${new Date(first.purchaseVerifiedAt).toLocaleString('en-IN')}` : ''}
                                    </p>
                                )}

                                <div className="space-y-1">
                                    <p className="text-xs font-semibold">Purchase Remark</p>
                                    <Textarea rows={2} disabled={!canVerify} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Optional remark (e.g. rate difference accepted)" />
                                </div>

                                <div className="flex justify-end gap-2 pb-2">
                                    <Button type="button" variant="outline" onClick={() => setOpenKey(null)}>Close</Button>
                                    {canVerify && (active.verified ? (
                                        <Button type="button" variant="outline" disabled={saving} onClick={() => submit(false)}>Remove Verification</Button>
                                    ) : (
                                        <Button type="button" disabled={saving} onClick={() => submit(true)} className="gap-1">
                                            <BadgeCheck size={16} /> {saving ? 'Saving...' : 'Mark Purchase Verified'}
                                        </Button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
