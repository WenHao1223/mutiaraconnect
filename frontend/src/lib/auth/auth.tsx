import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
    genderFromDb,
    genderToDb,
    mapPremise,
    roleFromDb,
    type DbPremiseRow,
    type DbProfileRow,
} from "@/lib/mappers";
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

async function readFunctionError(error: unknown, fallback: string): Promise<string> {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
        try {
            const body = (await context.json()) as { error?: unknown };
            if (typeof body.error === "string" && body.error.trim()) return body.error;
        } catch {
            // Fall through to the generic message.
        }
    }
    return getSupabaseErrorMessage(error, fallback);
}

async function fetchProfileAndPremises(userId: string): Promise<AppUser | null> {
    const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("profile_id, email, role, disp_name, ic, gender, mydigital_id, is_active, notif_paused, created_at, updated_at")
        .eq("profile_id", userId)
        .maybeSingle();

    if (profileError || !profile) {
        return null;
    }

    const row = profile as DbProfileRow;
    const role = roleFromDb(row.role);

    let businesses: AppUser["businesses"];
    if (role === "business_premise") {
        const { data: premises } = await supabase
            .from("business_premises")
            .select("premise_id, owner_id, name, reg_no, business_type, address, latitude, longitude, is_active, created_at")
            .eq("owner_id", userId)
            .eq("is_active", true)
            .order("created_at", { ascending: true });
        businesses = ((premises ?? []) as DbPremiseRow[]).map(mapPremise);
    }

    return {
        id: row.profile_id,
        name: row.disp_name,
        email: row.email,
        role,
        active: row.is_active,
        notifPaused: row.notif_paused,
        myDigitalId: row.mydigital_id ?? undefined,
        ic: row.ic ?? undefined,
        gender: genderFromDb(row.gender),
        businesses,
    };
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUserState] = useState<AppUser | null>(null);
    const [loading, setLoading] = useState(true);
    const mountedRef = useRef(true);

    const loadUserById = useCallback(async (userId: string | null): Promise<AppUser | null> => {
        if (!userId) {
            if (mountedRef.current) setUserState(null);
            return null;
        }
        const loaded = await fetchProfileAndPremises(userId);
        if (!mountedRef.current) return null;
        if (loaded && loaded.active === false) {
            await supabase.auth.signOut();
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
                await loadUserById(data.session?.user?.id ?? null);
            } finally {
                if (active) setLoading(false);
            }
        })();

        const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
            // Defer Supabase queries outside the auth lock callback to prevent deadlocks.
            const nextUserId = session?.user?.id ?? null;
            window.setTimeout(() => {
                if (!mountedRef.current) return;
                if (!nextUserId) {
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
                if (!pending) {
                    throw new AuthError("Your MyDigitalID sign-in session expired. Please try again.");
                }

                // The Edge Function holds the client secret and exchanges the code for userinfo.
                const { data, error } = await supabase.functions.invoke<{ token_hash?: string; error?: string }>(
                    "mydigitalid-auth",
                    { body: { code, demo: pending.demo } },
                );
                if (error) {
                    throw new AuthError(await readFunctionError(error, "MyDigitalID sign-in failed. Please try again."));
                }
                if (!data?.token_hash) {
                    throw new AuthError(data?.error ?? "MyDigitalID sign-in failed. Please try again.");
                }

                // Open the Supabase session for the mapped account.
                const { data: verified, error: verifyError } = await supabase.auth.verifyOtp({
                    token_hash: data.token_hash,
                    type: "magiclink",
                });
                if (verifyError || !verified.user) {
                    throw new AuthError("MyDigitalID sign-in could not be completed. Please try again.");
                }

                const profile = await fetchProfileAndPremises(verified.user.id);
                if (!profile) {
                    await supabase.auth.signOut();
                    throw new AuthError("Could not load your account profile. Please try again.");
                }
                if (profile.active === false) {
                    await supabase.auth.signOut();
                    throw new AuthError("This account has been deactivated.");
                }
                setUserState(profile);
                await supabase.rpc("fn_log_session_event", { p_action: "sign_in" });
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
                const profile = await fetchProfileAndPremises(data.user.id);
                if (!profile) {
                    await supabase.auth.signOut();
                    throw new AuthError("Could not load your account profile. Please try again.");
                }
                if (profile.active === false) {
                    await supabase.auth.signOut();
                    throw new AuthError("This account has been deactivated.");
                }
                setUserState(profile);
                // Record sign-in in AUDIT_LOGS via DB RPC (do not duplicate client-side).
                await supabase.rpc("fn_log_session_event", { p_action: "sign_in" });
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
                    const profile = await fetchProfileAndPremises(data.user.id);
                    if (profile) setUserState(profile);
                    await supabase.rpc("fn_log_session_event", { p_action: "sign_in" });
                } else {
                    throw new AuthError("Account created. Please verify your email before signing in.");
                }
            },

            async updateProfile({ name, gender }) {
                if (!user?.id) throw new AuthError("You need to be signed in to edit your profile.");
                const patch: Record<string, string | null> = {};
                if (name !== undefined) {
                    const clean = name.trim();
                    if (clean.length < 2) throw new AuthError("Enter your full name.");
                    patch.disp_name = clean;
                }
                if (gender !== undefined) {
                    patch.gender = genderToDb(gender);
                } else if (name === undefined) {
                    patch.gender = null;
                }
                const { error } = await supabase
                    .from("profiles")
                    .update(patch)
                    .eq("profile_id", user.id);
                if (error) {
                    throw new AuthError(getSupabaseErrorMessage(error, "Could not update your profile."));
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
                await supabase.rpc("fn_note_password_changed");
            },

            async signOut() {
                try {
                    if (user?.id) {
                        await supabase.rpc("fn_log_session_event", { p_action: "sign_out" });
                    }
                } catch {
                    // Best-effort audit log before clearing session.
                }
                await supabase.auth.signOut();
                setUserState(null);
            },
        }),
        [user, loading, refreshUser],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
    return ctx;
}
