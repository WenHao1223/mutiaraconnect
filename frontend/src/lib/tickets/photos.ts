import { assertNoError, sanitizeStorageFileName, supabase } from "@/lib/supabase";

/** Longest side, in px, a photo is shrunk to before upload. */
const MAX_SIDE = 1000;
/** JPEG quality for uploaded photos: small and crisp enough to inspect the issue. */
const QUALITY = 0.78;

/** Shrinks a photo and returns it as a JPEG data URL (used for form previews). */
export async function shrinkPhoto(file: File): Promise<string> {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", QUALITY);
}

/** Convert a JPEG/PNG/WebP data URL into a Blob for uploading to Supabase Storage. */
export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
    const res = await fetch(dataUrl);
    return res.blob();
}

/**
 * Upload a ticket photo to the private `ticket-photos` bucket at `<ticketId>/<file>`
 * and register it with `FN_ATTACH_TICKET_PHOTO`. Signed-in reporters only.
 */
export async function uploadTicketPhoto(ticketId: string, dataUrl: string, fileName = "photo.jpg"): Promise<string> {
    const blob = await dataUrlToBlob(dataUrl);
    const safeName = sanitizeStorageFileName(fileName.endsWith(".jpg") || fileName.endsWith(".png") || fileName.endsWith(".webp") ? fileName : `${fileName}.jpg`);
    const path = `${ticketId}/${safeName}`;
    const contentType = blob.type || "image/jpeg";

    const { error: uploadError } = await supabase.storage
        .from("ticket-photos")
        .upload(path, blob, { contentType, upsert: false });
    assertNoError(uploadError, "Could not upload ticket photo.");

    const { error: rpcError } = await supabase.rpc("fn_attach_ticket_photo", {
        p_ticket_id: ticketId,
        p_file_path: path,
    });
    if (rpcError) {
        // Best-effort cleanup of orphaned file if DB registration fails.
        await supabase.storage.from("ticket-photos").remove([path]);
        assertNoError(rpcError, "Could not attach photo to ticket.");
    }
    return path;
}
