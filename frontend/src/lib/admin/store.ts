/**
 * Minimal browser localStorage helpers reserved strictly for non-backend device state:
 *   - Theme preference (`mutiaraconnect.theme`)
 *   - Guest announcement read marks (`mutiaraconnect.announcements.read`)
 */
export function readJson<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
        return fallback;
    }
}

export function writeJson(key: string, value: unknown): void {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        /* storage unavailable: the change just won't survive a refresh */
    }
}
