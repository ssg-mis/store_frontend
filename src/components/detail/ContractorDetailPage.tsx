import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, Printer } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../ui/table';
import { toast } from 'sonner';
import { fetchContractorDetail, postToSheet } from '@/lib/fetchers';
import { EditableCell } from '../views/ContractorLoan';
import { IndentLink, ProductLink } from '../element/EntityLinks';
import { Badge, DetailPage, Section, Stat, dash, fmtDate, fmtMoney, fmtQty, useDetail } from './DetailKit';
import UomText from '../element/UomText';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayKey = (v?: string | null) => (v ? ymd(new Date(v)) : '');

export default function ContractorDetailPage() {
    const { contractorName = '' } = useParams();
    const [reloadKey, setReloadKey] = useState(0);
    const { data, loading, error } = useDetail<any>(() => fetchContractorDetail(contractorName), [contractorName, reloadKey]);
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [dir, setDir] = useState<'ALL' | 'OUT' | 'IN'>('OUT');

    const setRange = (a: Date | null, b: Date | null) => { setFrom(a ? ymd(a) : ''); setTo(b ? ymd(b) : ''); };
    const preset = (k: 'all' | 'month' | 'last' | 'fy') => {
        const n = new Date();
        if (k === 'all') return setRange(null, null);
        if (k === 'month') return setRange(new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 0));
        if (k === 'last') return setRange(new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0));
        const y = n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1; // Indian FY: Apr - Mar
        return setRange(new Date(y, 3, 1), new Date(y + 1, 2, 31));
    };
    const filtered = !!(from || to);

    const saveRate = async (id: number, raw: string): Promise<boolean> => {
        if (raw !== '' && (isNaN(Number(raw)) || Number(raw) < 0)) {
            toast.error('Enter a valid rate');
            return false;
        }
        const res = await postToSheet([{ id, rate: raw === '' ? null : Number(raw) } as any], 'update', 'INDENT');
        if (!res.success) {
            toast.error('Failed to update rate');
            return false;
        }
        toast.success('Rate updated');
        setReloadKey((k) => k + 1);
        return true;
    };

    const view = useMemo(() => {
        if (!data) return null;
        const inRange = (v?: string | null) => { const k = dayKey(v); return !!k && (!from || k >= from) && (!to || k <= to); };
        // Opening balance = everything before the selected range, so balances stay correct when filtered.
        const entries = data.entries.filter((e: any) => inRange(e.date) && (dir === 'ALL' || e.direction === dir));
        const t = entries.reduce((a: any, e: any) => {
            if (e.direction === 'OUT') { a.outQty += e.quantity; a.outAmount += e.amount || 0; }
            else { a.inQty += e.quantity; a.inAmount += e.amount || 0; }
            return a;
        }, { outQty: 0, inQty: 0, outAmount: 0, inAmount: 0 });
        return { entries, ...t };
    }, [data, from, to, dir]);

    const exportCsv = () => {
        if (!data || !view) return;
        const head = ['Date', 'Indent No', 'Type', 'Issued By (Authorised)', 'Material', 'Make', 'Specifications', 'Qty', 'UOM', 'Rate', 'Amount', 'Firm', 'Department', 'Dept Head', 'Indenter', 'Area of Use', 'Balance After'];
        const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [head.map(q).join(',')].concat(
            view.entries.map((e: any) => [fmtDate(e.date), e.indentNumber, e.type, e.approvedBy, e.product, e.make, e.specifications, e.quantity, e.uom, e.rate ?? '', e.amount ?? '', e.firm, e.department, e.departmentHead, e.indenter, e.areaOfUse, e.runningBalance].map(q).join(','))
        );
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
        a.download = `contractor-ledger-${data.name}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    };

    return (
        <DetailPage
            kind="Contractor Ledger"
            title={data?.name || contractorName}
            loading={loading}
            error={error}
            subtitle={data && <span>{data.totals.entries} entries · {fmtDate(data.totals.firstDate)} – {fmtDate(data.totals.lastDate)}</span>}
            actions={data && (
                <>
                    <Button variant="outline" size="sm" className="gap-1" onClick={exportCsv}><Download className="h-4 w-4" /> CSV</Button>
                    <Button variant="outline" size="sm" className="gap-1" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</Button>
                </>
            )}
        >
            {data && view && (
                <>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
                        <Stat label="Entries" value={data.totals.entries} />
                        <Stat label="Products" value={data.totals.products} />
                        <Stat label="Total Issued Amount" value={fmtMoney(data.totals.outAmount)} tone="amber" sub={`${fmtQty(data.totals.outQty)} qty issued`} />
                        <Stat label="Total Returned Amount" value={fmtMoney(data.totals.inAmount)} tone="green" sub={`${fmtQty(data.totals.inQty)} qty returned`} />
                        <Stat label="Outstanding Qty" value={fmtQty(data.totals.balanceQty)} tone={data.totals.balanceQty > 0 ? 'red' : 'green'} sub="issued − returned" />
                        <Stat label="Outstanding Value" value={fmtMoney(data.totals.balanceAmount)} tone={data.totals.balanceAmount > 0 ? 'red' : 'green'} sub="at entered rates" />
                        <Stat label="Last Activity" value={fmtDate(data.totals.lastDate)} />
                    </div>

                    <Section title={`Product-wise Balance (${data.products.length})`} flush>
                        <div className="max-h-[420px] overflow-auto">
                            <Table>
                                <TableHeader className="sticky top-0 bg-muted"><TableRow>
                                    <TableHead>Product</TableHead><TableHead>UOM</TableHead>
                                    <TableHead className="text-right">Issued</TableHead><TableHead className="text-right">Returned</TableHead>
                                    <TableHead className="text-right">Balance</TableHead><TableHead className="text-right">Last Rate</TableHead>
                                    <TableHead className="text-right">Balance Value</TableHead><TableHead>Last Activity</TableHead>
                                </TableRow></TableHeader>
                                <TableBody>
                                    {data.products.map((p: any) => (
                                        <TableRow key={`${p.product}|${p.uom}`}>
                                            <TableCell className="whitespace-normal"><ProductLink value={p.product} /></TableCell>
                                            <TableCell><UomText uom={p.uom} /></TableCell>
                                            <TableCell className="text-right tabular-nums">{fmtQty(p.outQty)}</TableCell>
                                            <TableCell className="text-right tabular-nums">{fmtQty(p.inQty)}</TableCell>
                                            <TableCell className="text-right tabular-nums"><Badge tone={p.balance > 0 ? 'red' : 'green'}>{fmtQty(p.balance)}</Badge></TableCell>
                                            <TableCell className="text-right tabular-nums">{fmtMoney(p.lastRate)}</TableCell>
                                            <TableCell className="text-right tabular-nums">{p.lastRate == null ? '—' : fmtMoney(p.balance * p.lastRate)}</TableCell>
                                            <TableCell className="whitespace-nowrap">{fmtDate(p.lastDate)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    </Section>

                    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/30 p-3 print:hidden">
                        <label className="text-xs font-medium text-muted-foreground">From
                            <Input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className="mt-1 h-8 w-40 text-xs" />
                        </label>
                        <label className="text-xs font-medium text-muted-foreground">To
                            <Input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className="mt-1 h-8 w-40 text-xs" />
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => preset('month')}>This Month</Button>
                            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => preset('last')}>Last Month</Button>
                            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => preset('fy')}>This FY</Button>
                            <Button type="button" variant={filtered ? 'default' : 'outline'} size="sm" className="h-8 text-xs" onClick={() => preset('all')}>{filtered ? 'Clear' : 'All'}</Button>
                        </div>
                        <div className="flex gap-1.5">
                            {(['OUT', 'IN', 'ALL'] as const).map(d => (
                                <Button key={d} type="button" variant={dir === d ? 'default' : 'outline'} size="sm" className="h-8 text-xs" onClick={() => setDir(d)}>
                                    {d === 'ALL' ? 'All (Issued + Returned)' : d === 'OUT' ? 'Material Issued' : 'Material Returned'}
                                </Button>
                            ))}
                        </div>
                        {(filtered || dir !== 'ALL') && <p className="text-xs text-muted-foreground">Showing {view.entries.length} of {data.entries.length} entries</p>}
                    </div>

                    <Section title={`Ledger · ${dir === 'OUT' ? 'Material Issued' : dir === 'IN' ? 'Material Returned' : 'Issued + Returned'} (${view.entries.length})`} flush>
                        <div className="overflow-auto">
                            <Table>
                                <TableHeader className="sticky top-0 bg-muted"><TableRow>
                                    <TableHead>Date</TableHead><TableHead>Indent No.</TableHead><TableHead>Type</TableHead>
                                    <TableHead>Issued By (Authorised)</TableHead><TableHead>Material</TableHead><TableHead>Make / Specs</TableHead>
                                    <TableHead className="text-right">Qty</TableHead>
                                    <TableHead className="text-right">Rate (editable)</TableHead><TableHead className="text-right">Actual Amount</TableHead>
                                    <TableHead>Firm</TableHead><TableHead>Department</TableHead><TableHead>Indenter</TableHead><TableHead>Area of Use</TableHead>
                                    <TableHead className="text-right">Balance</TableHead>
                                </TableRow></TableHeader>
                                <TableBody>
                                    {view.entries.map((e: any) => (
                                        <TableRow key={e.id}>
                                            <TableCell className="whitespace-nowrap">{fmtDate(e.date)}</TableCell>
                                            <TableCell><IndentLink value={e.indentNumber} /></TableCell>
                                            <TableCell><Badge tone={e.direction === 'OUT' ? 'amber' : 'green'}>{e.direction === 'OUT' ? 'Issued' : 'Returned'}</Badge></TableCell>
                                            <TableCell>{dash(e.approvedBy)}</TableCell>
                                            <TableCell className="whitespace-normal"><ProductLink value={e.product} />{e.productCode ? <p className="text-[10px] text-muted-foreground">{e.productCode}</p> : null}</TableCell>
                                            <TableCell className="whitespace-normal text-xs">{[e.make, e.specifications].filter(Boolean).join(' · ') || '—'}</TableCell>
                                            <TableCell className="text-right tabular-nums">{fmtQty(e.quantity)} <UomText uom={e.uom} inline /></TableCell>
                                            <TableCell className="text-right"><EditableCell type="number" value={e.rate} placeholder="0.00" onSave={(v) => saveRate(e.id, v)} /></TableCell>
                                            <TableCell className="text-right tabular-nums font-medium">{fmtMoney(e.amount)}</TableCell>
                                            <TableCell>{dash(e.firm)}</TableCell>
                                            <TableCell className="whitespace-normal">{dash(e.department)}{e.departmentHead ? <p className="text-[10px] text-muted-foreground">{e.departmentHead}</p> : null}</TableCell>
                                            <TableCell>{dash(e.indenter)}</TableCell>
                                            <TableCell className="whitespace-normal">{dash(e.areaOfUse)}</TableCell>
                                            <TableCell className="text-right tabular-nums font-semibold" title="Running balance for this product (issued − returned)">{fmtQty(e.runningBalance)}</TableCell>
                                        </TableRow>
                                    ))}
                                    {!view.entries.length && <TableRow><TableCell colSpan={14} className="h-24 text-center text-muted-foreground">No entries</TableCell></TableRow>}
                                </TableBody>
                                <TableFooter>
                                    <TableRow>
                                        <TableCell colSpan={6} className="font-semibold">Total (shown)</TableCell>
                                        <TableCell className="text-right tabular-nums font-semibold">{dir === 'OUT' ? fmtQty(view.outQty) : dir === 'IN' ? fmtQty(view.inQty) : `${fmtQty(view.outQty)} out / ${fmtQty(view.inQty)} in`}</TableCell>
                                        <TableCell />
                                        <TableCell className="text-right tabular-nums font-semibold" title={dir === 'ALL' ? 'Issued − Returned' : 'Total amount'}>{fmtMoney(dir === 'OUT' ? view.outAmount : dir === 'IN' ? view.inAmount : view.outAmount - view.inAmount)}</TableCell>
                                        <TableCell colSpan={5} />
                                    </TableRow>
                                </TableFooter>
                            </Table>
                        </div>
                    </Section>
                </>
            )}
        </DetailPage>
    );
}
