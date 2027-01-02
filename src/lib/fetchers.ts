import { type IndentSheet, type ReceivedSheet, type UserPermissions, type PoMasterSheet, type QuotationHistorySheet, type Sheet, type SheetData, type MasterConfigSheet } from '@/types/sheets';
import type {
    InventorySheet,
    Vendor,
} from '@/types/sheets';
import { dataStore, getNextId } from './dummyData';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

async function apiFetch(input: RequestInfo | URL, init?: RequestInit) {
    const stored = localStorage.getItem('auth');
    let token = '';
    if (stored) {
        try {
            const parsed = JSON.parse(stored);
            if (parsed.token) token = parsed.token;
        } catch (e) {}
    }
    const headers = new Headers(init?.headers);
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }
    // Selected firm: the backend narrows every read to it ("All Firms" sends nothing = merged data).
    try {
        const firm = localStorage.getItem('dashboardFirm');
        if (firm && firm !== '__all__') headers.set('X-Firm', firm);
    } catch { /* storage optional */ }
    const response = await fetch(input, { ...init, headers, cache: 'no-store' });
    
    if (response.status === 401) {
        localStorage.removeItem('auth');
        window.location.href = '/login';
    }
    
    return response;
}

// Helper to convert snake_case keys to camelCase
export function toCamelCase(obj: any): any {
    // Safety guard for null/undefined
    if (obj === null || obj === undefined) {
        return obj;
    }

    if (Array.isArray(obj)) {
        return obj.map((v) => toCamelCase(v));
    } else if (typeof obj === 'object' && obj.constructor === Object) {
        return Object.keys(obj).reduce((result, key) => {
            // actual_7 -> actual7, indent_number -> indentNumber
            const camelKey = key.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            return {
                ...result,
                [camelKey]: toCamelCase(obj[key]),
            };
        }, {});
    }
    return obj;
}

function toSnakeCase(obj: any): any {
    // Safety guard for null/undefined
    if (obj === null || obj === undefined) {
        return obj;
    }

    if (Array.isArray(obj)) {
        return obj.map((v) => toSnakeCase(v));
    } else if (typeof obj === 'object' && obj.constructor === Object) {
        return Object.keys(obj).reduce((result, key) => {
            // If the key is already snake_case, don't change it
            if (key.includes('_')) {
                return { ...result, [key]: toSnakeCase(obj[key]) };
            }
            // camelCase -> snake_case (handles actual7 -> actual_7)
            const snakeKey = key
                .replace(/([A-Z0-9])/g, '_$1')
                .toLowerCase()
                .replace(/^_/, ''); // Remove leading underscore if any
            return {
                ...result,
                [snakeKey]: toSnakeCase(obj[key]),
            };
        }, {});
    }
    return obj;
}

export async function uploadFile(
    file: File,
    folderId: string,
    uploadType: 'upload' | 'email' | 'supabase' = 'upload',
    email?: string
): Promise<string> {
    const formData = new FormData();
    // Append text fields FIRST so multer can access them in req.body
    if (folderId) formData.append('folderId', folderId);
    if (email) formData.append('email', email);
    formData.append('file', file);

    try {
        const response = await apiFetch(`${API_BASE_URL}/upload`, {
            method: 'POST',
            body: formData,
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Upload failed: ${response.status} - ${errorText}`);
        }

        const data = await response.json();
        return data.url;
    } catch (error) {
        console.error('Error uploading file:', error);
        throw error;
    }
}

// ── Quotation register & revisions ───────────────────────────────────────────
export interface QuotationRegisterItem {
    id: number; indent_id: number; indentNo: string; product: string; make?: string; description: string;
    qty: string | null; unit: string; firm: string;
    rate: number | null; gstPercent: number | null; discountPercent: number | null;
    amount: number | null; gstAmount: number | null; total: number | null;
    priceSource: 'PO' | 'Vendor Rate' | null; poNumber: string | null;
}
export interface QuotationRegisterVendor {
    supplierName: string; address: string; gst: string; email: string; mobile: string; contactPerson: string;
    pdfLink: string; emailStatus: string | null; emailedTo: string | null; emailedAt: string | null;
    status: string; hasPO: boolean; ratesReceived: number;
    items: QuotationRegisterItem[]; subtotal: number; taxTotal: number; grandTotal: number;
}
export interface QuotationRegisterVersion {
    quotationNo: string; revisionNo: number; previousQuotationNo: string | null; changeSummary: string | null;
    description: string; timestamp: string; isLatest: boolean; vendors: QuotationRegisterVendor[];
}
export interface QuotationRegisterEntry {
    baseQuotationNo: string; latestQuotationNo: string; latestRevisionNo: number;
    createdAt: string; updatedAt: string; versions: QuotationRegisterVersion[];
}

async function quotationJson(path: string, init?: RequestInit) {
    const response = await apiFetch(`${API_BASE_URL}${path}`, init);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`);
    return data;
}

export async function fetchQuotationRegister(): Promise<QuotationRegisterEntry[]> {
    const data = await quotationJson('/quotation-history/register');
    return Array.isArray(data) ? data : [];
}

export async function fetchNextQuotationRevision(quotationNo: string): Promise<{
    baseQuotationNo: string; previousQuotationNo: string; revisionNo: number; quotationNumber: string;
}> {
    return quotationJson(`/quotation-history/next-revision?quotationNo=${encodeURIComponent(quotationNo)}`);
}

export async function createQuotationRevision(payload: {
    previousQuotationNo: string; revisionNo: number; quotationDescription?: string; rows: any[];
}): Promise<{ quotationNumber: string; changeSummary: string }> {
    return quotationJson('/quotation-history/revise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
}

// Emails a quotation PDF to the vendor. The backend sends it to the vendor's email saved in Master.
export async function sendQuotationEmail(
    file: File,
    vendorName: string,
    quotationNumber: string,
    companyName?: string
): Promise<{ sent: boolean; to?: string; reason?: string }> {
    const formData = new FormData();
    formData.append('vendorName', vendorName);
    formData.append('quotationNumber', quotationNumber);
    if (companyName) formData.append('companyName', companyName);
    formData.append('file', file);

    try {
        const response = await apiFetch(`${API_BASE_URL}/quotation/send-email`, {
            method: 'POST',
            body: formData,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.sent) {
            return { sent: false, reason: data?.reason || data?.message || `Request failed (${response.status})` };
        }
        return { sent: true, to: data.to };
    } catch (error: any) {
        console.error('Error sending quotation email:', error);
        return { sent: false, reason: error?.message || 'Network error' };
    }
}

export async function fetchIndentMasterData() {
    try {
        const [deptsRes, headsRes, firmsRes, inventoryRes, productGroupsRes] = await Promise.all([
            apiFetch(`${API_BASE_URL}/departments`),
            apiFetch(`${API_BASE_URL}/department-heads`),
            apiFetch(`${API_BASE_URL}/firms`),
            apiFetch(`${API_BASE_URL}/inventory`),
            apiFetch(`${API_BASE_URL}/product-groups`),
        ]);

        const deptsData = deptsRes.ok ? await deptsRes.json() : [];
        const headsData = headsRes.ok ? await headsRes.json() : [];
        const firmsData = firmsRes.ok ? await firmsRes.json() : [];
        const inventoryData: any[] = inventoryRes.ok ? await inventoryRes.json() : [];
        const productGroupsData: { product_group_id: number; product_group_name: string; isActive?: boolean }[] =
            productGroupsRes.ok ? await productGroupsRes.json() : [];

        // Only include active records in dropdowns
        const activeDepts = deptsData.filter((d: any) => d.isActive !== false);
        const activeHeads = headsData.filter((h: any) => h.isActive !== false);
        const activeFirms = firmsData.filter((f: any) => f.isActive !== false);

        const firms = activeFirms.map((f: any) => f.firm_name).filter(Boolean) as string[];
        const firmAliases: Record<string, string> = {};
        activeFirms.forEach((f: any) => {
            if (f.firm_name && f.alias) firmAliases[f.firm_name] = f.alias;
        });
        const departments = activeDepts.map((d: any) => d.name) as string[];
        const allDepartmentHeads = activeHeads.map((h: any) => h.name) as string[];

        // Build bidirectional dept ↔ head lookup from Inventory records
        const departmentToHead: Record<string, string> = {};
        const headToDepartment: Record<string, string> = {};
        inventoryData.forEach((d: any) => {
            const dep = d.department;
            const dh = d.departmentHead;
            if (dep && dep !== 'N/A' && dh) {
                departmentToHead[dep] = dh;
                headToDepartment[dh] = dep;
            }
        });

        // Build product lists and UOM lookup per department head from Inventory
        const departmentHeadItems: Record<string, string[]> = {};
        const uomLookup: Record<string, Record<string, string>> = {};
        allDepartmentHeads.forEach((dh: string) => {
            const itemsInDh = inventoryData.filter((d: any) => d.departmentHead === dh);
            departmentHeadItems[dh] = [...new Set(itemsInDh.map((d: any) => d.itemName).filter(Boolean))] as string[];
            uomLookup[dh] = {};
            itemsInDh.forEach((d: any) => {
                if (d.itemName && d.uom && d.uom !== '-') uomLookup[dh][d.itemName] = d.uom;
            });
        });

        // Build item → category map from Inventory
        const itemToCategory: Record<string, string> = {};
        inventoryData.forEach((d: any) => {
            if (d.itemName && d.itemCategoryName) {
                itemToCategory[d.itemName] = d.itemCategoryName;
            }
        });

        // Build item → sub category map from Inventory
        const itemToSubCategory: Record<string, string> = {};
        inventoryData.forEach((d: any) => {
            if (d.itemName && d.productSubCategoryName) {
                itemToSubCategory[d.itemName] = d.productSubCategoryName;
            }
        });

        // Build item ↔ group lookups from Inventory productGroups JSON
        const itemToGroups: Record<string, { id: number; name: string }[]> = {};
        const groupToItems: Record<number, string[]> = {};
        inventoryData.forEach((d: any) => {
            if (!d.itemName) return;
            const groups: { id: number; name: string }[] = Array.isArray(d.productGroups) ? d.productGroups : [];
            itemToGroups[d.itemName] = groups;
            groups.forEach((g) => {
                if (!groupToItems[g.id]) groupToItems[g.id] = [];
                if (!groupToItems[g.id].includes(d.itemName)) groupToItems[g.id].push(d.itemName);
            });
        });

        const allProductGroups = productGroupsData
            .filter(g => g.isActive !== false)
            .map(g => ({ id: g.product_group_id, name: g.product_group_name }));

        // Build item → specification lookup from Inventory's free-text specifications field
        const itemToSpecifications: Record<string, string> = {};
        inventoryData.forEach((d: any) => {
            if (!d.itemName) return;
            if (d.specifications) itemToSpecifications[d.itemName] = d.specifications;
        });

        return {
            departments,
            createGroupHeads: allDepartmentHeads,
            groupHeadItems: departmentHeadItems,
            uomLookup,
            firms,
            firmAliases,
            departmentToGroupHead: departmentToHead,
            groupHeadToDepartment: headToDepartment,
            itemToCategory,
            itemToSubCategory,
            itemToGroups,
            groupToItems,
            allProductGroups,
            itemToSpecifications,
        };
    } catch (error) {
        console.error('Error fetching indent master data:', error);
        return {
            departments: [],
            createGroupHeads: [],
            groupHeadItems: {},
        };
    }
}

export async function fetchDepartments() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/departments`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching departments:', error);
        return [];
    }
}

export async function postDepartment(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/departments`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive })
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error posting department:', error);
        throw error;
    }
}

