import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

export function formatDate(date: Date): string {
    const d = date.getDate().toString().padStart(2, '0');
    const m = (date.getMonth() + 1).toString().padStart(2, '0'); // months are 0-based
    const y = date.getFullYear();
    return `${d}/${m}/${y}`;
}

export function calculateTotal(
    rate: number,
    gstPercent: number,
    discountPercent: number,
    quantity: number
): number {
    const baseAmount = rate * quantity;
    const discountedAmount = baseAmount - (baseAmount * discountPercent) / 100;
    const totalWithGst = discountedAmount + (discountedAmount * gstPercent) / 100;
    return parseFloat(totalWithGst.toFixed(2)); // Rounded to 2 decimal places
}

export function calculateSubtotal(
    items: {
        rate: number;
        quantity: number;
        discountPercent: number;
    }[]
): number {
    const total = items.reduce((sum, item) => {
        const base = item.rate * item.quantity;
        const discounted = base - (base * item.discountPercent) / 100;
        return sum + discounted;
    }, 0);

    return parseFloat(total.toFixed(2));
}

export function calculateTotalGst(
    items: {
        rate: number;
        quantity: number;
        discountPercent: number;
        gstPercent: number;
    }[]
): number {
    const totalGst = items.reduce((sum, item) => {
        const base = item.rate * item.quantity;
        const discounted = base - (base * item.discountPercent) / 100;
        const gstAmount = (discounted * item.gstPercent) / 100;
        return sum + gstAmount;
    }, 0);

    return parseFloat(totalGst.toFixed(2));
}

export function calculateGrandTotal(
    items: {
        rate: number;
        quantity: number;
        discountPercent: number;
        gstPercent: number;
    }[]
): number {
    const subtotal = calculateSubtotal(items);
    const gst = calculateTotalGst(items);
    return parseFloat((subtotal + gst).toFixed(2));
}


export function formatNumber(num: number) {
    if (num >= 1_000_000_000) {
        return (num / 1_000_000_000).toFixed(1).replace(/\.0$/, '') + 'B';
    }
    if (num >= 1_000_000) {
        return (num / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
    }
    if (num >= 1_000) {
        return (num / 1_000).toFixed(1).replace(/\.0$/, '') + 'k';
    }
    return num.toString();
}

export function formatFirmName(name?: string | null): string {
    if (!name) return '';
    const trimmed = name.trim();
    const upper = trimmed.toUpperCase();

    if (upper.includes('OIL EXTRACTIONS') || upper.includes('OIL EXTRACTION')) return 'SSOE pvt ltd';
    if (upper.includes('ETHANOL')) return 'SSEAS pvt ltd';
    if (upper.includes('WAREHOUSING')) return 'SSWAP pvt ltd';
    if (upper.includes('GLOBAL')) return 'SSG pvt ltd';

    return trimmed;
}

export function debounce<T extends (...args: any[]) => any>(
    func: T,
    wait: number
): (...args: Parameters<T>) => void {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    return (...args: Parameters<T>) => {
        if (timeout) clearTimeout(timeout);
        timeout = setTimeout(() => {
            func(...args);
        }, wait);
    };
}


// Units that already measure weight — items in these need no separate kg field.
const WEIGHT_UOMS = new Set(['KG', 'KGS', 'GRAM', 'GRAMS', 'GM', 'TON', 'TONS', 'TONNE']);

export function isWeightUom(uom?: string | null): boolean {
    return WEIGHT_UOMS.has(String(uom || '').trim().toUpperCase());
}


// "SSPL/SSEAS PVT LTD/STORES/26-27/648" -> "SSEAS/26-27/648" (display only; the full number stays in the link/tooltip).
export function shortPoNumber(po?: string | null): string {
    const v = (po || '').trim();
    const parts = v.split('/').map(x => x.trim());
    if (parts.length < 4) return v;
    const firm = parts[1].replace(/\s*PVT\.?\s*LTD\.?$/i, '').trim();
    return `${firm}/${parts.slice(-2).join('/')}`;
}
