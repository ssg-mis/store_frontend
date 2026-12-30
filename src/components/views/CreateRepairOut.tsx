import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Plus, Trash, Wrench } from 'lucide-react';
import { ClipLoader as Loader } from 'react-spinners';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelectContent } from '../element/SearchableSelectContent';
import { createRepairOut, fetchDepartments, fetchDepartmentHeads, fetchVendors, uploadFile } from '@/lib/fetchers';
import { useSheets } from '@/context/SheetsContext';
import Heading from '../element/Heading';

type Line = {
    department: string;
    departmentHead: string;
    productName: string;
    uom: string;
    firm: string;
    serialNo: string;
    quantity: string;
    party: string;
    expectedAmount: string;
    expectedDays: string;
    expectedReturn: string; // YYYY-MM-DD, kept in step with expectedDays
    photo?: File;
    transportMode: string;
    vehicleNo: string;
    remarks: string;
    key: number;
};

let nextKey = 0;
const emptyLine = (prev?: Line): Line => ({
    key: nextKey++,
    department: prev?.department || '',
    departmentHead: prev?.departmentHead || '',
    productName: '',
    uom: '',
    firm: '',
    serialNo: '',
    quantity: '1',
    party: prev?.party || '',
    expectedAmount: '',
    expectedDays: '',
    expectedReturn: '',
    transportMode: prev?.transportMode || '',
    vehicleNo: prev?.vehicleNo || '',
    remarks: '',
});

const TRANSPORT_MODES = ['By Hand', 'Company Vehicle', 'Courier', 'Transport'];

const pad = (n: number) => String(n).padStart(2, '0');
const toDateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Days and date are two ways of entering the same thing; changing one fills the other.
const fromDays = (days: string) => {
    const n = parseInt(days);
    if (!(n > 0)) return { expectedDays: days, expectedReturn: '' };
    const d = new Date();
    d.setDate(d.getDate() + n);
    return { expectedDays: days, expectedReturn: toDateValue(d) };
};
const fromDate = (date: string) => {
    if (!date) return { expectedDays: '', expectedReturn: '' };
    const days = Math.round((Date.parse(date) - Date.parse(toDateValue(new Date()))) / 86400000);
    return { expectedDays: String(Math.max(0, days)), expectedReturn: date };
};

