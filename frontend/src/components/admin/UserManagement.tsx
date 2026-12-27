import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadUsers, readUsers, setUserActive, updateUserRole, type ManagedUser } from "@/lib/admin/users";
import { useAuth } from "@/lib/auth/auth";
import { roleLabels } from "@/lib/settings/user-display";
import type { AppUser } from "@/types/user";

const roles = Object.keys(roleLabels) as AppUser["role"][];

/** Super admin tool: search, filter, re-role and activate/deactivate accounts. */
export default function UserManagement() {
    const { user: current } = useAuth();
    const currentEmail = current?.email ?? "";

    const [users, setUsers] = useState<ManagedUser[]>(() => readUsers());
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<string>();
    const [query, setQuery] = useState("");
    const [roleFilter, setRoleFilter] = useState<AppUser["role"] | "all">("all");

    useEffect(() => {
        let active = true;
        loadUsers()
            .then((rows) => {
                if (active) setUsers(rows);
            })
            .catch((err) => {
                if (active) toast.error(err instanceof Error ? err.message : "Could not load accounts.");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    const visible = users.filter((user) => {
        const matchesRole = roleFilter === "all" || user.role === roleFilter;
        const text = query.trim().toLowerCase();
        const matchesText =
            !text || user.name.toLowerCase().includes(text) || user.email.toLowerCase().includes(text);
        return matchesRole && matchesText;
    });

    async function changeRole(row: ManagedUser, role: AppUser["role"]) {
        setBusyId(row.id);
        try {
            await updateUserRole(row.id, role);
            setUsers(readUsers());
            toast.success(`${row.email} is now ${roleLabels[role]}.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not update role.");
        } finally {
            setBusyId(undefined);
        }
    }

    async function toggleActive(row: ManagedUser, active: boolean) {
        setBusyId(row.id);
        try {
            await setUserActive(row.id, active);
            setUsers(readUsers());
            toast.success(`${row.email} ${active ? "activated" : "deactivated"}.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not update account status.");
        } finally {
            setBusyId(undefined);
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-lg">User management</CardTitle>
                <CardDescription>{visible.length} accounts</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="relative min-w-56 flex-1">
                        <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                        <Input
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="Search name or email…"
                            className="pl-8"
                            aria-label="Search users"
                        />
                    </div>
                    <Select value={roleFilter} onValueChange={(value) => setRoleFilter(value as AppUser["role"] | "all")}>
                        <SelectTrigger className="w-48" aria-label="Filter by role">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All roles</SelectItem>
                            {roles.map((role) => (
                                <SelectItem key={role} value={role}>
                                    {roleLabels[role]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <div className="rounded-md border">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Name</TableHead>
                                <TableHead>Email</TableHead>
                                <TableHead>Role</TableHead>
                                <TableHead>Source</TableHead>
                                <TableHead className="text-right">Active</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.map((row) => {
                                const isSelf = row.id === current?.id || row.email.toLowerCase() === currentEmail.toLowerCase();
                                const disabled = isSelf || busyId === row.id;
                                return (
                                    <TableRow key={row.id}>
                                        <TableCell className="font-medium">{row.name}</TableCell>
                                        <TableCell className="text-muted-foreground">{row.email}</TableCell>
                                        <TableCell>
                                            <Select
                                                value={row.role}
                                                disabled={disabled}
                                                onValueChange={(value) => void changeRole(row, value as AppUser["role"])}
                                            >
                                                <SelectTrigger className="h-8 w-40" aria-label={`Role for ${row.email}`}>
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {roles.map((role) => (
                                                        <SelectItem key={role} value={role}>
                                                            {roleLabels[role]}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className="capitalize">
                                                {row.source}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end">
                                                <Switch
                                                    checked={row.active}
                                                    disabled={disabled}
                                                    onCheckedChange={(checked) => void toggleActive(row, checked)}
                                                    aria-label={`${row.active ? "Deactivate" : "Activate"} ${row.email}`}
                                                />
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                            {visible.length === 0 && (
                                <TableRow>
                                    <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                                        {loading ? "Loading accounts…" : "No accounts match these filters."}
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>
        </Card>
    );
}
