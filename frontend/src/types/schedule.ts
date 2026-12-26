/** Worked out by the database: an admin marks work completed, otherwise the dates decide. */
export type ScheduleStatus = "upcoming" | "ongoing" | "delayed" | "completed";

/** One work package on the public construction schedule. */
export interface ConstructionSchedule {
    id: string;
    title: string;
    description: string;
    area: string;
    /** ISO 8601 timestamp the work starts. */
    startsAt: string;
    /** ISO 8601 timestamp the work is expected to finish. */
    endsAt: string;
    status: ScheduleStatus;
    /** Related station IDs; older schedules may omit this list. */
    stationIds?: string[];
    /** Related road closure or access notice IDs. */
    closureIds?: string[];
    /** Related announcement IDs. */
    announcementIds?: string[];
    /** Link to the MRT Corp notice this comes from. */
    sourceUrl?: string;
    updatedBy: string;
    updatedAt: string;
}
