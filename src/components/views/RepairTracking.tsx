import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Plus, Wrench } from 'lucide-react';
import { ClipLoader as Loader } from 'react-spinners';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { fetchRepairs, receiveRepairIn, updateRepairNote, type RepairOrderRow } from '@/lib/fetchers';
import { useSheets } from '@/context/SheetsContext';
import Heading from '../element/Heading';
import { smartMatch } from '@/lib/smartSearch';

const statusClasses: Record<string, string> = {
    'Under Repair': 'bg-orange-100 text-orange-800',
    'Partially Received': 'bg-blue-100 text-blue-800',
    Closed: 'bg-green-100 text-green-800',
};

const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString() : '-');
const fmtAmt = (n: number) => `₹${(n || 0).toLocaleString('en-IN')}`;

const isOverdue = (r: RepairOrderRow) =>
    r.status !== 'Closed' && !!r.expectedReturn && new Date(r.expectedReturn).setHours(23, 59, 59, 999) < Date.now(); // not overdue on the due day itself

// Type a note against the status; it saves on Enter or on clicking outside.
const StatusNote = ({ id, note, onSaved }: { id: number; note: string | null; onSaved: (note: string | null) => void }) => {
    const [value, setValue] = useState(note || '');

    const save = async () => {
        if (value.trim() === (note || '')) return;
        try {
            const { statusNote } = await updateRepairNote(id, value);
            toast.success('Note saved');
            onSaved(statusNote);
        } catch (error: any) {
            toast.error(error.message || 'Failed to save note');
        }
    };

    return (
        <div className="mx-auto mt-1 w-44 space-y-1">
            <Input
                className="h-8 w-full px-2 text-xs md:text-xs"
                placeholder="Type note..."
                maxLength={500}
                title={value}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && save()}
            />
            {value.trim() !== (note || '') && (
                <Button size="sm" className="h-7 w-full text-xs" onClick={save}>
                    Save
                </Button>
            )}
        </div>
    );
};