const SearchSelect = ({ value, options, placeholder, onChange }: {
    value: string;
    options: string[];
    placeholder: string;
    onChange: (value: string) => void;
}) => (
    <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full min-w-0">
            <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SearchableSelectContent searchPlaceholder={`${placeholder}...`}>
            {[...new Set(options.filter(Boolean))].map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
        </SearchableSelectContent>
    </Select>
);

export default () => {
    const navigate = useNavigate();
    const { inventorySheet, updateInventorySheet } = useSheets();
    const [departments, setDepartments] = useState<string[]>([]);
    const [heads, setHeads] = useState<string[]>([]);
    const [vendors, setVendors] = useState<string[]>([]);
    const [lines, setLines] = useState<Line[]>([emptyLine()]);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        fetchDepartments().then((d: any[]) => setDepartments(d.filter((x) => x.isActive !== false).map((x) => x.name)));
        fetchDepartmentHeads().then((d: any[]) => setHeads(d.filter((x) => x.isActive !== false).map((x) => x.name)));
        fetchVendors().then((v: any[]) => setVendors(v.map((x) => x.vendorName)));
        updateInventorySheet(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const materials = useMemo(
        () => [...new Set((inventorySheet || []).map((i: any) => i.itemName).filter(Boolean))] as string[],
        [inventorySheet]
    );

    const update = (idx: number, patch: Partial<Line>) =>
        setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

    // Picking a material auto-fills its UOM and firm from the matching inventory row.
    const onMaterial = (idx: number, name: string) => {
        const line = lines[idx];
        const rows = ((inventorySheet || []) as any[]).filter(
            (i) => (i.itemName || '').toLowerCase().trim() === name.toLowerCase().trim()
        );
        const row = rows.find((r) => (r.departmentHead || '').toLowerCase() === line.departmentHead.toLowerCase()) || rows[0];
        update(idx, { productName: name, ...(row ? { uom: row.uom || '', firm: row.firmName || '' } : {}) });
    };

    const handleSubmit = async () => {
        for (const [i, l] of lines.entries()) {
            if (!l.department || !l.departmentHead || !l.productName || !l.party.trim() || !(parseFloat(l.quantity) > 0)) {
                toast.error(`Line ${i + 1}: Department, Department Head, Material, Party and Quantity are required`);
                return;
            }
        }
        setSubmitting(true);
        try {
            const photos = await Promise.all(
                lines.map((l) => (l.photo ? uploadFile(l.photo, 'indent_file', 'upload') : undefined))
            );
            await createRepairOut({
                items: lines.map((l, i) => ({
                    department: l.department,
                    departmentHead: l.departmentHead,
                    firm: l.firm || undefined,
                    productName: l.productName,
                    uom: l.uom,
                    serialNo: l.serialNo || undefined,
                    quantity: parseFloat(l.quantity),
                    party: l.party.trim(),
                    expectedAmount: parseFloat(l.expectedAmount) || 0,
                    expectedDays: parseInt(l.expectedDays) || 0,
                    expectedReturn: l.expectedReturn || undefined,
                    photo: photos[i],
                    transportMode: l.transportMode || undefined,
                    vehicleNo: l.vehicleNo.trim() || undefined,
                    remarks: l.remarks || undefined,
                })),
            });
            toast.success('Sent for repair');
            updateInventorySheet(true);
            navigate('/repair');
        } catch (error: any) {
            toast.error(error.message || 'Failed to save');
        } finally {
            setSubmitting(false);
        }
    };

    const field = (label: string, node: React.ReactNode) => (
        <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">{label}</label>
            {node}
        </div>
    );

    return (
        <div className="space-y-4 pb-8">
            <Heading heading="Repair Out" subtext="Send material to a party for repair">
                <Wrench className="size-6 text-primary" />
            </Heading>

            <datalist id="repair-parties">{vendors.map((v) => <option key={v} value={v} />)}</datalist>

            <div className="px-4 space-y-4">
                {lines.map((l, idx) => (
                    <div key={l.key} className="border rounded-md p-4 grid gap-3 md:grid-cols-3 lg:grid-cols-4">
                        {field('Department', (
                            <SearchSelect value={l.department} options={departments} placeholder="Search department"
                                onChange={(department) => update(idx, { department })} />
                        ))}
                        {field('Department Head (sending)', (
                            <SearchSelect value={l.departmentHead} options={heads} placeholder="Search department head"
                                onChange={(departmentHead) => update(idx, { departmentHead })} />
                        ))}
                        {field('Material Name', (
                            <SearchSelect value={l.productName} options={materials} placeholder="Search material"
                                onChange={(name) => onMaterial(idx, name)} />
                        ))}
                        {field(`Material Quantity${l.uom ? ` (${l.uom})` : ''}`, (
                            <Input type="number" step="any" value={l.quantity} onChange={(e) => update(idx, { quantity: e.target.value })} />
                        ))}
                        {field('Party (sent to)', (
                            <Input list="repair-parties" value={l.party} placeholder="Party / vendor name"
                                onChange={(e) => update(idx, { party: e.target.value })} />
                        ))}
                        {field('Expected Amount to be Paid (₹)', (
                            <Input type="number" step="any" value={l.expectedAmount} onChange={(e) => update(idx, { expectedAmount: e.target.value })} />
                        ))}
                        {field('Time to Get Repaired (days)', (
                            <Input type="number" value={l.expectedDays} onChange={(e) => update(idx, fromDays(e.target.value))} />
                        ))}
                        {field('Expected Return Date', (
                            <Input type="date" min={toDateValue(new Date())} value={l.expectedReturn}
                                onChange={(e) => update(idx, fromDate(e.target.value))} />
                        ))}
                        {field('Mode of Transport', (
                            <Select value={l.transportMode} onValueChange={(transportMode) => update(idx, { transportMode })}>
                                <SelectTrigger className="w-full min-w-0">
                                    <SelectValue placeholder="Select mode" />
                                </SelectTrigger>
                                <SelectContent>
                                    {TRANSPORT_MODES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        ))}
                        {field('Vehicle / Docket No (optional)', (
                            <Input value={l.vehicleNo} onChange={(e) => update(idx, { vehicleNo: e.target.value })} />
                        ))}
                        {field('Photo (optional)', (
                            <Input type="file" accept="image/*" onChange={(e) => update(idx, { photo: e.target.files?.[0] })} />
                        ))}
                        {field('Serial No (optional)', (
                            <Input value={l.serialNo} onChange={(e) => update(idx, { serialNo: e.target.value })} />
                        ))}
                        <div className="md:col-span-2 lg:col-span-3">
                            {field('Remarks (fault / issue)', (
                                <Input value={l.remarks} onChange={(e) => update(idx, { remarks: e.target.value })} />
                            ))}
                        </div>
                        <div className="flex items-end justify-end">
                            {lines.length > 1 && (
                                <Button variant="outline" size="sm" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}>
                                    <Trash className="size-4 mr-1" /> Remove
                                </Button>
                            )}
                        </div>
                    </div>
                ))}

                <div className="flex justify-between">
                    <Button variant="outline" onClick={() => setLines((p) => [...p, emptyLine(p[p.length - 1])])}>
                        <Plus className="size-4 mr-2" /> Add Material
                    </Button>
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => navigate('/repair')}>Cancel</Button>
                        <Button onClick={handleSubmit} disabled={submitting}>
                            {submitting ? <Loader size={16} color="#fff" /> : 'Send for Repair'}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
};
