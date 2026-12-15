/**
 * Smart search engine shared by every search box in the app.
 *
 * - Order independent:   "80 mm pipe" == "pipe 80 mm" == "80 pipe mm"
 * - Unit aware:          "80mm" == "80 mm" == "80-mm" == "80 millimeter"
 * - Words can be spread over different fields (name, size, brand ...)
 * - Typo tolerant:       "pipee", "peipe" -> "pipe" (words of 4+ letters)
 * - Ranked:              exact word > word prefix > substring > typo match
 * - Related fallback:    if nothing matches ALL words, rows matching SOME words
 *                        are suggested (see `smartFilter`).
 */

// ---------------------------------------------------------------- normalizing

/** canonical unit -> spellings that should be treated as the same word */
const UNIT_ALIASES: Record<string, string[]> = {
    mm: ['millimeter', 'millimeters', 'millimetre', 'millimetres'],
    cm: ['centimeter', 'centimeters', 'centimetre', 'centimetres'],
    mtr: ['meter', 'meters', 'metre', 'metres', 'mtrs'],
    inch: ['inches'],
    ft: ['feet', 'foot'],
    kg: ['kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'],
    gm: ['gms', 'gram', 'grams'],
    ltr: ['liter', 'liters', 'litre', 'litres', 'ltrs'],
    pcs: ['pc', 'piece', 'pieces', 'nos'],
};

/** words that mean the same thing for searching (both directions) */
const SYNONYM_GROUPS: string[][] = [
    ['pipe', 'tube'],
];

const aliasMap = new Map<string, string>();
for (const [canon, list] of Object.entries(UNIT_ALIASES)) {
    aliasMap.set(canon, canon);
    list.forEach((a) => aliasMap.set(a, canon));
}

const synonymMap = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
    for (const w of group) synonymMap.set(w, group.filter((g) => g !== w));
}

const isNumeric = (s: string) => /^\d+(\.\d+)?$/.test(s);

