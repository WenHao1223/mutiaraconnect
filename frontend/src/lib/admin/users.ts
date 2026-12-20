import { apiGet, apiPatch, apiPost } from "@/lib/api";
import type { AppUser, BusinessProfile } from "@/types/user";

export interface ManagedUser {
    id: string;
    email: string;
    name: string;
    role: AppUser["role"];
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

let usersCache: ManagedUser[] = [];
let premisesCache: BusinessProfile[] = [];
let businessAccountsCache: BusinessAccount[] = [];
const listeners = new Set<() => void>();

function emit() {
    listeners.forEach((listener) => listener());
}

export function subscribeUsers(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Public shop list from GET /api/premises (no owner UUID exposed). */
export async function loadAllPremises(): Promise<BusinessProfile[]> {
    premisesCache = await apiGet<BusinessProfile[]>("/premises");
    emit();
    return premisesCache;
}

/** Admin account directory from GET /api/admin/users (enforced by RLS). */
export async function loadUsers(): Promise<ManagedUser[]> {
    usersCache = await apiGet<ManagedUser[]>("/admin/users");
    emit();
    return usersCache;
}

/** Business accounts with their active premises (admin view). */
export async function loadBusinessAccounts(): Promise<BusinessAccount[]> {
    const [, accounts] = await Promise.all([
        loadUsers(),
        apiGet<BusinessAccount[]>("/admin/business-accounts"),
    ]);
    businessAccountsCache = accounts;
    emit();
    return businessAccountsCache;
}

/** Cache-backed readers for components. Always trigger load* in effects or preload. */
export function readUsers(): ManagedUser[] {
    return usersCache;
}

export function readAllPremises(): BusinessProfile[] {
    return premisesCache;
}

export function readBusinessAccounts(): BusinessAccount[] {
    return businessAccountsCache;
}

/** Change a user's role via the admin API RPC (checks super admin & writes audit log in DB). */
export async function updateUserRole(profileIdOrEmail: string, role: AppUser["role"]): Promise<void> {
    await apiPatch<void>(`/admin/users/${encodeURIComponent(profileIdOrEmail)}/role`, { role });
    await loadUsers();
}

/** Activate/deactivate a user via the admin API RPC (revokes sessions & writes audit log in DB). */
export async function setUserActive(profileIdOrEmail: string, active: boolean): Promise<void> {
    await apiPatch<void>(`/admin/users/${encodeURIComponent(profileIdOrEmail)}/active`, { active });
    await loadUsers();
}

/** Invite a resident, business owner, or admin through the managed API endpoint. */
export async function inviteUser(input: {
    email: string;
    displayName: string;
    role: Exclude<AppUser["role"], "super_admin">;
}): Promise<{ id: string; email: string; role: string }> {
    const data = await apiPost<{ id: string; email: string; role: string }>("/admin/users/invite", {
        email: input.email.trim().toLowerCase(),
        displayName: input.displayName.trim(),
        role: input.role,
    });
    await loadUsers();
    return data;
}
