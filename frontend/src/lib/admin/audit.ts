import { mapAuditLog, type DbAuditLogRow } from "@/lib/mappers";
import { assertNoError, supabase } from "@/lib/supabase";
import type { AuditLogEntry } from "@/types/audit";

/**
 * Read-only audit log backed by AUDIT_LOGS (admins only under RLS).
 * Entries are appended exclusively by database triggers and SECURITY DEFINER RPCs.
 */
const MAX_ENTRIES = 500;
let auditCache: AuditLogEntry[] = [];

export async function loadAuditLog(): Promise<AuditLogEntry[]> {
    const { data, error } = await supabase
        .from("audit_logs")
        .select("audit_id, at, actor_id, actor_label, action, detail")
        .order("at", { ascending: false })
        .limit(MAX_ENTRIES);
    assertNoError(error, "Could not load audit log.");
    auditCache = ((data ?? []) as DbAuditLogRow[]).map(mapAuditLog);
    return auditCache;
}

/** Newest first (cached). */
export function readAuditLog(): AuditLogEntry[] {
    return auditCache;
}
