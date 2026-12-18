export type Sheet = 'INDENT' | 'RECEIVED' | 'MASTER' | 'USER' | 'PO MASTER' | 'PO_MASTER' | 'INVENTORY' | 'QUOTATION HISTORY' | 'MASTER_DATA' | 'STORE OUT APPROVAL' | 'THREE_PARTY_APPROVAL' | 'VENDOR_RATE_UPDATE' | 'APPROVED_INDENT' | 'LOAN';

export type IndentSheet = {
    id: number;
    timestamp: string;
    indentNumber: string;
    make?: string | null;
    indenterName: string;
    firm: string;
    department: string;
    areaOfUse: string;
    departmentHead: string;
    productName: string;
    quantity: number;
    uom: string;
    specifications: string;
    indentApprovedBy: string;
    indentType: string;
    attachment: string;
    planned1: string;
    actual1: string;
    timeDelay1: string;
    vendorType: string;
    approvedQuantity: number;
    planned2: string;
    actual2: string;
    timeDelay2: string;
    vendorName1: string;
    rate1: number;
    paymentTerm1: string;
    vendorName2: string;
    rate2: number;
    paymentTerm2: string;
    vendorName3: string;
    rate3: number;
    paymentTerm3: string;
    comparisonSheet: string;
    quotes?: { slot: number; vendorName: string | null; vendorId: number | null; rate: number | null; paymentTerm: string | null; deliveryTime: number | null; comparisonSheet: string | null }[];
    planned3: string;
    actual3: string;
    timeDelay3: string;
    approvedVendorName: string;
    approvedRate: number;
    approvedPaymentTerm: string;
    approvedDate: string;
    planned4: string;
    actual4: string;
    timeDelay4: string;
    poNumber: string;
    poCopy: string;
    planned5: string;
    actual5: string;
    timeDelay5: string;
    receiveStatus: string;
    planned6: string;
    actual6: string;
    timeDelay6: string;
    issueApprovedBy: string;
    issueStatus: string;
    issuedQuantity: number;
    planned7: string;
    actual7: string;
    timeDelay7: string;
    billStatus: string;
    billNumber: string;
    qty: number;
    leadTimeToLiftMaterial: string;
    typeOfBill: string;
    billAmount: number;
    discountAmount: number;
    paymentType: string;
    advanceAmountIfAny: number;
    photoOfBill: string;
    rate: number;

    // Snake case equivalents for Supabase
    indent_number?: string;
    actual_7?: string;
    bill_status?: string;
    bill_number?: string;
    lead_time_to_lift_material?: string;
    type_of_bill?: string;
    bill_amount?: number;
    discount_amount?: number;
    payment_type?: string;
    advance_amount_if_any?: number;
    photo_of_bill?: string;
    product_name?: string;
    approved_quantity?: number;

    // Backend virtual/relation fields
    status?: string;
    approvedIndents?: any[];
    threePartyApproval?: any[];
    vendorRateUpdates?: any[];
    poMasters?: any[];
};

export type ReceivedSheet = {
    timestamp: string;
    indentNumber: string;
    poNumber: string;
    vendor: string;
    product: string;
    receivedQuantity: number;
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
};

export type InventorySheet = {
    inventoryId: number | null;
    itemName: string;
    departmentHead: string;
    departmentHeadId?: number | null;
    department?: string;
    departmentId?: number | null;
    uom: string;
    uomId?: number | null;
    additionalUoms?: { uomName: string; uomId: number; conversionToBase: number }[] | null;
    productGroups?: { id: number; name: string }[] | null;
    specifications?: { id: number; name: string }[] | null;
    itemCategoryId?: number | null;
    productSubCategoryId?: number | null;
    individualRate: number;
    indented: number;
    approved: number;
    purchaseQuantity: number;
    stockIn: number;
    storeOut: number;
    loanOut: number;
    repairOut?: number;
    current: number;
    // Minimum stock alert level (null = not set) and the product-level stock it is compared against
    minStock?: number | null;
    totalStock?: number;
    belowMin?: boolean;
    // Stock across every inventory row of this product, per department
    stockByDepartment?: { department: string; qty: number }[];
    totalPrice: number;
    colorCode: string;
    firmName?: string | null;
};

export type PoMasterSheet = {
    id?: number;
    timestamp: string | null;
    party_name: string;
    po_number: string | null;
    quotation_number: string | null;
    quotation_date: string | null;
    enquiry_number: string | null;
    enquiry_date: string | null;
    internal_code: string | null;
    product: string | null;
    description: string | null;
    quantity: number | null;
    unit: string | null;
    rate: number | null;
    gst_percent: number | null;
    discount_percent: number | null;
    amount: number | null;
    total_po_amount: number | null;
    prepared_by: string | null;
    approved_by: string | null;
    pdf_url: string | null;
    term_1: string | null;
    term_2: string | null;
    term_3: string | null;
    term_4: string | null;
    term_5: string | null;
    term_6: string | null;
    term_7: string | null;
    term_8: string | null;
    term_9: string | null;
    term_10: string | null;
    leadTime?: string | null;
    email_send_status?: boolean | null;
    created_at?: string | null;
    updated_at?: string | null;
};

