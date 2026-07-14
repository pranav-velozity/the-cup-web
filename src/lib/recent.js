// Remember tournaments this device has viewed/played, so Home can offer a
// one-tap "Continue" back into the action. localStorage = per-device, survives
// reloads and SW updates; newest first, capped at 3, deduped by code.

const KEY = "toto-recent";

export function getRecent() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveRecent(entry) {
  if (!entry?.code) return;
  try {
    const rest = getRecent().filter((r) => r.code !== entry.code);
    localStorage.setItem(KEY, JSON.stringify([{ ...entry, ts: Date.now() }, ...rest].slice(0, 3)));
  } catch { /* storage full/blocked — non-essential */ }
}

export function clearRecent(code) {
  try {
    localStorage.setItem(KEY, JSON.stringify(getRecent().filter((r) => r.code !== code)));
  } catch { /* ignore */ }
}
