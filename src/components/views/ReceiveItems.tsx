import type { ColumnDef } from '@tanstack/react-table';
import { createPortal } from 'react-dom';
import { Fragment, useEffect, useState, useRef, useCallback, useMemo } from 'react';
import DataTable from '../element/DataTable';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { DownloadOutlined, UploadOutlined } from "@ant-design/icons";
import * as XLSX from 'xlsx';
import { uploadFile, fetchFromSupabasePaginated, fetchPoHiddenItems, type PoHiddenItems, postToSheet, fetchPaymentTerms, fetchWeightTolerance, updateReceivedPhotoApi } from '@/lib/fetchers';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogClose,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel } from '../ui/form';
import { PuffLoader as Loader } from 'react-spinners';
import { toast } from 'sonner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Input } from '../ui/input';
import { Truck, Search } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Tabs, TabsContent } from '../ui/tabs';
import { useAuth } from '@/context/AuthContext';
import Heading from '../element/Heading';
import { formatDate, debounce, formatFirmName, isWeightUom } from '@/lib/utils';
import { useSheets } from '@/context/SheetsContext';
import { Pill } from '../ui/pill';
import { IndentLink, POLink, VendorLink } from '../element/EntityLinks';
import { QtyStatusChip, fmtQ, qtyBalance } from '../element/QtyCompare';
import UomText from '../element/UomText';
import MakeText from '../element/MakeText';

interface ReceiveItemsData {
    id: number;
    poDate: string;
    poNumber: string;
    vendor: string;
    indentNumber: string;
    firm: string;
    product: string;
    make?: string;
    productCode: string;
    uom: string;
    quantity: number;
    rate?: number;
    receivedQty?: number;
    remainingQty?: number;
    poCopy: string;
    totalAmount?: number;
    quotationNo?: string;
    quotationDate?: string;
    transportType?: string;
    approvedActualTime?: number | null;
    leadTime?: string | null;
    indentQuantity?: number;
    indentUom?: string;
    receivedBefore?: number;
    orderedWeight?: number | null;
}

interface HistoryData {
    id?: number;
    poSpecification?: string;
    poRate?: number | null;
    receivedRate?: number | null;
    poPdf?: string;
    purchaseVerified?: boolean;
    purchaseVerifiedBy?: string;
    purchaseVerifiedAt?: string;
    purchaseRemark?: string;
    poMake?: string;
    receivedMake?: string;
    damageStatus?: string;
    damageRemark?: string;
    indentNumber: string;
    productCode: string;
    firm: string;
    poNumber: string;
    vendor: string;
    product: string;
    make?: string;
    uom: string;
    orderQuantity: number;
    receivedDate: string;
    receivedQuantity: number;
    purchaseReturn: number;
    damagedQuantity: number;
    remainingQty?: number;
    indentQuantity?: number;
    indentUom?: string;
    createdAtRaw?: string;
    grnNumber?: string;
    photoOfProduct: string;
    billStatus: string;
    billNumber: string;
    billAmount: number;
    typeOfBill?: string;
    paymentType?: string;
    discountAmount?: number;
    advanceAmount?: number;
    leadTimeToLiftMaterial?: string;
    photoOfBill: string;
    receiveType?: string;
    remark?: string;
    expectedWeight?: number | null;
    actualReceivedWeight?: number | null;
    weightVariance?: number | null;
    weightVariancePercent?: number | null;
    varianceReason?: string;
}

// Expected kg for `qty`, pro-rated from the indent's ordered weight; null when the item isn't weight-tracked.
const expectedWeightFor = (item: ReceiveItemsData | undefined, qty: number): number | null => {
    if (!item?.orderedWeight || !item.indentQuantity || isWeightUom(item.uom)) return null;
    return Math.round((item.orderedWeight / item.indentQuantity) * qty * 1000) / 1000;
};

const formatVariance = (variance?: number | null, percent?: number | null) => {
    if (variance === null || variance === undefined) return '—';
    const sign = variance > 0 ? '+' : '';
    return `${sign}${variance} kg${percent !== null && percent !== undefined ? ` (${sign}${percent}%)` : ''}`;
};

