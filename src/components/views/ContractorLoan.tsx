import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { PackageOpen } from 'lucide-react';
import Heading from '../element/Heading';
import DataTable from '../element/DataTable';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { toast } from 'sonner';
import { fetchFromSupabasePaginated, fetchIndenters, postToSheet } from '@/lib/fetchers';
import { debounce, formatDate, formatFirmName } from '@/lib/utils';
import { ContractorLink, IndentLink, ProductLink } from '../element/EntityLinks';
import UomText from '../element/UomText';

interface Row {
    id: number;
    indentNo: string;
    date: string;
    contractor: string;
    firm: string;
    department: string;
    indenter: string;
    product: string;
    quantity: number;
    uom: string;
    rate: number | null;
}

export function EditableCell({ value, type = 'text', placeholder, listId, onSave }: { value: string | number | null; type?: 'text' | 'number'; placeholder?: string; listId?: string; onSave: (v: string) => Promise<boolean> }) {
    const initial = value === null || value === undefined ? '' : String(value);
    const [val, setVal] = useState(initial);
    const [saving, setSaving] = useState(false);
    useEffect(() => setVal(initial), [initial]);
    const commit = async () => {
        if (val.trim() === initial.trim()) return;
        setSaving(true);
        const ok = await onSave(val.trim());
        setSaving(false);
        if (!ok) setVal(initial);
    };
    return (
        <input
            type={type}
            min={type === 'number' ? 0 : undefined}
            step={type === 'number' ? 'any' : undefined}
            list={listId}
            value={val}
            placeholder={placeholder}
            disabled={saving}
            onChange={(e) => setVal(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') { setVal(initial); (e.target as HTMLInputElement).blur(); }
            }}
            className="h-8 w-32 rounded border border-input bg-background px-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
        />
    );
}

const TYPES = {
    'contractor-loan-out': { type: 'Contractor Loan Out', title: 'Contractor Loan Out', subtext: 'Material issued to contractors', qtyHeader: 'Issued Qty' },
    'contractor-loan-in': { type: 'Contractor Loan In', title: 'Contractor Loan In', subtext: 'Material returned by contractors', qtyHeader: 'Returned Qty' },
} as const;

type TabKey = keyof typeof TYPES;

