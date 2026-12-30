
import { PRIORITIES } from '../element/PriorityBadge';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useFieldArray } from 'react-hook-form';
import { toast } from 'sonner';
import { Form, FormField, FormItem, FormLabel, FormControl, FormMessage } from '@/components/ui/form';
import { cn, isWeightUom } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
    Select,
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectItem,
    SelectGroup,
    SelectLabel,
} from '@/components/ui/select';
import { SearchableSelectContent } from '../element/SearchableSelectContent';
import Clearable from '../element/Clearable';
import { ALL_FIRMS, useFirm } from '@/context/FirmContext';
import { ClipLoader as Loader } from 'react-spinners';
import { ClipboardList, Trash, Search, FileDown } from 'lucide-react';
import { uploadFile, fetchStockSummary } from '@/lib/fetchers';
import type { IndentSheet } from '@/types';
import { useSheets } from '@/context/SheetsContext';
import { fetchIndentMasterData, postToSheet, fetchFromSupabasePaginated, fetchUOMs, fetchProductCategories, fetchProductSubCategories, fetchIndenters, fetchContractors, reserveIndentNumber, peekNextIndentNumber } from '@/lib/fetchers';
import { useAuth } from '@/context/AuthContext';
import Heading from '../element/Heading';
import FirmStockNote from '../element/FirmStockNote';
import IndentPdf from '../element/IndentPdf';
import { pdf } from '@react-pdf/renderer';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import UomText from '../element/UomText';
import { smartMatch } from '@/lib/smartSearch';




type UOMConversionRow = {
    conversion_id: number;
    conversionToBase: string | number;
    alternateUom?: {
        uom_id: number;
        uom_name: string;
    };
};

type UOMRow = {
    uom_id: number;
    uom_name: string;
    isActive?: boolean;
    baseConversions?: UOMConversionRow[];
};

