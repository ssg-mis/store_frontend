import { useParams } from 'react-router-dom';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { fetchProductDetail } from '@/lib/fetchers';
import { IndentLink, POLink, VendorLink } from '../element/EntityLinks';
import { Badge, DetailPage, Field, FieldGrid, Section, StatusBadge, dash, fmtDate, fmtMoney, fmtQty, useDetail } from './DetailKit';
import StockPanel from './StockPanel';
import { formatFirmName } from '@/lib/utils';
import UomText from '../element/UomText';

export default function ProductDetailPage() {
    const { productName = '' } = useParams();
    const { data, loading, error } = useDetail<any>(() => fetchProductDetail(productName), [productName]);

    return (
        <DetailPage
            kind="Product & Stock"
            title={data?.name || productName}
            loading={loading}
            error={error}
            subtitle={data && <>{data.code && <Badge tone="blue">{data.code}</Badge>}{data.category && <span>{data.category}</span>}{data.uom && <span>· <UomText uom={data.uom} inline /></span>}</>}
        >
            {data && (
                <>
                    <StockPanel stock={data.stock} uom={data.uom} />

                    {(data as any).location && <Section title="Location"><p className="text-sm">{(data as any).location}</p></Section>}

                    {data.specifications && <Section title="Specifications"><p className="text-sm">{data.specifications}</p></Section>}

                    {(() => {
                        const sum = (k: string) => (data.stockByFirm || []).reduce((s: number, r: any) => s + (Number(r[k]) || 0), 0);
                        const purchased = sum('purchased'), stockIn = sum('stockIn'), storeOut = sum('storeOut'), loanOut = sum('loanOut'), approved = sum('approved');
                        const totalIn = purchased + stockIn, totalOut = storeOut + loanOut;
                        const pending = Math.max(approved - purchased, 0);
                        const md = (data as any).movementDates || {};
                        const Row = ({ label, value, bold, tone, date }: { label: string; value: number; bold?: boolean; tone?: string; date?: string | null }) => (
                            <div className={`flex items-center justify-between gap-3 py-1.5 text-sm ${bold ? 'border-t font-semibold mt-1 pt-2' : ''}`}>
                                <span className={bold ? '' : 'text-muted-foreground'}>
                                    {label}
                                    {date !== undefined && (
                                        <span className={`ml-2 inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${date ? 'border-slate-300 bg-slate-100 text-slate-800' : 'border-transparent text-muted-foreground'}`}>
                                            {date ? fmtDate(date) : '—'}
                                        </span>
                                    )}
                                </span>
                                <span className={`tabular-nums ${tone || ''}`}>{fmtQty(value)}</span>
                            </div>
                        );
                        return (
                            <Section title="Material Summary (In / Out)">
                                <div className="grid gap-6 md:grid-cols-3">
                                    <div>
                                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-emerald-600">Material In</p>
                                        <Row label="Purchased / Received" value={purchased} date={md.purchasedIn} />
                                        <Row label="Stock In (direct)" value={stockIn} />
                                        <Row label="Total In" value={totalIn} bold tone="text-emerald-600" date={md.purchasedIn} />
                                    </div>
                                    <div>
                                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-red-600">Material Out</p>
                                        <Row label="Store Out" value={storeOut} date={md.storeOut} />
                                        <Row label="Loan Out" value={loanOut} date={md.loanOut} />
                                        <Row label="Total Out" value={totalOut} bold tone="text-red-600" date={[md.storeOut, md.loanOut].filter(Boolean).sort().pop() || null} />
                                    </div>
                                    <div>
                                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Balance</p>
                                        <Row label="Net (In − Out)" value={totalIn - totalOut} bold tone="text-primary" />
                                        <Row label="Approved, not yet received" value={pending} />
                                    </div>
                                </div>
                            </Section>
                        );
                    })()}

                    <Section title="Stock by Firm / Department" flush>
                        {data.stockByFirm.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">This product is not in the inventory list yet.</p> : (
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader className="bg-muted/40"><TableRow>
                                        <TableHead>Firm</TableHead><TableHead>Department</TableHead>
                                        <TableHead className="text-right">Available</TableHead><TableHead className="text-right">Indented</TableHead><TableHead className="text-right">Approved</TableHead>
                                        <TableHead className="text-right">Purchased</TableHead><TableHead className="text-right">Stock In</TableHead><TableHead className="text-right">Store Out</TableHead><TableHead className="text-right">Loan Out</TableHead>
                                    </TableRow></TableHeader>
                                    <TableBody>
                                        {data.stockByFirm.map((r: any) => (
                                            <TableRow key={r.id}>
                                                <TableCell>{formatFirmName(r.firm)}</TableCell>
                                                <TableCell>{dash(r.department)}</TableCell>
                                                <TableCell className={`text-right font-bold tabular-nums ${r.current <= 0 ? 'text-red-600' : 'text-emerald-600'}`}>{fmtQty(r.current)} <UomText uom={r.uom} inline /></TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(r.indented)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(r.approved)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(r.purchased)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(r.stockIn)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(r.storeOut)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(r.loanOut)}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </Section>

                    <div className="grid gap-5">
                        <Section title={`Indents (${data.indents.length})`} flush>
                            <div className="max-h-[460px] overflow-auto">
                                <Table>
                                    <TableHeader className="sticky top-0 bg-muted"><TableRow>
                                        <TableHead>Indent</TableHead><TableHead>Date</TableHead><TableHead>Department</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Approved</TableHead><TableHead>Stage</TableHead>
                                    </TableRow></TableHeader>
                                    <TableBody>
                                        {data.indents.map((i: any, k: number) => (
                                            <TableRow key={k}>
                                                <TableCell><IndentLink value={i.indentNumber} /></TableCell>
                                                <TableCell className="whitespace-nowrap">{fmtDate(i.createdAt)}</TableCell>
                                                <TableCell>{dash(i.department)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(i.quantity)} <UomText uom={i.uom} inline /></TableCell>
                                                <TableCell className="text-right tabular-nums">{i.approvedQuantity != null ? fmtQty(i.approvedQuantity) : '—'}</TableCell>
                                                <TableCell><StatusBadge status={i.stage} /></TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </Section>

                    </div>

                    {data.receipts.length > 0 && (
                        <Section title="Recent Receipts" flush>
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader className="bg-muted/40"><TableRow>
                                        <TableHead>Date</TableHead><TableHead>PO</TableHead><TableHead>GRN</TableHead><TableHead>Vendor</TableHead><TableHead className="text-right">Qty</TableHead><TableHead>Status</TableHead>
                                    </TableRow></TableHeader>
                                    <TableBody>
                                        {data.receipts.map((r: any, k: number) => (
                                            <TableRow key={k}>
                                                <TableCell className="whitespace-nowrap">{fmtDate(r.createdAt)}</TableCell>
                                                <TableCell><POLink value={r.poNumber} /></TableCell>
                                                <TableCell className="font-mono text-xs">{dash(r.grnNumber)}</TableCell>
                                                <TableCell><VendorLink value={r.vendor} /></TableCell>
                                                <TableCell className="text-right tabular-nums">{fmtQty(r.receivedQuantity)} <UomText uom={r.uom} inline /></TableCell>
                                                <TableCell><StatusBadge status={r.status} /></TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </Section>
                    )}
                </>
            )}
        </DetailPage>
    );
}
