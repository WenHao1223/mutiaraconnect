import { apiGet } from "@/lib/api";
import type { AuditLogEntry } from "@/types/audit";

/**
 * Read-only audit log from GET /api/audit (admins only under RLS).
 * Entries are appended exclusively by database triggers and SECURITY DEFINER RPCs.
 */
let auditCache: AuditLogEntry[] = [];

export async function loadAuditLog(): Promise<AuditLogEntry[]> {
    auditCache = await apiGet<AuditLogEntry[]>("/audit");
    return auditCache;
}

/** Newest first (cached). */
export function readAuditLog(): AuditLogEntry[] {
    return auditCache;
}
