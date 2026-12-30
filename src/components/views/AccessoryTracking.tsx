import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectItem,
} from '@/components/ui/select';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { ClipLoader as Loader } from 'react-spinners';
import { PackageCheck, RotateCw, Plus, Download } from 'lucide-react';
import * as XLSX from 'xlsx';
import {
    fetchAccessoryIssues,
    syncHrEmployeesNow,
    returnAccessoryItem,
    reissueAccessoryItem,
    type AccessoryIssueRow,
    type AccessoryIssueItemRow,
} from '@/lib/fetchers';
import Heading from '../element/Heading';
import UomText from '../element/UomText';
import { smartMatch } from '@/lib/smartSearch';

const statusClasses: Record<string, string> = {
    Issued: 'bg-amber-100 text-amber-800',
    'Partially Returned': 'bg-blue-100 text-blue-800',
    Closed: 'bg-green-100 text-green-800',
};

const StatusBadge = ({ status }: { status: string }) => (
    <span className={`px-2 py-0.5 rounded text-xs font-medium ${statusClasses[status] || 'bg-gray-100 text-gray-800'}`}>
        {status}
    </span>
);

// Same window the backend allows a reissue in.
const REISSUE_WINDOW_DAYS = 7;

// Whole calendar days until expiry (negative once past); null when nothing is pending.
const daysLeft = (item: AccessoryIssueItemRow) => {
    if (item.status === 'Closed' || !item.expiryDate) return null;
    const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((day(new Date(item.expiryDate)) - day(new Date())) / 86400000);
};

const leastDaysLeft = (issue: AccessoryIssueRow) =>
    Math.min(...issue.items.map((i) => daysLeft(i) ?? Infinity));

// Soonest due first; fully returned records go last.
const byDueSoonest = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);

const showDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB') : '-');

const showTime = (d?: string | null) =>
    d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : '-';

const dueText = (days: number) =>
    days < 0 ? `Expired ${-days} day(s) ago` : days === 0 ? 'Expires today' : `${days} day(s) left`;

const ExpiryCell = ({ item }: { item?: AccessoryIssueItemRow }) => {
    const days = item ? daysLeft(item) : null;
    if (!item || days === null) return <span className="text-muted-foreground">-</span>;
    const tone = days < 0 ? 'text-red-600' : days <= REISSUE_WINDOW_DAYS ? 'text-amber-600' : 'text-muted-foreground';
    return (
        <div className="whitespace-nowrap">
            {showDate(item.expiryDate)}
            <div className={`text-xs font-medium ${tone}`}>{dueText(days)}</div>
        </div>
    );
};

