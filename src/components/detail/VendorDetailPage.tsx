import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { fetchVendorDetail } from '@/lib/fetchers';
import { POLink, ProductLink } from '../element/EntityLinks';
import { DetailPage, Field, FieldGrid, Section, Stat, StatusBadge, dash, fmtDate, fmtDateTime, fmtMoney, fmtQty, useDetail } from './DetailKit';
import POTable from './POTable';
import UomText from '../element/UomText';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayKey = (v?: string | null) => (v ? ymd(new Date(v)) : '');

export default function VendorDetailPage() {
    const { vendorName = '' } = useParams();
    const { data, loading, error } = useDetail<any>(() => fetchVendorDetail(vendorName), [vendorName]);
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');

    const setRange = (a: Date | null, b: Date | null) => { setFrom(a ? ymd(a) : ''); setTo(b ? ymd(b) : ''); };
    const preset = (k: 'all' | 'month' | 'last' | 'fy') => {
        const n = new Date();
        if (k === 'all') return setRange(null, null);
        if (k === 'month') return setRange(new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 0));
        if (k === 'last') return setRange(new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0));
        const y = n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1; // Indian FY: Apr - Mar
        return setRange(new Date(y, 3, 1), new Date(y + 1, 2, 31));
    };
    const inRange = (v?: string | null) => { const k = dayKey(v); return !!k && (!from || k >= from) && (!to || k <= to); };
    const filtered = !!(from || to);

    const view = useMemo(() => {
        if (!data) return null;
        const pos = data.pos.filter((p: any) => inRange(p.poDate));
        const active = pos.filter((p: any) => p.status !== 'Completed');
        return {
            pos,
            receipts: data.receipts.filter((r: any) => inRange(r.createdAt)),
            totals: {
                pos: pos.length,
                active: active.length,
                completed: pos.length - active.length,
                totalAmount: pos.reduce((t: number, p: any) => t + p.totalAmount, 0),
                pendingAmount: active.reduce((t: number, p: any) => t + p.totalAmount * (1 - p.percent / 100), 0),
            },
        };
    }, [data, from, to]);

    return (
        <DetailPage kind="Party Ledger · Vendor" title={data?.name || vendorName} loading={loading} error={error}>
            {data && view && (
                <>
                    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/30 p-3">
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
                        {filtered && <p className="text-xs text-muted-foreground">Showing {view.pos.length} of {data.pos.length} POs</p>}
                    </div>

                    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                        <Stat label="Total POs" value={view.totals.pos} />
                        <Stat label="Active POs" value={view.totals.active} tone="amber" />
                        <Stat label="Completed POs" value={view.totals.completed} tone="green" />
                        <Stat label="Total PO Value" value={fmtMoney(view.totals.totalAmount)} />
                        <Stat label="Pending Value" value={fmtMoney(view.totals.pendingAmount)} tone="red" sub="unreceived portion of active POs" />
                    </div>

                    {data.contact && (
                        <Section title="Vendor Information">
                            <FieldGrid>
                                <Field label="Contact Person">{dash(data.contact.person)}</Field>
                                <Field label="Mobile">{dash(data.contact.mobile)}</Field>
                                <Field label="Email">{dash(data.contact.email)}</Field>
                                <Field label="GSTIN">{dash(data.contact.gstin)}</Field>
                                <Field label="PAN">{dash(data.contact.pan)}</Field>
                                <Field label="State">{dash(data.contact.state)}</Field>
                                <Field label="Payment Terms">{(data.contact.paymentTerms || []).join(', ') || '—'}</Field>
                                <Field label="Address">{dash(data.contact.address)}</Field>
                            </FieldGrid>
                        </Section>
                    )}

                    <Section title={`Purchase Orders (${view.pos.length})`} flush><POTable pos={view.pos} hideVendor /></Section>

                    <div className="grid gap-5 xl:grid-cols-2">
                        <Section title={`Products Supplied (${data.products.length})`} flush>
                            <div className="max-h-[480px] overflow-auto">
                                <Table>
                                    <TableHeader className="sticky top-0 bg-muted"><TableRow>
                                        <TableHead>Product</TableHead><TableHead className="text-right">Orders</TableHead><TableHead className="text-right">Total Qty</TableHead><TableHead className="text-right">Last Rate</TableHead><TableHead className="text-right">Value</TableHead>
                                    </TableRow></TableHeader>
                                    <TableBody>
                                        {data.products.map((p: any) => (
                                            <TableRow key={p.product}>
                                                <TableCell className="whitespace-normal"><ProductLink value={p.product} /></TableCell>
                                                <TableCell className="text-right tabular-nums">{p.orders}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(p.quantity)} {p.unit}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtMoney(p.lastRate)}<p className="text-[10px] text-muted-foreground">{fmtDate(p.lastDate)}</p></TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtMoney(p.amount)}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </Section>

                        <Section title={`Recent Deliveries (${view.receipts.length})`} flush>
                            <div className="max-h-[480px] overflow-auto">
                                <Table>
                                    <TableHeader className="sticky top-0 bg-muted"><TableRow>
                                        <TableHead>Date</TableHead><TableHead>PO</TableHead><TableHead>GRN</TableHead><TableHead>Product</TableHead><TableHead className="text-right">Qty</TableHead><TableHead>Status</TableHead>
                                    </TableRow></TableHeader>
                                    <TableBody>
                                        {view.receipts.map((r: any, i: number) => (
                                            <TableRow key={i}>
                                                <TableCell className="whitespace-nowrap">{fmtDate(r.createdAt)}</TableCell>
                                                <TableCell><POLink value={r.poNumber} /></TableCell>
                                                <TableCell className="font-mono text-xs">{dash(r.grnNumber)}</TableCell>
                                                <TableCell className="whitespace-normal">{r.product}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(r.receivedQuantity)} <UomText uom={r.uom} inline /></TableCell>
                                                <TableCell><StatusBadge status={r.status} /></TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </Section>
                    </div>

                    <Section title={`Vendor Updates (${data.updates.length})`}>
                        {data.updates.length === 0 ? <p className="text-center text-sm text-muted-foreground">No updates recorded.</p> : (
                            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                                {data.updates.map((u: any) => (
                                    <div key={u.id} className="rounded-lg border p-3 text-sm">
                                        <div className="flex items-center justify-between gap-2">
                                            <POLink value={u.poNumber} />
                                            <StatusBadge status={u.vendorStatus} />
                                        </div>
                                        <p className="mt-1 text-[11px] text-muted-foreground">{fmtDateTime(u.createdAt)}{u.updatedBy ? ` · ${u.updatedBy}` : ''}{u.expectedDate ? ` · ETA ${fmtDate(u.expectedDate)}` : ''}</p>
                                        {u.remarks && <p className="mt-1 text-xs">{u.remarks}</p>}
                                    </div>
                                ))}
                            </div>
                        )}
                    </Section>
                </>
            )}
        </DetailPage>
    );
}