function ContractorTable({ tab }: { tab: TabKey }) {
    const cfg = TYPES[tab];
    const [rows, setRows] = useState<Row[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [searching, setSearching] = useState(false);
    const abortRef = useRef<AbortController | null>(null);
    const [indenters, setIndenters] = useState<string[]>([]);
    useEffect(() => {
        fetchIndenters().then((u) => setIndenters(u.map((x) => x.name)));
    }, []);

    const saveField = async (id: number, field: 'rate' | 'indenterName', raw: string): Promise<boolean> => {
        if (field === 'indenterName' && !raw) {
            toast.error('Indenter name cannot be empty');
            return false;
        }
        if (field === 'rate' && raw !== '' && (isNaN(Number(raw)) || Number(raw) < 0)) {
            toast.error('Enter a valid rate');
            return false;
        }
        const value = field === 'rate' ? (raw === '' ? null : Number(raw)) : raw;
        const res = await postToSheet([{ id, [field]: value } as any], 'update', 'INDENT');
        if (!res.success) {
            toast.error(`Failed to update ${field === 'rate' ? 'rate' : 'indenter'}`);
            return false;
        }
        setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field === 'rate' ? 'rate' : 'indenter']: value } as Row : r)));
        toast.success(field === 'rate' ? 'Rate updated' : 'Indenter updated');
        return true;
    };

    const load = useCallback(
        async (pageValue = 1, query = '') => {
            abortRef.current?.abort();
            const controller = new AbortController();
            abortRef.current = controller;
            setSearching(true);
            try {
                const data: any = await fetchFromSupabasePaginated(
                    'indent',
                    '*',
                    { column: 'createdAt', options: { ascending: false } },
                    undefined,
                    undefined,
                    { page: pageValue, limit: 50, search: query, indentType: [cfg.type], abortSignal: controller.signal }
                );
                if (controller.signal.aborted) return;
                if (data?.items) {
                    setRows(
                        data.items.map((r: any) => ({
                            id: r.id,
                            indentNo: r.indentNumber || '',
                            date: r.createdAt ? formatDate(new Date(r.createdAt)) : '',
                            contractor: r.contractorName || '',
                            firm: r.firm || 'N/A',
                            department: r.department || '',
                            indenter: r.indenterName || '',
                            product: r.productName || '',
                            quantity: r.quantity || 0,
                            uom: r.uom || '',
                            rate: r.rate ?? null,
                        }))
                    );
                    setTotal(data.total ?? data.items.length);
                }
            } catch (e: any) {
                if (e?.name !== 'AbortError') console.error('Error loading contractor loan list:', e);
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                    setSearching(false);
                }
            }
        },
        [cfg.type]
    );

    useEffect(() => {
        setPage(1);
        load(1, search);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load]);

    const debouncedSearch = useMemo(
        () =>
            debounce((q: string) => {
                setSearch(q);
                setPage(1);
                load(1, q);
            }, 400),
        [load]
    );

    const columns: ColumnDef<Row>[] = [
        { accessorKey: 'indentNo', header: 'Indent No.', cell: ({ getValue }: any) => <IndentLink value={getValue()} /> },
        { accessorKey: 'date', header: 'Date' },
        { accessorKey: 'contractor', header: 'Contractor', cell: ({ getValue }: any) => (getValue() ? <ContractorLink value={getValue()} /> : '-') },
        { accessorKey: 'firm', header: 'Firm', cell: ({ getValue }: any) => <span title={getValue()}>{formatFirmName(getValue())}</span> },
        { accessorKey: 'department', header: 'Department' },
        {
            accessorKey: 'indenter',
            header: 'Indenter',
            cell: ({ row }: any) => (
                <EditableCell value={row.original.indenter} listId="contractor-indenters" placeholder="Indenter" onSave={(v) => saveField(row.original.id, 'indenterName', v)} />
            ),
        },
        { accessorKey: 'product', header: 'Product', cell: ({ getValue }: any) => <ProductLink value={getValue()} /> },
        { accessorKey: 'quantity', header: cfg.qtyHeader },
        { accessorKey: 'uom', header: 'UOM', cell: ({ getValue }: any) => <UomText uom={getValue()} /> },
        {
            accessorKey: 'rate',
            header: 'Rate',
            cell: ({ row }: any) => (
                <EditableCell type="number" value={row.original.rate} placeholder="0.00" onSave={(v) => saveField(row.original.id, 'rate', v)} />
            ),
        },
    ];

    return (
        <>
        <datalist id="contractor-indenters">
            {indenters.map((n) => (
                <option key={n} value={n} />
            ))}
        </datalist>
        <DataTable
            data={rows}
            columns={columns}
            searchFields={['indentNo', 'contractor', 'product', 'department', 'indenter', 'firm']}
            dataLoading={loading}
            isSearching={searching}
            totalCount={total}
            currentPage={page}
            onPageChange={(p: number) => {
                setPage(p);
                load(p, search);
            }}
            onSearchChange={debouncedSearch}
            pagination={true}
            pageSize={50}
        />
        </>
    );
}

export default function ContractorLoan({ initialTab = 'contractor-loan-out' }: { initialTab?: string }) {
    const [tab, setTab] = useState<TabKey>(initialTab in TYPES ? (initialTab as TabKey) : 'contractor-loan-out');
    useEffect(() => {
        if (initialTab in TYPES) setTab(initialTab as TabKey);
    }, [initialTab]);

    return (
        <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="w-full">
            <div className="px-5 pt-4">
                <TabsList className="grid w-full grid-cols-2 shadow-sm border">
                    <TabsTrigger value="contractor-loan-out">Contractor Loan Out</TabsTrigger>
                    <TabsTrigger value="contractor-loan-in">Contractor Loan In</TabsTrigger>
                </TabsList>
            </div>
            {(Object.keys(TYPES) as TabKey[]).map((k) => (
                <TabsContent key={k} value={k}>
                    <Heading heading={TYPES[k].title} subtext={TYPES[k].subtext}>
                        <PackageOpen size={50} className="text-primary" />
                    </Heading>
                    <ContractorTable tab={k} />
                </TabsContent>
            ))}
        </Tabs>
    );
}
