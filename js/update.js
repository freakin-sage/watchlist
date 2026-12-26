// Version number and update notice. version.json lists the releases, newest first; this copy's own
// file says which version it is, and the one on GitHub says what's available.
export const REPO_URL = 'https://github.com/freakin-sage/watchlist';
const LATEST_URL = 'https://raw.githubusercontent.com/freakin-sage/watchlist/main/version.json';
export const UPDATE_PROMPT = `Update my Watchlist app to the latest version from ${REPO_URL}
Follow setup/AI_UPDATE.md from that repository, step by step.`;

const KEY = 'wl-latest';
const DAY = 24 * 60 * 60 * 1000;

const readReleases = (data) => (Array.isArray(data?.releases) ? data.releases : [])
  .filter((r) => /^\d+(\.\d+)*$/.test(r?.version))
  .map((r) => ({ version: r.version, notes: (Array.isArray(r.notes) ? r.notes : []).filter((n) => typeof n === 'string') }));

// "2.10" is newer than "2.9".
const isNewer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
};

const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
let own = null;

export const currentVersion = () => own;
// Every release newer than this copy, newest first. Empty when it's up to date or not known yet.
export const newReleases = () => (own ? readReleases(saved()).filter((r) => isNewer(r.version, own)) : []);

// Asks GitHub at most once a day unless forced. Only downloads a file: nothing about the list is sent.
// Returns false if GitHub couldn't be reached.
export async function checkForUpdate({ force = false } = {}) {
  try {
    own ??= readReleases(await (await fetch('version.json', { cache: 'no-cache' })).json())[0]?.version ?? null;
  } catch { /* the version stays unknown */ }
  if (!own) return false;
  const age = Date.now() - (saved().at ?? 0);
  if (!force && age >= 0 && age < DAY) return true;
  try {
    const res = await fetch(LATEST_URL, { cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return false;
    const releases = readReleases(await res.json());
    if (!releases.length) return false;
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), releases }));
    return true;
  } catch { return false; }
}
