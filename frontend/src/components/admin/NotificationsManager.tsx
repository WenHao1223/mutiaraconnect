import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { BellRing, ExternalLink, MapPin, Pin, Share2, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";
import LocationPicker, { type PickedLocation } from "@/components/custom/LocationPicker";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
    deleteAnnouncement,
    loadAnnouncements,
    publishAnnouncement,
    readAnnouncements,
    saveAnnouncementSource,
    subscribeAnnouncements,
    toggleAnnouncementPin,
} from "@/lib/admin/announcements";
import { createAccessInfo, loadClosures, notifyNearbyPremises, readClosures } from "@/lib/admin/closures";
import { loadAllPremises, readAllPremises } from "@/lib/admin/users";
import { announcementUrl } from "@/lib/announcementLinks";
import { useAuth } from "@/lib/auth/auth";
import { getStationAreas, loadLrtData } from "@/lib/lrt/stations";
import { PATHS } from "@/routes";
import type { Announcement } from "@/types/announcement";
import { tone } from "@/lib/tones";

const typeLabels: Record<Announcement["type"], string> = {
    closure: "Road closure",
    construction: "Construction",
    general: "General",
};

const typeBadgeStyles: Record<Announcement["type"], string> = {
    closure: tone.danger,
    construction: tone.warning,
    general: tone.info,
};

const announcementForm = {
    title: "",
    body: "",
    type: "general" as Announcement["type"],
    area: "all",
    sourceUrl: "",
    pinned: false,
};

