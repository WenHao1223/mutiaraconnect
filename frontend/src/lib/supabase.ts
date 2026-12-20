import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
        "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Configure them in frontend/.env.",
    );
}

/**
 * Direct browser Supabase client. All authorization is enforced by PostgreSQL RLS,
 * column grants, SECURITY DEFINER RPCs, and Storage bucket policies.
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
    },
});

/** Turn a Supabase/PostgREST/Auth/Function error into a readable user-facing message. */
export function getSupabaseErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
    if (!error) return fallback;
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === "object" && "message" in error && typeof (error as { message: unknown }).message === "string") {
        const msg = (error as { message: string }).message;
        if (msg) return msg;
    }
    return fallback;
}

/** Throw an Error with a clean message when a Supabase call returns `{ error }`. */
export function assertNoError(error: unknown, fallback?: string): void {
    if (error) {
        throw new Error(getSupabaseErrorMessage(error, fallback));
    }
}

/** Build a safe storage filename while keeping a readable extension. */
export function sanitizeStorageFileName(fileName: string): string {
    const trimmed = fileName.trim();
    const lastDot = trimmed.lastIndexOf(".");
    const base = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
    const ext = lastDot > 0 ? trimmed.slice(lastDot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
    const safeBase = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "file";
    const unique = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return ext ? `${unique}-${safeBase}.${ext}` : `${unique}-${safeBase}`;
}

/** Resolve a public announcement letter PDF URL from the announcement-letters bucket. */
export function getAnnouncementLetterUrl(letterPath?: string | null): string | undefined {
    if (!letterPath) return undefined;
    const { data } = supabase.storage.from("announcement-letters").getPublicUrl(letterPath);
    return data.publicUrl || undefined;
}

/** Create short-lived signed URLs for private buckets (ticket-photos, business-documents). */
export async function createSignedUrls(
    bucket: "ticket-photos" | "business-documents",
    paths: string[],
    expiresInSeconds = 3600,
): Promise<Record<string, string>> {
    const unique = Array.from(new Set(paths.filter(Boolean)));
    if (unique.length === 0) return {};
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(unique, expiresInSeconds);
    if (error || !data) return {};
    const map: Record<string, string> = {};
    for (const item of data) {
        if (item.path && item.signedUrl && !item.error) {
            map[item.path] = item.signedUrl;
        }
    }
    return map;
}