export async function updateDepartment(id: number, data: { name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/departments/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update department');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating department:', error);
        return { success: false, error: error.message };
    }
}

export async function fetchDepartmentHeads() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/department-heads`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching department heads:', error);
        return [];
    }
}

export async function postDepartmentHead(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/department-heads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive })
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error posting department head:', error);
        throw error;
    }
}

export async function updateDepartmentHead(id: number, data: { name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/department-heads/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update department head');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating department head:', error);
        return { success: false, error: error.message };
    }
}

// Helper to fetch from in-memory dummy data (replaces fetchFromSupabasePaginated)
export async function fetchFromSupabasePaginated(
    tableName: string,
    select: string = '*',
    orderBy: { column: string; options?: { ascending?: boolean } } = {
        column: 'created_at',
        options: { ascending: false },
    },
    queryBuilder?: (query: any) => any,
    pagination?: { from: number; to: number },
    options: {
        page?: number;
        limit?: number;
        search?: string;
        status?: string;
        indentType?: string | string[];
        abortSignal?: AbortSignal;
    } = {}
) {
    // Map table names to API endpoints
    const endpointMap: Record<string, string> = {
        'indent': '/indents',
        'users': '/users',
        'approved_indent': '/approved-indents',
        'po_master': '/po-masters',
        'received': '/received',
        'inventory': '/inventory',
        'store_out_approval': '/store-out-approvals',
        'master_data': '/masters',
        'vendor_rate_update': '/vendor-rate-updates',
        'three_party_approvals': '/three-party-approvals',
        'three_party_approval': '/three-party-approvals',
        'uom': '/uom',
        'loan': '/loans',
    };

    const endpoint = endpointMap[tableName] || `/${tableName.replace(/_/g, '-')}`;
    
    // Build query string from options
    const queryParams = new URLSearchParams();
    if (options.page) queryParams.append('page', options.page.toString());
    if (options.limit) queryParams.append('limit', options.limit.toString());
    if (options.search) queryParams.append('search', options.search);
    if (options.status) queryParams.append('status', options.status);
    if (options.indentType) {
        if (Array.isArray(options.indentType)) {
            options.indentType.forEach(type => queryParams.append('indentType', type));
        } else {
            queryParams.append('indentType', options.indentType);
        }
    }

    const queryString = queryParams.toString();
    const url = `${API_BASE_URL}${endpoint}${queryString ? `?${queryString}` : ''}`;

    try {
        const response = await apiFetch(url, { signal: options.abortSignal });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        let data = await response.json();

        // Handle structural response from paginated backend
        if (data && typeof data === 'object' && !Array.isArray(data) && data.items) {
            // If it's the new format, return as is (but callers might expect array)
            // To ensure compatibility, we'll let the specific views handle the new format
            return data;
        }

        // --- LEGACY LOCAL PROCESSING ---

        // Filter using queryBuilder if provided
        if (queryBuilder) {
            data = queryBuilder(createFakeQuery(data))._data;
        }

        // Sorting
        if (orderBy.column) {
            const asc = orderBy.options?.ascending ?? false;
            const col = toCamelCase(orderBy.column);
            data.sort((a: any, b: any) => {
                const va = a[orderBy.column] ?? a[col] ?? '';
                const vb = b[orderBy.column] ?? b[col] ?? '';
                if (va < vb) return asc ? -1 : 1;
                if (va > vb) return asc ? 1 : -1;
                return 0;
            });
        }

        // Pagination
        if (pagination) {
            data = data.slice(pagination.from, pagination.to + 1);
        }

        return data;
    } catch (error) {
        if ((error as any).name === 'AbortError') return null;
        console.error(`Error fetching ${tableName}:`, error);
        return [];
    }
}

// Simple fake query builder to support .not(), .eq(), .or() chains
function createFakeQuery(data: any[]) {
    const q: any = {
        _data: data,
        not(column: string, op: string, value: any) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            const getVal = (row: any) => row[column] ?? row[camelColumn];

            if (op === 'is') {
                if (value === null) {
                    q._data = q._data.filter(
                        (row: any) => {
                            const val = getVal(row);
                            return val !== null && val !== undefined && val !== '';
                        }
                    );
                } else {
                    q._data = q._data.filter((row: any) => getVal(row) !== value);
                }
            } else if (op === 'eq') {
                q._data = q._data.filter((row: any) => getVal(row) !== value);
            }
            return q;
        },
        is(column: string, value: any) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            const getVal = (row: any) => row[column] ?? row[camelColumn];

            if (value === null) {
                q._data = q._data.filter(
                    (row: any) => {
                        const val = getVal(row);
                        return val === null || val === undefined || val === '';
                    }
                );
            } else {
                q._data = q._data.filter((row: any) => getVal(row) === value);
            }
            return q;
        },
        in(column: string, values: any[]) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            q._data = q._data.filter((row: any) => values.includes(row[column] ?? row[camelColumn]));
            return q;
        },
        gt(column: string, value: any) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            q._data = q._data.filter((row: any) => (row[column] ?? row[camelColumn]) > value);
            return q;
        },
        lt(column: string, value: any) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            q._data = q._data.filter((row: any) => (row[column] ?? row[camelColumn]) < value);
            return q;
        },
        gte(column: string, value: any) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            q._data = q._data.filter((row: any) => (row[column] ?? row[camelColumn]) >= value);
            return q;
        },
        lte(column: string, value: any) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            q._data = q._data.filter((row: any) => (row[column] ?? row[camelColumn]) <= value);
            return q;
        },
        like(column: string, pattern: string) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            const regex = new RegExp(`^${pattern.replace(/%/g, '.*')}$`, 'i');
            q._data = q._data.filter((row: any) => regex.test(String(row[column] ?? row[camelColumn])));
            return q;
        },
        ilike(column: string, pattern: string) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            const regex = new RegExp(`^${pattern.replace(/%/g, '.*')}$`, 'i');
            q._data = q._data.filter((row: any) => regex.test(String(row[column] ?? row[camelColumn])));
            return q;
        },
        eq(column: string, value: any) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            q._data = q._data.filter((row: any) => (row[column] ?? row[camelColumn]) === value);
            return q;
        },
        neq(column: string, value: any) {
            const camelColumn = column.replace(/([_][a-z0-9])/g, (m) => m[1].toUpperCase());
            q._data = q._data.filter((row: any) => (row[column] ?? row[camelColumn]) !== value);
            return q;
        },
        or(expr: string) {
            // Simple parser for "col.is.null,col.eq." type expressions
            // Just return data as-is for demo
            return q;
        },
        order(column: string, options?: { ascending?: boolean }) {
            const asc = options?.ascending ?? false;
            q._data.sort((a: any, b: any) => {
                if (a[column] < b[column]) return asc ? -1 : 1;
                if (a[column] > b[column]) return asc ? 1 : -1;
                return 0;
            });
            return q;
        },
        select(cols: string) {
            return q;
        },
        range(from: number, to: number) {
            q._data = q._data.slice(from, to + 1);
            return q;
        },
    };
    return q;
}

export async function fetchSheet(
    sheetName: Sheet
): Promise<
    | MasterConfigSheet
    | IndentSheet[]
    | ReceivedSheet[]
    | UserPermissions[]
    | PoMasterSheet[]
    | InventorySheet[]
> {
    if (sheetName === 'INDENT') {
        const data = await fetchFromSupabasePaginated('indent', '*', undefined, undefined, undefined, { limit: 5000 });
        return toCamelCase(data) as IndentSheet[];
    }

    if (sheetName === 'PO MASTER') {
        const data = await fetchFromSupabasePaginated('po_master', '*', undefined, undefined, undefined, { limit: 5000 });
        return toCamelCase(data) as PoMasterSheet[];
    }

    if (sheetName === 'RECEIVED') {
        const data = await fetchFromSupabasePaginated('received', '*', undefined, undefined, undefined, { limit: 5000 });
        return toCamelCase(data) as ReceivedSheet[];
    }

    if (sheetName === 'INVENTORY') {
        const data = await fetchFromSupabasePaginated('inventory');
        return toCamelCase(data) as InventorySheet[];
    }

    if (sheetName === 'VENDOR_RATE_UPDATE') {
        const data = await fetchFromSupabasePaginated('vendor_rate_update', '*', undefined, undefined, undefined, { limit: 5000 });
        return toCamelCase(data);
    }

    if (sheetName === 'THREE_PARTY_APPROVAL') {
        const data = await fetchFromSupabasePaginated('three_party_approval', '*', undefined, undefined, undefined, { limit: 5000 });
        return toCamelCase(data);
    }

    if (sheetName === 'APPROVED_INDENT') {
        const data = await fetchFromSupabasePaginated('approved_indent', '*', undefined, undefined, undefined, { limit: 5000 });
        return toCamelCase(data);
    }

    if (sheetName === 'USER') {
        const data = await fetchFromSupabasePaginated('users');
        return toCamelCase(data) as UserPermissions[];
    }

    if (sheetName === 'QUOTATION HISTORY') {
        // Not passed through toCamelCase: the backend already returns the exact
        // field names (quatationNo, indent_id, adreess, ...) this sheet's
        // consumers expect — see QuotationHistorySheet in types/sheets.ts.
        const data = await fetchFromSupabasePaginated('quotation_history', '*', undefined, undefined, undefined, { limit: 5000 });
        return data;
    }

    if (sheetName === 'MASTER') {
        try {
            const masterData = await fetchIndentMasterData();
            const vendors = await fetchVendors();

            return {
                vendors: vendors,
                departments: masterData.departments,
                groupHeads: masterData.groupHeadItems ?? {},   // Required field; mirrors groupHeadItems for legacy consumers
                createGroupHeads: masterData.createGroupHeads,
                groupHeadItems: masterData.groupHeadItems,
                uomLookup: masterData.uomLookup,
                firms: masterData.firms,
                departmentToGroupHead: masterData.departmentToGroupHead,
                groupHeadToDepartment: masterData.groupHeadToDepartment,
                itemToCategory: masterData.itemToCategory,
                paymentTerms: [],
                companyName: 'Shri Shyam Oil Extractions Pvt Ltd',
                companyAddress: 'Banari, Janjgir Champa-495668, Chhattisgarh',
                companyPhone: '+919993023243',
                companyGstin: 'GSTIN123',
                companyPan: 'PAN123',
                billingAddress: 'Billing Address',
                destinationAddress: 'Destination Address',
                defaultTerms: [],
            } as MasterConfigSheet;
        } catch (err) {
            console.error('Error fetching MASTER:', err);
            return {} as MasterConfigSheet;
        }
    }

    return [];
}

export async function postToQuotationHistory(rows: any[]) {
    await new Promise((r) => setTimeout(r, 200));
    rows.forEach((row) => {
        dataStore.quotation_history.push({ ...row, id: getNextId() });
    });
    return { success: true };
}

export interface BadgeCounts {
    approveIndent: number;
    vendorRateUpdate: number;
    threePartyApproval: number;
    pendingPOs: number;
    receiveItems: number;
    storeOut: number;
    loanOut: number;
}

export async function fetchCounts(): Promise<BadgeCounts | null> {
    try {
        const res = await apiFetch(`${API_BASE_URL}/counts`);
        if (!res.ok) return null;
        return res.json();
    } catch {
        return null;
    }
}

export interface InventoryAuditLog {
    id: number;
    createdAt: string;
    action: string;
    quantity: number;
    itemName: string;
    firm?: string;
    department?: string | null;
    departmentHead?: string | null;
    uom?: string | null;
    userName: string;
    indentNumber?: string | null;
    metadata?: Record<string, any>;
}

export interface InventoryHistory {
    item: { id: number; itemName: string; uom: string; department: string; departmentHead: string; firm: string | null; category?: string | null; subCategory?: string | null; specifications?: string | null; productGroups?: { id?: number; name?: string }[]; additionalUoms?: { uomName?: string; conversionToBase?: number }[]; createdAt?: string };
    scope: 'row' | 'all';
    summary: { indented: number; approved: number; purchased: number; stockIn: number; storeOut: number; loanOut: number; current: number; onOrder: number };
    rates: {
        last: { rate: number; vendor: string; date: string; poNumber: string } | null;
        lowest: number | null; highest: number | null; average: number | null; purchaseCount: number;
    };
    indents: { stage: string; indentNumber: string; productCode: string | null; date: string; indenter: string; department: string; departmentHead: string; firm: string | null; quantity: number; approvedQuantity: number | null; vendorType: string | null; uom: string; indentType: string }[];
    quotes: { indentNumber: string; date: string; vendor: string | null; rate: number | null; paymentTerm: string | null; deliveryTime: number | null; approved: boolean }[];
    rfq: { quotationNumber: string; indentNumber: string; date: string; supplier: string; quantity: string | null; unit: string | null }[];
    priceList: { vendor: string | null; price: number | null; uom: string | null; validFrom: string | null; validUpto: string | null; valid: boolean }[];
    purchaseOrders: { poNumber: string; indentNumber: string; date: string; vendor: string; quantity: number; unit: string; rate: number; gstPercent: number | null; amount: number; pdf: string | null }[];
    received: { grnNumber: string | null; poNumber: string; indentNumber: string; date: string; firm?: string | null; vendor: string; okQuantity: number; damagedQuantity: number; purchaseReturn: number; uom: string; billNumber: string | null; billStatus: string | null; receiveType: string | null; remark: string | null; billPhoto: string | null; itemPhoto: string | null }[];
    storeOut: { id: number; photo?: string | null; indentNumber: string; date: string; quantity: number; approvedBy: string; status: string; department: string; indenter: string; product: string; uom: string; firm: string | null; areaOfUse: string | null; departmentHead: string | null; specifications: string | null }[];
    loans: { indentNumber: string; date: string; quantity: number; approvedBy: string; status: string; user: string | null }[];
    activity: { date: string; action: string; quantity: number; user: string | null; indentNumber: string | null; department: string | null; departmentHead: string | null }[];
}

// Everything that happened to one inventory item (purchases, store in/out, loans, rates, logs).
export async function fetchInventoryHistory(inventoryId: number, scope: 'row' | 'all' = 'row'): Promise<InventoryHistory> {
    const response = await apiFetch(`${API_BASE_URL}/inventory/${inventoryId}/history?scope=${scope}`);
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `HTTP error! status: ${response.status}`);
    }
    return await response.json();
}

export async function fetchInventoryAuditLogs(inventoryId: number): Promise<InventoryAuditLog[]> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/inventory/${inventoryId}/audit-logs`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching inventory audit logs:', error);
        return [];
    }
}

