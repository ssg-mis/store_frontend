import Heading from '../element/Heading';
import UomText from '../element/UomText';

import { useEffect, useState } from 'react';
import { useSheets } from '@/context/SheetsContext';
import type { ColumnDef } from '@tanstack/react-table';
import { Pill } from '../ui/pill';
import { Store, PackagePlus } from 'lucide-react';
import StockInView from '../element/StockInView';
import DataTable from '../element/DataTable';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from 'sonner';
import InventoryHistoryDialog from '../element/InventoryHistoryDialog';
import { fetchInventoryAuditLogs, type InventoryAuditLog } from '@/lib/fetchers';
import { ProductLink } from '../element/EntityLinks';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { X, CalendarRange } from 'lucide-react';

interface InventoryTable {
    inventoryId: number | null;
    itemName: string;
    departmentHead: string;
    department: string;
    location?: string;
    firmName?: string;
    stockByFirm: { firm: string; qty: number }[];
    viewOnly: boolean;
    uom: string;
    status: string;
    indented: number;
    approved: number;
    purchaseQuantity: number;
    stockIn: number;
    storeOut: number;
    loanOut: number;
    repairOut: number;
    current: number;
    currentWeight: number;
    minStock: number | null;
    totalStock: number;
    belowMin: boolean;
    createdAt: string | null;
}