export type Vendor = {
    vendorName: string;
    gstin: string;
    address: string;
    email: string;
    price: number | null;
};

export type MasterDataRow = {
    id?: number;
    vendorName?: string;
    vendorGstin?: string | null;
    vendorAddress?: string | null;
    vendorEmail?: string | null;
    paymentTerm?: string | null;
    department?: string | null;
    departmentHead?: string | null;
    itemName?: string | null;
    uom?: string | null;
    firmName?: string | null;
    createdAt?: string | null;

    // Snake case equivalents for Database compatibility
    vendor_name?: string;
    vendor_gstin?: string | null;
    vendor_address?: string | null;
    vendor_email?: string | null;
    payment_term?: string | null;
    department_head?: string | null;
    firm_name?: string | null;
    uom_name?: string | null;
    contact_person?: string | null;
    mobile?: string | null;
    pan_number?: string | null;
    state?: string | null;
    pin_code?: string | null;
    itemCategoryId?: number | null;
    inventoryStatus?: string | null;
    price?: number | null;
    isActive?: boolean;
};

export type MasterConfigSheet = {
    vendors: Vendor[];
    paymentTerms: string[];
    departments: string[];
    groupHeads: Record<string, string[]>; // category -> items[] (legacy key, kept for compatibility)
    companyName: string;
    companyAddress: string;
    companyGstin: string;
    companyPhone: string;
    billingAddress: string;
    companyPan: string;
    destinationAddress: string;
    defaultTerms: string[];

    // Department / Department Head driven fields
    createGroupHeads?: string[];                         // List of department head names (from DepartmentHead table)
    groupHeadItems?: Record<string, string[]>;           // departmentHead -> itemNames[]
    uomLookup?: Record<string, Record<string, string>>; // departmentHead -> itemName -> uom
    firms?: string[];
    departmentToGroupHead?: Record<string, string>;      // department -> departmentHead
    groupHeadToDepartment?: Record<string, string>;      // departmentHead -> department
    itemToCategory?: Record<string, string>;             // itemName -> categoryName
};

export type UserPermissions = {
    id?: number;
    rowIndex?: number;
    username: string;
    password: string;
    name: string;
    contactNumber?: string;
    contact_number?: string;
    role?: string;
    modifyAccess?: 'EDIT' | 'VIEW';
    modify_access?: 'EDIT' | 'VIEW';
    pageModifyAccess?: Record<string, 'EDIT' | 'VIEW'>;

    administrate: boolean;
    createIndent: boolean;
    allIndent: boolean;
    createPo: boolean;
    indentApprovalView: boolean;
    indentApprovalAction: boolean;
    updateVendorView: boolean;
    updateVendorAction: boolean;
    threePartyApprovalView: boolean;
    threePartyApprovalAction: boolean;
    receiveItemView: boolean;
    receiveItemAction: boolean;
    purchaseCheck: boolean;
    storeOutApprovalView: boolean;
    storeOutApprovalAction: boolean;
    quotation: boolean;
    pendingIndentsView: boolean;
    poApprovalView: boolean;
    poVerificationView: boolean;
    ordersView: boolean;
    poMaster: boolean;

    // New permissions for Dashboard and Inventory
    dashboard: boolean;
    inventory: boolean;
    masterData: boolean;
    setting: boolean;
    statusOfPo: boolean;
    accessoryTracking: boolean;
    repair: boolean;
    firmAccess?: string[];
};

export const allPermissionKeys = [
    "administrate",
    "createIndent",
    "allIndent",
    "createPo",
    "indentApprovalView",
    "indentApprovalAction",
    "updateVendorView",
    "updateVendorAction",
    "threePartyApprovalView",
    "threePartyApprovalAction",
    "receiveItemView",
    "receiveItemAction",
    "purchaseCheck",
    "storeOutApprovalView",
    "storeOutApprovalAction",
    "quotation",
    "pendingIndentsView",
    "poApprovalView",
    "poVerificationView",
    "ordersView",
    "poMaster",
    "dashboard",
    "inventory",
    "masterData",
    "setting",
    "statusOfPo",
    "accessoryTracking",
    "repair",
] as const;



export type QuotationHistorySheet = {
    timestamp: string;
    quatationNo: string;      // Note: matches sheet spelling
    supplierName: string;
    adreess: string;          // Note: matches sheet spelling
    gst: string;
    indent_id: number;
    indentNo: string;
    product: string;
    description: string;
    qty: string;
    unit: string;
    pdfLink: string;
    firm: string;
    // Revision tracking (optional: absent on rows created before revisions existed)
    baseQuotationNo?: string | null;
    revisionNo?: number;
    isLatest?: boolean;
    quotationDescription?: string | null;
};

export type SheetData =
    | IndentSheet
    | ReceivedSheet
    | UserPermissions
    | PoMasterSheet
    | InventorySheet
    | QuotationHistorySheet
    | MasterDataRow;
