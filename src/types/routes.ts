import type { JSX } from "react";
import type { IndentSheet, UserPermissions, PoMasterSheet, ReceivedSheet } from "./sheets";

export interface NotificationsData {
    indents: IndentSheet[];
    poMasters: PoMasterSheet[];
    received: ReceivedSheet[];
    rateUpdates: any[];
    threePartyApprovals: any[];
    approvedIndents: any[];
}

export interface RouteAttributes {
    name: string;
    element: JSX.Element;
    path: string;
    icon: JSX.Element;
    gateKey?: keyof UserPermissions;
    /** A second permission that also opens the page. */
    altGateKey?: keyof UserPermissions;
    roleKey?: string;
    hidden?: boolean;
    notifications: (data: NotificationsData) => number
}
