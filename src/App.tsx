import { useContext, useRef, type ReactNode } from 'react';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import Sidebar from '@/components/element/Sidebar';
import { UNSAFE_LocationContext as LocationContext, useOutlet } from 'react-router-dom';
import { cn } from '@/lib/utils';
import type { RouteAttributes } from './types';

// Full-page drill-down routes (see main.tsx). Everything else is treated as a list page.
const DETAIL_PATH = /^\/(indent|po|vendor|product|loan-ledger|contractor)\/./;
const PAGE = 'absolute inset-0 overflow-y-auto p-4 md:p-6 pb-10';

// Keeps the list page mounted (only hidden) while a detail page is open, so "Back" returns to
// exactly the same scroll position, tab, filters and search.
function KeepListOutlet() {
    const outlet = useOutlet();
    const current = useContext(LocationContext);
    const { pathname } = current.location;
    const isDetail = DETAIL_PATH.test(pathname);
    const kept = useRef<{ outlet: ReactNode; context: typeof current } | null>(null);
    const covered = useRef(false);
    const visit = useRef(0);

    if (isDetail) {
        // A dialog lives outside the hidden page and would stay on top of the detail page,
        // so in that case let the list unmount (which closes the dialog).
        if (!covered.current && document.querySelector('[role="dialog"], [role="alertdialog"]')) {
            kept.current = null;
        }
        covered.current = true;
    } else {
        // Coming from a detail page by anything other than Back (e.g. sidebar click) opens a fresh list.
        if (covered.current && current.navigationType !== 'POP') visit.current += 1;
        covered.current = false;
        kept.current = { outlet, context: current };
    }

    const list = kept.current;

    return (
        <div className="relative flex-1 w-full min-h-0">
            {list && (
                <div
                    key={`${list.context.location.pathname}:${visit.current}`}
                    className={cn(PAGE, isDetail && 'invisible')}
                >
                    {/* The hidden list keeps seeing its own URL, not the detail page's */}
                    <LocationContext.Provider value={list.context}>{list.outlet}</LocationContext.Provider>
                </div>
            )}
            {isDetail && (
                <div key={pathname} className={PAGE}>
                    {outlet}
                </div>
            )}
        </div>
    );
}

export default ({ routes }: { routes: RouteAttributes[] }) => {
    return (
        <div className="flex w-full h-screen overflow-hidden bg-white">
            <SidebarProvider>
                <Sidebar items={routes} variant="sidebar" collapsible="icon" />
                <SidebarInset className="min-w-0 flex flex-col h-screen overflow-hidden bg-white">
                    <KeepListOutlet />
                </SidebarInset>
            </SidebarProvider>
        </div>
    );
};