export async function addStockInApi(inventoryId: number, quantity: number, remarks?: string) {
    const response = await apiFetch(`${API_BASE_URL}/inventory/${inventoryId}/stock-in`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantity, remarks }),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to add Stock In');
    }
    return response.json();
}

export async function fetchVendors() {
    try {
        const data = await fetchFromSupabasePaginated('master_data');
        if (!data) return [];

        // Merge all master_data rows of a vendor (case-insensitive name): the first row
        // may have empty address/GSTIN/email while later rows have them.
        const uniqueVendors = new Map<string, Vendor>();

        data.forEach((row: any) => {
            const name = row.vendor_name;
            if (!name) return;

            const trimmedName = name.trim();
            const key = trimmedName.toLowerCase();
            const existing = uniqueVendors.get(key);
            const pick = (a: string, b: any) => (a && String(a).trim() ? a : (b ? String(b).trim() : ''));
            if (!existing) {
                uniqueVendors.set(key, {
                    vendorName: trimmedName,
                    gstin: pick('', row.vendor_gstin),
                    address: pick('', row.vendor_address),
                    email: pick('', row.vendor_email),
                    price: row.price != null ? Number(row.price) : null,
                });
            } else {
                existing.gstin = pick(existing.gstin, row.vendor_gstin);
                existing.address = pick(existing.address, row.vendor_address);
                existing.email = pick(existing.email, row.vendor_email);
            }
        });

        return Array.from(uniqueVendors.values()).sort((a, b) =>
            a.vendorName.localeCompare(b.vendorName)
        );
    } catch (error) {
        console.error('Error fetching vendors:', error);
        return [];
    }
}

