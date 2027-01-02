import { Database, Plus, Pencil, Trash2, ChevronRight, ChevronDown, History } from 'lucide-react';
import InventoryHistoryDialog from '../element/InventoryHistoryDialog';
import Heading from '../element/Heading';
import UomText, { invalidateUomAlternates } from '../element/UomText';
import { useEffect, useState, useMemo } from 'react';
import { SearchableSelectContent } from '../element/SearchableSelectContent';
import { fetchFromSupabasePaginated, postToSheet, fetchUOMs, postToUOM, updateUOM, fetchFirms, postToFirm, updateFirm, fetchProductCategories, postProductCategory, updateProductCategory, fetchDepartments, postDepartment, updateDepartment, fetchDepartmentHeads, postDepartmentHead, updateDepartmentHead, deleteProductCategory, deleteUOM, deleteDepartment, deleteDepartmentHead, fetchProductGroups, postProductGroup, updateProductGroup, deleteProductGroup, fetchProductSubCategories, postProductSubCategory, updateProductSubCategory, deleteProductSubCategory, fetchSpecifications, postSpecification, updateSpecification, deleteSpecification, addStockInApi, fetchMergeAccess, fetchPaymentTerms, postPaymentTerm, updatePaymentTerm, deletePaymentTerm, fetchTerms, postTerm, updateTerm, deleteTerm, fetchDeliveryTerms, postDeliveryTerm, updateDeliveryTerm, deleteDeliveryTerm, fetchLocations, postLocation, updateLocation, deleteLocation, fetchContractors, postContractor, updateContractor, deleteContractor, fetchTransportationTerms, postTransportationTerm, updateTransportationTerm, deleteTransportationTerm, fetchVendorProductPrices, postVendorProductPrice, putVendorProductPrice, deleteVendorProductPrice, type ProductSubCategoryRow, type VendorProductPriceRow } from '@/lib/fetchers';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { toast } from 'sonner';
import { PuffLoader as Loader } from 'react-spinners';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import type { ColumnDef } from '@tanstack/react-table';
import DataTable from '../element/DataTable';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from '../ui/table';
import { Pill } from '../ui/pill';
import { usePageViewOnly } from '@/components/element/ViewOnlyGuard';
import { smartMatch } from '@/lib/smartSearch';
import { useFirm, ALL_FIRMS } from '@/context/FirmContext';

/* ───── types ───── */
interface MasterRow {
    id: number;
    vendor_name: string | null;
    vendor_gstin: string | null;
    vendor_address: string | null;
    vendor_email: string | null;
    payment_term: string | string[] | null;
    firm_name: string | null;
    contact_person: string | null;
    mobile: string | null;
    pan_number: string | null;
    state: string | null;
    pin_code: string | null;
    price: number | null;
    createdAt: string | null;
    isActive: boolean;
}

interface FirmRow {
    firm_id: number;
    firm_name: string;
    alias: string | null;
    firm_gstin: string | null;
    firm_address: string | null;
    firm_email: string | null;
    contact_person: string | null;
    mobile: string | null;
    pan_number: string | null;
    state: string | null;
    pin_code: string | null;
    isActive: boolean;
}

interface UOMConversionRow {
    conversion_id: number;
    conversionToBase: string | number;
    alternateUom?: {
        uom_id: number;
        uom_name: string;
    };
}

interface UOMRow {
    uom_id: number;
    uom_name: string;
    isActive?: boolean;
    baseConversions?: UOMConversionRow[];
}


interface MasterForm {
    vendor_name: string;
    vendor_gstin: string;
    vendor_address: string;
    vendor_email: string;
    payment_term: string;
    department: string;
    department_head: string;
    item_name: string;
    uom: string;
    firm_name: string;
    alias: string;
    firm_gstin: string;
    firm_address: string;
    firm_email: string;
    contact_person: string;
    mobile: string;
    pan_number: string;
    state: string;
    pin_code: string;
    isActive: string;
    itemCategoryId: string;
    productSubCategoryId: string;
    inventory_status: string;
    stockIn: string;
    minStock: string;
}

const emptyForm: MasterForm = {
    vendor_name: '',
    vendor_gstin: '',
    vendor_address: '',
    vendor_email: '',
    payment_term: '',
    department: '',
    department_head: '',
    item_name: '',
    uom: '',
    firm_name: '',
    alias: '',
    firm_gstin: '',
    firm_address: '',
    firm_email: '',
    contact_person: '',
    mobile: '',
    pan_number: '',
    state: '',
    pin_code: '',
    isActive: 'true',
    itemCategoryId: '',
    productSubCategoryId: '',
    inventory_status: 'Show',
    stockIn: '',
    minStock: '',
};

/* ───── field helper ───── */
function Field({
    label,
    id,
    type = 'text',
    value,
    onChange,
    required,
    placeholder,
    textarea,
    suggestions,
}: {
    label: string;
    id: string;
    type?: string;
    value: string;
    onChange: (val: string) => void;
    required?: boolean;
    placeholder?: string;
    textarea?: boolean;
    suggestions?: string[];
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id} className="text-sm font-medium">
                {label}
                {required && <span className="text-destructive ml-0.5">*</span>}
            </Label>
            {textarea ? (
                <Textarea
                    id={id}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder ?? `Enter ${label.toLowerCase()}`}
                    rows={2}
                    className="resize-none text-sm"
                />
            ) : (
                <Input
                    id={id}
                    type={type}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder ?? `Enter ${label.toLowerCase()}`}
                    className="text-sm"
                    list={suggestions?.length ? `${id}_suggestions` : undefined}
                    autoComplete="off"
                />
            )}
            {suggestions?.length ? (
                <datalist id={`${id}_suggestions`}>
                    {suggestions.map(s => <option key={s} value={s} />)}
                </datalist>
            ) : null}
        </div>
    );
}

// Free-text sub-term lines under a term header, with add / remove.
function SubTermsField({ value, onChange }: { value: string[]; onChange: (val: string[]) => void }) {
    const filled = value.filter(v => v.trim()).length;
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">Sub-terms</Label>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{filled} added</span>
            </div>
            <div className="rounded-lg border bg-muted/20 p-2 space-y-2">
                {value.length === 0 && (
                    <p className="px-1 py-3 text-center text-xs text-muted-foreground">
                        No sub-terms yet. Add the points that appear under this header on the PO.
                    </p>
                )}
                {value.map((term, i) => (
                    <div key={i} className="group flex items-center gap-2 rounded-md bg-background p-1 pl-2 shadow-xs border">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                            {String.fromCharCode(97 + (i % 26))}
                        </span>
                        <Input
                            value={term}
                            autoFocus={i === value.length - 1 && !term}
                            onChange={(e) => onChange(value.map((t, j) => (j === i ? e.target.value : t)))}
                            onKeyDown={(e) => {
                                // Enter on the last line adds the next sub-term instead of submitting the form.
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    if (i === value.length - 1 && term.trim()) onChange([...value, '']);
                                }
                            }}
                            placeholder="e.g. 50% advance against PI"
                            className="h-8 border-0 shadow-none text-sm focus-visible:ring-0"
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                            onClick={() => onChange(value.filter((_, j) => j !== i))}
                            title="Remove sub-term"
                        >
                            <Trash2 size={15} />
                        </Button>
                    </div>
                ))}
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full border-dashed"
                    onClick={() => onChange([...value, ''])}
                >
                    <Plus size={14} className="mr-1" /> Add sub-term
                </Button>
            </div>
        </div>
    );
}

function ActiveStatusField({
    value,
    onChange,
}: {
    value: string;
    onChange: (val: string) => void;
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <Label className="text-sm font-medium">Is Active</Label>
            <Select value={value} onValueChange={onChange}>
                <SelectTrigger className="w-full h-10">
                    <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="true">True</SelectItem>
                    <SelectItem value="false">False</SelectItem>
                </SelectContent>
            </Select>
        </div>
    );
}

function TruncCell({ value, width = 140 }: { value: string | null; width?: number }) {
    if (!value || value === 'null' || value === '---' || value.trim() === '') {
        return <span className="text-muted-foreground">—</span>;
    }
    return (
        <span
            title={value}
            style={{ maxWidth: width }}
            className="truncate inline-block"
        >
            {value}
        </span>
    );
}

function normalizePaymentTerm(value: string | string[] | null | undefined) {
    if (Array.isArray(value)) return value[0] || '';
    return value || '';
}

function activeStatusCol<T>(): ColumnDef<T> {
    return {
        accessorKey: 'isActive',
        header: 'Active Status',
        cell: ({ getValue }) => {
            const val = (getValue() as boolean) !== false;
            return <Pill variant={val ? 'secondary' : 'reject'}>{val ? 'True' : 'False'}</Pill>;
        },
    };
}

function rowActionsCol<T>(
    onEdit: (row: T) => void,
    onRemove: (row: T) => void,
): ColumnDef<T> {
    return {
        id: 'actions',
        header: () => <div className="text-center">Actions</div>,
        cell: ({ row }) => (
            <div className="flex justify-center gap-1">
                <Button variant="ghost" size="icon" className="h-7 w-7" title="Edit"
                    onClick={() => onEdit(row.original)}>
                    <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive"
                    title="Remove" onClick={() => onRemove(row.original)}>
                    <Trash2 className="h-3.5 w-3.5" />
                </Button>
            </div>
        ),
    };
}



