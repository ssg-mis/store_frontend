import { useEffect, useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import Heading from '../element/Heading';
import DataTable from '../element/DataTable';
import UomText from '../element/UomText';
import { Pill } from '../ui/pill';
import { useSheets } from '@/context/SheetsContext';
import { ProductLink } from '../element/EntityLinks';
import { Stat } from '../detail/DetailKit';

interface Row {
    inventoryId: number | null;
    itemName: string;
    department: string;
    departmentHead: string;
    location: string;
    uom: string;
    minStock: number;
    stock: number;
    shortage: number;
}

// Items whose total stock has dropped below the Minimum Stock set in Master Data → Inventory.
export default function MinimumStock() {
    const { inventorySheet, inventoryLoading, updateInventorySheet } = useSheets();

    useEffect(() => {
        const id = setInterval(() => updateInventorySheet(true), 10000);
        return () => clearInterval(id);
    }, [updateInventorySheet]);

    const rows = useMemo<Row[]>(
        () =>
            inventorySheet
                .filter((i: any) => i.belowMin)
                .map((i: any) => {
                    const stock = Number(i.totalStock ?? i.current ?? 0);
                    const minStock = Number(i.minStock || 0);
                    return {
                        inventoryId: i.inventoryId || i.id || null,
                        itemName: i.itemName || 'Unknown Item',
                        department: i.department || 'N/A',
                        departmentHead: i.departmentHead || 'N/A',
                        location: i.location || '',
                        uom: i.uom || '-',
                        minStock,
                        stock,
                        shortage: Math.max(0, minStock - stock),
                    };
                })
                .sort((a, b) => b.shortage - a.shortage),
        [inventorySheet]
    );

    const outCount = rows.filter((r) => r.stock <= 0).length;

    const columns: ColumnDef<Row>[] = [
        { accessorKey: 'itemName', header: 'Item', cell: ({ getValue }: any) => <ProductLink value={getValue()} /> },
        { accessorKey: 'uom', header: 'UOM', cell: ({ getValue }: any) => <UomText uom={getValue()} /> },
        { accessorKey: 'department', header: 'Department' },
        { accessorKey: 'departmentHead', header: 'Dept Head' },
        { accessorKey: 'location', header: 'Location', cell: ({ getValue }) => (getValue() as string) || '—' },
        { accessorKey: 'minStock', header: 'Minimum Stock' },
        { accessorKey: 'stock', header: 'Current Stock' },
        { accessorKey: 'shortage', header: 'Shortage', cell: ({ getValue }: any) => <span className="font-semibold text-red-600">{getValue()}</span> },
        {
            id: 'status',
            header: 'Status',
            cell: ({ row }) => (row.original.stock <= 0 ? <Pill variant="reject">Out of Stock</Pill> : <Pill variant="pending">Below Minimum</Pill>),
        },
    ];

    return (
        <div>
            <Heading heading="Minimum Stock" subtext="Items whose stock is below the minimum level set in Master Data">
                <AlertTriangle size={50} className="text-primary" />
            </Heading>
            <div className="grid grid-cols-2 gap-3 px-5 pb-3 md:grid-cols-3">
                <Stat label="Items Below Minimum" value={rows.length} tone={rows.length ? 'red' : 'green'} />
                <Stat label="Out of Stock" value={outCount} tone={outCount ? 'red' : 'green'} />
                <Stat label="Total Shortage (qty)" value={rows.reduce((t, r) => t + r.shortage, 0).toLocaleString('en-IN')} tone="amber" />
            </div>
            <DataTable
                data={rows}
                columns={columns}
                dataLoading={inventoryLoading}
                searchFields={['itemName', 'department', 'departmentHead', 'location', 'uom']}
            />
        </div>
    );
}
