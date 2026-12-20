/**
 * Relative-time formatting for announcement timestamps. Database row mapping now lives
 * in `backend/src/mappers.ts`; the browser receives domain DTOs from the API wrapper.
 */
export function relativeTime(iso?: string | null): string {
    if (!iso) return "";
    const diffMinutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
    if (diffMinutes < 1) return "Just now";
    if (diffMinutes < 60) return `${diffMinutes} min ago`;
    const hours = Math.round(diffMinutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    const days = Math.round(hours / 24);
    return `${days} day${days === 1 ? "" : "s"} ago`;
}
