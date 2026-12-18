import { useEffect, useMemo, useState } from 'react';
import { BookUser } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import Heading from '../element/Heading';
import DataTable from '../element/DataTable';
import { fetchPartyLedgerList } from '@/lib/fetchers';
import { formatDate } from '@/lib/utils';
import { VendorLink } from '../element/EntityLinks';
import { Stat, fmtMoney, fmtMoneyCompact } from '../detail/DetailKit';

interface Party {
    name: string;
    pos: number;
    activePos: number;
    completedPos: number;
    totalAmount: number;
    receivedAmount: number;
    billedAmount: number;
    pendingAmount: number;
    lastPoDate: string | null;
}

// Party (vendor) ledger list. Click a party to open its full ledger: POs, products supplied, deliveries.
export default function PartyLedger() {
    const [parties, setParties] = useState<Party[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetchPartyLedgerList()
            .then((rows) => setParties(rows || []))
            .catch((e) => console.error('Error loading party ledger:', e))
            .finally(() => setLoading(false));
    }, []);

    const totals = useMemo(
        () => parties.reduce((a, p) => ({ po: a.po + p.totalAmount, rec: a.rec + p.receivedAmount, pend: a.pend + p.pendingAmount, bill: a.bill + p.billedAmount }), { po: 0, rec: 0, pend: 0, bill: 0 }),
        [parties]
    );

    const money = ({ getValue }: any) => fmtMoney(getValue());
    const columns: ColumnDef<Party>[] = [
        { accessorKey: 'name', header: 'Party', cell: ({ getValue }: any) => <VendorLink value={getValue()} /> },
        { accessorKey: 'pos', header: 'Total POs' },
        { accessorKey: 'activePos', header: 'Active POs' },
        { accessorKey: 'completedPos', header: 'Completed POs' },
        { accessorKey: 'totalAmount', header: 'PO Value', cell: money },
        { accessorKey: 'receivedAmount', header: 'Received Value', cell: money },
        { accessorKey: 'pendingAmount', header: 'Pending Value', cell: ({ getValue }: any) => <span className={getValue() > 0 ? 'font-semibold text-red-600' : ''}>{fmtMoney(getValue())}</span> },
        { accessorKey: 'billedAmount', header: 'Billed Amount', cell: money },
        { accessorKey: 'lastPoDate', header: 'Last PO', cell: ({ getValue }: any) => (getValue() ? formatDate(new Date(getValue())) : '—') },
    ];

    return (
        <div>
            <Heading heading="Party Ledger" subtext="Vendor-wise ledger. Click a party to see its full ledger">
                <BookUser size={50} className="text-primary" />
            </Heading>
            <div className="grid grid-cols-2 gap-3 px-5 pb-3 md:grid-cols-3 xl:grid-cols-5">
                <Stat label="Parties" value={parties.length} />
                <Stat label="Total PO Value" value={fmtMoneyCompact(totals.po)} title={fmtMoney(totals.po)} />
                <Stat label="Received Value" value={fmtMoneyCompact(totals.rec)} title={fmtMoney(totals.rec)} tone="green" />
                <Stat label="Pending Value" value={fmtMoneyCompact(totals.pend)} title={fmtMoney(totals.pend)} tone="red" />
                <Stat label="Billed Amount" value={fmtMoneyCompact(totals.bill)} title={fmtMoney(totals.bill)} tone="amber" />
            </div>
            <DataTable data={parties} columns={columns} searchFields={['name']} dataLoading={loading} />
        </div>
    );
}
