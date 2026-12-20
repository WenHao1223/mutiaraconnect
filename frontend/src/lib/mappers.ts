import { getAnnouncementLetterUrl } from "@/lib/supabase";
import type { Announcement } from "@/types/announcement";
import type { AuditAction, AuditLogEntry } from "@/types/audit";
import type {
    ApplicationStatus,
    BusinessApplication,
    BusinessType,
    SupportRequest,
    SupportRequestStatus,
    SupportRequestType,
} from "@/types/business";
import type { Feedback, FeedbackCategory } from "@/types/feedback";
import type { LrtLineInfo, LrtLineSegment, LrtStation, StationConstructionStatus, StationFacility } from "@/types/lrt";
import type { AccountNotification, NotificationType } from "@/types/notification";
import type { ClosureExtent, ClosureHours, ClosureKind, ClosureStatus, RoadClosure, RoadPoint } from "@/types/road-closure";
import type { TimeState } from "@/lib/road/closureDisplay";
import type { ConstructionSchedule, ScheduleStatus } from "@/types/schedule";
import type { Ticket, TicketCategory, TicketStatus, TicketUpdate } from "@/types/ticket";
import type { AppUser, BusinessProfile, Gender } from "@/types/user";

export type DbRole = "R" | "B" | "A" | "S";
export type DbGender = "M" | "F";

export function roleFromDb(role?: string | null): AppUser["role"] {
    switch (role) {
        case "B":
            return "business_premise";
        case "A":
            return "admin";
        case "S":
            return "super_admin";
        default:
            return "resident";
    }
}

export function roleToDb(role: AppUser["role"]): DbRole {
    switch (role) {
        case "business_premise":
            return "B";
        case "admin":
            return "A";
        case "super_admin":
            return "S";
        default:
            return "R";
    }
}

export function genderFromDb(gender?: string | null): Gender | undefined {
    if (gender === "M") return "male";
    if (gender === "F") return "female";
    return undefined;
}

export function genderToDb(gender?: Gender): DbGender | null {
    if (gender === "male") return "M";
    if (gender === "female") return "F";
    return null;
}

export function toNumber(value: number | string | null | undefined, fallback = 0): number {
    if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
    if (typeof value === "string") {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : fallback;
    }
    return fallback;
}

