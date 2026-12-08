import { ProductLink } from './EntityLinks';
import MakeText from './MakeText';

type ProductItem = { product?: string | null; productName?: string | null; itemName?: string | null; make?: string | null };

const nameOf = (item: ProductItem) => (item.product || item.productName || item.itemName || '').trim();

/**
 * Every product of an indent, one per line, each a clickable link to its product & stock page.
 * Left-aligned with wrapping so long names line up neatly in table cells.
 */
export default function ProductLinkList({ items, className = '' }: { items: ProductItem[]; className?: string }) {
    if (!items || items.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
    return (
        <div className={`flex flex-col items-start gap-1 text-left text-xs ${className}`} onClick={(e) => e.stopPropagation()}>
            {items.map((item, idx) => {
                const name = nameOf(item);
                return (
                    <span key={`${name}-${idx}`} className="block max-w-[280px] whitespace-normal break-words leading-snug">
                        {items.length > 1 && <span className="mr-1 text-muted-foreground tabular-nums">{idx + 1}.</span>}
                        <ProductLink value={name || '—'} />
                        <MakeText make={item.make} />
                    </span>
                );
            })}
        </div>
    );
}