function ReturnItemRow({ issueId, item, onDone }: { issueId: number; item: AccessoryIssueItemRow; onDone: () => void }) {
    const remaining = item.issuedQuantity - item.reusableQty - item.unusableQty;
    const [condition, setCondition] = useState<'Reusable' | 'Unusable'>('Reusable');
    const [qty, setQty] = useState<string>('');
    const [remark, setRemark] = useState<string>('');
    const [saving, setSaving] = useState(false);
    const days = daysLeft(item);

    const handleReissue = async () => {
        setSaving(true);
        try {
            const result = await reissueAccessoryItem(issueId, item.id);
            toast.success(`Reissued till ${showDate(result.expiryDate)}`);
            onDone();
        } catch (error: any) {
            toast.error(error.message || 'Failed to reissue');
        } finally {
            setSaving(false);
        }
    };

    // Two separate returns (e.g. 3 Reusable then 2 Unusable) are recorded as two saves —
    // the backend accumulates each item's reusable/unusable qty across multiple calls.
    const handleSave = async () => {
        const q = parseFloat(qty) || 0;
        if (q <= 0) {
            toast.error('Enter a quantity');
            return;
        }
        if (q > remaining + 0.0001) {
            toast.error(`Only ${remaining} unit(s) remain`);
            return;
        }
        setSaving(true);
        try {
            await returnAccessoryItem(issueId, item.id, {
                ...(condition === 'Reusable' ? { reusableQty: q } : { unusableQty: q }),
                ...(remark.trim() ? { returnRemarks: remark.trim() } : {}),
            });
            toast.success('Return recorded');
            setQty('');
            setRemark('');
            onDone();
        } catch (error: any) {
            toast.error(error.message || 'Failed to record return');
        } finally {
            setSaving(false);
        }
    };

    return (
        <TableRow>
            <TableCell>
                {item.productName}
                {item.serialNo && <div className="text-xs text-muted-foreground">S/N: {item.serialNo}</div>}
                {item.department && <div className="text-xs text-muted-foreground">Dept: {item.department}</div>}
            </TableCell>
            <TableCell>{item.issuedQuantity} <UomText uom={item.uom} inline /></TableCell>
            <TableCell>{item.reusableQty}</TableCell>
            <TableCell>{item.unusableQty}</TableCell>
            <TableCell><StatusBadge status={item.status} /></TableCell>
            <TableCell>
                <ExpiryCell item={item} />
                {!!item.reissueLog?.length && (
                    <div className="text-xs text-muted-foreground">Reissued {item.reissueLog.length} time(s)</div>
                )}
                {days !== null && days <= REISSUE_WINDOW_DAYS && (
                    <Button size="sm" variant="outline" className="mt-1" onClick={handleReissue} disabled={saving}>
                        Reissue
                    </Button>
                )}
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">
                {item.returnedAt ? new Date(item.returnedAt).toLocaleString() : '-'}
                {item.returnRemarks && <div className="italic">"{item.returnRemarks}"</div>}
            </TableCell>
            <TableCell>
                {item.status === 'Closed' ? (
                    <span className="text-xs text-muted-foreground">Fully resolved</span>
                ) : (
                    <div className="flex items-center gap-2">
                        <Select value={condition} onValueChange={(v) => setCondition(v as 'Reusable' | 'Unusable')}>
                            <SelectTrigger className="w-32">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="Reusable">Reusable</SelectItem>
                                <SelectItem value="Unusable">Unusable</SelectItem>
                            </SelectContent>
                        </Select>
                        <Input
                            type="number"
                            step="any"
                            placeholder="Qty"
                            className="w-20"
                            value={qty}
                            onChange={(e) => setQty(e.target.value)}
                        />
                        <Input
                            placeholder="Remark about the product"
                            className="w-44"
                            value={remark}
                            onChange={(e) => setRemark(e.target.value)}
                        />
                        <Button size="sm" onClick={handleSave} disabled={saving}>
                            {saving ? <Loader size={14} color="#fff" /> : 'Save'}
                        </Button>
                    </div>
                )}
            </TableCell>
        </TableRow>
    );
}

