import type { SupabaseClient } from "@supabase/supabase-js";

/** Create short-lived signed URLs for a private bucket using the caller-scoped client. */
export async function signedUrls(
    db: SupabaseClient,
    bucket: "ticket-photos" | "business-documents",
    paths: string[],
    expiresInSeconds = 3600,
): Promise<Record<string, string>> {
    const unique = [...new Set(paths.filter((path) => typeof path === "string" && path.length > 0))];
    if (unique.length === 0) return {};
    const { data, error } = await db.storage.from(bucket).createSignedUrls(unique, expiresInSeconds);
    if (error || !data) {
        console.error("[storage-signed-urls]", error);
        return {};
    }
    const map: Record<string, string> = {};
    for (const item of data) {
        if (item.path && item.signedUrl && !item.error) {
            map[item.path] = item.signedUrl;
        }
    }
    return map;
}