export async function postToSheet(
    data: Partial<SheetData>[],
    action: 'insert' | 'update' | 'delete' | 'insertQuotation' = 'insert',
    sheet: Sheet = 'INDENT'
) {
    const endpointMap: Record<string, string> = {
        'INDENT': '/indents',
        'PO MASTER': '/po-masters',
        'PO_MASTER': '/po-masters',
        'RECEIVED': '/received',
        'INVENTORY': '/inventory',
        'USER': '/users',
        'MASTER': '/masters',
        'GET PURCHASE': '/get-purchases',
        'GET_PURCHASE': '/get-purchases',
        'STORE OUT APPROVAL': '/store-out-approvals',
        'VENDOR_RATE_UPDATE': '/vendor-rate-updates',
        'THREE_PARTY_APPROVAL': '/three-party-approvals',
        'LOAN': '/loans',
    };

    const endpoint = endpointMap[sheet] || `/${sheet.toLowerCase().replace(/ /g, '-')}`;

    for (const row of data) {
        const method = action === 'update' ? 'PUT' : action === 'delete' ? 'DELETE' : 'POST';
        const url = (action === 'update' || action === 'delete') && (row as any).id
            ? `${API_BASE_URL}${endpoint}/${(row as any).id}`
            : `${API_BASE_URL}${endpoint}`;




        try {
            const response = await apiFetch(url, {
                method: method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(row) // Send as-is (camelCase)
            });
            if (!response.ok) {
                const errorText = await response.text();
                let errorMessage = errorText;
                try {
                    const errorJson = JSON.parse(errorText);
                    errorMessage = errorJson.error || errorJson.message || errorText;
                } catch (e) {}
                throw new Error(errorMessage);
            }
        } catch (error) {
            console.error(`Error ${action}ing ${sheet}:`, error);
            return { success: false, error };
        }
    }

    return { success: true };
}

// Whether this user may merge a product into All Firms. The server checks again on save.
export async function fetchMergeAccess(): Promise<boolean> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/inventory/merge-access`);
        return response.ok ? !!(await response.json()).allowed : true;
    } catch {
        return true;
    }
}

// ── Store Out issue (approval) ───────────────────────────────────────────────
// Stock available for one Store Out indent, computed exactly like the approval's stock check.
export async function fetchStoreOutAvailable(indentId: number): Promise<{ available: number; requested: number } | null> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/store-out-approvals/available/${indentId}`);
        if (!response.ok) return null;
        return await response.json();
    } catch (error) {
        console.error('Error fetching available stock:', error);
        return null;
    }
}

export interface StoreOutIssueResult {
    id: number;
    autoPurchaseIndent?: { id: number; indentNumber: string; quantity: number; uom?: string | null };
}
// Records a store-out issue (deducts stock). If stock was short, the backend also creates a Purchase
// indent for the remaining quantity and returns it as autoPurchaseIndent.
export async function createStoreOutIssue(payload: Record<string, any>): Promise<StoreOutIssueResult> {
    const response = await apiFetch(`${API_BASE_URL}/store-out-approvals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error || data?.message || `Request failed (${response.status})`);
    return data;
}

// Add this new function in fetchers.ts
export async function postToMasterSheet(data: any[]) {
    await new Promise((r) => setTimeout(r, 200));
    data.forEach((row) => {
        dataStore.master.push({ ...row, id: getNextId() });
    });
    return { success: true };
}
// Indent numbers are handed out by the server (never computed in the browser) so two people creating
// indents at the same time cannot get the same number.
export async function reserveIndentNumber(): Promise<string> {
    const response = await apiFetch(`${API_BASE_URL}/indents/reserve-number`, { method: 'POST' });
    if (!response.ok) throw new Error('Could not get a new indent number. Please try again.');
    const data = await response.json();
    if (!data?.indentNumber) throw new Error('Could not get a new indent number. Please try again.');
    return data.indentNumber;
}

export async function peekNextIndentNumber(): Promise<string> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/indents/next-number`);
        if (!response.ok) return '';
        return (await response.json())?.indentNumber || '';
    } catch {
        return '';
    }
}

