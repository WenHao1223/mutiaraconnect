/** Longest side, in px, a photo is shrunk to before upload. */
const MAX_SIDE = 1000;
/** JPEG quality for uploaded photos: small and crisp enough to inspect the issue. */
const QUALITY = 0.78;

/** Shrinks a photo and returns it as a JPEG data URL (used for previews and API upload). */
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
