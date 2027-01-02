import {
    Sidebar,
    SidebarContent,
    SidebarGroup,
    SidebarMenu,
    SidebarMenuItem,
    SidebarMenuButton,
    SidebarHeader,
    SidebarFooter,
    SidebarSeparator,
} from '@/components/ui/sidebar';
import { useAuth } from '@/context/AuthContext';
import { useSheets } from '@/context/SheetsContext';
import { useFirm, ALL_FIRMS } from '@/context/FirmContext';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { RouteAttributes } from '@/types';
import { LogOut, RotateCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import Logo from './Logo';
import { useMemo } from 'react';

export default ({ items, variant, collapsible }: { items: RouteAttributes[]; variant?: 'sidebar' | 'floating' | 'inset'; collapsible?: 'offcanvas' | 'icon' | 'none' }) => {
    const navigate = useNavigate();
    const { badgeCounts, updateAll, allLoading } = useSheets();

    const countKeyMap: Record<string, keyof typeof badgeCounts> = {
        'approve-indent':       'approveIndent',
        'vendor-rate-update':   'vendorRateUpdate',
        'multi-party-approval': 'threePartyApproval',
        'pending-pos':          'pendingPOs',
        'receive-items':        'receiveItems',
        'store-out-approval':   'storeOut',
        'loan-out-approval':    'loanOut',
    };
    const { user, logout } = useAuth();
    const { selectedFirm, firms, chooseFirm } = useFirm();

    // The logic to check if a user has permission for a specific route item
    const hasPermission = useMemo(() => {
        return (routeItem: RouteAttributes) => {
            // Priority 1: If the item has no gateKey, it's a public/master page, show it by default
            if (!routeItem.gateKey) return true;
            if (routeItem.altGateKey && (user as any)?.[routeItem.altGateKey] === true) return true;

            // Priority 2: Check the permission value from the user object (synced from DB)
            const userPermission = (user as any)?.[routeItem.gateKey];

            // If the permission data is missing entirely from the DB JSON, hide it as requested
            if (userPermission === undefined || userPermission === null) {
                return false;
            }

            // Handle string values like 'TRUE', 'FALSE', 'No Access'
            if (typeof userPermission === 'string') {
                return userPermission.toUpperCase() === 'TRUE';
            }

            // Handle boolean values (like inventory: false)
            if (typeof userPermission === 'boolean') {
                return userPermission;
            }

            // Handle numbers (0 = false, 1 = true)
            if (typeof userPermission === 'number') {
                return userPermission !== 0;
            }

            // Default to false for any other non-truthy values
            return !!userPermission;
        };
    }, [user]);

    // Filter items based on the permission logic
    const filteredItems = useMemo(() => {
        if (!user) return [];

        return items.filter((item) => {
            // Hidden routes (e.g. Store Out / Approval when direct execution is enabled)
            if (item.hidden) {
                return false;
            }

            // Role-based gate: hide if roleKey doesn't match user's role
            if (item.roleKey && (user as any).role !== item.roleKey) {
                return false;
            }

            // Check legacy gateKey 'No Access' condition first if applicable
            if (item.gateKey && (user as any)[item.gateKey] === 'No Access') {
                return false;
            }

            // Apply the new refined permission check
            const allowed = hasPermission(item);
            return allowed;
        });
    }, [items, user, hasPermission]);

    // Early return if user context is missing
    if (!user) {
        return null;
    }

    return (
        <Sidebar side="left" variant={variant || 'inset'} collapsible={collapsible || 'offcanvas'}>
            <SidebarHeader className="p-3 border-b-1">
                <div className="flex justify-between items-start">
                    <div className="flex items-center gap-2">
                        <Logo />
                        <div className="group-data-[collapsible=icon]:hidden">
                            <h2 className="text-xl font-bold">Store App</h2>
                            <p className="text-sm">Management System</p>
                        </div>
                    </div>
                    <Button
                        variant="ghost"
                        className="size-7 group-data-[collapsible=icon]:hidden"
                        onClick={() => updateAll()}
                        disabled={allLoading}
                    >
                        <RotateCw className={`size-4 ${allLoading ? 'animate-spin' : ''}`} />
                    </Button>
                </div>
                <SidebarSeparator className="group-data-[collapsible=icon]:hidden" />
                {firms.length > 0 && (
                    <div className="px-3 pb-2 group-data-[collapsible=icon]:hidden">
                        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Firm</p>
                        <Select value={firms.length === 1 ? firms[0] : selectedFirm ?? ALL_FIRMS} onValueChange={chooseFirm}>
                            <SelectTrigger className="h-8 w-full text-xs">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {firms.length > 1 && <SelectItem value={ALL_FIRMS}>All Firms (merged)</SelectItem>}
                                {firms.map((f) => (
                                    <SelectItem key={f} value={f}>{f}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                )}
                <div className="flex justify-between items-center px-3 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                    <div>
                        <p>
                            Name: <span className="font-semibold">{user.name}</span>
                        </p>
                        <p>
                            Username: <span className="font-semibold">{user.username}</span>
                        </p>
                    </div>
                    <Button variant="outline" className="size-8" onClick={() => logout()}>
                        <LogOut />
                    </Button>
                </div>
            </SidebarHeader>
            <SidebarContent className="py-2 border-b-1">
                <SidebarGroup className="px-3">
                    <SidebarMenu className="gap-2">
                        {filteredItems.map((item, i) => (
                            <SidebarMenuItem key={`${item.path}-${i}`}>
                                <SidebarMenuButton
                                    className="transition-colors duration-200 rounded-md py-5 font-medium text-secondary-foreground [&>svg]:size-5"
                                    onClick={() => navigate(item.path)}
                                    isActive={window.location.pathname.slice(1) === item.path}
                                    tooltip={item.name}
                                >
                                    {item.icon}
                                    <span className="group-data-[collapsible=icon]:hidden truncate">
                                        {item.name}
                                    </span>
                                    {(() => {
                                        const key = countKeyMap[item.path];
                                        const count = key ? (badgeCounts[key] ?? 0) : 0;
                                        return count > 0 ? (
                                            <div className="ml-auto group-data-[collapsible=icon]:hidden shrink-0 bg-destructive text-secondary min-w-[1.4rem] h-[1.4rem] px-1.5 rounded-full text-[11px] font-semibold leading-none tabular-nums grid place-items-center text-center">
                                                {count > 999 ? '999+' : count}
                                            </div>
                                        ) : null;
                                    })()}
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                    </SidebarMenu>
                </SidebarGroup>
            </SidebarContent>
            <SidebarFooter className="group-data-[collapsible=icon]:hidden">
                <div className="p-2 text-center text-sm">
                    Powered by &#8208;{' '}
                    <a className="text-primary" href="https://botivate.in" target="_blank" rel="noopener noreferrer">
                        Botivate
                    </a>
                </div>
            </SidebarFooter>
        </Sidebar>
    );
};