import { describe, expect, it } from "vitest";
import { closureAnnouncementFields } from "@/lib/road/closureAnnouncement";
import { normalizeSchedule } from "@/lib/admin/scheduleRecords";
import type { RoadClosure } from "@/types/road-closure";

const sampleClosure: RoadClosure = {
    id: "RC-TEST",
    kind: "closure",
    title: "Jalan Test (night only)",
    road: "Jalan Test",
    area: "Komtar",
    reason: "Foundation piling",
    alternative: "",
    pedestrian: "Use the covered walkway",
    latitude: 5.41,
    longitude: 100.33,
    startAt: "2026-11-01T23:00:00+08:00",
    endAt: "2026-11-15T05:00:00+08:00",
    status: "active",
    extent: "partial",
    hours: { from: "23:00", to: "05:00" },
    createdBy: "Admin",
    createdAt: "2026-10-30T09:00:00+08:00",
};

describe("closure publication helpers", () => {
    it("formats closure-derived announcement fields using Malaysian time and overnight hours", () => {
        const fields = closureAnnouncementFields(sampleClosure, new Date("2026-11-02T15:30:00Z"));
        expect(fields.type).toBe("closure");
        expect(fields.area).toBe("Komtar");
        expect(fields.closureState).toBe("now");
        expect(fields.title).toContain("Road closure:");
        for (const value of ["Jalan Test", "Foundation piling", "Use the covered walkway", "Partially closed", "nightly", "MYT", "11:00 pm", "5:00 am"]) {
            expect(fields.body.toLowerCase()).toContain(value.toLowerCase());
        }
    });

    it("derives upcoming, later, and ended states without mutating the closure record", () => {
        expect(closureAnnouncementFields(sampleClosure, new Date("2026-10-30T00:00:00Z")).closureState).toBe("upcoming");
        expect(closureAnnouncementFields(sampleClosure, new Date("2026-11-03T01:30:00Z")).closureState).toBe("later");
        const ended = closureAnnouncementFields({ ...sampleClosure, status: "ended" }, new Date("2026-11-02T15:30:00Z"));
        expect(ended.closureState).toBe("ended");
        expect(ended.title).toContain("Road closure ended:");
        expect(ended.body).toContain("Status: Restriction ended");
    });

    it("deduplicates schedule link arrays cleanly", () => {
        const normalized = normalizeSchedule({
            id: "CS-1",
            title: "Package 1",
            description: "",
            area: "Komtar",
            startsAt: "2026-11-01T00:00:00Z",
            endsAt: "2026-11-10T00:00:00Z",
            status: "upcoming",
            stationIds: ["st-1", "st-1"],
            closureIds: ["RC-1", "RC-1"],
            announcementIds: ["AN-1", "AN-1"],
            updatedBy: "Admin",
            updatedAt: "2026-10-30T00:00:00Z",
        });
        expect(normalized.stationIds).toEqual(["st-1"]);
        expect(normalized.closureIds).toEqual(["RC-1"]);
        expect(normalized.announcementIds).toEqual(["AN-1"]);
    });
});
