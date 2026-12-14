import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { updateMaterialCheckApi } from '@/lib/fetchers';

export interface MaterialCheckRow {
    id: number;
    poNumber: string;
    firm: string;
    product: string;
    uom: string;
    poQty: number;
    poSpec: string;
    poRate: number | null;
    receivedMake: string;
    poMake: string;
    damageStatus: string;
    damageRemark: string;
}

interface Draft { make: string; damageStatus: string; damageRemark: string }
const OTHER = '__other__';

export default function MaterialCheckTab({ rows, loading, canEdit, onSaved }: {
    rows: MaterialCheckRow[]; loading: boolean; canEdit: boolean; onSaved: () => void;
}) {
    const [drafts, setDrafts] = useState<Record<number, Draft>>({});
    const [savingId, setSavingId] = useState<number | null>(null);
    const [search, setSearch] = useState('');

    // Make dropdown options: every make seen on POs / earlier receipts.
    const makeOptions = useMemo(() => {
        const set = new Set<string>();
        rows.forEach(r => { if (r.poMake) set.add(r.poMake); if (r.receivedMake) set.add(r.receivedMake); });
        return [...set].sort((a, b) => a.localeCompare(b));
    }, [rows]);

    const visible = rows.filter(r => {
        const q = search.trim().toLowerCase();
        return !q || [r.poNumber, r.product, r.firm].some(v => v?.toLowerCase().includes(q));
    });

    const get = (r: MaterialCheckRow): Draft =>
        drafts[r.id] ?? { make: r.receivedMake || r.poMake, damageStatus: r.damageStatus || 'No Damage', damageRemark: r.damageRemark };
    const set = (r: MaterialCheckRow, patch: Partial<Draft>) =>
        setDrafts(prev => ({ ...prev, [r.id]: { ...get(r), ...patch } }));

    const save = async (r: MaterialCheckRow) => {
        const d = get(r);
        if (d.damageStatus === 'Damaged' && !d.damageRemark.trim()) {
            toast.error('Please enter a damage remark');
            return;
        }
        setSavingId(r.id);
        try {
            await updateMaterialCheckApi(r.id, { receivedMake: d.make, damageStatus: d.damageStatus, damageRemark: d.damageRemark });
            toast.success('Material check saved');
            setDrafts(prev => { const n = { ...prev }; delete n[r.id]; return n; });
            onSaved();
        } catch (e: any) {
            toast.error(e.message || 'Failed to save');
        } finally {
            setSavingId(null);
        }
    };

    return (
        <div className="space-y-3">
            <Input placeholder="Search PO, product, firm..." className="h-7 text-xs w-[200px]" value={search} onChange={e => setSearch(e.target.value)} />
            {loading ? (
                <div className="space-y-2">{[...Array(5)].map((_, i) => <div key={i} className="h-10 bg-muted animate-pulse rounded" />)}</div>
            ) : visible.length === 0 ? (
                <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">No received items found</div>
            ) : (
                <div className="rounded-md border">
                    {/* One scroll container (both axes) with a bounded height, so the horizontal scrollbar is always on screen
                        instead of sitting under hundreds of rows. The Action column stays pinned so Save is always reachable. */}
                    <Table containerClassName="max-h-[70dvh] overflow-auto overscroll-contain" className="min-w-[1100px]">
                        <TableHeader>
                            <TableRow>
                                {canEdit && <TableHead className="sticky left-0 z-30 bg-muted">Action</TableHead>}
                                <TableHead>PO Number</TableHead>
                                <TableHead>Firm Name</TableHead>
                                <TableHead>Material</TableHead>
                                <TableHead>Qty (PO)</TableHead>
                                <TableHead>Specification (PO)</TableHead>
                                <TableHead>Rate (PO)</TableHead>
                                <TableHead>Material Make</TableHead>
                                <TableHead>Damage</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.map(r => {
                                const d = get(r);
                                const known = makeOptions.includes(d.make);
                                const dirty = !!drafts[r.id];
                                return (
                                    <TableRow key={r.id}>
                                        {canEdit && (
                                            <TableCell className="sticky left-0 z-20 bg-background">
                                                <Button size="sm" className="h-7 text-xs" disabled={!dirty || savingId === r.id} onClick={() => save(r)}>
                                                    {savingId === r.id ? 'Saving...' : 'Save'}
                                                </Button>
                                            </TableCell>
                                        )}
                                        <TableCell className="text-xs sm:text-sm whitespace-nowrap">{r.poNumber}</TableCell>
                                        <TableCell className="text-xs sm:text-sm">{r.firm}</TableCell>
                                        <TableCell className="text-xs sm:text-sm">{r.product}</TableCell>
                                        <TableCell className="text-xs sm:text-sm whitespace-nowrap">{r.poQty} {r.uom}</TableCell>
                                        <TableCell className="text-xs sm:text-sm max-w-[220px]">{r.poSpec || '—'}</TableCell>
                                        <TableCell className="text-xs sm:text-sm">{r.poRate != null ? `₹${r.poRate}` : '—'}</TableCell>
                                        <TableCell className="min-w-[150px]">
                                            <Select disabled={!canEdit} value={d.make && known ? d.make : d.make ? OTHER : ''}
                                                onValueChange={v => set(r, { make: v === OTHER ? ' ' : v })}>
                                                <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Select make" /></SelectTrigger>
                                                <SelectContent>
                                                    {makeOptions.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                                                    <SelectItem value={OTHER}>Other…</SelectItem>
                                                </SelectContent>
                                            </Select>
                                            {d.make && !known && (
                                                <Input className="h-7 text-xs mt-1" placeholder="Enter make" disabled={!canEdit}
                                                    value={d.make.trim() === '' ? '' : d.make} onChange={e => set(r, { make: e.target.value || ' ' })} />
                                            )}
                                        </TableCell>
                                        <TableCell className="min-w-[150px]">
                                            <Select disabled={!canEdit} value={d.damageStatus} onValueChange={v => set(r, { damageStatus: v })}>
                                                <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="No Damage">No Damage</SelectItem>
                                                    <SelectItem value="Damaged">Damaged</SelectItem>
                                                </SelectContent>
                                            </Select>
                                            {d.damageStatus === 'Damaged' && (
                                                <Input className="h-7 text-xs mt-1" placeholder="Damage remark" disabled={!canEdit}
                                                    value={d.damageRemark} onChange={e => set(r, { damageRemark: e.target.value })} />
                                            )}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </div>
            )}
        </div>
    );
}