export async function updateIndentStageNote(indentNumber: string, note: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/indents/${encodeURIComponent(indentNumber)}/stage-note`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ note })
        });
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(body.error || `HTTP error! status: ${response.status}`);
        }
        return await response.json();
    } catch (error: any) {
        console.error(`Error saving status for ${indentNumber}:`, error);
        return { success: false, error: error.message };
    }
}

export async function approveIndent(id: string | number, data: any) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/indents/${id}/approve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(body.error || `HTTP error! status: ${response.status}`);
        }
        return await response.json();
    } catch (error: any) {
        console.error(`Error approving indent ${id}:`, error);
        return { success: false, error: error.message };
    }
}

export async function fetchUOMs() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/uom`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching UOMs:', error);
        return [];
    }
}

export interface VendorProductPriceRow {
    id: number;
    vendorId: number | null;
    vendorName: string | null;
    productName: string | null;
    uom: string | null;
    price: number | null;
    validFrom?: string | null;
    validUpto?: string | null;
    createdAt?: string | null;
}

export async function fetchVendorProductPrices(): Promise<VendorProductPriceRow[]> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/vendor-product-prices`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching vendor product prices:', error);
        return [];
    }
}

export async function postVendorProductPrice(row: {
    vendorId?: number | null;
    vendorName: string;
    productName: string;
    uom?: string | null;
    price?: number | null;
    validFrom?: string | null;
    validUpto?: string | null;
}) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/vendor-product-prices`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(row),
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to create vendor product price');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error creating vendor product price:', error);
        return { success: false, error: error.message };
    }
}

export async function putVendorProductPrice(id: number, row: {
    vendorId?: number | null;
    vendorName: string;
    productName: string;
    uom?: string | null;
    price?: number | null;
    validFrom?: string | null;
    validUpto?: string | null;
}) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/vendor-product-prices/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(row),
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update vendor product price');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating vendor product price:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteVendorProductPrice(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/vendor-product-prices/${id}`, {
            method: 'DELETE',
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete vendor product price');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting vendor product price:', error);
        return { success: false, error: error.message };
    }
}

export async function postToUOM(
    uomName: string,
    isActive: boolean = true,
    additionalUoms: { uom_name: string; conversionToBase: number }[] = []
) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/uom`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uom_name: uomName, isActive, additionalUoms })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to create UOM');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error creating UOM:', error);
        return { success: false, error: error.message };
    }
}

export async function postUOMConversion(id: number, data: { uom_name: string; conversionToBase: number; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/uom/${id}/conversions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to create UOM conversion');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error creating UOM conversion:', error);
        return { success: false, error: error.message };
    }
}

export async function updateUOM(id: number, data: { uom_name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/uom/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update UOM');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating UOM:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteUOM(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/uom/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete UOM');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting UOM:', error);
        return { success: false, error: error.message };
    }
}

// Ask the backend for the next PO number, computed live from the DB. Use this at
// submit time instead of the client-cached value so two back-to-back PO creations
// can't collide on the same number (which silently merges them into one PO).
export async function fetchNextPONumber(firmAlias?: string, date?: Date | string) {
    try {
        const params = new URLSearchParams();
        if (firmAlias) params.append('firmAlias', firmAlias);
        if (date) params.append('date', date instanceof Date ? date.toISOString() : String(date));
        const qs = params.toString();
        const response = await apiFetch(`${API_BASE_URL}/po-masters/next-number${qs ? `?${qs}` : ''}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json() as { poNumber: string; nextSequence: number };
    } catch (error) {
        console.error('Error fetching next PO number:', error);
        return null;
    }
}

export async function fetchFirms() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/firms`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching firms:', error);
        return [];
    }
}

export async function postToFirm(data: any) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/firms`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to create firm');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error creating firm:', error);
        return { success: false, error: error.message };
    }
}

export async function updateFirm(id: number, data: any) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/firms/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update firm');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating firm:', error);
        return { success: false, error: error.message };
    }
}

export async function fetchAreaOfUse() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/area-of-use`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json() as { area_of_use_id: number; area_of_use_name: string }[];
    } catch (error) {
        console.error('Error fetching area of use:', error);
        return [];
    }
}

export async function postAreaOfUse(name: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/area-of-use`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ area_of_use_name: name })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to create area of use');
        }
        return { success: true, data: await response.json() as { area_of_use_id: number; area_of_use_name: string } };
    } catch (error: any) {
        console.error('Error creating area of use:', error);
        return { success: false, error: error.message };
    }
}

export async function fetchProductCategories() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-categories`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json() as { product_category_id: number; product_category_name: string; isActive?: boolean; specifications?: { id: number; name: string }[]; productSubCategories?: { product_sub_category_id: number; product_sub_category_name: string; isActive: boolean }[] }[];
    } catch (error) {
        console.error('Error fetching product categories:', error);
        return [];
    }
}

export async function postProductCategory(name: string, isActive: boolean = true, specificationIds?: number[]) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-categories`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product_category_name: name, isActive, specificationIds: specificationIds ?? [] })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to create product category');
        }
        return { success: true, data: await response.json() as { product_category_id: number; product_category_name: string; isActive?: boolean; specifications?: { id: number; name: string }[] } };
    } catch (error: any) {
        console.error('Error creating product category:', error);
        return { success: false, error: error.message };
    }
}

export async function updateProductCategory(id: number, data: { product_category_name?: string; isActive?: boolean; specificationIds?: number[] }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-categories/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update product category');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating product category:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteProductCategory(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-categories/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete product category');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting product category:', error);
        return { success: false, error: error.message };
    }
}

export async function fetchProductGroups() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-groups`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json() as { product_group_id: number; product_group_name: string; isActive?: boolean }[];
    } catch (error) {
        console.error('Error fetching product groups:', error);
        return [];
    }
}

export async function postProductGroup(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-groups`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product_group_name: name, isActive })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to create product group');
        }
        return { success: true, data: await response.json() as { product_group_id: number; product_group_name: string; isActive?: boolean } };
    } catch (error: any) {
        console.error('Error creating product group:', error);
        return { success: false, error: error.message };
    }
}

export async function updateProductGroup(id: number, data: { product_group_name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-groups/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update product group');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating product group:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteProductGroup(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-groups/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete product group');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting product group:', error);
        return { success: false, error: error.message };
    }
}

export type ProductSubCategoryRow = {
    product_sub_category_id: number;
    product_sub_category_name: string;
    isActive?: boolean;
    productCategoryId?: number | null;
    productCategory?: { product_category_id: number; product_category_name: string } | null;
    specifications?: { id: number; name: string }[];
};

export async function fetchProductSubCategories() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-sub-categories`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json() as ProductSubCategoryRow[];
    } catch (error) {
        console.error('Error fetching product sub categories:', error);
        return [];
    }
}

export async function postProductSubCategory(name: string, isActive: boolean = true, productCategoryId?: number | null, specificationIds?: number[]) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-sub-categories`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product_sub_category_name: name, isActive, productCategoryId: productCategoryId ?? null, specificationIds: specificationIds ?? [] })
        });
        if (!response.ok) {
            const errorText = await response.text();
            let errorMessage = errorText || 'Failed to create product sub category';
            try {
                const errorJson = JSON.parse(errorText);
                errorMessage = errorJson.error || errorJson.message || errorMessage;
            } catch (e) {}
            throw new Error(errorMessage);
        }
        return { success: true, data: await response.json() as ProductSubCategoryRow };
    } catch (error: any) {
        console.error('Error creating product sub category:', error);
        return { success: false, error: error.message };
    }
}

export async function updateProductSubCategory(id: number, data: { product_sub_category_name?: string; isActive?: boolean; productCategoryId?: number | null; specificationIds?: number[] }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-sub-categories/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            let errorMessage = errorText || 'Failed to update product sub category';
            try {
                const errorJson = JSON.parse(errorText);
                errorMessage = errorJson.error || errorJson.message || errorMessage;
            } catch (e) {}
            throw new Error(errorMessage);
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating product sub category:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteProductSubCategory(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/product-sub-categories/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete product sub category');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting product sub category:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteDepartment(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/departments/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete department');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting department:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteDepartmentHead(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/department-heads/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete department head');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting department head:', error);
        return { success: false, error: error.message };
    }
}