export function toOptionalNumber(value: number | string | null | undefined): number | undefined {
    if (value === null || value === undefined || value === "") return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/** "HH:mm:ss" -> "HH:mm". */
function trimTime(time?: string | null): string | undefined {
    if (!time) return undefined;
    return time.slice(0, 5);
}

function hoursFromDb(from?: string | null, to?: string | null): ClosureHours | undefined {
    const f = trimTime(from);
    const t = trimTime(to);
    return f && t ? { from: f, to: t } : undefined;
}

function pathFromDb(path: unknown): RoadPoint[] | undefined {
    if (!Array.isArray(path) || path.length === 0) return undefined;
    const points = path
        .map((point) => {
            if (!point || typeof point !== "object") return null;
            const p = point as Record<string, unknown>;
            const latitude = toOptionalNumber(p.latitude as number | string | undefined);
            const longitude = toOptionalNumber(p.longitude as number | string | undefined);
            if (latitude === undefined || longitude === undefined) return null;
            return { latitude, longitude };
        })
        .filter((p): p is RoadPoint => p !== null);
    return points.length > 0 ? points : undefined;
}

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

// -----------------------------------------------------------------------------
// LRT Network
// -----------------------------------------------------------------------------
export interface DbLrtLineRow {
    line_id: string;
    name: string;
    badge: string;
    color: string;
    length_km: number | string;
    station_count: number;
    summary: string;
}

export function mapLrtLine(row: DbLrtLineRow): LrtLineInfo {
    return {
        id: row.line_id as LrtLineSegment,
        name: row.name,
        badge: row.badge,
        color: row.color,
        lengthKm: toNumber(row.length_km),
        stationCount: row.station_count,
        summary: row.summary,
    };
}

export interface DbLrtStationRow {
    station_id: string;
    code: string;
    name: string;
    line_id: string;
    zone: string;
    area: string;
    structure_type: string;
    status: string;
    progress: number;
    current_phase: string;
    target_completion: string;
    description: string;
    landmark: string;
    facilities: string[] | null;
    latitude: number | string;
    longitude: number | string;
    svg_x: number;
    svg_y: number;
    label_position: string | null;
}

export function mapLrtStation(row: DbLrtStationRow): LrtStation {
    return {
        id: row.station_id,
        code: row.code,
        name: row.name,
        line: row.line_id as LrtLineSegment,
        zone: row.zone as LrtStation["zone"],
        area: row.area,
        structureType: row.structure_type as LrtStation["structureType"],
        status: row.status as StationConstructionStatus,
        progress: row.progress,
        currentPhase: row.current_phase,
        targetCompletion: row.target_completion,
        description: row.description,
        landmark: row.landmark,
        facilities: (row.facilities ?? []) as StationFacility[],
        latitude: toNumber(row.latitude),
        longitude: toNumber(row.longitude),
        svgX: row.svg_x,
        svgY: row.svg_y,
        labelPosition: (row.label_position ?? undefined) as LrtStation["labelPosition"],
    };
}

// -----------------------------------------------------------------------------
// Profiles & Premises
// -----------------------------------------------------------------------------
export interface DbProfileRow {
    profile_id: string;
    email: string;
    role: string;
    disp_name: string;
    ic: string | null;
    gender: string | null;
    mydigital_id: string | null;
    is_active: boolean;
    notif_paused: boolean;
    created_at: string;
    updated_at: string;
}

export interface DbPremiseRow {
    premise_id: string;
    owner_id?: string | null;
    name: string;
    reg_no: string;
    business_type?: string | null;
    address: string;
    latitude: number | string;
    longitude: number | string;
    is_active?: boolean;
    created_at?: string;
}

export function mapPremise(row: DbPremiseRow): BusinessProfile {
    return {
        id: row.premise_id,
        name: row.name,
        registrationNumber: row.reg_no,
        address: row.address,
        latitude: toNumber(row.latitude),
        longitude: toNumber(row.longitude),
    };
}

// -----------------------------------------------------------------------------
// Content: Road Closures, Announcements, Construction Schedules
// -----------------------------------------------------------------------------
export interface DbRoadClosureRow {
    closure_id: string;
    kind: string;
    title: string;
    road: string;
    area: string;
    reason: string;
    alternative: string;
    pedestrian: string | null;
    extent: string | null;
    hours_from: string | null;
    hours_to: string | null;
    path: unknown;
    latitude: number | string;
    longitude: number | string;
    start_at: string;
    end_at: string;
    status: string;
    created_by: string | null;
    created_by_label: string;
    created_at: string;
    state?: string | null;
}

export function mapRoadClosure(row: DbRoadClosureRow): RoadClosure {
    return {
        id: row.closure_id,
        kind: row.kind as ClosureKind,
        title: row.title,
        road: row.road,
        area: row.area,
        reason: row.reason,
        alternative: row.alternative ?? "",
        pedestrian: row.pedestrian ?? undefined,
        extent: (row.extent ?? undefined) as ClosureExtent | undefined,
        hours: hoursFromDb(row.hours_from, row.hours_to),
        path: pathFromDb(row.path),
        latitude: toNumber(row.latitude),
        longitude: toNumber(row.longitude),
        startAt: row.start_at,
        endAt: row.end_at,
        status: row.status as ClosureStatus,
        createdBy: row.created_by_label,
        createdAt: row.created_at,
    };
}

export interface DbAnnouncementFeedRow {
    announcement_id: string;
    title: string;
    body: string;
    type: string;
    area: string | null;
    pinned: boolean;
    published_at: string;
    updated_at: string | null;
    created_by_label: string;
    source_closure_id: string | null;
    letter_path: string | null;
    closure_state?: string | null;
    is_read?: boolean | null;
}

export function mapAnnouncement(row: DbAnnouncementFeedRow): Announcement {
    return {
        id: row.announcement_id,
        title: row.title,
        body: row.body,
        time: relativeTime(row.published_at),
        type: row.type as Announcement["type"],
        area: row.area ?? undefined,
        pinned: row.pinned || undefined,
        publishedAt: row.published_at,
        updatedAt: row.updated_at ?? undefined,
        createdBy: row.created_by_label,
        sourceClosureId: row.source_closure_id ?? undefined,
        closureState: (row.closure_state ?? undefined) as TimeState | undefined,
        letterUrl: getAnnouncementLetterUrl(row.letter_path),
    };
}

export interface DbScheduleDetailRow {
    schedule_id: string;
    title: string;
    description: string;
    area: string;
    starts_at: string;
    ends_at: string;
    status: string;
    updated_by_label: string;
    updated_at: string;
    station_ids: string[] | null;
    closure_ids: string[] | null;
    announcement_ids: string[] | null;
}

export function mapSchedule(row: DbScheduleDetailRow): ConstructionSchedule {
    return {
        id: row.schedule_id,
        title: row.title,
        description: row.description,
        area: row.area,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        status: row.status as ScheduleStatus,
        stationIds: Array.from(new Set(row.station_ids ?? [])),
        closureIds: Array.from(new Set(row.closure_ids ?? [])),
        announcementIds: Array.from(new Set(row.announcement_ids ?? [])),
        updatedBy: row.updated_by_label,
        updatedAt: row.updated_at,
    };
}

// -----------------------------------------------------------------------------
// Tickets & Feedback
// -----------------------------------------------------------------------------
export interface DbTicketDetailRow {
    ticket_id: string;
    category: string;
    location: string;
    latitude: number | string | null;
    longitude: number | string | null;
    description: string;
    status: string;
    submitted_at: string;
    updated_at: string;
    submitted_by: string | null;
    submitted_by_email: string | null;
    premise_id: string | null;
    premise_name: string | null;
    updates: TicketUpdate[] | null;
    photo_paths: string[] | null;
}

export function mapTicket(row: DbTicketDetailRow, signedPhotoUrls?: Record<string, string>): Ticket {
    const paths = Array.isArray(row.photo_paths) ? row.photo_paths : [];
    const photos = signedPhotoUrls
        ? paths.map((p) => signedPhotoUrls[p]).filter((u): u is string => Boolean(u))
        : undefined;
    return {
        id: row.ticket_id,
        category: row.category as TicketCategory,
        location: row.location,
        latitude: toOptionalNumber(row.latitude),
        longitude: toOptionalNumber(row.longitude),
        description: row.description,
        status: row.status as TicketStatus,
        submittedAt: row.submitted_at,
        updatedAt: row.updated_at,
        submittedByEmail: row.submitted_by_email ?? undefined,
        premise: row.premise_name ?? undefined,
        hasPhoto: paths.length > 0,
        photos,
        updates: Array.isArray(row.updates) ? row.updates : [],
    };
}

export interface DbTrackTicketRow {
    ticket_id: string;
    category: string;
    location: string;
    status: string;
    submitted_at: string;
    updated_at: string;
    updates: TicketUpdate[] | null;
}

export function mapTrackedTicket(row: DbTrackTicketRow): Ticket {
    return {
        id: row.ticket_id,
        category: row.category as TicketCategory,
        location: row.location,
        description: "",
        status: row.status as TicketStatus,
        submittedAt: row.submitted_at,
        updatedAt: row.updated_at,
        updates: Array.isArray(row.updates) ? row.updates : [],
    };
}

export interface DbPublicResolvedTicketRow {
    ticket_id: string;
    category: string;
    location: string;
    submitted_at: string;
    resolved_at: string;
    resolution: string | null;
}

export interface DbFeedbackRow {
    feedback_id: string;
    category: string;
    message: string;
    submitted_by: string | null;
    submitted_at: string;
}

export function mapFeedback(row: DbFeedbackRow): Feedback {
    return {
        id: row.feedback_id,
        category: row.category as FeedbackCategory,
        message: row.message,
        submittedAt: row.submitted_at,
    };
}

// -----------------------------------------------------------------------------
// Business Applications & Support Requests
// -----------------------------------------------------------------------------
export interface DbApplicationDocument {
    name: string;
    path: string;
}

export interface DbApplicationQueueRow {
    application_id: string;
    kind: string;
    status: string;
    applicant_id: string;
    applicant_name: string | null;
    applicant_email: string | null;
    business_name: string;
    reg_no: string;
    business_type: string;
    contact_phone: string;
    premise_address: string;
    latitude: number | string;
    longitude: number | string;
    submitted_at: string;
    rejection_reason: string | null;
    reviewed_by_name: string | null;
    reviewed_at: string | null;
    documents: DbApplicationDocument[] | null;
}

export interface ExtendedBusinessApplication extends BusinessApplication {
    applicantId: string;
    documentItems: DbApplicationDocument[];
}

export function mapBusinessApplication(row: DbApplicationQueueRow): ExtendedBusinessApplication {
    const docs = Array.isArray(row.documents) ? row.documents : [];
    return {
        id: row.application_id,
        kind: (row.kind === "premise" ? "premise" : "account"),
        applicantId: row.applicant_id,
        applicant: row.applicant_email ?? row.applicant_id,
        email: row.applicant_email ?? undefined,
        applicantName: row.applicant_name ?? row.applicant_email ?? "Applicant",
        businessName: row.business_name,
        registrationNumber: row.reg_no,
        businessType: row.business_type as BusinessType,
        contactPhone: row.contact_phone,
        documents: docs.map((d) => d.name),
        documentItems: docs,
        premiseAddress: row.premise_address,
        latitude: toNumber(row.latitude),
        longitude: toNumber(row.longitude),
        status: row.status as ApplicationStatus,
        submittedAt: row.submitted_at,
        rejectionReason: row.rejection_reason ?? undefined,
        reviewedBy: row.reviewed_by_name ?? undefined,
        reviewedAt: row.reviewed_at ?? undefined,
    };
}

export interface DbSupportQueueRow {
    request_id: string;
    status: string;
    type: string;
    note: string;
    owner_id: string;
    owner_name: string | null;
    premise_id: string;
    premise_name: string | null;
    submitted_at: string;
    reply: string | null;
    replied_at: string | null;
    replied_by_name: string | null;
}

export function mapSupportRequest(row: DbSupportQueueRow): SupportRequest {
    return {
        id: row.request_id,
        owner: row.owner_id,
        ownerName: row.owner_name ?? "Owner",
        premiseId: row.premise_id,
        premiseName: row.premise_name ?? row.premise_id,
        type: row.type as SupportRequestType,
        note: row.note,
        status: row.status as SupportRequestStatus,
        submittedAt: row.submitted_at,
        reply: row.reply ?? undefined,
        repliedBy: row.replied_by_name ?? undefined,
        repliedAt: row.replied_at ?? undefined,
    };
}

// -----------------------------------------------------------------------------
// Notifications & Audit Logs
// -----------------------------------------------------------------------------
export interface DbNotificationRow {
    notification_id: string;
    recipient_id: string;
    type: string;
    title: string;
    body: string;
    destination: string;
    reference_id: string | null;
    premise_id: string | null;
    created_at: string;
    read_at: string | null;
}

export function mapNotification(row: DbNotificationRow): AccountNotification {
    return {
        id: row.notification_id,
        recipient: row.recipient_id,
        type: row.type as NotificationType,
        title: row.title,
        body: row.body,
        createdAt: row.created_at,
        destination: row.destination as AccountNotification["destination"],
        referenceId: row.reference_id ?? undefined,
        premiseId: row.premise_id ?? undefined,
    };
}

export interface DbAuditLogRow {
    audit_id: number;
    at: string;
    actor_id: string | null;
    actor_label: string;
    action: string;
    detail: string;
}

export function mapAuditLog(row: DbAuditLogRow): AuditLogEntry {
    return {
        id: String(row.audit_id),
        at: row.at,
        actor: row.actor_label,
        action: row.action as AuditAction,
        detail: row.detail,
    };
}
