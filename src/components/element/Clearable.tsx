import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

// Position of the cross, so it does not sit on top of the dropdown arrow / date / number controls.
const PLACE = {
    select: { button: 'right-9', field: '[&_[data-slot=select-trigger]]:pr-16' },
    input: { button: 'right-2', field: '[&_input]:pr-9' },
    date: { button: 'right-10', field: '' },
    number: { button: 'right-8', field: '[&_input]:pr-16' },
    textarea: { button: 'right-2 !top-5', field: '[&_textarea]:pr-9' },
    file: { button: 'right-2', field: '' },
};

// Wraps a form box and shows a cross that empties it, only while it has a value.
export default function Clearable({ show, onClear, type = 'select', children }: {
    show: boolean;
    onClear: (box: HTMLElement) => void;
    type?: keyof typeof PLACE;
    children: ReactNode;
}) {
    return (
        <div className={cn('relative min-w-0', show && PLACE[type].field)}>
            {children}
            {show && (
                <button
                    type="button"
                    aria-label="Clear"
                    title="Clear"
                    className={cn('absolute top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-destructive', PLACE[type].button)}
                    onClick={(e) => onClear(e.currentTarget.parentElement as HTMLElement)}
                >
                    <X className="size-4" />
                </button>
            )}
        </div>
    );
}