export async function fetchSpecifications() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/specifications`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching specifications:', error);
        return [];
    }
}

export async function postSpecification(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/specifications`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive })
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error posting specification:', error);
        throw error;
    }
}

export async function updateSpecification(id: number, data: { name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/specifications/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update specification');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating specification:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteSpecification(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/specifications/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete specification');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting specification:', error);
        return { success: false, error: error.message };
    }
}

/* ───── Payment Terms ───── */
// Allowed ± % between expected and actual received weight before a reason is required.
export async function fetchWeightTolerance(): Promise<number> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/received/weight-settings`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const data = await response.json();
        return Number(data?.tolerancePercent) || 3;
    } catch (error) {
        console.error('Error fetching weight tolerance:', error);
        return 3;
    }
}

export async function fetchPaymentTerms() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/payment-terms`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching payment terms:', error);
        return [];
    }
}

export async function postPaymentTerm(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/payment-terms`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive })
        });
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(body.error || `HTTP error! status: ${response.status}`);
        }
        return await response.json();
    } catch (error) {
        console.error('Error posting payment term:', error);
        throw error;
    }
}

export async function updatePaymentTerm(id: number, data: { name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/payment-terms/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update payment term');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating payment term:', error);
        return { success: false, error: error.message };
    }
}

export async function deletePaymentTerm(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/payment-terms/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete payment term');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting payment term:', error);
        return { success: false, error: error.message };
    }
}

/* ───── Terms (header + sub-terms) ───── */
export async function fetchTerms() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/terms`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching terms:', error);
        return [];
    }
}

export async function postTerm(name: string, isActive: boolean = true, subTerms: string[] = []) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/terms`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive, subTerms })
        });
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(body.error || `HTTP error! status: ${response.status}`);
        }
        return await response.json();
    } catch (error) {
        console.error('Error posting term:', error);
        throw error;
    }
}

export async function updateTerm(id: number, data: { name?: string; isActive?: boolean; subTerms?: string[] }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/terms/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update term');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating term:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteTerm(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/terms/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete term');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting term:', error);
        return { success: false, error: error.message };
    }
}

/* ───── Delivery Terms ───── */
export async function fetchDeliveryTerms() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/delivery-terms`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching delivery terms:', error);
        return [];
    }
}

export async function postDeliveryTerm(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/delivery-terms`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive })
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error posting delivery term:', error);
        throw error;
    }
}

export async function updateDeliveryTerm(id: number, data: { name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/delivery-terms/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update delivery term');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating delivery term:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteDeliveryTerm(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/delivery-terms/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete delivery term');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting delivery term:', error);
        return { success: false, error: error.message };
    }
}

export async function fetchLocations() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/locations`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching locations:', error);
        return [];
    }
}

export async function postLocation(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/locations`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive })
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error posting location:', error);
        throw error;
    }
}

export async function updateLocation(id: number, data: { name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/locations/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update location');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating location:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteLocation(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/locations/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete location');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting location:', error);
        return { success: false, error: error.message };
    }
}

/* ───── Contractors ───── */
export async function fetchContractors() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/contractors`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching contractors:', error);
        return [];
    }
}

export async function postContractor(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/contractors`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive })
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error posting contractor:', error);
        throw error;
    }
}

export async function updateContractor(id: number, data: { name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/contractors/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update contractor');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating contractor:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteContractor(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/contractors/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete contractor');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting contractor:', error);
        return { success: false, error: error.message };
    }
}

/* ───── Transportation Terms ───── */
export async function fetchTransportationTerms() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/transportation-terms`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching transportation terms:', error);
        return [];
    }
}

export async function postTransportationTerm(name: string, isActive: boolean = true) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/transportation-terms`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, isActive })
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error posting transportation term:', error);
        throw error;
    }
}

export async function updateTransportationTerm(id: number, data: { name?: string; isActive?: boolean }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/transportation-terms/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update transportation term');
        }
        return { success: true, data: await response.json() };
    } catch (error: any) {
        console.error('Error updating transportation term:', error);
        return { success: false, error: error.message };
    }
}

export async function deleteTransportationTerm(id: number) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/transportation-terms/${id}`, { method: 'DELETE' });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to delete transportation term');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting transportation term:', error);
        return { success: false, error: error.message };
    }
}

export interface PurchaseHistoryRow {
    poNumber: string;
    poDate: string;
    vendor: string;
    product: string;
    quantity: number;
    unit: string;
    rate: number;
    amount: number;
    firm: string;
    receivedQuantity: number | null;
    grnNumber: string | null;
    receivedDate: string | null;
}

export async function fetchPurchaseHistory(product: string): Promise<PurchaseHistoryRow[]> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/purchase-history?product=${encodeURIComponent(product)}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching purchase history:', error);
        return [];
    }
}

export interface PartyCompletedReceivedItem {
    id: number;
    poNumber: string;
    poDate: string;
    vendor: string;
    product: string;
    make?: string;
    receivedQuantity: number;
    uom: string;
    damagedQuantity?: number;
    purchaseReturn?: number;
    grnNumber?: string;
    billNumber?: string;
    billAmount?: number | null;
    billStatus?: string;
    receivedStatus?: string;
    photoOfProduct?: string | null;
    photoOfBill?: string | null;
    createdAt: string;
    firm: string;
    department: string;
    indentNumber: string;
}

export interface PartyCompletedStoreOutItem {
    id: number;
    indentNumber: string;
    product: string;
    make?: string;
    issuedQuantity: number;
    uom: string;
    issueApprovedBy: string;
    issueStatus: string;
    areaOfUse?: string;
    department?: string;
    departmentHead?: string;
    indenterName?: string;
    firm: string;
    createdAt: string;
    delay?: string;
}

export interface PartyCompletedHistory {
    partyName: string;
    totalPOs: number;
    totalReceived: number;
    totalStoreOut: number;
    receivedItems: PartyCompletedReceivedItem[];
    storeOutItems: PartyCompletedStoreOutItem[];
}

export async function fetchPartyCompletedHistory(partyName: string): Promise<PartyCompletedHistory | null> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/party-completed-history?partyName=${encodeURIComponent(partyName)}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching party completed history:', error);
        return null;
    }
}

/* ───── PO Approval ───── */
export async function fetchPOApprovals(status: 'Pending' | 'Rejected' | 'Approved' = 'Pending') {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-approvals?status=${encodeURIComponent(status)}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching PO approvals:', error);
        return [];
    }
}

export async function fetchPOVerifications(status: 'Pending' | 'Verified' | 'Rejected' = 'Pending') {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-verifications?status=${encodeURIComponent(status)}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching PO verifications:', error);
        return [];
    }
}

async function postVerification(path: string, body: Record<string, unknown>, fallback: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-verifications/${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.error || fallback);
        }
        return { success: true };
    } catch (error: any) {
        return { success: false, error: error.message as string };
    }
}

export const verifyPOApi = (poNumber: string) => postVerification('verify', { poNumber }, 'Failed to verify PO');
export const sendBackPOApi = (poNumber: string, reason: string) => postVerification('reject', { poNumber, reason }, 'Failed to send PO back');

export async function fetchPOByNumber(poNumber: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-approvals/by-number/${encodeURIComponent(poNumber)}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching PO by number:', error);
        return null;
    }
}

export async function approvePO(poNumber: string, approvedBy?: string, pdfUrl?: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-approvals/approve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ poNumber, approvedBy, pdfUrl })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to approve PO');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error approving PO:', error);
        return { success: false, error: error.message };
    }
}

