import {
    Car,
    Check,
    CircleHelp,
    Footprints,
    HardHat,
    Inbox,
    Search,
    ShieldAlert,
    Store,
    Volume2,
    Wind,
    type LucideIcon,
} from "lucide-react";
import {
    mapTicket,
    mapTrackedTicket,
    type DbPublicResolvedTicketRow,
    type DbTicketDetailRow,
    type DbTrackTicketRow,
} from "@/lib/mappers";
import { assertNoError, createSignedUrls, supabase } from "@/lib/supabase";
import { uploadTicketPhoto } from "@/lib/tickets/photos";
import type { Ticket, TicketCategory, TicketStatus } from "@/types/ticket";

const TICKET_DETAIL_SELECT =
    "ticket_id, category, location, latitude, longitude, description, status, submitted_at, updated_at, submitted_by, submitted_by_email, premise_id, premise_name, updates, photo_paths";

let ticketsCache: Ticket[] = [];
let resolvedCache: Ticket[] = [];
const listeners = new Set<() => void>();

function emit() {
    listeners.forEach((listener) => listener());
}

export function subscribeTickets(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Load tickets visible to the current signed-in user from V_TICKET_DETAIL (with signed photo URLs). */
export async function loadTickets(): Promise<Ticket[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
        ticketsCache = [];
        emit();
        return ticketsCache;
    }
    const { data, error } = await supabase
        .from("v_ticket_detail")
        .select(TICKET_DETAIL_SELECT)
        .order("updated_at", { ascending: false });
    assertNoError(error, "Could not load tickets.");
    const rows = (data ?? []) as DbTicketDetailRow[];
    const allPaths = rows.flatMap((row) => (Array.isArray(row.photo_paths) ? row.photo_paths : []));
    const signedUrls = await createSignedUrls("ticket-photos", allPaths);
    ticketsCache = rows.map((row) => mapTicket(row, signedUrls));
    emit();
    return ticketsCache;
}

/** Load public recently resolved tickets via FN_PUBLIC_RESOLVED_TICKETS (safe for guests). */
export async function loadResolvedTickets(limit = 20): Promise<Ticket[]> {
    const { data, error } = await supabase.rpc("fn_public_resolved_tickets", { p_limit: limit });
    assertNoError(error, "Could not load resolved tickets.");
    resolvedCache = ((data ?? []) as DbPublicResolvedTicketRow[]).map((row) => ({
        id: row.ticket_id,
        category: row.category as TicketCategory,
        location: row.location,
        description: "",
        status: "resolved" as TicketStatus,
        submittedAt: row.submitted_at,
        updatedAt: row.resolved_at,
        updates: row.resolution
            ? [{ status: "resolved", message: row.resolution, by: "Community Liaison", at: row.resolved_at }]
            : [],
    }));
    emit();
    return resolvedCache;
}

/** Public ticket lookup by tracking ID via FN_TRACK_TICKET (progress only). */
export async function trackTicket(id: string): Promise<Ticket | undefined> {
    const normalized = normalizeTicketId(id);
    if (!normalized) return undefined;
    const { data, error } = await supabase.rpc("fn_track_ticket", { p_ticket_id: normalized });
    assertNoError(error, "Could not look up ticket.");
    const row = Array.isArray(data) ? (data[0] as DbTrackTicketRow | undefined) : undefined;
    return row ? mapTrackedTicket(row) : undefined;
}