// A-Z by name; names that start with a digit or symbol (e.g. "33KV…", "110 VFD") go after Z.
const alphaOrder = (x: string, y: string) => {
    const a = x.trim().toUpperCase();
    const b = y.trim().toUpperCase();
    const rank = (v: string) => (/^[A-Z]/.test(v) ? 0 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return a < b ? -1 : a > b ? 1 : 0;
};

export default () => {
    const { inventorySheet, inventoryLoading, updateInventorySheet } = useSheets();

    const [view, setView] = useState<'inventory' | 'stockin'>('inventory');
    const [tableData, setTableData] = useState<InventoryTable[]>([]);
    const [historyInventoryId, setHistoryInventoryId] = useState<number | null>(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [viewRow, setViewRow] = useState<InventoryTable | null>(null);
    const [viewMovement, setViewMovement] = useState<{ field: 'purchaseQuantity' | 'storeOut' | 'loanOut' | 'stockIn'; label: string } | null>(null);
    const [auditLogs, setAuditLogs] = useState<InventoryAuditLog[]>([]);
    const [auditLoading, setAuditLoading] = useState(false);

    // Filters
    const ALL = '__all__';
    const [productFilter, setProductFilter] = useState('');
    const [deptFilter, setDeptFilter] = useState(ALL);
    const [statusFilter, setStatusFilter] = useState(ALL);
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const dayOf = (v?: string | null) => {
        if (!v) return '';
        const d = new Date(v);
        return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const departments = Array.from(new Set(tableData.map((r) => r.department).filter((d) => d && d !== 'N/A'))).sort();
    const filteredData = tableData.filter((r) => {
        if (productFilter.trim() && !r.itemName.toLowerCase().includes(productFilter.trim().toLowerCase())) return false;
        if (deptFilter !== ALL && r.department !== deptFilter) return false;
        if (statusFilter === 'out' && !(r.totalStock <= 0)) return false;
        if (statusFilter === 'below' && !r.belowMin) return false;
        if (statusFilter === 'low' && !(r.totalStock > 0 && r.status.toLowerCase() === 'red')) return false;
        if (statusFilter === 'ok' && !(r.totalStock > 0 && !r.belowMin && r.status.toLowerCase() === 'green')) return false;
        const day = dayOf(r.createdAt);
        if ((fromDate || toDate) && !day) return false;
        if (fromDate && day < fromDate) return false;
        if (toDate && day > toDate) return false;
        return true;
    });
    const hasFilters = !!(productFilter || deptFilter !== ALL || statusFilter !== ALL || fromDate || toDate);
    const clearFilters = () => { setProductFilter(''); setDeptFilter(ALL); setStatusFilter(ALL); setFromDate(''); setToDate(''); };

    useEffect(() => {
        setTableData(
            inventorySheet.map((i) => ({
                inventoryId: i.inventoryId || (i as any).id || null,
                uom: i.uom || '-',
                current: Number(i.current || 0),
                currentWeight: Number((i as any).currentWeight || 0),
                status: i.colorCode || 'green',
                indented: Number(i.indented || 0),
                itemName: i.itemName || 'Unknown Item',
                departmentHead: i.departmentHead || 'N/A',
                department: i.department || 'N/A',
                location: (i as any).location || '',
                firmName: (i as any).firmName || '',
                stockByFirm: Array.isArray((i as any).stockByFirm) ? (i as any).stockByFirm : [],
                purchaseQuantity: Number(i.purchaseQuantity || 0),
                approved: Number(i.approved || 0),
                stockIn: Number(i.stockIn || 0),
                storeOut: Number(i.storeOut || 0),
                loanOut: Number(i.loanOut || 0),
                repairOut: Number((i as any).repairOut || 0),
                minStock: i.minStock ?? null,
                totalStock: Number(i.totalStock ?? i.current ?? 0),
                belowMin: !!i.belowMin,
                createdAt: (i as any).createdAt || null,
                viewOnly: !!(i as any).viewOnly,
            })).sort((a, b) => alphaOrder(a.itemName, b.itemName))
        );
    }, [inventorySheet]);

    useEffect(() => {
        const intervalId = setInterval(() => {
            updateInventorySheet(true);
        }, 5000);
        return () => clearInterval(intervalId);
    }, [updateInventorySheet]);

    async function openViewDialog(
        row: InventoryTable,
        movement?: { field: 'purchaseQuantity' | 'storeOut' | 'loanOut' | 'stockIn'; label: string }
    ) {
        setViewRow(row);
        setViewMovement(movement || null);
        setViewOpen(true);
        setAuditLogs([]);

        if (!row.inventoryId) {
            toast.error('No inventory record found for this item');
            return;
        }

        setAuditLoading(true);
        try {
            const logs = await fetchInventoryAuditLogs(row.inventoryId);
            setAuditLogs(logs);
        } catch {
            toast.error('Failed to load inventory history');
        } finally {
            setAuditLoading(false);
        }
    }

    const formatDate = (value: string) => {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleString();
    };

    const movementLogs = viewMovement
        ? auditLogs.filter((log) => log.metadata?.field === viewMovement.field)
        : auditLogs;

    const renderMovementLink = (
        row: InventoryTable,
        field: 'purchaseQuantity' | 'storeOut' | 'loanOut' | 'stockIn',
        label: string
    ) => {
        const value = Number(row[field] || 0);
        return (
            <button
                type="button"
                className="font-medium text-primary underline-offset-4 hover:underline disabled:pointer-events-none disabled:text-muted-foreground disabled:no-underline"
                disabled={value === 0}
                onClick={() => openViewDialog(row, { field, label })}
            >
                {value}
            </button>
        );
    };

    const columns: ColumnDef<InventoryTable>[] = [
        {
            id: 'actions',
            header: 'Actions',
            cell: ({ row }) => (
                <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={row.original.inventoryId == null || row.original.viewOnly}
                    onClick={() => setHistoryInventoryId(row.original.inventoryId)}
                >
                    View
                </Button>
            ),
        },
        {
            accessorKey: 'itemName',
            header: 'Item',
            cell: ({ row }) => (
                <div className="text-wrap max-w-40 text-center"><ProductLink value={row.original.itemName} /></div>
            ),
        },
        {
            id: 'stockByFirm',
            header: 'Firm-wise Stock',
            enableSorting: false,
            cell: ({ row }) => {
                const list = row.original.stockByFirm;
                if (!list.length) return row.original.firmName || 'All Firms';
                return (
                    <div className="flex flex-col gap-0.5 text-left text-xs min-w-[140px]">
                        {list.map((f) => (
                            <div key={f.firm} className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground" title={f.firm}>{f.firm}</span>
                                <span className={`font-semibold tabular-nums ${f.qty <= 0 ? 'text-red-600' : ''}`}>{Math.round(f.qty * 1000) / 1000}</span>
                            </div>
                        ))}
                        {list.length > 1 && (
                            <div className="flex items-center justify-between gap-3 border-t pt-0.5">
                                <span className="font-medium">Total</span>
                                <span className="font-bold tabular-nums">{Math.round(list.reduce((a, f) => a + f.qty, 0) * 1000) / 1000}</span>
                            </div>
                        )}
                    </div>
                );
            },
        },
        { accessorKey: 'uom', header: 'UOM', cell: ({ getValue }: any) => <UomText uom={getValue()} /> },
        { accessorKey: 'department', header: 'Department' },
        { accessorKey: 'location', header: 'Location', cell: ({ getValue }) => (getValue() as string) || '—' },
        { accessorKey: 'departmentHead', header: 'Dept Head' },
        { accessorKey: 'indented', header: 'Indented' },
        { accessorKey: 'approved', header: 'Approved' },
        {
            accessorKey: 'purchaseQuantity',
            header: 'Purchased',
            cell: ({ row }) => renderMovementLink(row.original, 'purchaseQuantity', 'Purchased'),
        },
        {
            accessorKey: 'stockIn',
            header: 'Stock In',
            cell: ({ row }) => renderMovementLink(row.original, 'stockIn', 'Stock In'),
        },
        {
            accessorKey: 'storeOut',
            header: 'Store Out',
            cell: ({ row }) => renderMovementLink(row.original, 'storeOut', 'Store Out'),
        },
        {
            accessorKey: 'loanOut',
            header: 'Loan Out',
            cell: ({ row }) => renderMovementLink(row.original, 'loanOut', 'Loan Out'),
        },
        {
            accessorKey: 'repairOut',
            header: 'Under Repair',
            cell: ({ row }) => row.original.repairOut > 0
                ? <span className="px-2 py-0.5 rounded text-xs font-medium bg-orange-100 text-orange-800">{row.original.repairOut}</span>
                : '—',
        },
        { accessorKey: 'totalStock', header: 'Total Stock', cell: ({ getValue }: any) => Math.round(Number(getValue()) * 1000) / 1000 },
        { accessorKey: 'minStock', header: 'Min Stock', cell: ({ getValue }) => (getValue() == null ? '—' : String(getValue())) },
        {
            accessorKey: 'currentWeight',
            header: 'Stock (kg)',
            cell: ({ row }) => (row.original.currentWeight ? `${Math.round(row.original.currentWeight * 1000) / 1000} kg` : '—'),
        },
        {
            accessorKey: 'status',
            header: 'Status',
            cell: ({ row }) => {
                const code = (row.original.status || 'green').toLowerCase();
                if (row.original.totalStock <= 0) {
                    return <Pill variant="reject">Out</Pill>;
                }
                if (row.original.belowMin) {
                    return <Pill variant="pending">Below Min</Pill>;
                }
                if (code === 'red') {
                    return <Pill variant="pending">Low</Pill>;
                }
                if (code === 'purple') {
                    return <Pill variant="primary">Excess</Pill>;
                }
                return <Pill variant="secondary">OK</Pill>;
            },
        },
    ];

    return (
        <div>
            <InventoryHistoryDialog inventoryId={historyInventoryId} onClose={() => setHistoryInventoryId(null)} />
            <div className="relative">
                <Heading heading={view === 'stockin' ? 'Stock In' : 'Inventory'} subtext={view === 'stockin' ? 'All stock received (GRN) and added manually' : 'View inventory'}>
                    <Store size={50} className="text-primary" />
                </Heading>
                <div className="absolute right-16 top-1/2 -translate-y-1/2 inline-flex rounded-md border bg-background p-0.5 text-xs shadow-sm">
                    <button type="button" onClick={() => setView('inventory')}
                        className={`rounded px-3 py-1.5 font-medium ${view === 'inventory' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>
                        Inventory
                    </button>
                    <button type="button" onClick={() => setView('stockin')}
                        className={`inline-flex items-center gap-1 rounded px-3 py-1.5 font-medium ${view === 'stockin' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>
                        <PackagePlus size={13} /> Stock In
                    </button>
                </div>
            </div>

            {view === 'stockin' ? (
                <StockInView />
            ) : (
                <>
                <div className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border bg-white p-4 shadow-sm">
                    <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Product Name</span>
                        <Input value={productFilter} onChange={(e) => setProductFilter(e.target.value)} placeholder="Search product…" className="h-9 w-56 text-sm" />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Department</span>
                        <Select value={deptFilter} onValueChange={setDeptFilter}>
                            <SelectTrigger className="h-9 w-48 text-sm"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ALL}>All Departments</SelectItem>
                                {departments.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Status</span>
                        <Select value={statusFilter} onValueChange={setStatusFilter}>
                            <SelectTrigger className="h-9 w-40 text-sm"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ALL}>All</SelectItem>
                                <SelectItem value="ok">OK</SelectItem>
                                <SelectItem value="low">Low</SelectItem>
                                <SelectItem value="below">Below Min</SelectItem>
                                <SelectItem value="out">Out</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Added Date</span>
                        <div className="flex h-9 items-center gap-2 rounded-md border bg-background px-3 shadow-xs">
                            <CalendarRange size={15} className="shrink-0 text-muted-foreground" />
                            <input type="date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} aria-label="From date" className="w-[7.5rem] bg-transparent text-sm outline-none" />
                            <span className="text-xs font-medium text-muted-foreground">to</span>
                            <input type="date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} aria-label="To date" className="w-[7.5rem] bg-transparent text-sm outline-none" />
                        </div>
                    </div>
                    {hasFilters && (
                        <div className="ml-auto flex items-center gap-3 pb-1.5">
                            <p className="text-xs text-muted-foreground">Showing <span className="font-semibold text-foreground">{filteredData.length}</span> of {tableData.length} items</p>
                            <Button type="button" variant="outline" size="sm" className="h-9 gap-1" onClick={clearFilters}><X size={14} /> Clear</Button>
                        </div>
                    )}
                </div>
                <DataTable
                    data={filteredData}
                    columns={columns}
                    dataLoading={inventoryLoading}
                    searchFields={['itemName', 'departmentHead', 'department', 'uom', 'status']}
                    className="h-[80dvh]"
                />
                </>
            )}

            <Dialog open={viewOpen} onOpenChange={(open) => {
                setViewOpen(open);
                if (!open) setViewMovement(null);
            }}>
                <DialogContent className="w-full max-w-2xl max-h-[85vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>{viewMovement ? `${viewMovement.label} History` : 'Inventory History'}</DialogTitle>
                        <DialogDescription>
                            {viewRow?.itemName} {viewRow?.uom ? `(${viewRow.uom})` : ''}
                        </DialogDescription>
                    </DialogHeader>



                    <div className="space-y-3 py-2">
                        {auditLoading ? (
                            <div className="py-8 text-center text-sm text-muted-foreground">Loading history...</div>
                        ) : movementLogs.length === 0 ? (
                            <div className="py-8 text-center text-sm text-muted-foreground">
                                {viewMovement
                                    ? `No ${viewMovement.label.toLowerCase()} history recorded for this item yet.`
                                    : 'No inventory history recorded yet. New inventory actions will appear here.'}
                            </div>
                        ) : (
                            movementLogs.map((log) => (
                                <div key={log.id} className="rounded-sm border p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-sm font-medium">
                                            {log.action} {Math.abs(Number(log.quantity || 0))} <UomText uom={log.uom || viewRow?.uom || ''} inline />
                                        </p>
                                        <p className="text-xs text-muted-foreground">{formatDate(log.createdAt)}</p>
                                    </div>
                                    <p className="mt-1 text-sm text-muted-foreground">
                                        {log.action} by {log.userName || 'Unknown user'}
                                        {log.indentNumber ? ` for ${log.indentNumber}` : ''}
                                    </p>
                                </div>
                            ))
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
};
