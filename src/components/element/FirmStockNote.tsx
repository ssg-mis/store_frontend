import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { addStockInApi, fetchStockSummary, type StockSummary } from '@/lib/fetchers';
import { useAuth } from '@/context/AuthContext';
import { useSheets } from '@/context/SheetsContext';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface Props {
    item?: string;
    firm?: string;
    uom?: string;
    department?: string;
    departmentHead?: string;
    qty?: number;
    /** Extra popup sentence, for flows where a shortfall is allowed (Store Out → auto purchase). */
    shortfallHint?: string;
    /** Called after manual stock is added, so the page can refresh its own numbers. */
    onStockAdded?: () => void;
}

const fmt = (n: number) => Math.round(n * 1000) / 1000;
// "SHRI SHYAM ETHANOL AND SPIRITS PVT LTD" → "ETHANOL AND SPIRITS"
const shortName = (name: string) => name.replace(/^SHRI SHYAM\s+/i, '').replace(/\s+PVT\.?\s*LTD\.?$/i, '');

// Shows the total stock of all firms, what this firm can issue, and pops up when the quantity is more than that.
export default function FirmStockNote({ item, firm, uom, department, departmentHead, qty = 0, shortfallHint, onStockAdded }: Props) {
    const [stock, setStock] = useState<StockSummary | null>(null);
    const [open, setOpen] = useState(false);
    const [addOpen, setAddOpen] = useState(false);
    const [addQty, setAddQty] = useState('');
    const [saving, setSaving] = useState(false);
    const [version, setVersion] = useState(0);
    const { user } = useAuth();
    const { updateInventorySheet } = useSheets();
    // Same people who can add stock in Master Data.
    const canAddStock = !!(user as any)?.masterData;

    useEffect(() => {
        if (!item || !firm) { setStock(null); return; }
        let alive = true;
        fetchStockSummary({ item, firm, uom, department, departmentHead })
            .then((s) => { if (alive) setStock(s); })
            .catch(() => { /* the server still checks on submit */ });
        return () => { alive = false; };
    }, [item, firm, uom, department, departmentHead, version]);

    const over = !!stock && qty > stock.available;

    // Wait until typing stops before interrupting with the popup.
    useEffect(() => {
        if (!over) return;
        const timer = setTimeout(() => setOpen(true), 800);
        return () => clearTimeout(timer);
    }, [over, qty]);

    if (!item || !firm || !stock) return null;

    const addStock = async () => {
        const n = Number(addQty);
        if (!stock.addTo || !(n > 0)) {
            toast.error('Enter a quantity greater than 0');
            return;
        }
        setSaving(true);
        try {
            await addStockInApi(stock.addTo.id, n, 'Added from issue screen');
            toast.success(`Added ${n} to ${shortName(stock.firm)} stock`);
            setAddOpen(false);
            setAddQty('');
            setVersion((v) => v + 1);
            updateInventorySheet(true);
            onStockAdded?.();
        } catch (error: any) {
            toast.error(error.message || 'Could not add stock');
        } finally {
            setSaving(false);
        }
    };

    // Only firms that actually have stock are worth reading.
    const others = stock.others.filter((o) => o.qty > 0).map((o) => `${shortName(o.firm)}: ${fmt(o.qty)}`).join(', ');

    return (
        <div className="space-y-0.5 text-xs">
            <p className="text-sm">
                You can issue:{' '}
                <span className={`font-bold ${over || stock.available <= 0 ? 'text-red-600' : 'text-green-600'}`}>{fmt(stock.available)}</span>
                <span className="text-muted-foreground"> ({shortName(stock.firm)} stock{stock.common > 0 ? ' + common' : ''})</span>
            </p>
            <p className="text-muted-foreground">
                {others ? `Other firms (cannot issue): ${others}` : 'Other firms have no stock.'}
                {' · '}Total: {fmt(stock.total)}
            </p>
            {canAddStock && (stock.addTo ? (
                <button type="button" className="text-sm font-semibold text-primary underline" onClick={() => setAddOpen(true)}>
                    + Add Stock
                </button>
            ) : (
                <Link to="/master-data" target="_blank" className="text-sm font-semibold text-primary underline">
                    + Add this item for {shortName(stock.firm)} in Master Data
                </Link>
            ))}

            <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Add Stock</DialogTitle>
                        <DialogDescription>
                            {item} · {shortName(stock.firm)}{stock.addTo?.department ? ` · ${stock.addTo.department}` : ''}
                        </DialogDescription>
                    </DialogHeader>
                    <p className="text-sm">Current stock you can issue: <span className="font-bold">{fmt(stock.available)}</span></p>
                    <Input
                        type="number"
                        min="0"
                        step="any"
                        autoFocus
                        placeholder={`Quantity to add${uom ? ` (${uom})` : ''}`}
                        value={addQty}
                        onChange={(e) => setAddQty(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addStock(); } }}
                    />
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
                        <Button type="button" disabled={saving} onClick={addStock}>{saving ? 'Adding…' : 'Add Stock'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Stock not available</DialogTitle>
                        <DialogDescription>
                            You can issue only {fmt(stock.available)} of {item}. You entered {fmt(qty)}.
                            {shortfallHint ? ` ${shortfallHint}` : ''}
                        </DialogDescription>
                    </DialogHeader>
                    {others && <p className="text-sm text-muted-foreground">Other firms: {others}</p>}
                    <DialogFooter>
                        <Button type="button" onClick={() => setOpen(false)}>OK</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