/** Cached tickets visible to the current signed-in user (newest updated first). */
export function getAllTickets(): Ticket[] {
    return [...ticketsCache].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Admin status change via FN_ADD_TICKET_UPDATE (trigger syncs status, RPC writes audit & notification). */
export async function updateTicketStatus(
    id: string,
    status: TicketStatus,
    message: string,
    by: string,
): Promise<Ticket | undefined> {
    const { error } = await supabase.rpc("fn_add_ticket_update", {
        p_ticket_id: id,
        p_status: status,
        p_message: message.trim(),
        p_by_label: by.trim() || "Community Liaison",
    });
    assertNoError(error, "Could not update ticket status.");
    await loadTickets();
    return ticketsCache.find((t) => t.id === id);
}

/**
 * Editing/withdrawing tickets after submission is not permitted by the database schema
 * (no UPDATE/DELETE policies or RPCs exist for reporters).
 */
export const isEditable = (ticket: Ticket) => {
    void ticket;
    return false;
};

/** A list with one ticket swapped for its edited version, or dropped once withdrawn. */
export function applyTicketChange(list: Ticket[], id: string, ticket: Ticket | undefined): Ticket[] {
    return ticket ? list.map((t) => (t.id === id ? ticket : t)) : list.filter((t) => t.id !== id);
}

/** Keep TicketEdit type export for existing component imports. */
export type TicketEdit = Pick<
    Ticket,
    "description" | "location" | "latitude" | "longitude" | "hasPhoto" | "photos"
>;

export async function editTicket(id: string, edit: TicketEdit): Promise<Ticket | undefined> {
    void id;
    void edit;
    throw new Error("Submitted tickets cannot be edited once recorded.");
}

export async function withdrawTicket(id: string): Promise<void> {
    void id;
    throw new Error("Submitted tickets cannot be withdrawn once recorded.");
}

/** True when the ticket is linked to a registered business premise. */
export function isBusinessOwner(ticket: Ticket): boolean {
    return Boolean(ticket.premise);
}

/** Tickets raised by one account (cached from RLS-scoped V_TICKET_DETAIL). */
export function getTicketsForUser(email: string | undefined): Ticket[] {
    if (!email) return [];
    const target = email.trim().toLowerCase();
    return getAllTickets().filter((t) => !t.submittedByEmail || t.submittedByEmail.toLowerCase() === target);
}

/** Cached resolved tickets for the public "recently resolved" board. */
export function getResolvedTickets(): Ticket[] {
    if (resolvedCache.length > 0) return resolvedCache;
    return getAllTickets().filter((ticket) => ticket.status === "resolved");
}

export interface NewTicketInput {
    email?: string;
    category: TicketCategory;
    description: string;
    location: string;
    latitude: number;
    longitude: number;
    /** Optional premise ID or display name (resolved to PREMISE_ID for signed-in business owners). */
    premise?: string;
    premiseId?: string;
    hasPhoto?: boolean;
    photos?: string[];
}

/** Creates a ticket via FN_SUBMIT_TICKET (guests allowed). Uploads photos when signed in. */
export async function submitTicket(input: NewTicketInput): Promise<Ticket> {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user?.id ?? null;

    // Resolve premise_id if only a premise name was passed.
    let premiseId: string | null = input.premiseId ?? null;
    if (!premiseId && input.premise && userId) {
        const { data: ownPremises } = await supabase
            .from("business_premises")
            .select("premise_id, name")
            .eq("owner_id", userId)
            .eq("is_active", true);
        const match = (ownPremises ?? []).find(
            (p) => p.premise_id === input.premise || p.name === input.premise,
        );
        premiseId = match ? (match.premise_id as string) : null;
    }

    const { data: ticketId, error } = await supabase.rpc("fn_submit_ticket", {
        p_category: input.category,
        p_location: input.location.trim(),
        p_description: input.description.trim(),
        p_latitude: input.latitude,
        p_longitude: input.longitude,
        p_premise_id: premiseId,
    });
    assertNoError(error, "Could not submit ticket.");
    const createdId = ticketId as string;

    // Upload photos for signed-in reporters only (guests cannot upload to ticket-photos bucket).
    const photos = input.photos ?? [];
    if (userId && photos.length > 0) {
        for (let i = 0; i < Math.min(photos.length, 5); i += 1) {
            await uploadTicketPhoto(createdId, photos[i], `photo-${i + 1}.jpg`);
        }
    }

    if (userId) {
        await loadTickets();
        const found = ticketsCache.find((t) => t.id === createdId);
        if (found) return found;
    }

    const tracked = await trackTicket(createdId);
    if (tracked) return { ...tracked, description: input.description.trim() };

    const now = new Date().toISOString();
    return {
        id: createdId,
        category: input.category,
        location: input.location.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
        description: input.description.trim(),
        status: "received",
        submittedAt: now,
        updatedAt: now,
        premise: input.premise,
        hasPhoto: Boolean(userId && photos.length > 0),
        updates: [{ status: "received", message: "We have received your ticket.", by: "System", at: now }],
    };
}

/** Look a ticket up in the cache by its public tracking ID. For guest lookup, use trackTicket(). */
export function findTicket(id: string): Ticket | undefined {
    const normalized = normalizeTicketId(id);
    return getAllTickets().find((t) => t.id === normalized);
}

/** Left-to-right order of the progress bar. */
export const STATUS_ORDER: TicketStatus[] = ["received", "under_review", "in_progress", "resolved"];

export const statusMeta: Record<
    TicketStatus,
    { label: string; icon: LucideIcon; fill: string; ring: string; text: string }
> = {
    received: {
        label: "Received",
        icon: Inbox,
        fill: "bg-neutral text-neutral-foreground",
        ring: "ring-neutral/20",
        text: "text-neutral-text",
    },
    under_review: {
        label: "Under Review",
        icon: Search,
        fill: "bg-info text-info-foreground",
        ring: "ring-info/20",
        text: "text-info-text",
    },
    in_progress: {
        label: "In Progress",
        icon: HardHat,
        fill: "bg-hazard text-hazard-foreground",
        ring: "ring-hazard/25",
        text: "text-hazard-text",
    },
    resolved: {
        label: "Resolved",
        icon: Check,
        fill: "bg-success text-success-foreground",
        ring: "ring-success/20",
        text: "text-success-text",
    },
};

export const categoryLabels: Record<TicketCategory, string> = {
    noise: "Noise",
    dust: "Dust",
    traffic: "Traffic",
    pedestrian_access: "Pedestrian access",
    business_access: "Business access",
    safety: "Safety",
    other: "Other",
};

export const categoryIcons: Record<TicketCategory, LucideIcon> = {
    noise: Volume2,
    dust: Wind,
    traffic: Car,
    pedestrian_access: Footprints,
    business_access: Store,
    safety: ShieldAlert,
    other: CircleHelp,
};

export const isOpen = (ticket: Ticket) => ticket.status !== "resolved";

/** "fb1" / " FB-1 " / "1" -> "FB-1"; UUID/hex IDs like "fb-a1b2c3d4" -> "FB-A1B2C3D4". */
export function normalizeTicketId(raw: string) {
    const text = raw.trim().toUpperCase().replace(/\s+/g, "");
    const digits = text.match(/^(?:FB-?)?(\d+)$/)?.[1];
    return digits ? `FB-${digits}` : text;
}

export function matchesTicketQuery(ticket: Ticket, query: string) {
    const text = query.trim().toLowerCase();
    if (!text) return true;
    const haystack = [
        ticket.id,
        categoryLabels[ticket.category],
        statusMeta[ticket.status].label,
        ticket.location,
        ticket.premise ?? "",
    ]
        .join(" ")
        .toLowerCase();
    return haystack.includes(text) || ticket.id.toUpperCase().includes(normalizeTicketId(query));
}

export function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString("en-MY", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

export function formatDateTime(iso: string) {
    const date = new Date(iso);
    const time = date.toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit" });
    return `${formatDate(iso)}, ${time}`;
}