const ReceiveItems = () => {
    const [localIndentLoading, setLocalIndentLoading] = useState(false);
    const [localReceivedLoading, setLocalReceivedLoading] = useState(false);
    const { user } = useAuth();
    const [purchaseVerified, setPurchaseVerified] = useState(false);
    const [showPurchasePage, setShowPurchasePage] = useState(false);
    const canPurchaseVerify = !!(user as any)?.purchaseCheck || (user as any)?.role === 'ADMIN';
    const { updateIndentSheet, updateReceivedSheet, updateRelatedSheets } = useSheets();
    // Payment terms now come from the Payment Term master tab (not a hardcoded list).
    const [PAYMENT_TERMS, setPaymentTerms] = useState<string[]>([]);
    const [weightTolerance, setWeightTolerance] = useState(3);

    useEffect(() => {
        fetchWeightTolerance().then(setWeightTolerance);
    }, []);

    useEffect(() => {
        fetchPaymentTerms().then((data: any[]) =>
            setPaymentTerms((data || []).filter((t: any) => t.isActive !== false).map((t: any) => t.name))
        );
    }, []);

    const [tableData, setTableData] = useState<ReceiveItemsData[]>([]);
    const [historyData, setHistoryData] = useState<HistoryData[]>([]);
    const [selectedIndent, setSelectedIndent] = useState<ReceiveItemsData | null>(null);
    const [matchingIndents, setMatchingIndents] = useState<ReceiveItemsData[]>([]);
    const [poHidden, setPoHidden] = useState<PoHiddenItems | null>(null);
    const [openDialog, setOpenDialog] = useState(false);
    const [loading, setLoading] = useState(false);
    const [historyViewGroup, setHistoryViewGroup] = useState<{
        poNumber: string; vendor: string; receivedDate: string; billStatus: string; items: HistoryData[];
    } | null>(null);

    // Filter states (kept for FilterBar options)
    const [pendingFilters, setPendingFilters] = useState({
        product: 'All',
        vendor: 'All',
    });
    const [historyFilters, setHistoryFilters] = useState({
        product: 'All',
        vendor: 'All',
    });

    // Server-side pagination states
    const [pendingInitialLoading, setPendingInitialLoading] = useState(true);
    const [historyInitialLoading, setHistoryInitialLoading] = useState(true);
    const [pendingSearching, setPendingSearching] = useState(false);
    const [historySearching, setHistorySearching] = useState(false);
    const [pendingLoadingMore, setPendingLoadingMore] = useState(false);
    const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
    const [pendingTotal, setPendingTotal] = useState(0);
    const [historyTotal, setHistoryTotal] = useState(0);
    const [pendingPage, setPendingPage] = useState(1);
    const [historyPage, setHistoryPage] = useState(1);
    const [pendingSearch, setPendingSearch] = useState('');
    const [historySearch, setHistorySearch] = useState('');
    const pendingAbortRef = useRef<AbortController | null>(null);
    const historyAbortRef = useRef<AbortController | null>(null);

    const fetchPendingData = useCallback(async (pageValue = 1, searchQuery = '', append = false) => {
        if (pendingAbortRef.current) pendingAbortRef.current.abort();
        const controller = new AbortController();
        pendingAbortRef.current = controller;

        if (!append && tableData.length === 0) setPendingInitialLoading(true);
        else if (!append) setPendingSearching(true);
        else setPendingLoadingMore(true);

        try {
            const indentData: any = await fetchFromSupabasePaginated('indent', '*',
                { column: 'planned_5', options: { ascending: true } },
                undefined, undefined,
                { page: pageValue, limit: 50, search: searchQuery, status: 'ReceivePending', abortSignal: controller.signal }
            );

            if (controller.signal.aborted) return;

            if (indentData && indentData.items) {
                const mappedData: ReceiveItemsData[] = indentData.items.map(toReceiveItem);

                const filteredData = mappedData.filter(item => item.remainingQty > 0);
                setTableData(prev => append ? [...prev, ...filteredData] : filteredData);
                setPendingTotal(indentData.total);
            }
        } catch (error: any) {
            if (error?.name === 'AbortError') return;
            console.error('Error fetching pending items:', error);
        } finally {
            if (!controller.signal.aborted) {
                setPendingInitialLoading(false);
                setPendingSearching(false);
                setPendingLoadingMore(false);
            }
        }
    }, [tableData.length]); // eslint-disable-line react-hooks/exhaustive-deps

    const fetchHistoryData = useCallback(async (pageValue = 1, searchQuery = '', append = false) => {
        if (historyAbortRef.current) historyAbortRef.current.abort();
        const controller = new AbortController();
        historyAbortRef.current = controller;

        if (!append && historyData.length === 0) setHistoryInitialLoading(true);
        else if (!append) setHistorySearching(true);
        else setHistoryLoadingMore(true);

        try {
            const data: any = await fetchFromSupabasePaginated('received', '*',
                { column: 'createdAt', options: { ascending: true } },
                undefined, undefined,
                { page: pageValue, limit: 100, search: searchQuery, abortSignal: controller.signal }
            );

            if (controller.signal.aborted) return;

            if (data && data.items) {
                const mappedData = data.items.map((receivedRecord: any) => {
                    const indentNum = receivedRecord.indentNumber || receivedRecord.indent_number || '';
                    return {
                        id: receivedRecord.id,
                        poSpecification: receivedRecord.poSpecification || '',
                        poRate: receivedRecord.poRate ?? null,
                        receivedRate: receivedRecord.receivedRate ?? null,
                        poPdf: receivedRecord.poPdf || '',
                        purchaseVerified: !!receivedRecord.purchaseVerified,
                        purchaseVerifiedBy: receivedRecord.purchaseVerifiedBy || '',
                        purchaseVerifiedAt: receivedRecord.purchaseVerifiedAt || '',
                        purchaseRemark: receivedRecord.purchaseRemark || '',
                        poMake: receivedRecord.poMake || '',
                        receivedMake: receivedRecord.receivedMake || '',
                        damageStatus: receivedRecord.damageStatus || '',
                        damageRemark: receivedRecord.damageRemark || '',
                        indentNumber: indentNum,
                        productCode: receivedRecord.indent?.productCode || '',
                        poNumber: receivedRecord.poNumber || receivedRecord.po_number || '',
                        vendor: receivedRecord.vendor || '',
                        product: receivedRecord.product || '',
                        make: receivedRecord.indent?.make || '',
                        uom: receivedRecord.uom || '',
                        firm: receivedRecord.indent?.firm || 'N/A',
                        orderQuantity: Number(receivedRecord.orderQuantity) || 0,
                        indentQuantity: Number(receivedRecord.indent?.quantity) || 0,
                        indentUom: receivedRecord.indent?.uom || '',
                        createdAtRaw: receivedRecord.createdAt || '',
                        receivedDate: receivedRecord.createdAt ? formatDate(new Date(receivedRecord.createdAt)) : '',
                        receivedQuantity: Number(receivedRecord.receivedQuantity) || 0,
                        purchaseReturn: Number(receivedRecord.purchaseReturn) || 0,
                        damagedQuantity: Number(receivedRecord.damagedQuantity) || 0,
                        grnNumber: receivedRecord.grnNumber || '',
                        photoOfProduct: receivedRecord.photoOfProduct || '',
                        billStatus: receivedRecord.billStatus || '',
                        billNumber: receivedRecord.billNumber || '',
                        billAmount: Number(receivedRecord.billAmount) || 0,
                        typeOfBill: receivedRecord.typeOfBill || '',
                        paymentType: receivedRecord.paymentType || '',
                        discountAmount: Number(receivedRecord.discountAmount) || 0,
                        advanceAmount: Number(receivedRecord.advanceAmount) || 0,
                        leadTimeToLiftMaterial: receivedRecord.leadTimeToLiftMaterial || '',
                        photoOfBill: receivedRecord.photoOfBill || '',
                        receiveType: receivedRecord.receiveType || '',
                        remark: receivedRecord.remark || '',
                        expectedWeight: receivedRecord.expectedWeight ?? null,
                        actualReceivedWeight: receivedRecord.actualReceivedWeight ?? null,
                        weightVariance: receivedRecord.weightVariance ?? null,
                        weightVariancePercent: receivedRecord.weightVariancePercent ?? null,
                        varianceReason: receivedRecord.varianceReason || '',
                    };
                });
                setHistoryData(prev => append ? [...prev, ...mappedData] : mappedData);
                setHistoryTotal(data.total);
            }
        } catch (error: any) {
            if (error?.name === 'AbortError') return;
            console.error('Error fetching history items:', error);
        } finally {
            if (!controller.signal.aborted) {
                setHistoryInitialLoading(false);
                setHistorySearching(false);
                setHistoryLoadingMore(false);
            }
        }
    }, [historyData.length]); // eslint-disable-line react-hooks/exhaustive-deps

    const fetchData = useCallback(async () => {
        await Promise.all([fetchPendingData(1, ''), fetchHistoryData(1, '')]);
    }, [fetchPendingData, fetchHistoryData]);

    useEffect(() => {
        fetchPendingData(1, '');
        fetchHistoryData(1, '');
        return () => {
            pendingAbortRef.current?.abort();
            historyAbortRef.current?.abort();
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const debouncedPendingSearch = useCallback(
        debounce((query: string) => {
            setPendingPage(1);
            setPendingSearch(query);
            fetchPendingData(1, query);
        }, 500),
        [fetchPendingData]
    );

    const debouncedHistorySearch = useCallback(
        debounce((query: string) => {
            setHistoryPage(1);
            setHistorySearch(query);
            fetchHistoryData(1, query);
        }, 500),
        [fetchHistoryData]
    );


    // Helper to get unique filter options
    const getFilterOptions = (data: any[], key: string) => {
        const options = [...new Set(data.map(item => (item as any)[key]).filter(Boolean))].sort();
        return ['All', ...options];
    };

    // Derived filtered data
    const filteredTableData = tableData.filter(item => {
        return (pendingFilters.product === 'All' || item.product === pendingFilters.product) &&
               (pendingFilters.vendor === 'All' || item.vendor === pendingFilters.vendor);
    });

    const filteredHistoryData = historyData.filter(item => {
        return (historyFilters.product === 'All' || item.product === historyFilters.product) &&
               (historyFilters.vendor === 'All' || item.vendor === historyFilters.vendor);
    });

    const groupedPendingData = useMemo(() => {
        const groups = new Map<string, ReceiveItemsData[]>();
        // Group by indent AND PO: one indent can have several POs (e.g. SI-1069 has POs 479 and 480),
        // and grouping by indent alone merged them under the first PO so the other one never showed.
        filteredTableData.forEach(item => {
            const key = `${item.indentNumber}||${item.poNumber}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(item);
        });
        return Array.from(groups.entries()).map(([key, items]) => {
            const first = items[0];
            const indentNumber = first.indentNumber;
            return { key, indentNumber, vendor: first.vendor, firm: first.firm, poNumber: first.poNumber, date: first.poDate ? formatDate(new Date(first.poDate)) : '', items };
        });
    }, [filteredTableData]);


    const FilterBar = ({ filters, setFilters, data }: { filters: any, setFilters: any, data: any[] }) => (
        <div className="flex flex-wrap items-center gap-1.5">
            <Select value={filters.product} onValueChange={(val) => setFilters({ ...filters, product: val })}>
                <SelectTrigger className="h-7 w-[135px] text-[11px] shadow-sm px-2">
                    <div className="flex truncate">
                        <span className="font-semibold text-muted-foreground mr-1">Prod:</span>
                        <SelectValue placeholder="All" />
                    </div>
                </SelectTrigger>
                <SelectContent>
                    {getFilterOptions(data, 'product').map(opt => (
                        <SelectItem key={opt} value={opt} className="text-[11px]">{opt}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Select value={filters.vendor} onValueChange={(val) => setFilters({ ...filters, vendor: val })}>
                <SelectTrigger className="h-7 w-[135px] text-[11px] shadow-sm px-2">
                    <div className="flex truncate">
                        <span className="font-semibold text-muted-foreground mr-1">Vendor:</span>
                        <SelectValue placeholder="All" />
                    </div>
                </SelectTrigger>
                <SelectContent>
                    {getFilterOptions(data, 'vendor').map(opt => (
                        <SelectItem key={opt} value={opt} className="text-[11px]">{opt}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );


    const [exportPendingLoading, setExportPendingLoading] = useState(false);
    const [exportHistoryLoading, setExportHistoryLoading] = useState(false);

    const onPendingDownloadClick = async () => {
        const dataToExport = filteredTableData.length > 0 ? filteredTableData : tableData;
        if (!dataToExport || dataToExport.length === 0) {
            toast.error("No pending items to export");
            return;
        }

        setExportPendingLoading(true);
        try {
            const formattedRows = dataToExport.map((item, index) => ({
                'S.No': index + 1,
                'Indent Number': item.indentNumber || '—',
                'PO Number': item.poNumber || '—',
                'PO Date': item.poDate ? formatDate(new Date(item.poDate)) : '—',
                'Vendor Name': item.vendor || '—',
                'Firm': item.firm || '—',
                'Product Name': item.product || '—',
                'Product Code': item.productCode || '—',
                'UOM': item.uom || '—',
                'Ordered Quantity': item.quantity ?? 0,
                'Rate': item.rate ? Number(item.rate) : 0,
                'Total Amount': item.totalAmount ? Number(item.totalAmount) : 0,
                'Remaining Quantity': item.remainingQty ?? 0,
                'Quotation No': item.quotationNo || '—',
                'Quotation Date': item.quotationDate ? formatDate(new Date(item.quotationDate)) : '—',
                'Transport Type': item.transportType || '—',
                'Lead Time': item.leadTime || '—',
                'PO Copy Link': item.poCopy || '—',
            }));

            const worksheet = XLSX.utils.json_to_sheet(formattedRows);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, "Pending Receive Items");
            const dateStr = new Date().toISOString().split('T')[0];
            XLSX.writeFile(workbook, `Pending_Receive_Items_${dateStr}.xlsx`);
            toast.success("Pending items exported successfully");
        } catch (err) {
            console.error("Export error:", err);
            toast.error("Failed to export pending items");
        } finally {
            setExportPendingLoading(false);
        }
    };

    const onHistoryDownloadClick = async () => {
        const dataToExport = filteredHistoryData.length > 0 ? filteredHistoryData : historyData;
        if (!dataToExport || dataToExport.length === 0) {
            toast.error("No history items to export");
            return;
        }

        setExportHistoryLoading(true);
        try {
            const formattedRows = dataToExport.map((item, index) => ({
                'S.No': index + 1,
                'GRN Number': item.grnNumber || '—',
                'PO Number': item.poNumber || '—',
                'Indent Number': item.indentNumber || '—',
                'Vendor Name': item.vendor || '—',
                'Firm': item.firm || '—',
                'Product Name': item.product || '—',
                'Product Code': item.productCode || '—',
                'UOM': item.uom || '—',
                'Order Quantity': item.orderQuantity ?? 0,
                'Received Quantity': item.receivedQuantity ?? 0,
                'Damaged Quantity': item.damagedQuantity ?? 0,
                'Purchase Return': item.purchaseReturn ?? 0,
                'Received Date': item.receivedDate || '—',
                'Bill Status': item.billStatus || '—',
                'Bill Number': item.billNumber || '—',
                'Bill Amount': item.billAmount ? Number(item.billAmount) : 0,
                'Type of Bill': item.typeOfBill || '—',
                'Payment Type': item.paymentType || '—',
                'Discount Amount': item.discountAmount ? Number(item.discountAmount) : 0,
                'Advance Amount': item.advanceAmount ? Number(item.advanceAmount) : 0,
                'Lead Time To Lift': item.leadTimeToLiftMaterial || '—',
                'Product Photo': item.photoOfProduct || '—',
                'Bill Photo': item.photoOfBill || '—',
                'Receive Type': item.receiveType === 'Full' ? 'Fully' : item.receiveType === 'Partial' ? 'Partially' : '—',
                'Remark': item.remark || '—',
                'Ordered Weight (kg)': item.expectedWeight ?? '—',
                'Actual Received Weight (kg)': item.actualReceivedWeight ?? '—',
                'Weight Variance': formatVariance(item.weightVariance, item.weightVariancePercent),
                'Variance Reason': item.varianceReason || '—',
            }));

            const worksheet = XLSX.utils.json_to_sheet(formattedRows);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, "Received History");
            const dateStr = new Date().toISOString().split('T')[0];
            XLSX.writeFile(workbook, `Received_Items_History_${dateStr}.xlsx`);
            toast.success("Received history exported successfully");
        } catch (err) {
            console.error("Export history error:", err);
            toast.error("Failed to export history items");
        } finally {
            setExportHistoryLoading(false);
        }
    };

    const [isUpdatingPhoto, setIsUpdatingPhoto] = useState(false);
    const [photoUpdateType, setPhotoUpdateType] = useState<'product' | 'bill' | null>(null);

    const handleUpdatePhoto = async (file: File, type: 'product' | 'bill') => {
        if (!historyViewGroup || !file) return;

        const first = historyViewGroup.items[0];
        const oldPhotoUrl = type === 'product' ? first?.photoOfProduct : first?.photoOfBill;

        setIsUpdatingPhoto(true);
        setPhotoUpdateType(type);

        const toastId = toast.loading(`Uploading and updating ${type === 'product' ? 'item' : 'bill'} photo...`);
        try {
            // 1. Upload new file to S3
            const newUrl = await uploadFile(file, type === 'product' ? 'RECEIVED_PRODUCT_PHOTOS' : 'RECEIVED_BILL_PHOTOS');

            // 2. Update DB & delete old photo from S3
            await updateReceivedPhotoApi({
                poNumber: historyViewGroup.poNumber,
                grnNumber: first?.grnNumber,
                photoOfProduct: type === 'product' ? newUrl : undefined,
                photoOfBill: type === 'bill' ? newUrl : undefined,
                oldPhotoUrl,
            });

            // 3. Update local state for historyViewGroup
            setHistoryViewGroup(prev => {
                if (!prev) return null;
                const updatedItems = prev.items.map(it => ({
                    ...it,
                    photoOfProduct: type === 'product' ? newUrl : it.photoOfProduct,
                    photoOfBill: type === 'bill' ? newUrl : it.photoOfBill,
                }));
                return {
                    ...prev,
                    items: updatedItems,
                };
            });

            // 4. Update local state for historyData
            setHistoryData(prev =>
                prev.map(it => {
                    const match = (it.grnNumber && first?.grnNumber && it.grnNumber === first.grnNumber) ||
                                  (it.poNumber && historyViewGroup.poNumber && it.poNumber === historyViewGroup.poNumber);
                    if (match) {
                        return {
                            ...it,
                            photoOfProduct: type === 'product' ? newUrl : it.photoOfProduct,
                            photoOfBill: type === 'bill' ? newUrl : it.photoOfBill,
                        };
                    }
                    return it;
                })
            );

            toast.success(`${type === 'product' ? 'Item' : 'Bill'} photo updated successfully!`, { id: toastId });
        } catch (err: any) {
            console.error('Failed to update photo:', err);
            toast.error(err.message || 'Failed to update photo', { id: toastId });
        } finally {
            setIsUpdatingPhoto(false);
            setPhotoUpdateType(null);
        }
    };

    const groupedHistoryData = useMemo(() => {
        const groups = new Map<string, HistoryData[]>();
        filteredHistoryData.forEach(item => {
            const key = item.poNumber || item.indentNumber;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(item);
        });
        return Array.from(groups.entries()).map(([, items]) => {
            const first = items[0];
            return { poNumber: first.poNumber, vendor: first.vendor, receivedDate: first.receivedDate, billStatus: first.billStatus, items };
        });
    }, [filteredHistoryData]);

    const historyColumns: ColumnDef<any>[] = [
        {
            header: 'Action',
            cell: ({ row }) => (
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setHistoryViewGroup(row.original)}>
                    View
                </Button>
            ),
        },
        { accessorKey: 'poNumber', header: 'PO Number', cell: ({ getValue }: any) => <POLink value={getValue()} /> },
        {
            header: 'GRN Number',
            cell: ({ row }) => {
                const grn = row.original.items?.[0]?.grnNumber;
                return grn
                    ? <span className="font-mono text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">{grn}</span>
                    : <span className="text-muted-foreground text-xs">—</span>;
            }
        },
        { accessorKey: 'vendor', header: 'Vendor', cell: ({ getValue }: any) => <VendorLink value={getValue()} /> },
        { accessorKey: 'receivedDate', header: 'Date' },
        {
            header: 'Items',
            cell: ({ row }) => {
                const count = row.original.items.length;
                return (
                    <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                        {count} {count === 1 ? 'item' : 'items'}
                    </span>
                );
            },
        },
        {
            accessorKey: 'billStatus',
            header: 'Bill Status',
            cell: ({ row }) => (
                <Pill variant={row.original.billStatus === 'Received' ? 'primary' : 'secondary'}>
                    {row.original.billStatus || '—'}
                </Pill>
            ),
        },
    ];

    // Updated Schema — items are managed in local state, not in the form
    const schema = z.object({
        receiveType: z.enum(['Partial', 'Full'], { message: 'Select receive type' }),
        billStatus: z.string().min(1, 'Required'),
        billNo: z.string().min(1, 'Required'),
        billAmount: z.coerce.number().optional(),
        photoOfItem: z.instanceof(File, { message: 'Required' }),
        photoOfBill: z.instanceof(File, { message: 'Required' }).optional(),
    }).superRefine((data, ctx) => {
        if (data.billStatus === 'Received') {
            if (!data.billAmount || data.billAmount <= 0) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Required', path: ['billAmount'] });
            }
            if (!data.photoOfBill) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Required', path: ['photoOfBill'] });
            }
        }
    });

    // Local state for item quantities — avoids RHF dynamic array registration issues
    type ItemRow = {
        indentId: number;
        indentNumber: string;
        quantity: number;
        purchaseReturn: number;
        damagedQuantity: number;
        rate: string;
        remark: string;
        purchaseRemark: string;
        actualWeight: string;
        varianceReason: string;
        error?: string;
    };
    const [itemRows, setItemRows] = useState<ItemRow[]>([]);
    // Confirmation step: shows Indent vs PO vs Received before anything is saved.
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [confirmData, setConfirmData] = useState<{ values: z.infer<typeof schema>; itemsToReceive: ItemRow[] } | null>(null);

    // Weight check for one row: expected vs actual kg and whether a reason is needed.
    const getWeightCheck = (row: ItemRow) => {
        const item = matchingIndents.find(i => i.id === row.indentId);
        const expected = expectedWeightFor(item, row.quantity);
        if (expected === null || row.quantity <= 0) return null;
        const actual = row.actualWeight === '' ? null : Number(row.actualWeight);
        if (actual === null || !Number.isFinite(actual)) return { expected, actual: null, variance: null, percent: null, outOfTolerance: false };
        const variance = Math.round((actual - expected) * 1000) / 1000;
        const percent = expected > 0 ? Math.round((variance / expected) * 100000) / 1000 : null;
        const outOfTolerance = percent === null ? variance !== 0 : Math.abs(percent) > weightTolerance;
        return { expected, actual, variance, percent, outOfTolerance };
    };

    // Extra over the PO is accepted for both Partial and Full (the Remark then has to explain it).
    const validateItemRow = (row: ItemRow, _receiveType: string | undefined): ItemRow => {
        const updated = { ...row };
        const usableQty = updated.quantity - updated.purchaseReturn;

        // Validate — each field is a subset of the one above it
        if (updated.purchaseReturn > updated.quantity) {
            updated.error = `Purchase return (${updated.purchaseReturn}) cannot exceed received qty (${updated.quantity})`;
        } else if (updated.damagedQuantity > usableQty) {
            updated.error = `Damaged qty (${updated.damagedQuantity}) cannot exceed usable qty after return (${usableQty})`;
        } else {
            updated.error = undefined;
        }
        return updated;
    };

    const updateItemWeight = (indentId: number, field: 'actualWeight' | 'varianceReason', value: string) => {
        setItemRows(prev => prev.map(row => (row.indentId === indentId ? { ...row, [field]: value } : row)));
    };

    const updateItemRemark = (indentId: number, value: string) => {
        setItemRows(prev => prev.map(row => (row.indentId === indentId ? { ...row, remark: value } : row)));
    };

    const updateItemPurchaseRemark = (indentId: number, value: string) => {
        setItemRows(prev => prev.map(row => (row.indentId === indentId ? { ...row, purchaseRemark: value } : row)));
    };

    const updateItemRate = (indentId: number, value: string) => {
        setItemRows(prev => prev.map(row => (row.indentId === indentId ? { ...row, rate: value } : row)));
    };

    const updateItemRow = (indentId: number, field: 'quantity' | 'purchaseReturn' | 'damagedQuantity', value: number) => {
        setItemRows(prev => prev.map((row) => {
            if (row.indentId !== indentId) return row;
            return validateItemRow({ ...row, [field]: value }, form.getValues('receiveType'));
        }));
    };


    // Lines where received + damaged + returned goes beyond what is still pending on the PO.
    // "Received Before" is only useful when something was already received on this PO.
    const showReceivedBefore = matchingIndents.some(m => (m.receivedBefore || 0) > 0);

    const extraLines = itemRows.filter(r => {
        const pending = matchingIndents.find(i => i.id === r.indentId)?.remainingQty || 0;
        return r.quantity + r.damagedQuantity + r.purchaseReturn > pending && r.quantity > 0;
    });

    // Updated Form
    const form = useForm({
        resolver: zodResolver(schema),
        defaultValues: {
            receiveType: undefined as unknown as 'Partial' | 'Full',
            billStatus: 'Received',
            billNo: '',
            billAmount: undefined,
            photoOfItem: undefined as unknown as File,
            photoOfBill: undefined as unknown as File,
        },
    });

    // Load EVERY pending line of the PO from the server. The list behind the dialog holds only one
    // page (50 indents), so a PO mixing old and new indents would otherwise show only some items.
    useEffect(() => {
        if (!openDialog || !selectedIndent) {
            setMatchingIndents([]);
            setItemRows([]);
            setPurchaseVerified(false);
            form.reset();
            return;
        }

        const controller = new AbortController();
        const { poNumber } = selectedIndent;
        setMatchingIndents([]);
        setItemRows([]);
        setPoHidden(null);

        fetchPoHiddenItems(poNumber)
            .then(d => { if (!controller.signal.aborted) setPoHidden(d); })
            .catch(() => { /* notice only */ });

        (async () => {
            const data: any = await fetchFromSupabasePaginated('indent', '*', undefined, undefined, undefined,
                { page: 1, limit: 500, search: poNumber, status: 'ReceivePending', abortSignal: controller.signal });
            if (controller.signal.aborted) return;

            // The search is a "contains" match, so keep this exact PO only.
            const matching: ReceiveItemsData[] = (data?.items || [])
                .map(toReceiveItem)
                .filter((item: ReceiveItemsData) => item.poNumber === poNumber && item.remainingQty > 0);

            // Never fall back to a partial list: close and let the user retry.
            if (matching.length === 0) {
                toast.error(`Could not load the items of PO ${poNumber}. Please try again.`);
                setOpenDialog(false);
                return;
            }

            setMatchingIndents(matching);
            setItemRows(matching.map(indent => ({
                indentId: indent.id,
                indentNumber: indent.indentNumber,
                quantity: indent.remainingQty || 0,
                purchaseReturn: 0,
                damagedQuantity: 0,
                rate: indent.rate ? String(indent.rate) : '',
                remark: '',
                purchaseRemark: '',
                actualWeight: '',
                varianceReason: '',
            })));
        })();

        return () => controller.abort();
    }, [selectedIndent, openDialog]); // eslint-disable-line react-hooks/exhaustive-deps

    // Re-check quantities when the receive type changes (the pending-qty cap applies only to "Partial").
    const watchedReceiveType = form.watch('receiveType');
    useEffect(() => {
        setItemRows(prev => prev.map(row => validateItemRow(row, watchedReceiveType)));
    }, [watchedReceiveType]); // eslint-disable-line react-hooks/exhaustive-deps

    // Updated onSubmit
    async function onSubmit(values: z.infer<typeof schema>) {
        // Validate item rows (managed in local state, not form)
        const hasError = itemRows.some(r => r.error);
        if (hasError) {
            toast.error('Fix quantity errors before submitting');
            return;
        }
        // "Full" closes every item on the PO, so each one gets a record even if its qty is 0.
        const itemsToReceive = values.receiveType === 'Full'
            ? itemRows
            : itemRows.filter(item => item.quantity > 0 || item.purchaseReturn > 0);

        if (itemsToReceive.length === 0) {
            toast.error('Please enter quantity for at least one item');
            return;
        }

        for (const item of itemsToReceive) {
            if (!(item.remark || '').trim()) {
                const nm = matchingIndents.find(i => i.id === item.indentId)?.product || item.indentNumber;
                toast.error(`Enter a remark for ${nm}`);
                return;
            }
            const check = getWeightCheck(item);
            const name = matchingIndents.find(i => i.id === item.indentId)?.product || item.indentNumber;
            if (check && check.actual === null) {
                toast.error(`Enter Actual Received Weight for ${name}`);
                return;
            }
            if (check?.outOfTolerance && !item.varianceReason.trim()) {
                toast.error(`Variance Reason is required for ${name} (weight differs by more than ±${weightTolerance}%)`);
                return;
            }
        }

        // Everything is valid: show the Indent / PO / Received comparison and wait for confirmation.
        setConfirmData({ values, itemsToReceive });
        setConfirmOpen(true);
    }

    async function performSubmit() {
        if (!confirmData) return;
        const { values, itemsToReceive } = confirmData;
        setConfirmOpen(false);
        try {
            setLoading(true);

            // Photo uploads
            let itemPhotoUrl = '';
            if (values.photoOfItem) {
                itemPhotoUrl = await uploadFile(values.photoOfItem, 'received_item', 'upload');
            }

            let billPhotoUrl = '';
            if (values.photoOfBill) {
                billPhotoUrl = await uploadFile(values.photoOfBill, 'bill_photo', 'upload');
            }

            const nowIso = new Date().toISOString();

            // Insert received items — use index-based lookup so each product maps correctly
            const receivedRows = itemsToReceive.map((item) => {
                const originalItem = matchingIndents.find(i => i.id === item.indentId)
                    ?? matchingIndents[itemRows.indexOf(item)];
                const goodQuantity = item.quantity - (item.purchaseReturn || 0) - (item.damagedQuantity || 0);

                return {
                    indent_id: item.indentId,
                    poNumber: selectedIndent?.poNumber || '',
                    vendor: selectedIndent?.vendor || '',
                    product: originalItem?.product || '',
                    uom: originalItem?.uom || '',
                    receivedQuantity: goodQuantity,
                    purchaseReturn: item.purchaseReturn || 0,
                    damagedQuantity: item.damagedQuantity || 0,
                    photoOfProduct: itemPhotoUrl,
                    billStatus: values.billStatus,
                    billNumber: values.billNo,
                    billAmount: values.billAmount,
                    photoOfBill: billPhotoUrl,
                    planned: nowIso,
                    receiveType: values.receiveType,
                    remark: (item.remark || '').trim(),
                    ...(purchaseVerified && canPurchaseVerify && { purchaseVerified: true, purchaseRemark: (item.purchaseRemark || '').trim() }),
                    ...(() => {
                        const r = item.rate ?? (originalItem?.rate ? String(originalItem.rate) : '');
                        return r !== '' && Number.isFinite(Number(r)) ? { receivedRate: Number(r) } : {};
                    })(),
                    ...(getWeightCheck(item) && {
                        actualReceivedWeight: Number(item.actualWeight),
                        varianceReason: item.varianceReason.trim(),
                    }),
                };
            });

            const recResult = await postToSheet(receivedRows, 'insert', 'RECEIVED');
            if (!recResult.success) throw new Error((recResult as any).error?.message || 'Failed to save received records');

            toast.success('Items received successfully');
            
            // Update context and local data
            updateIndentSheet(); 
            updateReceivedSheet();
            updateRelatedSheets();
            
            setOpenDialog(false);
            
            // Refresh local data
            await fetchData();

        } catch (error: any) {
            console.error('Error submitting received items:', error);
            toast.error('Error: ' + error.message);
        } finally {
            setLoading(false);
        }
    }

    function onError(e: any) {
        console.log(e);
        toast.error('Please fill all required fields');
    }

    return (
        <div>
            <Dialog open={openDialog} onOpenChange={setOpenDialog}>
                <Tabs defaultValue="pending">
                    <Heading
                        heading="Receive Items"
                        subtext="Receive items from purchase orders"
                        tabs
                    >
                        <Truck size={50} className="text-primary" />
                    </Heading>

                    <TabsContent value="pending">
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center gap-2 justify-between">
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="relative">
                                        <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                                        <Input
                                            placeholder="Search indents..."
                                            className="pl-8 h-7 text-xs w-[135px]"
                                            onChange={(e) => debouncedPendingSearch(e.target.value)}
                                        />
                                    </div>
                                    <FilterBar filters={pendingFilters} setFilters={setPendingFilters} data={tableData} />
                                </div>
                                <Button
                                    variant="default"
                                    onClick={onPendingDownloadClick}
                                    disabled={exportPendingLoading}
                                    style={{
                                        background: "linear-gradient(90deg, #4CAF50, #2E7D32)",
                                        border: "none",
                                        borderRadius: "8px",
                                        padding: "0 16px",
                                        fontWeight: "bold",
                                        boxShadow: "0 4px 8px rgba(0,0,0,0.15)",
                                        display: "flex",
                                        alignItems: "center",
                                        gap: "8px",
                                    }}
                                >
                                    <DownloadOutlined />
                                    {exportPendingLoading ? "Exporting..." : "Export Excel"}
                                </Button>
                            </div>

                            {pendingSearching && (
                                <div className="w-full h-0.5 bg-primary/20 rounded-full overflow-hidden">
                                    <div className="h-full w-1/2 bg-primary animate-pulse rounded-full" />
                                </div>
                            )}

                            {pendingInitialLoading ? (
                                <div className="space-y-2">
                                    {[...Array(5)].map((_, i) => (
                                        <div key={i} className="h-10 bg-muted animate-pulse rounded" />
                                    ))}
                                </div>
                            ) : groupedPendingData.length === 0 ? (
                                <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">
                                    No pending items found
                                </div>
                            ) : (
                                <div className="rounded-md border overflow-x-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                {user.receiveItemView && <TableHead>Action</TableHead>}
                                                <TableHead>Indent No</TableHead>
                                                <TableHead>PO Number</TableHead>
                                                <TableHead>Vendor</TableHead>
                                                <TableHead>Firm</TableHead>
                                                <TableHead>Date</TableHead>
                                                <TableHead>Items</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {groupedPendingData.map(group => (
                                                <TableRow key={group.key}>
                                                    {user.receiveItemView && (
                                                        <TableCell>
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                className="h-7 text-xs"
                                                                onClick={() => {
                                                                    setSelectedIndent(group.items[0]);
                                                                    setOpenDialog(true);
                                                                }}
                                                            >
                                                                Store In
                                                            </Button>
                                                        </TableCell>
                                                    )}
                                                    <TableCell className="font-medium text-xs sm:text-sm"><IndentLink value={group.indentNumber} /></TableCell>
                                                    <TableCell className="text-xs sm:text-sm"><POLink value={group.poNumber} /></TableCell>
                                                    <TableCell className="text-xs sm:text-sm">{group.vendor}</TableCell>
                                                    <TableCell className="text-xs sm:text-sm" title={group.firm}>{formatFirmName(group.firm)}</TableCell>
                                                    <TableCell className="text-xs sm:text-sm whitespace-nowrap">{group.date}</TableCell>
                                                    <TableCell>
                                                        <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                                                            {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                                                        </span>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            )}

                            {!pendingInitialLoading && pendingTotal > 0 && (
                                <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
                                    <span>{tableData.length} of {pendingTotal} items</span>
                                    <div className="flex items-center gap-2">
                                        <Button variant="outline" size="sm" className="h-7 text-xs px-3"
                                            disabled={pendingPage === 1}
                                            onClick={() => { const p = pendingPage - 1; setPendingPage(p); fetchPendingData(p, pendingSearch, false); }}
                                        >Previous</Button>
                                        <span>Page {pendingPage}</span>
                                        <Button variant="outline" size="sm" className="h-7 text-xs px-3"
                                            disabled={tableData.length >= pendingTotal}
                                            onClick={() => { const p = pendingPage + 1; setPendingPage(p); fetchPendingData(p, pendingSearch, false); }}
                                        >Next</Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </TabsContent>

                    <TabsContent value="history">
                        <DataTable
                            data={groupedHistoryData}
                            columns={historyColumns}
                            searchFields={['poNumber', 'vendor']}
                            dataLoading={historyInitialLoading}
                            isSearching={historySearching}
                            totalCount={historyTotal}
                            currentPage={historyPage}
                            onPageChange={(page) => {
                                setHistoryPage(page);
                                fetchHistoryData(page, historySearch, false);
                            }}
                            onSearchChange={debouncedHistorySearch}
                            pagination={true}
                            pageSize={50}
                            extraActions={
                                <div className="flex items-center gap-2">
                                    <FilterBar filters={historyFilters} setFilters={setHistoryFilters} data={historyData} />
                                    <Button
                                        variant="default"
                                        size="sm"
                                        onClick={onHistoryDownloadClick}
                                        disabled={exportHistoryLoading}
                                        style={{
                                            background: "linear-gradient(90deg, #4CAF50, #2E7D32)",
                                            border: "none",
                                            borderRadius: "6px",
                                            padding: "0 12px",
                                            fontWeight: "bold",
                                            boxShadow: "0 2px 6px rgba(0,0,0,0.12)",
                                            display: "flex",
                                            alignItems: "center",
                                            gap: "6px",
                                            height: "28px",
                                            fontSize: "11px",
                                        }}
                                    >
                                        <DownloadOutlined />
                                        {exportHistoryLoading ? "Exporting..." : "Export Excel"}
                                    </Button>
                                </div>
                            }
                        />
                    </TabsContent>
                </Tabs>

                {selectedIndent && openDialog && (
                    <div className="fixed inset-0 z-50 overflow-y-auto bg-background">
                      <div className="mx-auto w-full max-w-[1800px] p-4 lg:p-6">
                        <Button type="button" variant="outline" size="sm" className="mb-3 h-8 text-xs" onClick={() => setOpenDialog(false)}>← Back</Button>
                        <Form {...form}>
                            <form
                                onSubmit={form.handleSubmit(onSubmit, onError)}
                                className="space-y-5"
                            >
                                <DialogHeader className="space-y-1">
                                    <DialogTitle>Receive & Bill Items</DialogTitle>
                                    <div className="flex items-center">
                                        <DialogDescription>
                                            Process receiving and billing for PO Number{' '}
                                            <span className="font-medium text-primary">
                                                {selectedIndent.poNumber}
                                            </span>
                                        </DialogDescription>
                                        {selectedIndent.poCopy && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="ml-8 h-7 shrink-0 text-[11px] font-bold flex items-center gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50 shadow-sm"
                                                onClick={() => window.open(selectedIndent.poCopy, '_blank')}
                                            >
                                                <DownloadOutlined style={{ fontSize: '11px' }} /> View PO Copy
                                            </Button>
                                        )}
                                    </div>
                                </DialogHeader>

                                {/* PO Info Summary */}
                                <div className="bg-[#f0f7ff]/50 border border-blue-100/50 p-6 rounded-xl shadow-sm">
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-x-8 gap-y-4">
                                        <div className="space-y-1">
                                            <p className="text-muted-foreground/70 text-[10px] font-bold uppercase tracking-wider">Vendor</p>
                                            <p className="text-sm font-bold text-slate-800 truncate" title={selectedIndent.vendor}>{selectedIndent.vendor}</p>
                                        </div>
                                        <div className="space-y-1">
                                            <p className="text-muted-foreground/70 text-[10px] font-bold uppercase tracking-wider">Firm</p>
                                            <p className="text-sm font-bold text-slate-800">{selectedIndent.firm}</p>
                                        </div>
                                        {selectedIndent.approvedActualTime != null && (
                                            <div className="space-y-1">
                                                <p className="text-muted-foreground/70 text-[10px] font-bold uppercase tracking-wider">Approved Delivery Time</p>
                                                <p className="text-sm font-bold text-slate-800">{selectedIndent.approvedActualTime} days</p>
                                            </div>
                                        )}
                                        {selectedIndent.leadTime && (
                                            <div className="space-y-1">
                                                <p className="text-muted-foreground/70 text-[10px] font-bold uppercase tracking-wider">Lead Time To Receive</p>
                                                <p className="text-sm font-bold text-slate-800">{selectedIndent.leadTime}</p>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Receive Type — chosen first; the rest of the form opens after it */}
                                <FormField
                                    control={form.control}
                                    name="receiveType"
                                    render={({ field }) => (
                                        <FormItem className="max-w-xs">
                                            <FormLabel className="text-xs font-semibold">Receive Type <span className="text-red-500">*</span></FormLabel>
                                            <Select onValueChange={field.onChange} value={field.value ?? ''}>
                                                <FormControl>
                                                    <SelectTrigger className="h-10 w-full shadow-sm">
                                                        <SelectValue placeholder="Select Partially or Fully" />
                                                    </SelectTrigger>
                                                </FormControl>
                                                <SelectContent>
                                                    <SelectItem value="Partial">Partially</SelectItem>
                                                    <SelectItem value="Full">Fully</SelectItem>
                                                </SelectContent>
                                            </Select>
                                            <p className="text-[11px] text-muted-foreground">
                                                {field.value === 'Full'
                                                    ? 'Items will be closed with the quantity entered, even if it is less or more than pending.'
                                                    : field.value === 'Partial'
                                                        ? 'Only the quantity entered is received; the rest stays pending.'
                                                        : 'Choose how this delivery should be received.'}
                                            </p>
                                        </FormItem>
                                    )}
                                />

                                {watchedReceiveType && (<>
                                {!!poHidden?.hidden.length && matchingIndents.length > 0 && (
                                    <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 space-y-0.5">
                                        <p>
                                            <span className="font-semibold">Your firm ({[...new Set(matchingIndents.map(m => m.firm))].join(', ')}):</span>{' '}
                                            {matchingIndents.length} pending item(s)
                                        </p>
                                        {[...new Set(poHidden.hidden.map(h => h.firm))].map(firm => {
                                            const items = poHidden.hidden.filter(h => h.firm === firm);
                                            return (
                                                <p key={firm}>
                                                    <span className="font-semibold">Other firm ({firm}):</span>{' '}
                                                    {items.length} pending item(s) - {items.map(h => h.product).join(', ')}
                                                </p>
                                            );
                                        })}
                                    </div>
                                )}
                                {/* Left: PO details · Right: Items to Receive + Purchase Verified button */}
                                <div className="grid items-start gap-4 lg:grid-cols-[minmax(340px,30%)_minmax(0,1fr)]">
                                    <div className="rounded-lg border shadow-sm overflow-hidden">
                                        <div className="bg-muted px-4 py-2 border-b flex items-center justify-between">
                                            <h3 className="text-sm font-semibold">PO Details</h3>
                                            <span className="text-xs font-mono font-semibold text-primary">{selectedIndent.poNumber}</span>
                                        </div>
                                        <div className="grid grid-cols-2 gap-3 p-4 text-sm">
                                            <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">PO Date</p><p className="font-semibold">{selectedIndent.poDate ? formatDate(new Date(selectedIndent.poDate)) : '—'}</p></div>
                                            <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Quotation No</p><p className="font-semibold">{selectedIndent.quotationNo || '—'}</p></div>
                                            <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Vendor</p><p className="font-semibold">{selectedIndent.vendor}</p></div>
                                            <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Total PO Amount</p><p className="font-semibold tabular-nums">{selectedIndent.totalAmount ? `₹${Number(selectedIndent.totalAmount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}</p></div>
                                        </div>
                                        <table className="w-full text-xs">
                                            <thead className="bg-muted/50 text-muted-foreground uppercase tracking-wider">
                                                <tr>
                                                    <th className="px-3 py-2 text-left">Item</th>
                                                    <th className="px-3 py-2 text-left">Make</th>
                                                    <th className="px-3 py-2 text-right">PO Qty</th>
                                                    <th className="px-3 py-2 text-right">Rate</th>
                                                    <th className="px-3 py-2 text-right">Amount</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y">
                                                {matchingIndents.map((m) => (
                                                    <tr key={m.id}>
                                                        <td className="px-3 py-2 font-medium">{m.product}</td>
                                                        <td className="px-3 py-2 text-xs whitespace-nowrap">{m.make || '—'}</td>
                                                        <td className="px-3 py-2 text-right whitespace-nowrap">{fmtQ(m.quantity)} {m.uom}</td>
                                                        <td className="px-3 py-2 text-right tabular-nums">{m.rate ? `₹${Number(m.rate).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}</td>
                                                        <td className="px-3 py-2 text-right tabular-nums">{m.rate ? `₹${(Number(m.rate) * Number(m.quantity || 0)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    <div className="min-w-0 space-y-3">
                                        {/* Item Receiving Table */}
                                <div className="border rounded-lg overflow-hidden shadow-sm">
                                    <div className="bg-muted px-4 py-2 border-b flex items-center justify-between">
                                        <h3 className="text-sm font-semibold flex items-center gap-2">
                                            <Truck size={16} /> Items to Receive
                                        </h3>
                                        <span className="text-xs text-muted-foreground">
                                            Indent: <span className="font-mono font-semibold text-primary">{matchingIndents[0]?.indentNumber}</span>
                                        </span>
                                    </div>

                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[1440px] text-sm">
                                            <thead className="bg-muted/50 text-muted-foreground text-xs uppercase tracking-wider">
                                                <tr>
                                                    <th className="px-2 py-2 whitespace-nowrap text-left">Product Code</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-left">Item Name</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-center">UOM</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-left">Make</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-center">PO Qty</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-right min-w-[120px]">Rate</th>
                                                    {showReceivedBefore && <th className="px-2 py-2 whitespace-nowrap text-center">Received Before</th>}
                                                    <th className="px-2 py-2 whitespace-nowrap text-center">Pending</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-center min-w-[110px]">Receive Qty</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-center min-w-[120px]">Purchase Return</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-center min-w-[110px]">Damaged Qty</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-center min-w-[80px]">Okay Qty</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-center">vs PO</th>
                                                    <th className="px-2 py-2 whitespace-nowrap text-left min-w-[220px]">Remark <span className="text-red-500">*</span></th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y">
                                                {matchingIndents.map((indent) => {
                                                    const itemRow = itemRows.find(r => r.indentId === indent.id);
                                                    const row = itemRow || { quantity: 0, purchaseReturn: 0, damagedQuantity: 0, rate: '', remark: '', purchaseRemark: '', actualWeight: '', varianceReason: '', error: undefined as string | undefined };
                                                    const weightCheck = itemRow ? getWeightCheck(itemRow) : null;
                                                    return (
                                                        <Fragment key={indent.id}>
                                                        <tr className="hover:bg-muted/30 transition-colors">
                                                            <td className="px-2 py-3 text-xs text-muted-foreground">{indent.productCode || '-'}</td>
                                                            <td className="px-2 py-3 min-w-[240px] max-w-[320px] whitespace-normal break-words font-medium" title={indent.product}>{indent.product}</td>
                                                            <td className="px-2 py-3 text-center text-xs"><UomText uom={indent.uom} /></td>
                                                            <td className="px-2 py-3 text-xs whitespace-nowrap">{indent.make || '—'}</td>
                                                            <td className="px-2 py-3 text-center text-xs font-medium whitespace-nowrap">{fmtQ(indent.quantity)} <UomText uom={indent.uom} inline /></td>
                                                            <td className="px-2 py-3">
                                                                <Input
                                                                    type="number"
                                                                    step="any"
                                                                    min={0}
                                                                    className="h-8 w-full min-w-[104px] text-right font-medium"
                                                                    title={indent.rate ? `PO rate: ₹${indent.rate}` : 'No PO rate'}
                                                                    value={row.rate ?? (indent.rate ? String(indent.rate) : '')}
                                                                    onChange={e => updateItemRate(indent.id, e.target.value)}
                                                                />
                                                                {(row.rate ?? '') !== '' && indent.rate ? Number(row.rate) !== Number(indent.rate) && (
                                                                    <p className="text-[10px] text-amber-600 text-right mt-0.5 leading-tight whitespace-nowrap">PO: ₹{indent.rate}</p>
                                                                ) : null}
                                                            </td>
                                                            {showReceivedBefore && <td className="px-2 py-3 text-center text-xs text-muted-foreground whitespace-nowrap">{fmtQ(indent.receivedBefore)}</td>}
                                                            <td className="px-2 py-3 text-center font-medium text-blue-600">{indent.remainingQty}</td>
                                                            <td className="px-2 py-3">
                                                                <Input
                                                                    type="number"
                                                                    step="any"
                                                                    className="h-8 w-full min-w-[90px] text-center font-semibold"
                                                                                                                                        min={0}
                                                                    value={row.quantity}


                                                                    onChange={e => updateItemRow(indent.id, 'quantity', Number(e.target.value) || 0)}
                                                                />
                                                            </td>
                                                            <td className="px-2 py-3">
                                                                <Input
                                                                    type="number"
                                                                    step="any"
                                                                    className="h-8 w-full min-w-[90px] text-center text-orange-700"
                                                                    min={0}
                                                                    value={row.purchaseReturn}


                                                                    onChange={e => updateItemRow(indent.id, 'purchaseReturn', Number(e.target.value) || 0)}
                                                                />
                                                            </td>
                                                            <td className="px-2 py-3">
                                                                <Input
                                                                    type="number"
                                                                    step="any"
                                                                    className={`h-8 w-full min-w-[90px] text-center ${row.error ? 'border-red-500' : ''}`}
                                                                    min={0}
                                                                    value={row.damagedQuantity}


                                                                    onChange={e => updateItemRow(indent.id, 'damagedQuantity', Number(e.target.value) || 0)}
                                                                />
                                                                {row.error && <p className="text-[10px] text-red-500 text-center mt-0.5 leading-tight">{row.error}</p>}
                                                            </td>
                                                            <td className="px-2 py-3 text-center font-semibold text-green-700">
                                                                {Math.max(0, row.quantity - row.purchaseReturn - row.damagedQuantity)}
                                                            </td>
                                                            <td className="px-2 py-3 text-center">
                                                                <QtyStatusChip balance={qtyBalance(indent.quantity, indent.receivedBefore || 0, row.quantity)} uom={indent.uom} />
                                                            </td>
                                                            <td className="px-2 py-3">
                                                                <Input
                                                                    className={`h-8 w-full min-w-[200px] text-xs ${(row.quantity + row.damagedQuantity + row.purchaseReturn) > (indent.remainingQty || 0) && row.quantity > 0 ? 'border-amber-400' : ''}`}
                                                                    placeholder={(row.quantity + row.damagedQuantity + row.purchaseReturn) > (indent.remainingQty || 0) && row.quantity > 0 ? 'Reason for extra qty over PO' : watchedReceiveType === 'Full' ? 'Why closed as fully received?' : 'Enter remark'}
                                                                    value={row.remark ?? ''}
                                                                    onChange={e => updateItemRemark(indent.id, e.target.value)}
                                                                />
                                                            </td>
                                                        </tr>
                                                        {weightCheck && (
                                                            <tr className="bg-muted/20">
                                                                <td colSpan={12} className="px-4 pb-3 pt-1">
                                                                    <div className="grid grid-cols-1 sm:grid-cols-[auto_180px_auto_1fr] gap-3 items-end">
                                                                        <div className="text-xs">
                                                                            <div className="text-muted-foreground">Ordered Weight</div>
                                                                            <div className="font-semibold">{weightCheck.expected} kg</div>
                                                                        </div>
                                                                        <div>
                                                                            <label className="text-xs text-muted-foreground">
                                                                                Actual Received Weight (kg) <span className="text-red-500">*</span>
                                                                            </label>
                                                                            <Input
                                                                                type="number"
                                                                                step="any"
                                                                                min={0}
                                                                                className="h-8 text-center font-semibold"
                                                                                placeholder="e.g. 240"
                                                                                value={row.actualWeight}
                                                                                onChange={e => updateItemWeight(indent.id, 'actualWeight', e.target.value)}
                                                                            />
                                                                        </div>
                                                                        <div className="text-xs">
                                                                            <div className="text-muted-foreground">Weight Variance</div>
                                                                            <div className={`font-semibold ${weightCheck.outOfTolerance ? 'text-red-600' : 'text-green-700'}`}>
                                                                                {formatVariance(weightCheck.variance, weightCheck.percent)}
                                                                            </div>
                                                                        </div>
                                                                        {weightCheck.outOfTolerance && (
                                                                            <div>
                                                                                <label className="text-xs text-muted-foreground">
                                                                                    Variance Reason <span className="text-red-500">*</span>
                                                                                    <span className="ml-1">(more than ±{weightTolerance}%)</span>
                                                                                </label>
                                                                                <Input
                                                                                    className="h-8"
                                                                                    placeholder="Why is the weight different?"
                                                                                    value={row.varianceReason}
                                                                                    onChange={e => updateItemWeight(indent.id, 'varianceReason', e.target.value)}
                                                                                />
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        )}
                                                        </Fragment>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>

                                        <div className="flex items-center gap-3">
                                            <Button
                                                type="button"
                                                className={`h-11 px-8 text-sm font-bold text-white shadow-lg ring-2 ring-offset-2 transition-all hover:scale-[1.02] hover:shadow-xl ${purchaseVerified ? 'bg-green-600 ring-green-300 hover:bg-green-700' : 'animate-pulse bg-blue-600 ring-blue-300 hover:animate-none hover:bg-blue-700'}`}
                                                onClick={() => setShowPurchasePage(true)}
                                            >
                                                {purchaseVerified ? '✓ Purchase Verified' : 'Purchase Verified'}
                                            </Button>
                                            {purchaseVerified && <span className="rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700">Verified</span>}
                                        </div>
                                    </div>
                                </div>

                                {/* Purchase Verified — full page */}
                                {showPurchasePage && createPortal(
                                    <div className="fixed inset-0 z-[70] h-dvh w-screen overflow-y-auto bg-background">
                                        <div className="w-full space-y-4 p-4 sm:p-6 lg:p-10">
                                            <div className="flex items-center justify-between">
                                                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => setShowPurchasePage(false)}>← Back</Button>
                                                <span className="text-xs font-mono font-semibold text-primary">{selectedIndent.poNumber}</span>
                                            </div>
                                            <div className="rounded-lg border shadow-sm overflow-hidden">
                                        <div className="bg-muted px-4 py-2 border-b flex items-center justify-between">
                                            <h3 className="text-sm font-semibold">Purchase Verified</h3>
                                            {purchaseVerified && <span className="rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700">Verified</span>}
                                        </div>
                                        <table className="w-full text-xs">
                                            <thead className="bg-muted/50 text-muted-foreground uppercase tracking-wider">
                                                <tr>
                                                    <th className="px-3 py-2 text-left">Item</th>
                                                    <th className="px-3 py-2 text-left">Make</th>
                                                    <th className="px-3 py-2 text-right">PO Rate</th>
                                                    <th className="px-3 py-2 text-right">Receiving Rate</th>
                                                    <th className="px-3 py-2 text-right">Receive Qty</th>
                                                    <th className="px-3 py-2 text-right">Value</th>
                                                    <th className="px-3 py-2 text-left min-w-[240px]">Remark</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y">
                                                {matchingIndents.map((m) => {
                                                    const r = itemRows.find(x => x.indentId === m.id);
                                                    const rate = Number(r?.rate ?? m.rate ?? 0);
                                                    const differs = !!m.rate && rate !== Number(m.rate);
                                                    return (
                                                        <tr key={m.id}>
                                                            <td className="px-3 py-2 font-medium">{m.product}</td>
                                                            <td className="px-3 py-2 text-xs whitespace-nowrap">{m.make || '—'}</td>
                                                            <td className="px-3 py-2 text-right tabular-nums">{m.rate ? `₹${m.rate}` : '—'}</td>
                                                            <td className="px-3 py-2 text-right">
                                                                <Input
                                                                    type="number"
                                                                    step="any"
                                                                    min={0}
                                                                    className={`h-8 w-32 ml-auto text-right font-medium ${differs ? 'border-amber-400 text-amber-600 font-bold' : ''}`}
                                                                    value={r?.rate ?? (m.rate ? String(m.rate) : '')}
                                                                    onChange={e => updateItemRate(m.id, e.target.value)}
                                                                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                                                                />
                                                            </td>
                                                            <td className="px-3 py-2 text-right">
                                                                <Input
                                                                    type="number"
                                                                    step="any"
                                                                    min={0}
                                                                    className="h-8 w-24 ml-auto text-right font-medium"
                                                                    value={r?.quantity ?? 0}
                                                                    onChange={e => updateItemRow(m.id, 'quantity', Number(e.target.value) || 0)}
                                                                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                                                                />
                                                            </td>
                                                            <td className="px-3 py-2 text-right tabular-nums">₹{(rate * (r?.quantity ?? 0)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                                                            <td className="px-3 py-2">
                                                                <Input
                                                                    placeholder="Remark (optional)"
                                                                    className="h-8 text-xs"
                                                                    disabled={!canPurchaseVerify}
                                                                    value={r?.purchaseRemark ?? ''}
                                                                    onChange={e => updateItemPurchaseRemark(m.id, e.target.value)}
                                                                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                                                                />
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                                <tr className="bg-muted/30 font-semibold">
                                                    <td className="px-3 py-2" colSpan={5}>Items Total</td>
                                                    <td className="px-3 py-2 text-right tabular-nums">₹{matchingIndents.reduce((sum, m) => {
                                                        const r = itemRows.find(x => x.indentId === m.id);
                                                        return sum + Number(r?.rate ?? m.rate ?? 0) * (r?.quantity ?? 0);
                                                    }, 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                                                    <td />
                                                </tr>
                                            </tbody>
                                        </table>
                                        <div className="space-y-2 p-4">
                                            <label className={`flex items-center gap-2 text-sm font-semibold ${canPurchaseVerify ? 'cursor-pointer' : 'opacity-60'}`}>
                                                <input type="checkbox" className="size-4" disabled={!canPurchaseVerify} checked={purchaseVerified} onChange={e => setPurchaseVerified(e.target.checked)} />
                                                Purchase Verified
                                            </label>
                                            {!canPurchaseVerify && <p className="text-[11px] text-muted-foreground">Only the Purchase department can verify. It can also be verified later from the "Purchase Verified" tab.</p>}
                                        </div>
                                    </div>
                                            <div className="flex justify-end">
                                                <Button type="button" className="h-9 px-6 text-xs font-semibold" onClick={() => setShowPurchasePage(false)}>Done</Button>
                                            </div>
                                        </div>
                                    </div>,
                                    document.body
                                )}

                                {extraLines.length > 0 && (
                                    <p className="text-xs text-amber-700">
                                        Extra received over the PO on {extraLines.length} item{extraLines.length > 1 ? 's' : ''} — write the reason in that item's Remark. It will be accepted and shown as "Extra" in History.
                                    </p>
                                )}

                                {/* Billing Details Section */}
                                <div className="space-y-4 pt-2">
                                    <div className="space-y-3">
                                        <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground border-b pb-1 flex items-center gap-2">
                                            <Search size={14} className="text-primary" /> Billing Details
                                        </h4>
                                        
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
                                            {/* Bill Status — always shown */}
                                            <FormField
                                                control={form.control}
                                                name="billStatus"
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel className="text-xs font-semibold">Bill Status <span className="text-red-500">*</span></FormLabel>
                                                        <Select onValueChange={field.onChange} value={field.value}>
                                                            <FormControl>
                                                                <SelectTrigger className="h-10 text-sm shadow-sm">
                                                                    <SelectValue placeholder="Select status" />
                                                                </SelectTrigger>
                                                            </FormControl>
                                                            <SelectContent>
                                                                <SelectItem value="Received">Received</SelectItem>
                                                                <SelectItem value="Not Received">Not Received</SelectItem>
                                                            </SelectContent>
                                                        </Select>
                                                    </FormItem>
                                                )}
                                            />

                                            {/* Challan / Bill Number — always shown, label depends on status */}
                                            <FormField
                                                control={form.control}
                                                name="billNo"
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel className="text-xs font-semibold">
                                                            {form.watch('billStatus') === 'Received' ? 'Bill Number' : 'Challan Number'}
                                                            {' '}<span className="text-red-500">*</span>
                                                        </FormLabel>
                                                        <FormControl>
                                                            <Input className="h-10 text-sm shadow-sm" {...field} />
                                                        </FormControl>
                                                    </FormItem>
                                                )}
                                            />

                                            {/* Bill Amount — only when Received */}
                                            {form.watch('billStatus') === 'Received' && (
                                                <>
                                                    <FormField
                                                        control={form.control}
                                                        name="billAmount"
                                                        render={({ field }) => (
                                                            <FormItem>
                                                                <FormLabel className="text-xs font-semibold">Bill Amount <span className="text-red-500">*</span></FormLabel>
                                                                <FormControl>
                                                                    <Input type="number" step="0.01" className="h-10 text-sm shadow-sm" {...field} />
                                                                </FormControl>
                                                            </FormItem>
                                                        )}
                                                    />

                                                </>
                                            )}

                                        </div>
                                    </div>
                                </div>

                                {/* Photos Section (Bottom) */}
                                <div className="bg-muted/30 p-4 rounded-lg border border-dashed border-muted-foreground/20">
                                    <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                                        <Truck size={14} className="text-primary" /> Attachment Photos
                                    </h4>
                                    
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                                        <FormField
                                            control={form.control}
                                            name="photoOfItem"
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel className="text-xs">Photo of Received Items <span className="text-red-500">*</span></FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            type="file"
                                                            className="h-10 text-xs shadow-sm bg-background cursor-pointer"
                                                            onChange={(e) => field.onChange(e.target.files?.[0])}
                                                        />
                                                    </FormControl>
                                                </FormItem>
                                            )}
                                        />

                                        {form.watch('billStatus') === 'Received' && (
                                            <FormField
                                                control={form.control}
                                                name="photoOfBill"
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel className="text-xs">Photo of Invoice / Bill <span className="text-red-500">*</span></FormLabel>
                                                        <FormControl>
                                                            <Input
                                                                type="file"
                                                                className="h-10 text-xs shadow-sm bg-background cursor-pointer"
                                                                onChange={(e) => field.onChange(e.target.files?.[0])}
                                                            />
                                                        </FormControl>
                                                    </FormItem>
                                                )}
                                            />
                                        )}
                                    </div>

                                </div>
                                </>)}

                                <DialogFooter className="border-t pt-4">
                                    <DialogClose asChild>
                                        <Button variant="ghost" type="button" className="text-xs h-9">
                                            Cancel
                                        </Button>
                                    </DialogClose>
                                    <Button type="submit" disabled={loading || !watchedReceiveType || itemRows.length === 0} className="h-9 px-6 font-semibold shadow-lg hover:shadow-xl transition-all">
                                        {loading ? (
                                            <>
                                                <Loader size={18} color="#ffffff" className="mr-2" />
                                                Processing...
                                            </>
                                        ) : (
                                            'Submit & Process'
                                        )}
                                    </Button>
                                </DialogFooter>
                            </form>
                        </Form>
                      </div>
                    </div>
                )}
            </Dialog>

            {/* History detail dialog */}
            <Dialog open={!!historyViewGroup} onOpenChange={(open) => !open && setHistoryViewGroup(null)}>
                <DialogContent className="max-w-[95vw] sm:max-w-[95vw] max-h-[90dvh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Received Items — {historyViewGroup?.poNumber}</DialogTitle>
                    </DialogHeader>

                    {/* GRN Badge */}
                    <div className="space-y-6 py-2">
                    {historyViewGroup?.items[0]?.grnNumber && (
                        <div className="flex items-center gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                            <div className="flex flex-col">
                                <span className="text-[10px] uppercase tracking-wider text-emerald-600 font-bold">GRN Number</span>
                                <span className="font-mono text-base font-bold text-emerald-800">{historyViewGroup.items[0].grnNumber}</span>
                            </div>
                        </div>
                    )}
                        {(() => {
                            const first = historyViewGroup?.items[0];
                            return (
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-muted/30 p-4 rounded-lg">
                                    <div>
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">PO Number</p>
                                        <p className="text-sm font-medium">{historyViewGroup?.poNumber}</p>
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Vendor</p>
                                        <p className="text-sm font-medium">{historyViewGroup?.vendor}</p>
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Date</p>
                                        <p className="text-sm font-medium">{historyViewGroup?.receivedDate}</p>
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Bill Status</p>
                                        <Pill variant={historyViewGroup?.billStatus === 'Received' ? 'primary' : 'secondary'}>
                                            {historyViewGroup?.billStatus || '—'}
                                        </Pill>
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Bill / Challan No.</p>
                                        <p className="text-sm font-medium">{first?.billNumber || '—'}</p>
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Bill Amount</p>
                                        <p className="text-sm font-medium">{first?.billAmount ? `₹${first.billAmount.toLocaleString()}` : '—'}</p>
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Item Photo</p>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {first?.photoOfProduct ? (
                                                <a href={first.photoOfProduct} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline font-semibold px-2 py-0.5 bg-blue-50 border border-blue-200 rounded">
                                                    View
                                                </a>
                                            ) : (
                                                <span className="text-xs text-muted-foreground">—</span>
                                            )}
                                            <input
                                                type="file"
                                                id={`upload-item-photo-${historyViewGroup?.poNumber}`}
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    if (file) {
                                                        handleUpdatePhoto(file, 'product');
                                                        e.target.value = '';
                                                    }
                                                }}
                                            />
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="h-6 text-[10px] px-2 flex items-center gap-1 border-slate-300 hover:bg-slate-100 shadow-none font-medium"
                                                disabled={isUpdatingPhoto}
                                                onClick={() => document.getElementById(`upload-item-photo-${historyViewGroup?.poNumber}`)?.click()}
                                            >
                                                <UploadOutlined className="text-[10px]" />
                                                {isUpdatingPhoto && photoUpdateType === 'product' ? 'Updating...' : 'Update Photo'}
                                            </Button>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Bill Photo</p>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {first?.photoOfBill ? (
                                                <a href={first.photoOfBill} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline font-semibold px-2 py-0.5 bg-blue-50 border border-blue-200 rounded">
                                                    View
                                                </a>
                                            ) : (
                                                <span className="text-xs text-muted-foreground">—</span>
                                            )}
                                            <input
                                                type="file"
                                                id={`upload-bill-photo-${historyViewGroup?.poNumber}`}
                                                accept="image/*,application/pdf"
                                                className="hidden"
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    if (file) {
                                                        handleUpdatePhoto(file, 'bill');
                                                        e.target.value = '';
                                                    }
                                                }}
                                            />
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="h-6 text-[10px] px-2 flex items-center gap-1 border-slate-300 hover:bg-slate-100 shadow-none font-medium"
                                                disabled={isUpdatingPhoto}
                                                onClick={() => document.getElementById(`upload-bill-photo-${historyViewGroup?.poNumber}`)?.click()}
                                            >
                                                <UploadOutlined className="text-[10px]" />
                                                {isUpdatingPhoto && photoUpdateType === 'bill' ? 'Updating...' : 'Update Photo'}
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()}

                        <div className="rounded-md border overflow-x-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow className="bg-muted/20">
                                        <TableHead className="text-xs">Product Code</TableHead>
                                        <TableHead className="text-xs">Product</TableHead>
                                        <TableHead className="text-xs text-right">Indent Qty</TableHead>
                                        <TableHead className="text-xs text-right">PO Qty</TableHead>
                                        <TableHead className="text-xs text-right">Rate</TableHead>
                                        <TableHead className="text-xs">UOM</TableHead>
                                        <TableHead className="text-xs text-right">Received Qty</TableHead>
                                        <TableHead className="text-xs text-right text-orange-600">Purchase Return</TableHead>
                                        <TableHead className="text-xs text-right">Damaged Qty</TableHead>
                                        <TableHead className="text-xs text-right">Okay Qty</TableHead>
                                        <TableHead className="text-xs text-right text-orange-600 font-semibold">Remaining Qty</TableHead>
                                        <TableHead className="text-xs">vs PO</TableHead>
                                        <TableHead className="text-xs">Receive Type</TableHead>
                                        <TableHead className="text-xs">Remark</TableHead>
                                        <TableHead className="text-xs text-right">Ordered Wt</TableHead>
                                        <TableHead className="text-xs text-right">Actual Received Wt</TableHead>
                                        <TableHead className="text-xs text-right">Weight Variance</TableHead>
                                        <TableHead className="text-xs">Variance Reason</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {(() => {
                                        const runningTotals: Record<string, number> = {};
                                        const sortedItems = historyViewGroup?.items.slice().sort((a, b) => {
                                            const prodCompare = (a.product || '').localeCompare(b.product || '');
                                            if (prodCompare !== 0) return prodCompare;
                                            // Chronological order (oldest first) within the same product
                                            return new Date(a.createdAtRaw).getTime() - new Date(b.createdAtRaw).getTime();
                                        }) || [];

                                        return sortedItems.map((item, i) => {
                                            const code = item.productCode || item.product || 'unknown';
                                            
                                            // receivedQuantity stored in DB = okay qty (good only)
                                            const okayQty = item.receivedQuantity;
                                            const grossReceived = item.receivedQuantity + item.damagedQuantity;

                                            // Remaining = PO Qty − (gross received + purchase return), matching pending view formula
                                            runningTotals[code] = (runningTotals[code] || 0) + grossReceived + (item.purchaseReturn || 0);
                                            
                                            // Extra/short against the PO, measured before a "Full" receipt closes the item.
                                            const balanceVsPo = qtyBalance(item.orderQuantity, runningTotals[code] - grossReceived - (item.purchaseReturn || 0), grossReceived + (item.purchaseReturn || 0));

                                            // A "Full" receipt closes the item, so nothing remains after it.
                                            if (item.receiveType === 'Full') runningTotals[code] = Math.max(runningTotals[code], item.orderQuantity);
                                            const remainingQty = Math.max(0, item.orderQuantity - runningTotals[code]);
                                            
                                            return (
                                                <TableRow key={i}>
                                                    <TableCell className="text-xs font-mono">{item.productCode || '—'}</TableCell>
                                                    <TableCell className="text-xs font-medium max-w-[200px]">{item.product}<MakeText make={item.make} /></TableCell>
                                                    <TableCell className="text-xs text-right">{item.indentQuantity ? `${fmtQ(item.indentQuantity)} ${item.indentUom || ''}` : '—'}</TableCell>
                                                    <TableCell className="text-xs text-right font-medium">{item.orderQuantity || '—'}</TableCell>
                                                    <TableCell className="text-xs text-right tabular-nums">{(item.receivedRate ?? item.poRate) ? `₹${Number(item.receivedRate ?? item.poRate).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}</TableCell>
                                                    <TableCell className="text-xs"><UomText uom={item.uom} /></TableCell>
                                                    <TableCell className="text-xs text-right">{grossReceived}</TableCell>
                                                    <TableCell className="text-xs text-right font-medium text-orange-600">{item.purchaseReturn}</TableCell>
                                                    <TableCell className="text-xs text-right">{item.damagedQuantity}</TableCell>
                                                    <TableCell className="text-xs text-right font-semibold text-green-700">
                                                        {okayQty}
                                                    </TableCell>
                                                    <TableCell className="text-xs text-right font-semibold text-orange-600">
                                                        {remainingQty}
                                                    </TableCell>
                                                    <TableCell className="text-xs">{item.orderQuantity ? <QtyStatusChip balance={balanceVsPo} uom={item.uom} /> : '—'}</TableCell>
                                                    <TableCell className="text-xs">
                                                        {item.receiveType === 'Full' ? 'Fully' : item.receiveType === 'Partial' ? 'Partially' : '—'}
                                                    </TableCell>
                                                    <TableCell className="text-xs max-w-[220px] whitespace-normal">{item.remark || '—'}</TableCell>
                                                    <TableCell className="text-xs text-right">{item.expectedWeight != null ? `${item.expectedWeight} kg` : '—'}</TableCell>
                                                    <TableCell className="text-xs text-right font-medium">{item.actualReceivedWeight != null ? `${item.actualReceivedWeight} kg` : '—'}</TableCell>
                                                    <TableCell className={`text-xs text-right ${item.weightVariancePercent != null && Math.abs(item.weightVariancePercent) > weightTolerance ? 'text-red-600 font-semibold' : ''}`}>
                                                        {formatVariance(item.weightVariance, item.weightVariancePercent)}
                                                    </TableCell>
                                                    <TableCell className="text-xs max-w-[220px] whitespace-normal">{item.varianceReason || '—'}</TableCell>
                                                </TableRow>
                                            );
                                        });
                                    })()}
                                </TableBody>
                            </Table>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* ── Confirmation: Indent vs PO vs Received (read-only check before saving) ── */}
            <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <DialogContent className="w-full max-w-[95vw] lg:max-w-[min(95vw,84rem)] max-h-[90dvh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Confirm Receipt — PO {selectedIndent?.poNumber}</DialogTitle>
                        <DialogDescription>
                            Check how much was indented, ordered and what you are receiving now. Nothing is saved until you confirm.
                        </DialogDescription>
                    </DialogHeader>
                    {confirmData && (() => {
                        const isFull = confirmData.values.receiveType === 'Full';
                        const rows = confirmData.itemsToReceive.map((item) => {
                            const m = matchingIndents.find(i => i.id === item.indentId);
                            const poQty = m?.quantity || 0;
                            const before = m?.receivedBefore || 0;
                            const balance = qtyBalance(poQty, before, item.quantity);
                            const okay = Math.max(0, item.quantity - item.purchaseReturn - item.damagedQuantity);
                            return { item, m, poQty, before, balance, okay, weight: getWeightCheck(item) };
                        });
                        const shortRows = rows.filter(r => r.balance > 0);
                        const extraRows = rows.filter(r => r.balance < 0);
                        return (
                            <div className="space-y-4">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="rounded-full bg-muted px-3 py-1 font-semibold">Receive type: {isFull ? 'Full (closes the items)' : 'Partial'}</span>
                                    <span className="rounded-full bg-muted px-3 py-1">Vendor: <b>{selectedIndent?.vendor}</b></span>
                                    {extraRows.length > 0 && <span className="rounded-full bg-red-50 px-3 py-1 font-semibold text-red-700 ring-1 ring-red-200">{extraRows.length} item(s) with EXTRA qty</span>}
                                    {shortRows.length > 0 && <span className="rounded-full bg-amber-50 px-3 py-1 font-semibold text-amber-700 ring-1 ring-amber-200">{shortRows.length} item(s) SHORT</span>}
                                    {shortRows.length === 0 && extraRows.length === 0 && <span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-200">Everything matches the PO</span>}
                                </div>

                                <div className="overflow-x-auto rounded-md border">
                                    <Table>
                                        <TableHeader>
                                            <TableRow className="bg-muted/30">
                                                <TableHead className="text-xs">Product</TableHead>
                                                <TableHead className="text-xs text-right">Indent Qty</TableHead>
                                                <TableHead className="text-xs text-right">PO Qty</TableHead>
                                                <TableHead className="text-xs text-right">Received Before</TableHead>
                                                <TableHead className="text-xs text-right font-bold">Receiving Now</TableHead>
                                                <TableHead className="text-xs text-right text-orange-600">Return</TableHead>
                                                <TableHead className="text-xs text-right">Damaged</TableHead>
                                                <TableHead className="text-xs text-right text-green-700">Okay Qty</TableHead>
                                                <TableHead className="text-xs text-right">Balance After</TableHead>
                                                <TableHead className="text-xs">Extra / Short</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {rows.map(({ item, m, poQty, before, balance, okay, weight }) => (
                                                <Fragment key={item.indentId}>
                                                    <TableRow>
                                                        <TableCell className="text-xs font-medium max-w-[200px] whitespace-normal">{m?.product}<MakeText make={m?.make} /></TableCell>
                                                        <TableCell className="text-xs text-right">{fmtQ(m?.indentQuantity)} {m?.indentUom}</TableCell>
                                                        <TableCell className="text-xs text-right font-medium">{fmtQ(poQty)} <UomText uom={m?.uom} inline /></TableCell>
                                                        <TableCell className="text-xs text-right text-muted-foreground">{fmtQ(before)}</TableCell>
                                                        <TableCell className="text-sm text-right font-bold">{fmtQ(item.quantity)} <UomText uom={m?.uom} inline /></TableCell>
                                                        <TableCell className="text-xs text-right text-orange-600">{fmtQ(item.purchaseReturn)}</TableCell>
                                                        <TableCell className="text-xs text-right">{fmtQ(item.damagedQuantity)}</TableCell>
                                                        <TableCell className="text-xs text-right font-semibold text-green-700">{fmtQ(okay)}</TableCell>
                                                        <TableCell className="text-xs text-right">{balance > 0 ? fmtQ(balance) : 0}</TableCell>
                                                        <TableCell><QtyStatusChip balance={balance} uom={m?.uom} /></TableCell>
                                                    </TableRow>
                                                    {(balance !== 0 || weight) && (
                                                        <TableRow className="bg-muted/20 hover:bg-muted/20">
                                                            <TableCell colSpan={10} className="py-2 text-xs">
                                                                {balance > 0 && (
                                                                    <p className={isFull ? 'text-amber-700' : 'text-muted-foreground'}>
                                                                        {isFull
                                                                            ? `Short by ${fmtQ(balance)} ${m?.uom || ''}: receive type is Full, so this item will be CLOSED with this shortfall.`
                                                                            : `${fmtQ(balance)} ${m?.uom || ''} will remain pending on this PO.`}
                                                                    </p>
                                                                )}
                                                                {balance < 0 && <p className="text-red-700">{fmtQ(Math.abs(balance))} {m?.uom || ''} more than the PO quantity is being received.</p>}
                                                                {weight && (
                                                                    <p className="mt-0.5">
                                                                        Weight: ordered <b>{fmtQ(weight.expected)} kg</b>, actual <b>{weight.actual != null ? `${fmtQ(weight.actual)} kg` : '—'}</b>
                                                                        {weight.variance != null && (
                                                                            <span className={weight.outOfTolerance ? 'font-semibold text-red-600' : 'text-green-700'}> ({formatVariance(weight.variance, weight.percent)})</span>
                                                                        )}
                                                                        {weight.outOfTolerance && item.varianceReason.trim() && <span className="text-muted-foreground"> · Reason: {item.varianceReason.trim()}</span>}
                                                                    </p>
                                                                )}
                                                            </TableCell>
                                                        </TableRow>
                                                    )}
                                                </Fragment>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </div>
                        );
                    })()}
                    <DialogFooter className="gap-2">
                        <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>Go Back &amp; Edit</Button>
                        <Button type="button" onClick={performSubmit} disabled={loading}>Confirm &amp; Submit</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
};

// One pending indent (with its Approved PO and receipts) as a row of the Receive page.
function toReceiveItem(indent: any): ReceiveItemsData {
    const po = indent.poMasters?.[0] || {};
    const poQty = Number(po.quantity) || 0;
    const receivedRecords = indent.received || [];
    const totalReceived = receivedRecords.reduce((sum: number, r: any) => sum + Number(r.receivedQuantity || 0) + Number(r.damagedQuantity || 0) + Number(r.purchaseReturn || 0), 0);
    const remainingQty = poQty - totalReceived;

    return {
        id: indent.id,
        indentNumber: indent.indentNumber || '',
        poNumber: po.poNumber || '',
        uom: po.unit || indent.uom || '',
        poCopy: po.pdf || '',
        vendor: po.partyName || indent.approvedVendorName || '',
        productCode: indent.productCode || '',
        quantity: poQty,
        rate: Number(po.rate) || 0,
        remainingQty: remainingQty > 0 ? remainingQty : 0,
        poDate: po.createdAt || '',
        product: indent.productName || po.product || '',
        make: po.make || indent.make || '',
        firm: indent.firm || 'N/A',
        totalAmount: Number(po.totalPOAmount) || 0,
        quotationNo: po.quotationNumber || 'N/A',
        quotationDate: po.quotationDate || '',
        transportType: po.transportationType || 'N/A',
        approvedActualTime: indent.approvedActualTime ?? null,
        leadTime: po.leadTime || po.lead_time || null,
        indentQuantity: Number(indent.quantity) || 0,
        indentUom: indent.uom || '',
        receivedBefore: totalReceived,
        orderedWeight: indent.orderedWeight ?? null,
    };
}

export default ReceiveItems;
