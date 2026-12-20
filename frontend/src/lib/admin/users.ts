import {
    mapPremise,
    roleFromDb,
    roleToDb,
    type DbPremiseRow,
} from "@/lib/mappers";
import { assertNoError, getSupabaseErrorMessage, supabase } from "@/lib/supabase";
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

interface DbUserAdminRow {
    profile_id: string;
    email: string;
    disp_name: string;
    role: string;
    role_name: string;
    is_active: boolean;
    ic: string | null;
    created_at: string;
    premise_count: number;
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

function mapUserAdmin(row: DbUserAdminRow): ManagedUser {
    return {
        id: row.profile_id,
        email: row.email,
        name: row.disp_name,
        role: roleFromDb(row.role),
        active: row.is_active,
        source: "account",
        ic: row.ic ?? undefined,
        premiseCount: Number(row.premise_count ?? 0),
        createdAt: row.created_at,
    };
}

/** Public shop list from V_PREMISES_MAP (no owner UUID exposed). */
export async function loadAllPremises(): Promise<BusinessProfile[]> {
    const { data, error } = await supabase
        .from("v_premises_map")
        .select("premise_id, name, reg_no, business_type, address, latitude, longitude")
        .order("name", { ascending: true });
    assertNoError(error, "Could not load business premises.");
    premisesCache = ((data ?? []) as DbPremiseRow[]).map(mapPremise);
    emit();
    return premisesCache;
}

/** Admin account directory from V_USERS_ADMIN (enforced by RLS). */
export async function loadUsers(): Promise<ManagedUser[]> {
    const { data, error } = await supabase
        .from("v_users_admin")
        .select("profile_id, email, disp_name, role, role_name, is_active, ic, created_at, premise_count")
        .order("created_at", { ascending: false });
    assertNoError(error, "Could not load user accounts.");
    usersCache = ((data ?? []) as DbUserAdminRow[]).map(mapUserAdmin);
    emit();
    return usersCache;
}

/** Business accounts with their active premises (admin view). */
export async function loadBusinessAccounts(): Promise<BusinessAccount[]> {
    const [users, premisesRes] = await Promise.all([
        loadUsers(),
        supabase
            .from("business_premises")
            .select("premise_id, owner_id, name, reg_no, business_type, address, latitude, longitude, is_active, created_at")
            .eq("is_active", true)
            .order("name", { ascending: true }),
    ]);
    assertNoError(premisesRes.error, "Could not load business premises.");
    const premisesByOwner = new Map<string, BusinessProfile[]>();
    for (const row of (premisesRes.data ?? []) as DbPremiseRow[]) {
        if (!row.owner_id) continue;
        const list = premisesByOwner.get(row.owner_id) ?? [];
        list.push(mapPremise(row));
        premisesByOwner.set(row.owner_id, list);
    }
    businessAccountsCache = users
        .filter((u) => u.role === "business_premise")
        .map((u) => ({
            id: u.id,
            email: u.email,
            name: u.name,
            premises: premisesByOwner.get(u.id) ?? [],
        }));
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

/** Change a user's role via FN_SET_USER_ROLE (checks super admin & writes audit log in DB). */
export async function updateUserRole(profileIdOrEmail: string, role: AppUser["role"]): Promise<void> {
    const target = usersCache.find(
        (u) => u.id === profileIdOrEmail || u.email.toLowerCase() === profileIdOrEmail.toLowerCase(),
    );
    const profileId = target?.id ?? profileIdOrEmail;
    const { error } = await supabase.rpc("fn_set_user_role", {
        p_profile_id: profileId,
        p_role: roleToDb(role),
    });
    assertNoError(error, "Could not update user role.");
    await loadUsers();
}

/** Activate/deactivate a user via FN_SET_USER_ACTIVE (revokes sessions & writes audit log in DB). */
export async function setUserActive(profileIdOrEmail: string, active: boolean): Promise<void> {
    const target = usersCache.find(
        (u) => u.id === profileIdOrEmail || u.email.toLowerCase() === profileIdOrEmail.toLowerCase(),
    );
    const profileId = target?.id ?? profileIdOrEmail;
    const { error } = await supabase.rpc("fn_set_user_active", {
        p_profile_id: profileId,
        p_active: active,
    });
    assertNoError(error, "Could not update account status.");
    await loadUsers();
}

/** Invite a resident, business owner, or admin through the manage-users Edge Function. */
export async function inviteUser(input: {
    email: string;
    displayName: string;
    role: Exclude<AppUser["role"], "super_admin">;
}): Promise<{ id: string; email: string; role: string }> {
    const { data, error } = await supabase.functions.invoke("manage-users", {
        body: {
            action: "invite",
            email: input.email.trim().toLowerCase(),
            displayName: input.displayName.trim(),
            role: roleToDb(input.role),
        },
    });
    if (error) {
        throw new Error(getSupabaseErrorMessage(error, "Could not send invitation."));
    }
    if (data && typeof data === "object" && "error" in data && typeof data.error === "string") {
        throw new Error(data.error);
    }
    await loadUsers();
    return data as { id: string; email: string; role: string };
}
