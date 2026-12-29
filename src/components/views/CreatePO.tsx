import { ChevronsRightLeft, FilePlus2, Pencil, Save, Send, Trash, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { z } from 'zod';
import { Button } from '../ui/button';
import { SidebarTrigger } from '../ui/sidebar';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Form, FormControl, FormField, FormItem, FormLabel } from '../ui/form';
import type { PoMasterSheet } from '@/types';
import { postToSheet, fetchSheet, fetchVendors, fetchFromSupabasePaginated, fetchUsers, fetchFirms, fetchNextPONumber, uploadFile, sendWhatsAppPdfForPO, fetchTerms, fetchPaymentTerms } from '@/lib/fetchers';
import { pdf } from '@react-pdf/renderer';
import POPdf, { type POPdfProps } from '../element/POPdf';
import Clearable from '../element/Clearable';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useSheets } from '@/context/SheetsContext';
import { useAuth } from '@/context/AuthContext';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { SearchableSelectContent } from '../element/SearchableSelectContent';
import {
    calculateGrandTotal,
    calculateSubtotal,
    calculateTotal,
    calculateTotalGst,
    cn,
    formatDate,
    formatFirmName,
} from '@/lib/utils';
import { toast } from 'sonner';
import { ClipLoader as Loader } from 'react-spinners';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '../ui/textarea';
import { Checkbox } from '../ui/checkbox';
import InventoryHistoryDialog from '../element/InventoryHistoryDialog';
import MakeText from '../element/MakeText';


function generatePoNumber(poNumbers: string[], today = new Date(), firmAlias?: string): string {
    // Step 1: Get financial year from today's date
    const fyStart = today.getMonth() < 3 ? today.getFullYear() - 1 : today.getFullYear();
    const fy = `${(fyStart % 100).toString().padStart(2, '0')}-${((fyStart + 1) % 100).toString().padStart(2, '0')}`;

    const firmPart = firmAlias && firmAlias !== '' ? `${firmAlias.toUpperCase().trim()}/` : '';
    const prefix = `SSPL/${firmPart}STORES/${fy}/`;

    // Step 2: Extract numbers for curre nt financial year
    const numbersInFY = poNumbers
        .filter((po) => po != null && typeof po === 'string' && po.includes(`/${fy}/`))
        .map((po) => {
            const parts = po.split('/');
            const lastPart = parts[parts.length - 1];
            const match = lastPart.match(/^(\d+)(?:-\d+)?$/);
            return match ? parseInt(match[1], 10) : null;
        })
        .filter((n): n is number => n !== null);

    // Step 3: Determine next number
    const next = numbersInFY.length > 0 ? Math.max(...numbersInFY) + 1 : 1;

    return `${prefix}${next}`;
}

function incrementPoRevision(poNumber: string, allPOs: PoMasterSheet[]): string {
    const parts = poNumber.split('/');
    const lastSegment = parts[parts.length - 1];

    const [mainSeq, _] = lastSegment.split('-');
    const baseKey = [...parts.slice(0, -1), mainSeq].join('/');

    let maxRevision = 0;

    for (const po of allPOs) {
        const currentPoNumber = (po as any).poNumber || po.po_number || '';
        const poParts = currentPoNumber.split('/');
        const poLastSegment = poParts[poParts.length - 1];
        const [poSeq, poRev] = poLastSegment.split('-');

        const poBaseKey = [...poParts.slice(0, -1), poSeq].join('/');
        if (poBaseKey === baseKey) {
            const revision = poRev ? parseInt(poRev, 10) : 0;
            if (revision > maxRevision) {
                maxRevision = revision;
            }
        }
    }

    return `${baseKey}-${maxRevision + 1}`;
}

function filterUniquePoNumbers(data: any[]): any[] {
    const seen = new Set<string>();
    const result: any[] = [];

    for (const po of data) {
        const poNumber = po.poNumber || po.po_number;
        if (!seen.has(poNumber)) {
            seen.add(poNumber);
            result.push(po);
        }
    }

    return result;
}

const formatFirmAddress = (firm: any, fallback = '') => {
    if (!firm) return fallback;

    const lines = [
        firm.firm_address || '',
        [firm.state, firm.pin_code].filter(Boolean).join(' '),
    ].filter(Boolean);

    return lines.join('\n') || fallback;
};

