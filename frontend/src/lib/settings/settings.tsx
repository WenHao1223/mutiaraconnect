import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth";
import { getSupabaseErrorMessage, supabase } from "@/lib/supabase";

/**
 * User preferences:
 *  - Theme stays per device in localStorage (applies to guests and the login page).
 *  - Notification preference mirrors PROFILES.NOTIF_PAUSED in Supabase.
 */
export type Theme = "light" | "dark";

interface SettingsContextValue {
    theme: Theme;
    setTheme: (theme: Theme) => void;
    /** false = non-security notifications are paused on the user's Supabase profile. */
    notificationsEnabled: boolean;
    setNotificationsEnabled: (enabled: boolean) => void;
}

const THEME_KEY = "mutiaraconnect.theme";

function readTheme(): Theme {
    try {
        const saved = localStorage.getItem(THEME_KEY);
        if (saved === "light" || saved === "dark") return saved;
    } catch {
        /* storage unavailable: fall through to the default (light) */
    }
    return "light";
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
    const { user, refreshUser } = useAuth();
    const [theme, setThemeState] = useState<Theme>(readTheme);
    const [optimistic, setOptimistic] = useState<{ userId: string; enabled: boolean } | null>(null);

    // Keeps <html class="dark"> in sync (index.html sets it first to avoid a flash).
    useEffect(() => {
        document.documentElement.classList.toggle("dark", theme === "dark");
    }, [theme]);

    const setTheme = useCallback((next: Theme) => {
        setThemeState(next);
        try {
            localStorage.setItem(THEME_KEY, next);
        } catch {
            /* ignore */
        }
    }, []);

    const setNotificationsEnabled = useCallback(
        (enabled: boolean) => {
            const userId = user?.id;
            if (!userId) return;
            setOptimistic({ userId, enabled });
            void (async () => {
                const { error } = await supabase
                    .from("profiles")
                    .update({ notif_paused: !enabled })
                    .eq("profile_id", userId);
                if (error) {
                    setOptimistic(null);
                    toast.error(getSupabaseErrorMessage(error, "Could not update notification preference."));
                    return;
                }
                await refreshUser();
                setOptimistic(null);
            })();
        },
        [user, refreshUser],
    );

    const notificationsEnabled = user
        ? optimistic && optimistic.userId === user.id
            ? optimistic.enabled
            : !user.notifPaused
        : true;

    const value = useMemo<SettingsContextValue>(
        () => ({
            theme,
            setTheme,
            notificationsEnabled,
            setNotificationsEnabled,
        }),
        [theme, setTheme, notificationsEnabled, setNotificationsEnabled],
    );

    return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings() {
    const ctx = useContext(SettingsContext);
    if (!ctx) throw new Error("useSettings must be used inside <SettingsProvider>");
    return ctx;
}