/** text -> list of normalized words */
export function tokenize(input: unknown): string[] {
    if (input === null || input === undefined) return [];
    let s = String(input).toLowerCase();
    s = s.replace(/["”″]/g, ' inch ').replace(/'/g, ' ');
    s = s.replace(/(\d)\.(\d)/g, '$1\uE000$2'); // keep decimals like 2.5 together
    s = s.replace(/[^\p{L}\p{N}\uE000]+/gu, ' ');
    s = s.replace(/(\d)(\p{L})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2'); // 80mm -> 80 mm
    s = s.replace(/\uE000/g, '.');
    const out: string[] = [];
    for (const w of s.split(' ')) {
        if (!w) continue;
        out.push(aliasMap.get(w) ?? w);
    }
    return out;
}

// ---------------------------------------------------------------- fuzzy

/** Damerau-Levenshtein distance, gives up (returns max+1) once above `max`. */
function editDistance(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const al = a.length;
    const bl = b.length;
    let prev2: number[] = [];
    let prev: number[] = Array.from({ length: bl + 1 }, (_, j) => j);
    for (let i = 1; i <= al; i++) {
        const cur: number[] = [i];
        let rowMin = i;
        for (let j = 1; j <= bl; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                v = Math.min(v, prev2[j - 2] + 1);
            }
            cur[j] = v;
            if (v < rowMin) rowMin = v;
        }
        if (rowMin > max) return max + 1;
        prev2 = prev;
        prev = cur;
    }
    return prev[bl];
}

// ---------------------------------------------------------------- scoring

const SCORE_EXACT = 3;
const SCORE_PREFIX = 2;
const SCORE_SUBSTRING = 1;
const SCORE_FUZZY = 0.5;

/** How well one query word matches a list of document words (0 = no match). */
function scoreWord(q: string, words: string[]): number {
    const numeric = isNumeric(q);
    let best = 0;
    for (const w of words) {
        let s = 0;
        if (w === q) {
            s = SCORE_EXACT;
        } else if (numeric) {
            // 80 must not match 800 / 180, but 80 may match 80.5 and long numbers may be prefixes
            if (w.startsWith(q + '.')) s = SCORE_PREFIX;
            else if (q.length >= 3 && /^\d/.test(w) && w.startsWith(q)) s = SCORE_PREFIX;
        } else if (w.startsWith(q)) {
            s = SCORE_PREFIX;
        } else if (q.length >= 2 && w.includes(q)) {
            s = SCORE_SUBSTRING;
        } else if (q.length >= 4 && !isNumeric(w)) {
            const max = q.length >= 8 ? 2 : 1;
            if (
                editDistance(q, w, max) <= max ||
                (w.length > q.length && editDistance(q, w.slice(0, q.length), max) <= max)
            ) {
                s = SCORE_FUZZY;
            }
        }
        if (s > best) {
            best = s;
            if (best === SCORE_EXACT) break;
        }
    }
    return best;
}

function scoreToken(q: string, words: string[]): number {
    let best = scoreWord(q, words);
    if (best < SCORE_EXACT) {
        const syns = synonymMap.get(q);
        if (syns) {
            for (const syn of syns) best = Math.max(best, scoreWord(syn, words) * 0.9);
        }
    }
    return best;
}

export interface SmartMatcher {
    /** query had no usable words (everything matches) */
    empty: boolean;
    /** 0 = no match; higher = better. Every query word must match. */
    score(values: unknown): number;
    /** like score but also accepts rows matching only some words (lower score) */
    relatedScore(values: unknown): number;
}

function flatten(values: unknown, out: string[]) {
    if (values === null || values === undefined) return;
    if (Array.isArray(values)) {
        for (const v of values) flatten(v, out);
        return;
    }
    if (typeof values === 'object') return;
    out.push(String(values));
}

export function createMatcher(query: string): SmartMatcher {
    const qTokens = Array.from(new Set(tokenize(query)));
    const empty = qTokens.length === 0;

    const prepare = (values: unknown) => {
        const parts: string[] = [];
        flatten(values, parts);
        return tokenize(parts.join(' '));
    };

    const run = (values: unknown, related: boolean) => {
        if (empty) return 1;
        const words = prepare(values);
        if (words.length === 0) return 0;
        let total = 0;
        let matched = 0;
        for (const q of qTokens) {
            const s = scoreToken(q, words);
            if (s > 0) {
                matched++;
                total += s;
            }
        }
        if (matched === qTokens.length) return total / qTokens.length + 1;
        if (related && matched > 0) return (matched / qTokens.length) * (total / matched) * 0.5;
        return 0;
    };

    return {
        empty,
        score: (v) => run(v, false),
        relatedScore: (v) => run(v, true),
    };
}

// ---------------------------------------------------------------- helpers

/** true when every word of `query` is found in `values` (string, number, or array of them) */
export function smartMatch(values: unknown, query: string): boolean {
    return createMatcher(query).score(values) > 0;
}

export interface SmartFilterResult<T> {
    items: T[];
    /** true when nothing matched exactly and `items` are related (partial) suggestions */
    related: boolean;
}

/**
 * Filter + rank a list. Best matches first. If no item matches every word,
 * falls back to items that match some of the words (related suggestions).
 */
export function smartFilter<T>(
    items: T[],
    query: string,
    getValues: (item: T) => unknown,
    opts: { fallbackToRelated?: boolean } = {},
): SmartFilterResult<T> {
    const matcher = createMatcher(query);
    if (matcher.empty) return { items, related: false };

    const rank = (fn: (v: unknown) => number) =>
        items
            .map((item, index) => ({ item, index, score: fn(getValues(item)) }))
            .filter((r) => r.score > 0)
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .map((r) => r.item);

    const exact = rank(matcher.score);
    if (exact.length > 0 || opts.fallbackToRelated === false) return { items: exact, related: false };
    return { items: rank(matcher.relatedScore), related: true };
}

/** Pick `fields` of a row into a values array (for objects). */
export function pickFields(row: unknown, fields: string[]): unknown[] {
    const r = row as Record<string, unknown>;
    return fields.map((f) => r?.[f]);
}

// ---------------------------------------------------------------- server query

/** words of a query, for sending to / building a backend filter */
export const searchWords = (query: string) => Array.from(new Set(tokenize(query)));