export async function rejectPO(poNumber: string, reason: string, rejectedBy?: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-approvals/reject`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ poNumber, reason, rejectedBy })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to reject PO');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error rejecting PO:', error);
        return { success: false, error: error.message };
    }
}

/**
 * Sends the WhatsApp notification for a newly CREATED PO (not at approval time).
 * Called from CreatePO.tsx after the PO is saved and the whatsapp_pdf has been
 * uploaded to S3.  This is completely separate from the approval PDF lifecycle.
 * whatsappPdfUrl must be the S3 URL of the freshly uploaded whatsapp_pdf.
 */
export async function sendWhatsAppPdfForPO(poNumber: string, whatsappPdfUrl: string) {
    console.log(
        '%c📱 [WhatsApp Frontend] Initiating WhatsApp notification dispatch...',
        'color: #25d366; font-weight: bold; font-size: 13px;',
        { poNumber, whatsappPdfUrl }
    );
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-approvals/send-whatsapp-pdf`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ poNumber, whatsappPdfUrl }),
        });
        if (!response.ok) {
            const errorText = await response.text();
            console.error('%c❌ [WhatsApp Frontend] Backend API returned error:', 'color: #ff3333; font-weight: bold;', errorText);
            throw new Error(errorText || 'Failed to send WhatsApp notification');
        }
        const resData = await response.json();
        console.log('%c✅ [WhatsApp Frontend] WhatsApp notification API request successful!', 'color: #25d366; font-weight: bold;', resData);
        return { success: true, data: resData };
    } catch (error: any) {
        console.error('%c❌ [WhatsApp Frontend] Exception caught during WhatsApp API call:', 'color: #ff3333; font-weight: bold;', error);
        return { success: false, error: error.message };
    }
}

export async function fetchUsers() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/users`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json() as { id: number; name: string; username: string }[];
    } catch (error) {
        console.error('Error fetching users:', error);
        return [];
    }
}

export async function fetchIndenters() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/users/indenters`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json() as { id: number; name: string; username: string }[];
    } catch (error) {
        console.error('Error fetching indenters:', error);
        return [];
    }
}

export async function fetchIndentHistory(indentNumber: string): Promise<any[]> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/indents/history?indentNumber=${encodeURIComponent(indentNumber)}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching indent history:', error);
        return [];
    }
}

export async function fetchPendingPODetails(): Promise<{ pendingPOs: any[] }> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/pending-details`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching pending PO details:', error);
        return { pendingPOs: [] };
    }
}

export async function completePOTracking(poNumber: string, remarks?: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/complete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ poNumber, remarks })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update PO status');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error completing PO tracking:', error);
        return { success: false, error: error.message };
    }
}

export async function addPOVendorUpdate(data: { poNumber: string; vendorStatus: string; expectedDate?: string; remarks?: string }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/vendor-updates`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to save vendor update');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error saving vendor update:', error);
        return { success: false, error: error.message };
    }
}

export async function updatePOVendorUpdate(id: number, data: { vendorStatus: string; expectedDate?: string; remarks?: string }) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/vendor-updates/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(body.error || 'Failed to update vendor update');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error updating vendor update:', error);
        return { success: false, error: error.message as string };
    }
}

export async function fetchPOVendorUpdates(poNumber: string): Promise<any[]> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/vendor-updates/${encodeURIComponent(poNumber)}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const data = await response.json();
        return data.updates || [];
    } catch (error) {
        console.error('Error fetching vendor updates:', error);
        return [];
    }
}

export async function deletePOMaster(poNumber: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/${encodeURIComponent(poNumber)}`, { method: 'DELETE' });
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(body.error || 'Failed to delete PO');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error deleting PO:', error);
        return { success: false, error: error.message as string };
    }
}

export async function updatePOMasterPdf(poNumber: string, pdf: string) {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/pdf`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ poNumber, pdf })
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to update PO pdf');
        }
        return { success: true };
    } catch (error: any) {
        console.error('Error updating PO pdf:', error);
        return { success: false, error: error.message };
    }
}

export async function fetchPOStatusDetails(poNumber: string): Promise<any | null> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/po-masters/status-details/${encodeURIComponent(poNumber)}`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching PO status details:', error);
        return null;
    }
}

export async function updateReceivedPhotoApi({
    poNumber,
    grnNumber,
    photoOfProduct,
    photoOfBill,
    oldPhotoUrl,
}: {
    poNumber?: string;
    grnNumber?: string;
    photoOfProduct?: string;
    photoOfBill?: string;
    oldPhotoUrl?: string;
}) {
    const response = await apiFetch(`${API_BASE_URL}/received/photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ poNumber, grnNumber, photoOfProduct, photoOfBill, oldPhotoUrl }),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update photo');
    }
    return response.json();
}

export async function updateMaterialCheckApi(id: number, body: { receivedMake?: string; damageStatus?: string; damageRemark?: string }) {
    const response = await apiFetch(`${API_BASE_URL}/received/material-check/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save material check');
    }
    return response.json();
}

// ── Accessory Tracking ──────────────────────────────────────────────────────

export type HrEmployeeRow = {
    id: number;
    code: string;
    name: string;
    department: string | null;
    isActive: boolean;
};

export async function fetchHrEmployees(): Promise<HrEmployeeRow[]> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/hr-employees`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching HR employees:', error);
        return [];
    }
}

export async function syncHrEmployeesNow() {
    const response = await apiFetch(`${API_BASE_URL}/hr-employees/sync`, { method: 'POST' });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to sync HR employees');
    }
    return response.json();
}

export type AccessoryIssueItemRow = {
    id: number;
    issueId: number;
    productName: string;
    department: string | null;
    departmentHead: string | null;
    firm: string | null;
    areaOfUse: string | null;
    productGroup: string | null;
    productCategory: string | null;
    productSubCategory: string | null;
    specifications: string | null;
    attachment: string | null;
    serialNo: string | null;
    uom: string;
    issuedQuantity: number;
    reusableQty: number;
    unusableQty: number;
    status: 'Issued' | 'Partially Returned' | 'Closed';
    returnedAt: string | null;
    returnRemarks: string | null;
    expiryDate: string | null;
    reissueLog: { at: string; by: string | null; from: string; to: string }[] | null;
};

export type AccessoryIssueRow = {
    id: number;
    createdAt: string;
    employeeCode: string;
    employeeName: string;
    issuedBy: string | null;
    status: 'Issued' | 'Partially Returned' | 'Closed';
    remarks: string | null;
    items: AccessoryIssueItemRow[];
};

export async function fetchAccessoryIssues(): Promise<AccessoryIssueRow[]> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/accessory-issues`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching accessory issues:', error);
        return [];
    }
}

export async function createAccessoryIssue(data: {
    employeeCode: string;
    employeeName: string;
    issuedBy?: string;
    remarks?: string;
    items: {
        productName: string;
        department?: string;
        departmentHead?: string;
        firm?: string;
        uom: string;
        quantity: number;
        areaOfUse?: string;
        productGroup?: string;
        productCategory?: string | null;
        productSubCategory?: string | null;
        specifications?: string;
        attachment?: string;
        serialNo?: string;
    }[];
}) {
    const response = await apiFetch(`${API_BASE_URL}/accessory-issues`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to create accessory issue');
    }
    return response.json();
}

export async function returnAccessoryItem(issueId: number, itemId: number, data: { reusableQty?: number; unusableQty?: number; returnRemarks?: string }) {
    const response = await apiFetch(`${API_BASE_URL}/accessory-issues/${issueId}/items/${itemId}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to record return');
    }
    return response.json();
}

