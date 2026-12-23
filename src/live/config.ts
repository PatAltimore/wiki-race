/** Where the live-room server (Cloudflare Worker) lives. Placeholder until you deploy it. */
export const LIVE_URL: string =
  import.meta.env.VITE_LIVE_URL ?? "wss://wiki-race-live.YOUR_SUBDOMAIN.workers.dev";

export function isLiveConfigured(): boolean {
  return !!LIVE_URL && !LIVE_URL.includes("YOUR_");
}

export function roomSocketUrl(code: string): string {
  return `${LIVE_URL.replace(/\/$/, "")}/room/${code}`;
}

/** Per-tab id, so two tabs on one machine are two players, and a refresh keeps your seat. */
export function playerId(): string {
  const KEY = "wikirace.playerId";
  try {
    let id = sessionStorage.getItem(KEY);
    if (!id) {
      id = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).slice(0, 48);
      sessionStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return `p-${Math.random().toString(16).slice(2)}-${Date.now()}`;
  }
}
