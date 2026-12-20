import "dotenv/config";

function required(name: string): string {
    const value = process.env[name]?.trim();
    if (!value) {
        throw new Error(`Missing ${name}. Copy backend/.env.example to backend/.env and fill it in.`);
    }
    return value;
}

function positiveInt(name: string, fallback: number): number {
    const raw = process.env[name]?.trim();
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const rawOrigins = (process.env.FRONTEND_ORIGIN?.trim() || "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

export const config = {
    port: positiveInt("PORT", 4000),
    frontendOrigins: rawOrigins.filter((o) => !o.includes("*")),
    frontendOriginPatterns: rawOrigins
        .filter((o) => o.includes("*"))
        .map((o) => new RegExp("^" + o.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$")),
    supabaseUrl: required("SUPABASE_URL").replace(/\/+$/, ""),
    supabaseAnonKey: required("SUPABASE_ANON_KEY"),
    maxDocumentBytes: positiveInt("MAX_DOCUMENT_BYTES", 5 * 1024 * 1024),
    maxPhotoBytes: positiveInt("MAX_PHOTO_BYTES", 3 * 1024 * 1024),
};
