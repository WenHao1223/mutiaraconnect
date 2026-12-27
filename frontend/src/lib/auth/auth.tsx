import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "@/lib/toast";
import { ApiError, apiErrorMessage, apiGet, apiPatch, apiPost } from "@/lib/api";
import {
    clearLastActivity,
    IDLE_TIMEOUT_MINUTES,
    isIdleExpired,
    readLastActivity,
    useIdleTimeout,
    writeLastActivity,
} from "@/lib/auth/idle";
import { redirectToMyDigitalId, takeMyDigitalIdPending } from "@/lib/auth/mydigitalid";
import { getSupabaseErrorMessage, supabase } from "@/lib/supabase";
import type { AppUser, Gender } from "@/types/user";

// eslint-disable-next-line react-refresh/only-export-components
export class AuthError extends Error {}

interface AuthContextValue {
    user: AppUser | null;
    loading: boolean;
    refreshUser: () => Promise<AppUser | null>;
    /** Redirects the browser to the MyDigital ID SSO login page. */
    signInWithMyDigitalId: (returnTo?: string) => void;
    /** Completes the SSO callback and returns the path to continue to. */
    completeMyDigitalIdSignIn: (code: string, state: string) => Promise<string>;
    signInWithEmail: (email: string, password: string) => Promise<void>;
    registerWithEmail: (input: { name: string; email: string; password: string; ic: string }) => Promise<void>;
    /** Updates editable profile fields. Birth date and age come from the IC and cannot be edited. */
    updateProfile: (input: { name?: string; gender?: Gender }) => Promise<void>;
    changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
    signOut: () => Promise<void>;
}

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const normalizeIc = (ic: string) => ic.replace(/\D/g, "");