/* ───── main component ───── */
export default function MasterData() {
    const { selectedFirm } = useFirm();
    const isViewOnly = usePageViewOnly();
    const [tableData, setTableData] = useState<MasterRow[]>([]);
    const [dataLoading, setDataLoading] = useState(true);
    const [sheetOpen, setSheetOpen] = useState(false);
    const [form, setForm] = useState<MasterForm>(emptyForm);
    const [submitting, setSubmitting] = useState(false);
    const [vendorFilter, setVendorFilter] = useState('All');
    const [priceSearch, setPriceSearch] = useState('');
    // Vendor Price List (per-product prices per vendor)
    const [vppData, setVppData] = useState<VendorProductPriceRow[]>([]);
    const [vppDialogOpen, setVppDialogOpen] = useState(false);
    const [vppSubmitting, setVppSubmitting] = useState(false);
    const [vppEditingId, setVppEditingId] = useState<number | null>(null);
    const [vppVendor, setVppVendor] = useState<{ id: number; name: string } | null>(null);
    const [vppItems, setVppItems] = useState<{ id?: number; productName: string; uom: string; price: string; validFrom: string; validUpto: string }[]>([
        { productName: '', uom: '', price: '', validFrom: '', validUpto: '' },
    ]);
    const [vppDeletedIds, setVppDeletedIds] = useState<number[]>([]);
    const [expandedVendors, setExpandedVendors] = useState<Set<string>>(new Set());
    const [inventoryTableData, setInventoryTableData] = useState<any[]>([]);
    const [activeTab, setActiveTab] = useState<'item' | 'vendor' | 'firm' | 'productCategory' | 'productSubCategory' | 'productGroup' | 'uom' | 'department' | 'departmentHead' | 'specification' | 'paymentTerm' | 'term' | 'deliveryTerm' | 'location' | 'transportationTerm' | 'contractor'>('item');
    const [pageTab, setPageTab] = useState<'inventory' | 'vendor' | 'vendorPrice' | 'firm' | 'productCategory' | 'productSubCategory' | 'productGroup' | 'uom' | 'department' | 'departmentHead' | 'specification' | 'paymentTerm' | 'term' | 'deliveryTerm' | 'location' | 'transportationTerm' | 'contractor'>('productCategory');

    // Edit dialog state
    const [editDialogOpen, setEditDialogOpen] = useState(false);
    const [editDialogType, setEditDialogType] = useState<'inventory' | 'vendor' | 'firm'>('inventory');
    const [editDialogForm, setEditDialogForm] = useState<MasterForm>(emptyForm);
    const [editingId, setEditingId] = useState<number | null>(null);
    // Saved stock numbers of the inventory item being edited (drives the Stock In preview).
    const [editStockBase, setEditStockBase] = useState<{ purchaseQuantity: number; stockIn: number; storeOut: number; loanOut: number } | null>(null);
    const [addStockQty, setAddStockQty] = useState('');
    // Firm of the product being edited. '' = it sits in several firms.
    const [editFirm, setEditFirm] = useState('');
    const [editFirmSaved, setEditFirmSaved] = useState('');
    const [editFirmStock, setEditFirmStock] = useState<{ firm: string; qty: number }[]>([]);
    const [canMergeFirms, setCanMergeFirms] = useState(true);
    const [addingStockIn, setAddingStockIn] = useState(false);
    const [simpleEditOpen, setSimpleEditOpen] = useState(false);
    const [simpleEditType, setSimpleEditType] = useState<'productCategory' | 'productSubCategory' | 'productGroup' | 'uom' | 'department' | 'departmentHead' | 'specification' | 'paymentTerm' | 'term' | 'deliveryTerm' | 'location' | 'transportationTerm' | 'contractor'>('productCategory');
    const [simpleEditId, setSimpleEditId] = useState<number | null>(null);
    const [simpleEditName, setSimpleEditName] = useState('');
    const [simpleEditActive, setSimpleEditActive] = useState('true');
    const [simpleEditProductCategoryId, setSimpleEditProductCategoryId] = useState<string>('none');
    const [simpleEditSpecificationIds, setSimpleEditSpecificationIds] = useState<number[]>([]);
    const [postAddReturn, setPostAddReturn] = useState<'item' | 'vendor' | 'editInventory' | null>(null);

    const [isAddingDepartment, setIsAddingDepartment] = useState(false);
    const [newDepartmentName, setNewDepartmentName] = useState('');
    const [editIsAddingDepartment, setEditIsAddingDepartment] = useState(false);
    const [editNewDepartmentName, setEditNewDepartmentName] = useState('');

    const [isAddingHead, setIsAddingHead] = useState(false);
    const [newHeadName, setNewHeadName] = useState('');
    const [editIsAddingHead, setEditIsAddingHead] = useState(false);
    const [editNewHeadName, setEditNewHeadName] = useState('');


    const [uoms, setUoms] = useState<UOMRow[]>([]);
    const [isAddingUOM, setIsAddingUOM] = useState(false);
    const [newUOMName, setNewUOMName] = useState('');
    const [addingUOM, setAddingUOM] = useState(false);
    const [firms, setFirms] = useState<FirmRow[]>([]);
    const [productCategories, setProductCategories] = useState<{ product_category_id: number, product_category_name: string, isActive?: boolean, specifications?: { id: number; name: string }[], productSubCategories?: { product_sub_category_id: number; product_sub_category_name: string; isActive: boolean }[] }[]>([]);
    const [isAddingCategory, setIsAddingCategory] = useState(false);
    const [newCategoryName, setNewCategoryName] = useState('');
    const [newCategorySpecificationIds, setNewCategorySpecificationIds] = useState<number[]>([]);
    const [addingCategory, setAddingCategory] = useState(false);
    const [productGroups, setProductGroups] = useState<{ product_group_id: number, product_group_name: string, isActive?: boolean }[]>([]);
    const [newGroupName, setNewGroupName] = useState('');
    const [productSubCategories, setProductSubCategories] = useState<ProductSubCategoryRow[]>([]);
    const [newSubCategoryName, setNewSubCategoryName] = useState('');
    const [newSubCategoryProductCategoryId, setNewSubCategoryProductCategoryId] = useState<string>('none');
    const [newSubCategorySpecificationIds, setNewSubCategorySpecificationIds] = useState<number[]>([]);
    const [newMasterActive, setNewMasterActive] = useState('true');

    const [allDepartments, setAllDepartments] = useState<{ id: number, name: string, isActive?: boolean }[]>([]);
    const [allDepartmentHeads, setAllDepartmentHeads] = useState<{ id: number, name: string, isActive?: boolean }[]>([]);
    const [addingDepartment, setAddingDepartment] = useState(false);
    const [addingHead, setAddingHead] = useState(false);
    const [allSpecifications, setAllSpecifications] = useState<{ id: number, name: string, isActive?: boolean }[]>([]);
    const [newSpecificationName, setNewSpecificationName] = useState('');
    const [allPaymentTerms, setAllPaymentTerms] = useState<{ id: number, name: string, isActive?: boolean }[]>([]);
    const [newPaymentTermMasterName, setNewPaymentTermMasterName] = useState('');
    const [allTerms, setAllTerms] = useState<{ id: number, name: string, isActive?: boolean, subTerms?: string[] }[]>([]);
    const [newTermName, setNewTermName] = useState('');
    const [newTermSubTerms, setNewTermSubTerms] = useState<string[]>([]);
    const [simpleEditSubTerms, setSimpleEditSubTerms] = useState<string[]>([]);
    const [allDeliveryTerms, setAllDeliveryTerms] = useState<{ id: number, name: string, isActive?: boolean }[]>([]);
    const [newDeliveryTermName, setNewDeliveryTermName] = useState('');
    const [allLocations, setAllLocations] = useState<{ id: number, name: string, isActive?: boolean }[]>([]);
    const [newLocationName, setNewLocationName] = useState('');
    const [inventoryLocation, setInventoryLocation] = useState('');
    const [editInventoryLocation, setEditInventoryLocation] = useState('');
    const [allContractors, setAllContractors] = useState<{ id: number, name: string, isActive?: boolean }[]>([]);
    const [newContractorName, setNewContractorName] = useState('');
    const [allTransportationTerms, setAllTransportationTerms] = useState<{ id: number, name: string, isActive?: boolean }[]>([]);
    const [newTransportationTermName, setNewTransportationTermName] = useState('');

    // Edit dialog UOM/Firm add state (separate from add dialog)
    const [editIsAddingUOM, setEditIsAddingUOM] = useState(false);
    const [editNewUOMName, setEditNewUOMName] = useState('');
    const [editAddingUOM, setEditAddingUOM] = useState(false);
    const [editIsAddingFirm, setEditIsAddingFirm] = useState(false);
    const [editNewFirmName, setEditNewFirmName] = useState('');
    const [editAddingFirm, setEditAddingFirm] = useState(false);
    const [editIsAddingCategory, setEditIsAddingCategory] = useState(false);
    const [editNewCategoryName, setEditNewCategoryName] = useState('');
    const [editAddingCategory, setEditAddingCategory] = useState(false);
    const [editAddingDepartment, setEditAddingDepartment] = useState(false);
    const [editAddingHead, setEditAddingHead] = useState(false);
    const [editIsAddingPaymentTerm, setEditIsAddingPaymentTerm] = useState(false);
    const [editNewPaymentTermName, setEditNewPaymentTermName] = useState('');
    const [isAddingPaymentTerm, setIsAddingPaymentTerm] = useState(false);
    const [newPaymentTermName, setNewPaymentTermName] = useState('');
    const [showAddInvAdditionalUOM, setShowAddInvAdditionalUOM] = useState(false);
    const [addInvAdditionalUOMName, setAddInvAdditionalUOMName] = useState('');
    const [addInvAdditionalUOMConversion, setAddInvAdditionalUOMConversion] = useState('');
    const [additionalUomDrafts, setAdditionalUomDrafts] = useState<{ uomName: string; uomId: number; conversionToBase: number }[]>([]);
    const [selectedProductGroups, setSelectedProductGroups] = useState<{ id: number; name: string }[]>([]);
    const [inventorySpecificationsText, setInventorySpecificationsText] = useState('');
    const [showEditInvAdditionalUOM, setShowEditInvAdditionalUOM] = useState(false);
    const [editInvAdditionalUOMName, setEditInvAdditionalUOMName] = useState('');
    const [editInvAdditionalUOMConversion, setEditInvAdditionalUOMConversion] = useState('');
    const [editAdditionalUomDrafts, setEditAdditionalUomDrafts] = useState<{ uomName: string; uomId: number; conversionToBase: number }[]>([]);
    const [editSelectedProductGroups, setEditSelectedProductGroups] = useState<{ id: number; name: string }[]>([]);
    const [editInventorySpecificationsText, setEditInventorySpecificationsText] = useState('');

    const uniqueVendors = Array.from(new Set(tableData.map(r => r.vendor_name).filter(Boolean))).sort();

    // Derive unique payment terms from the PaymentTerm master registry (source of truth)
    const uniquePaymentTerms = useMemo(() =>
        allPaymentTerms.filter(t => t.isActive !== false).map(t => t.name).sort(),
    [allPaymentTerms]);

    const uniqueDepartments = useMemo(() =>
        allDepartments.filter(d => d.isActive !== false).map(d => d.name).sort() as string[],
    [allDepartments]);

    const uniqueHeads = useMemo(() =>
        allDepartmentHeads.filter(h => h.isActive !== false).map(h => h.name).sort() as string[],
    [allDepartmentHeads]);

    const inventoryData = useMemo(() => inventoryTableData, [inventoryTableData]);

    const vendorData = useMemo(() => {
        const vendors = tableData.filter(r => r.vendor_name && r.vendor_name !== 'null');
        return vendorFilter === 'All' ? vendors : vendors.filter(r => r.vendor_name === vendorFilter);
    }, [tableData, vendorFilter]);

    // Unique vendors (id + name) from the vendor master for the price-list dropdown
    const vendorOptions = useMemo(() => {
        const map = new Map<string, { id: number; name: string }>();
        tableData.forEach(r => {
            const name = (r.vendor_name || '').trim();
            if (name && name !== 'null' && !map.has(name)) {
                map.set(name, { id: r.id, name });
            }
        });
        return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    }, [tableData]);

    // Unique inventory product names for the item dropdown
    const productOptions = useMemo(() => {
        const map = new Map<string, { name: string; uom: string }>();
        inventoryTableData.forEach((r: any) => {
            const name = (r.itemName || '').trim();
            if (name && !map.has(name)) map.set(name, { name, uom: r.uom || '' });
        });
        return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    }, [inventoryTableData]);

    const vendorPriceData = useMemo(() => {
        const q = priceSearch.trim();
        const filtered = q
            ? vppData.filter(r => smartMatch([r.vendorName, r.productName], q))
            : vppData;
        return [...filtered].sort((a, b) =>
            (a.vendorName || '').localeCompare(b.vendorName || '') ||
            (a.productName || '').localeCompare(b.productName || ''));
    }, [vppData, priceSearch]);

    const groupedVppData = useMemo(() => {
        const groups = new Map<string, VendorProductPriceRow[]>();
        vendorPriceData.forEach(row => {
            const key = (row.vendorName || '').trim() || 'Unknown';
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(row);
        });
        return Array.from(groups.entries()).map(([vendorName, items]) => ({ vendorName, items }));
    }, [vendorPriceData]);

    function toggleVendorExpand(vendorName: string) {
        setExpandedVendors(prev => {
            const next = new Set(prev);
            next.has(vendorName) ? next.delete(vendorName) : next.add(vendorName);
            return next;
        });
    }

    async function loadVendorProductPrices() {
        const data = await fetchVendorProductPrices();
        setVppData(data || []);
    }

    function openVppDialog() {
        setVppEditingId(null);
        setVppVendor(null);
        setVppItems([{ productName: '', uom: '', price: '', validFrom: '', validUpto: '' }]);
        setVppDeletedIds([]);
        setVppDialogOpen(true);
    }

    function openVppEditDialog(row: VendorProductPriceRow) {
        setVppEditingId(row.id);
        const vendorName = (row.vendorName || '').trim();
        const vendor = vendorOptions.find(v => v.name === vendorName);
        setVppVendor(vendor ? { id: vendor.id, name: vendor.name } : { id: row.vendorId ?? 0, name: vendorName });
        const existingRows = vppData.filter(r => (r.vendorName || '').trim() === vendorName);
        setVppItems(existingRows.length > 0
            ? existingRows.map(r => ({
                id: r.id,
                productName: r.productName || '',
                uom: r.uom || '',
                price: r.price != null ? String(r.price) : '',
                validFrom: r.validFrom ? new Date(r.validFrom).toISOString().split('T')[0] : '',
                validUpto: r.validUpto ? new Date(r.validUpto).toISOString().split('T')[0] : ''
            }))
            : [{ id: row.id, productName: row.productName || '', uom: row.uom || '', price: row.price != null ? String(row.price) : '', validFrom: row.validFrom ? new Date(row.validFrom).toISOString().split('T')[0] : '', validUpto: row.validUpto ? new Date(row.validUpto).toISOString().split('T')[0] : '' }]
        );
        setVppDeletedIds([]);
        setVppDialogOpen(true);
    }

    function addVppItem() {
        setVppItems(prev => [...prev, { productName: '', uom: '', price: '', validFrom: '', validUpto: '' }]);
    }

    function removeVppItem(index: number) {
        const item = vppItems[index];
        if (item.id) {
            setVppDeletedIds(prev => [...prev, item.id]);
        }
        setVppItems(prev => {
            if (prev.length <= 1) {
                return [{ productName: '', uom: '', price: '', validFrom: '', validUpto: '' }];
            }
            return prev.filter((_, i) => i !== index);
        });
    }

    function updateVppItem(index: number, key: 'productName' | 'uom' | 'price' | 'validFrom' | 'validUpto', value: string) {
        setVppItems(prev => prev.map((item, i) => {
            if (i !== index) return item;
            const next = { ...item, [key]: value };
            // Auto-fill UOM from the selected product (still editable)
            if (key === 'productName') {
                const prod = productOptions.find(p => p.name === value);
                if (prod) next.uom = prod.uom;
            }
            return next;
        }));
    }

    async function handleVppSubmit() {
        if (isViewOnly) {
            toast.info('View-only access: you cannot save changes on this page.');
            return;
        }
        if (!vppVendor) {
            toast.error('Select a vendor');
            return;
        }
        const rows = vppItems.filter(it => it.productName.trim());
        if (rows.length === 0) {
            toast.error('Select at least one item');
            return;
        }
        for (const it of rows) {
            if (it.price.trim() !== '' && (isNaN(Number(it.price)) || Number(it.price) < 0)) {
                toast.error(`Enter a valid price for ${it.productName}`);
                return;
            }
        }

        // The same product may appear multiple times, as long as their validity
        // periods (Valid From / Valid Upto) do not overlap. Null = open-ended.
        const rangesOverlap = (aFrom: string, aUpto: string, bFrom: string, bUpto: string) => {
            const aStart = aFrom ? new Date(aFrom).getTime() : -Infinity;
            const aEnd = aUpto ? new Date(aUpto).getTime() : Infinity;
            const bStart = bFrom ? new Date(bFrom).getTime() : -Infinity;
            const bEnd = bUpto ? new Date(bUpto).getTime() : Infinity;
            return aStart <= bEnd && bStart <= aEnd;
        };
        const byProduct = new Map<string, typeof rows>();
        for (const it of rows) {
            const key = it.productName.trim().toLowerCase();
            if (!byProduct.has(key)) byProduct.set(key, []);
            byProduct.get(key)!.push(it);
        }
        for (const [, group] of byProduct) {
            for (let i = 0; i < group.length; i++) {
                for (let j = i + 1; j < group.length; j++) {
                    if (rangesOverlap(group[i].validFrom, group[i].validUpto, group[j].validFrom, group[j].validUpto)) {
                        toast.error(`"${group[i].productName}" has overlapping validity periods. Adjust the Valid From / Valid Upto dates so they don't overlap.`);
                        return;
                    }
                }
            }
        }

        setVppSubmitting(true);
        try {
            const savePromises = rows.map(it => {
                const payload = {
                    vendorId: vppVendor.id,
                    vendorName: vppVendor.name,
                    productName: it.productName.trim(),
                    uom: it.uom.trim() || null,
                    price: it.price.trim() === '' ? null : Number(it.price),
                    validFrom: it.validFrom || null,
                    validUpto: it.validUpto || null,
                };
                if (it.id) {
                    return putVendorProductPrice(it.id, payload);
                } else {
                    return postVendorProductPrice(payload);
                }
            });

            const deletePromises = vppDeletedIds.map(id => deleteVendorProductPrice(id));

            const results = await Promise.all([...savePromises, ...deletePromises]);
            if (results.some(r => !r.success)) {
                const failed = results.find(r => !r.success);
                let msg = failed?.error || 'Failed to save some items';
                try { msg = JSON.parse(msg).error ?? msg; } catch { /* raw string */ }
                throw new Error(msg);
            }

            toast.success(`Saved vendor price list for ${vppVendor.name}`);
            setVppDialogOpen(false);
            loadVendorProductPrices();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save vendor prices');
        } finally {
            setVppSubmitting(false);
        }
    }

    async function handleDeleteVpp(row: VendorProductPriceRow) {
        if (isViewOnly) {
            toast.info('View-only access: you cannot delete on this page.');
            return;
        }
        if (!window.confirm(`Remove price for ${row.productName} (${row.vendorName})?`)) return;
        const result = await deleteVendorProductPrice(row.id);
        if (result.success) {
            toast.success('Price removed');
            loadVendorProductPrices();
        } else {
            toast.error(result.error || 'Failed to remove price');
        }
    }

    async function deleteRecord(label: string, action: () => Promise<{ success: boolean; error?: string }>, reload: () => void) {
        if (!window.confirm(`Remove this ${label}?`)) return;
        const result = await action();
        if (result.success) {
            toast.success(`${label} removed successfully`);
            reload();
        } else {
            toast.error(result.error || `Failed to remove ${label}`);
        }
    }

    function openRelatedMasterAdd(tab: 'productCategory' | 'uom' | 'department' | 'departmentHead' | 'firm') {
        setPostAddReturn(
            editDialogOpen && editDialogType === 'inventory'
                ? 'editInventory'
                : sheetOpen && (activeTab === 'item' || activeTab === 'vendor')
                    ? activeTab
                    : null
        );
        setActiveTab(tab);
        setSheetOpen(true);
        if (editDialogOpen) {
            setEditDialogOpen(false);
        }
    }

    function closeOrReturnAfterRelatedAdd() {
        if (postAddReturn === 'item') {
            setActiveTab('item');
            setSheetOpen(true);
        } else if (postAddReturn === 'vendor') {
            setActiveTab('vendor');
            setSheetOpen(true);
        } else if (postAddReturn === 'editInventory') {
            setSheetOpen(false);
            setEditDialogOpen(true);
        } else {
            setSheetOpen(false);
        }
        setPostAddReturn(null);
    }

    function handleAddDialogOpenChange(open: boolean) {
        if (open) {
            setSheetOpen(true);
            return;
        }

        if (postAddReturn) {
            closeOrReturnAfterRelatedAdd();
            return;
        }

        setSheetOpen(false);
    }

    const simpleEditLabels: Record<typeof simpleEditType, string> = {
        productCategory: 'Product Category',
        productSubCategory: 'Product Sub Category',
        productGroup: 'Product Group',
        uom: 'UOM',
        department: 'Department',
        departmentHead: 'Department Head',
        specification: 'Specification',
        paymentTerm: 'Payment Term',
        term: 'Term',
        deliveryTerm: 'Delivery Term',
        location: 'Location',
        contractor: 'Contractor',
        transportationTerm: 'Transportation Term',
    };

    function openSimpleEditDialog(
        type: typeof simpleEditType,
        row: { product_category_id?: number; product_category_name?: string; product_sub_category_id?: number; product_sub_category_name?: string; productCategoryId?: number | null; product_group_id?: number; product_group_name?: string; uom_id?: number; uom_name?: string; id?: number; name?: string; isActive?: boolean; specifications?: { id: number; name: string }[]; subTerms?: string[] }
    ) {
        setSimpleEditSubTerms(row.subTerms ?? []);
        setSimpleEditType(type);
        setSimpleEditId(row.product_category_id ?? row.product_sub_category_id ?? row.product_group_id ?? row.uom_id ?? row.id ?? null);
        setSimpleEditName(row.product_category_name ?? row.product_sub_category_name ?? row.product_group_name ?? row.uom_name ?? row.name ?? '');
        setSimpleEditActive(row.isActive !== false ? 'true' : 'false');
        setSimpleEditProductCategoryId(row.productCategoryId != null ? String(row.productCategoryId) : 'none');
        setSimpleEditSpecificationIds(row.specifications?.map(s => s.id) ?? []);
        setSimpleEditOpen(true);
    }

    async function handleSimpleEditSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!simpleEditId) return;
        if (!simpleEditName.trim()) {
            toast.error(`${simpleEditLabels[simpleEditType]} is required`);
            return;
        }

        setSubmitting(true);
        try {
            const isActive = simpleEditActive === 'true';
            let result: { success: boolean; error?: string };

            if (simpleEditType === 'productCategory') {
                result = await updateProductCategory(simpleEditId, {
                    product_category_name: simpleEditName.trim(),
                    isActive,
                    specificationIds: simpleEditSpecificationIds,
                });
            } else if (simpleEditType === 'productSubCategory') {
                result = await updateProductSubCategory(simpleEditId, {
                    product_sub_category_name: simpleEditName.trim(),
                    isActive,
                    productCategoryId: simpleEditProductCategoryId !== 'none' ? parseInt(simpleEditProductCategoryId) : null,
                    specificationIds: simpleEditSpecificationIds,
                });
            } else if (simpleEditType === 'productGroup') {
                result = await updateProductGroup(simpleEditId, { product_group_name: simpleEditName.trim(), isActive });
            } else if (simpleEditType === 'uom') {
                result = await updateUOM(simpleEditId, { uom_name: simpleEditName.trim(), isActive });
            } else if (simpleEditType === 'department') {
                result = await updateDepartment(simpleEditId, { name: simpleEditName.trim(), isActive });
            } else if (simpleEditType === 'specification') {
                result = await updateSpecification(simpleEditId, { name: simpleEditName.trim(), isActive });
            } else if (simpleEditType === 'paymentTerm') {
                result = await updatePaymentTerm(simpleEditId, { name: simpleEditName.trim(), isActive });
            } else if (simpleEditType === 'term') {
                result = await updateTerm(simpleEditId, {
                    name: simpleEditName.trim(),
                    isActive,
                    subTerms: simpleEditSubTerms.map(t => t.trim()).filter(Boolean),
                });
            } else if (simpleEditType === 'contractor') {
                result = await updateContractor(simpleEditId, { name: simpleEditName.trim(), isActive });
            } else if (simpleEditType === 'deliveryTerm') {
                result = await updateDeliveryTerm(simpleEditId, { name: simpleEditName.trim(), isActive });
            } else if (simpleEditType === 'location') {
                result = await updateLocation(simpleEditId, { name: simpleEditName.trim(), isActive });
            } else if (simpleEditType === 'transportationTerm') {
                result = await updateTransportationTerm(simpleEditId, { name: simpleEditName.trim(), isActive });
            } else {
                result = await updateDepartmentHead(simpleEditId, { name: simpleEditName.trim(), isActive });
            }

            if (!result.success) throw new Error(result.error || 'Failed to update record');

            toast.success(`${simpleEditLabels[simpleEditType]} updated successfully`);
            setSimpleEditOpen(false);
            setSimpleEditId(null);

            if (simpleEditType === 'productCategory') loadProductCategories();
            else if (simpleEditType === 'productSubCategory') loadProductSubCategories();
            else if (simpleEditType === 'productGroup') loadProductGroups();
            else if (simpleEditType === 'uom') loadUOMs();
            else if (simpleEditType === 'department') loadDepartments();
            else if (simpleEditType === 'specification') loadSpecifications();
            else if (simpleEditType === 'paymentTerm') loadPaymentTerms();
            else if (simpleEditType === 'term') loadTerms();
            else if (simpleEditType === 'contractor') loadContractors();
            else if (simpleEditType === 'deliveryTerm') loadDeliveryTerms();
            else if (simpleEditType === 'location') loadLocations();
            else if (simpleEditType === 'transportationTerm') loadTransportationTerms();
            else loadDepartmentHeads();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to update record');
        } finally {
            setSubmitting(false);
        }
    }

    function setEditDialogField(key: keyof MasterForm) {
        return (val: string) => setEditDialogForm(prev => ({ ...prev, [key]: val }));
    }

    function openEditDialog(row: any, type: 'inventory' | 'vendor' | 'firm') {
        setEditingId(type === 'firm' ? row.firm_id : row.id);
        setEditDialogType(type);
        if (type === 'inventory') {
            setEditDialogForm({
                ...emptyForm,
                department: row.department || '',
                department_head: row.departmentHead || '',
                item_name: row.itemName || '',
                uom: row.uom || '',
                firm_name: row.firmName || '',
                itemCategoryId: row.itemCategoryId?.toString() || '',
                productSubCategoryId: row.productSubCategoryId?.toString() || '',
                // Show the SAVED values. Opening blank made a plain save write Stock In = 0.
                stockIn: row.stockIn !== undefined && row.stockIn !== null ? String(row.stockIn) : '',
                minStock: row.minStock !== undefined && row.minStock !== null ? String(row.minStock) : '',
            });
            setEditStockBase({
                purchaseQuantity: Number(row.purchaseQuantity || 0),
                stockIn: Number(row.stockIn || 0),
                storeOut: Number(row.storeOut || 0),
                loanOut: Number(row.loanOut || 0),
            });
            setAddStockQty('');
            const stockByFirm: { firm: string; qty: number }[] = row.stockByFirm || [];
            const current = row.showInAllFirms ? ALL_FIRMS : stockByFirm.length > 1 ? ''
                : (stockByFirm[0]?.firm ?? 'Common') === 'Common' ? ALL_FIRMS : stockByFirm[0].firm;
            setEditFirm(current);
            setEditFirmSaved(current);
            setEditFirmStock(stockByFirm);
            fetchMergeAccess().then(setCanMergeFirms);
        } else if (type === 'vendor') {
            setEditDialogForm({
                vendor_name: row.vendor_name || '',
                vendor_gstin: row.vendor_gstin || '',
                vendor_address: row.vendorAddress || row.vendor_address || '',
                vendor_email: row.vendor_email || '',
                payment_term: normalizePaymentTerm(row.payment_term),
                department: row.department || '',
                department_head: row.departmentHead || row.department_head || '',
                item_name: row.itemName || '',
                uom: row.uom || '',
                firm_name: row.firm_name || row.firmName || '',
                contact_person: row.contact_person || '',
                mobile: row.mobile || '',
                pan_number: row.pan_number || '',
                state: row.state || '',
                pin_code: row.pin_code || '',
                isActive: row.isActive !== false ? 'true' : 'false',
                itemCategoryId: row.itemCategoryId?.toString() || '',
                productSubCategoryId: '',
                inventory_status: row.inventoryStatus || 'Show',
                stockIn: row.stockIn !== undefined && row.stockIn !== null ? String(row.stockIn) : '',
                minStock: row.minStock !== undefined && row.minStock !== null ? String(row.minStock) : '',
                alias: '',
                firm_gstin: '',
                firm_address: '',
                firm_email: '',
            });
        } else {
            setEditDialogForm({
                ...emptyForm,
                firm_name: row.firm_name || '',
                alias: row.alias || '',
                firm_gstin: row.firm_gstin || '',
                firm_address: row.firm_address || '',
                firm_email: row.firm_email || '',
                contact_person: row.contact_person || '',
                mobile: row.mobile || '',
                pan_number: row.pan_number || '',
                state: row.state || '',
                pin_code: row.pin_code || '',
                isActive: row.isActive !== false ? 'true' : 'false',
            });
        }
        setEditIsAddingUOM(false);
        setEditIsAddingFirm(false);
        setEditIsAddingDepartment(false);
        setEditNewDepartmentName('');
        setEditIsAddingHead(false);
        setEditNewHeadName('');
        setShowEditInvAdditionalUOM(false);
        setEditInvAdditionalUOMName('');
        setEditInvAdditionalUOMConversion('');
        setEditAdditionalUomDrafts(
            type === 'inventory' && Array.isArray(row.additionalUoms)
                ? row.additionalUoms
                : []
        );
        setEditSelectedProductGroups(
            type === 'inventory' && Array.isArray(row.productGroups)
                ? row.productGroups
                : []
        );
        setEditInventorySpecificationsText(
            type === 'inventory' ? ((row as any).specifications || '') : ''
        );
        setEditInventoryLocation(type === 'inventory' ? ((row as any).location || '') : '');
        setEditDialogOpen(true);
    }

    async function handleSaveEditFromDialog() {
        if (isViewOnly) {
            toast.info('View-only access: you cannot save changes on this page.');
            return;
        }
        if (!editingId) return;
        setSubmitting(true);
        try {
            let result;
            if (editDialogType === 'inventory') {
                const selectedDept = allDepartments.find(d => d.name === editDialogForm.department);
                const selectedHead = allDepartmentHeads.find(h => h.name === editDialogForm.department_head);
                const selectedUomObj = uoms.find(u => u.uom_name === editDialogForm.uom);
                const payload: any = {
                    id: editingId,
                    department: editDialogForm.department.trim() || '',
                    departmentHead: editDialogForm.department_head.trim() || '',
                    itemName: editDialogForm.item_name.trim(),
                    uom: editDialogForm.uom || '',
                    itemCategoryId: editDialogForm.itemCategoryId ? parseInt(editDialogForm.itemCategoryId) : undefined,
                    productSubCategoryId: editDialogForm.productSubCategoryId ? parseInt(editDialogForm.productSubCategoryId) : null,
                    additionalUoms: editAdditionalUomDrafts,
                    productGroups: editSelectedProductGroups,
                    specifications: editInventorySpecificationsText.trim() || null,
                    location: editInventoryLocation || null,
                    stockIn: editDialogForm.stockIn ? (isNaN(parseFloat(editDialogForm.stockIn)) ? 0 : parseFloat(editDialogForm.stockIn)) : 0,
                    minStock: editDialogForm.minStock && !isNaN(parseFloat(editDialogForm.minStock)) ? parseFloat(editDialogForm.minStock) : null,
                    ...(selectedDept && { departmentId: Number(selectedDept.id) }),
                    ...(selectedHead && { departmentHeadId: Number(selectedHead.id) }),
                    ...(selectedUomObj && { uomId: Number(selectedUomObj.uom_id) }),
                };
                // Send the firm only when it was changed, so a plain save never moves stock.
                if (editFirm && editFirm !== editFirmSaved) {
                    if (!window.confirm(`Show "${payload.itemName}" in All Firms? Every firm will see it. Stock stays with its own firm.`)) return;
                    payload.mergeAllFirms = true;
                }
                result = await postToSheet([payload], 'update', 'INVENTORY');
                if (result.success) {
                    toast.success('Updated successfully');
                    setEditDialogOpen(false);
                    setEditingId(null);
                    fetchData();
                } else {
                    throw new Error((result as any)?.error?.message || 'Failed to update');
                }
            } else if (editDialogType === 'vendor') {
                const payload = {
                    id: editingId,
                    vendor_name: editDialogForm.vendor_name.trim(),
                    vendor_gstin: editDialogForm.vendor_gstin.trim() || null,
                    vendor_address: editDialogForm.vendor_address.trim() || null,
                    vendor_email: editDialogForm.vendor_email.trim() || null,
                    payment_term: normalizePaymentTerm(editDialogForm.payment_term).trim() || null,
                    firm_name: editDialogForm.firm_name.trim() || null,
                    contact_person: editDialogForm.contact_person.trim() || null,
                    mobile: editDialogForm.mobile.trim() || null,
                    pan_number: editDialogForm.pan_number.trim() || null,
                    state: editDialogForm.state.trim() || null,
                    pin_code: editDialogForm.pin_code.trim() || null,
                    isActive: editDialogForm.isActive === 'true',
                };
                result = await postToSheet([payload], 'update', 'MASTER');
                if (result.success) {
                    toast.success('Updated successfully');
                    setEditDialogOpen(false);
                    setEditingId(null);
                    fetchData();
                } else {
                    throw new Error((result as any)?.error?.message || 'Failed to update');
                }
            } else {
                result = await updateFirm(editingId, {
                    firm_name: editDialogForm.firm_name,
                    alias: editDialogForm.alias || null,
                    firm_gstin: editDialogForm.firm_gstin,
                    firm_address: editDialogForm.firm_address,
                    firm_email: editDialogForm.firm_email,
                    contact_person: editDialogForm.contact_person,
                    mobile: editDialogForm.mobile,
                    pan_number: editDialogForm.pan_number,
                    state: editDialogForm.state,
                    pin_code: editDialogForm.pin_code,
                    isActive: editDialogForm.isActive === 'true',
                });
                if (result.success) {
                    toast.success('Firm updated successfully');
                    setEditDialogOpen(false);
                    setEditingId(null);
                    loadFirms();
                } else {
                    throw new Error(result.error || 'Failed to update firm');
                }
            }

        } catch (err: any) {
            toast.error(err.message || 'Error updating');
        } finally {
            setSubmitting(false);
        }
    }

    const [historyInventoryId, setHistoryInventoryId] = useState<number | null>(null);

    const inventoryColumns = useMemo<ColumnDef<any>[]>(() => [
        {
            accessorKey: 'itemName',
            header: 'Product Name',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={200} />,
        },
        {
            accessorKey: 'firmName',
            header: 'Firm',
            cell: ({ getValue }) => <TruncCell value={(getValue() as string) || 'All Firms'} width={140} />,
        },
        {
            accessorKey: 'itemCategoryName',
            header: 'Product Category',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={120} />,
        },
        {
            accessorKey: 'department',
            header: 'Department',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={120} />,
        },
        {
            accessorKey: 'departmentHead',
            header: 'Department Head',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={120} />,
        },
        {
            accessorKey: 'location',
            header: 'Location',
            cell: ({ getValue }) => <TruncCell value={(getValue() as string) || '—'} width={120} />,
        },
        {
            accessorKey: 'uom',
            header: 'UOM',
            cell: ({ getValue }) => { const v = getValue() as string; return v && v !== 'null' && v !== '---' && String(v).trim() !== '' ? <UomText uom={v} /> : <TruncCell value={v} width={80} />; },
        },
        {
            id: 'history',
            header: () => <div className="text-center">History</div>,
            cell: ({ row }) => (
                <div className="flex justify-center">
                    <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs text-primary" title="View product history"
                        disabled={row.original.viewOnly} onClick={() => setHistoryInventoryId(row.original.id)}>
                        <History className="h-3.5 w-3.5" /> History
                    </Button>
                </div>
            ),
        },
        {
            id: 'actions',
            header: () => <div className="text-center">Actions</div>,
            cell: ({ row }) => (
                <div className="flex justify-center">
                    <Button variant="ghost" size="icon" className="h-7 w-7" title="Edit"
                        disabled={row.original.viewOnly} onClick={() => openEditDialog(row.original, 'inventory')}>
                        <Pencil className="h-3.5 w-3.5" />
                    </Button>
                </div>
            ),
        },
    ], []);

    const vendorColumns = useMemo<ColumnDef<MasterRow>[]>(() => [
        {
            accessorKey: 'vendor_name',
            header: 'Vendor Name',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={160} />,
        },
        {
            accessorKey: 'firm_name',
            header: 'Firm Name',
            cell: ({ row }) => {
                const val = row.original.firm_name || (row.original as any).firmName || '';
                return <TruncCell value={val} width={160} />;
            },
        },
        {
            accessorKey: 'vendor_gstin',
            header: 'GSTIN',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={130} />,
        },
        {
            accessorKey: 'pan_number',
            header: 'PAN',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={120} />,
        },
        {
            accessorKey: 'contact_person',
            header: 'Contact',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={140} />,
        },
        {
            accessorKey: 'mobile',
            header: 'Mobile',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={120} />,
        },
        {
            accessorKey: 'vendor_email',
            header: 'Email',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={160} />,
        },
        {
            accessorKey: 'isActive',
            header: 'Status',
            cell: ({ getValue }) => {
                const val = getValue() as boolean;
                return <Pill variant={val ? 'secondary' : 'reject'}>{val ? 'Active' : 'Inactive'}</Pill>;
            },
        },
        {
            id: 'actions',
            header: () => <div className="text-center">Actions</div>,
            cell: ({ row }) => (
                <div className="flex justify-center">
                    <Button variant="ghost" size="icon" className="h-7 w-7" title="Edit"
                        onClick={() => openEditDialog(row.original, 'vendor')}>
                        <Pencil className="h-3.5 w-3.5" />
                    </Button>
                </div>
            ),
        },
    ], []);

    const firmColumns = useMemo<ColumnDef<FirmRow>[]>(() => [
        {
            accessorKey: 'firm_name',
            header: 'Firm Name',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={160} />,
        },
        {
            accessorKey: 'alias',
            header: 'Alias',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={100} />,
        },
        {
            accessorKey: 'firm_gstin',
            header: 'GSTIN',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={130} />,
        },
        {
            accessorKey: 'pan_number',
            header: 'PAN',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={120} />,
        },
        {
            accessorKey: 'contact_person',
            header: 'Contact',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={140} />,
        },
        {
            accessorKey: 'mobile',
            header: 'Mobile',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={120} />,
        },
        {
            accessorKey: 'firm_email',
            header: 'Email',
            cell: ({ getValue }) => <TruncCell value={getValue() as string} width={160} />,
        },
        {
            accessorKey: 'isActive',
            header: 'Status',
            cell: ({ getValue }) => {
                const val = getValue() as boolean;
                return <Pill variant={val ? 'secondary' : 'reject'}>{val ? 'Active' : 'Inactive'}</Pill>;
            },
        },
        {
            id: 'actions',
            header: () => <div className="text-center">Actions</div>,
            cell: ({ row }) => (
                <div className="flex justify-center">
                    <Button variant="ghost" size="icon" className="h-7 w-7" title="Edit"
                        onClick={() => openEditDialog(row.original, 'firm')}>
                        <Pencil className="h-3.5 w-3.5" />
                    </Button>
                </div>
            ),
        },
    ], []);

    const productCategoryColumns = useMemo<ColumnDef<{ product_category_id: number; product_category_name: string; isActive?: boolean; specifications?: { id: number; name: string }[] }>[]>(() => [
        { accessorKey: 'product_category_name', header: 'Product Category', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={220} /> },
        { id: 'specification', header: 'Specifications', cell: ({ row }) => <TruncCell value={row.original.specifications?.map(s => s.name).join(', ') || '—'} width={200} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('productCategory', row),
            row => deleteRecord('product category', () => deleteProductCategory(row.product_category_id), loadProductCategories),
        ),
    ], [loadProductCategories]);

    const productSubCategoryColumns = useMemo<ColumnDef<ProductSubCategoryRow>[]>(() => [
        { accessorKey: 'product_sub_category_name', header: 'Product Sub Category', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={200} /> },
        { id: 'productCategory', header: 'Product Category', cell: ({ row }) => <TruncCell value={row.original.productCategory?.product_category_name ?? '—'} width={160} /> },
        { id: 'specification', header: 'Specifications', cell: ({ row }) => <TruncCell value={row.original.specifications?.map(s => s.name).join(', ') || '—'} width={180} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('productSubCategory', row),
            row => deleteRecord('product sub category', () => deleteProductSubCategory(row.product_sub_category_id), loadProductSubCategories),
        ),
    ], [loadProductSubCategories]);

    const productGroupColumns = useMemo<ColumnDef<{ product_group_id: number; product_group_name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'product_group_name', header: 'Group Name', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('productGroup', row),
            row => deleteRecord('product group', () => deleteProductGroup(row.product_group_id), loadProductGroups),
        ),
    ], [loadProductGroups]);

    const uomColumns = useMemo<ColumnDef<UOMRow>[]>(() => [
        { accessorKey: 'uom_name', header: 'UOM', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={180} /> },
        {
            id: 'additionalUoms',
            header: 'Additional UOM',
            cell: ({ row }) => {
                const conversions = row.original.baseConversions || [];
                if (conversions.length === 0) return <span className="text-muted-foreground">-</span>;
                return (
                    <div className="space-y-1">
                        {conversions.map(c => (
                            <div key={c.conversion_id} className="text-xs">
                                1 {c.alternateUom?.uom_name || '-'} = {Number(c.conversionToBase).toLocaleString()} {row.original.uom_name}
                            </div>
                        ))}
                    </div>
                );
            },
        },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('uom', row),
            row => deleteRecord('UOM', () => deleteUOM(row.uom_id), loadUOMs),
        ),
    ], [loadUOMs]);

    const departmentColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'name', header: 'Department', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('department', row),
            row => deleteRecord('department', () => deleteDepartment(row.id), loadDepartments),
        ),
    ], [loadDepartments]);

    const departmentHeadColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'name', header: 'Department Head', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('departmentHead', row),
            row => deleteRecord('department head', () => deleteDepartmentHead(row.id), loadDepartmentHeads),
        ),
    ], [loadDepartmentHeads]);

    const specificationColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'name', header: 'Specification', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('specification', row),
            row => deleteRecord('specification', () => deleteSpecification(row.id), loadSpecifications),
        ),
    ], [loadSpecifications]);

    const paymentTermColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'name', header: 'Payment Term', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('paymentTerm', row),
            row => deleteRecord('payment term', () => deletePaymentTerm(row.id), loadPaymentTerms),
        ),
    ], [loadPaymentTerms]);

    const termColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean; subTerms?: string[] }>[]>(() => [
        {
            accessorKey: 'name',
            header: 'Header',
            cell: ({ row }) => {
                const count = (row.original.subTerms || []).length;
                return (
                    <div className="inline-flex flex-col items-start text-left max-w-[260px]">
                        <span className="font-semibold text-foreground truncate max-w-full" title={row.original.name}>{row.original.name}</span>
                        <span className="text-xs text-muted-foreground">
                            {count === 0 ? 'No sub-terms' : `${count} sub-term${count > 1 ? 's' : ''}`}
                        </span>
                    </div>
                );
            },
        },
        {
            accessorKey: 'subTerms',
            header: 'Sub-terms',
            cell: ({ row }) => {
                const subs = row.original.subTerms || [];
                if (subs.length === 0) return <span className="text-muted-foreground">—</span>;
                const shown = subs.slice(0, 4);
                return (
                    <div className="inline-flex flex-col items-start gap-1 text-left max-w-[380px] whitespace-normal">
                        {shown.map((sub, i) => (
                            <div key={i} className="flex items-start gap-2 text-sm">
                                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                                    {String.fromCharCode(97 + (i % 26))}
                                </span>
                                <span className="leading-5 break-words">{sub}</span>
                            </div>
                        ))}
                        {subs.length > shown.length && (
                            <span className="pl-6 text-xs text-muted-foreground" title={subs.slice(shown.length).join('\n')}>
                                +{subs.length - shown.length} more
                            </span>
                        )}
                    </div>
                );
            },
        },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('term', row),
            row => deleteRecord('term', () => deleteTerm(row.id), loadTerms),
        ),
    ], [loadTerms]);

    const contractorColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'name', header: 'Contractor Name', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('contractor', row),
            row => deleteRecord('contractor', () => deleteContractor(row.id), loadContractors),
        ),
    ], [loadContractors]);

    const deliveryTermColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'name', header: 'Delivery Term', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('deliveryTerm', row),
            row => deleteRecord('delivery term', () => deleteDeliveryTerm(row.id), loadDeliveryTerms),
        ),
    ], [loadDeliveryTerms]);

    const locationColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'name', header: 'Location', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('location', row),
            row => deleteRecord('location', () => deleteLocation(row.id), loadLocations),
        ),
    ], [loadLocations]);

    const transportationTermColumns = useMemo<ColumnDef<{ id: number; name: string; isActive?: boolean }>[]>(() => [
        { accessorKey: 'name', header: 'Transportation Term', cell: ({ getValue }) => <TruncCell value={getValue() as string} width={240} /> },
        activeStatusCol(),
        rowActionsCol(
            row => openSimpleEditDialog('transportationTerm', row),
            row => deleteRecord('transportation term', () => deleteTransportationTerm(row.id), loadTransportationTerms),
        ),
    ], [loadTransportationTerms]);

    /* fetch */
    async function fetchData() {
        setDataLoading(true);
        try {
            const [masterData, invData] = await Promise.all([
                fetchFromSupabasePaginated('MASTER', '*', { column: 'id', options: { ascending: false } }),
                fetchFromSupabasePaginated('inventory', '*', { column: 'id', options: { ascending: false } }),
            ]);
            setTableData(masterData || []);
            setInventoryTableData(Array.isArray(invData) ? invData : (invData?.items || []));
        } catch (err: any) {
            console.error('Master/Inventory data fetch exception:', err);
            toast.error('An unexpected error occurred while fetching data');
        } finally {
            setDataLoading(false);
        }
    }

    async function loadUOMs() {
        const data = await fetchUOMs();
        setUoms(data || []);
        invalidateUomAlternates(); // keep "Alt:" UOM labels across the app in sync
    }

    async function loadFirms() {
        const data = await fetchFirms();
        setFirms(data || []);
    }

    async function loadProductCategories() {
        const data = await fetchProductCategories();
        setProductCategories(data || []);
    }

    async function loadProductGroups() {
        const data = await fetchProductGroups();
        setProductGroups(data || []);
    }

    async function loadProductSubCategories() {
        const data = await fetchProductSubCategories();
        setProductSubCategories(data || []);
    }

    async function loadDepartments() {
        const data = await fetchDepartments();
        setAllDepartments(data || []);
    }

    async function loadDepartmentHeads() {
        const data = await fetchDepartmentHeads();
        setAllDepartmentHeads(data || []);
    }

    async function loadSpecifications() {
        const data = await fetchSpecifications();
        setAllSpecifications(data || []);
    }

    async function loadPaymentTerms() {
        const data = await fetchPaymentTerms();
        setAllPaymentTerms(data || []);
    }

    async function loadTerms() {
        const data = await fetchTerms();
        setAllTerms(data || []);
    }

    async function loadContractors() {
        const data = await fetchContractors();
        setAllContractors(data || []);
    }

    async function loadDeliveryTerms() {
        const data = await fetchDeliveryTerms();
        setAllDeliveryTerms(data || []);
    }

    async function loadLocations() {
        const data = await fetchLocations();
        setAllLocations(data || []);
    }

    async function loadTransportationTerms() {
        const data = await fetchTransportationTerms();
        setAllTransportationTerms(data || []);
    }

    useEffect(() => {
        fetchData();
        loadUOMs();
        loadFirms();
        loadProductCategories();
        loadProductGroups();
        loadProductSubCategories();
        loadDepartments();
        loadDepartmentHeads();
        loadSpecifications();
        loadPaymentTerms();
        loadTerms();
        loadDeliveryTerms();
        loadLocations();
        loadContractors();
        loadTransportationTerms();
        loadVendorProductPrices();
    }, []);

    /* reset form when sheet closes */
    useEffect(() => {
        if (!sheetOpen) {
            setForm(emptyForm);
            setIsAddingDepartment(false);
            setNewDepartmentName('');
            setNewSubCategoryName('');
            setNewSubCategoryProductCategoryId('none');
            setNewSubCategorySpecificationIds([]);
            setNewCategorySpecificationIds([]);
            setNewSpecificationName('');
            setNewPaymentTermMasterName('');
            setNewTermName('');
            setNewTermSubTerms([]);
            setNewDeliveryTermName('');
            setNewLocationName('');
            setInventoryLocation('');
            setNewContractorName('');
            setNewTransportationTermName('');
            setNewMasterActive('true');
            setShowAddInvAdditionalUOM(false);
            setAddInvAdditionalUOMName('');
            setAddInvAdditionalUOMConversion('');
            setAdditionalUomDrafts([]);
            setSelectedProductGroups([]);
            setInventorySpecificationsText('');
        }
    }, [sheetOpen]);

    function setField(key: keyof MasterForm) {
        return (val: string) => setForm((prev) => ({ ...prev, [key]: val }));
    }

    /* submit */
    async function handleItemSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!form.item_name.trim()) {
            toast.error('Product Name is required');
            return;
        }
        if (!form.itemCategoryId) {
            toast.error('Product Category is required');
            return;
        }
        const selectedDept = allDepartments.find(d => d.name === form.department);
        const selectedHead = allDepartmentHeads.find(h => h.name === form.department_head);
        const selectedUomObj = uoms.find(u => u.uom_name === form.uom);
        setSubmitting(true);
        try {
            const result = await postToSheet([{
                department: form.department.trim() || '',
                departmentHead: form.department_head.trim() || '',
                itemName: form.item_name.trim(),
                uom: form.uom || '',
                itemCategoryId: parseInt(form.itemCategoryId),
                productSubCategoryId: form.productSubCategoryId ? parseInt(form.productSubCategoryId) : null,
                ...(selectedDept && { departmentId: Number(selectedDept.id) }),
                ...(selectedHead && { departmentHeadId: Number(selectedHead.id) }),
                ...(selectedUomObj && { uomId: Number(selectedUomObj.uom_id) }),
                additionalUoms: additionalUomDrafts,
                productGroups: selectedProductGroups,
                specifications: inventorySpecificationsText.trim() || null,
                ...({ location: inventoryLocation || null } as any),
                stockIn: form.stockIn ? (isNaN(parseFloat(form.stockIn)) ? 0 : parseFloat(form.stockIn)) : 0,
                minStock: form.minStock && !isNaN(parseFloat(form.minStock)) ? parseFloat(form.minStock) : null,
            }], 'insert', 'INVENTORY');

            if (!result.success) throw new Error('Failed to save inventory item');
            toast.success('Inventory item saved successfully!');
            setSheetOpen(false);
            fetchData();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save inventory item');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleFirmSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!form.firm_name.trim()) {
            toast.error('Firm Name is required');
            return;
        }
        setSubmitting(true);
        try {
            const result = await postToFirm({
                firm_name: form.firm_name.trim(),
                alias: form.alias.trim() || null,
                firm_gstin: form.firm_gstin.trim() || null,
                firm_address: form.firm_address.trim() || null,
                firm_email: form.firm_email.trim() || null,
                contact_person: form.contact_person.trim() || null,
                mobile: form.mobile.trim() || null,
                pan_number: form.pan_number.trim() || null,
                state: form.state.trim() || null,
                pin_code: form.pin_code.trim() || null,
                isActive: form.isActive === 'true',
            });

            if (!result.success) throw new Error(result.error || 'Failed to save firm data');
            toast.success('Firm data saved successfully!');
            loadFirms();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save firm data');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleProductCategorySubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newCategoryName.trim()) {
            toast.error('Product Category is required');
            return;
        }
        setSubmitting(true);
        try {
            const result = await postProductCategory(newCategoryName.trim(), newMasterActive === 'true', newCategorySpecificationIds);
            if (!result.success) throw new Error(result.error || 'Failed to save product category');
            toast.success('Product category saved successfully!');
            setNewCategoryName('');
            setNewCategorySpecificationIds([]);
            setNewMasterActive('true');
            loadProductCategories();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save product category');
        } finally {
            setSubmitting(false);
        }
    }


    async function handleProductGroupSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newGroupName.trim()) {
            toast.error('Group Name is required');
            return;
        }
        setSubmitting(true);
        try {
            const result = await postProductGroup(newGroupName.trim(), newMasterActive === 'true');
            if (!result.success) throw new Error(result.error || 'Failed to save product group');
            toast.success('Product group saved successfully!');
            setNewGroupName('');
            setNewMasterActive('true');
            loadProductGroups();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save product group');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleProductSubCategorySubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newSubCategoryName.trim()) {
            toast.error('Product Sub Category is required');
            return;
        }
        setSubmitting(true);
        try {
            const catId = newSubCategoryProductCategoryId !== 'none' ? parseInt(newSubCategoryProductCategoryId) : null;
            const result = await postProductSubCategory(newSubCategoryName.trim(), newMasterActive === 'true', catId, newSubCategorySpecificationIds);
            if (!result.success) throw new Error(result.error || 'Failed to save product sub category');
            toast.success('Product sub category saved successfully!');
            setNewSubCategoryName('');
            setNewSubCategoryProductCategoryId('none');
            setNewSubCategorySpecificationIds([]);
            setNewMasterActive('true');
            loadProductSubCategories();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save product sub category');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleUOMSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newUOMName.trim()) {
            toast.error('UOM is required');
            return;
        }
        setSubmitting(true);
        try {
            const result = await postToUOM(newUOMName.trim(), newMasterActive === 'true');
            if (!result.success) throw new Error(result.error || 'Failed to save UOM');
            toast.success('UOM saved successfully!');
            setNewUOMName('');
            setNewMasterActive('true');
            loadUOMs();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save UOM');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleDepartmentSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newDepartmentName.trim()) {
            toast.error('Department is required');
            return;
        }
        setSubmitting(true);
        try {
            await postDepartment(newDepartmentName.trim(), newMasterActive === 'true');
            toast.success('Department saved successfully!');
            setNewDepartmentName('');
            setNewMasterActive('true');
            loadDepartments();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save department');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleDepartmentHeadSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newHeadName.trim()) {
            toast.error('Department Head is required');
            return;
        }
        setSubmitting(true);
        try {
            await postDepartmentHead(newHeadName.trim(), newMasterActive === 'true');
            toast.success('Department head saved successfully!');
            setNewHeadName('');
            setNewMasterActive('true');
            loadDepartmentHeads();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save department head');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleSpecificationSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newSpecificationName.trim()) {
            toast.error('Specification is required');
            return;
        }
        setSubmitting(true);
        try {
            await postSpecification(newSpecificationName.trim(), newMasterActive === 'true');
            toast.success('Specification saved successfully!');
            setNewSpecificationName('');
            setNewMasterActive('true');
            loadSpecifications();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save specification');
        } finally {
            setSubmitting(false);
        }
    }

    async function handlePaymentTermSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newPaymentTermMasterName.trim()) {
            toast.error('Payment Term is required');
            return;
        }
        setSubmitting(true);
        try {
            await postPaymentTerm(newPaymentTermMasterName.trim(), newMasterActive === 'true');
            toast.success('Payment term saved successfully!');
            setNewPaymentTermMasterName('');
            setNewMasterActive('true');
            loadPaymentTerms();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save payment term');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleTermSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newTermName.trim()) {
            toast.error('Header is required');
            return;
        }
        // A header that already exists is opened for editing instead of being duplicated.
        const existingTerm = allTerms.find(t => t.name.trim().toLowerCase() === newTermName.trim().toLowerCase());
        if (existingTerm) {
            toast.info(`"${existingTerm.name}" already exists — opened it so you can edit its sub-terms.`);
            setSheetOpen(false);
            openSimpleEditDialog('term', existingTerm);
            return;
        }
        setSubmitting(true);
        try {
            await postTerm(
                newTermName.trim(),
                newMasterActive === 'true',
                newTermSubTerms.map(t => t.trim()).filter(Boolean),
            );
            toast.success('Term saved successfully!');
            setNewTermName('');
            setNewTermSubTerms([]);
            setNewMasterActive('true');
            loadTerms();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save term');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleContractorSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newContractorName.trim()) {
            toast.error('Contractor name is required');
            return;
        }
        setSubmitting(true);
        try {
            await postContractor(newContractorName.trim(), newMasterActive === 'true');
            toast.success('Contractor saved successfully!');
            setNewContractorName('');
            setNewMasterActive('true');
            loadContractors();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save contractor');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleLocationSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newLocationName.trim()) {
            toast.error('Location is required');
            return;
        }
        setSubmitting(true);
        try {
            await postLocation(newLocationName.trim(), newMasterActive === 'true');
            toast.success('Location saved successfully!');
            setNewLocationName('');
            setNewMasterActive('true');
            loadLocations();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save location (it may already exist)');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleDeliveryTermSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newDeliveryTermName.trim()) {
            toast.error('Delivery Term is required');
            return;
        }
        setSubmitting(true);
        try {
            await postDeliveryTerm(newDeliveryTermName.trim(), newMasterActive === 'true');
            toast.success('Delivery term saved successfully!');
            setNewDeliveryTermName('');
            setNewMasterActive('true');
            loadDeliveryTerms();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save delivery term');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleTransportationTermSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!newTransportationTermName.trim()) {
            toast.error('Transportation Term is required');
            return;
        }
        setSubmitting(true);
        try {
            await postTransportationTerm(newTransportationTermName.trim(), newMasterActive === 'true');
            toast.success('Transportation term saved successfully!');
            setNewTransportationTermName('');
            setNewMasterActive('true');
            loadTransportationTerms();
            closeOrReturnAfterRelatedAdd();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save transportation term');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleAddUOM() {
        if (!newUOMName.trim()) return;
        setAddingUOM(true);
        try {
            const result = await postToUOM(newUOMName.trim());
            if (result.success) {
                toast.success('UOM added successfully');
                setNewUOMName('');
                setIsAddingUOM(false);
                loadUOMs();
                setForm(prev => ({ ...prev, uom: result.data.uom_name }));
            } else {
                toast.error(result.error || 'Failed to add UOM');
            }
        } catch (error: any) {
            toast.error(error.message || 'Failed to add UOM');
        } finally {
            setAddingUOM(false);
        }
    }

    async function handleVendorSubmit(e: React.FormEvent) {
        e.preventDefault();
        setSubmitting(true);
        try {
            const result = await postToSheet([{
                vendor_name: form.vendor_name.trim(),
                vendor_gstin: form.vendor_gstin.trim() || null,
                vendor_address: form.vendor_address.trim() || null,
                vendor_email: form.vendor_email.trim() || null,
                ...(form.payment_term.trim() ? { payment_term: form.payment_term.trim() } : {}),
                firm_name: form.firm_name.trim() || null,
                contact_person: form.contact_person.trim() || null,
                mobile: form.mobile.trim() || null,
                pan_number: form.pan_number.trim() || null,
                state: form.state.trim() || null,
                pin_code: form.pin_code.trim() || null,
                isActive: form.isActive === 'true',
            }], 'insert', 'MASTER');

            if (!result.success) throw new Error('Failed to save vendor data');
            toast.success('Vendor master data saved successfully!');
            setSheetOpen(false);
            fetchData();
        } catch (err: any) {
            toast.error(err?.message ?? 'Failed to save vendor data');
        } finally {
            setSubmitting(false);
        }
    }

    async function handleEditAddUOM() {
        if (!editNewUOMName.trim()) return;
        setEditAddingUOM(true);
        try {
            const result = await postToUOM(editNewUOMName.trim());
            if (result.success) {
                toast.success('UOM added successfully');
                setEditNewUOMName('');
                setEditIsAddingUOM(false);
                loadUOMs();
                setEditDialogForm(prev => ({ ...prev, uom: result.data.uom_name }));
            } else {
                toast.error(result.error || 'Failed to add UOM');
            }
        } catch (error: any) {
            toast.error(error.message || 'Failed to add UOM');
        } finally {
            setEditAddingUOM(false);
        }
    }

    async function handleEditAddFirm() {
        if (!editNewFirmName.trim()) return;
        setEditAddingFirm(true);
        try {
            const result = await postToFirm(editNewFirmName.trim());
            if (result.success) {
                toast.success('Firm added successfully');
                setEditNewFirmName('');
                setEditIsAddingFirm(false);
                loadFirms();
                setEditDialogForm(prev => ({ ...prev, firm_name: result.data.firm_name }));
            } else {
                toast.error(result.error || 'Failed to add firm');
            }
        } catch (error: any) {
            toast.error(error.message || 'Failed to add firm');
        } finally {
            setEditAddingFirm(false);
        }
    }

    async function handleAddCategory() {
        if (!newCategoryName.trim()) return;
        setAddingCategory(true);
        try {
            const result = await postProductCategory(newCategoryName.trim());
            if (result.success) {
                toast.success('Category added successfully');
                setNewCategoryName('');
                setIsAddingCategory(false);
                loadProductCategories();
                setForm(prev => ({ ...prev, itemCategoryId: result.data.product_category_id.toString() }));
            } else {
                toast.error(result.error || 'Failed to add category');
            }
        } catch (error: any) {
            toast.error(error.message || 'Failed to add category');
        } finally {
            setAddingCategory(false);
        }
    }

    async function handleEditAddCategory() {
        if (!editNewCategoryName.trim()) return;
        setEditAddingCategory(true);
        try {
            const result = await postProductCategory(editNewCategoryName.trim());
            if (result.success) {
                toast.success('Category added successfully');
                setEditNewCategoryName('');
                setEditIsAddingCategory(false);
                loadProductCategories();
                setEditDialogForm(prev => ({ ...prev, itemCategoryId: result.data.product_category_id.toString() }));
            } else {
                toast.error(result.error || 'Failed to add category');
            }
        } catch (error: any) {
            toast.error(error.message || 'Failed to add category');
        } finally {
            setEditAddingCategory(false);
        }
    }

    async function handleAddDept() {
        if (!newDepartmentName.trim()) return;
        setAddingDepartment(true);
        try {
            const result = await postDepartment(newDepartmentName.trim());
            toast.success('Department added successfully');
            setNewDepartmentName('');
            setIsAddingDepartment(false);
            loadDepartments();
            setForm(prev => ({ ...prev, department: result.name }));
        } catch (error: any) {
            toast.error(error.message || 'Failed to add department');
        } finally {
            setAddingDepartment(false);
        }
    }

    async function handleAddHead() {
        if (!newHeadName.trim()) return;
        setAddingHead(true);
        try {
            const result = await postDepartmentHead(newHeadName.trim());
            toast.success('Department head added successfully');
            setNewHeadName('');
            setIsAddingHead(false);
            loadDepartmentHeads();
            setForm(prev => ({ ...prev, department_head: result.name }));
        } catch (error: any) {
            toast.error(error.message || 'Failed to add head');
        } finally {
            setAddingHead(false);
        }
    }

    async function handleEditAddDept() {
        if (!editNewDepartmentName.trim()) return;
        setEditAddingDepartment(true);
        try {
            const result = await postDepartment(editNewDepartmentName.trim());
            toast.success('Department added successfully');
            setEditNewDepartmentName('');
            setEditIsAddingDepartment(false);
            loadDepartments();
            setEditDialogForm(prev => ({ ...prev, department: result.name }));
        } catch (error: any) {
            toast.error(error.message || 'Failed to add department');
        } finally {
            setEditAddingDepartment(false);
        }
    }

    async function handleEditAddHead() {
        if (!editNewHeadName.trim()) return;
        setEditAddingHead(true);
        try {
            const result = await postDepartmentHead(editNewHeadName.trim());
            toast.success('Department head added successfully');
            setEditNewHeadName('');
            setEditIsAddingHead(false);
            loadDepartmentHeads();
            setEditDialogForm(prev => ({ ...prev, department_head: result.name }));
        } catch (error: any) {
            toast.error(error.message || 'Failed to add head');
        } finally {
            setEditAddingHead(false);
        }
    }
    return (
        <div className="space-y-6 w-full overflow-x-hidden">
            <Heading
                heading="Master Data"
                subtext="Manage vendor master records"
            >
                <Database size={50} className="text-primary" />
            </Heading>

            {/* ── Page Tabs ── */}
            <Tabs value={pageTab}>
                <div className="mb-4 w-48">
                    <Select value={pageTab} onValueChange={(v) => setPageTab(v as typeof pageTab)}>
                        <SelectTrigger className="w-full">
                            <SelectValue placeholder="Select section" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="productCategory">Product Category</SelectItem>
                            <SelectItem value="productSubCategory">Product Sub Category</SelectItem>
                            <SelectItem value="productGroup">Product Group</SelectItem>
                            <SelectItem value="uom">UOM</SelectItem>
                            <SelectItem value="department">Department</SelectItem>
                            <SelectItem value="departmentHead">Department Head</SelectItem>
                            <SelectItem value="specification">Specification</SelectItem>
                            <SelectItem value="term">Terms</SelectItem>
                            <SelectItem value="contractor">Contractor</SelectItem>
                            <SelectItem value="location">Location</SelectItem>
                            <SelectItem value="inventory">Inventory Info</SelectItem>
                            <SelectItem value="vendor">Vendor Info</SelectItem>
                            <SelectItem value="vendorPrice">Vendor Price List</SelectItem>
                            <SelectItem value="firm">Firm Info</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                <TabsContent value="inventory">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={inventoryData}
                            columns={inventoryColumns}
                            searchFields={['department', 'group_head', 'itemName', 'uom']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <div className="flex items-center gap-2 w-full sm:w-auto">
                                    <Button
                                        className="h-9 shrink-0"
                                        onClick={() => { setActiveTab('item'); setSheetOpen(true); }}
                                    >
                                        <Plus className="mr-2 h-4 w-4" />
                                        Add Inventory
                                    </Button>
                                </div>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="vendor">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={vendorData}
                            columns={vendorColumns}
                            searchFields={['vendor_name', 'vendor_gstin', 'vendor_email', 'payment_term', 'firm_name', 'contact_person', 'mobile', 'pan_number', 'state', 'pin_code']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <div className="flex items-center gap-2 w-full sm:w-auto">
                                    <Select value={vendorFilter} onValueChange={setVendorFilter}>
                                        <SelectTrigger className="w-full sm:w-[180px] h-9">
                                            <SelectValue placeholder="All Vendors" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[300px]">
                                            <SelectItem value="All">All Vendors</SelectItem>
                                            {uniqueVendors.map(vendor => (
                                                <SelectItem key={vendor} value={vendor}>{vendor}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <Button
                                        className="h-9 shrink-0 whitespace-nowrap"
                                        onClick={() => { setActiveTab('vendor'); setSheetOpen(true); }}
                                    >
                                        <Plus className="mr-2 h-4 w-4" />
                                        Add Vendor Info
                                    </Button>
                                </div>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="vendorPrice">
                    <div className="w-full max-w-full space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <Input
                                placeholder="Search vendor or product..."
                                value={priceSearch}
                                onChange={(e) => setPriceSearch(e.target.value)}
                                className="h-9 w-full sm:w-[280px]"
                            />
                            <Button className="h-9 shrink-0 whitespace-nowrap" onClick={openVppDialog}>
                                <Plus className="mr-2 h-4 w-4" />
                                Add Vendor Price List
                            </Button>
                        </div>
                        <div className="w-full max-w-full overflow-x-auto rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Vendor Name</TableHead>
                                        <TableHead>Product Name</TableHead>
                                        <TableHead className="w-[100px]">UOM</TableHead>
                                        <TableHead className="w-[100px]">Price</TableHead>
                                        <TableHead className="w-[120px]">Valid From</TableHead>
                                        <TableHead className="w-[120px]">Valid Upto</TableHead>
                                        <TableHead className="w-[80px] text-center">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {dataLoading ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                                                Loading...
                                            </TableCell>
                                        </TableRow>
                                    ) : groupedVppData.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                                                No vendor prices added yet
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        groupedVppData.flatMap(group => {
                                            const isExpanded = expandedVendors.has(group.vendorName);
                                            return [
                                                <TableRow
                                                    key={`group-${group.vendorName}`}
                                                    className="bg-muted/40 hover:bg-muted/60 cursor-pointer"
                                                    onClick={() => toggleVendorExpand(group.vendorName)}
                                                >
                                                    <TableCell className="font-medium">
                                                        <div className="flex items-center gap-2">
                                                            {isExpanded
                                                                ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                                                                : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                                                            <TruncCell value={group.vendorName} width={180} />
                                                            <span className="ml-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                                                                {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                                                            </span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell colSpan={5} />
                                                    <TableCell className="text-center">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7 text-primary hover:text-primary"
                                                            title="Edit all items for this vendor"
                                                            disabled={isViewOnly}
                                                            onClick={(e) => { e.stopPropagation(); openVppEditDialog(group.items[0]); }}
                                                        >
                                                            <Pencil className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>,
                                                ...(isExpanded ? group.items.map(row => (
                                                    <TableRow key={`item-${row.id}`} className="bg-background">
                                                        <TableCell className="pl-10 text-muted-foreground text-sm">—</TableCell>
                                                        <TableCell><TruncCell value={row.productName} width={200} /></TableCell>
                                                        <TableCell>{row.uom && row.uom !== 'null' && row.uom !== '---' && String(row.uom).trim() !== '' ? <UomText uom={row.uom} /> : <TruncCell value={row.uom} width={80} />}</TableCell>
                                                        <TableCell>{row.price != null ? row.price : <span className="text-muted-foreground">—</span>}</TableCell>
                                                        <TableCell>{row.validFrom ? new Date(row.validFrom).toLocaleDateString() : <span className="text-muted-foreground">—</span>}</TableCell>
                                                        <TableCell>{row.validUpto ? new Date(row.validUpto).toLocaleDateString() : <span className="text-muted-foreground">—</span>}</TableCell>
                                                        <TableCell className="text-center">
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-7 w-7 text-destructive hover:text-destructive"
                                                                title="Remove this item"
                                                                disabled={isViewOnly}
                                                                onClick={() => handleDeleteVpp(row)}
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </Button>
                                                        </TableCell>
                                                    </TableRow>
                                                )) : [])
                                            ];
                                        })
                                    )}
                                </TableBody>
                            </Table>
                        </div>
                    </div>
                </TabsContent>

                <TabsContent value="firm">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={firms}
                            columns={firmColumns}
                            searchFields={['firm_name', 'firm_gstin', 'firm_email', 'contact_person', 'mobile', 'pan_number', 'state', 'pin_code']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <div className="flex items-center gap-2 w-full sm:w-auto">
                                    <Button
                                        className="h-9 shrink-0 whitespace-nowrap"
                                        onClick={() => { setActiveTab('firm'); setSheetOpen(true); }}
                                    >
                                        <Plus className="mr-2 h-4 w-4" />
                                        Add Firm Info
                                    </Button>
                                </div>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="productCategory">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={productCategories}
                            columns={productCategoryColumns}
                            searchFields={['product_category_name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('productCategory'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Product Category
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="productSubCategory">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={productSubCategories}
                            columns={productSubCategoryColumns}
                            searchFields={['product_sub_category_name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('productSubCategory'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Product Sub Category
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="productGroup">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={productGroups}
                            columns={productGroupColumns}
                            searchFields={['product_group_name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('productGroup'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Product Group
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="uom">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={uoms}
                            columns={uomColumns}
                            searchFields={['uom_name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('uom'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add UOM
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="department">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allDepartments}
                            columns={departmentColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('department'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Department
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="departmentHead">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allDepartmentHeads}
                            columns={departmentHeadColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('departmentHead'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Department Head
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="specification">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allSpecifications}
                            columns={specificationColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('specification'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Specification
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="paymentTerm">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allPaymentTerms}
                            columns={paymentTermColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('paymentTerm'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Payment Term
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="term">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allTerms}
                            columns={termColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('term'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Term
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="contractor">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allContractors}
                            columns={contractorColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('contractor'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Contractor
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="location">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allLocations}
                            columns={locationColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('location'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Location
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="deliveryTerm">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allDeliveryTerms}
                            columns={deliveryTermColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('deliveryTerm'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Delivery Term
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="transportationTerm">
                    <div className="w-full max-w-full overflow-x-auto">
                        <DataTable
                            data={allTransportationTerms}
                            columns={transportationTermColumns}
                            searchFields={['name']}
                            dataLoading={dataLoading}
                            pagination={true}
                            extraActions={
                                <Button className="h-9 shrink-0 whitespace-nowrap" onClick={() => { setActiveTab('transportationTerm'); setSheetOpen(true); }}>
                                    <Plus className="mr-2 h-4 w-4" />
                                    Add Transportation Term
                                </Button>
                            }
                        />
                    </div>
                </TabsContent>

            </Tabs>

            {/* ── Add Vendor Price List Dialog ── */}
            <Dialog open={vppDialogOpen} onOpenChange={setVppDialogOpen}>
                <DialogContent className="w-full max-w-4xl sm:max-w-4xl max-h-[85vh] min-h-0 overflow-hidden flex flex-col">
                    <DialogHeader className="shrink-0 pb-3 border-b">
                        <DialogTitle>{vppEditingId ? 'Edit Vendor Price List' : 'Add Vendor Price List'}</DialogTitle>
                        <DialogDescription>{vppEditingId ? 'Edit the item price, UOM, and validity.' : 'Select a vendor, then add items with their price and UOM.'}</DialogDescription>
                    </DialogHeader>

                    <div className="flex-1 overflow-y-auto py-4 space-y-4">
                        {/* Vendor dropdown */}
                        <div className="flex flex-col gap-1.5">
                            <Label className="text-sm font-medium">Vendor <span className="text-destructive">*</span></Label>
                            <Select
                                value={vppVendor ? String(vppVendor.id) : ''}
                                onValueChange={(val) => {
                                    const v = vendorOptions.find(o => String(o.id) === val);
                                    setVppVendor(v || null);
                                    if (v) {
                                        const existingRows = vppData.filter(r => (r.vendorName || '').trim() === v.name.trim());
                                        setVppItems(existingRows.length > 0
                                            ? existingRows.map(r => ({
                                                id: r.id,
                                                productName: r.productName || '',
                                                uom: r.uom || '',
                                                price: r.price != null ? String(r.price) : '',
                                                validFrom: r.validFrom ? new Date(r.validFrom).toISOString().split('T')[0] : '',
                                                validUpto: r.validUpto ? new Date(r.validUpto).toISOString().split('T')[0] : ''
                                            }))
                                            : [{ productName: '', uom: '', price: '', validFrom: '', validUpto: '' }]
                                        );
                                    } else {
                                        setVppItems([{ productName: '', uom: '', price: '', validFrom: '', validUpto: '' }]);
                                    }
                                    setVppDeletedIds([]);
                                }}
                            >
                                <SelectTrigger className="w-full h-10">
                                    <SelectValue placeholder="Select vendor" />
                                </SelectTrigger>
                                <SearchableSelectContent searchPlaceholder="Search vendor...">
                                    {vendorOptions.length === 0 ? (
                                        <div className="py-6 text-center text-sm text-muted-foreground">No vendors available</div>
                                    ) : (
                                        vendorOptions.map(v => (
                                            <SelectItem key={v.id} value={String(v.id)}>{v.name}</SelectItem>
                                        ))
                                    )}
                                </SearchableSelectContent>
                            </Select>
                        </div>

                        {/* Items */}
                        {vppVendor && (
                            <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                    <Label className="text-sm font-medium">Items</Label>
                                    <Button type="button" variant="outline" size="sm" className="h-8" onClick={addVppItem}>
                                        <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Item
                                    </Button>
                                </div>
                                <div className="rounded-md border pb-2">
                                    <Table containerClassName="pb-1">
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Product <span className="text-destructive">*</span></TableHead>
                                                <TableHead className="w-[120px]">UOM</TableHead>
                                                <TableHead className="w-[150px]">Price</TableHead>
                                                <TableHead className="w-[150px]">Valid From</TableHead>
                                                <TableHead className="w-[150px]">Valid Upto</TableHead>
                                                <TableHead className="w-[50px]"></TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {vppItems.map((item, i) => (
                                                <TableRow key={i}>
                                                    <TableCell className="min-w-[200px]">
                                                        <Select value={item.productName} onValueChange={(val) => updateVppItem(i, 'productName', val)}>
                                                            <SelectTrigger className="w-full h-9 text-sm">
                                                                <SelectValue placeholder="Select product" />
                                                            </SelectTrigger>
                                                            <SearchableSelectContent searchPlaceholder="Search product...">
                                                                {productOptions.length === 0 ? (
                                                                    <div className="py-6 text-center text-sm text-muted-foreground">No products available</div>
                                                                ) : (
                                                                    productOptions.map(p => (
                                                                        <SelectItem key={p.name} value={p.name}>{p.name}</SelectItem>
                                                                    ))
                                                                )}
                                                            </SearchableSelectContent>
                                                        </Select>
                                                    </TableCell>
                                                    <TableCell>
                                                        <Select value={item.uom} onValueChange={(val) => updateVppItem(i, 'uom', val)}>
                                                            <SelectTrigger className="w-full h-9 text-sm">
                                                                <SelectValue placeholder="UOM" />
                                                            </SelectTrigger>
                                                            <SearchableSelectContent searchPlaceholder="Search UOM...">
                                                                {uoms.length === 0 ? (
                                                                    <div className="py-6 text-center text-sm text-muted-foreground">No UOMs available</div>
                                                                ) : (
                                                                    uoms.filter(u => u.isActive !== false).map(u => (
                                                                        <SelectItem key={u.uom_id} value={u.uom_name}>{u.uom_name}</SelectItem>
                                                                    ))
                                                                )}
                                                            </SearchableSelectContent>
                                                        </Select>
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            step="0.01"
                                                            inputMode="decimal"
                                                            placeholder="Price"
                                                            value={item.price}
                                                            onChange={(e) => updateVppItem(i, 'price', e.target.value)}
                                                            className="h-9 text-sm"
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="date"
                                                            value={item.validFrom || ''}
                                                            onChange={(e) => updateVppItem(i, 'validFrom', e.target.value)}
                                                            className="h-9 text-sm"
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="date"
                                                            value={item.validUpto || ''}
                                                            onChange={(e) => updateVppItem(i, 'validUpto', e.target.value)}
                                                            className="h-9 text-sm"
                                                        />
                                                    </TableCell>
                                                    <TableCell className="text-center">
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7 text-destructive hover:text-destructive disabled:opacity-30"
                                                            title="Remove item"
                                                            disabled={vppItems.length <= 1}
                                                            onClick={() => removeVppItem(i)}
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="shrink-0 flex justify-end gap-2 pt-3 border-t">
                        <Button variant="outline" onClick={() => setVppDialogOpen(false)}>Cancel</Button>
                        <Button onClick={handleVppSubmit} disabled={vppSubmitting || !vppVendor}>
                            {vppSubmitting ? 'Saving...' : 'Save'}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* ── Add Dialog ── */}
            <Dialog open={sheetOpen} onOpenChange={handleAddDialogOpenChange}>
                <DialogContent className="w-full max-w-lg max-h-[85vh] min-h-0 overflow-hidden flex flex-col">
                    <DialogHeader className="shrink-0 pb-3 border-b">
                        <DialogTitle>
                            {activeTab === 'item'
                                ? 'Add Inventory'
                                : activeTab === 'vendor'
                                    ? 'Add Vendor Info'
                                    : activeTab === 'firm'
                                        ? 'Add Firm Info'
                                        : activeTab === 'productCategory'
                                            ? 'Add Product Category'
                                            : activeTab === 'productSubCategory'
                                                ? 'Add Product Sub Category'
                                                : activeTab === 'productGroup'
                                                    ? 'Add Product Group'
                                                    : activeTab === 'uom'
                                                        ? 'Add UOM'
                                                        : activeTab === 'department'
                                                            ? 'Add Department'
                                                            : activeTab === 'specification'
                                                                ? 'Add Specification'
                                                                : activeTab === 'paymentTerm'
                                                                    ? 'Add Payment Term'
                                                                    : activeTab === 'term'
                                                                    ? 'Add Term'
                                                                    : activeTab === 'contractor'
                                                                        ? 'Add Contractor'
                                                                    : activeTab === 'location'
                                                                        ? 'Add Location'
                                                                    : activeTab === 'deliveryTerm'
                                                                        ? 'Add Delivery Term'
                                                                        : activeTab === 'transportationTerm'
                                                                            ? 'Add Transportation Term'
                                                                            : 'Add Department Head'}
                        </DialogTitle>
                        <DialogDescription>
                            {activeTab === 'item'
                                ? `Fill in the item and department details. This item will be added to: ${(selectedFirm && selectedFirm !== ALL_FIRMS) ? selectedFirm : 'All Firms'}.`
                                : activeTab === 'vendor'
                                    ? 'Fill in the vendor contact and firm details.'
                                    : activeTab === 'firm'
                                        ? 'Fill in the firm details.'
                                        : 'Add a master value for use across forms.'}
                        </DialogDescription>
                    </DialogHeader>

                    {activeTab === 'item' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form id="item-form" onSubmit={handleItemSubmit} className="space-y-4">
                                <Field
                                    label="Product Name"
                                    id="item_name"
                                    value={form.item_name}
                                    onChange={setField('item_name')}
                                    required
                                />

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">
                                        Product Category<span className="text-destructive ml-0.5">*</span>
                                    </Label>
                                    <Select
                                        value={form.itemCategoryId}
                                        onValueChange={(val) => { setField('itemCategoryId')(val); setForm(prev => ({ ...prev, productSubCategoryId: '' })); }}
                                    >
                                        <div className="flex gap-2 items-end">
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue placeholder="Select Category" />
                                            </SelectTrigger>
                                            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => openRelatedMasterAdd('productCategory')} aria-label="Add product category">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <SearchableSelectContent searchPlaceholder="Search categories...">
                                            {productCategories.filter(c => c.isActive !== false).map((c) => (
                                                <SelectItem key={c.product_category_id} value={c.product_category_id.toString()}>
                                                    {c.product_category_name}
                                                </SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                {(() => {
                                    const addSubCatOptions = (productCategories.find(c => c.product_category_id.toString() === form.itemCategoryId)?.productSubCategories || []).filter(s => s.isActive !== false);
                                    return (
                                        <div className="flex flex-col gap-1.5">
                                            <Label className="text-sm font-medium">Product Sub Category</Label>
                                            <Select
                                                value={form.productSubCategoryId || 'none'}
                                                onValueChange={(val) => setForm(prev => ({ ...prev, productSubCategoryId: val === 'none' ? '' : val }))}
                                                disabled={addSubCatOptions.length === 0}
                                            >
                                                <SelectTrigger className="w-full h-10">
                                                    <SelectValue placeholder={addSubCatOptions.length === 0 ? 'No sub categories' : 'Select sub category'} />
                                                </SelectTrigger>
                                                <SearchableSelectContent searchPlaceholder="Search sub categories...">
                                                    <SelectItem value="none">— None —</SelectItem>
                                                    {addSubCatOptions.map(s => (
                                                        <SelectItem key={s.product_sub_category_id} value={s.product_sub_category_id.toString()}>
                                                            {s.product_sub_category_name}
                                                        </SelectItem>
                                                    ))}
                                                </SearchableSelectContent>
                                            </Select>
                                        </div>
                                    );
                                })()}

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">UOM</Label>
                                    <Select value={form.uom} onValueChange={(val) => { setField('uom')(val); setAdditionalUomDrafts([]); setAddInvAdditionalUOMName(''); setAddInvAdditionalUOMConversion(''); setShowAddInvAdditionalUOM(false); }}>
                                        <div className="flex gap-2 items-end">
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue placeholder="Select UOM" />
                                            </SelectTrigger>
                                            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => openRelatedMasterAdd('uom')} aria-label="Add UOM">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <SearchableSelectContent searchPlaceholder="Search UOM...">
                                            {uoms.filter(u => u.isActive !== false).map((u) => (
                                                <SelectItem key={u.uom_id} value={u.uom_name}>
                                                    {u.uom_name}
                                                </SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                <div className="space-y-3 rounded-md border border-dashed p-3">
                                    <div className="flex items-center justify-between gap-3">
                                        <p className="text-sm font-medium">Additional UOM</p>
                                        {!showAddInvAdditionalUOM && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setShowAddInvAdditionalUOM(true)}
                                                className="shrink-0"
                                            >
                                                <Plus className="mr-2 h-4 w-4" />
                                                Add Additional UOM
                                            </Button>
                                        )}
                                    </div>

                                    {additionalUomDrafts.length > 0 && (
                                        <div className="space-y-2">
                                            {additionalUomDrafts.map((d, i) => (
                                                <div key={i} className="flex items-center justify-between gap-3 rounded-md border bg-background px-3 py-2 text-sm">
                                                    <span>1 {d.uomName} = {d.conversionToBase} {form.uom}</span>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-7 text-xs"
                                                        onClick={() => setAdditionalUomDrafts(prev => prev.filter((_, idx) => idx !== i))}
                                                    >
                                                        Remove
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {showAddInvAdditionalUOM && (
                                        <div className="grid grid-cols-1 gap-3 rounded-md bg-muted/30 p-3">
                                            <div className="flex flex-col gap-1.5">
                                                <Label className="text-xs text-muted-foreground">Additional UOM</Label>
                                                <Select
                                                    value={addInvAdditionalUOMName}
                                                    onValueChange={(val) => {
                                                        setAddInvAdditionalUOMName(val);
                                                        const existing = uoms.find(u => u.uom_name === form.uom)?.baseConversions?.find(c => c.alternateUom?.uom_name === val);
                                                        setAddInvAdditionalUOMConversion(existing ? String(existing.conversionToBase) : '');
                                                    }}
                                                >
                                                    <SelectTrigger className="h-9">
                                                        <SelectValue placeholder="Select UOM" />
                                                    </SelectTrigger>
                                                    <SearchableSelectContent searchPlaceholder="Search UOM...">
                                                        {uoms
                                                            .filter(u => u.uom_name !== form.uom && !additionalUomDrafts.some(d => d.uomName === u.uom_name))
                                                            .map(u => (
                                                                <SelectItem key={u.uom_id} value={u.uom_name}>{u.uom_name}</SelectItem>
                                                            ))}
                                                    </SearchableSelectContent>
                                                </Select>
                                            </div>
                                            <div className="flex flex-col gap-1.5">
                                                <Label className="text-xs text-muted-foreground">
                                                    How many {form.uom || 'base UOM'} in 1 {addInvAdditionalUOMName || 'additional UOM'}?
                                                </Label>
                                                <Input
                                                    type="number"
                                                    value={addInvAdditionalUOMConversion}
                                                    onChange={e => setAddInvAdditionalUOMConversion(e.target.value)}
                                                    placeholder="e.g. 10"
                                                    className="h-9"
                                                />
                                            </div>
                                            {addInvAdditionalUOMName && addInvAdditionalUOMConversion && (
                                                <p className="text-xs text-muted-foreground">
                                                    1 {addInvAdditionalUOMName} = {addInvAdditionalUOMConversion} {form.uom || 'base UOM'}
                                                </p>
                                            )}
                                            <div className="flex justify-end gap-2">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => {
                                                        setAddInvAdditionalUOMName('');
                                                        setAddInvAdditionalUOMConversion('');
                                                        setShowAddInvAdditionalUOM(false);
                                                    }}
                                                >
                                                    Cancel
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    disabled={!addInvAdditionalUOMName || !addInvAdditionalUOMConversion || Number(addInvAdditionalUOMConversion) <= 0}
                                                    onClick={() => {
                                                        const selectedUomObj = uoms.find(u => u.uom_name === addInvAdditionalUOMName);
                                                        setAdditionalUomDrafts(prev => [...prev, {
                                                            uomName: addInvAdditionalUOMName,
                                                            uomId: selectedUomObj?.uom_id ?? 0,
                                                            conversionToBase: parseFloat(addInvAdditionalUOMConversion),
                                                        }]);
                                                        setAddInvAdditionalUOMName('');
                                                        setAddInvAdditionalUOMConversion('');
                                                        setShowAddInvAdditionalUOM(false);
                                                    }}
                                                >
                                                    Add
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-3 rounded-md border border-dashed p-3">
                                    <p className="text-sm font-medium">Product Groups</p>
                                    {selectedProductGroups.length > 0 && (
                                        <div className="flex flex-wrap gap-2">
                                            {selectedProductGroups.map(g => (
                                                <span
                                                    key={g.id}
                                                    className="inline-flex items-center gap-1.5 rounded-full border bg-secondary px-3 py-1 text-xs font-medium"
                                                >
                                                    {g.name}
                                                    <button
                                                        type="button"
                                                        className="text-muted-foreground hover:text-destructive transition-colors"
                                                        onClick={() => setSelectedProductGroups(prev => prev.filter(x => x.id !== g.id))}
                                                    >
                                                        ×
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    <Select
                                        value=""
                                        onValueChange={(val) => {
                                            const group = productGroups.find(g => g.product_group_id.toString() === val);
                                            if (group && !selectedProductGroups.some(s => s.id === group.product_group_id)) {
                                                setSelectedProductGroups(prev => [...prev, { id: group.product_group_id, name: group.product_group_name }]);
                                            }
                                        }}
                                    >
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Add a product group..." />
                                        </SelectTrigger>
                                        <SearchableSelectContent searchPlaceholder="Search product groups...">
                                            {productGroups
                                                .filter(g => g.isActive !== false && !selectedProductGroups.some(s => s.id === g.product_group_id))
                                                .map(g => (
                                                    <SelectItem key={g.product_group_id} value={g.product_group_id.toString()}>
                                                        {g.product_group_name}
                                                    </SelectItem>
                                                ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Location</Label>
                                    <Select value={inventoryLocation || undefined} onValueChange={(val) => setInventoryLocation(val === '__none__' ? '' : val)}>
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Select storage location (rack / place)" />
                                        </SelectTrigger>
                                        <SearchableSelectContent searchPlaceholder="Search locations...">
                                            <SelectItem value="__none__">— None —</SelectItem>
                                            {allLocations
                                                .filter(l => l.isActive !== false || l.name === inventoryLocation)
                                                .map(l => (
                                                    <SelectItem key={l.id} value={l.name}>{l.name}</SelectItem>
                                                ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                <div className="space-y-1.5">
                                    <Label className="text-sm font-medium">Specifications</Label>
                                    <Textarea
                                        placeholder="Enter this product's specification..."
                                        value={inventorySpecificationsText}
                                        onChange={(e) => setInventorySpecificationsText(e.target.value)}
                                    />
                                </div>

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Department</Label>
                                    <Select
                                        value={form.department}
                                        onValueChange={(val) => {
                                            setField('department')(val);
                                        }}
                                    >
                                        <div className="flex gap-2 items-end">
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue placeholder="Select Department" />
                                            </SelectTrigger>
                                            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => openRelatedMasterAdd('department')} aria-label="Add department">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <SearchableSelectContent searchPlaceholder="Search departments...">
                                            {uniqueDepartments.map(dept => (
                                                <SelectItem key={dept} value={dept}>{dept}</SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>
                                
                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Department Head</Label>
                                    <Select 
                                        value={form.department_head} 
                                        onValueChange={(val) => {
                                            setField('department_head')(val);
                                        }}
                                    >
                                        <div className="flex gap-2 items-end">
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue placeholder="Select Department Head" />
                                            </SelectTrigger>
                                            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => openRelatedMasterAdd('departmentHead')} aria-label="Add department head">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <SearchableSelectContent searchPlaceholder="Search heads...">
                                            {uniqueHeads.map(head => (
                                                <SelectItem key={head} value={head}>{head}</SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                <Field
                                    label="Opening Stock In"
                                    id="stockIn"
                                    type="number"
                                    value={form.stockIn}
                                    onChange={setField('stockIn')}
                                    placeholder="Opening stock for this new item (e.g. 10)"
                                />

                                <Field
                                    label="Minimum Stock"
                                    id="minStock"
                                    type="number"
                                    value={form.minStock}
                                    onChange={setField('minStock')}
                                    placeholder="Alert when stock goes below (e.g. 5)"
                                />

                                <div className="pt-4 flex gap-2">
                                    <Button
                                        type="submit"
                                        disabled={submitting}
                                        className="flex-1 h-11"
                                    >
                                        {submitting && (
                                            <Loader size={16} color="white" className="mr-2" />
                                        )}
                                        {submitting ? 'Saving Inventory…' : 'Save Inventory Data'}
                                    </Button>
                                </div>

                            </form>
                        </div>
                    ) : activeTab === 'productCategory' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleProductCategorySubmit} className="space-y-4">
                                <Field
                                    label="Product Category"
                                    id="product_category_name"
                                    value={newCategoryName}
                                    onChange={setNewCategoryName}
                                    required
                                />
                                <div className="space-y-2 rounded-md border border-dashed p-3">
                                    <p className="text-sm font-medium">Specifications</p>
                                    {newCategorySpecificationIds.length > 0 && (
                                        <div className="flex flex-wrap gap-2">
                                            {newCategorySpecificationIds.map(id => {
                                                const s = allSpecifications.find(x => x.id === id);
                                                return s ? (
                                                    <span key={id} className="inline-flex items-center gap-1.5 rounded-full border bg-secondary px-3 py-1 text-xs font-medium">
                                                        {s.name}
                                                        <button type="button" className="text-muted-foreground hover:text-destructive" onClick={() => setNewCategorySpecificationIds(prev => prev.filter(x => x !== id))}>×</button>
                                                    </span>
                                                ) : null;
                                            })}
                                        </div>
                                    )}
                                    <Select value="" onValueChange={(val) => { const id = parseInt(val); if (!newCategorySpecificationIds.includes(id)) setNewCategorySpecificationIds(prev => [...prev, id]); }}>
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Add a specification..." />
                                        </SelectTrigger>
                                        <SearchableSelectContent searchPlaceholder="Search specifications...">
                                            {allSpecifications.filter(s => s.isActive !== false && !newCategorySpecificationIds.includes(s.id)).map(s => (
                                                <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Product Category...' : 'Save Product Category'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'productSubCategory' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleProductSubCategorySubmit} className="space-y-4">
                                <Field
                                    label="Product Sub Category"
                                    id="product_sub_category_name"
                                    value={newSubCategoryName}
                                    onChange={setNewSubCategoryName}
                                    required
                                />
                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Product Category</Label>
                                    <Select value={newSubCategoryProductCategoryId} onValueChange={(val) => {
                                        setNewSubCategoryProductCategoryId(val);
                                        const cat = productCategories.find(c => c.product_category_id.toString() === val);
                                        setNewSubCategorySpecificationIds(cat?.specifications?.map(s => s.id) ?? []);
                                    }}>
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Select product category" />
                                        </SelectTrigger>
                                        <SearchableSelectContent searchPlaceholder="Search categories...">
                                            <SelectItem value="none">— None —</SelectItem>
                                            {productCategories.filter(c => c.isActive !== false).map(c => (
                                                <SelectItem key={c.product_category_id} value={String(c.product_category_id)}>
                                                    {c.product_category_name}
                                                </SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2 rounded-md border border-dashed p-3">
                                    <p className="text-sm font-medium">Specifications</p>
                                    {newSubCategorySpecificationIds.length > 0 && (
                                        <div className="flex flex-wrap gap-2">
                                            {newSubCategorySpecificationIds.map(id => {
                                                const s = allSpecifications.find(x => x.id === id);
                                                return s ? (
                                                    <span key={id} className="inline-flex items-center gap-1.5 rounded-full border bg-secondary px-3 py-1 text-xs font-medium">
                                                        {s.name}
                                                        <button type="button" className="text-muted-foreground hover:text-destructive" onClick={() => setNewSubCategorySpecificationIds(prev => prev.filter(x => x !== id))}>×</button>
                                                    </span>
                                                ) : null;
                                            })}
                                        </div>
                                    )}
                                    <Select value="" onValueChange={(val) => { const id = parseInt(val); if (!newSubCategorySpecificationIds.includes(id)) setNewSubCategorySpecificationIds(prev => [...prev, id]); }}>
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Add a specification..." />
                                        </SelectTrigger>
                                        <SearchableSelectContent searchPlaceholder="Search specifications...">
                                            {allSpecifications.filter(s => s.isActive !== false && !newSubCategorySpecificationIds.includes(s.id)).map(s => (
                                                <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Product Sub Category...' : 'Save Product Sub Category'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'productGroup' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleProductGroupSubmit} className="space-y-4">
                                <Field
                                    label="Group Name"
                                    id="product_group_name"
                                    value={newGroupName}
                                    onChange={setNewGroupName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Product Group...' : 'Save Product Group'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'uom' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleUOMSubmit} className="space-y-4">
                                <Field
                                    label="UOM"
                                    id="uom_name"
                                    value={newUOMName}
                                    onChange={setNewUOMName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving UOM...' : 'Save UOM'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'department' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleDepartmentSubmit} className="space-y-4">
                                <Field
                                    label="Department"
                                    id="department_name"
                                    value={newDepartmentName}
                                    onChange={setNewDepartmentName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Department...' : 'Save Department'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'departmentHead' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleDepartmentHeadSubmit} className="space-y-4">
                                <Field
                                    label="Department Head"
                                    id="department_head_name"
                                    value={newHeadName}
                                    onChange={setNewHeadName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Department Head...' : 'Save Department Head'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'specification' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleSpecificationSubmit} className="space-y-4">
                                <Field
                                    label="Specification"
                                    id="specification_name"
                                    value={newSpecificationName}
                                    onChange={setNewSpecificationName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Specification...' : 'Save Specification'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'paymentTerm' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handlePaymentTermSubmit} className="space-y-4">
                                <Field
                                    label="Payment Term"
                                    id="payment_term_name"
                                    value={newPaymentTermMasterName}
                                    onChange={setNewPaymentTermMasterName}
                                    required
                                    suggestions={allPaymentTerms.map(t => t.name)}
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Payment Term...' : 'Save Payment Term'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'term' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleTermSubmit} className="space-y-4">
                                <Field
                                    label="Header"
                                    id="term_name"
                                    value={newTermName}
                                    onChange={setNewTermName}
                                    required
                                    suggestions={allTerms.map(t => t.name)}
                                />
                                <SubTermsField value={newTermSubTerms} onChange={setNewTermSubTerms} />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Term...' : 'Save Term'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'contractor' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleContractorSubmit} className="space-y-4">
                                <Field
                                    label="Contractor Name"
                                    id="contractor_name"
                                    value={newContractorName}
                                    onChange={setNewContractorName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Contractor...' : 'Save Contractor'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'location' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleLocationSubmit} className="space-y-4">
                                <Field
                                    label="Location"
                                    id="location_name"
                                    value={newLocationName}
                                    onChange={setNewLocationName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Location...' : 'Save Location'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'deliveryTerm' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleDeliveryTermSubmit} className="space-y-4">
                                <Field
                                    label="Delivery Term"
                                    id="delivery_term_name"
                                    value={newDeliveryTermName}
                                    onChange={setNewDeliveryTermName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Delivery Term...' : 'Save Delivery Term'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'transportationTerm' ? (
                        <div className="flex-1 overflow-y-auto no-scrollbar space-y-4 py-4">
                            <form onSubmit={handleTransportationTermSubmit} className="space-y-4">
                                <Field
                                    label="Transportation Term"
                                    id="transportation_term_name"
                                    value={newTransportationTermName}
                                    onChange={setNewTransportationTermName}
                                    required
                                />
                                <ActiveStatusField
                                    value={newMasterActive}
                                    onChange={setNewMasterActive}
                                />
                                <div className="pt-4 flex gap-2">
                                    <Button type="submit" disabled={submitting} className="flex-1 h-11">
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving Transportation Term...' : 'Save Transportation Term'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    ) : activeTab === 'vendor' ? (
                        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-4 py-4 pr-1">
                            <form id="vendor-form" onSubmit={handleVendorSubmit} className="space-y-4">
                                <Field
                                    label="Vendor Name"
                                    id="vendor_name"
                                    value={form.vendor_name}
                                    onChange={setField('vendor_name')}
                                    required
                                />
                                <Field
                                    label="Vendor GSTIN"
                                    id="vendor_gstin"
                                    value={form.vendor_gstin}
                                    onChange={setField('vendor_gstin')}
                                    placeholder="e.g. 09AAAAA0000A1ZZ"
                                />
                                <Field
                                    label="Vendor Email"
                                    id="vendor_email"
                                    type="email"
                                    value={form.vendor_email}
                                    onChange={setField('vendor_email')}
                                />
                                <Field
                                    label="Payment Term"
                                    id="payment_term"
                                    value={form.payment_term}
                                    onChange={setField('payment_term')}
                                    placeholder="e.g. Net 30"
                                />
                                <Field
                                    label="Vendor Address"
                                    id="vendor_address"
                                    value={form.vendor_address}
                                    onChange={setField('vendor_address')}
                                    textarea
                                />
                                <div className="grid grid-cols-2 gap-4">
                                    <Field
                                        label="Contact Person"
                                        id="contact_person"
                                        value={form.contact_person}
                                        onChange={setField('contact_person')}
                                    />
                                    <Field
                                        label="Mobile"
                                        id="mobile"
                                        type="number"
                                        value={form.mobile}
                                        onChange={setField('mobile')}
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <Field
                                        label="PAN Number"
                                        id="pan_number"
                                        value={form.pan_number}
                                        onChange={setField('pan_number')}
                                    />
                                    <Field
                                        label="State"
                                        id="state"
                                        value={form.state}
                                        onChange={setField('state')}
                                    />
                                </div>

                                <Field
                                    label="PIN Code"
                                    id="pin_code"
                                    type="number"
                                    value={form.pin_code}
                                    onChange={setField('pin_code')}
                                />
                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Is Active</Label>
                                    <Select
                                        value={form.isActive}
                                        onValueChange={setField('isActive')}
                                    >
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Select status" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="true">True</SelectItem>
                                            <SelectItem value="false">False</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="pt-4 flex gap-2">
                                    <Button
                                        type="submit"
                                        disabled={submitting}
                                        className="flex-1 h-11"
                                    >
                                        {submitting && (
                                            <Loader size={16} color="white" className="mr-2" />
                                        )}
                                        {submitting ? 'Saving Vendor…' : 'Save Vendor Data'}
                                    </Button>
                                </div>

                            </form>
                        </div>
                    ) : (
                        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-4 py-4 pr-1">
                            <form id="firm-form" onSubmit={handleFirmSubmit} className="space-y-4">
                                <Field
                                    label="Firm Name"
                                    id="firm_name"
                                    value={form.firm_name}
                                    onChange={setField('firm_name')}
                                    required
                                />
                                <Field
                                    label="Alias (used in PO Number)"
                                    id="firm_alias"
                                    value={form.alias}
                                    onChange={setField('alias')}
                                    placeholder="e.g. SSESPL"
                                />
                                <Field
                                    label="Firm GSTIN"
                                    id="firm_gstin"
                                    value={form.firm_gstin}
                                    onChange={setField('firm_gstin')}
                                    placeholder="e.g. 09AAAAA0000A1ZZ"
                                />
                                <Field
                                    label="Firm Email"
                                    id="firm_email"
                                    type="email"
                                    value={form.firm_email}
                                    onChange={setField('firm_email')}
                                />
                                <Field
                                    label="Firm Address"
                                    id="firm_address"
                                    value={form.firm_address}
                                    onChange={setField('firm_address')}
                                    textarea
                                />
                                <div className="grid grid-cols-2 gap-4">
                                    <Field
                                        label="Contact Person"
                                        id="firm_contact_person"
                                        value={form.contact_person}
                                        onChange={setField('contact_person')}
                                    />
                                    <Field
                                        label="Mobile"
                                        id="firm_mobile"
                                        type="number"
                                        value={form.mobile}
                                        onChange={setField('mobile')}
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <Field
                                        label="PAN Number"
                                        id="firm_pan_number"
                                        value={form.pan_number}
                                        onChange={setField('pan_number')}
                                    />
                                    <Field
                                        label="State"
                                        id="firm_state"
                                        value={form.state}
                                        onChange={setField('state')}
                                    />
                                </div>
                                <Field
                                    label="PIN Code"
                                    id="firm_pin_code"
                                    type="number"
                                    value={form.pin_code}
                                    onChange={setField('pin_code')}
                                />
                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Is Active</Label>
                                    <Select
                                        value={form.isActive}
                                        onValueChange={setField('isActive')}
                                    >
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Select status" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="true">True</SelectItem>
                                            <SelectItem value="false">False</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="pt-4 flex gap-2">
                                    <Button
                                        type="submit"
                                        disabled={submitting}
                                        className="flex-1 h-11"
                                    >
                                        {submitting && (
                                            <Loader size={16} color="white" className="mr-2" />
                                        )}
                                        {submitting ? 'Saving Firm…' : 'Save Firm Data'}
                                    </Button>
                                </div>
                            </form>
                        </div>
                    )}

                </DialogContent>
            </Dialog>

            <InventoryHistoryDialog inventoryId={historyInventoryId} onClose={() => setHistoryInventoryId(null)} />

            <Dialog open={simpleEditOpen} onOpenChange={(open) => {
                setSimpleEditOpen(open);
                if (!open) setSimpleEditId(null);
            }}>
                <DialogContent className="w-full max-w-md">
                    <DialogHeader className="pb-3 border-b">
                        <DialogTitle>Edit {simpleEditLabels[simpleEditType]}</DialogTitle>
                        <DialogDescription>
                            Update the name and active status.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleSimpleEditSubmit} className="space-y-4 py-2">
                        <Field
                            label={simpleEditType === 'term' ? 'Header' : simpleEditLabels[simpleEditType]}
                            id="simple_edit_name"
                            value={simpleEditName}
                            onChange={setSimpleEditName}
                            required
                        />

                        {simpleEditType === 'term' && (
                            <SubTermsField value={simpleEditSubTerms} onChange={setSimpleEditSubTerms} />
                        )}

                        {simpleEditType === 'productSubCategory' && (
                            <div className="flex flex-col gap-1.5">
                                <Label className="text-sm font-medium">Product Category</Label>
                                <Select value={simpleEditProductCategoryId} onValueChange={(val) => {
                                    setSimpleEditProductCategoryId(val);
                                    const cat = productCategories.find(c => c.product_category_id.toString() === val);
                                    setSimpleEditSpecificationIds(cat?.specifications?.map(s => s.id) ?? []);
                                }}>
                                    <SelectTrigger className="w-full h-10">
                                        <SelectValue placeholder="Select product category" />
                                    </SelectTrigger>
                                    <SearchableSelectContent searchPlaceholder="Search categories...">
                                        <SelectItem value="none">— None —</SelectItem>
                                        {productCategories.filter(c => c.isActive !== false).map(c => (
                                            <SelectItem key={c.product_category_id} value={String(c.product_category_id)}>
                                                {c.product_category_name}
                                            </SelectItem>
                                        ))}
                                    </SearchableSelectContent>
                                </Select>
                            </div>
                        )}

                        {(simpleEditType === 'productCategory' || simpleEditType === 'productSubCategory') && (
                            <div className="space-y-2 rounded-md border border-dashed p-3">
                                <p className="text-sm font-medium">Specifications</p>
                                {simpleEditSpecificationIds.length > 0 && (
                                    <div className="flex flex-wrap gap-2">
                                        {simpleEditSpecificationIds.map(id => {
                                            const s = allSpecifications.find(x => x.id === id);
                                            return s ? (
                                                <span key={id} className="inline-flex items-center gap-1.5 rounded-full border bg-secondary px-3 py-1 text-xs font-medium">
                                                    {s.name}
                                                    <button type="button" className="text-muted-foreground hover:text-destructive" onClick={() => setSimpleEditSpecificationIds(prev => prev.filter(x => x !== id))}>×</button>
                                                </span>
                                            ) : null;
                                        })}
                                    </div>
                                )}
                                <Select value="" onValueChange={(val) => { const id = parseInt(val); if (!simpleEditSpecificationIds.includes(id)) setSimpleEditSpecificationIds(prev => [...prev, id]); }}>
                                    <SelectTrigger className="w-full h-10">
                                        <SelectValue placeholder="Add a specification..." />
                                    </SelectTrigger>
                                    <SearchableSelectContent searchPlaceholder="Search specifications...">
                                        {allSpecifications.filter(s => s.isActive !== false && !simpleEditSpecificationIds.includes(s.id)).map(s => (
                                            <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                                        ))}
                                    </SearchableSelectContent>
                                </Select>
                            </div>
                        )}

                        <div className="flex flex-col gap-1.5">
                            <Label className="text-sm font-medium">Active Status</Label>
                            <Select value={simpleEditActive} onValueChange={setSimpleEditActive}>
                                <SelectTrigger className="w-full h-10">
                                    <SelectValue placeholder="Select status" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="true">True</SelectItem>
                                    <SelectItem value="false">False</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {simpleEditType === 'productCategory' && (() => {
                            const subs = productCategories.find(c => c.product_category_id === simpleEditId)?.productSubCategories ?? [];
                            return (
                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">
                                        Mapped Sub Categories
                                        <span className="ml-2 text-xs font-normal text-muted-foreground">({subs.length})</span>
                                    </Label>
                                    {subs.length === 0 ? (
                                        <p className="text-sm text-muted-foreground">None assigned yet.</p>
                                    ) : (
                                        <div className="flex flex-wrap gap-1.5">
                                            {subs.map(s => (
                                                <Pill key={s.product_sub_category_id} variant={s.isActive ? 'secondary' : 'reject'}>
                                                    {s.product_sub_category_name}
                                                </Pill>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })()}

                        <div className="pt-2 flex gap-2">
                            <Button type="submit" disabled={submitting} className="flex-1 h-10">
                                {submitting && <Loader size={16} color="white" className="mr-2" />}
                                {submitting ? 'Saving...' : 'Save Changes'}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>

            {/* ── Edit Dialog ── */}
            <Dialog open={editDialogOpen} onOpenChange={(open) => {
                setEditDialogOpen(open);
                if (!open) setEditingId(null);
            }}>
                <DialogContent className="w-full max-w-lg max-h-[85vh] flex flex-col">
                    <DialogHeader className="shrink-0 pb-3 border-b">
                        <DialogTitle>
                            {editDialogType === 'inventory' ? 'Edit Inventory' : editDialogType === 'vendor' ? 'Edit Vendor Info' : 'Edit Firm Info'}
                        </DialogTitle>
                        <DialogDescription>
                            {editDialogType === 'inventory'
                                ? 'Update the item and department details.'
                                : editDialogType === 'vendor'
                                    ? 'Update the vendor contact and firm details.'
                                    : 'Update the firm details.'}
                        </DialogDescription>
                    </DialogHeader>

                    {editDialogType === 'inventory' ? (
                        <div className="flex-1 overflow-y-auto space-y-4 py-4 pr-1">
                            <div className="space-y-4">
                                <Field
                                    label="Product Name"
                                    id="edit_item_name"
                                    value={editDialogForm.item_name}
                                    onChange={setEditDialogField('item_name')}
                                    required
                                />

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Firm</Label>
                                    <Select value={editFirm} onValueChange={(val) => {
                                        if (val === ALL_FIRMS && !canMergeFirms) {
                                            window.alert('You do not have access to merge to All Firms.');
                                            return;
                                        }
                                        setEditFirm(val);
                                    }}>
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder={editFirmSaved || 'Multiple firms'} />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value={ALL_FIRMS}>All Firms (merge)</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    {editFirmStock.length > 1 && (
                                        <p className="text-xs text-muted-foreground">
                                            Current stock: {editFirmStock.map(s => `${s.firm === 'Common' ? 'All Firms' : s.firm}: ${s.qty}`).join(', ')}
                                        </p>
                                    )}
                                </div>

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">
                                        Product Category<span className="text-destructive ml-0.5">*</span>
                                    </Label>
                                    <Select
                                        value={editDialogForm.itemCategoryId}
                                        onValueChange={(val) => { setEditDialogField('itemCategoryId')(val); setEditDialogForm(prev => ({ ...prev, productSubCategoryId: '' })); }}
                                    >
                                        <div className="flex gap-2 items-end">
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue placeholder="Select Category" />
                                            </SelectTrigger>
                                            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => openRelatedMasterAdd('productCategory')} aria-label="Add product category">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <SearchableSelectContent searchPlaceholder="Search categories...">
                                            {productCategories.filter(c => c.isActive !== false).map((c) => (
                                                <SelectItem key={c.product_category_id} value={c.product_category_id.toString()}>
                                                    {c.product_category_name}
                                                </SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                {(() => {
                                    const editSubCatOptions = (productCategories.find(c => c.product_category_id.toString() === editDialogForm.itemCategoryId)?.productSubCategories || []).filter(s => s.isActive !== false);
                                    return (
                                        <div className="flex flex-col gap-1.5">
                                            <Label className="text-sm font-medium">Product Sub Category</Label>
                                            <Select
                                                value={editDialogForm.productSubCategoryId || 'none'}
                                                onValueChange={(val) => setEditDialogForm(prev => ({ ...prev, productSubCategoryId: val === 'none' ? '' : val }))}
                                                disabled={editSubCatOptions.length === 0}
                                            >
                                                <SelectTrigger className="w-full h-10">
                                                    <SelectValue placeholder={editSubCatOptions.length === 0 ? 'No sub categories' : 'Select sub category'} />
                                                </SelectTrigger>
                                                <SearchableSelectContent searchPlaceholder="Search sub categories...">
                                                    <SelectItem value="none">— None —</SelectItem>
                                                    {editSubCatOptions.map(s => (
                                                        <SelectItem key={s.product_sub_category_id} value={s.product_sub_category_id.toString()}>
                                                            {s.product_sub_category_name}
                                                        </SelectItem>
                                                    ))}
                                                </SearchableSelectContent>
                                            </Select>
                                        </div>
                                    );
                                })()}

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">UOM</Label>
                                    <Select value={editDialogForm.uom} onValueChange={(val) => { setEditDialogField('uom')(val); setEditAdditionalUomDrafts([]); setEditInvAdditionalUOMName(''); setEditInvAdditionalUOMConversion(''); setShowEditInvAdditionalUOM(false); }}>
                                        <div className="flex gap-2 items-end">
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue placeholder="Select UOM" />
                                            </SelectTrigger>
                                            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => openRelatedMasterAdd('uom')} aria-label="Add UOM">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <SearchableSelectContent searchPlaceholder="Search UOM...">
                                            {uoms.filter(u => u.isActive !== false).map((u) => (
                                                <SelectItem key={u.uom_id} value={u.uom_name}>
                                                    {u.uom_name}
                                                </SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                <div className="space-y-3 rounded-md border border-dashed p-3">
                                    <div className="flex items-center justify-between gap-3">
                                        <p className="text-sm font-medium">Additional UOM</p>
                                        {!showEditInvAdditionalUOM && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setShowEditInvAdditionalUOM(true)}
                                                className="shrink-0"
                                            >
                                                <Plus className="mr-2 h-4 w-4" />
                                                Add Additional UOM
                                            </Button>
                                        )}
                                    </div>

                                    {editAdditionalUomDrafts.length > 0 && (
                                        <div className="space-y-2">
                                            {editAdditionalUomDrafts.map((d, i) => (
                                                <div key={i} className="flex items-center justify-between gap-3 rounded-md border bg-background px-3 py-2 text-sm">
                                                    <span>1 {d.uomName} = {d.conversionToBase} {editDialogForm.uom}</span>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-7 text-xs"
                                                        onClick={() => setEditAdditionalUomDrafts(prev => prev.filter((_, idx) => idx !== i))}
                                                    >
                                                        Remove
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {showEditInvAdditionalUOM && (
                                        <div className="grid grid-cols-1 gap-3 rounded-md bg-muted/30 p-3">
                                            <div className="flex flex-col gap-1.5">
                                                <Label className="text-xs text-muted-foreground">Additional UOM</Label>
                                                <Select
                                                    value={editInvAdditionalUOMName}
                                                    onValueChange={(val) => {
                                                        setEditInvAdditionalUOMName(val);
                                                        const existing = uoms.find(u => u.uom_name === editDialogForm.uom)?.baseConversions?.find(c => c.alternateUom?.uom_name === val);
                                                        setEditInvAdditionalUOMConversion(existing ? String(existing.conversionToBase) : '');
                                                    }}
                                                >
                                                    <SelectTrigger className="h-9">
                                                        <SelectValue placeholder="Select UOM" />
                                                    </SelectTrigger>
                                                    <SearchableSelectContent searchPlaceholder="Search UOM...">
                                                        {uoms
                                                            .filter(u => u.uom_name !== editDialogForm.uom && !editAdditionalUomDrafts.some(d => d.uomName === u.uom_name))
                                                            .map(u => (
                                                                <SelectItem key={u.uom_id} value={u.uom_name}>{u.uom_name}</SelectItem>
                                                            ))}
                                                    </SearchableSelectContent>
                                                </Select>
                                            </div>
                                            <div className="flex flex-col gap-1.5">
                                                <Label className="text-xs text-muted-foreground">
                                                    How many {editDialogForm.uom || 'base UOM'} in 1 {editInvAdditionalUOMName || 'additional UOM'}?
                                                </Label>
                                                <Input
                                                    type="number"
                                                    value={editInvAdditionalUOMConversion}
                                                    onChange={e => setEditInvAdditionalUOMConversion(e.target.value)}
                                                    placeholder="e.g. 10"
                                                    className="h-9"
                                                />
                                            </div>
                                            {editInvAdditionalUOMName && editInvAdditionalUOMConversion && (
                                                <p className="text-xs text-muted-foreground">
                                                    1 {editInvAdditionalUOMName} = {editInvAdditionalUOMConversion} {editDialogForm.uom || 'base UOM'}
                                                </p>
                                            )}
                                            <div className="flex justify-end gap-2">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => {
                                                        setEditInvAdditionalUOMName('');
                                                        setEditInvAdditionalUOMConversion('');
                                                        setShowEditInvAdditionalUOM(false);
                                                    }}
                                                >
                                                    Cancel
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    disabled={!editInvAdditionalUOMName || !editInvAdditionalUOMConversion || Number(editInvAdditionalUOMConversion) <= 0}
                                                    onClick={() => {
                                                        const selectedUomObj = uoms.find(u => u.uom_name === editInvAdditionalUOMName);
                                                        setEditAdditionalUomDrafts(prev => [...prev, {
                                                            uomName: editInvAdditionalUOMName,
                                                            uomId: selectedUomObj?.uom_id ?? 0,
                                                            conversionToBase: parseFloat(editInvAdditionalUOMConversion),
                                                        }]);
                                                        setEditInvAdditionalUOMName('');
                                                        setEditInvAdditionalUOMConversion('');
                                                        setShowEditInvAdditionalUOM(false);
                                                    }}
                                                >
                                                    Add
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-3 rounded-md border border-dashed p-3">
                                    <p className="text-sm font-medium">Product Groups</p>
                                    {editSelectedProductGroups.length > 0 && (
                                        <div className="flex flex-wrap gap-2">
                                            {editSelectedProductGroups.map(g => (
                                                <span
                                                    key={g.id}
                                                    className="inline-flex items-center gap-1.5 rounded-full border bg-secondary px-3 py-1 text-xs font-medium"
                                                >
                                                    {g.name}
                                                    <button
                                                        type="button"
                                                        className="text-muted-foreground hover:text-destructive transition-colors"
                                                        onClick={() => setEditSelectedProductGroups(prev => prev.filter(x => x.id !== g.id))}
                                                    >
                                                        ×
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    <Select
                                        value=""
                                        onValueChange={(val) => {
                                            const group = productGroups.find(g => g.product_group_id.toString() === val);
                                            if (group && !editSelectedProductGroups.some(s => s.id === group.product_group_id)) {
                                                setEditSelectedProductGroups(prev => [...prev, { id: group.product_group_id, name: group.product_group_name }]);
                                            }
                                        }}
                                    >
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Add a product group..." />
                                        </SelectTrigger>
                                        <SearchableSelectContent searchPlaceholder="Search product groups...">
                                            {productGroups
                                                .filter(g => !editSelectedProductGroups.some(s => s.id === g.product_group_id))
                                                .map(g => (
                                                    <SelectItem key={g.product_group_id} value={g.product_group_id.toString()}>
                                                        {g.product_group_name}
                                                    </SelectItem>
                                                ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Location</Label>
                                    <Select value={editInventoryLocation || undefined} onValueChange={(val) => setEditInventoryLocation(val === '__none__' ? '' : val)}>
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue placeholder="Select storage location (rack / place)" />
                                        </SelectTrigger>
                                        <SearchableSelectContent searchPlaceholder="Search locations...">
                                            <SelectItem value="__none__">— None —</SelectItem>
                                            {allLocations
                                                .filter(l => l.isActive !== false || l.name === editInventoryLocation)
                                                .map(l => (
                                                    <SelectItem key={l.id} value={l.name}>{l.name}</SelectItem>
                                                ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                <div className="space-y-1.5">
                                    <Label className="text-sm font-medium">Specifications</Label>
                                    <Textarea
                                        placeholder="Enter this product's specification..."
                                        value={editInventorySpecificationsText}
                                        onChange={(e) => setEditInventorySpecificationsText(e.target.value)}
                                    />
                                </div>

                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Department</Label>
                                    <Select
                                        value={editDialogForm.department}
                                        onValueChange={(val) => {
                                            setEditDialogField('department')(val);
                                        }}
                                    >
                                        <div className="flex gap-2 items-end">
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue placeholder="Select Department" />
                                            </SelectTrigger>
                                            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => openRelatedMasterAdd('department')} aria-label="Add department">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <SearchableSelectContent searchPlaceholder="Search departments...">
                                            {uniqueDepartments.map(dept => (
                                                <SelectItem key={dept} value={dept}>{dept}</SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>


                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Department Head</Label>
                                    <Select 
                                        value={editDialogForm.department_head} 
                                        onValueChange={(val) => {
                                            setEditDialogField('department_head')(val);
                                        }}
                                    >
                                        <div className="flex gap-2 items-end">
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue placeholder="Select Department Head" />
                                            </SelectTrigger>
                                            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => openRelatedMasterAdd('departmentHead')} aria-label="Add department head">
                                                <Plus className="h-4 w-4" />
                                            </Button>
                                        </div>
                                        <SearchableSelectContent searchPlaceholder="Search heads...">
                                            {uniqueHeads.map(head => (
                                                <SelectItem key={head} value={head}>{head}</SelectItem>
                                            ))}
                                        </SearchableSelectContent>
                                    </Select>
                                </div>

                                {(() => {
                                    const base = editStockBase;
                                    const r2 = (n: number) => Math.round(n * 100) / 100;
                                    const typed = parseFloat(editDialogForm.stockIn);
                                    const typedNum = isNaN(typed) ? 0 : typed;
                                    const issued = base ? base.storeOut + base.loanOut : 0;
                                    const stockNow = base ? r2(base.purchaseQuantity + base.stockIn - issued) : null;
                                    const stockAfter = base ? r2(base.purchaseQuantity + typedNum - issued) : null;
                                    const changed = !!base && typedNum !== base.stockIn;
                                    const qty = parseFloat(addStockQty);
                                    return (
                                        <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
                                            <Field
                                                label="Total Stock In (replaces the saved value)"
                                                id="edit_stockIn"
                                                type="number"
                                                value={editDialogForm.stockIn}
                                                onChange={setEditDialogField('stockIn')}
                                                placeholder="Total Stock In"
                                            />
                                            <p className="text-xs text-muted-foreground">
                                                This box is the <b>total</b>, not an addition. To add new stock, use <b>Add Stock In (+)</b> below.
                                                {base && <> Saved Stock In: <b>{base.stockIn}</b>.</>}
                                            </p>
                                            {base && (
                                                <div className={`rounded-md px-3 py-2 text-sm ${stockAfter !== null && stockAfter < 0 ? 'bg-red-50 text-red-700' : changed ? 'bg-amber-50 text-amber-800' : 'bg-background text-foreground'}`}>
                                                    Stock: <b>{stockNow}</b>{changed && <> → <b>{stockAfter}</b> after Save</>}
                                                    <span className="text-xs text-muted-foreground"> ({base.purchaseQuantity} purchased + {changed ? typedNum : base.stockIn} stock in − {issued} issued)</span>
                                                </div>
                                            )}
                                            <div className="flex flex-col gap-1.5">
                                                <Label htmlFor="edit_addStockIn" className="text-sm font-medium">Add Stock In (+)</Label>
                                                <div className="flex gap-2">
                                                    <Input
                                                        id="edit_addStockIn"
                                                        type="number"
                                                        min="0"
                                                        value={addStockQty}
                                                        onChange={(e) => setAddStockQty(e.target.value)}
                                                        placeholder="Quantity to ADD (e.g. 300)"
                                                        className="h-10"
                                                        disabled={changed || addingStockIn}
                                                    />
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        className="h-10 shrink-0"
                                                        disabled={changed || addingStockIn || !(qty > 0) || editingId == null}
                                                        onClick={async () => {
                                                            if (!base || editingId == null || !(qty > 0)) return;
                                                            setAddingStockIn(true);
                                                            try {
                                                                await addStockInApi(editingId, qty, 'Added from Master edit');
                                                                const next = r2(base.stockIn + qty);
                                                                setEditStockBase({ ...base, stockIn: next });
                                                                setEditDialogForm(prev => ({ ...prev, stockIn: String(next) }));
                                                                setAddStockQty('');
                                                                toast.success(`Added ${qty}. Stock is now ${r2(base.purchaseQuantity + next - issued)}`);
                                                                fetchData();
                                                            } catch (err: any) {
                                                                toast.error(err?.message || 'Failed to add Stock In');
                                                            } finally {
                                                                setAddingStockIn(false);
                                                            }
                                                        }}
                                                    >
                                                        {addingStockIn ? 'Adding…' : 'Add'}
                                                    </Button>
                                                </div>
                                                {changed && <p className="text-xs text-amber-700">Save or reset the Total Stock In box first. Add works on the saved value.</p>}
                                            </div>
                                        </div>
                                    );
                                })()}

                                <Field
                                    label="Minimum Stock"
                                    id="edit_minStock"
                                    type="number"
                                    value={editDialogForm.minStock}
                                    onChange={setEditDialogField('minStock')}
                                    placeholder="Alert when stock goes below (e.g. 5)"
                                />

                                <div className="pt-4 flex gap-2">
                                    <Button
                                        onClick={handleSaveEditFromDialog}
                                        disabled={submitting}
                                        className="flex-1 h-11"
                                    >
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving…' : 'Save Changes'}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    ) : editDialogType === 'vendor' ? (
                        <div className="flex-1 overflow-y-auto space-y-4 py-4 pr-1">
                            <div className="space-y-4">
                                <Field
                                    label="Vendor Name"
                                    id="edit_vendor_name"
                                    value={editDialogForm.vendor_name}
                                    onChange={setEditDialogField('vendor_name')}
                                    required
                                />
                                <Field
                                    label="Vendor GSTIN"
                                    id="edit_vendor_gstin"
                                    value={editDialogForm.vendor_gstin}
                                    onChange={setEditDialogField('vendor_gstin')}
                                    placeholder="e.g. 09AAAAA0000A1ZZ"
                                />
                                <Field
                                    label="Vendor Email"
                                    id="edit_vendor_email"
                                    type="email"
                                    value={editDialogForm.vendor_email}
                                    onChange={setEditDialogField('vendor_email')}
                                />
                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Payment Term</Label>
                                    <div className="flex gap-2 items-end">
                                        <div className="flex-1">
                                            <Select
                                                value={editDialogForm.payment_term}
                                                onValueChange={setEditDialogField('payment_term')}
                                            >
                                                <SelectTrigger className="w-full h-10">
                                                    <SelectValue placeholder="Select payment term" />
                                                </SelectTrigger>
                                                <SearchableSelectContent searchPlaceholder="Search payment terms...">
                                                    {uniquePaymentTerms.map((t) => (
                                                        <SelectItem key={t} value={t}>{t}</SelectItem>
                                                    ))}
                                                </SearchableSelectContent>
                                            </Select>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            className="h-10 w-10 shrink-0"
                                            onClick={() => setEditIsAddingPaymentTerm(!editIsAddingPaymentTerm)}
                                        >
                                            <Plus className="h-4 w-4" />
                                        </Button>
                                    </div>
                                    {editIsAddingPaymentTerm && (
                                        <div className="flex gap-2 mt-2 p-3 bg-muted/30 rounded-lg border border-dashed border-primary/30">
                                            <Input
                                                placeholder="New payment term..."
                                                value={editNewPaymentTermName}
                                                onChange={(e) => setEditNewPaymentTermName(e.target.value)}
                                                className="h-9"
                                                autoFocus
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        const t = editNewPaymentTermName.trim();
                                                        if (t) {
                                                            setEditDialogField('payment_term')(t);
                                                            setEditNewPaymentTermName('');
                                                            setEditIsAddingPaymentTerm(false);
                                                        }
                                                    }
                                                }}
                                            />
                                            <Button
                                                type="button"
                                                size="sm"
                                                disabled={!editNewPaymentTermName.trim()}
                                                className="h-9 shrink-0"
                                                onClick={() => {
                                                    const t = editNewPaymentTermName.trim();
                                                    if (t) {
                                                        setEditDialogField('payment_term')(t);
                                                        setEditNewPaymentTermName('');
                                                        setEditIsAddingPaymentTerm(false);
                                                    }
                                                }}
                                            >
                                                Add
                                            </Button>
                                        </div>
                                    )}
                                </div>
                                <Field
                                    label="Vendor Address"
                                    id="edit_vendor_address"
                                    value={editDialogForm.vendor_address}
                                    onChange={setEditDialogField('vendor_address')}
                                    textarea
                                />
                                <div className="grid grid-cols-2 gap-4">
                                    <Field
                                        label="Contact Person"
                                        id="edit_contact_person"
                                        value={editDialogForm.contact_person}
                                        onChange={setEditDialogField('contact_person')}
                                    />
                                    <Field
                                        label="Mobile"
                                        id="edit_mobile"
                                        type="number"
                                        value={editDialogForm.mobile}
                                        onChange={setEditDialogField('mobile')}
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <Field
                                        label="PAN Number"
                                        id="edit_pan_number"
                                        value={editDialogForm.pan_number}
                                        onChange={setEditDialogField('pan_number')}
                                    />
                                    <Field
                                        label="State"
                                        id="edit_state"
                                        value={editDialogForm.state}
                                        onChange={setEditDialogField('state')}
                                    />
                                </div>
                                <Field
                                    label="PIN Code"
                                    id="edit_pin_code"
                                    type="number"
                                    value={editDialogForm.pin_code}
                                    onChange={setEditDialogField('pin_code')}
                                />
                                <div className="flex flex-col gap-1.5">
                                    <Label className="text-sm font-medium">Status</Label>
                                    <Select
                                        value={editDialogForm.isActive}
                                        onValueChange={setEditDialogField('isActive')}
                                    >
                                        <SelectTrigger className="w-full h-10">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="true">Active</SelectItem>
                                            <SelectItem value="false">Inactive</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="pt-4 flex gap-2">
                                    <Button
                                        onClick={handleSaveEditFromDialog}
                                        disabled={submitting}
                                        className="flex-1 h-11"
                                    >
                                        {submitting && <Loader size={16} color="white" className="mr-2" />}
                                        {submitting ? 'Saving…' : 'Save Changes'}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    ) : (
                            <div className="flex-1 overflow-y-auto space-y-4 py-4 pr-1">
                                <div className="space-y-4">
                                    <Field label="Firm Name" id="edit_firm_name" value={editDialogForm.firm_name} onChange={setEditDialogField('firm_name')} required />
                                    <Field label="Alias (used in PO Number)" id="edit_firm_alias" value={editDialogForm.alias} onChange={setEditDialogField('alias')} placeholder="e.g. SSESPL" />
                                    <Field label="GSTIN" id="edit_firm_gstin" value={editDialogForm.firm_gstin} onChange={setEditDialogField('firm_gstin')} />
                                    <Field label="PAN Number" id="edit_pan_number" value={editDialogForm.pan_number} onChange={setEditDialogField('pan_number')} />
                                    <Field label="Contact Person" id="edit_contact_person" value={editDialogForm.contact_person} onChange={setEditDialogField('contact_person')} />
                                    <Field label="Mobile" id="edit_mobile" value={editDialogForm.mobile} onChange={setEditDialogField('mobile')} />
                                    <Field label="Email" id="edit_firm_email" value={editDialogForm.firm_email} onChange={setEditDialogField('firm_email')} />
                                    <Field label="Address" id="edit_firm_address" value={editDialogForm.firm_address} onChange={setEditDialogField('firm_address')} textarea />
                                    <div className="grid grid-cols-2 gap-4">
                                        <Field label="State" id="edit_state" value={editDialogForm.state} onChange={setEditDialogField('state')} />
                                        <Field label="Pin Code" id="edit_pin_code" value={editDialogForm.pin_code} onChange={setEditDialogField('pin_code')} />
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <Label className="text-sm font-medium">Status</Label>
                                        <Select value={editDialogForm.isActive} onValueChange={setEditDialogField('isActive')}>
                                            <SelectTrigger className="w-full h-10">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="true">Active</SelectItem>
                                                <SelectItem value="false">Inactive</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="pt-4 flex gap-2">
                                        <Button
                                            onClick={handleSaveEditFromDialog}
                                            disabled={submitting}
                                            className="flex-1 h-11"
                                        >
                                            {submitting && <Loader size={16} color="white" className="mr-2" />}
                                            {submitting ? 'Saving…' : 'Save Changes'}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
