const KEY = "wikirace.blocklist";

/** Reported Commons file names, kept on this device. (Shared storage can come later.) */
export function loadBlocklist(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function addToBlocklist(fileName: string): void {
  const set = loadBlocklist();
  set.add(fileName);
  try {
    localStorage.setItem(KEY, JSON.stringify([...set]));
  } catch {
    /* storage unavailable: the report only lasts for this session */
  }
}