// One Excel row per issued item, so a person's / the whole list's data stays filterable in Excel.
function exportIssuesToExcel(rows: AccessoryIssueRow[], fileName: string) {
    if (!rows.length) {
        toast.error('Nothing to download');
        return;
    }
    const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString() : '');
    const lines = rows
        .flatMap((issue) => issue.items.map((it) => ({ issue, it })))
        .sort((a, b) => byDueSoonest(daysLeft(a.it) ?? Infinity, daysLeft(b.it) ?? Infinity));
    const data = lines.map(({ issue, it }) => {
        const days = daysLeft(it);
        return {
            'Employee Code': issue.employeeCode,
            'Employee Name': issue.employeeName,
            'Department': it.department || '',
            'Product': it.productName,
            'Serial No': it.serialNo || '',
            'UOM': it.uom || '',
            'Issued Qty': it.issuedQuantity,
            'Reusable Returned': it.reusableQty,
            'Unusable Returned': it.unusableQty,
            'Pending Qty': Math.max(0, it.issuedQuantity - it.reusableQty - it.unusableQty),
            'Item Status': it.status,
            'Issue Status': issue.status,
            'Issue Date': showDate(issue.createdAt),
            'Issued Time': showTime(issue.createdAt),
            'Expiry Date': showDate(it.expiryDate),
            'Days Left': days ?? '',
            'Due Status': days === null ? '' : dueText(days),
            'Times Reissued': it.reissueLog?.length || 0,
            'Last Reissued': fmt(it.reissueLog?.[it.reissueLog.length - 1]?.at),
            'Issued By': issue.issuedBy || '',
            'Issue Remarks': issue.remarks || '',
            'Last Returned': fmt(it.returnedAt),
            'Return Remarks': it.returnRemarks || '',
        };
    });
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = Object.keys(data[0] || {}).map((k) => ({ wch: Math.max(12, k.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Employee Loans');
    XLSX.writeFile(wb, `${fileName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

const safeName = (v: string) => v.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export default () => {
    const navigate = useNavigate();
    const [issues, setIssues] = useState<AccessoryIssueRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [activeIssue, setActiveIssue] = useState<AccessoryIssueRow | null>(null);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [expiryMonth, setExpiryMonth] = useState(''); // YYYY-MM

    // Search across employee, product, serial no, department and issuer.
    const q = search.trim();
    // With a month picked, only the items still pending and expiring in it are shown.
    const inMonth = (item: AccessoryIssueItemRow) => {
        if (daysLeft(item) === null) return false;
        const d = new Date(item.expiryDate!);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === expiryMonth;
    };
    const monthIssues = expiryMonth
        ? issues.map((i) => ({ ...i, items: i.items.filter(inMonth) })).filter((i) => i.items.length)
        : issues;
    const filteredIssues = monthIssues.filter((issue) => {
        if (statusFilter !== 'all' && issue.status !== statusFilter) return false;
        if (!q) return true;
        return smartMatch([
            issue.employeeCode, issue.employeeName, issue.issuedBy,
            ...issue.items.flatMap((i) => [i.productName, i.serialNo, i.department, i.departmentHead]),
        ], q);
    }).sort((a, b) => byDueSoonest(leastDaysLeft(a), leastDaysLeft(b)));

    const load = async () => {
        setLoading(true);
        const data = await fetchAccessoryIssues();
        setIssues(data);
        setLoading(false);
        // Keep the open dialog's data fresh after a return is recorded
        setActiveIssue((prev) => (prev ? data.find((i) => i.id === prev.id) || null : null));
    };

    useEffect(() => {
        load();
    }, []);

    const handleSync = async () => {
        setSyncing(true);
        try {
            const result = await syncHrEmployeesNow();
            toast.success(`Synced ${result.synced ?? 0} employee(s) from HR`);
        } catch (error: any) {
            toast.error(error.message || 'Sync failed');
        } finally {
            setSyncing(false);
        }
    };

    return (
        <div className="space-y-4">
            <Heading heading="Employee Loan Tracker" subtext="Items issued to employees — reusable returns restock, unusable returns are written off">
                <PackageCheck className="size-6 text-primary" />
            </Heading>

            <div className="flex flex-wrap justify-end gap-2 px-4">
                <Input
                    className="w-64 mr-auto"
                    placeholder="Search employee, product, serial no, dept..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
                <label className="flex items-center gap-2 text-sm text-muted-foreground whitespace-nowrap">
                    Expiry month
                    <Input type="month" className="w-40" value={expiryMonth} onChange={(e) => setExpiryMonth(e.target.value)} />
                </label>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All statuses</SelectItem>
                        <SelectItem value="Issued">Issued</SelectItem>
                        <SelectItem value="Partially Returned">Partially Returned</SelectItem>
                        <SelectItem value="Closed">Closed</SelectItem>
                    </SelectContent>
                </Select>
                <Button variant="outline" onClick={() => exportIssuesToExcel(filteredIssues, expiryMonth ? `Employee_Loans_Expiring_${expiryMonth}` : 'Employee_Loans')} disabled={loading || !filteredIssues.length}>
                    <Download className="size-4 mr-2" /> Download Excel
                </Button>
                <Button variant="outline" onClick={handleSync} disabled={syncing}>
                    <RotateCw className={`size-4 mr-2 ${syncing ? 'animate-spin' : ''}`} /> Sync HR Employees
                </Button>
                <Button onClick={() => navigate('/accessory-tracking/new')}>
                    <Plus className="size-4 mr-2" /> Issue Accessory
                </Button>
            </div>

            <div className="border rounded-md mx-4">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Customer</TableHead>
                            <TableHead>Department</TableHead>
                            <TableHead>Products</TableHead>
                            <TableHead>Issue Date</TableHead>
                            <TableHead>Issued Time</TableHead>
                            <TableHead>Expiry Date</TableHead>
                            <TableHead>Issued By</TableHead>
                            <TableHead>Remarks</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Return Date</TableHead>
                            <TableHead></TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {loading ? (
                            <TableRow><TableCell colSpan={11} className="text-center py-6"><Loader size={20} /></TableCell></TableRow>
                        ) : filteredIssues.length === 0 ? (
                            <TableRow><TableCell colSpan={11} className="text-center py-6 text-muted-foreground">No matching accessory issues</TableCell></TableRow>
                        ) : (
                            filteredIssues.map((issue) => {
                                // Only shown once every item is back (Reusable or Unusable) — not for a
                                // still-open or partially-returned issue.
                                const returnedAt = issue.status === 'Closed'
                                    ? issue.items.reduce<string | null>((latest, it) => (
                                        it.returnedAt && (!latest || it.returnedAt > latest) ? it.returnedAt : latest
                                    ), null)
                                    : null;
                                return (
                                    <TableRow key={issue.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setActiveIssue(issues.find((i) => i.id === issue.id)!)}>
                                        <TableCell>{issue.employeeCode} — {issue.employeeName}</TableCell>
                                        <TableCell>{[...new Set(issue.items.map((i) => i.department).filter(Boolean))].join(', ') || '-'}</TableCell>
                                        <TableCell>{issue.items.map((i) => `${i.productName}${i.serialNo ? ` [${i.serialNo}]` : ''} x${i.issuedQuantity}`).join(', ')}</TableCell>
                                        <TableCell className="whitespace-nowrap">{showDate(issue.createdAt)}</TableCell>
                                        <TableCell className="whitespace-nowrap">{showTime(issue.createdAt)}</TableCell>
                                        <TableCell>
                                            <ExpiryCell item={issue.items.find((i) => (daysLeft(i) ?? Infinity) === leastDaysLeft(issue))} />
                                        </TableCell>
                                        <TableCell>{issue.issuedBy || '-'}</TableCell>
                                        <TableCell className="max-w-48 truncate" title={issue.remarks || ''}>{issue.remarks || '-'}</TableCell>
                                        <TableCell><StatusBadge status={issue.status} /></TableCell>
                                        <TableCell>{returnedAt ? new Date(returnedAt).toLocaleString() : '-'}</TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-1.5">
                                                <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setActiveIssue(issues.find((i) => i.id === issue.id)!); }}>
                                                    View / Return
                                                </Button>
                                                <Button
                                                    size="icon"
                                                    variant="outline"
                                                    className="size-8"
                                                    title={`Download all records of ${issue.employeeName}`}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        exportIssuesToExcel(
                                                            issues.filter((i) => i.employeeCode === issue.employeeCode),
                                                            `Employee_Loan_${safeName(`${issue.employeeCode}_${issue.employeeName}`)}`
                                                        );
                                                    }}
                                                >
                                                    <Download className="size-4" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                );
                            })
                        )}
                    </TableBody>
                </Table>
            </div>

            <Dialog open={!!activeIssue} onOpenChange={(open) => !open && setActiveIssue(null)}>
                <DialogContent className="sm:max-w-5xl max-h-[90vh] overflow-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {activeIssue && `${activeIssue.employeeCode} — ${activeIssue.employeeName}`}
                        </DialogTitle>
                        {activeIssue && (
                            <div className="text-sm text-muted-foreground space-y-0.5">
                                <div>Issued {new Date(activeIssue.createdAt).toLocaleString()}{activeIssue.issuedBy ? ` by ${activeIssue.issuedBy}` : ''}</div>
                                {activeIssue.remarks && <div>Remarks: {activeIssue.remarks}</div>}
                            </div>
                        )}
                    </DialogHeader>
                    {activeIssue && (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Product</TableHead>
                                    <TableHead>Issued</TableHead>
                                    <TableHead>Reusable</TableHead>
                                    <TableHead>Unusable</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Expiry</TableHead>
                                    <TableHead>Last Returned</TableHead>
                                    <TableHead>Process Return</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {activeIssue.items.map((item) => (
                                    <ReturnItemRow key={item.id} issueId={activeIssue.id} item={item} onDone={load} />
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
};
