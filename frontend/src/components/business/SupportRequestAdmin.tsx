import { useEffect, useState } from "react";
import { Check, CircleParking, Clock, ExternalLink, Inbox, MapPin, Search, Signpost, Store, Truck, UserRound, X, type LucideIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import SupportStatusBadge from "@/components/business/SupportStatusBadge";
import LocationPicker from "@/components/custom/LocationPicker";
import MapsLink from "@/components/custom/MapsLink";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { loadAllPremises, readAllPremises } from "@/lib/admin/users";
import { useAuth } from "@/lib/auth/auth";
import {
    loadSupportRequests,
    readSupportRequests,
    respondToSupportRequest,
    supportStatusMeta,
    supportTypeLabels,
} from "@/lib/business/support";
import { formatDate, formatDateTime } from "@/lib/tickets/tickets";
import { cn } from "@/lib/utils";
import type { SupportRequestStatus, SupportRequestType } from "@/types/business";

type Filter = SupportRequestStatus | "all";
type Decision = Exclude<SupportRequestStatus, "pending">;

const filters: Filter[] = ["pending", "arranged", "declined", "all"];

const ignoreLocationChange = () => undefined;

const typeIcons: Record<SupportRequestType, LucideIcon> = {
    signage: Signpost,
    delivery: Truck,
    parking: CircleParking,
};

/** Admin tool, laid out like ApplicationReview: a list of requests; clicking one opens it in a pop-up. */
export default function SupportRequestAdmin() {
    const { user } = useAuth();
    const actor = user?.email ?? user?.name ?? "Admin";

    const [requests, setRequests] = useState(() => readSupportRequests());
    const [premises, setPremises] = useState(() => readAllPremises());
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [filter, setFilter] = useState<Filter>("pending");
    const [query, setQuery] = useState("");
    const [selectedId, setSelectedId] = useState<string>();
    const [reply, setReply] = useState("");

    useEffect(() => {
        let active = true;
        void Promise.all([loadSupportRequests(), loadAllPremises()])
            .then(([rows, nextPremises]) => {
                if (!active) return;
                setRequests(rows);
                setPremises(nextPremises);
            })
            .catch((err) => {
                if (active) toast.error(err instanceof Error ? err.message : "Could not load support requests.");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    const count = (value: Filter) =>
        value === "all" ? requests.length : requests.filter((request) => request.status === value).length;
    const text = query.trim().toLowerCase();
    const visible = requests.filter(
        (request) =>
            (filter === "all" || request.status === filter) &&
            [request.id, request.premiseName, request.ownerName, supportTypeLabels[request.type]]
                .join(" ")
                .toLowerCase()
                .includes(text),
    );

    /** Typing searches every status, so a match isn't hidden by the Pending filter. */
    function search(text: string) {
        setQuery(text);
        if (text.trim()) setFilter("all");
    }

    const selected = requests.find((request) => request.id === selectedId);
    // Support requests are answered once via FN_REPLY_SUPPORT_REQUEST.
    const showForm = !!selected && selected.status === "pending";

    function select(id: string | undefined) {
        setSelectedId(id);
        setReply("");
    }

    async function respond(decision: Decision) {
        if (!selected) return;
        const message = reply.trim() || `Request ${supportStatusMeta[decision].label.toLowerCase()}.`;
        setSubmitting(true);
        try {
            await respondToSupportRequest(selected.id, decision, message, actor);
            setRequests(readSupportRequests());
            select(undefined);
            toast.success(`${selected.id} marked ${supportStatusMeta[decision].label.toLowerCase()}.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not reply to support request.");
        } finally {
            setSubmitting(false);
        }
    }

    const TypeIcon = selected ? typeIcons[selected.type] : Inbox;
    // The request only stores which premise; its pin comes from the premise itself (gone if the owner removed it).
    const premise = selected ? premises.find((item) => item.id === selected.premiseId) : undefined;

    return (
        <div className="rounded-xl border bg-card p-5 shadow-sm">
                <h2 className="text-lg font-semibold">Support requests</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">
                    {count("pending") === 0 ? "Nothing waiting for a reply." : `${count("pending")} waiting for a reply.`}
                </p>

                <div className="relative mt-3">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                    <Input
                        value={query}
                        onChange={(event) => search(event.target.value)}
                        placeholder="Search ID, premise, owner or type…"
                        className="pl-8"
                        aria-label="Search support requests"
                    />
                </div>

                <div role="group" aria-label="Filter support requests" className="mt-3 flex flex-wrap gap-1.5">
                    {filters.map((value) => (
                        <Button
                            key={value}
                            type="button"
                            size="sm"
                            variant={filter === value ? "default" : "outline"}
                            aria-pressed={filter === value}
                            onClick={() => setFilter(value)}
                        >
                            {value === "all" ? "All" : supportStatusMeta[value].label} ({count(value)})
                        </Button>
                    ))}
                </div>

                {visible.length === 0 ? (
                    <div className="mt-4 rounded-lg bg-muted px-4 py-8 text-center">
                        <Inbox className="mx-auto size-8 text-muted-foreground" aria-hidden />
                        <p className="mt-2 text-sm font-medium">{loading ? "Loading support requests…" : "No support requests here"}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Businesses ask from the support desk on their dashboard.
                        </p>
                    </div>
                ) : (
                    <ul className="mt-3 space-y-2">
                        {visible.map((request) => {
                            const isSelected = request.id === selected?.id;
                            return (
                                <li key={request.id}>
                                    <button
                                        type="button"
                                        aria-current={isSelected ? "true" : undefined}
                                        onClick={() => select(request.id)}
                                        className={cn(
                                            "w-full cursor-pointer rounded-lg border p-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            isSelected && "border-primary bg-accent",
                                        )}
                                    >
                                        <span className="flex items-start justify-between gap-2">
                                            <span className="text-sm font-semibold">
                                                {request.id} · {supportTypeLabels[request.type]}
                                            </span>
                                            <SupportStatusBadge status={request.status} />
                                        </span>
                                        <span className="mt-1 block text-sm text-muted-foreground">
                                            {request.premiseName} · {request.ownerName}
                                        </span>
                                        <span className="mt-1 block text-xs text-muted-foreground">
                                            Requested {formatDate(request.submittedAt)}
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}

            <Dialog open={!!selected} onOpenChange={(isOpen) => !isOpen && select(undefined)}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                    {selected && (
                        <>
                            <DialogHeader className="sr-only">
                                <DialogTitle>Support request {selected.id}</DialogTitle>
                                <DialogDescription>Arrange or decline the request and reply to the business.</DialogDescription>
                            </DialogHeader>
                            <header className="flex items-start justify-between gap-3">
                                <div className="flex items-start gap-3">
                                    <span className="rounded-lg bg-secondary/15 p-2.5 text-secondary">
                                        <TypeIcon className="size-5" aria-hidden />
                                    </span>
                                    <div>
                                        <h2 className="text-lg font-semibold">{supportTypeLabels[selected.type]}</h2>
                                        <p className="mt-0.5 text-sm text-muted-foreground">
                                            {selected.id} · Requested {formatDate(selected.submittedAt)}
                                        </p>
                                    </div>
                                </div>
                                <SupportStatusBadge status={selected.status} className="mt-6 shrink-0" />
                            </header>

                            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                                <span className="inline-flex items-center gap-1.5">
                                    <Store className="size-4" aria-hidden /> {selected.premiseName}
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <UserRound className="size-4" aria-hidden /> {selected.ownerName}
                                </span>
                            </div>

                            {premise && (
                                <section className="mt-4" aria-label="Premise location">
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                                        <span className="inline-flex items-center gap-1.5 font-medium">
                                            <MapPin className="size-4 text-muted-foreground" aria-hidden />
                                            {premise.address || "Pinned on the map"}
                                        </span>
                                        <MapsLink location={premise}>
                                            Open in Google Maps <ExternalLink className="size-3" aria-hidden />
                                        </MapsLink>
                                    </div>
                                    <LocationPicker
                                        readOnly
                                        hideCaption
                                        recenterKey={selected.id}
                                        value={{
                                            latitude: premise.latitude,
                                            longitude: premise.longitude,
                                            address: premise.address,
                                        }}
                                        onChange={ignoreLocationChange}
                                    />
                                </section>
                            )}

                            <p className="mt-4 text-sm">{selected.note}</p>

                            {selected.reply && (
                                <div className="mt-5 rounded-lg bg-muted px-4 py-3 text-sm">
                                    <p>
                                        <span className="font-semibold">Response:</span> {selected.reply}
                                    </p>
                                    {selected.repliedAt && (
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            {selected.repliedBy} · {formatDateTime(selected.repliedAt)}
                                        </p>
                                    )}
                                </div>
                            )}

                            {selected.status === "pending" && (
                                <p className="mt-5 flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
                                    <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
                                    No reply yet. Arrange or decline it below.
                                </p>
                            )}

                            {showForm && (
                                <div className="mt-5 space-y-3 border-t pt-4">
                                    <div className="space-y-1.5">
                                        <Label htmlFor="support-reply">Message to the business</Label>
                                        <Textarea
                                            id="support-reply"
                                            rows={3}
                                            maxLength={500}
                                            value={reply}
                                            onChange={(event) => setReply(event.target.value)}
                                            placeholder="e.g. Two signs will be put up at the back lane by Friday."
                                        />
                                    </div>
                                    <div className="flex flex-wrap justify-end gap-2">
                                        <Button variant="outline" disabled={submitting} onClick={() => void respond("declined")}>
                                            <X className="size-4" /> Decline
                                        </Button>
                                        <Button disabled={submitting} onClick={() => void respond("arranged")}>
                                            <Check className="size-4" /> {submitting ? "Saving…" : "Arrange"}
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
