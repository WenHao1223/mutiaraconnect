/**
 * Public API DTOs. Field names describe the application domain, not the database schema.
 * These shapes match the frontend domain types so the browser never needs table or column names.
 */

export type Gender = "male" | "female";
export type AppRole = "resident" | "business_premise" | "admin" | "super_admin";

export interface BusinessProfile {
    id: string;
    name: string;
    registrationNumber: string;
    address: string;
    latitude: number;
    longitude: number;
}

export interface AppUser {
    id: string;
    name: string;
    email: string;
    role: AppRole;
    active: boolean;
    notifPaused: boolean;
    myDigitalId?: string;
    ic?: string;
    gender?: Gender;
    businesses?: BusinessProfile[];
}

export interface LrtLineInfo {
    id: string;
    name: string;
    badge: string;
    color: string;
}

export interface LrtStation {
    id: string;
    code: string;
    name: string;
    line: string;
    zone: string;
    area: string;
    structureType: string;
    status: string;
    currentPhase: string;
    worksUpdatedOn: string;
    worksSourceUrl: string;
    description: string;
    landmark: string;
    facilities: string[];
    latitude: number;
    longitude: number;
    svgX: number;
    svgY: number;
    labelPosition?: string;
}

export interface Announcement {
    id: string;
    title: string;
    body: string;
    time: string;
    type: "closure" | "construction" | "general";
    area?: string;
    pinned?: boolean;
    publishedAt?: string;
    createdBy?: string;
    sourceClosureId?: string;
    closureState?: string;
    updatedAt?: string;
    sourceUrl?: string;
    readAt?: string;
}

export interface ClosureHours {
    from: string;
    to: string;
}

export interface RoadPoint {
    latitude: number;
    longitude: number;
}

export interface RoadClosure {
    id: string;
    kind: "closure" | "access";
    title: string;
    road: string;
    area: string;
    reason: string;
    alternative: string;
    pedestrian?: string;
    extent?: "full" | "partial";
    hours?: ClosureHours;
    path?: RoadPoint[];
    latitude: number;
    longitude: number;
    startAt: string;
    endAt: string;
    status: "active" | "ended";
    createdBy: string;
}

export interface ConstructionSchedule {
    id: string;
    title: string;
    description: string;
    area: string;
    startsAt: string;
    endsAt: string;
    status: "upcoming" | "ongoing" | "delayed" | "completed";
    stationIds?: string[];
    closureIds?: string[];
    announcementIds?: string[];
    sourceUrl?: string;
    updatedBy: string;
    updatedAt: string;
}

export interface TicketUpdate {
    status: string;
    message: string;
    by: string;
    at: string;
}

export interface Ticket {
    id: string;
    category: string;
    location: string;
    latitude?: number;
    longitude?: number;
    description: string;
    status: string;
    submittedAt: string;
    updatedAt: string;
    submittedByEmail?: string;
    premise?: string;
    hasPhoto?: boolean;
    photos?: string[];
    updates: TicketUpdate[];
}

export interface Feedback {
    id: string;
    category: string;
    message: string;
    submittedAt: string;
}

export interface ApplicationDocument {
    name: string;
    path: string;
}

export interface ExtendedBusinessApplication {
    id: string;
    kind?: "account" | "premise";
    applicant: string;
    email?: string;
    applicantId: string;
    applicantName: string;
    businessName: string;
    registrationNumber: string;
    businessType: string;
    contactPhone: string;
    documents: string[];
    documentItems: ApplicationDocument[];
    premiseAddress: string;
    latitude: number;
    longitude: number;
    status: string;
    submittedAt: string;
    rejectionReason?: string;
    reviewedBy?: string;
    reviewedAt?: string;
}

export interface SupportRequest {
    id: string;
    owner: string;
    ownerName: string;
    premiseId: string;
    premiseName: string;
    type: string;
    note: string;
    status: string;
    submittedAt: string;
    reply?: string;
    repliedBy?: string;
    repliedAt?: string;
}

export interface AccountNotification {
    id: string;
    type: string;
    title: string;
    body: string;
    createdAt: string;
    destination: string;
    referenceId?: string;
}

export interface AuditLogEntry {
    id: string;
    at: string;
    actor: string;
    action: string;
    detail: string;
}

export interface ManagedUser {
    id: string;
    email: string;
    name: string;
    role: AppRole;
    active: boolean;
    source: "account";
    ic?: string;
    premiseCount?: number;
    createdAt?: string;
}

export interface BusinessAccount {
    id: string;
    email: string;
    name: string;
    premises: BusinessProfile[];
}
