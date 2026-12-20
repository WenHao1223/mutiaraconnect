import { HttpError } from "./http.js";
import { config } from "../config.js";

export function sanitizeStorageFileName(fileName: string): string {
    const trimmed = fileName.trim() || "file";
    const lastDot = trimmed.lastIndexOf(".");
    const base = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
    const ext = lastDot > 0 ? trimmed.slice(lastDot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
    const safeBase =
        base
            .replace(/[^A-Za-z0-9._-]+/g, "_")
            .replace(/^_+|_+$/g, "")
            .slice(0, 60) || "file";
    const unique = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return ext ? `${unique}-${safeBase}.${ext}` : `${unique}-${safeBase}`;
}

export interface DecodedUpload {
    buffer: Buffer;
    mime: string;
    extension: string;
}

const MIME_EXTENSIONS: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "application/pdf": "pdf",
};

/** Decode a browser data URL into a buffer with strict MIME and size validation. */
export function decodeDataUrl(
    dataUrl: string,
    allowedMimeTypes: string[],
    maxBytes: number,
    label: string,
): DecodedUpload {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
    if (!match) {
        throw new HttpError(400, `${label} is not a valid file.`, "VALIDATION_ERROR");
    }
    const mime = (match[1] ?? "").toLowerCase();
    if (!allowedMimeTypes.includes(mime)) {
        throw new HttpError(400, `${label} has an unsupported file type.`, "VALIDATION_ERROR");
    }
    const normalizedMime = mime === "image/jpg" ? "image/jpeg" : mime;
    const buffer = Buffer.from((match[2] ?? "").replace(/\s+/g, ""), "base64");
    if (buffer.length === 0) {
        throw new HttpError(400, `${label} is empty.`, "VALIDATION_ERROR");
    }
    if (buffer.length > maxBytes) {
        const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
        throw new HttpError(400, `${label} must be ${mb} MB or smaller.`, "VALIDATION_ERROR");
    }
    return {
        buffer,
        mime: normalizedMime,
        extension: MIME_EXTENSIONS[mime] ?? "bin",
    };
}

export function documentUploadLimits() {
    return {
        allowedMimeTypes: ["application/pdf", "image/jpeg", "image/jpg", "image/png"],
        maxBytes: config.maxDocumentBytes,
    };
}

export function photoUploadLimits() {
    return {
        allowedMimeTypes: ["image/jpeg", "image/jpg", "image/png", "image/webp"],
        maxBytes: config.maxPhotoBytes,
    };
}