export default () => {
    const { updateIndentSheet, updatePoMasterSheet, updateRelatedSheets } = useSheets();
    const { user } = useAuth();
    const isAdmin = (user as any)?.role === 'ADMIN';

    const [indentSheetData, setIndentSheetData] = useState<any[]>([]);
    const [approvalsData, setApprovalsData] = useState<any[]>([]);
    const [poMasterSheetData, setPoMasterSheetData] = useState<any[]>([]);
    const [detailsData, setDetailsData] = useState<any>(null);
    const [vendorsData, setVendorsData] = useState<any[]>([]);
    const [quotationHistoryData, setQuotationHistoryData] = useState<any[]>([]);
    const [paymentTermOptions, setPaymentTermOptions] = useState<string[]>([]);
    useEffect(() => {
        fetchPaymentTerms().then((rows: any[]) => setPaymentTermOptions((rows || []).filter((r) => r.isActive !== false).map((r) => r.name)));
    }, []);
    const [inventoryData, setInventoryData] = useState<any[]>([]);
    // Product Details popup opened from the Product name in the items table
    const [productPopup, setProductPopup] = useState<{ name: string; qty: number; rate: number; unit: string; inventoryId: number | null } | null>(null);
    const [users, setUsers] = useState<any[]>([]);
    const [firms, setFirms] = useState<any[]>([]);
    const [readOnly, setReadOnly] = useState(-1);
    const [mode, setMode] = useState<'create' | 'revise'>('create');
    const [isEditingDestination, setIsEditingDestination] = useState(false);
    const [destinationAddress, setDestinationAddress] = useState('');
    const [loading, setLoading] = useState(true);
    // PO numbers whose items have been fully received — cannot be revised
    const [receivedPoNumbers, setReceivedPoNumbers] = useState<Set<string>>(new Set());
    // All indents (including those with POs) for type-based filtering in Revise tab
    const [allIndentsData, setAllIndentsData] = useState<any[]>([]);
    // Admin-only override: lets a rejected PO be re-pointed at a different firm while revising
    const [firmOverrideName, setFirmOverrideName] = useState<string>('');



    const enrichAndSetData = (allIndents: any[], approvals: any[], poData: any[], masterData: any, vendors: any[]) => {
        const enrichedIndents = (allIndents || []).map((indent: any) => {
            // Match by indent_id (FK) first — unique per product row.
            // Fall back to indentNumber only if indent_id is missing.
            const approval = (approvals || []).find((a: any) =>
                (a.indent_id || a.indentId) === indent.id
            ) || (approvals || []).find((a: any) =>
                (a.indentNumber || a.indent_number) === (indent.indentNumber || indent.indent_number)
            );

            return {
                ...indent,
                indent_number: indent.indentNumber || indent.indent_number,
                indentNumber: indent.indentNumber || indent.indent_number,
                product_name: indent.productName || indent.product_name,
                productName: indent.productName || indent.product_name,
                uom: indent.uom,
                specifications: indent.specifications,
                approvedVendorName: approval?.approvedVendorName || indent.approvedVendorName || '',
                approved_vendor_name: approval?.approvedVendorName || indent.approvedVendorName || '',
                approvedRate: approval?.approvedRate ?? indent.approvedRate ?? 0,
                approved_rate: approval?.approvedRate ?? indent.approved_rate ?? 0,
                approvedQuantity: indent.approvedQuantity || indent.approved_quantity || indent.quantity || 0,
                approved_quantity: indent.approvedQuantity || indent.approved_quantity || indent.quantity || 0,
            };
        });

        setIndentSheetData(enrichedIndents);
        if (approvals) setApprovalsData(approvals);
        if (poData) setPoMasterSheetData(poData);
        if (masterData) setDetailsData(masterData);
        if (vendors) setVendorsData(vendors);
    };

    // Fetch data from Supabase
    useEffect(() => {
        const fetchData = async () => {
            setLoading(true);

            // Secondary data — not needed for the vendor / indent dropdowns, so it loads in the
            // background (in parallel) and fills in as each request finishes.
            const secondary = [
                fetchSheet('INVENTORY').then((inventory: any) => setInventoryData(inventory || [])),
                fetchSheet('QUOTATION HISTORY').then((qh: any) => setQuotationHistoryData(qh || [])),
                fetchFirms().then((firmsData: any) => setFirms(firmsData || [])),
                // Received records — to find POs that have been partially or fully received
                fetchFromSupabasePaginated(
                    'received',
                    '*',
                    { column: 'createdAt', options: { ascending: false } }
                ).then((receivedRecords: any) => {
                    setReceivedPoNumbers(new Set<string>(
                        (receivedRecords || []).map((r: any) => r.poNumber || r.po_number).filter(Boolean)
                    ));
                }),
            ];

            try {
                // Core data for the vendor / indent dropdowns — fetched in parallel, applied as soon as it lands.
                const [allIndentsRaw, approvals, poData, masterData, vendorsRaw] = await Promise.all([
                    // All indents, fetched once: used as-is for the Revise tab and filtered below for pending POs.
                    fetchFromSupabasePaginated('indent', '*', { column: 'id', options: { ascending: true } }),
                    fetchFromSupabasePaginated('three_party_approval', '*'),
                    fetchFromSupabasePaginated('po_master', '*', { column: 'timestamp', options: { ascending: false } }),
                    fetchSheet('MASTER') as Promise<any>,
                    fetchVendors(),
                ]);

                const isBlank = (v: any) => v === null || v === undefined || v === '';
                // Pending indents (Stage 4: Pending POs) — planned_4 set, actual_4 not yet; newest planned first.
                const allIndents = (allIndentsRaw || [])
                    .filter((i: any) => !isBlank(i.planned_4 ?? i.planned4) && isBlank(i.actual_4 ?? i.actual4))
                    .sort((a: any, b: any) => {
                        const va = a.planned_4 ?? a.planned4 ?? '';
                        const vb = b.planned_4 ?? b.planned4 ?? '';
                        return va < vb ? 1 : va > vb ? -1 : 0;
                    });

                const vendorsMapped = (vendorsRaw || []).map((v: any) => ({
                    vendor_name: v.vendorName,
                    vendor_address: v.address,
                    vendor_gstin: v.gstin,
                    vendor_email: v.email
                }));

                setAllIndentsData(allIndentsRaw || []);
                enrichAndSetData(allIndents, approvals || [], poData || [], masterData, vendorsMapped);
            } catch (error: any) {
                console.error('Error fetching data from Supabase:', error);
                toast.error('Failed to fetch data: ' + error.message);
            } finally {
                setLoading(false);
            }

            const failed = (await Promise.allSettled(secondary)).filter(r => r.status === 'rejected') as PromiseRejectedResult[];
            if (failed.length) {
                console.error('Error fetching supporting data:', failed.map(f => f.reason));
                toast.error('Some supporting data failed to load: ' + (failed[0].reason?.message || 'unknown error'));
            }
        };

        fetchData();
    }, []);

    useEffect(() => {
        if (isAdmin) {
            fetchUsers().then(setUsers);
        }
    }, [isAdmin]);

    const schema = z.object({
        poNumber: z.string().nonempty(),
        poDate: z.coerce.date(),
        indentNames: z.array(z.string()).optional().default([]),
        supplierName: z.string().nonempty(),
        supplierAddress: z.string().nonempty(),
        gstin: z.string().nonempty(),
        quotationNumber: z.string().optional().default(''),
        quotationDate: z.coerce.date().optional(),
        ourEnqNo: z.string().optional(),
        enquiryDate: z.coerce.date().optional(),
        paymentTerm: z.string().optional().default(''),
        description: z.string().optional().default(''), // Made optional
        indents: z
            .array(
                z.object({
                    indentNumber: z.string().nonempty(),
                    id: z.number().optional(),
                    poItemId: z.number().optional(),
                    quantity: z.coerce.number().min(0.001, 'Quantity must be greater than 0'),
                    rate: z.coerce.number().min(0, 'Rate must be 0 or greater').default(0),
                    gst: z.coerce.number(),
                    discount: z.coerce.number().default(0).optional(),
                    discountAmount: z.coerce.number().default(0).optional(),
                    make: z.string().optional().default(''),
                    description: z.string().optional(), // per-line description (editable while revising)
                })
            ),
        terms: z.array(z.string().nonempty()).max(10),
        preparedBy: z.string().nonempty(),
        approvedBy: z.string().nonempty(),
        transportationType: z.string().nonempty('Select transportation type'),
        leadTime: z.string().optional().default(''),
    });


    type FormData = z.infer<typeof schema>;
    const form = useForm<FormData>({
        resolver: zodResolver(schema),
        defaultValues: {
            poNumber: generatePoNumber(poMasterSheetData.map((p: any) => p.poNumber || p.po_number).filter(po => po != null)),
            poDate: new Date(),
            indentNames: [],
            supplierName: '',
            supplierAddress: '',
            preparedBy: (user as any)?.name || '',
            approvedBy: '',
            gstin: '',
            quotationNumber: '',
            quotationDate: undefined,
            ourEnqNo: '',
            enquiryDate: undefined,
            paymentTerm: '',
            indents: [],
            terms: detailsData?.defaultTerms || [], // Updated to camelCase
            transportationType: 'F-FOR',
            leadTime: '',
        },
    });

    useEffect(() => {
        if (detailsData) {
            form.setValue('terms', detailsData.defaultTerms); // Updated to camelCase
        }
    }, [detailsData]);

    const indents = form.watch('indents');
    const vendor = form.watch('supplierName');
    const indentNames = form.watch('indentNames');
    const poDate = form.watch('poDate');
    const poNumber = form.watch('poNumber');

    // When navigated here from the Approval of PO page's "Revise" action,
    // switch to Revise mode and preselect the rejected PO once data is loaded.
    const location = useLocation();
    const revisePoFromNav = (location.state as any)?.revisePoNumber as string | undefined;
    const [reviseNavApplied, setReviseNavApplied] = useState(false);
    useEffect(() => {
        if (reviseNavApplied || !revisePoFromNav) return;
        const exists = poMasterSheetData.some((p: any) => (p.poNumber || p.po_number) === revisePoFromNav);
        if (!exists) return;
        setMode('revise');
        form.setValue('poNumber', revisePoFromNav);
        setReviseNavApplied(true);
    }, [revisePoFromNav, poMasterSheetData, reviseNavApplied]);

    const subIndentSheetData = useMemo(() => {
        // Group all approvals for each base indent to determine multi-vendor suffixing
        const approvalsByBase = new Map<string, any[]>();
        (approvalsData || []).forEach((a: any) => {
            const base = (a.indentNumber || a.indent_number || '').trim();
            if (!base) return;
            if (!approvalsByBase.has(base)) approvalsByBase.set(base, []);
            approvalsByBase.get(base)!.push(a);
        });

        // Collect all base indent numbers
        const allBaseNumbers = new Set<string>();
        approvalsByBase.forEach((_, base) => allBaseNumbers.add(base));
        (indentSheetData || []).forEach((i: any) => {
            const base = (i.indentNumber || i.indent_number || '').trim();
            if (base) allBaseNumbers.add(base);
        });

        const baseVendorSuffixMap = new Map<string, Map<string, string>>();

        allBaseNumbers.forEach((base) => {
            const apprList = approvalsByBase.get(base) || [];
            // Preserve creation/approval order (by approval id)
            const orderedVendors: string[] = [];
            [...apprList]
                .sort((a: any, b: any) => (a.id || 0) - (b.id || 0))
                .forEach((a: any) => {
                    const v = (a.approvedVendorName || a.approved_vendor_name || '').trim();
                    if (v && !orderedVendors.some(ov => ov.toLowerCase() === v.toLowerCase())) {
                        orderedVendors.push(v);
                    }
                });

            // Also include any vendors present on pending items in indentSheetData
            (indentSheetData || [])
                .filter((i: any) => (i.indentNumber || i.indent_number || '').trim() === base)
                .forEach((i: any) => {
                    const v = (i.approvedVendorName || i.approved_vendor_name || '').trim();
                    if (v && !orderedVendors.some(ov => ov.toLowerCase() === v.toLowerCase())) {
                        orderedVendors.push(v);
                    }
                });

            const vendorMap = new Map<string, string>();
            if (orderedVendors.length > 1) {
                // If an indent is split across multiple vendors, assign letters A, B, C...
                orderedVendors.forEach((v, idx) => {
                    const letter = String.fromCharCode(65 + idx); // 0 -> 'A', 1 -> 'B', 2 -> 'C'...
                    vendorMap.set(v.toLowerCase(), letter);
                });
            }
            baseVendorSuffixMap.set(base, vendorMap);
        });

        return indentSheetData.map((item: any) => {
            const base = (item.indentNumber || item.indent_number || '').trim();
            const vendorName = (item.approvedVendorName || item.approved_vendor_name || '').trim();
            const suffixMap = baseVendorSuffixMap.get(base);
            const suffix = suffixMap?.get(vendorName.toLowerCase()) || '';
            const subIndentNumber = suffix ? `${base}${suffix}` : base;

            return {
                ...item,
                baseIndentNumber: base,
                subIndentNumber,
                displayIndentNumber: subIndentNumber,
            };
        });
    }, [indentSheetData, approvalsData]);

    const findIndentById = (id?: number) => subIndentSheetData.find((indent: any) => indent.id === id);

    const selectedIndentRows = useMemo(() => {
        if (mode !== 'create' || !indentNames?.length) return [];

        return subIndentSheetData.filter((indent: any) =>
            indentNames.includes(indent.subIndentNumber || indent.indentNumber)
        );
    }, [mode, indentNames, subIndentSheetData]);

    // Options for the "Indent Name" dropdown: grouped by sub-indent number (e.g. SI-0336A, SI-0336B)
    // and tagged with vendor and product name. If a vendor is picked, only that vendor's indents show.
    const indentGroups = useMemo(() => {
        const groups = new Map<string, any[]>();
        subIndentSheetData
            .filter((i: any) => i.subIndentNumber || i.indentNumber)
            .filter((i: any) => !vendor || (i.approvedVendorName || i.approved_vendor_name) === vendor)
            .forEach((i: any) => {
                const num = i.subIndentNumber || i.indentNumber;
                if (!groups.has(num)) groups.set(num, []);
                groups.get(num)!.push(i);
            });

        return Array.from(groups.entries()).map(([indentNumber, items]) => ({
            indentNumber,
            baseIndentNumber: items[0]?.baseIndentNumber || indentNumber,
            vendorName: items[0]?.approvedVendorName || items[0]?.approved_vendor_name || '',
            firstProductName: items[0]?.productName || items[0]?.product_name || '',
            itemCount: items.length,
        }));
    }, [subIndentSheetData, vendor]);

    // When a vendor is selected, keep the linked indent selection in sync.
    // If that vendor only has one indent in the current PO queue, auto-select it.
    const vendorIndentNumbers = useMemo(() => {
        if (!vendor) return [];
        return indentGroups.map((g) => g.indentNumber);
    }, [indentGroups, vendor]);
    const lastAutoSelectedVendorRef = useRef<string>('');
    const manuallyClearedVendorRef = useRef<string>('');

    // Enquiry No. / Date come from Request for Quotation: the latest one sent to this vendor
    // for any of the items on the PO. Both boxes stay editable.
    const poIndentIds = (indents || []).map((i: any) => i.id).filter(Boolean).join(',');
    const enquiry = useMemo(() => {
        if (!vendor || !poIndentIds) return null;
        const ids = new Set(poIndentIds.split(',').map(Number));
        const sentAt = (q: any) => new Date(q.timestamp || q.createdAt || 0).getTime();
        return quotationHistoryData
            .filter((q: any) => q.supplierName === vendor && ids.has(Number(q.indent_id ?? q.indentId)))
            .sort((a: any, b: any) => sentAt(b) - sentAt(a))[0] || null;
    }, [vendor, poIndentIds, quotationHistoryData]);

    useEffect(() => {
        if (mode !== 'create') return;
        form.setValue('ourEnqNo', enquiry?.quatationNo || '');
        form.setValue('enquiryDate', enquiry ? new Date(enquiry.timestamp || enquiry.createdAt) : undefined);
    }, [enquiry?.quatationNo, mode, form]); // eslint-disable-line react-hooks/exhaustive-deps

    // If a vendor change makes any currently-selected indents invalid, drop them.
    useEffect(() => {
        if (mode !== 'create' || !indentNames?.length) return;
        const validIndentNames = indentNames.filter((name) =>
            indentGroups.some((g) => g.indentNumber === name)
        );
        if (validIndentNames.length !== indentNames.length) {
            form.setValue('indentNames', validIndentNames);
        }
    }, [indentGroups, mode, indentNames, form]);

    const selectedPrimaryIndent = useMemo(() => {
        if (indents[0]?.id) return findIndentById(indents[0].id);
        return selectedIndentRows[0];
    }, [indents, selectedIndentRows, subIndentSheetData]);

    const selectedPoRejectionReason = useMemo(() => {
        if (mode !== 'revise' || !poNumber) return null;
        const po = poMasterSheetData.find((p: any) => (p.poNumber || p.po_number) === poNumber);
        return po?.rejectionReason || po?.rejection_reason || null;
    }, [mode, poNumber, poMasterSheetData]);

    // The firm actually saved on the indent/PO right now — independent of any pending override,
    // so the override dropdown always has a stable "Current" entry to match against.
    const originalFirm = useMemo(() => {
        let firmName = "Shri Shyam Oil Extractions Pvt Ltd"; // Default

        if (mode === 'create') {
            if (selectedPrimaryIndent?.firm) {
                firmName = selectedPrimaryIndent.firm;
            }
        } else if (mode === 'revise') {
            const po = poMasterSheetData.find((p: any) => (p.poNumber || p.po_number) === poNumber);
            if (po) {
                if (po.firm) {
                    firmName = po.firm;
                } else if (po.indent?.firm) {
                    firmName = po.indent.firm;
                }
            }
        }
        return firmName;
    }, [mode, selectedPrimaryIndent, poNumber, poMasterSheetData]);

    const displayFirm = mode === 'revise' && firmOverrideName ? firmOverrideName : originalFirm;

    // Reset the firm override whenever the user switches modes or picks a different PO to revise
    useEffect(() => {
        setFirmOverrideName('');
    }, [mode, poNumber]);

    const selectedFirmData = useMemo(() => {
        return firms.find(f => f.firm_name === displayFirm);
    }, [firms, displayFirm]);

    const selectedFirmAddress = useMemo(
        () => formatFirmAddress(selectedFirmData, detailsData?.companyAddress || detailsData?.company_address || ''),
        [selectedFirmData, detailsData]
    );


    // Initialize destination address from details
    useEffect(() => {
        const baseAddr = [displayFirm, selectedFirmAddress].filter(Boolean).join('\n');

        if (detailsData?.destinationAddress) {
            setDestinationAddress(`${baseAddr}\n${detailsData.destinationAddress}`);
        } else if (detailsData?.destination_address) {
            setDestinationAddress(`${baseAddr}\n${detailsData.destination_address}`);
        } else {
            setDestinationAddress(baseAddr);
        }
    }, [detailsData, displayFirm, selectedFirmAddress]);

    // Terms master (header + sub-terms) — picking one adds it as a term with its sub-terms.
    const [termHeads, setTermHeads] = useState<{ id: number; name: string; subTerms?: string[] }[]>([]);
    useEffect(() => {
        fetchTerms()
            .then((rows: any[]) => setTermHeads((rows || []).filter((t: any) => t.isActive !== false)))
            .catch(() => setTermHeads([]));
    }, []);
    // A term is stored as one string: first line = heading, further lines = "a) sub-term".
    const parseTerm = (value: string) => {
        const [heading = '', ...rest] = String(value || '').split('\n');
        return { heading, subs: rest.map(l => l.trim().replace(/^[a-z]\)\s*/, '')) };
    };
    const buildTerm = (heading: string, subs: string[]) =>
        [heading, ...subs.map((sub, i) => `   ${String.fromCharCode(97 + (i % 26))}) ${sub}`)].join('\n');
    const cleanTerm = (value: string) => {
        const { heading, subs } = parseTerm(value);
        return buildTerm(heading.trim(), subs.map(t => t.trim()).filter(Boolean));
    };
    const findHead = (name: string) =>
        termHeads.find(t => t.name.trim().toLowerCase() === name.trim().toLowerCase());
    const [termSuggestOpen, setTermSuggestOpen] = useState(false);

    const termsArray = useFieldArray({
        control: form.control,
        // @ts-ignore
        name: 'terms',
    });

    // If the term being edited no longer exists (e.g. terms were reset), clear the edit state.
    useEffect(() => {
        if (readOnly >= termsArray.fields.length) setReadOnly(-1);
    }, [termsArray.fields.length, readOnly]);

    const itemsArray = useFieldArray({
        control: form.control,
        // @ts-ignore
        name: 'indents',
    });

    useEffect(() => {
        if (mode === 'create') {
            const selectedFirmName = indents.length > 0
                ? findIndentById(indents[0].id)?.firm
                : undefined;
            const selectedFirmAlias = firms.find(f => f.firm_name === selectedFirmName)?.alias ?? selectedFirmName;

            form.setValue(
                'poNumber',
                generatePoNumber(
                    poMasterSheetData.map((p: any) => p.poNumber || p.po_number).filter(po => po != null),
                    poDate || new Date(),
                    selectedFirmAlias
                )
            );
        }
    }, [poDate, poMasterSheetData, mode, indents, subIndentSheetData, form, firms]);

    useEffect(() => {
        if (mode === 'revise') {
            form.reset({
                poNumber: '',
                poDate: undefined,
                indentNames: [],
                supplierName: '',
                supplierAddress: '',
                preparedBy: (user as any)?.name || '',
                approvedBy: '',
                gstin: '',
                quotationNumber: '',
                quotationDate: undefined,
                ourEnqNo: '',
                enquiryDate: undefined,
                paymentTerm: '',
                indents: [],
                terms: [],
                transportationType: 'F-FOR',
                leadTime: '',
            });
        } else {
            form.reset({
                poNumber: generatePoNumber(poMasterSheetData.map((p: any) => p.poNumber || p.po_number).filter(po => po != null)),
                poDate: new Date(),
                indentNames: [],
                supplierName: '',
                supplierAddress: '',
                preparedBy: (user as any)?.name || '',
                approvedBy: '',
                gstin: '',
                quotationNumber: '',
                quotationDate: undefined,
                ourEnqNo: '',
                enquiryDate: undefined,
                paymentTerm: '',
                indents: [],
                terms: detailsData?.defaultTerms || [],
                transportationType: 'F-FOR',
                leadTime: '',
            });
        }
    }, [mode, poMasterSheetData, detailsData]);

    useEffect(() => {
        if (vendor && mode === 'create') {
            const items = subIndentSheetData.filter(
                (i: any) => (i.approvedVendorName || i.approved_vendor_name) === vendor
            );

            // Find vendor from master_data table
            const selectedVendor = vendorsData.find((v: any) => (v.vendorName || v.vendor_name)?.trim().toLowerCase() === vendor?.trim().toLowerCase());

            form.setValue(
                'supplierAddress',
                selectedVendor?.vendor_address || selectedVendor?.address || ''
            );
            form.setValue(
                'gstin',
                selectedVendor?.vendor_gstin || selectedVendor?.gstin || ''
            );

            // If the vendor maps to a single indent, auto-select it so the indent
            // name and item rows stay aligned when users choose the vendor first.
            const currentIndentNames = form.getValues('indentNames');
            const shouldAutoSelect =
                !currentIndentNames?.length &&
                vendorIndentNumbers.length === 1 &&
                lastAutoSelectedVendorRef.current !== vendor &&
                manuallyClearedVendorRef.current !== vendor;

            if (shouldAutoSelect) {
                form.setValue('indentNames', vendorIndentNumbers);
                lastAutoSelectedVendorRef.current = vendor;
            }

            // If specific indents are selected, only show those; otherwise show all for this vendor
            if (currentIndentNames?.length) {
                form.setValue('indents', selectedIndentRows.map((i: any) => ({
                    indentNumber: i.subIndentNumber || i.indentNumber,
                    id: i.id,
                    quantity: i.approvedQuantity || i.approved_quantity || i.quantity || 0,
                    rate: i.approvedRate || i.approved_rate || i.rate || 0,
                    gst: 18,
                    discount: 0,
                    discountAmount: 0,
                    make: i.make || '', // pre-filled from the indent's Make (editable)
                })));
            } else {
                form.setValue(
                    'indents',
                    items.map((i: any) => ({
                        indentNumber: i.subIndentNumber || i.indentNumber || i.indent_number,
                        id: i.id,
                        quantity: i.approvedQuantity || i.approved_quantity || i.quantity || 0,
                        rate: i.approvedRate || i.approved_rate || i.rate || 0,
                        gst: 18,
                        discount: 0,
                        discountAmount: 0,
                        make: i.make || '', // pre-filled from the indent's Make (editable)
                    }))
                );
                if (!vendorIndentNumbers.length) {
                    lastAutoSelectedVendorRef.current = '';
                }
            }
        }
    }, [vendor, indentNames, subIndentSheetData, vendorsData, selectedIndentRows, vendorIndentNumbers, form]);

    const prevIndentNamesLengthRef = useRef(indentNames?.length || 0);

    useEffect(() => {
        const currentLength = indentNames?.length || 0;
        const prevLength = prevIndentNamesLengthRef.current;

        if (mode === 'create') {
            if (currentLength > 0) {
                const selectedIndent = selectedIndentRows[0];
                if (selectedIndent) {
                    const vendorName = selectedIndent.approvedVendorName || selectedIndent.approved_vendor_name || '';
                    if (vendorName) {
                        form.setValue('supplierName', vendorName);
                    }
                    form.setValue('indents', selectedIndentRows.map((i: any) => ({
                        indentNumber: i.subIndentNumber || i.indentNumber,
                        id: i.id,
                        quantity: i.approvedQuantity || i.approved_quantity || i.quantity || 0,
                        rate: i.approvedRate || i.approved_rate || i.rate || 0,
                        gst: 18,
                        discount: 0,
                        discountAmount: 0,
                        make: i.make || '', // pre-filled from the indent's Make (editable)
                    })));

                    // Auto-fill Lead Time if available
                    const approval = (approvalsData || []).find((a: any) =>
                        (a.indent_id || a.indentId) === selectedIndent.id
                    ) || (approvalsData || []).find((a: any) =>
                        (a.indentNumber || a.indent_number) === (selectedIndent.baseIndentNumber || selectedIndent.indentNumber)
                    );
                    if (approval?.approvedActualTime != null) {
                        form.setValue('leadTime', `${approval.approvedActualTime} days`);
                    }
                }
            } else if (prevLength > 0 && currentLength === 0) {
                if (vendor) {
                    manuallyClearedVendorRef.current = vendor;
                }
                form.setValue('supplierName', '');
                form.setValue('supplierAddress', '');
                form.setValue('gstin', '');
                form.setValue('quotationNumber', '');
                form.setValue('indents', []);
                lastAutoSelectedVendorRef.current = '';
            }
        }

        prevIndentNamesLengthRef.current = currentLength;
    }, [indentNames, mode, selectedIndentRows, approvalsData, form]);

    useEffect(() => {
        if (vendor !== manuallyClearedVendorRef.current) {
            manuallyClearedVendorRef.current = '';
        }
    }, [vendor]);

    useEffect(() => {
        const po = poMasterSheetData.find((p: any) => (p.poNumber || p.po_number) === poNumber)!;
        if (mode === 'revise' && po) {
            const partyName = po.partyName || po.party_name || '';
            const vendor = vendorsData.find((v: any) =>
                (v.vendor_name || v.vendorName)?.trim().toLowerCase() === partyName.trim().toLowerCase()
            );

            form.setValue('poDate', po.timestamp ? new Date(po.timestamp) : new Date());
            form.setValue('supplierName', partyName);
            form.setValue('supplierAddress', vendor?.vendor_address || vendor?.address || '');
            form.setValue('preparedBy', po.preparedBy || po.prepared_by || '');
            form.setValue('approvedBy', po.approvedBy || po.approved_by || '');
            form.setValue('gstin', vendor?.vendor_gstin || vendor?.gstin || '');
            form.setValue('quotationNumber', po.quotationNumber || po.quotation_number || '');
            form.setValue('quotationDate', (po.quotationDate || po.quotation_date) ? new Date(po.quotationDate || po.quotation_date) : undefined);
            form.setValue('description', po.description || '');
            form.setValue('ourEnqNo', po.enquiryNumber || po.enquiry_number || '');
            form.setValue('paymentTerm', po.paymentTerm || po.payment_term || '');
            form.setValue('enquiryDate', (po.enquiryDate || po.enquiry_date) ? new Date(po.enquiryDate || po.enquiry_date) : undefined);

            form.setValue(
                'indents',
                poMasterSheetData
                    .filter((p: any) => (p.poNumber || p.po_number) === (po.poNumber || po.po_number))
                    // Keep the original line order (the API returns newest-first).
                    .sort((a: any, b: any) => (a.id || 0) - (b.id || 0))
                    .map((poItem: any) => ({
                        indentNumber: poItem.internalCode || poItem.internal_code || poItem.indent_number || '',
                        // Carry the real indent row id. Several sub-items share one indentNumber
                        // (e.g. SI-1489-A..L), so without the id every line resolved to the first
                        // sub-item and the revised PO got the wrong product / indent_id.
                        id: poItem.indent_id ?? poItem.indentId ?? undefined,
                        poItemId: poItem.id,
                        quantity: poItem.quantity || 0,
                        rate: poItem.rate || 0,
                        gst: poItem.gstPercent || poItem.gst_percent || 0,
                        discount: poItem.discountPercent || poItem.discount_percent || 0,
                        discountAmount: 0,
                        make: poItem.make || '',
                        description: poItem.description || '',
                    }))
            );

            const terms = [];
            for (let i = 1; i <= 10; i++) {
                const term = (po as any)[`term${i}`] || (po as any)[`term_${i}`];
                if (term && term !== '') {
                    terms.push(term);
                }
            }
            form.setValue('terms', terms);

            // Auto-fill Lead Time: prefer saved value on the PO, fall back to three-party approval
            const savedLeadTime = po.leadTime || po.lead_time;
            if (savedLeadTime) {
                form.setValue('leadTime', savedLeadTime);
            } else {
                const firstPoItem = poMasterSheetData.find(
                    (p: any) => (p.poNumber || p.po_number) === (po.poNumber || po.po_number)
                );
                if (firstPoItem) {
                    const indentNum = firstPoItem.internalCode || firstPoItem.internal_code || firstPoItem.indent_number || '';
                    const approval = approvalsData.find(
                        (a: any) => (a.indentNumber || a.indent_number) === indentNum
                    );
                    if (approval?.approvedActualTime != null) {
                        form.setValue('leadTime', `${approval.approvedActualTime} days`);
                    }
                }
            }
        }
    }, [poNumber, poMasterSheetData, vendorsData, approvalsData, mode]);

    const handleDestinationEdit = () => {
        setIsEditingDestination(true);
    };

    const handleDestinationSave = () => {
        setIsEditingDestination(false);
        toast.success('Destination address updated');
    };

    const handleDestinationCancel = () => {
        const baseAddr = [displayFirm, selectedFirmAddress].filter(Boolean).join('\n');
        const destination = detailsData?.destinationAddress || detailsData?.destination_address || '';
        setDestinationAddress(destination ? `${baseAddr}\n${destination}` : baseAddr);
        setIsEditingDestination(false);
    };

    const getCurrentFormattedDateTime = () => {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
    };

    async function onSubmit(values: FormData) {
        values = { ...values, terms: (values.terms || []).map(t => cleanTerm(t)) };
        // Approved Quantity Validation
        if (mode !== 'revise') {
            const qtyErrors: string[] = [];
            values.indents.forEach((itemRow) => {
                const indent = subIndentSheetData.find((i: any) =>
                    itemRow.id ? i.id === itemRow.id : (i.subIndentNumber || i.indentNumber || i.indent_number) === itemRow.indentNumber
                );
                const approvedQty = Number(indent?.approvedQuantity || indent?.approved_quantity || 0);
                if (approvedQty > 0 && itemRow.quantity > approvedQty) {
                    const name = indent?.productName || indent?.product_name || itemRow.indentNumber;
                    qtyErrors.push(`Qty (${itemRow.quantity}) exceeds approved qty (${approvedQty}) for ${name}.`);
                }
            });
            if (qtyErrors.length > 0) {
                qtyErrors.forEach(err => toast.error(err));
                return;
            }
        }

        // Stock Validation (skipped in revise mode — already checked at PO creation)
        const stockErrors: string[] = [];
        if (mode !== 'revise') values.indents.forEach((itemRow) => {
            const indent = subIndentSheetData.find((i: any) =>
                itemRow.id ? i.id === itemRow.id : (i.subIndentNumber || i.indentNumber || i.indent_number) === itemRow.indentNumber
            );
            const itemName = indent?.productName || indent?.product_name || '';
            // Store stock is shared across departments
            const stock = (inventoryData.find(i => i.itemName?.toLowerCase().trim() === itemName.toLowerCase().trim())
                ?.stockByDepartment ?? []).reduce((sum, d) => sum + d.qty, 0);
            const indentType = indent?.indentType || '';
            const isPurchase = indentType.toLowerCase().includes('purchase');

            if (!isPurchase && itemRow.quantity > stock) {
                let errorMsg = `Insufficient stocks for ${itemName} (Available: ${stock})`;
                if (indentType.toLowerCase().includes('store out')) {
                    errorMsg += `. Please change Indent Type to "Purchase" instead of "${indentType}".`;
                }
                stockErrors.push(errorMsg);
            }
        });

        if (stockErrors.length > 0) {
            stockErrors.forEach(err => toast.error(err));
            return;
        }

        try {
            // Resolve the PO number authoritatively at submit time. In create mode we
            // re-derive it from the live DB (not the cached form value) so two POs
            // created back-to-back can't share a number and merge into one PO — which
            // is what produced PO copies showing only part of the line items.
            let poNumber: string;
            if (mode === 'create') {
                const selectedFirmName = selectedPrimaryIndent?.firm;
                const selectedFirmAlias = firms.find((f: any) => f.firm_name === selectedFirmName)?.alias ?? selectedFirmName;
                const fresh = await fetchNextPONumber(selectedFirmAlias, values.poDate);
                poNumber = fresh?.poNumber || values.poNumber;
            } else {
                poNumber = incrementPoRevision(values.poNumber, poMasterSheetData as PoMasterSheet[]);
            }

            // Fetch all indents and approvals associated with this PO to ensure we have correct data and IDs
            const indentIds = values.indents.map(i => i.id).filter(Boolean);
            const baseIndentNumbers = Array.from(new Set(
                values.indents.map(i => {
                    const matchedItem = subIndentSheetData.find((s: any) => s.id === i.id || s.subIndentNumber === i.indentNumber);
                    return matchedItem?.baseIndentNumber || (i.indentNumber ? i.indentNumber.replace(/[A-Z]$/, '') : i.indentNumber);
                })
            ));

            const [allIndentsForPO, approvals] = await Promise.all([
                indentIds.length > 0
                    ? fetchFromSupabasePaginated(
                        'indent',
                        '*',
                        { column: 'id', options: { ascending: true } },
                        (q) => q.in('id', indentIds)
                    )
                    : fetchFromSupabasePaginated(
                        'indent',
                        '*',
                        { column: 'id', options: { ascending: true } },
                        (q) => q.in('indentNumber', baseIndentNumbers)
                    ),
                fetchFromSupabasePaginated(
                    'three_party_approval',
                    '*',
                    { column: 'id', options: { ascending: true } },
                    (q) => indentIds.length > 0 ? q.in('indent_id', indentIds) : q.in('indentNumber', baseIndentNumbers)
                )
            ]);

            // Enrich the fetched indents with approval data (same logic as enrichAndSetData)
            const enrichedFetchedIndents = allIndentsForPO.map((indent: any) => {
                const approval = (approvals || []).find((a: any) =>
                    (a.indent_id || a.indentId) === indent.id
                ) || (approvals || []).find((a: any) =>
                    (a.indentNumber || a.indent_number) === (indent.indentNumber || indent.indent_number)
                );
                return {
                    ...indent,
                    approvedQuantity: indent.approvedQuantity || indent.approved_quantity || indent.quantity || 0,
                    approvedRate: approval?.approvedRate ?? indent.approvedRate ?? 0,
                };
            });

            const grandTotal = calculateGrandTotal(
                values.indents.map((indent) => ({
                    quantity: Number(indent.quantity) || 0,
                    rate: Number(indent.rate) || 0,
                    discountPercent: Number(indent?.discount) || 0,
                    gstPercent: Number(indent.gst) || 0,
                }))
            );

            // Insert PO data into Supabase
            const poData: Partial<PoMasterSheet>[] = values.indents.map((v) => {
                const indent = enrichedFetchedIndents.find((i: any) => v.id ? i.id === v.id : (i.indentNumber === v.indentNumber || i.indentNumber === v.indentNumber.replace(/[A-Z]$/, ''))) ||
                    poMasterSheetData.find((p: any) => v.poItemId ? p.id === v.poItemId : (p.internalCode || p.indent_number) === v.indentNumber && (p.poNumber || p.po_number) === values.poNumber);

                return {
                    createdAt: new Date(),
                    partyName: values.supplierName,
                    poNumber: poNumber,
                    internalCode: v.indentNumber,
                    product: indent?.productName || indent?.product_name || indent?.product || '',
                    description: v.description ?? values.description,
                    quantity: v.quantity,
                    unit: indent?.uom || indent?.unit || '',
                    rate: Number(v.rate) || 0,
                    amount: calculateTotal(
                        Number(v.rate) || 0,
                        v.gst,
                        v.discount || 0,
                        v.quantity
                    ),
                    totalPOAmount: grandTotal,
                    preparedBy: values.preparedBy,
                    approvedBy: values.approvedBy,
                    transportationType: values.transportationType,
                    destinationAddress: destinationAddress || null,
                    quotationNumber: values.quotationNumber,
                    quotationDate: values.quotationNumber && values.quotationDate ? new Date(values.quotationDate) : null,
                    enquiryNumber: values.ourEnqNo?.trim() || null,
                    paymentTerm: values.paymentTerm?.trim() || null,
                    enquiryDate: values.ourEnqNo?.trim() && values.enquiryDate ? new Date(values.enquiryDate) : null,
                    term1: values.terms[0] || null,
                    term2: values.terms[1] || null,
                    term3: values.terms[2] || null,
                    term4: values.terms[3] || null,
                    term5: values.terms[4] || null,
                    term6: values.terms[5] || null,
                    term7: values.terms[6] || null,
                    term8: values.terms[7] || null,
                    term9: values.terms[8] || null,
                    term10: values.terms[9] || null,
                    discountPercent: v.discount || 0,
                    gstPercent: v.gst,
                    leadTime: values.leadTime || null,
                    indent_number: indent?.indentNumber || indent?.indent_number || v.indentNumber,
                    indent_id: v.id || indent?.id || null,
                    make: v.make || null,
                };
            });

            // Insert each PO record into the database using API
            const poResult = await postToSheet(poData, 'insert', 'PO_MASTER');
            if (!poResult.success) throw new Error((poResult.error as any)?.message || 'Failed to save PO records');

            // Update corresponding indent records to sync with Receive Items and Get Purchase stages
            const indentUpdates: any[] = values.indents.map((v) => {
                const indent = enrichedFetchedIndents.find((i: any) => v.id ? i.id === v.id : (i.indentNumber === v.indentNumber || i.indentNumber === v.indentNumber.replace(/[A-Z]$/, '')));
                return {
                    id: indent.id,
                    indentNumber: indent.indentNumber || indent.indent_number,
                    actual_4: getCurrentFormattedDateTime(), // PO Completion Date (removes from "Pending for PO")
                    // planned_5 (Receive Items) is enabled only after the PO is approved
                    // on the Approval of PO page — not at creation time.
                    po_number: poNumber,
                    po_copy: null,
                    // Admin corrected the firm while revising a rejected PO — fix it at the
                    // source (Indent.firm) so every later stage picks up the right one too.
                    ...(mode === 'revise' && firmOverrideName && firmOverrideName !== indent.firm
                        ? { firm: firmOverrideName }
                        : {}),
                };
            });

            const indentResult = await postToSheet(indentUpdates, 'update', 'INDENT');
            if (!indentResult.success) throw new Error('Failed to update indents');

            toast.success(`Successfully ${mode}d purchase order`);
            if (mode === 'revise' && firmOverrideName) {
                toast.success(`Firm updated to ${firmOverrideName}`);
            }
            updateIndentSheet();
            updatePoMasterSheet();
            updateRelatedSheets();

            // ── WHATSAPP-ONLY PDF (separate from approval PDF lifecycle) ──────────────
            // Generate a brand-new PDF specifically for WhatsApp immediately after the
            // PO is saved.  This does NOT touch po_master.pdf and does NOT interfere
            // with ApprovalPO.tsx or the approval PDF flow in any way.
            // Wrapped in its own try/catch so any failure here cannot break the save.
            try {
                console.log(
                    '%c📱 [CreatePO WhatsApp] Starting WhatsApp PDF generation...',
                    'color: #25d366; font-weight: bold; font-size: 13px;',
                    { poNumber, supplierName: values.supplierName, itemsCount: values.indents.length }
                );

                // Build firm / vendor data the same way ApprovalPO.tsx does it.
                const whatsappFirm = firms.find((f: any) => f.firm_name === displayFirm);
                const whatsappVendor = vendorsData.find((v: any) =>
                    (v.vendor_name || '').trim().toLowerCase() === values.supplierName.trim().toLowerCase()
                );

                const waFirmAddress = (() => {
                    if (!whatsappFirm) return detailsData?.companyAddress || '';
                    const lines = [
                        whatsappFirm.firm_address || '',
                        [whatsappFirm.state, whatsappFirm.pin_code].filter(Boolean).join(' '),
                    ].filter(Boolean);
                    return lines.join('\n') || detailsData?.companyAddress || '';
                })();

                const waCompanyName = whatsappFirm?.firm_name || detailsData?.companyName || displayFirm;

                let waLogoBase64 = '';
                try {
                    const logoBlob = await fetch('/logo.png').then(r => r.blob());
                    waLogoBase64 = await new Promise<string>((resolve) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(reader.result as string);
                        reader.readAsDataURL(logoBlob);
                    });
                } catch { /* logo is optional */ }

                const waProps: POPdfProps = {
                    companyLogo: waLogoBase64,
                    companyName: waCompanyName,
                    companyPhone: whatsappFirm?.mobile || detailsData?.companyPhone || '',
                    companyGstin: whatsappFirm?.firm_gstin || detailsData?.companyGstin || '',
                    companyPan: whatsappFirm?.pan_number || detailsData?.companyPan || '',
                    companyAddress: waFirmAddress,
                    billingAddress: waFirmAddress || detailsData?.billingAddress || '',
                    destinationAddress: destinationAddress || [waCompanyName, waFirmAddress].filter(Boolean).join('\n'),
                    supplierName: values.supplierName,
                    supplierAddress: whatsappVendor?.vendor_address || whatsappVendor?.address || values.supplierAddress || '',
                    supplierGstin: whatsappVendor?.vendor_gstin || whatsappVendor?.gstin || values.gstin || '',
                    orderNumber: poNumber,
                    orderDate: values.poDate ? formatDate(new Date(values.poDate)) : formatDate(new Date()),
                    quotationNumber: values.quotationNumber || '',
                    quotationDate: values.quotationDate ? formatDate(new Date(values.quotationDate)) : '',
                    enqNo: values.ourEnqNo?.trim() || '',
                    paymentTerm: values.paymentTerm?.trim() || '',
                    enqDate: values.ourEnqNo?.trim() && values.enquiryDate ? formatDate(new Date(values.enquiryDate)) : '',
                    description: values.description || '',
                    items: values.indents.map((v) => {
                        const indent = enrichedFetchedIndents.find((i: any) =>
                            v.id ? i.id === v.id : (i.indentNumber === v.indentNumber || i.indentNumber === v.indentNumber.replace(/[A-Z]$/, ''))
                        );
                        const rate = Number(v.rate) || 0;
                        return {
                            internalCode: v.indentNumber,
                            firm: displayFirm,
                            product: indent?.productName || indent?.product_name || indent?.product || '',
                            description: (v.description ?? values.description) || '',
                            quantity: v.quantity,
                            unit: indent?.uom || indent?.unit || '',
                            rate: Number(rate),
                            gst: Number(v.gst || 0),
                            discount: Number(v.discount || 0),
                            amount: calculateTotal(Number(rate), Number(v.gst || 0), Number(v.discount || 0), v.quantity),
                            make: v.make || '',
                        };
                    }),
                    total: grandTotal,
                    gstAmount: 0,
                    grandTotal,
                    terms: values.terms,
                    preparedBy: values.preparedBy,
                    approvedBy: values.approvedBy,
                    transportationType: values.transportationType,
                    firm: displayFirm,
                };

                // Generate the whatsapp_pdf blob
                const whatsappPdfBlob = await pdf(<POPdf {...waProps} />).toBlob();
                // Use a distinct filename so it is clearly identifiable in S3
                const safePoNumber = poNumber.replace(/[^a-zA-Z0-9-]/g, '_');
                const whatsappPdfFile = new File(
                    [whatsappPdfBlob],
                    `whatsapp_pdf_${safePoNumber}.pdf`,
                    { type: 'application/pdf' }
                );

                // Upload to S3 under the 'whatsapp_pdf' folder (separate from approval PDFs)
                const whatsappPdfUrl = await uploadFile(
                    whatsappPdfFile,
                    'whatsapp_pdf'
                );

                console.log(
                    '%c📱 [CreatePO WhatsApp] PDF uploaded to S3:',
                    'color: #25d366; font-weight: bold;',
                    whatsappPdfUrl
                );

                // Send WhatsApp with the new URL as template {{3}}
                const waResult = await sendWhatsAppPdfForPO(poNumber, whatsappPdfUrl);
                if (waResult.success) {
                    toast.success('WhatsApp notification sent with PO PDF');
                    console.log('%c✅ [CreatePO WhatsApp] WhatsApp notification flow complete!', 'color: #25d366; font-weight: bold;');
                } else {
                    console.error('❌ [CreatePO WhatsApp] Send failed:', waResult.error);
                    // Non-fatal — PO was already saved successfully
                    toast.warning('PO saved. WhatsApp notification could not be sent.');
                }
            } catch (waPdfErr: any) {
                // Non-fatal — the PO is already saved, only the WhatsApp step failed
                console.error('❌ [CreatePO WhatsApp] Generation/upload/send failed:', waPdfErr);
                toast.warning('PO saved. WhatsApp PDF could not be sent: ' + waPdfErr.message);
            }
            // ── END WHATSAPP-ONLY PDF ─────────────────────────────────────────────────

            // Refresh data after submission
            const [updatedIndents, updatedApprovals] = await Promise.all([
                fetchFromSupabasePaginated(
                    'indent',
                    '*',
                    { column: 'planned_4', options: { ascending: false } },
                    (q) => q.not('planned_4', 'is', null).is('actual_4', null)
                ),
                fetchFromSupabasePaginated('three_party_approval', '*')
            ]);

            enrichAndSetData(updatedIndents || [], updatedApprovals || [], null as any, null, null as any);
            form.reset();
        } catch (e: any) {
            console.log(e);
            toast.error(`Failed to ${mode} purchase order: ${e.message}`);
        }
    }

    function onError(e: any) {
        console.log(e);
        toast.error('Please fill all required fields');
    }

    return (
        <div className="grid place-items-center w-full min-w-0 bg-gradient-to-br from-blue-100 via-purple-50 to-blue-50 rounder-md">
            <div className="flex justify-between items-center w-full p-5">
                <div className="flex gap-2 items-center">
                    <FilePlus2 size={50} className="text-primary" />
                    <div>
                        <h1 className="text-2xl font-bold text-primary">Create or Revise PO</h1>
                        <p className="text-muted-foreground text-sm">
                            Create purchase order for indends or revise previous orders
                        </p>
                    </div>
                </div>
                <SidebarTrigger />
            </div>
            <div className="sm:p-4 w-full">
                <div className="w-full">
                    <Tabs
                        defaultValue="create"
                        onValueChange={(v) => setMode(v === 'create' ? v : 'revise')}
                    >
                        <TabsList className="h-10 w-full rounded-none">
                            <TabsTrigger value="create">Create</TabsTrigger>
                            <TabsTrigger value="revise">Revise</TabsTrigger>
                        </TabsList>
                    </Tabs>
                </div>
                <Form {...form}>
                    <form
                        onSubmit={form.handleSubmit(onSubmit, onError)}
                        className="flex flex-col items-center"
                    >
                        <div className="space-y-4 p-4 w-full bg-white shadow-md rounded-sm">
                            <div className="flex flex-col gap-3 bg-blue-50 p-4 rounded">
                                {mode === 'revise' && isAdmin && poNumber && (
                                    <div className="flex items-center justify-end gap-2">
                                        <span className="text-xs font-medium text-muted-foreground">Firm</span>
                                        <Select
                                            value={firmOverrideName || 'default'}
                                            onValueChange={(v) => setFirmOverrideName(v === 'default' ? '' : v)}
                                        >
                                            <SelectTrigger size="sm" className="w-[260px] bg-white">
                                                <SelectValue placeholder="Change firm" />
                                            </SelectTrigger>
                                            <SelectContent className="z-[150] max-h-[300px]">
                                                <SelectItem value="default">{originalFirm} (Current)</SelectItem>
                                                {firms
                                                    .filter((f: any) => f.isActive !== false && f.firm_name !== originalFirm)
                                                    .map((f: any) => (
                                                        <SelectItem key={f.firm_id} value={f.firm_name}>{f.firm_name}</SelectItem>
                                                    ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                )}
                                <div className="flex items-center justify-center gap-4">
                                    <img
                                        src="/logo.png"
                                        alt="Company Logo"
                                        className="w-20 h-20 object-contain"
                                    />
                                    <div className="text-center">
                                        <h1 className="text-2xl font-bold">{displayFirm}</h1>
                                        <div>
                                            <p className="text-sm">
                                                {selectedFirmAddress || 'Banari, Janjgir Champa-495668, Chhattisgarh'}
                                            </p>
                                            <p className="text-sm">Phone No: {selectedFirmData?.mobile || '+919993023243'}</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <hr />
                            <h2 className="text-center font-bold text-lg">Purchase Order</h2>
                            <hr />

                            <div className="grid gap-4 px-4 py-2 text-foreground/80">
                                <div className="grid grid-cols-2 gap-4">
                                    <FormField
                                        control={form.control}
                                        name="poNumber"
                                        render={({ field }) => (
                                            <FormItem>
                                                {mode === 'create' ? (
                                                    <>
                                                        <FormLabel>PO Number</FormLabel>
                                                        <FormControl>
                                                            <Input
                                                                className="h-9"
                                                                readOnly
                                                                placeholder="Enter PO number"
                                                                {...field}
                                                            />
                                                        </FormControl>
                                                    </>
                                                ) : (
                                                    <FormControl>
                                                        <Select
                                                            onValueChange={field.onChange}
                                                            value={field.value}
                                                        >
                                                            <FormLabel>PO Number <span className="text-red-500">*</span></FormLabel>
                                                            <FormControl>
                                                                <SelectTrigger
                                                                    size="sm"
                                                                    className="w-full"
                                                                >
                                                                    <SelectValue placeholder="Select PO" />
                                                                </SelectTrigger>
                                                            </FormControl>
                                                            <SelectContent>
                                                                {filterUniquePoNumbers(
                                                                    poMasterSheetData.filter((i: any) => {
                                                                        const poNum = i.poNumber || i.po_number;
                                                                        if (receivedPoNumbers.has(poNum)) return false;
                                                                        // Only rejected POs can be revised
                                                                        if ((i.approvalStatus || i.approval_status) !== 'Rejected') return false;
                                                                        // internalCode can carry a split suffix (e.g. "SI-2106D" for indent "SI-2106"),
                                                                        // so match by indent_id first, then by the number with the suffix stripped.
                                                                        const indentId = i.indent_id ?? i.indentId;
                                                                        const indentNum = i.internalCode || i.internal_code || i.indent_number;
                                                                        const baseIndentNum = String(indentNum || '').replace(/(?<=\d)[A-Za-z]+$/, '');
                                                                        const matchedIndent = (indentId != null && allIndentsData.find((ind: any) => ind.id === indentId)) ||
                                                                            allIndentsData.find((ind: any) => {
                                                                                const n = ind.indentNumber || ind.indent_number;
                                                                                return n === indentNum || n === baseIndentNum;
                                                                            });
                                                                        if (!matchedIndent) return false;
                                                                        return (matchedIndent.indentType || matchedIndent.indent_type || '')
                                                                            .toLowerCase()
                                                                            .includes('purchase');
                                                                    })
                                                                ).map((i: any, k) => {
                                                                    const poNumDisplay = i.poNumber || i.po_number;
                                                                    return (
                                                                        <SelectItem
                                                                            key={k}
                                                                            value={poNumDisplay}
                                                                        >
                                                                            {poNumDisplay}
                                                                        </SelectItem>
                                                                    )
                                                                })}
                                                            </SelectContent>
                                                        </Select>
                                                    </FormControl>
                                                )}
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="poDate"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>PO Date</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        className="h-9"
                                                        type="date"
                                                        value={
                                                            field.value
                                                                ? field.value
                                                                    .toISOString()
                                                                    .split('T')[0]
                                                                : ''
                                                        }
                                                        onChange={(e) =>
                                                            field.onChange(
                                                                e.target.value
                                                                    ? new Date(e.target.value)
                                                                    : undefined
                                                            )
                                                        }
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                </div>

                                {/* Rejection Reason Alert Box */}
                                {selectedPoRejectionReason && (
                                    <div className="bg-destructive/10 border border-destructive/20 text-destructive rounded-lg px-4 py-3 text-xs flex flex-col gap-1.5 animate-in fade-in duration-200">
                                        <div className="font-semibold uppercase tracking-wider text-[10px] text-red-500">Rejection Reason</div>
                                        <div className="font-medium">{selectedPoRejectionReason}</div>
                                    </div>
                                )}

                                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                                    {mode === 'create' && (
                                        <FormField
                                            control={form.control}
                                            name="indentNames"
                                            render={({ field }) => {
                                                const selected: string[] = field.value || [];
                                                const available = indentGroups.filter(
                                                    (g) => !selected.includes(g.indentNumber)
                                                );
                                                const addIndent = (name: string) => {
                                                    if (name && !selected.includes(name)) {
                                                        field.onChange([...selected, name]);
                                                    }
                                                };
                                                const removeIndent = (name: string) => {
                                                    if (vendor) {
                                                        manuallyClearedVendorRef.current = vendor;
                                                    }
                                                    field.onChange(selected.filter((s) => s !== name));
                                                };
                                                return (
                                                    <FormItem>
                                                        <FormLabel>Indent Name</FormLabel>
                                                        <Select value="" onValueChange={addIndent}>
                                                            <FormControl>
                                                                <SelectTrigger size="sm" className="w-full">
                                                                    <SelectValue placeholder="Select indent" />
                                                                </SelectTrigger>
                                                            </FormControl>
                                                            <SearchableSelectContent searchPlaceholder="Search indents...">
                                                                {available.length > 0 ? (
                                                                    available.map((g, k: number) => (
                                                                        <SelectItem key={k} value={g.indentNumber}>
                                                                            <span className="font-semibold text-foreground">{g.indentNumber}</span>
                                                                            {g.vendorName ? <span className="text-muted-foreground"> — {g.vendorName}</span> : ''}
                                                                            {g.firstProductName ? (
                                                                                <span className="text-xs text-muted-foreground ml-1 font-normal">
                                                                                    ({g.firstProductName}{g.itemCount > 1 ? ` +${g.itemCount - 1} more` : ''})
                                                                                </span>
                                                                            ) : ''}
                                                                        </SelectItem>
                                                                    ))
                                                                ) : (
                                                                    <p className="px-2 py-1.5 text-sm text-muted-foreground">
                                                                        {selected.length > 0 ? 'No more indents' : 'No indents available'}
                                                                    </p>
                                                                )}
                                                            </SearchableSelectContent>
                                                        </Select>
                                                        {selected.length > 0 && (
                                                            <div className="flex flex-wrap gap-2 pt-2">
                                                                {selected.map((name: string) => (
                                                                    <span
                                                                        key={name}
                                                                        className="inline-flex items-center gap-1.5 rounded-full border bg-secondary px-3 py-1 text-xs font-medium"
                                                                    >
                                                                        {name}
                                                                        <button
                                                                            type="button"
                                                                            className="text-muted-foreground hover:text-destructive transition-colors"
                                                                            onClick={() => removeIndent(name)}
                                                                        >
                                                                            ×
                                                                        </button>
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </FormItem>
                                                );
                                            }}
                                        />
                                    )}
                                    <FormField
                                        control={form.control}
                                        name="supplierName"
                                        render={({ field }) => (
                                            <FormItem>
                                                {mode === 'create' ? (
                                                    <>
                                                        <FormLabel>Vendor Name <span className="text-red-500">*</span></FormLabel>
                                                        <FormControl>
                                                            <Select
                                                                onValueChange={field.onChange}
                                                                value={field.value}
                                                                disabled={!!indentNames?.length || loading}
                                                            >
                                                                <SelectTrigger
                                                                    size="sm"
                                                                    className="w-full"
                                                                >
                                                                    <SelectValue placeholder={loading ? 'Loading vendors…' : 'Select vendor'} />
                                                                </SelectTrigger>
                                                                <SelectContent>
                                                                    {!subIndentSheetData.some((i: any) => i.approvedVendorName || i.approved_vendor_name) && (
                                                                        <div className="px-3 py-2 text-sm text-muted-foreground">No vendors pending for PO</div>
                                                                    )}
                                                                    {[
                                                                        ...new Map(
                                                                            subIndentSheetData
                                                                                .filter(
                                                                                    (i: any) =>
                                                                                        (i.approvedVendorName || i.approved_vendor_name) &&
                                                                                        (i.approvedVendorName || i.approved_vendor_name) !== ''
                                                                                )
                                                                                .map((i: any) => [i.approvedVendorName || i.approved_vendor_name, i])
                                                                        ).values()
                                                                    ].map((i: any, k) => (
                                                                        <SelectItem key={k} value={i.approvedVendorName || i.approved_vendor_name}>
                                                                            {i.approvedVendorName || i.approved_vendor_name}
                                                                        </SelectItem>
                                                                    ))}
                                                                </SelectContent>
                                                            </Select>
                                                        </FormControl>
                                                    </>
                                                ) : (
                                                    <>
                                                        <FormLabel>Vendor Name<span className="text-red-500">*</span></FormLabel>
                                                        <FormControl>
                                                            <Select
                                                                value={field.value}
                                                                disabled={!poNumber}
                                                                onValueChange={(name) => {
                                                                    field.onChange(name);
                                                                    // Auto-fill address / GSTIN from the vendor master.
                                                                    const v = vendorsData.find((x: any) =>
                                                                        (x.vendor_name || x.vendorName)?.trim().toLowerCase() === name.trim().toLowerCase()
                                                                    );
                                                                    form.setValue('supplierAddress', v?.vendor_address || v?.address || '');
                                                                    form.setValue('gstin', v?.vendor_gstin || v?.gstin || '');
                                                                }}
                                                            >
                                                                <SelectTrigger size="sm" className="w-full">
                                                                    <SelectValue placeholder={poNumber ? 'Select vendor' : 'Select PO first'} />
                                                                </SelectTrigger>
                                                                <SearchableSelectContent searchPlaceholder="Search vendors...">
                                                                    {vendorsData
                                                                        .filter((v: any) => v.vendor_name)
                                                                        .map((v: any) => (
                                                                            <SelectItem key={v.vendor_name} value={v.vendor_name}>
                                                                                {v.vendor_name}
                                                                            </SelectItem>
                                                                        ))}
                                                                </SearchableSelectContent>
                                                            </Select>
                                                        </FormControl>
                                                    </>
                                                )}
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="supplierAddress"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Vendor Address<span className="text-red-500">*</span></FormLabel>
                                                <FormControl>
                                                    <Input
                                                        className={cn("h-9", (mode === 'revise' || !!vendor) && "bg-muted cursor-not-allowed")}
                                                        readOnly={mode === 'revise' || !!vendor}
                                                        placeholder="Enter vendor address"
                                                        {...field}
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="gstin"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>GSTIN<span className="text-red-500">*</span></FormLabel>
                                                <FormControl>
                                                    <Input
                                                        className={cn("h-9", (mode === 'revise' || !!vendor) && "bg-muted cursor-not-allowed")}
                                                        readOnly={mode === 'revise' || !!vendor}
                                                        placeholder="Enter GSTIN"
                                                        {...field}
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="quotationNumber"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Quotation</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        className="h-9"
                                                        placeholder="Enter quotation number"
                                                        {...field}
                                                        value={field.value || ''}
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="quotationDate"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Quotation Date</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        className="h-9"
                                                        type="date"
                                                        value={field.value ? field.value.toISOString().split('T')[0] : ''}
                                                        onChange={(e) => field.onChange(e.target.value ? new Date(e.target.value) : undefined)}
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="ourEnqNo"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Enquiry No.</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        className="h-9"
                                                        placeholder="Enter enquiry number"
                                                        {...field}
                                                        value={field.value || ''}
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="enquiryDate"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Enquiry Date</FormLabel>
                                                <FormControl>
                                                    <Input
                                                        className="h-9"
                                                        type="date"
                                                        value={
                                                            field.value
                                                                ? field.value
                                                                    .toISOString()
                                                                    .split('T')[0]
                                                                : ''
                                                        }
                                                        onChange={(e) =>
                                                            field.onChange(
                                                                e.target.value
                                                                    ? new Date(e.target.value)
                                                                    : undefined
                                                            )
                                                        }
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={form.control}
                                        name="paymentTerm"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Mode / Terms of Payment</FormLabel>
                                                <Clearable show={!!field.value} onClear={() => field.onChange('')}>
                                                    <Select value={field.value || ''} onValueChange={field.onChange}>
                                                        <FormControl>
                                                            <SelectTrigger size="sm" className="w-full">
                                                                <SelectValue placeholder="Select payment term" />
                                                            </SelectTrigger>
                                                        </FormControl>
                                                        <SearchableSelectContent searchPlaceholder="Search payment terms...">
                                                            {/* Keeps a saved term visible even if it is no longer in the master */}
                                                            {field.value && !paymentTermOptions.includes(field.value) && (
                                                                <SelectItem value={field.value}>{field.value}</SelectItem>
                                                            )}
                                                            {paymentTermOptions.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                                                        </SearchableSelectContent>
                                                    </Select>
                                                </Clearable>
                                            </FormItem>
                                        )}
                                    />
                                </div>
                            </div>

                            <hr />

                            <div className="grid md:grid-cols-3 gap-3">
                                <Card className="p-0 gap-0 shadow-xs rounded-[3px]">
                                    <CardHeader className="bg-muted px-5 py-2">
                                        <CardTitle className="text-center">
                                            Our Commercial Details
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent className="p-5 text-sm">
                                        <p>
                                            <span className="font-medium">GSTIN: </span>
                                            {selectedFirmData?.firm_gstin || detailsData?.companyGstin || detailsData?.company_gstin || '21AACCJ1154B1ZG'}
                                        </p>
                                        <p>
                                            <span className="font-medium">Pan No: </span>
                                            {selectedFirmData?.pan_number || detailsData?.companyPan || detailsData?.company_pan || 'AACCJ1154B'}
                                        </p>
                                    </CardContent>
                                </Card>
                                <Card className="p-0 gap-0 shadow-xs rounded-[3px]">
                                    <CardHeader className="bg-muted px-5 py-2">
                                        <CardTitle className="text-center">
                                            Billing Address
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent className="p-5 text-sm">
                                        <p className="font-medium">M/S {displayFirm}</p>
                                        <p className="whitespace-pre-wrap">
                                            {selectedFirmAddress || 'Banari, Janjgir Champa-495668, Chhattisgarh'}
                                        </p>
                                    </CardContent>
                                </Card>
                                <Card className="p-0 gap-0 shadow-xs rounded-[3px]">
                                    <CardHeader className="bg-muted px-5 py-2">
                                        <CardTitle className="text-center flex items-center justify-between">
                                            Destination Address
                                            {!isEditingDestination && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={handleDestinationEdit}
                                                    className="h-6 w-6 p-0 hover:bg-gray-200"
                                                >
                                                    <Pencil size={14} className="text-gray-600" />
                                                </Button>
                                            )}
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent className="p-5 text-sm">
                                        {isEditingDestination ? (
                                            <div className="flex flex-col gap-2">
                                                <Textarea
                                                    value={destinationAddress}
                                                    onChange={(e) => setDestinationAddress(e.target.value)}
                                                    className="min-h-[80px] text-sm"
                                                    placeholder="Enter destination address"
                                                    autoFocus
                                                />
                                                <div className="flex justify-end gap-2 mt-1">
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={handleDestinationCancel}
                                                        className="h-7 px-2 text-xs text-red-500 hover:bg-red-50 hover:text-red-600 border-red-200"
                                                    >
                                                        <X size={14} className="mr-1" /> Cancel
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="default"
                                                        size="sm"
                                                        onClick={handleDestinationSave}
                                                        className="h-7 px-2 text-xs bg-green-600 hover:bg-green-700 text-white"
                                                    >
                                                        <Save size={14} className="mr-1" /> Save
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : (
                                            <p className="whitespace-pre-wrap">{destinationAddress}</p>
                                        )}
                                    </CardContent>
                                </Card>
                            </div>

                            <hr />

                            <div>
                                <FormField
                                    control={form.control}
                                    name="description"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>Description</FormLabel>
                                            <FormControl>
                                                <Textarea
                                                    placeholder="Enter message"
                                                    className="resize-y" // or "resize-y" to allow vertical resizing
                                                    {...field}
                                                />
                                            </FormControl>
                                        </FormItem>
                                    )}
                                />
                            </div>

                            <hr />

                            <div className="mx-4 overflow-x-auto">
                                <Table containerClassName="min-w-max">
                                    <TableHeader>
                                        <TableRow className="text-xs">
                                            <TableHead className="px-2 py-1 whitespace-nowrap">S/N</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Internal Code</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Firm</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Product</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Description</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Qty</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Unit</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Rate</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">GST (%)</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Disc (%)</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Disc Amt</TableHead>
                                            <TableHead className="px-2 py-1 whitespace-nowrap">Make</TableHead>
                                            <TableHead className="px-2 py-1"></TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {itemsArray.fields.map((field, index) => {
                                            const value = indents[index];
                                            const indent = subIndentSheetData.find(
                                                (i: any) => value.id ? i.id === value.id : (i.subIndentNumber || i.indentNumber || i.indent_number) === value.indentNumber
                                            ) || poMasterSheetData.find(
                                                (p: any) => value.poItemId ? p.id === value.poItemId : (p.internalCode || p.internal_code || p.indent_number) === value.indentNumber && (p.poNumber || p.po_number) === poNumber
                                            );
                                            return (
                                                <TableRow key={field.id} className="text-xs">
                                                    <TableCell className="px-2 py-1">{index + 1}</TableCell>
                                                    <TableCell className="px-2 py-1 whitespace-nowrap">{indent?.subIndentNumber || indent?.indentNumber || indent?.indent_number || indent?.internalCode || indent?.internal_code || value.indentNumber}</TableCell>
                                                    <TableCell className="px-2 py-1 whitespace-nowrap" title={indent?.firm}>{formatFirmName(indent?.firm || 'N/A')}</TableCell>
                                                    <TableCell className="px-2 py-1 whitespace-nowrap">
                                                        {(() => {
                                                            const name = indent?.productName || indent?.product_name || indent?.product || '';
                                                            if (!name) return null;
                                                            return (
                                                                <button
                                                                    type="button"
                                                                    title="View product details, stock and purchase history"
                                                                    className="font-medium text-blue-600 underline-offset-2 hover:underline"
                                                                    onClick={() => {
                                                                        const match = inventoryData.find(i => i.itemName?.toLowerCase().trim() === name.toLowerCase().trim());
                                                                        setProductPopup({
                                                                            name,
                                                                            qty: Number(value?.quantity) || 0,
                                                                            rate: Number(value?.rate) || 0,
                                                                            unit: indent?.uom || indent?.unit || '',
                                                                            inventoryId: match ? (match.inventoryId ?? match.id ?? null) : null,
                                                                        });
                                                                    }}
                                                                >
                                                                    {name}
                                                                </button>
                                                            );
                                                        })()}
                                                        <MakeText make={indent?.indent ? indent.indent.make : indent?.make} />
                                                    </TableCell>
                                                    {mode === 'revise' ? (
                                                        <TableCell className="px-2 py-1 min-w-[200px]">
                                                            <FormField
                                                                control={form.control}
                                                                name={`indents.${index}.description`}
                                                                render={({ field: descField }) => (
                                                                    <FormItem className="space-y-0">
                                                                        <FormControl>
                                                                            <Textarea
                                                                                rows={2}
                                                                                className="min-h-0 resize-y p-1 text-xs"
                                                                                placeholder="Description"
                                                                                {...descField}
                                                                                value={descField.value ?? ''}
                                                                            />
                                                                        </FormControl>
                                                                    </FormItem>
                                                                )}
                                                            />
                                                        </TableCell>
                                                    ) : (
                                                        <TableCell className="px-2 py-1 max-w-[160px] truncate">
                                                            {indent?.specifications || indent?.description || (
                                                                <span className="text-muted-foreground">—</span>
                                                            )}
                                                        </TableCell>
                                                    )}
                                                    <TableCell className="px-2 py-1">
                                                        <FormField
                                                            control={form.control}
                                                            name={`indents.${index}.quantity`}
                                                            render={({ field: indentField }) => {
                                                                const stock = (inventoryData.find(i => i.itemName?.toLowerCase().trim() === (indent?.productName || indent?.product_name || '').toLowerCase().trim())
                                                                    ?.stockByDepartment ?? []).reduce((sum, d) => sum + d.qty, 0);
                                                                const indentType = indent?.indentType || '';
                                                                const isPurchase = indentType.toLowerCase().includes('purchase');
                                                                const isInsufficient = mode !== 'revise' && !isPurchase && Number(indentField.value) > stock;
                                                                const approvedQty = Number(indent?.approvedQuantity || indent?.approved_quantity || 0);
                                                                const exceedsApproved = approvedQty > 0 && Number(indentField.value) > approvedQty;
                                                                const isInvalid = isInsufficient || exceedsApproved;

                                                                return (
                                                                    <FormItem className="space-y-0">
                                                                        <FormControl>
                                                                            <Input
                                                                                type="number"
                                                                                step="any"
                                                                                className={cn(
                                                                                    "rounded-sm h-7 w-20 p-0 text-center text-xs",
                                                                                    isInvalid && "border-red-500 focus-visible:ring-red-500"
                                                                                )}
                                                                                onFocus={(e) => e.target.select()}
                                                                                {...indentField}
                                                                            />
                                                                        </FormControl>
                                                                        {isInsufficient && (
                                                                            <p className="text-[10px] text-red-500 mt-0.5 leading-tight">
                                                                                Insufficient stocks for "{indent?.productName || indent?.product_name}".
                                                                                {indentType.toLowerCase().includes('store out') && (
                                                                                    <span> Please change Indent Type to "Purchase".</span>
                                                                                )}
                                                                            </p>
                                                                        )}
                                                                        {exceedsApproved && (
                                                                            <p className="text-[10px] text-red-500 mt-0.5 leading-tight">
                                                                                Cannot exceed approved qty ({approvedQty})
                                                                            </p>
                                                                        )}
                                                                    </FormItem>
                                                                );
                                                            }}
                                                        />
                                                    </TableCell>
                                                    <TableCell className="px-2 py-1">{indent?.uom || indent?.unit}</TableCell>
                                                    <TableCell className="px-2 py-1">
                                                        <FormField
                                                            control={form.control}
                                                            name={`indents.${index}.rate`}
                                                            render={({ field: indentField }) => (
                                                                <FormItem className="space-y-0">
                                                                    <FormControl>
                                                                        <Input
                                                                            type="number"
                                                                            step="any"
                                                                            className="rounded-sm h-7 w-20 p-0 text-center text-xs"
                                                                            onFocus={(e) => e.target.select()}
                                                                            {...indentField}
                                                                        />
                                                                    </FormControl>
                                                                </FormItem>
                                                            )}
                                                        />
                                                    </TableCell>
                                                    <TableCell className="px-2 py-1">
                                                        <FormField
                                                            control={form.control}
                                                            name={`indents.${index}.gst`}
                                                            render={({ field: indentField }) => (
                                                                <FormItem className="flex justify-center items-center gap-1">
                                                                    <FormControl>
                                                                        <Input
                                                                            type="number"
                                                                            step="any"
                                                                            className="rounded-sm h-7 w-14 p-0 text-center text-xs"
                                                                            onFocus={(e) => e.target.select()}
                                                                            {...indentField}
                                                                        />
                                                                    </FormControl>
                                                                    %
                                                                </FormItem>
                                                            )}
                                                        />
                                                    </TableCell>
                                                    <TableCell className="px-2 py-1">
                                                        <FormField
                                                            control={form.control}
                                                            name={`indents.${index}.discount`}
                                                            render={({ field: indentField }) => {
                                                                const currentRate = Number(form.getValues(`indents.${index}.rate` as any)) || Number(indent?.approvedRate || indent?.approved_rate || indent?.rate || 0);
                                                                const currentQty = Number(form.getValues(`indents.${index}.quantity` as any)) || 0;
                                                                const baseAmt = currentRate * currentQty;
                                                                return (
                                                                    <FormItem className="flex justify-center items-center">
                                                                        <FormControl>
                                                                            <Input
                                                                                type="number"
                                                                                step="any"
                                                                                className="rounded-sm h-7 w-14 p-0 text-center text-xs"
                                                                                max="100"
                                                                                value={indentField.value}
                                                                                onFocus={(e) => e.target.select()}
                                                                                onChange={(e) => {
                                                                                    const pct = Number(e.target.value) || 0;
                                                                                    indentField.onChange(pct);
                                                                                    form.setValue(`indents.${index}.discountAmount` as any, parseFloat(((baseAmt * pct) / 100).toFixed(2)));
                                                                                }}
                                                                            />
                                                                        </FormControl>{' '}%
                                                                    </FormItem>
                                                                );
                                                            }}
                                                        />
                                                    </TableCell>
                                                    <TableCell className="px-2 py-1">
                                                        <FormField
                                                            control={form.control}
                                                            name={`indents.${index}.discountAmount`}
                                                            render={({ field: indentField }) => {
                                                                const currentRate = Number(form.getValues(`indents.${index}.rate` as any)) || Number(indent?.approvedRate || indent?.approved_rate || indent?.rate || 0);
                                                                const currentQty = Number(form.getValues(`indents.${index}.quantity` as any)) || 0;
                                                                const baseAmt = currentRate * currentQty;
                                                                return (
                                                                    <FormItem className="flex justify-center items-center">
                                                                        <FormControl>
                                                                            <Input
                                                                                type="number"
                                                                                step="any"
                                                                                className="rounded-sm h-7 w-20 p-0 text-center text-xs"
                                                                                value={indentField.value}
                                                                                onFocus={(e) => e.target.select()}
                                                                                onChange={(e) => {
                                                                                    const amt = Number(e.target.value) || 0;
                                                                                    indentField.onChange(amt);
                                                                                    const pct = baseAmt > 0 ? parseFloat(((amt / baseAmt) * 100).toFixed(4)) : 0;
                                                                                    form.setValue(`indents.${index}.discount` as any, pct);
                                                                                }}
                                                                            />
                                                                        </FormControl>
                                                                    </FormItem>
                                                                );
                                                            }}
                                                        />
                                                    </TableCell>
                                                    <TableCell className="px-2 py-1">
                                                        <FormField
                                                            control={form.control}
                                                            name={`indents.${index}.make`}
                                                            render={({ field: indentField }) => {
                                                                const [open, setOpen] = useState(false);
                                                                const [draft, setDraft] = useState(indentField.value || '');
                                                                const handleOpen = () => {
                                                                    setDraft(indentField.value || '');
                                                                    setOpen(true);
                                                                };
                                                                const handleSave = () => {
                                                                    indentField.onChange(draft);
                                                                    setOpen(false);
                                                                };
                                                                return (
                                                                    <FormItem className="space-y-0">
                                                                        <FormControl>
                                                                            <>
                                                                                {/* Clickable display */}
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={handleOpen}
                                                                                    className="flex items-center gap-1 min-w-[64px] max-w-[96px] px-2 py-1 rounded-md border border-dashed border-muted-foreground/40 bg-muted/30 hover:bg-muted/60 hover:border-primary/50 transition-all text-xs text-left group"
                                                                                    title="Click to enter Make"
                                                                                >
                                                                                    <span className={`truncate flex-1 ${indentField.value ? 'text-foreground font-medium' : 'text-muted-foreground italic'}`}>
                                                                                        {indentField.value || 'Add…'}
                                                                                    </span>
                                                                                    <Pencil className="h-2.5 w-2.5 shrink-0 text-muted-foreground group-hover:text-primary transition-colors" />
                                                                                </button>
                                                                                {/* Edit Dialog */}
                                                                                <Dialog open={open} onOpenChange={setOpen}>
                                                                                    <DialogContent className="sm:max-w-md">
                                                                                        <DialogHeader>
                                                                                            <DialogTitle className="flex items-center gap-2">
                                                                                                <Pencil className="h-4 w-4 text-primary" />
                                                                                                Enter Make / Brand
                                                                                            </DialogTitle>
                                                                                        </DialogHeader>
                                                                                        <div className="py-2">
                                                                                            <p className="text-xs text-muted-foreground mb-3">
                                                                                                Enter the manufacturer or brand name for this item. You can type any text or numbers.
                                                                                            </p>
                                                                                            <Input
                                                                                                autoFocus
                                                                                                type="text"
                                                                                                placeholder="e.g. Havells, Anchor, D-Link, 3M…"
                                                                                                className="text-sm h-10"
                                                                                                value={draft}
                                                                                                onChange={(e) => setDraft(e.target.value)}
                                                                                                onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') setOpen(false); }}
                                                                                            />
                                                                                        </div>
                                                                                        <DialogFooter className="gap-2">
                                                                                            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
                                                                                            <Button type="button" size="sm" onClick={handleSave} className="gap-1">
                                                                                                <Save className="h-3.5 w-3.5" /> Save
                                                                                            </Button>
                                                                                        </DialogFooter>
                                                                                    </DialogContent>
                                                                                </Dialog>
                                                                            </>
                                                                        </FormControl>
                                                                    </FormItem>
                                                                );
                                                            }}
                                                        />
                                                    </TableCell>
                                                    <TableCell className="px-2 py-1">
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={(e) => {
                                                                e.preventDefault();
                                                                itemsArray.remove(index);
                                                            }}
                                                        >
                                                            <Trash
                                                                size={16}
                                                                className="text-red-300"
                                                            />
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                                <div className="flex justify-end p-4">
                                    <div className="w-80 rounded-[3px] bg-muted">
                                        <p className="flex px-7 py-2 justify-between">
                                            <span>Total:</span>
                                            <span className="text-end">
                                                {calculateSubtotal(
                                                    indents.map((indentRow) => ({
                                                        quantity: Number(indentRow.quantity) || 0,
                                                        rate: Number(indentRow.rate) || 0,
                                                        discountPercent: Number(indentRow?.discount) || 0,
                                                    }))
                                                )}
                                            </span>
                                        </p>
                                        <hr />
                                        <p className="flex px-7 py-2 justify-between">
                                            <span>GST Amount:</span>
                                            <span className="text-end">
                                                {calculateTotalGst(
                                                    indents.map((indentRow) => ({
                                                        quantity: Number(indentRow.quantity) || 0,
                                                        rate: Number(indentRow.rate) || 0,
                                                        discountPercent: Number(indentRow?.discount) || 0,
                                                        gstPercent: Number(indentRow.gst) || 0,
                                                    }))
                                                )}
                                            </span>
                                        </p>
                                        <hr />
                                        <p className="flex px-7 py-2 justify-between font-bold">
                                            <span>Grand Total:</span>
                                            <span className="text-end">
                                                {calculateGrandTotal(
                                                    indents.map((indentRow) => ({
                                                        quantity: Number(indentRow.quantity) || 0,
                                                        rate: Number(indentRow.rate) || 0,
                                                        discountPercent: Number(indentRow?.discount) || 0,
                                                        gstPercent: Number(indentRow.gst) || 0,
                                                    }))
                                                )}
                                            </span>
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <hr />

                            <div>
                                <p className="text-sm px-3 font-semibold">Terms & Conditions</p>
                                <div>
                                    {termsArray.fields.map((field, index) => {
                                        const write = readOnly === index;
                                        return (
                                            <div className="flex items-start border-b last:border-b-0" key={field.id}>
                                                <span className="px-3 py-1 text-sm">{index + 1}.</span>
                                                <FormField
                                                    control={form.control}
                                                    name={`terms.${index}`}
                                                    render={({ field: termField }) => (
                                                        <FormItem className="w-full py-1">
                                                            {write ? (() => {
                                                                const { heading, subs } = parseTerm(termField.value as string);
                                                                const head = findHead(heading);
                                                                const typed = heading.trim().toLowerCase();
                                                                const usedHeadings = (form.getValues('terms') || [])
                                                                    .filter((_, ti) => ti !== index)
                                                                    .map(t => parseTerm(t).heading.trim().toLowerCase());
                                                                // All master headers not yet used on this PO are suggested; typing narrows the list.
                                                                const suggestions = head
                                                                    ? []
                                                                    : termHeads.filter(t =>
                                                                        !usedHeadings.includes(t.name.trim().toLowerCase()) &&
                                                                        (!typed || t.name.toLowerCase().includes(typed)));
                                                                return (
                                                                    <div className="relative space-y-2">
                                                                        <FormControl>
                                                                            <Input
                                                                                className="h-8"
                                                                                placeholder="Pick a term header from the list, or type your own"
                                                                                autoFocus
                                                                                autoComplete="off"
                                                                                value={heading}
                                                                                onFocus={() => setTermSuggestOpen(true)}
                                                                                onBlur={() => setTermSuggestOpen(false)}
                                                                                onChange={(e) => {
                                                                                    setTermSuggestOpen(true);
                                                                                    // Sub-terms are kept while typing; picking a suggested heading starts fresh.
                                                                                    termField.onChange(buildTerm(e.target.value, subs));
                                                                                }}
                                                                            />
                                                                        </FormControl>
                                                                        {termSuggestOpen && suggestions.length > 0 && (
                                                                            <div className="absolute z-20 top-9 left-0 w-full max-w-md max-h-64 overflow-y-auto rounded-md border bg-popover shadow-md py-1">
                                                                                <p className="px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Term headers</p>
                                                                                {suggestions.map(t => (
                                                                                    <button
                                                                                        key={t.id}
                                                                                        type="button"
                                                                                        className="flex w-full items-center justify-between gap-3 text-left px-3 py-1.5 text-sm hover:bg-muted"
                                                                                        onMouseDown={(e) => {
                                                                                            e.preventDefault();
                                                                                            // Picking a header brings in all its sub-terms ticked; untick any not needed for this PO.
                                                                                            termField.onChange(buildTerm(t.name, t.subTerms || []));
                                                                                            setTermSuggestOpen(false);
                                                                                        }}
                                                                                    >
                                                                                        <span className="truncate">{t.name}</span>
                                                                                        <span className="shrink-0 text-xs text-muted-foreground">
                                                                                            {(t.subTerms || []).length} sub-term{(t.subTerms || []).length === 1 ? '' : 's'}
                                                                                        </span>
                                                                                    </button>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                        {(head || subs.length > 0) && (
                                                                            <div className="rounded-md border bg-muted/30 px-3 py-2 space-y-1.5">
                                                                                <p className="text-xs font-medium text-muted-foreground">
                                                                                    Sub-terms{head ? ` for "${head.name}"` : ''} — tick to include, edit the text for this PO
                                                                                </p>
                                                                                {/* Included sub-terms (editable, in order) */}
                                                                                {subs.map((sub, si) => (
                                                                                    <div key={`s${si}`} className="flex items-center gap-2">
                                                                                        <Checkbox
                                                                                            checked
                                                                                            onCheckedChange={() => termField.onChange(buildTerm(heading, subs.filter((_, j) => j !== si)))}
                                                                                        />
                                                                                        <span className="w-4 text-xs text-muted-foreground">{String.fromCharCode(97 + (si % 26))})</span>
                                                                                        <Input
                                                                                            className="h-7 text-sm"
                                                                                            value={sub}
                                                                                            placeholder="Enter sub-term"
                                                                                            onChange={(e) => termField.onChange(buildTerm(heading, subs.map((x, j) => (j === si ? e.target.value : x))))}
                                                                                        />
                                                                                    </div>
                                                                                ))}
                                                                                {/* Master sub-terms not yet included */}
                                                                                {(head?.subTerms || []).filter(sub => !subs.includes(sub)).map(sub => (
                                                                                    <label key={`m${sub}`} className="flex items-center gap-2 text-sm cursor-pointer text-muted-foreground">
                                                                                        <Checkbox
                                                                                            checked={false}
                                                                                            onCheckedChange={() => termField.onChange(buildTerm(heading, [...subs, sub]))}
                                                                                        />
                                                                                        {sub}
                                                                                    </label>
                                                                                ))}
                                                                                <Button
                                                                                    type="button"
                                                                                    variant="ghost"
                                                                                    size="sm"
                                                                                    className="h-7 px-2 text-xs"
                                                                                    onClick={() => termField.onChange(buildTerm(heading, [...subs, '']))}
                                                                                >
                                                                                    + Add sub-term
                                                                                </Button>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })() : (() => {
                                                                // Read view: first line is the term / heading, further lines are its sub-terms.
                                                                const { heading, subs } = parseTerm(termField.value as string);
                                                                const subTerms = subs.filter(t => t.trim()).map((t, ti) => `${String.fromCharCode(97 + (ti % 26))}) ${t.trim()}`);
                                                                return (
                                                                    <div className="text-sm px-3">
                                                                        <p className={subTerms.length ? 'font-semibold' : ''}>{heading || <span className="text-muted-foreground">—</span>}</p>
                                                                        {subTerms.filter(t => t.trim()).map((sub, si) => (
                                                                            <p key={si} className="pl-5 text-muted-foreground">{sub.trim()}</p>
                                                                        ))}
                                                                    </div>
                                                                );
                                                            })()}
                                                        </FormItem>
                                                    )}
                                                />
                                                <Button
                                                    variant="ghost"
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        if (write) {
                                                            form.setValue(`terms.${index}`, cleanTerm(form.getValues(`terms.${index}`) || ''));
                                                            setReadOnly(-1);
                                                        } else if (readOnly === -1) {
                                                            setReadOnly(index);
                                                        } else {
                                                            toast.error(
                                                                `Please save term ${readOnly + 1} before editing`
                                                            );
                                                        }
                                                    }}
                                                >
                                                    {!write ? (
                                                        <Pencil size={20} />
                                                    ) : (
                                                        <Save size={20} />
                                                    )}
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        if (readOnly === index) setReadOnly(-1);
                                                        termsArray.remove(index);
                                                    }}
                                                >
                                                    <Trash className="text-red-300" size={20} />
                                                </Button>
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="w-full flex justify-end gap-3 p-3">
                                    <Button
                                        className="w-50"
                                        variant="outline"
                                        type="button"
                                        onClick={(e) => {
                                            e.preventDefault();
                                            if (termsArray.fields.length < 11) {
                                                if (readOnly === -1 || readOnly >= termsArray.fields.length) {
                                                    // @ts-ignore
                                                    termsArray.append('');
                                                    setReadOnly(termsArray.fields.length);
                                                } else {
                                                    toast.error(
                                                        `Please save term ${readOnly + 1} before creating`
                                                    );
                                                }
                                            } else {
                                                toast.error('Only 10 terms are allowed');
                                            }
                                        }}
                                    >
                                        Add Term
                                    </Button>
                                </div>
                            </div>

                            <hr />

                            <div className="grid grid-cols-2 xl:grid-cols-5 gap-4 px-4">
                                <FormField
                                    control={form.control}
                                    name="transportationType"
                                    render={({ field }) => (
                                        <FormItem className="flex flex-col">
                                            <FormLabel className="text-xs">Transportation Type<span className="text-red-500">*</span></FormLabel>
                                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                                                <FormControl>
                                                    <SelectTrigger className="h-8 text-xs">
                                                        <SelectValue placeholder="Select type" />
                                                    </SelectTrigger>
                                                </FormControl>
                                                <SelectContent>
                                                    <SelectItem value="F-FOR">F-FOR</SelectItem>
                                                    <SelectItem value="Ex-factory">Ex-factory</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="leadTime"
                                    render={({ field }) => (
                                        <FormItem className="flex flex-col">
                                            <FormLabel className="text-xs">Lead Time to Receive</FormLabel>
                                            <FormControl>
                                                <Input className="h-8 text-xs" placeholder="e.g. 7 days" {...field} />
                                            </FormControl>
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="preparedBy"
                                    render={({ field }) => (
                                        <FormItem className="flex flex-col">
                                            <FormLabel className="text-xs">Prepared By<span className="text-red-500">*</span></FormLabel>
                                            <FormControl>
                                                {isAdmin ? (
                                                    <Select onValueChange={field.onChange} value={field.value}>
                                                        <FormControl>
                                                            <SelectTrigger className="h-8 text-xs">
                                                                <SelectValue placeholder="Select user" />
                                                            </SelectTrigger>
                                                        </FormControl>
                                                        <SelectContent>
                                                            {users.map((u) => (
                                                                <SelectItem key={u.id} value={u.name}>
                                                                    {u.name}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                ) : (
                                                    <Input className="h-8 text-xs text-center" placeholder="Prepared by" {...field} disabled />
                                                )}
                                            </FormControl>
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name="approvedBy"
                                    render={({ field }) => (
                                        <FormItem className="flex flex-col">
                                            <FormLabel className="text-xs">Approved By<span className="text-red-500">*</span></FormLabel>
                                            <FormControl>
                                                <Input className="h-8 text-xs text-center" placeholder="Approved by" {...field} />
                                            </FormControl>
                                        </FormItem>
                                    )}
                                />
                                <div className="flex flex-col justify-end items-center pb-1">
                                    <p className="text-[11px] font-semibold text-center leading-tight">For {displayFirm}</p>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 p-3 w-full max-w-6xl bg-background m-5 shadow-md rounded-md">
                            <Button type="reset" variant="outline" className="h-10 gap-2" onClick={() => form.reset()}>
                                <X size={16} />
                                Reset
                            </Button>

                            <Button type="submit" disabled={form.formState.isSubmitting} className="h-10 gap-2 bg-primary hover:bg-primary/90">
                                {form.formState.isSubmitting
                                    ? <Loader size={16} color="white" aria-label="Loading Spinner" />
                                    : <Send size={16} />
                                }
                                {form.formState.isSubmitting ? 'Saving...' : 'Save & Send PO'}
                            </Button>
                        </div>
                    </form>
                </Form>
            </div>

            {/* Product Details: full stock / purchase / indent history of the clicked product */}
            <InventoryHistoryDialog
                inventoryId={productPopup?.inventoryId ?? null}
                initialScope="all"
                poContext={productPopup ? { qty: productPopup.qty, unit: productPopup.unit, rate: productPopup.rate } : undefined}
                onClose={() => setProductPopup(null)}
            />
            {/* Product with no inventory record yet (never indented/purchased into stock) */}
            <Dialog open={!!productPopup && productPopup.inventoryId == null} onOpenChange={(o) => { if (!o) setProductPopup(null); }}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{productPopup?.name}</DialogTitle>
                        <DialogDescription>No history yet. This product has no stock, purchase or indent record.</DialogDescription>
                    </DialogHeader>
                    {productPopup && (
                        <div className="rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 to-white p-4">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">In this PO</p>
                            <p className="mt-1 text-lg font-bold">
                                {productPopup.qty} {productPopup.unit} <span className="font-normal text-muted-foreground">×</span> ₹{productPopup.rate.toLocaleString('en-IN')}
                            </p>
                            <p className="text-sm text-muted-foreground">
                                = <span className="font-semibold text-foreground">₹{(productPopup.qty * productPopup.rate).toLocaleString('en-IN')}</span>
                            </p>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
};
