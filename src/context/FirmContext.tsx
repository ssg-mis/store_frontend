import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchFirms } from '@/lib/fetchers';
import { useAuth } from './AuthContext';

// The firm picked by the user. Every API call sends it (X-Firm header, see apiFetch), so the whole
// system shows only that firm's data; "All Firms" shows the merged data.
export const ALL_FIRMS = '__all__';
export const FIRM_STORAGE_KEY = 'dashboardFirm';

interface FirmState {
    selectedFirm: string | null; // null = not chosen yet (behaves like All Firms)
    firms: string[];
    firmRows: any[];
    firmsLoaded: boolean;
    chooseFirm: (value: string) => void;
}

const FirmContext = createContext<FirmState | null>(null);

export const FirmProvider = ({ children }: { children: React.ReactNode }) => {
    const { loggedIn, loading } = useAuth();
    const [selectedFirm, setSelectedFirm] = useState<string | null>(() => {
        try { return localStorage.getItem(FIRM_STORAGE_KEY); } catch { return null; }
    });
    const [firmRows, setFirmRows] = useState<any[]>([]);
    const [firmsLoaded, setFirmsLoaded] = useState(false);

    useEffect(() => {
        if (!loggedIn) return;
        setFirmsLoaded(false);
        fetchFirms()
            .then((rows: any[]) => setFirmRows(Array.isArray(rows) ? rows : []))
            .catch(() => setFirmRows([]))
            .finally(() => setFirmsLoaded(true));
    }, [loggedIn]);

    const firms = useMemo(() => firmRows.map((f) => f.firm_name as string).filter(Boolean), [firmRows]);

    const chooseFirm = useCallback((value: string) => {
        try { localStorage.setItem(FIRM_STORAGE_KEY, value); } catch { /* storage optional */ }
        setSelectedFirm(value);
    }, []);

    // Logout (or an expired session) resets the picked firm, so the next login starts on "All Firms".
    // `loading` guard: on page refresh the session is still being restored, keep the selection then.
    useEffect(() => {
        if (loading || loggedIn) return;
        chooseFirm(ALL_FIRMS);
        setFirmRows([]);
        setFirmsLoaded(false);
    }, [loading, loggedIn, chooseFirm]);

    // Another tab changed the firm: follow it, so the screen matches what the API is returning.
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (e.key === FIRM_STORAGE_KEY) setSelectedFirm(e.newValue);
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);

    // Forget a saved firm this user can no longer access.
    useEffect(() => {
        if (firmsLoaded && selectedFirm && selectedFirm !== ALL_FIRMS && !firms.includes(selectedFirm)) {
            try { localStorage.removeItem(FIRM_STORAGE_KEY); } catch { /* ignore */ }
            setSelectedFirm(null);
        }
    }, [firmsLoaded, firms, selectedFirm]);

    const value = useMemo(() => ({ selectedFirm, firms, firmRows, firmsLoaded, chooseFirm }), [selectedFirm, firms, firmRows, firmsLoaded, chooseFirm]);
    return <FirmContext.Provider value={value}>{children}</FirmContext.Provider>;
};

export const useFirm = () => useContext(FirmContext)!;