/** Publish public announcements, manage/share bulletins, and share targeted access info with a business premise. */
export default function NotificationsManager() {
    const { user } = useAuth();
    const actor = user?.name ?? user?.email ?? "Admin";

    const [announcements, setAnnouncements] = useState(() => readAnnouncements());
    const [form, setForm] = useState(announcementForm);
    const [stationAreas, setStationAreas] = useState(() => getStationAreas());
    const [premises, setPremises] = useState(() => readAllPremises());
    const [notices, setNotices] = useState(() => readClosures().filter((closure) => closure.kind === "access"));
    const [linkEdit, setLinkEdit] = useState<{ id: string; url: string } | null>(null);
    const [publishing, setPublishing] = useState(false);
    const [sharingNotice, setSharingNotice] = useState(false);
    const [notice, setNotice] = useState({
        business: "",
        area: "",
        affected: "",
        alternative: "",
        until: "",
    });
    const [noticeLocation, setNoticeLocation] = useState<PickedLocation | null>(null);

    useEffect(() => {
        let active = true;
        void Promise.all([loadAnnouncements(), loadClosures(), loadAllPremises(), loadLrtData()])
            .then(([, nextClosures, nextPremises]) => {
                if (!active) return;
                setAnnouncements(readAnnouncements());
                setNotices(nextClosures.filter((closure) => closure.kind === "access"));
                setPremises(nextPremises);
                setStationAreas(getStationAreas());
            })
            .catch(() => {});
        const unsubscribe = subscribeAnnouncements(() => {
            setAnnouncements(readAnnouncements());
            setNotices(readClosures().filter((closure) => closure.kind === "access"));
        });
        return () => {
            active = false;
            unsubscribe();
        };
    }, []);

    async function publish(event: FormEvent) {
        event.preventDefault();
        if (!form.title.trim() || !form.body.trim()) {
            toast.error("Add a title and a message.");
            return;
        }
        setPublishing(true);
        try {
            await publishAnnouncement(
                {
                    title: form.title.trim(),
                    body: form.body.trim(),
                    type: form.type,
                    area: form.area === "all" ? undefined : form.area,
                    sourceUrl: form.sourceUrl,
                    pinned: form.pinned,
                },
                actor,
            );
            setForm(announcementForm);
            setAnnouncements(readAnnouncements());
            toast.success("Announcement published and broadcast to public feed.");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not publish announcement.");
        } finally {
            setPublishing(false);
        }
    }

    async function handleTogglePin(item: Announcement) {
        try {
            await toggleAnnouncementPin(item.id);
            setAnnouncements(readAnnouncements());
            toast.success(item.pinned ? "Announcement unpinned." : "Announcement pinned to top of feed.");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update announcement.");
        }
    }

    async function handleDelete(item: Announcement) {
        try {
            await deleteAnnouncement(item.id);
            setAnnouncements(readAnnouncements());
            toast.success("Announcement removed.");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not remove announcement.");
        }
    }

    async function saveLink(event: FormEvent) {
        event.preventDefault();
        if (!linkEdit) return;
        try {
            await saveAnnouncementSource(linkEdit.id, linkEdit.url);
            setLinkEdit(null);
            toast.success(linkEdit.url.trim() ? "Link saved." : "Link removed.");
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not update the link.");
        }
    }

    async function handleShare(item: Announcement) {
        const shareUrl = `${window.location.origin}${announcementUrl(item.id)}`;
        const shareText = `[MutiaraConnect ${typeLabels[item.type]}${item.area ? ` — ${item.area}` : ""}] ${item.title}\n\n${item.body}\n\nRead the full announcement: ${shareUrl}`;
        try {
            if (navigator.share) {
                await navigator.share({
                    title: item.title,
                    text: shareText,
                    url: shareUrl,
                });
                toast.success("Announcement shared.");
                return;
            }
        } catch {
            // Fall back to clipboard copy if native share sheet is dismissed or unsupported
        }

        try {
            await navigator.clipboard.writeText(shareText);
            toast.success("Announcement bulletin copied to clipboard for sharing.");
        } catch {
            toast.info("Share preview: " + item.title);
        }
    }

    function choosePremise(id: string) {
        const premise = premises.find((item) => item.id === id);
        setNotice((current) => ({ ...current, business: id }));
        if (premise) {
            setNoticeLocation({
                latitude: premise.latitude,
                longitude: premise.longitude,
                address: premise.address,
            });
        }
    }

    async function sendNotice(event: FormEvent) {
        event.preventDefault();
        const premise = premises.find((item) => item.id === notice.business);
        if (!premise || !notice.affected.trim() || !noticeLocation) {
            toast.error("Choose a business, describe the info and pin a location.");
            return;
        }
        setSharingNotice(true);
        try {
            const now = new Date().toISOString();
            const accessInfo = await createAccessInfo(
                {
                    title: notice.affected.trim(),
                    area: notice.area.trim(),
                    alternative: notice.alternative.trim(),
                    latitude: noticeLocation.latitude,
                    longitude: noticeLocation.longitude,
                    startAt: now,
                    endAt: notice.until ? new Date(notice.until).toISOString() : now,
                },
                actor,
            );
            // Server-side RPC finds and notifies active premise owners near the pinned location.
            const notified = await notifyNearbyPremises(accessInfo.id, 300);
            setNotice({ business: "", area: "", affected: "", alternative: "", until: "" });
            setNoticeLocation(null);
            setNotices(readClosures().filter((closure) => closure.kind === "access"));
            toast.success(
                notified > 0
                    ? `Access info published and ${notified} nearby premise owner${notified === 1 ? "" : "s"} notified.`
                    : "Access info published. No linked premise owners were notified nearby.",
            );
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not share access info.");
        } finally {
            setSharingNotice(false);
        }
    }

    return (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
            <Card>
                <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <CardTitle className="flex items-center gap-2 text-lg">
                                <BellRing className="size-4 text-primary" /> Publish & Share Public Announcement
                            </CardTitle>
                            <CardDescription>
                                Publishes immediately to the public announcements feed and navbar megaphone.
                            </CardDescription>
                        </div>
                        <Button asChild variant="outline" size="sm">
                            <Link to={PATHS.announcements}>
                                Public feed <ExternalLink className="ml-1.5 size-3.5" aria-hidden />
                            </Link>
                        </Button>
                    </div>
                </CardHeader>
                <CardContent>
                    <form onSubmit={publish} className="space-y-4">
                        <div>
                            <Label htmlFor="announcement-title">Title</Label>
                            <Input
                                id="announcement-title"
                                className="mt-1.5"
                                placeholder="e.g. Weekend lane contraflow near Komtar (S20)"
                                value={form.title}
                                onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                            />
                        </div>
                        <div>
                            <Label htmlFor="announcement-body">Message</Label>
                            <Textarea
                                id="announcement-body"
                                className="mt-1.5"
                                rows={3}
                                placeholder="Describe affected dates, times, station corridor, and commuter guidance..."
                                value={form.body}
                                onChange={(event) => setForm((current) => ({ ...current, body: event.target.value }))}
                            />
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                                <Label>Category</Label>
                                <Select
                                    value={form.type}
                                    onValueChange={(value) =>
                                        setForm((current) => ({ ...current, type: value as Announcement["type"] }))
                                    }
                                >
                                    <SelectTrigger className="mt-1.5">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {(Object.keys(typeLabels) as Announcement["type"][]).map((type) => (
                                            <SelectItem key={type} value={type}>
                                                {typeLabels[type]}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div>
                                <Label>Corridor / Station Area</Label>
                                <Select
                                    value={form.area}
                                    onValueChange={(value) => setForm((current) => ({ ...current, area: value }))}
                                >
                                    <SelectTrigger className="mt-1.5">
                                        <SelectValue placeholder="Corridor-wide (All areas)" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">Corridor-wide (All areas)</SelectItem>
                                        {stationAreas.map((area) => (
                                            <SelectItem key={area} value={area}>
                                                {area}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div>
                            <Label htmlFor="announcement-source">Link to MRT Corp's notice (optional)</Label>
                            <Input
                                id="announcement-source"
                                type="url"
                                className="mt-1.5"
                                placeholder="https://www.mymrt.com.my/…"
                                value={form.sourceUrl}
                                onChange={(event) => setForm((current) => ({ ...current, sourceUrl: event.target.value }))}
                            />
                        </div>
                        <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3.5 py-2.5">
                            <div className="space-y-0.5">
                                <Label htmlFor="announcement-pinned" className="text-sm font-medium">
                                    Pin as priority advisory
                                </Label>
                                <p className="text-xs text-muted-foreground">
                                    Keeps this bulletin highlighted at the top of the public Announcements page.
                                </p>
                            </div>
                            <Switch
                                id="announcement-pinned"
                                checked={form.pinned}
                                onCheckedChange={(checked) => setForm((current) => ({ ...current, pinned: checked }))}
                            />
                        </div>
                        <Button type="submit" className="w-full" disabled={publishing}>
                            {publishing ? "Publishing…" : "Publish Announcement"}
                        </Button>
                    </form>

                    <div className="mt-6 border-t pt-4">
                        <div className="mb-3 flex items-center justify-between">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                Published Bulletins ({announcements.length})
                            </p>
                            <span className="text-xs text-muted-foreground">Pin, share, or remove</span>
                        </div>
                        <ul className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                            {announcements.map((item) => (
                                <li
                                    key={item.id}
                                    className="rounded-lg border bg-card p-3 text-sm transition-colors hover:bg-muted/20"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {item.pinned && (
                                                <Badge
                                                    variant="outline"
                                                    className={`text-[10px] ${tone.warning}`}
                                                >
                                                    <Pin className="mr-1 size-2.5" aria-hidden /> Pinned
                                                </Badge>
                                            )}
                                            <Badge
                                                variant="outline"
                                                className={`text-[10px] ${typeBadgeStyles[item.type]}`}
                                            >
                                                {typeLabels[item.type]}
                                            </Badge>
                                            {item.area && (
                                                <Badge variant="secondary" className="text-[10px]">
                                                    <MapPin className="mr-1 size-2.5" aria-hidden />
                                                    {item.area}
                                                </Badge>
                                            )}
                                            <span className="text-xs text-muted-foreground">{item.time}</span>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                className="size-7"
                                                title={item.pinned ? "Unpin announcement" : "Pin announcement"}
                                                aria-label={item.pinned ? "Unpin announcement" : "Pin announcement"}
                                                onClick={() => handleTogglePin(item)}
                                            >
                                                <Pin
                                                    className={`size-3.5 ${item.pinned ? "fill-hazard-text text-hazard-text" : "text-muted-foreground"}`}
                                                />
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                className="size-7"
                                                title="Share or copy bulletin"
                                                aria-label={`Share ${item.title}`}
                                                onClick={() => handleShare(item)}
                                            >
                                                <Share2 className="size-3.5 text-muted-foreground" />
                                            </Button>
                                            <AlertDialog>
                                                <AlertDialogTrigger asChild>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-7 text-destructive hover:text-destructive"
                                                        title="Delete announcement"
                                                        aria-label={`Delete ${item.title}`}
                                                    >
                                                        <Trash2 className="size-3.5" />
                                                    </Button>
                                                </AlertDialogTrigger>
                                                <AlertDialogContent>
                                                    <AlertDialogHeader>
                                                        <AlertDialogTitle>Delete this announcement?</AlertDialogTitle>
                                                        <AlertDialogDescription>
                                                            "{item.title}" will be removed for everyone. This can't be undone.
                                                        </AlertDialogDescription>
                                                    </AlertDialogHeader>
                                                    <AlertDialogFooter>
                                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                        <AlertDialogAction
                                                            onClick={() => handleDelete(item)}
                                                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                                        >
                                                            Delete
                                                        </AlertDialogAction>
                                                    </AlertDialogFooter>
                                                </AlertDialogContent>
                                            </AlertDialog>
                                        </div>
                                    </div>
                                    <p className="mt-1.5 font-medium text-foreground">{item.title}</p>
                                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.body}</p>
                                    {linkEdit?.id === item.id ? (
                                        <form onSubmit={saveLink} className="mt-2 flex flex-wrap gap-2">
                                            <Input
                                                type="url"
                                                autoFocus
                                                className="h-8 min-w-48 flex-1 text-xs"
                                                aria-label="Link to MRT Corp's notice"
                                                placeholder="https://… (leave blank to remove)"
                                                value={linkEdit.url}
                                                onChange={(event) => setLinkEdit({ id: item.id, url: event.target.value })}
                                            />
                                            <Button type="submit" size="sm" className="h-8">Save</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => setLinkEdit(null)}>Cancel</Button>
                                        </form>
                                    ) : (
                                        <div className="mt-2 flex flex-wrap items-center gap-x-3 text-xs font-medium text-primary">
                                            {item.sourceUrl && (
                                                <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                                                    View MRT Corp notice
                                                </a>
                                            )}
                                            <button type="button" className="hover:underline" onClick={() => setLinkEdit({ id: item.id, url: item.sourceUrl ?? "" })}>
                                                {item.sourceUrl ? "Change link" : "Add link to MRT Corp's notice"}
                                            </button>
                                        </div>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <Store className="size-4 text-primary" /> Share info to a business premise
                    </CardTitle>
                    <CardDescription>Send targeted access information to a registered shop.</CardDescription>
                </CardHeader>
                <CardContent>
                    <form onSubmit={sendNotice} className="space-y-4">
                        <div>
                            <Label>Business premise</Label>
                            <Select value={notice.business} onValueChange={choosePremise}>
                                <SelectTrigger className="mt-1.5">
                                    <SelectValue placeholder="Choose a premise" />
                                </SelectTrigger>
                                <SelectContent>
                                    {premises.map((premise) => (
                                        <SelectItem key={premise.id} value={premise.id}>
                                            {premise.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div>
                            <Label htmlFor="notice-area">Area</Label>
                            <Input
                                id="notice-area"
                                className="mt-1.5"
                                value={notice.area}
                                onChange={(event) => setNotice((current) => ({ ...current, area: event.target.value }))}
                            />
                        </div>
                        <div>
                            <Label htmlFor="notice-affected">Information</Label>
                            <Textarea
                                id="notice-affected"
                                className="mt-1.5"
                                rows={2}
                                placeholder="e.g. Front entrance blocked by hoarding"
                                value={notice.affected}
                                onChange={(event) =>
                                    setNotice((current) => ({ ...current, affected: event.target.value }))
                                }
                            />
                        </div>
                        <div>
                            <Label htmlFor="notice-alternative">Alternative</Label>
                            <Input
                                id="notice-alternative"
                                className="mt-1.5"
                                value={notice.alternative}
                                onChange={(event) =>
                                    setNotice((current) => ({ ...current, alternative: event.target.value }))
                                }
                            />
                        </div>
                        <div>
                            <Label htmlFor="notice-until">Until</Label>
                            <Input
                                id="notice-until"
                                type="date"
                                className="mt-1.5"
                                value={notice.until}
                                onChange={(event) => setNotice((current) => ({ ...current, until: event.target.value }))}
                            />
                        </div>
                        <div>
                            <Label>Location</Label>
                            <LocationPicker value={noticeLocation} onChange={setNoticeLocation} />
                        </div>
                        <Button type="submit" className="w-full" disabled={sharingNotice}>
                            {sharingNotice ? "Sharing…" : "Share info"}
                        </Button>
                    </form>

                    <ul className="mt-6 space-y-2 border-t pt-4 text-sm">
                        {notices.slice(0, 5).map((item) => (
                            <li key={item.id}>
                                <span className="font-medium">{item.title}</span>
                                {item.area && <span className="ml-2 text-muted-foreground">{item.area}</span>}
                            </li>
                        ))}
                    </ul>
                </CardContent>
            </Card>
        </div>
    );
}