export async function reissueAccessoryItem(issueId: number, itemId: number) {
    const response = await apiFetch(`${API_BASE_URL}/accessory-issues/${issueId}/items/${itemId}/reissue`, {
        method: 'POST',
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to reissue item');
    }
    return response.json();
}


// ── Repair Register ─────────────────────────────────────────────────────────

export type RepairOrderRow = {
    id: number;
    createdAt: string;
    department: string;
    departmentHead: string;
    firm: string | null;
    productName: string;
    uom: string;
    serialNo: string | null;
    quantity: number;
    receivedQty: number;
    party: string;
    expectedAmount: number;
    actualAmount: number;
    expectedDays: number;
    expectedReturn: string | null;
    photo: string | null;
    transportMode: string | null;
    vehicleNo: string | null;
    statusNote: string | null;
    status: 'Under Repair' | 'Partially Received' | 'Closed';
    remarks: string | null;
    sentBy: string | null;
    receivedAt: string | null;
    receiveRemarks: string | null;
};

export async function fetchRepairs(): Promise<RepairOrderRow[]> {
    try {
        const response = await apiFetch(`${API_BASE_URL}/repairs`);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error fetching repairs:', error);
        return [];
    }
}

export async function createRepairOut(data: {
    items: {
        department: string;
        departmentHead: string;
        firm?: string;
        productName: string;
        uom: string;
        serialNo?: string;
        quantity: number;
        party: string;
        expectedAmount: number;
        expectedDays: number;
        expectedReturn?: string;
        photo?: string;
        transportMode?: string;
        vehicleNo?: string;
        remarks?: string;
    }[];
}) {
    const response = await apiFetch(`${API_BASE_URL}/repairs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to create repair entry');
    }
    return response.json();
}

export async function updateRepairNote(id: number, note: string) {
    const response = await apiFetch(`${API_BASE_URL}/repairs/${id}/note`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save note');
    }
    return response.json();
}

export async function receiveRepairIn(id: number, data: { quantity: number; actualAmount?: number; remarks?: string }) {
    const response = await apiFetch(`${API_BASE_URL}/repairs/${id}/receive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to record repair in');
    }
    return response.json();
}


// ── Detail pages (full-page drill-down views) ────────────────────────────────
async function getDetail<T = any>(path: string): Promise<T> {
    const response = await apiFetch(`${API_BASE_URL}${path}`);
    if (!response.ok) {
        let message = `Request failed (${response.status})`;
        try { const body = await response.json(); if (body?.error) message = body.error; } catch { /* ignore */ }
        throw new Error(message);
    }
    return response.json();
}

export const fetchIndentDetail = (indentNumber: string) => getDetail(`/details/indent/${encodeURIComponent(indentNumber)}`);
// Resolves the stored PO PDF link (authenticated) so the UI can open it in a new tab.
export const fetchPOPdfUrl = async (poNumber: string): Promise<string> => {
    const data = await getDetail(`/po/pdf-url/${encodeURIComponent(poNumber)}`);
    return (data as any).url as string;
};
export const fetchPODetail = (poNumber: string) => getDetail(`/details/po/${encodeURIComponent(poNumber)}`);
export const fetchVendorDetail = (name: string) => getDetail(`/details/vendor?name=${encodeURIComponent(name)}`);
export const fetchContractorDetail = (name: string) => getDetail(`/details/contractor?name=${encodeURIComponent(name)}`);
export const fetchLoanPartyDetail = (name: string) => getDetail(`/details/loan-party?name=${encodeURIComponent(name)}`);
export const fetchLoanParties = () => getDetail<any[]>('/details/loan-parties');
export const fetchPartyLedgerList = () => getDetail<any[]>('/details/parties');
export const fetchProductDetail = (name: string) => getDetail(`/details/product?name=${encodeURIComponent(name)}`);

export interface ProductStock { current: number; indented: number; approved: number; incoming: number; found: boolean; inventoryId?: number | null }
export async function fetchStockForProducts(names: string[]): Promise<Record<string, ProductStock>> {
    const unique = Array.from(new Set(names.map((n) => (n || '').trim()).filter(Boolean)));
    if (!unique.length) return {};
    try {
        const data = await getDetail<{ stock: Record<string, ProductStock> }>(`/details/stock?names=${encodeURIComponent(unique.join('|'))}`);
        return data.stock || {};
    } catch (error) {
        console.error('Error fetching stock:', error);
        return {};
    }
}

export interface StockInRow {
    type: 'GRN' | 'Manual';
    date: string;
    item: string;
    quantity: number;
    uom: string | null;
    department: string | null;
    firm: string | null;
    grnNumber: string | null;
    poNumber: string | null;
    indentNumber: string | null;
    vendor: string | null;
    billNumber: string | null;
    remark: string | null;
    by: string | null;
}

// All stock-in entries (GRN receipts + manual stock in), newest first.
export async function fetchStockInList(): Promise<StockInRow[]> {
    const response = await apiFetch(`${API_BASE_URL}/inventory/stock-in`);
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `HTTP error! status: ${response.status}`);
    }
    return await response.json();
}

// Current workflow stage of each indent line: { [indentId]: "Indent Created" | "RFQ Sent – …" | … }
export type IndentPoStatus = { poNumber: string; vendorStatus: string; expectedDate: string | null; remarks: string };

export async function fetchIndentStageInfo(ids: number[]): Promise<{ stages: Record<number, string>; poStatus: Record<number, IndentPoStatus> }> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (!unique.length) return { stages: {}, poStatus: {} };
    try {
        const data = await getDetail<{ stages: Record<number, string>; poStatus?: Record<number, IndentPoStatus> }>(`/details/stages?ids=${unique.join(',')}`);
        return { stages: data.stages || {}, poStatus: data.poStatus || {} };
    } catch (error) {
        console.error('Error fetching stages:', error);
        return { stages: {}, poStatus: {} };
    }
}

export async function fetchIndentStages(ids: number[]): Promise<Record<number, string>> {
    return (await fetchIndentStageInfo(ids)).stages;
}

export async function purchaseVerifyApi(body: { ids: number[]; remark?: string; verified?: boolean }) {
    const response = await apiFetch(`${API_BASE_URL}/received/purchase-verify`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update purchase check');
    }
    return response.json();
}

// Pending lines of this PO that are hidden from the current user / picked firm.
export interface PoHiddenItems {
    total: number;
    hidden: { product: string; firm: string; hasAccess: boolean }[];
}
export async function fetchPoHiddenItems(poNumber: string): Promise<PoHiddenItems> {
    return quotationJson(`/received/po-hidden-items?poNumber=${encodeURIComponent(poNumber)}`);
}

export interface StockSummary {
    firm: string; total: number; available: number; own: number; common: number;
    addTo: { id: number; department: string } | null;
    others: { firm: string; qty: number }[];
}
export async function fetchStockSummary(q: { item: string; firm: string; uom?: string; department?: string; departmentHead?: string }): Promise<StockSummary> {
    const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
    return quotationJson(`/inventory/stock-summary?${params}`);
}

// Receive drafts: saved by "Stock In Verified", finalised on the Purchase Verified page.
export interface ReceiveDraftLine {
    indentId: number;
    indentNumber: string;
    product: string;
    make: string;
    uom: string;
    poRate: number;
    quantity: number;
    purchaseReturn: number;
    damagedQuantity: number;
    rate: string;
    remark: string;
    purchaseRemark: string;
    actualReceivedWeight?: number;
    varianceReason?: string;
}

export interface ReceiveDraft {
    id: number;
    createdAt: string;
    createdBy: string | null;
    poNumber: string;
    vendor: string;
    payload: {
        header: {
            firm?: string;
            receiveType: 'Partial' | 'Full';
            billStatus: string;
            billNumber?: string;
            billAmount?: number;
            photoOfProduct: string;
            photoOfBill: string;
        };
        lines: ReceiveDraftLine[];
    };
}

async function draftRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await apiFetch(`${API_BASE_URL}/receive-drafts${path}`, {
        method,
        ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Draft request failed');
    }
    return response.json();
}

export const fetchReceiveDrafts = () => draftRequest<ReceiveDraft[]>('');
export const createReceiveDraft = (body: Pick<ReceiveDraft, 'poNumber' | 'vendor' | 'payload'>) => draftRequest<ReceiveDraft>('', 'POST', body);
export const submitReceiveDraft = (id: number, edits: Partial<ReceiveDraftLine>[]) => draftRequest<{ count: number }>(`/${id}/submit`, 'POST', { edits });
export const deleteReceiveDraft = (id: number) => draftRequest<{ success: boolean }>(`/${id}`, 'DELETE');