export default () => {
    const navigate = useNavigate();
    const { updateInventorySheet } = useSheets();
    const [rows, setRows] = useState<RepairOrderRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [active, setActive] = useState<RepairOrderRow | null>(null);
    const [qty, setQty] = useState('');
    const [amount, setAmount] = useState('');
    const [remarks, setRemarks] = useState('');
    const [saving, setSaving] = useState(false);

    const load = async () => {
        setLoading(true);
        setRows(await fetchRepairs());
        setLoading(false);
    };
    useEffect(() => { load(); }, []);

    const openIn = (r: RepairOrderRow) => {
        setActive(r);
        setQty(String(r.quantity - r.receivedQty));
        setAmount('');
        setRemarks('');
    };

    const handleReceive = async () => {
        if (!active) return;
        const q = parseFloat(qty) || 0;
        const remaining = active.quantity - active.receivedQty;
        if (q <= 0 || q > remaining + 0.0001) {
            toast.error(`Enter a quantity between 0 and ${remaining}`);
            return;
        }
        setSaving(true);
        try {
            await receiveRepairIn(active.id, { quantity: q, actualAmount: parseFloat(amount) || 0, remarks });
            toast.success('Repair In recorded — added back to stock');
            setActive(null);
            await load();
            updateInventorySheet(true);
        } catch (error: any) {
            toast.error(error.message || 'Failed');
        } finally {
            setSaving(false);
        }
    };

    const q = search.trim();
    const filtered = rows.filter((r) => {
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (!q) return true;
        return smartMatch([r.productName, r.party, r.department, r.departmentHead, r.serialNo], q);
    });

    return (
        <div className="space-y-4">
            <Heading heading="Repair" subtext="Material sent out for repair — Repair In adds it back to stock">
                <Wrench className="size-6 text-primary" />
            </Heading>

            <div className="flex flex-wrap justify-end gap-2 px-4">
                <Input className="w-64 mr-auto" placeholder="Search material, party, department..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All statuses</SelectItem>
                        <SelectItem value="Under Repair">Under Repair</SelectItem>
                        <SelectItem value="Partially Received">Partially Received</SelectItem>
                        <SelectItem value="Closed">Closed</SelectItem>
                    </SelectContent>
                </Select>
                <Button onClick={() => navigate('/repair/new')}><Plus className="size-4 mr-2" /> Repair Out</Button>
            </div>

            <div className="border rounded-md mx-4 overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Sent On</TableHead>
                            <TableHead>Department / Head</TableHead>
                            <TableHead>Material</TableHead>
                            <TableHead>Photo</TableHead>
                            <TableHead>Qty (Back / Sent)</TableHead>
                            <TableHead>Party</TableHead>
                            <TableHead>Transport</TableHead>
                            <TableHead>Expected / Actual Amount</TableHead>
                            <TableHead>Expected Return</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead></TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {loading ? (
                            <TableRow><TableCell colSpan={11} className="text-center py-6"><Loader size={20} /></TableCell></TableRow>
                        ) : filtered.length === 0 ? (
                            <TableRow><TableCell colSpan={11} className="text-center py-6 text-muted-foreground">No repair entries</TableCell></TableRow>
                        ) : filtered.map((r) => (
                            <TableRow key={r.id}>
                                <TableCell>{fmtDate(r.createdAt)}<div className="text-xs text-muted-foreground">{r.sentBy || ''}</div></TableCell>
                                <TableCell>{r.department}<div className="text-xs text-muted-foreground">{r.departmentHead}</div></TableCell>
                                <TableCell className="min-w-56 max-w-80 whitespace-normal break-words">
                                    {r.productName}
                                    {r.serialNo && <div className="text-xs text-muted-foreground">S/N: {r.serialNo}</div>}
                                    {r.remarks && <div className="text-xs italic text-muted-foreground">"{r.remarks}"</div>}
                                </TableCell>
                                <TableCell>
                                    {r.photo ? (
                                        <a href={r.photo} target="_blank" rel="noopener noreferrer" className="inline-block">
                                            <img src={r.photo} alt={r.productName} className="size-12 rounded border object-cover" />
                                        </a>
                                    ) : (
                                        <span className="text-muted-foreground">-</span>
                                    )}
                                </TableCell>
                                <TableCell>{r.receivedQty} / {r.quantity} {r.uom}</TableCell>
                                <TableCell>{r.party}</TableCell>
                                <TableCell>
                                    {r.transportMode || '-'}
                                    {r.vehicleNo && <div className="text-xs text-muted-foreground">{r.vehicleNo}</div>}
                                </TableCell>
                                <TableCell>{fmtAmt(r.expectedAmount)} / {r.actualAmount ? fmtAmt(r.actualAmount) : '-'}</TableCell>
                                <TableCell>
                                    {fmtDate(r.expectedReturn)}
                                    {r.expectedDays > 0 && <div className="text-xs text-muted-foreground">{r.expectedDays} day(s)</div>}
                                    {isOverdue(r) && <div className="text-xs font-medium text-red-600">Overdue</div>}
                                </TableCell>
                                <TableCell>
                                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${statusClasses[r.status] || ''}`}>{r.status}</span>
                                    <StatusNote id={r.id} note={r.statusNote} onSaved={(statusNote) => setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, statusNote } : x)))} />
                                </TableCell>
                                <TableCell>
                                    {r.status !== 'Closed' && <Button size="sm" variant="outline" onClick={() => openIn(r)}>Repair In</Button>}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>

            <Dialog open={!!active} onOpenChange={(o) => !o && setActive(null)}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Repair In — {active?.productName}</DialogTitle>
                        {active && <div className="text-sm text-muted-foreground">From {active.party} · {active.quantity - active.receivedQty} {active.uom} pending</div>}
                    </DialogHeader>
                    <div className="space-y-3">
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Quantity received</label>
                            <Input type="number" step="any" value={qty} onChange={(e) => setQty(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Actual amount paid (₹)</label>
                            <Input type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Remarks</label>
                            <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} />
                        </div>
                        <Button className="w-full" onClick={handleReceive} disabled={saving}>
                            {saving ? <Loader size={16} color="#fff" /> : 'Receive & add to stock'}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
};
