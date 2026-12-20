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
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import type { Ticket, TicketCategory, TicketStatus } from "@/types/ticket";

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

/** Load tickets visible to the current signed-in user from GET /tickets (with signed photo URLs). */
export async function loadTickets(): Promise<Ticket[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
        ticketsCache = [];
        emit();
        return ticketsCache;
    }
    ticketsCache = await apiGet<Ticket[]>("/tickets");
    emit();
    return ticketsCache;
}

/** Load public recently resolved tickets from GET /tickets/resolved (safe for guests). */
export async function loadResolvedTickets(limit = 20): Promise<Ticket[]> {
    resolvedCache = await apiGet<Ticket[]>(`/tickets/resolved?limit=${encodeURIComponent(String(limit))}`);
    emit();
    return resolvedCache;
}

/** Public ticket lookup by tracking ID via POST /tickets/track (progress only). */
export async function trackTicket(id: string): Promise<Ticket | undefined> {
    const normalized = normalizeTicketId(id);
    if (!normalized) return undefined;
    const response = await apiPost<{ ticket: Ticket | null }>("/tickets/track", { id: normalized });
    return response.ticket ?? undefined;
}

/** Cached tickets visible to the current signed-in user (newest updated first). */
export function getAllTickets(): Ticket[] {
    return [...ticketsCache].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Admin status change through PATCH /tickets/:id/status (DB trigger syncs status, RPC audits notifies). */
export async function updateTicketStatus(
    id: string,
    status: TicketStatus,
    message: string,
    by: string,
): Promise<Ticket | undefined> {
    const response = await apiPatch<{ ticket: Ticket | null }>(
        `/tickets/${encodeURIComponent(id)}/status`,
        {
            status,
            message: message.trim(),
            by: by.trim() || "Community Liaison",
        },
    );
    await loadTickets();
    return ticketsCache.find((t) => t.id === id) ?? response.ticket ?? undefined;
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

/** Create a ticket through POST /tickets (guests allowed; photos uploaded server-side when signed in). */
export async function submitTicket(input: NewTicketInput): Promise<Ticket> {
    const ticket = await apiPost<Ticket>("/tickets", {
        email: input.email,
        category: input.category,
        description: input.description.trim(),
        location: input.location.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
        premise: input.premise,
        premiseId: input.premiseId,
        photos: input.photos,
    });

    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session?.user?.id) {
        await loadTickets();
    }
    return ticketsCache.find((t) => t.id === ticket.id) ?? ticket;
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
