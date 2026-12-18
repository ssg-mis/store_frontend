import { useEffect, useMemo, useState } from 'react';
import { Handshake } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import Heading from '../element/Heading';
import DataTable from '../element/DataTable';
import { fetchLoanParties } from '@/lib/fetchers';
import { formatDate } from '@/lib/utils';
import { LoanPartyLink } from '../element/EntityLinks';
import { Badge, Stat, fmtMoney, fmtMoneyCompact, fmtQty } from '../detail/DetailKit';

interface Party {
    name: string;
    entries: number;
    products: number;
    outQty: number;
    inQty: number;
    balanceQty: number;
    outAmount: number;
    inAmount: number;
    balanceAmount: number;
    lastDate: string | null;
}

// Party-wise Loan Ledger: one row per party (indenter) with totals; click a party for the full ledger.
export default function LoanLedger() {
    const [parties, setParties] = useState<Party[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetchLoanParties()
            .then((rows) => setParties(rows || []))
            .catch((e) => console.error('Error loading loan parties:', e))
            .finally(() => setLoading(false));
    }, []);

    const totals = useMemo(
        () => parties.reduce((a, p) => ({ out: a.out + p.outQty, inn: a.inn + p.inQty, bal: a.bal + p.balanceQty, amt: a.amt + p.balanceAmount, open: a.open + (p.balanceQty > 0 ? 1 : 0) }), { out: 0, inn: 0, bal: 0, amt: 0, open: 0 }),
        [parties]
    );

    const columns: ColumnDef<Party>[] = [
        { accessorKey: 'name', header: 'Party (Indenter)', cell: ({ getValue }: any) => <LoanPartyLink value={getValue()} /> },
        { accessorKey: 'products', header: 'Products' },
        { accessorKey: 'entries', header: 'Entries' },
        { accessorKey: 'outQty', header: 'Issued Qty', cell: ({ getValue }: any) => fmtQty(getValue()) },
        { accessorKey: 'inQty', header: 'Returned Qty', cell: ({ getValue }: any) => fmtQty(getValue()) },
        {
            accessorKey: 'balanceQty',
            header: 'Outstanding Qty',
            cell: ({ getValue }: any) => <Badge tone={getValue() > 0 ? 'red' : 'green'}>{fmtQty(getValue())}</Badge>,
        },
        { accessorKey: 'outAmount', header: 'Issued Amount', cell: ({ getValue }: any) => fmtMoney(getValue()) },
        { accessorKey: 'balanceAmount', header: 'Outstanding Amount', cell: ({ getValue }: any) => fmtMoney(getValue()) },
        { accessorKey: 'lastDate', header: 'Last Activity', cell: ({ getValue }: any) => (getValue() ? formatDate(new Date(getValue())) : '—') },
    ];

    return (
        <div>
            <Heading heading="Loan Ledger" subtext="Party-wise loan out / return ledger (click a party for the full ledger)">
                <Handshake size={50} className="text-primary" />
            </Heading>
            <div className="grid grid-cols-2 gap-3 px-5 pb-3 md:grid-cols-5">
                <Stat label="Parties" value={parties.length} />
                <Stat label="Parties with Balance" value={totals.open} tone="red" />
                <Stat label="Total Issued" value={fmtQty(totals.out)} tone="amber" />
                <Stat label="Total Returned" value={fmtQty(totals.inn)} tone="green" />
                <Stat label="Outstanding Value" value={fmtMoneyCompact(totals.amt)} title={fmtMoney(totals.amt)} tone={totals.amt > 0 ? 'red' : 'green'} sub="at entered rates" />
            </div>
            <DataTable data={parties} columns={columns} searchFields={['name']} dataLoading={loading} />
        </div>
    );
}