async function fetchProfileAndPremises(): Promise<AppUser | null> {
    try {
        return await apiGet<AppUser>("/me");
    } catch {
        return null;
    }
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUserState] = useState<AppUser | null>(null);
    const [loading, setLoading] = useState(true);
    const mountedRef = useRef(true);

    const clearLocalSession = useCallback(async () => {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        clearLastActivity();
        if (mountedRef.current) setUserState(null);
    }, []);

    const loadUserById = useCallback(async (userId: string | null): Promise<AppUser | null> => {
        if (!userId) {
            if (mountedRef.current) setUserState(null);
            return null;
        }
        const loaded = await fetchProfileAndPremises();
        if (!mountedRef.current) return null;
        if (loaded && loaded.active === false) {
            await supabase.auth.signOut({ scope: "local" });
            clearLastActivity();
            setUserState(null);
            return null;
        }
        setUserState(loaded);
        return loaded;
    }, []);

    useEffect(() => {
        mountedRef.current = true;
        let active = true;

        void (async () => {
            try {
                const { data } = await supabase.auth.getSession();
                if (!active) return;
                const sessionUserId = data.session?.user?.id ?? null;
                if (sessionUserId && isIdleExpired(readLastActivity(sessionUserId))) {
                    // The browser was closed or reloaded after the idle limit elapsed.
                    await apiPost("/me/session-events", { action: "sign_out" }).catch(() => undefined);
                    await supabase.auth.signOut({ scope: "local" });
                    clearLastActivity();
                    if (!active || !mountedRef.current) return;
                    setUserState(null);
                    toast.warning(
                        `You were signed out after ${IDLE_TIMEOUT_MINUTES} minutes of inactivity. Please sign in again.`,
                    );
                    return;
                }
                if (sessionUserId && readLastActivity(sessionUserId) === null) {
                    writeLastActivity(sessionUserId);
                }
                await loadUserById(sessionUserId);
            } finally {
                if (active) setLoading(false);
            }
        })();

        const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
            // Defer API/profile loading outside the auth lock callback to prevent deadlocks.
            const nextUserId = session?.user?.id ?? null;
            window.setTimeout(() => {
                if (!mountedRef.current) return;
                if (!nextUserId) {
                    clearLastActivity();
                    setUserState(null);
                    setLoading(false);
                    return;
                }
                void loadUserById(nextUserId).finally(() => {
                    if (mountedRef.current) setLoading(false);
                });
            }, 0);
        });

        return () => {
            active = false;
            mountedRef.current = false;
            listener.subscription.unsubscribe();
        };
    }, [loadUserById]);

    const refreshUser = useCallback(async (): Promise<AppUser | null> => {
        const { data } = await supabase.auth.getSession();
        return loadUserById(data.session?.user?.id ?? null);
    }, [loadUserById]);

    const signOut = useCallback(async () => {
        try {
            if (user?.id) {
                await apiPost("/me/session-events", { action: "sign_out" });
            }
        } catch {
            // Best-effort audit log before clearing session.
        }
        await supabase.auth.signOut({ scope: "local" });
        clearLastActivity();
        if (mountedRef.current) setUserState(null);
    }, [user]);

    const handleIdleTimeout = useCallback(() => {
        toast.warning(`You were signed out after ${IDLE_TIMEOUT_MINUTES} minutes of inactivity. Please sign in again.`);
        void signOut();
    }, [signOut]);

    useIdleTimeout(user?.id ?? null, handleIdleTimeout);

    const value = useMemo<AuthContextValue>(
        () => ({
            user,
            loading,
            refreshUser,

            signInWithMyDigitalId(returnTo) {
                try {
                    redirectToMyDigitalId(returnTo);
                } catch (err) {
                    throw new AuthError(err instanceof Error ? err.message : "MyDigitalID sign-in is not available.");
                }
            },

            async completeMyDigitalIdSignIn(code, state) {
                const pending = takeMyDigitalIdPending(state);
                // Always start the SSO callback from a clean local session so an expired
                // saved token cannot poison the exchange or block the recovery links.
                await clearLocalSession();
                if (!pending) {
                    throw new AuthError(
                        "Your MyDigitalID sign-in session expired. Please start again from the sign-in page.",
                    );
                }

                // The API proxies the Edge Function that holds the client secret and returns a token hash.
                let data: { token_hash?: string; error?: string };
                try {
                    data = await apiPost<{ token_hash?: string; error?: string }>("/auth/mydigitalid/exchange", {
                        code,
                        demo: pending.demo,
                    });
                } catch (error) {
                    await clearLocalSession();
                    if (error instanceof ApiError && error.status === 401) {
                        throw new AuthError(
                            "Your MyDigitalID sign-in could not be verified. Please start again from the sign-in page.",
                        );
                    }
                    throw new AuthError(apiErrorMessage(error, "MyDigitalID sign-in failed. Please try again."));
                }
                if (!data?.token_hash) {
                    await clearLocalSession();
                    throw new AuthError(data?.error ?? "MyDigitalID sign-in failed. Please try again.");
                }

                // Open the Supabase Auth session for the mapped account.
                const { data: verified, error: verifyError } = await supabase.auth.verifyOtp({
                    token_hash: data.token_hash,
                    type: "magiclink",
                });
                if (verifyError || !verified.user) {
                    await clearLocalSession();
                    throw new AuthError("MyDigitalID sign-in could not be completed. Please try again.");
                }

                const profile = await fetchProfileAndPremises();
                if (!profile) {
                    await clearLocalSession();
                    throw new AuthError("Could not load your account profile. Please try again.");
                }
                if (profile.active === false) {
                    await clearLocalSession();
                    throw new AuthError("This account has been deactivated.");
                }
                writeLastActivity(verified.user.id);
                setUserState(profile);
                await apiPost("/me/session-events", { action: "sign_in" }).catch(() => undefined);
                return pending.returnTo;
            },

            async signInWithEmail(email, password) {
                const cleanEmail = normalizeEmail(email);
                const { data, error } = await supabase.auth.signInWithPassword({
                    email: cleanEmail,
                    password,
                });
                if (error || !data.user) {
                    throw new AuthError("Incorrect email or password.");
                }
                const profile = await fetchProfileAndPremises();
                if (!profile) {
                    await supabase.auth.signOut({ scope: "local" });
                    throw new AuthError("Could not load your account profile. Please try again.");
                }
                if (profile.active === false) {
                    await supabase.auth.signOut({ scope: "local" });
                    throw new AuthError("This account has been deactivated.");
                }
                writeLastActivity(data.user.id);
                setUserState(profile);
                // Record sign-in in AUDIT_LOGS via the API/DB RPC (best effort).
                await apiPost("/me/session-events", { action: "sign_in" }).catch(() => undefined);
            },

            async registerWithEmail({ name, email, password, ic }) {
                const cleanEmail = normalizeEmail(email);
                const cleanName = name.trim();
                const cleanIc = normalizeIc(ic);
                const { data, error } = await supabase.auth.signUp({
                    email: cleanEmail,
                    password,
                    options: {
                        data: {
                            name: cleanName,
                            ...(cleanIc.length === 12 ? { ic: cleanIc } : {}),
                        },
                    },
                });
                if (error) {
                    const msg = getSupabaseErrorMessage(error, "Could not create your account.");
                    if (/already registered|already exists/i.test(msg)) {
                        throw new AuthError("An account with this email already exists. Try signing in.");
                    }
                    throw new AuthError(msg);
                }
                if (!data.user) {
                    throw new AuthError("Could not create your account. Please try again.");
                }
                if (data.session) {
                    const profile = await fetchProfileAndPremises();
                    if (profile) {
                        writeLastActivity(data.user.id);
                        setUserState(profile);
                    }
                    await apiPost("/me/session-events", { action: "sign_in" }).catch(() => undefined);
                } else {
                    throw new AuthError("Account created. Please verify your email before signing in.");
                }
            },

            async updateProfile({ name, gender }) {
                if (!user?.id) throw new AuthError("You need to be signed in to edit your profile.");
                const patch: { name?: string; gender?: Gender | null } = {};
                if (name !== undefined) {
                    const clean = name.trim();
                    if (clean.length < 2) throw new AuthError("Enter your full name.");
                    patch.name = clean;
                }
                if (gender !== undefined) {
                    patch.gender = gender;
                } else if (name === undefined) {
                    patch.gender = null;
                }
                try {
                    await apiPatch<void>("/me", patch);
                } catch (error) {
                    throw new AuthError(apiErrorMessage(error, "Could not update your profile."));
                }
                await refreshUser();
            },

            async changePassword(currentPassword, newPassword) {
                if (!user?.email) throw new AuthError("You need to be signed in to change your password.");
                // Verify the current password against Supabase Auth first.
                const { error: verifyError } = await supabase.auth.signInWithPassword({
                    email: normalizeEmail(user.email),
                    password: currentPassword,
                });
                if (verifyError) {
                    throw new AuthError("Your current password is incorrect.");
                }
                const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
                if (updateError) {
                    throw new AuthError(getSupabaseErrorMessage(updateError, "Could not save your new password."));
                }
                // Security notice is created server-side (always delivered even when NOTIF_PAUSED).
                await apiPost("/me/password-changed").catch(() => undefined);
            },

            signOut,
        }),
        [user, loading, refreshUser, signOut, clearLocalSession],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
    return ctx;
}
