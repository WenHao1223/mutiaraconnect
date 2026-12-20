import { apiGet } from "@/lib/api";
import type { RoadClosure } from "@/types/road-closure";

// Shared in-memory cache of closures from GET /api/closures (no localStorage or mock JSON).
let closuresCache: RoadClosure[] = [];
let closureStatesCache: Record<string, string> = {};

export async function fetchClosureRecords(): Promise<RoadClosure[]> {
    const response = await apiGet<{ items: RoadClosure[]; states: Record<string, string> }>("/closures");
    closuresCache = response.items;
    closureStatesCache = response.states ?? {};
    return closuresCache;
}

export const readClosureRecords = (): RoadClosure[] => closuresCache;
export const readClosureStatesCache = (): Record<string, string> => closureStatesCache;
export const setClosureRecordsCache = (items: RoadClosure[]): void => {
    closuresCache = items;
};