export default () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const today = new Date().toISOString().split('T')[0];

    const { indentSheet: sheet, updateIndentSheet, inventorySheet, updateInventorySheet, receivedSheet, poMasterSheet } = useSheets();
    const [indentSheet, setIndentSheet] = useState<IndentSheet[]>([]);
    const [master, setMaster] = useState<any>(null);
    const [users, setUsers] = useState<{ id: number; name: string; username: string }[]>([]);
    const [contractors, setContractors] = useState<{ id: number; name: string; isActive?: boolean }[]>([]);

    useEffect(() => {
        fetchContractors().then((rows: any[]) => setContractors((rows || []).filter((c) => c.isActive !== false)));
    }, []);
    const [searchTerm, setSearchTerm] = useState('');
    const [searchTermDepartmentHead, setSearchTermDepartmentHead] = useState('');
    const [searchTermProductName, setSearchTermProductName] = useState('');
    const [productGroupFilters, setProductGroupFilters] = useState<(number | null)[]>([null]);
    const [uoms, setUoms] = useState<UOMRow[]>([]);
    const [productCategories, setProductCategories] = useState<{ product_category_id: number; product_category_name: string; isActive?: boolean; specifications?: { id: number; name: string }[]; productSubCategories?: { product_sub_category_id: number; product_sub_category_name: string; isActive: boolean }[] }[]>([]);
    const [productSubCategoriesData, setProductSubCategoriesData] = useState<{ product_sub_category_id: number; product_sub_category_name: string; isActive?: boolean; specifications?: { id: number; name: string }[] }[]>([]);
    const [exportingPdf, setExportingPdf] = useState(false);

    const refreshMaster = async () => {
        const data = await fetchIndentMasterData();
        setMaster(data);
    };

    useEffect(() => {
        setIndentSheet(sheet);
    }, [sheet]);

    useEffect(() => {
        fetchIndentMasterData().then(setMaster);
        fetchUOMs().then((data) => setUoms(data.filter((u) => u.isActive !== false)));
        fetchProductCategories().then((data) => setProductCategories(data.filter((c) => c.isActive !== false)));
        fetchProductSubCategories().then((data) => setProductSubCategoriesData(data.filter((s) => s.isActive !== false)));
        updateInventorySheet(true); // silent refresh so stock check uses latest data
    }, []);

    useEffect(() => {
        fetchIndenters().then(setUsers);
    }, []);

    const schema = z.object({
        firm: z.string().nonempty('Select a firm'),
        indenterName: z.string().nonempty(),
        indenterUserId: z.coerce.number().optional(),
        priority: z.enum(['Normal', 'Urgent', 'Very Urgent']).default('Normal'),
        indentType: z.enum(['Purchase', 'Store Out', 'Store Out Return', 'Loan Out', 'Loan Out Return', 'Contractor Loan Out', 'Contractor Loan In', 'Employee Loan Tracker'], { required_error: 'Select a status' }),
        validityDate: z.string().optional(),
        coolOffPeriod: z.string().optional(),
        contractorName: z.string().optional(),
        products: z
            .array(
                z.object({
                    department: z.string().nonempty(),
                    departmentHead: z.string().nonempty(),
                    productName: z.string().nonempty(),
                    make: z.string().optional(),
                    quantity: z.coerce.number().gt(0, 'Must be greater than 0'),
                    uom: z.string().nonempty(),
                    orderedWeight: z.coerce.number().min(0, 'Cannot be negative').optional(),
                    areaOfUse: z.string().nonempty(),
                    productCategory: z.string().nonempty('Product category is required'),
                    productSubCategory: z.string().optional(),
                    attachment: z.instanceof(File).optional(),
                    specifications: z.string().optional(),
                })
            )
            .min(1, 'At least one product is required'),
    });

    const form = useForm({
        resolver: zodResolver(schema),
        defaultValues: {
            firm: '',
            indenterName: (user as any)?.name || '',
            indenterUserId: (user as any)?.id,
            indentType: '' as any,
            priority: 'Normal',
            validityDate: '',
            coolOffPeriod: '',
            contractorName: '',
            products: [
                {
                    attachment: undefined,
                    uom: '',
                    productName: '',
                    make: '',
                    productCategory: '',
                    productSubCategory: '',
                    specifications: '',
                    quantity: 1,
                    orderedWeight: undefined,
                    areaOfUse: '',
                    departmentHead: '',
                    department: '',
                },
            ],
        },
    });

    const products = form.watch('products');
    const indentType = form.watch('indentType');
    const selectedIndentFirm = form.watch('firm');
    // A firm picked in the sidebar fills the Firm box and locks it; "All Firms" leaves it free.
    const { selectedFirm } = useFirm();
    const lockedFirm = selectedFirm && selectedFirm !== ALL_FIRMS ? selectedFirm : null;
    useEffect(() => {
        // Also refills it after the form is reset on submit.
        if (lockedFirm && selectedIndentFirm !== lockedFirm) form.setValue('firm', lockedFirm);
    }, [lockedFirm, selectedIndentFirm, form]);
    // Types that take stock out of the store. Returns bring it back, so they have no stock limit.
    const takesStock = ['Store Out', 'Loan Out', 'Contractor Loan Out'].includes(indentType);
    // Kg weight is tracked alongside count units (PCS, BAG...) for stock-moving indent types.
    const showsWeight = (type: string, uom: string) =>
        ['Purchase', 'Store Out', 'Store Out Return'].includes(type) && !!uom && !isWeightUom(uom);
    const { fields, append: _append, remove: _remove } = useFieldArray({
        control: form.control,
        name: 'products',
    });

    const append = (data: any) => {
        // shouldFocus:false — the default focus jump to the new row's first field was
        // yanking the scroll position; scroll to the new card explicitly instead.
        const newIndex = fields.length;
        _append(data, { shouldFocus: false });
        setProductGroupFilters(prev => [...prev, null]);
        setTimeout(() => {
            document.getElementById(`indent-product-${newIndex}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 50);
    };
    const remove = (index: number) => {
        _remove(index);
        setProductGroupFilters(prev => prev.filter((_, i) => i !== index));
    };

    const normalizeLookupValue = (value?: string | null) => value?.toLowerCase().trim() || '';

    const getUOMOptionsForProduct = (
        itemName: string,
        departmentHead: string,
        facets?: { category?: string; subCategory?: string }
    ) => {
        const hasSubCategoryFacet = facets?.subCategory && facets.subCategory !== '__none__';
        if (!itemName && !facets?.category && !hasSubCategoryFacet) return uoms;

        const allowedUOMNames = [
            ...new Set(
                (inventorySheet || [])
                    .filter((item: any) =>
                        (!itemName || normalizeLookupValue(item.itemName) === normalizeLookupValue(itemName)) &&
                        (!departmentHead || normalizeLookupValue(item.departmentHead) === normalizeLookupValue(departmentHead)) &&
                        (!facets?.category || normalizeLookupValue(item.itemCategoryName) === normalizeLookupValue(facets.category)) &&
                        (!hasSubCategoryFacet || normalizeLookupValue(item.productSubCategoryName) === normalizeLookupValue(facets!.subCategory!)) &&
                        item.uom &&
                        item.uom !== '-'
                    )
                    .map((item: any) => item.uom.trim())
            ),
        ];

        if (allowedUOMNames.length === 0) return uoms;

        const allowedSet = new Set(allowedUOMNames.map(normalizeLookupValue));
        const options = new Map<string, UOMRow>();

        uoms
            .filter((uom) => allowedSet.has(normalizeLookupValue(uom.uom_name)))
            .forEach((uom) => {
                options.set(normalizeLookupValue(uom.uom_name), uom);

                (uom.baseConversions || [])
                    .filter((conversion) => conversion.alternateUom?.uom_name)
                    .forEach((conversion) => {
                        const alternateName = conversion.alternateUom!.uom_name;
                        options.set(normalizeLookupValue(alternateName), {
                            uom_id: conversion.alternateUom!.uom_id,
                            uom_name: alternateName,
                        });
                    });
            });

        allowedUOMNames
            .filter((name) => !options.has(normalizeLookupValue(name)))
            .forEach((name, i) => {
                options.set(normalizeLookupValue(name), { uom_id: -i - 1, uom_name: name });
            });

        return Array.from(options.values());
    };

    // Inventory rows double as the source of truth for which category / sub category /
    // uom combinations actually belong together for a given product — used to cross-filter
    // and autofill Product Name, Product Category, Product Sub Category and UOM against each other.
    const filterProductCombos = (facets: {
        itemName?: string;
        itemCategoryName?: string;
        productSubCategoryName?: string;
        uom?: string;
        departmentHead?: string;
    }) => {
        const hasSubCategoryFacet = facets.productSubCategoryName && facets.productSubCategoryName !== '__none__';
        return ((inventorySheet || []) as any[]).filter((c) =>
            (!facets.itemName || normalizeLookupValue(c.itemName) === normalizeLookupValue(facets.itemName)) &&
            (!facets.itemCategoryName || normalizeLookupValue(c.itemCategoryName) === normalizeLookupValue(facets.itemCategoryName)) &&
            (!hasSubCategoryFacet || normalizeLookupValue(c.productSubCategoryName) === normalizeLookupValue(facets.productSubCategoryName!)) &&
            (!facets.uom || normalizeLookupValue(c.uom) === normalizeLookupValue(facets.uom)) &&
            (!facets.departmentHead || !c.departmentHead || normalizeLookupValue(c.departmentHead) === normalizeLookupValue(facets.departmentHead))
        );
    };

    const uniqueComboValues = (rows: any[], key: 'itemName' | 'itemCategoryName' | 'productSubCategoryName' | 'uom') =>
        Array.from(new Set(rows.map((r) => r[key]).filter((v) => v && v !== '-'))) as string[];

    type ProductFacetField = 'productName' | 'productCategory' | 'productSubCategory' | 'uom';
    const FACET_FIELDS: { formField: ProductFacetField; comboKey: 'itemName' | 'itemCategoryName' | 'productSubCategoryName' | 'uom' }[] = [
        { formField: 'productName', comboKey: 'itemName' },
        { formField: 'productCategory', comboKey: 'itemCategoryName' },
        { formField: 'productSubCategory', comboKey: 'productSubCategoryName' },
        { formField: 'uom', comboKey: 'uom' },
    ];

    // Reconciles Product Name / Product Category / Product Sub Category / UOM against each
    // other whenever any one of them changes: fields with exactly one remaining valid value
    // get auto-filled, fields whose current value is no longer valid get cleared, and fields
    // with multiple remaining valid values are left for the dropdown to narrow (see render).
    const reconcileProductFacets = (index: number, changedFormField: ProductFacetField, newValue: string) => {
        const current: Record<ProductFacetField, string> = {
            productName: form.getValues(`products.${index}.productName` as any) || '',
            productCategory: form.getValues(`products.${index}.productCategory` as any) || '',
            productSubCategory: form.getValues(`products.${index}.productSubCategory` as any) || '',
            uom: form.getValues(`products.${index}.uom` as any) || '',
        };
        current[changedFormField] = newValue;

        // Products with no Inventory record at all can't be cross-referenced — leave the rest alone.
        if (current.productName && !((inventorySheet || []) as any[]).some((c) => normalizeLookupValue(c.itemName) === normalizeLookupValue(current.productName))) {
            return;
        }

        FACET_FIELDS.forEach(({ formField, comboKey }) => {
            if (formField === changedFormField) return;

            // Department/Department Head are intentionally NOT a facet here — they're
            // free-choice fields independent of product/category/subCategory/uom.
            const facets: Record<string, string> = {};
            FACET_FIELDS.forEach((f) => {
                if (f.formField === formField) return;
                const val = current[f.formField];
                if (val) facets[f.comboKey] = val;
            });

            const candidates = uniqueComboValues(filterProductCombos(facets), comboKey);
            const curVal = current[formField];

            if (curVal && curVal !== '__none__') {
                const stillValid = candidates.length === 0 || candidates.some((v) => normalizeLookupValue(v) === normalizeLookupValue(curVal));
                if (!stillValid) {
                    form.setValue(`products.${index}.${formField}` as any, '');
                    current[formField] = '';
                    if (formField === 'productCategory') {
                        form.setValue(`products.${index}.productSubCategory` as any, '');
                        current.productSubCategory = '';
                    }
                }
            } else if (!curVal && candidates.length === 1) {
                form.setValue(`products.${index}.${formField}` as any, candidates[0]);
                current[formField] = candidates[0];
            }
        });
    };

    useEffect(() => {
        products.forEach((product, index) => {
            const productName = product?.productName || '';
            const currentUOM = product?.uom || '';

            if (!productName) {
                if (currentUOM) form.setValue(`products.${index}.uom` as any, '');
                return;
            }

            const departmentHead = product?.departmentHead || '';
            const uomOptions = getUOMOptionsForProduct(productName, departmentHead);
            const hasCurrentUOM = uomOptions.some(
                (uom) => normalizeLookupValue(uom.uom_name) === normalizeLookupValue(currentUOM)
            );

            if (!hasCurrentUOM) {
                const defaultUOM = master?.uomLookup?.[departmentHead]?.[productName] || uomOptions[0]?.uom_name || '';
                form.setValue(`products.${index}.uom` as any, defaultUOM);
            }
        });
    }, [products, master, uoms, inventorySheet, form]);

    const getLastPurchaseInfo = (itemName: string, departmentHead: string) => {
        if (!itemName || !receivedSheet) return null;
        const latest = [...receivedSheet]
            .filter(r => 
                (r.product || '').toLowerCase().trim() === itemName.toLowerCase().trim() &&
                ((r as any).indent?.departmentHead || '').toLowerCase().trim() === (departmentHead || '').toLowerCase().trim()
            )
            .sort((a, b) => {
                const dateA = new Date((a as any).createdAt || a.timestamp || 0).getTime();
                const dateB = new Date((b as any).createdAt || b.timestamp || 0).getTime();
                return dateB - dateA;
            })[0];

        if (!latest) return null;

        const po = poMasterSheet?.find(p => 
            (((p as any).poNumber === latest.poNumber) || ((p as any).po_number === latest.poNumber)) &&
            (p.product || '').toLowerCase().trim() === itemName.toLowerCase().trim()
        );
        
        const rate = (po as any)?.rate || 'N/A';
        const rawDate = (latest as any).createdAt || latest.timestamp;
        const date = rawDate ? new Date(rawDate).toLocaleDateString() : 'N/A';

        return {
            qty: latest.receivedQuantity,
            uom: (latest as any).uom || 'Qty',
            rate,
            date,
            vendor: latest.vendor || null
        };
    };

    // Automatic Indent Type switching removed per user request to allow manual control.
    // Stock validation is still performed in onSubmit and on the Backend.

    // Sync Department, Department Head, Area of Use from product[0] to all subsequent products
    useEffect(() => {
        const subscription = form.watch((value, { name }) => {
            if (
                name === 'products.0.department' ||
                name === 'products.0.departmentHead' ||
                name === 'products.0.areaOfUse'
            ) {
                const first = value.products?.[0];
                if (!first) return;
                const total = value.products?.length || 0;
                for (let i = 1; i < total; i++) {
                    form.setValue(`products.${i}.department` as any, first.department || '');
                    form.setValue(`products.${i}.departmentHead` as any, first.departmentHead || '');
                    form.setValue(`products.${i}.areaOfUse` as any, first.areaOfUse || '');
                }
            }
        });
        return () => subscription.unsubscribe();
    }, [form]);

    // Auto-fill UOM when productName changes
    useEffect(() => {
        const subscription = form.watch(async (value, { name }) => {
            // Trigger check if productName, indentType, or cool-off period changes.
            const isLoanTypeChange = name === 'indentType' && value.indentType === 'Loan Out';
            const isCoolOffChange = name === 'coolOffPeriod' && value.indentType === 'Loan Out';
            const isProductChange = name?.endsWith('.productName');

            if (value.indentType === 'Loan Out' && (isProductChange || isLoanTypeChange || isCoolOffChange)) {
                const checkProduct = async (pn: string) => {
                    const targetUserId = value.indenterUserId || (user as any)?.id;
                    if (!pn || !targetUserId) return;
                    try {
                        const url = `${import.meta.env.VITE_API_BASE_URL}/loans/check-eligibility?userId=${targetUserId}&productName=${encodeURIComponent(pn)}`;
                        const stored = localStorage.getItem('auth');
                        const token = stored ? JSON.parse(stored).token : '';
                        
                        const response = await fetch(url, {
                            headers: { 'Authorization': `Bearer ${token}`, ...(localStorage.getItem('dashboardFirm') && localStorage.getItem('dashboardFirm') !== '__all__' ? { 'X-Firm': localStorage.getItem('dashboardFirm') as string } : {}) }
                        });
                        const data = await response.json();
                        
                        if (data && data.eligible === false) {
                            toast.warning('Loan cool-off period active', {
                                description: data.message,
                                duration: 15000,
                            });
                        }
                    } catch (err) {
                        console.error('Error checking loan eligibility:', err);
                    }
                };

                if (isProductChange) {
                    const parts = name.split('.');
                    const index = parseInt(parts[1]);
                    const pn = value.products?.[index]?.productName;
                    if (pn) await checkProduct(pn);
                } else if (isLoanTypeChange) {
                    // Check all products
                    for (const p of (value.products || [])) {
                        if (p.productName) await checkProduct(p.productName);
                    }
                }
            }

            if (name?.endsWith('.productName')) {
                const parts = name.split('.');
                const index = parseInt(parts[1]);
                if (!isNaN(index)) {
                    const dh = products[index]?.departmentHead;
                    const pn = products[index]?.productName;
                    if (dh && pn && master?.uomLookup) {
                        const uom = master.uomLookup[dh]?.[pn];
                        if (uom) {
                            form.setValue(`products.${index}.uom` as any, uom);
                        }
                    }
                }
            }
        });
        return () => subscription.unsubscribe();
    }, [form, master, user]);

    // Server-issued and unique per submission (see reserveIndentNumber).
    const getNextIndentNumber = () => reserveIndentNumber();

    async function handleExportPdf() {
        setExportingPdf(true);
        try {
            const values = form.getValues();
            const first = values.products?.[0];
            const indentNo = (await peekNextIndentNumber()) || 'SI-----';
            const now = new Date();
            const indentDate = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

            const blob = await pdf(
                <IndentPdf
                    division={master?.firmAliases?.[values.firm] || values.firm || ''}
                    departmentName={first?.department || ''}
                    indentNo={indentNo}
                    indentDate={indentDate}
                    indentType={values.indentType || ''}
                    siteToBeUsed={first?.areaOfUse || ''}
                    indenterName={values.indenterName || ''}
                    items={(values.products || []).map((p) => ({
                        particulars: p.productName || '',
                        quantity: p.quantity,
                        uom: p.uom || '',
                    }))}
                />
            ).toBlob();

            const url = URL.createObjectURL(blob);
            window.open(url, '_blank', 'noopener,noreferrer');
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (err) {
            console.error('Error generating indent PDF:', err);
            toast.error('Failed to generate PDF');
        } finally {
            setExportingPdf(false);
        }
    }

    async function onSubmit(data: z.infer<typeof schema>) {
        const isContractorType = ['Contractor Loan Out', 'Contractor Loan In'].includes(data.indentType);
        if (isContractorType && !data.contractorName) {
            toast.error('Select a contractor');
            return;
        }
        if (['Store Out', 'Loan Out', 'Contractor Loan Out'].includes(data.indentType)) {
            // Only the chosen firm's own + common stock counts.
            const wanted = new Map<string, { p: (typeof data.products)[number]; qty: number }>();
            data.products.filter(p => p.productName).forEach(p => {
                const key = `${p.productName}|${p.uom}`.toLowerCase();
                wanted.set(key, { p, qty: (wanted.get(key)?.qty || 0) + Number(p.quantity || 0) });
            });
            let shortProducts: { productName: string; available: number }[] = [];
            try {
                const checked = await Promise.all([...wanted.values()].map(async ({ p, qty }) => {
                    const stock = await fetchStockSummary({ item: p.productName, firm: data.firm, uom: p.uom, department: p.department, departmentHead: p.departmentHead });
                    return qty > stock.available ? { productName: p.productName, available: stock.available } : null;
                }));
                shortProducts = checked.filter((x): x is { productName: string; available: number } => !!x);
            } catch (error: any) {
                toast.error(error.message || 'Could not check stock');
                return;
            }

            if (shortProducts.length > 0) {
                const messages = shortProducts.map(p => `${p.productName} (Available in ${data.firm}: ${p.available})`);
                
                if (data.indentType === 'Loan Out' || data.indentType === 'Contractor Loan Out') {
                    toast.info('Item Not in Stock', {
                        description: `Items out of stock cannot be issued for ${data.indentType}: ${messages.join(', ')}.`,
                    });
                    return;
                } else if (data.indentType === 'Store Out') {
                    // Store Out with short stock is allowed: it goes to Approve Indent, where the store
                    // issues what is in stock and a Purchase indent is auto-created for the shortfall.
                    toast.info('Stock is short for some items', {
                        description: `${messages.join(', ')}. On approval, available stock will be issued and a Purchase indent will be created automatically for the remaining quantity.`,
                        duration: 6000,
                    });
                } else {
                    toast.info('Item Not in Store Stock', {
                        description: `${messages.join(', ')}. Since this item is not in stock, please change Indent Type to "Purchase" to place an order.`,
                        action: {
                            label: 'Change to Purchase',
                            onClick: () => form.setValue('indentType', 'Purchase'),
                        },
                        duration: 6000,
                    });
                    return;
                }
            }
        }
        try {
            const formatDate = (date: Date) => {
                const d = String(date.getDate()).padStart(2, '0');
                const m = String(date.getMonth() + 1).padStart(2, '0');
                const y = date.getFullYear();
                const h = String(date.getHours()).padStart(2, '0');
                const min = String(date.getMinutes()).padStart(2, '0');
                const s = String(date.getSeconds()).padStart(2, '0');
                return `${d}/${m}/${y} ${h}:${min}:${s}`;
            };

            const createdAt = new Date().toISOString();
            const plannedStr = formatDate(new Date()); 
            const rows: any[] = [];

            const currentIndentNumber = await getNextIndentNumber();

            for (let i = 0; i < data.products.length; i++) {
                const product = data.products[i];

                const row = {
                    createdAt: createdAt,
                    indentNumber: currentIndentNumber,
                    firm: data.firm,
                    indenterName: data.indenterName,
                    userId: data.indenterUserId || (user as any)?.id,
                    department: product.department,
                    areaOfUse: product.areaOfUse,
                    departmentHead: product.departmentHead,
                    productName: product.productName,
                    make: product.make?.trim() || null,
                    productCategory: product.productCategory || null,
                    productSubCategory: (product.productSubCategory && product.productSubCategory !== '__none__') ? product.productSubCategory : null,
                    quantity: product.quantity,
                    uom: product.uom,
                    // Only sent when entered, so indents still work against a backend without weight support.
                    ...(showsWeight(data.indentType, product.uom) && product.orderedWeight ? { orderedWeight: product.orderedWeight } : {}),
                    specifications: product.specifications || '',
                    indentType: data.indentType,
                    priority: data.priority || 'Normal',
                    validityDate: (['Store Out', 'Store Out Return', 'Loan Out', 'Loan Out Return'].includes(data.indentType)) ? (data.validityDate ? new Date(data.validityDate).toISOString() : null) : null,
                    ...(isContractorType && data.contractorName ? { contractorName: data.contractorName } : {}),
                    coolOffPeriod: data.indentType === 'Loan Out' && data.coolOffPeriod ? new Date(data.coolOffPeriod).toISOString() : null,
                    planned: plannedStr, 
                };

                if (product.attachment !== undefined) {
                    (row as any).attachment = await uploadFile(
                        product.attachment,
                        'indent_file',
                        'upload'
                    );
                }

                rows.push(row);
            }

            const result = await postToSheet(rows, 'insert', 'INDENT');

            if (!result.success) {
                const errMsg = typeof result.error === 'string'
                    ? result.error
                    : (result.error as any)?.message || 'API insertion failed';
                throw new Error(errMsg);
            }

            if (data.indentType === 'Store Out') {
                toast.success('Store Out indent created. It is now pending in Store Out / Approval.');
            } else if (data.indentType === 'Store Out Return') {
                toast.success('Store Out Return executed successfully! Stock restored.');
            } else if (data.indentType === 'Contractor Loan Out') {
                toast.success('Contractor Loan Out executed successfully! Stock deducted.');
            } else if (data.indentType === 'Contractor Loan In') {
                toast.success('Contractor Loan In executed successfully! Stock restored.');
            } else {
                toast.success('Indent created successfully');
            }
            updateIndentSheet(); 
            updateInventorySheet(); 

            setProductGroupFilters([null]);
            form.reset({
                firm: '',
                indenterName: (user as any)?.name || '',
                indenterUserId: (user as any)?.id,
                indentType: '' as any,
                priority: 'Normal',
                validityDate: '',
                coolOffPeriod: '',
                contractorName: '',
                products: [
                    {
                        attachment: undefined,
                        uom: '',
                        productName: '',
                        make: '',
                        productCategory: '',
                        productSubCategory: '',
                        specifications: '',
                        quantity: 1,
                        orderedWeight: undefined,
                        areaOfUse: '',
                        departmentHead: '',
                        department: '',
                    },
                ],
            });

        } catch (err: any) {
            console.error('Error while creating indent:', err);
            toast.error(err?.message || 'Error while creating indent! Please try again');
        }
    }

    function onError(e: any) {
        console.log(e);
        toast.error('Please fill all required fields');
    }

    // Every product name across every department head, so Product Name is never
    // limited by the selected department — same as Firm isn't limited by anything.
    const allProductNames: string[] = Array.from(
        new Set(Object.values(master?.groupHeadItems || {}).flat() as string[])
    );

    // Category ↔ Sub Category ↔ Specification are mutually linked: whichever of the
    // three is picked first narrows the other two. Before anything is picked, every
    // dropdown shows its full list.
    const findParentCategoryOfSubCategory = (subCategoryName: string) =>
        productCategories.find(c => (c.productSubCategories || []).some(s => s.product_sub_category_name === subCategoryName));

    return (
        <div>
            <Heading heading="Indent Form" subtext="Create new Indent">
                <ClipboardList size={50} className="text-primary" />
            </Heading>
            <div className="flex justify-end px-5 pt-4">
                <Button
                    type="button"
                    variant="outline"
                    onClick={handleExportPdf}
                    disabled={exportingPdf}
                >
                    {exportingPdf ? (
                        <Loader size={16} color="currentColor" aria-label="Loading Spinner" />
                    ) : (
                        <FileDown className="size-4" />
                    )}
                    Export PDF
                </Button>
            </div>
            <Form {...form}>
                <form noValidate onSubmit={form.handleSubmit(onSubmit, onError)} className="space-y-3 p-4 [&_input]:h-8 [&_input]:px-3 [&_input]:file:h-8 [&_input]:file:py-0 [&_button[role=combobox]]:!h-8 [&_.h-10]:h-8 [&_textarea]:min-h-8 [&_textarea]:py-1.5 [&_[data-slot=form-item]]:gap-1">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                        <FormField
                            control={form.control}
                            name="firm"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>
                                        Firm
                                        <span className="text-destructive">*</span>
                                    </FormLabel>
                                    <Clearable show={!!field.value && !lockedFirm} onClear={() => field.onChange('')}>
                                        <Select onValueChange={field.onChange} value={field.value} disabled={!!lockedFirm}>
                                            <FormControl>
                                                <SelectTrigger className="w-full">
                                                    <SelectValue placeholder="Select firm" />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SearchableSelectContent searchPlaceholder="Search firms...">
                                                {(master?.firms || [])
                                                    .map((firm: string, i: number) => (
                                                    <SelectItem key={i} value={firm}>
                                                        {master?.firmAliases?.[firm] || firm}
                                                    </SelectItem>
                                                ))}
                                            </SearchableSelectContent>
                                        </Select>
                                    </Clearable>
                                </FormItem>
                            )}
                        />

                            <FormField
                                control={form.control}
                                name="indenterUserId"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>
                                            Indenter Name
                                            <span className="text-destructive">*</span>
                                        </FormLabel>
                                        <Clearable show={!!field.value} onClear={() => { field.onChange(null); form.setValue('indenterName', ''); }}>
                                            <Select
                                                onValueChange={(value) => {
                                                    const selectedUser = users.find((u) => String(u.id) === value);
                                                    field.onChange(Number(value));
                                                    form.setValue('indenterName', selectedUser?.name || '', { shouldValidate: true });
                                                }}
                                                value={field.value ? String(field.value) : ''}
                                            >
                                                <FormControl>
                                                    <SelectTrigger className="w-full">
                                                        <SelectValue placeholder="Select indenter" />
                                                    </SelectTrigger>
                                                </FormControl>
                                                <SearchableSelectContent searchPlaceholder="Search indenters...">
                                                    {users.map((u) => (
                                                        <SelectItem key={u.id} value={String(u.id)}>
                                                            {u.name}
                                                        </SelectItem>
                                                    ))}
                                                </SearchableSelectContent>
                                            </Select>
                                        </Clearable>
                                    </FormItem>
                                )}
                            />

                        <FormField
                            control={form.control}
                            name="indentType"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>
                                        Indent Type
                                        <span className="text-destructive">*</span>
                                    </FormLabel>
                                    <Clearable show={!!field.value} onClear={() => field.onChange('')}>
                                        <Select
                                            onValueChange={(value) => {
                                                // "Employee Loan Tracker" isn't a real indent type — it's an entry
                                                // point into the separate Employee Loan Tracker flow (customer +
                                                // products, reusable/unusable returns). Redirect instead of selecting it.
                                                if (value === 'Employee Loan Tracker') {
                                                    navigate('/accessory-tracking/new');
                                                    return;
                                                }
                                                field.onChange(value);
                                            }}
                                            value={field.value}
                                        >
                                            <FormControl>
                                                <SelectTrigger className="w-full">
                                                    <SelectValue placeholder="Select type" />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent>
                                                <SelectItem value="Purchase">Purchase</SelectItem>
                                                <SelectItem value="Store Out">Store Out</SelectItem>
                                                <SelectItem value="Store Out Return">Store Out Return</SelectItem>
                                                <SelectItem value="Loan Out">Loan Out</SelectItem>
                                                <SelectItem value="Loan Out Return">Loan Out Return</SelectItem>
                                                <SelectItem value="Contractor Loan Out">Contractor Loan Out</SelectItem>
                                                <SelectItem value="Contractor Loan In">Contractor Loan In</SelectItem>
                                                <SelectItem value="Employee Loan Tracker">Employee Loan Tracker</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </Clearable>
                                </FormItem>
                            )}
                        />

                        <FormField
                            control={form.control}
                            name="priority"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>
                                        Priority
                                        <span className="text-destructive">*</span>
                                    </FormLabel>
                                    <Clearable show={field.value !== 'Normal'} onClear={() => field.onChange('Normal')}>
                                        <Select onValueChange={field.onChange} value={field.value}>
                                            <FormControl>
                                                <SelectTrigger className="w-full">
                                                    <SelectValue placeholder="Select priority" />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent>
                                                {PRIORITIES.map(p => (
                                                    <SelectItem key={p} value={p}>{p === 'Normal' ? 'NORMAL' : p === 'Urgent' ? 'URGENT' : 'VERY URGENT'}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </Clearable>
                                </FormItem>
                            )}
                        />

                        {(indentType === 'Contractor Loan Out' || indentType === 'Contractor Loan In') && (
                            <FormField
                                control={form.control}
                                name="contractorName"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>
                                            Contractor
                                            <span className="text-destructive">*</span>
                                        </FormLabel>
                                        <Clearable show={!!field.value} onClear={() => field.onChange('')}>
                                            <Select onValueChange={field.onChange} value={field.value || ''}>
                                                <FormControl>
                                                    <SelectTrigger className="w-full">
                                                        <SelectValue placeholder="Select contractor" />
                                                    </SelectTrigger>
                                                </FormControl>
                                                <SearchableSelectContent searchPlaceholder="Search contractors...">
                                                    {contractors.map((c) => (
                                                        <SelectItem key={c.id} value={c.name}>
                                                            {c.name}
                                                        </SelectItem>
                                                    ))}
                                                </SearchableSelectContent>
                                            </Select>
                                        </Clearable>
                                    </FormItem>
                                )}
                            />
                        )}



                    </div>

                    <div className="space-y-4">
                        <div className="flex justify-between items-center">
                            <h2 className="text-lg font-semibold">Products</h2>
                        </div>

                        {fields.map((field, index) => {

                            const departmentHead = products[index]?.departmentHead;
                            const selectedProductName = products[index]?.productName || '';
                            const selectedGroupId = productGroupFilters[index] ?? null;
                            const selectedCategoryName = products[index]?.productCategory || '';
                            const selectedCategory = productCategories.find(c => c.product_category_name === selectedCategoryName);
                            const selectedSubCategoryName = products[index]?.productSubCategory || '';

                            // Sub category options: the selected category's own list if one is picked; else every sub category.
                            const subCategoryOptions = (
                                selectedCategory
                                    ? (selectedCategory.productSubCategories || [])
                                    : productSubCategoriesData
                            ).filter(s => s.isActive !== false);

                            // Product Name is never limited by department — same as Firm isn't limited by anything.
                            const allProductOptions: string[] = allProductNames;

                            // Filter products by selected group
                            const productOptions = selectedGroupId != null && master?.groupToItems?.[selectedGroupId]
                                ? allProductOptions.filter(p => (master.groupToItems[selectedGroupId] as string[]).includes(p))
                                : allProductOptions;

                            // All groups from the product_group table (authoritative list)
                            const allGroups: { id: number; name: string }[] = master?.allProductGroups || [];

                            // If a product is selected, restrict to groups that product belongs to
                            const groupOptions: { id: number; name: string }[] =
                                selectedProductName && master?.itemToGroups?.[selectedProductName]?.length
                                    ? master.itemToGroups[selectedProductName] as { id: number; name: string }[]
                                    : allGroups;

                            // Product Name is narrowed by the picked category / sub category (from real Inventory
                            // combinations). Category, Sub Category and UOM are never narrowed by the product, so they
                            // can always be switched; switching clears whatever no longer belongs. UOM follows the product.
                            const comboProductNameCandidates = (selectedCategoryName || (selectedSubCategoryName && selectedSubCategoryName !== '__none__'))
                                ? new Set(uniqueComboValues(filterProductCombos({
                                    itemCategoryName: selectedCategoryName || undefined,
                                    productSubCategoryName: selectedSubCategoryName || undefined,
                                }), 'itemName').map(normalizeLookupValue))
                                : null;

                            // Category always lists every category so it can be switched at any time; picking a
                            // different one clears the product / sub category / UOM that don't belong to it.
                            const categoryOptionsFinal = productCategories;

                            // Sub Category lists the selected category's own sub categories (or all of them).
                            const subCategoryOptionsFinal = subCategoryOptions;

                            return (
                                <div
                                    key={field.id}
                                    id={`indent-product-${index}`}
                                    className="flex flex-col gap-4 border p-4 rounded-lg scroll-mt-4"
                                >
                                    <div className="flex justify-between">
                                        <h3 className="text-md font-semibold">
                                            Product {index + 1}
                                        </h3>
                                        <Button
                                            variant="destructive"
                                            type="button"
                                            onClick={() => fields.length > 1 && remove(index)}
                                            disabled={fields.length === 1}
                                        >
                                            <Trash />
                                        </Button>
                                    </div>
                                    <div className="grid gap-4">
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.department`}
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel>
                                                            Department
                                                            <span className="text-destructive">*</span>
                                                        </FormLabel>
                                                        {index === 0 ? (
                                                            <Clearable show={!!field.value} onClear={() => field.onChange('')}>
                                                                <Select
                                                                    onValueChange={(value) => {
                                                                        field.onChange(value);
                                                                        const dh = master?.departmentToGroupHead?.[value];
                                                                        if (dh) {
                                                                            form.setValue(`products.0.departmentHead` as any, dh);
                                                                        }
                                                                    }}
                                                                    value={field.value}
                                                                >
                                                                    <FormControl>
                                                                        <SelectTrigger className="w-full">
                                                                            <SelectValue placeholder="Select department" />
                                                                        </SelectTrigger>
                                                                    </FormControl>
                                                                    <SelectContent>
                                                                        <div className="flex items-center border-b px-3 pb-3">
                                                                            <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
                                                                            <input
                                                                                placeholder="Search departments..."
                                                                                value={searchTerm}
                                                                                onChange={(e) => setSearchTerm(e.target.value)}
                                                                                onKeyDown={(e) => e.stopPropagation()}
                                                                                className="flex h-10 w-full rounded-md border-0 bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
                                                                            />
                                                                        </div>
                                                                        <div className="max-h-[300px] overflow-y-auto">
                                                                            {master?.departments?.filter((dep: string) => smartMatch(dep, searchTerm)).map((dep: string, i: number) => (
                                                                                <SelectItem key={i} value={dep}>{dep}</SelectItem>
                                                                            ))}
                                                                        </div>
                                                                    </SelectContent>
                                                                </Select>
                                                            </Clearable>
                                                        ) : (
                                                            <div className="flex h-10 w-full items-center rounded-md border border-input bg-muted/50 px-3 text-sm text-muted-foreground cursor-not-allowed">
                                                                {products[0]?.department || '—'}
                                                            </div>
                                                        )}
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.departmentHead`}
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel>
                                                            Department Head
                                                            <span className="text-destructive">*</span>
                                                        </FormLabel>
                                                        {index === 0 ? (
                                                            <Clearable show={!!field.value} onClear={() => field.onChange('')}>
                                                                <Select
                                                                    onValueChange={(value) => {
                                                                        field.onChange(value);
                                                                        const dep = master?.groupHeadToDepartment?.[value];
                                                                        if (dep) {
                                                                            form.setValue(`products.0.department` as any, dep);
                                                                        }
                                                                    }}
                                                                    value={field.value}
                                                                >
                                                                    <FormControl>
                                                                        <SelectTrigger className="w-full">
                                                                            <SelectValue placeholder="Select head" />
                                                                        </SelectTrigger>
                                                                    </FormControl>
                                                                    <SelectContent>
                                                                        <div className="flex items-center border-b px-3 pb-3">
                                                                            <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
                                                                            <input
                                                                                placeholder="Search categories..."
                                                                                value={searchTermDepartmentHead}
                                                                                onChange={(e) => setSearchTermDepartmentHead(e.target.value)}
                                                                                onKeyDown={(e) => e.stopPropagation()}
                                                                                className="flex h-10 w-full rounded-md border-0 bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
                                                                            />
                                                                        </div>
                                                                        <div className="max-h-[300px] overflow-y-auto">
                                                                            {master?.createGroupHeads?.filter((dh: string) => smartMatch(dh, searchTermDepartmentHead)).map((dh: string, i: number) => (
                                                                                <SelectItem key={i} value={dh}>{dh}</SelectItem>
                                                                            ))}
                                                                        </div>
                                                                    </SelectContent>
                                                                </Select>
                                                            </Clearable>
                                                        ) : (
                                                            <div className="flex h-10 w-full items-center rounded-md border border-input bg-muted/50 px-3 text-sm text-muted-foreground cursor-not-allowed">
                                                                {products[0]?.departmentHead || '—'}
                                                            </div>
                                                        )}
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.areaOfUse`}
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel>
                                                            Area Of Use
                                                            <span className="text-destructive">*</span>
                                                        </FormLabel>
                                                        {index === 0 ? (
                                                            <Clearable type="input" show={!!field.value} onClear={() => field.onChange('')}>
                                                                <FormControl>
                                                                    <Input placeholder="Enter area of use" {...field} />
                                                                </FormControl>
                                                            </Clearable>
                                                        ) : (
                                                            <div className="flex h-10 w-full items-center rounded-md border border-input bg-muted/50 px-3 text-sm text-muted-foreground cursor-not-allowed">
                                                                {products[0]?.areaOfUse || '—'}
                                                            </div>
                                                        )}
                                                    </FormItem>
                                                )}
                                            />
                                            <FormItem>
                                                <FormLabel>Product Group</FormLabel>
                                                <Clearable show={selectedGroupId != null} onClear={() => setProductGroupFilters(prev => { const next = [...prev]; next[index] = null; return next; })}>
                                                    <Select
                                                        value={selectedGroupId != null ? String(selectedGroupId) : ''}
                                                        onValueChange={(val) => {
                                                            const newId = Number(val);
                                                            setProductGroupFilters(prev => {
                                                                const next = [...prev];
                                                                next[index] = newId;
                                                                return next;
                                                            });
                                                            // If selected product is no longer in this group, clear it
                                                            if (newId != null && selectedProductName) {
                                                                const itemsInGroup = master?.groupToItems?.[newId] as string[] | undefined;
                                                                if (itemsInGroup && !itemsInGroup.includes(selectedProductName)) {
                                                                    form.setValue(`products.${index}.productName` as any, '');
                                                                    form.setValue(`products.${index}.uom` as any, '');
                                                                }
                                                            }
                                                        }}
                                                    >
                                                        <SelectTrigger className="w-full">
                                                            <SelectValue placeholder="Filter by group (optional)" />
                                                        </SelectTrigger>
                                                        <SearchableSelectContent searchPlaceholder="Search groups...">
                                                            {groupOptions.map(g => (
                                                                <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>
                                                            ))}
                                                        </SearchableSelectContent>
                                                    </Select>
                                                </Clearable>
                                            </FormItem>

                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.productCategory`}
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel>Product Category <span className="text-red-500">*</span></FormLabel>
                                                        <Clearable show={!!field.value} onClear={() => field.onChange('')}>
                                                            <Select
                                                                onValueChange={(val) => {
                                                                    field.onChange(val);
                                                                    // Structural check: sub category must belong to this category's own hierarchy.
                                                                    const currentSub = form.getValues(`products.${index}.productSubCategory` as any);
                                                                    if (currentSub && currentSub !== '__none__') {
                                                                        const parent = findParentCategoryOfSubCategory(currentSub);
                                                                        if (parent && parent.product_category_name !== val) {
                                                                            form.setValue(`products.${index}.productSubCategory` as any, '');
                                                                        }
                                                                    }
                                                                    // Product (and its UOM / specification) must belong to the new category.
                                                                    const currentProduct = form.getValues(`products.${index}.productName` as any);
                                                                    if (currentProduct) {
                                                                        const productCategoryNames = uniqueComboValues(filterProductCombos({ itemName: currentProduct }), 'itemCategoryName').map(normalizeLookupValue);
                                                                        if (productCategoryNames.length > 0 && !productCategoryNames.includes(normalizeLookupValue(val))) {
                                                                            form.setValue(`products.${index}.productName` as any, '');
                                                                            form.setValue(`products.${index}.uom` as any, '');
                                                                            form.setValue(`products.${index}.specifications` as any, '');
                                                                        }
                                                                    }
                                                                    reconcileProductFacets(index, 'productCategory', val);
                                                                }}
                                                                value={field.value}
                                                            >
                                                                <FormControl>
                                                                    <SelectTrigger className="w-full">
                                                                        <SelectValue placeholder="Select category" />
                                                                    </SelectTrigger>
                                                                </FormControl>
                                                                <SearchableSelectContent searchPlaceholder="Search categories...">
                                                                    {categoryOptionsFinal.map((c) => (
                                                                        <SelectItem
                                                                            key={c.product_category_id}
                                                                            value={c.product_category_name}
                                                                        >
                                                                            {c.product_category_name}
                                                                        </SelectItem>
                                                                    ))}
                                                                </SearchableSelectContent>
                                                            </Select>
                                                        </Clearable>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.productSubCategory`}
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel>Product Sub Category</FormLabel>
                                                        <Clearable show={!!field.value} onClear={() => field.onChange('')}>
                                                            <Select
                                                                onValueChange={(val) => {
                                                                    field.onChange(val);
                                                                    if (val && val !== '__none__') {
                                                                        const parent = findParentCategoryOfSubCategory(val);
                                                                        if (parent && parent.product_category_name !== form.getValues(`products.${index}.productCategory` as any)) {
                                                                            form.setValue(`products.${index}.productCategory` as any, parent.product_category_name);
                                                                        }
                                                                        // Product (and its UOM / specification) must belong to the new sub category.
                                                                        const currentProduct = form.getValues(`products.${index}.productName` as any);
                                                                        if (currentProduct) {
                                                                            const productSubCategoryNames = uniqueComboValues(filterProductCombos({ itemName: currentProduct }), 'productSubCategoryName').map(normalizeLookupValue);
                                                                            if (productSubCategoryNames.length > 0 && !productSubCategoryNames.includes(normalizeLookupValue(val))) {
                                                                                form.setValue(`products.${index}.productName` as any, '');
                                                                                form.setValue(`products.${index}.uom` as any, '');
                                                                                form.setValue(`products.${index}.specifications` as any, '');
                                                                            }
                                                                        }
                                                                    }
                                                                    reconcileProductFacets(index, 'productSubCategory', val);
                                                                }}
                                                                value={field.value || ''}
                                                                disabled={subCategoryOptionsFinal.length === 0}
                                                            >
                                                                <FormControl>
                                                                    <SelectTrigger className="w-full">
                                                                        <SelectValue placeholder={subCategoryOptionsFinal.length === 0 ? 'No sub categories' : 'Select sub category'} />
                                                                    </SelectTrigger>
                                                                </FormControl>
                                                                <SearchableSelectContent searchPlaceholder="Search sub categories...">
                                                                    <SelectItem value="__none__">— None —</SelectItem>
                                                                    {subCategoryOptionsFinal.map(s => (
                                                                        <SelectItem key={s.product_sub_category_id} value={s.product_sub_category_name}>
                                                                            {s.product_sub_category_name}
                                                                        </SelectItem>
                                                                    ))}
                                                                </SearchableSelectContent>
                                                            </Select>
                                                        </Clearable>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.specifications`}
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel>Specifications</FormLabel>
                                                        <Clearable type="textarea" show={!!field.value} onClear={() => field.onChange('')}>
                                                            <FormControl>
                                                                <Textarea
                                                                    placeholder="Specification (auto-filled from product, editable)"
                                                                    {...field}
                                                                />
                                                            </FormControl>
                                                        </Clearable>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.productName`}
                                                render={({ field }) => {
                                                    return (
                                                        <FormItem className="min-w-0">
                                                            <FormLabel>
                                                                Product Name
                                                                <span className="text-destructive">
                                                                    *
                                                                </span>
                                                            </FormLabel>
                                                            <div className="relative min-w-0">
                                                                <Clearable show={!!field.value} onClear={() => { field.onChange(''); form.setValue(`products.${index}.uom` as any, ''); form.setValue(`products.${index}.specifications` as any, ''); }}>
                                                                    <Select
                                                                        onValueChange={(value) => {
                                                                            field.onChange(value);
                                                                            reconcileProductFacets(index, 'productName', value);
                                                                            // Auto-fill specification saved on this product (Inventory item)
                                                                            const linkedSpec = master?.itemToSpecifications?.[value] as string | undefined;
                                                                            form.setValue(`products.${index}.specifications` as any, linkedSpec || '');

                                                                            // Department / Department Head are only ever editable on row 0
                                                                            // (other rows just mirror row 0) — autofill there only, and
                                                                            // only when the product unambiguously belongs to one head.
                                                                            // This is a soft suggestion, not a restriction: the Department
                                                                            // and Department Head dropdowns keep showing every option.
                                                                            if (index === 0) {
                                                                                const headsForItem = Object.entries(master?.groupHeadItems || {})
                                                                                    .filter(([, items]) => (items as string[]).includes(value))
                                                                                    .map(([dh]) => dh);
                                                                                if (headsForItem.length === 1) {
                                                                                    const dh = headsForItem[0];
                                                                                    form.setValue(`products.0.departmentHead` as any, dh);
                                                                                    const dep = master?.groupHeadToDepartment?.[dh];
                                                                                    if (dep) form.setValue(`products.0.department` as any, dep);
                                                                                }
                                                                            }

                                                                            // Product Group filter: auto-pick it only when this product
                                                                            // belongs to exactly one group; otherwise leave the choice to
                                                                            // the dropdown (reset only if the current pick no longer fits).
                                                                            const linkedGroups = master?.itemToGroups?.[value] as { id: number; name: string }[] | undefined;
                                                                            if (linkedGroups && linkedGroups.length === 1) {
                                                                                setProductGroupFilters(prev => {
                                                                                    const next = [...prev];
                                                                                    next[index] = linkedGroups[0].id;
                                                                                    return next;
                                                                                });
                                                                            } else {
                                                                                const curGroup = productGroupFilters[index];
                                                                                if (curGroup != null) {
                                                                                    const itemsInGroup = master?.groupToItems?.[curGroup] as string[] | undefined;
                                                                                    if (itemsInGroup && !itemsInGroup.includes(value)) {
                                                                                        setProductGroupFilters(prev => {
                                                                                            const next = [...prev];
                                                                                            next[index] = null;
                                                                                            return next;
                                                                                        });
                                                                                    }
                                                                                }
                                                                            }
                                                                        }}
                                                                        value={field.value}
                                                                        // The search box is shared by every product row: clear it when a
                                                                        // dropdown closes so one row's search can't hide another row's pick.
                                                                        onOpenChange={(open) => { if (!open) setSearchTermProductName(''); }}
                                                                    >
                                                                        <FormControl>
                                                                            <SelectTrigger className="w-full min-w-0" title={field.value || ''}>
                                                                                <SelectValue placeholder="Select product" />
                                                                            </SelectTrigger>
                                                                        </FormControl>
                                                                        <SelectContent>
                                                                            <div className="flex items-center border-b px-3 pb-3">
                                                                                <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
                                                                                <input
                                                                                    placeholder="Search products..."
                                                                                    value={searchTermProductName}
                                                                                    onChange={(e) => setSearchTermProductName(e.target.value)}
                                                                                    onKeyDown={(e) => e.stopPropagation()}
                                                                                    className="flex h-10 w-full rounded-md border-0 bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
                                                                                />
                                                                            </div>

                                                                            <div className="max-h-[300px] overflow-y-auto">
                                                                                {(() => {
                                                                                    const visibleProducts = (productOptions || []).filter((dep: string) => {
                                                                                        const searchMatch = smartMatch(dep, searchTermProductName);
                                                                                        const facetMatch = !comboProductNameCandidates || comboProductNameCandidates.has(normalizeLookupValue(dep));
                                                                                        return searchMatch && facetMatch;
                                                                                    });
                                                                                    return (
                                                                                        <>
                                                                                            {/* Keep the chosen product mounted even when the search / group /
                                                                                                category filters hide it from the list. Otherwise the trigger
                                                                                                loses its label and the product name seems to vanish. */}
                                                                                            {field.value && !visibleProducts.includes(field.value) && (
                                                                                                <SelectItem value={field.value} className="hidden">
                                                                                                    {field.value}
                                                                                                </SelectItem>
                                                                                            )}
                                                                                            {visibleProducts.map((dep: string, i: number) => (
                                                                                                <SelectItem key={i} value={dep}>
                                                                                                    {dep}
                                                                                                </SelectItem>
                                                                                            ))}
                                                                                        </>
                                                                                    );
                                                                                })()}
                                                                            </div>
                                                                        </SelectContent>
                                                                    </Select>
                                                                </Clearable>
                                                            </div>
                                                            <FormMessage />
                                                        </FormItem>
                                                    );
                                                }}
                                            />
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.make`}
                                                render={({ field }) => (
                                                    <FormItem className="min-w-0">
                                                        <FormLabel>Make</FormLabel>
                                                        <Clearable type="input" show={!!field.value} onClear={() => field.onChange('')}>
                                                            <FormControl>
                                                                <Input placeholder="Enter make / brand (optional)" {...field} value={field.value || ''} />
                                                            </FormControl>
                                                        </Clearable>
                                                        <FormMessage />
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.uom`}
                                                render={({ field }) => {
                                                    const productName = products[index]?.productName || '';
                                                    const uomOptions = getUOMOptionsForProduct(productName, departmentHead, {
                                                        category: selectedCategoryName || undefined,
                                                        subCategory: selectedSubCategoryName || undefined,
                                                    });

                                                    return (
                                                        <FormItem className="min-w-0">
                                                            <FormLabel>
                                                                UOM
                                                                <span className="text-destructive">
                                                                    *
                                                                </span>
                                                            </FormLabel>
                                                            <Clearable show={!!field.value} onClear={() => field.onChange('')}>
                                                                <Select
                                                                    key={`${departmentHead || 'no-head'}-${productName || 'no-product'}-${selectedCategoryName || 'no-cat'}-${selectedSubCategoryName || 'no-subcat'}`}
                                                                    onValueChange={(val) => {
                                                                        field.onChange(val);
                                                                        reconcileProductFacets(index, 'uom', val);
                                                                    }}
                                                                    value={field.value}
                                                                >
                                                                    <FormControl>
                                                                        <SelectTrigger className="w-full min-w-0">
                                                                            <SelectValue placeholder="Select UOM" />
                                                                        </SelectTrigger>
                                                                    </FormControl>
                                                                    <SearchableSelectContent searchPlaceholder="Search UOM...">
                                                                        {uomOptions.map((u) => (
                                                                            <SelectItem
                                                                                key={u.uom_id}
                                                                                value={u.uom_name}
                                                                            >
                                                                                {u.uom_name}
                                                                            </SelectItem>
                                                                        ))}
                                                                    </SearchableSelectContent>
                                                                </Select>
                                                            </Clearable>
                                                        </FormItem>
                                                    );
                                                }}
                                            />
                                            <FormField
                                                control={form.control}
                                                name={`products.${index}.quantity`}
                                                render={({ field }) => (
                                                    <FormItem>
                                                        <FormLabel>
                                                            Quantity
                                                            <span className="text-destructive">
                                                                *
                                                            </span>
                                                        </FormLabel>
                                                        <Clearable type="number" show={!!field.value && !!departmentHead} onClear={() => field.onChange('')}>
                                                            <FormControl>
                                                                <Input
                                                                    type="number"
                                                                    step="any"
                                                                    min="0.001"
                                                                    {...field}
                                                                    disabled={!departmentHead}
                                                                />
                                                            </FormControl>
                                                        </Clearable>
                                                    </FormItem>
                                                )}
                                            />
                                            {takesStock && (
                                                <div className="col-span-full">
                                                    <FirmStockNote
                                                        item={products[index]?.productName}
                                                        firm={selectedIndentFirm}
                                                        uom={products[index]?.uom}
                                                        department={products[index]?.department}
                                                        departmentHead={products[index]?.departmentHead}
                                                        qty={Number(products[index]?.quantity || 0)}
                                                        shortfallHint={indentType === 'Store Out' ? 'The remaining quantity will become a Purchase indent on approval.' : undefined}
                                                    />
                                                </div>
                                            )}
                                            {showsWeight(indentType, products[index]?.uom || '') && (
                                                <FormField
                                                    control={form.control}
                                                    name={`products.${index}.orderedWeight`}
                                                    render={({ field }) => (
                                                        <FormItem>
                                                            <FormLabel>
                                                                {indentType === 'Purchase' ? 'Ordered Weight (kg)' : 'Weight (kg)'}
                                                            </FormLabel>
                                                            <Clearable type="number" show={!!field.value && !!departmentHead} onClear={() => field.onChange(undefined)}>
                                                                <FormControl>
                                                                    <Input
                                                                        type="number"
                                                                        step="any"
                                                                        min="0"
                                                                        placeholder={`Total kg for ${products[index]?.quantity || 0} ${products[index]?.uom}`}
                                                                        {...field}
                                                                        value={field.value ?? ''}
                                                                        disabled={!departmentHead}
                                                                    />
                                                                </FormControl>
                                                            </Clearable>
                                                        </FormItem>
                                                    )}
                                                />
                                            )}
                                        </div>
                                        <FormField
                                            control={form.control}
                                            name={`products.${index}.attachment`}
                                            render={({ field }) => (
                                                <FormItem>
                                                    <FormLabel>Attachment</FormLabel>
                                                    <Clearable type="file" show={!!field.value} onClear={(box) => { const input = box.querySelector('input'); if (input) input.value = ''; field.onChange(undefined); }}>
                                                        <FormControl>
                                                            <Input
                                                                type="file"
                                                                onChange={(e) =>
                                                                    field.onChange(e.target.files?.[0])
                                                                }
                                                            />
                                                        </FormControl>
                                                    </Clearable>
                                                </FormItem>
                                            )}
                                        />
                                    </div>
                                </div>
                            );
                        })}

                            <div className="flex flex-wrap justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => {
                                        setProductGroupFilters(products.map(() => null));
                                        // Department/Department Head/Area Of Use are only editable on row 0
                                        // (other rows mirror it via the existing sync effect) — clearing row 0
                                        // here cascades to every row automatically.
                                        form.setValue(`products.0.department` as any, '');
                                        form.setValue(`products.0.departmentHead` as any, '');
                                        form.setValue(`products.0.areaOfUse` as any, '');
                                        products.forEach((_, i) => {
                                            form.setValue(`products.${i}.productName` as any, '');
                                            form.setValue(`products.${i}.productCategory` as any, '');
                                            form.setValue(`products.${i}.productSubCategory` as any, '');
                                            form.setValue(`products.${i}.uom` as any, '');
                                            form.setValue(`products.${i}.specifications` as any, '');
                                        });
                                    }}
                                >
                                    Clear Filter
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => {
                                        const lastProduct = products[products.length - 1] || {};
                                        append({
                                            department: lastProduct.department || '',
                                            departmentHead: lastProduct.departmentHead || '',
                                            productName: '',
                                            make: '',
                                            productCategory: lastProduct.productCategory || '',
                                            productSubCategory: '',
                                            quantity: 1,
                                            orderedWeight: undefined,
                                            uom: '',
                                            areaOfUse: lastProduct.areaOfUse || '',
                                            attachment: undefined,
                                            specifications: '',
                                        });
                                    }}
                                >
                                    Add Product
                                </Button>
                            </div>
                    </div>

                    <div className="space-y-2">
                        <Button
                            className="w-full"
                            type="submit"
                            disabled={form.formState.isSubmitting}
                        >
                            {form.formState.isSubmitting && (
                                <Loader size={20} color="white" aria-label="Loading Spinner" />
                            )}
                            Create Indent
                        </Button>
                    </div>
                </form>
            </Form>
        </div>
    );
};;
async function fetchIndentData() {
    // This function should update the indent sheet context
    // Since we don't have access to the updateIndentSheet function here,
    // we'll leave it as a placeholder or remove it if not needed
    // The updateIndentSheet function is called directly from the context
}

