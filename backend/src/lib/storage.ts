import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { decodeDataUrl, documentUploadLimits } from "./files.js";
import { HttpError, throwIfError } from "./http.js";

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

export const letterSchema = z.object({ dataUrl: z.string().min(1) });

/** Add or replace the official letter PDF of an announcement or schedule (no dataUrl = remove it), then delete the old file. */
export async function saveLetter(
    db: SupabaseClient,
    record: { table: "announcements"; key: "announcement_id"; id: string } | { table: "construction_schedules"; key: "schedule_id"; id: string },
    dataUrl?: string,
): Promise<void> {
    const { table, key, id } = record;
    const letters = db.storage.from("announcement-letters");
    const { data: before, error } = await db.from(table).select("letter_path").eq(key, id).maybeSingle();
    throwIfError(error, "Could not load the record.");
    if (!before) throw new HttpError(404, "This record no longer exists.", "NOT_FOUND");

    let path: string | null = null;
    if (dataUrl) {
        const file = decodeDataUrl(dataUrl, ["application/pdf"], documentUploadLimits().maxBytes, "The letter");
        // A new name each time, so browsers never show a cached copy of the old letter.
        path = `${id}-${Date.now()}.pdf`;
        const { error: uploadError } = await letters.upload(path, file.buffer, { contentType: file.mime });
        if (uploadError) {
            console.error("[letter-upload]", uploadError);
            throw new HttpError(400, "Could not upload the letter.", "UPLOAD_FAILED");
        }
    }

    const { data: saved, error: saveError } = await db.from(table).update({ letter_path: path }).eq(key, id).select(key).maybeSingle();
    if (saveError || !saved) {
        if (path) await letters.remove([path]);
        throwIfError(saveError, "Could not update the official letter.");
        throw new HttpError(403, "You cannot change this letter.", "FORBIDDEN");
    }
    if (before.letter_path) await letters.remove([before.letter_path]);
}
