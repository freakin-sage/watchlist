import { CONFIG } from './config.js';
import { createBackend } from './db.js';
import { icon, STATUS_ICONS, LOGO } from './icons.js';
import { hasTmdb, searchTmdb, posterUrl, tmdbPageUrl, tmdbRef, stripTmdbLinks, cachedOverview, fetchOverview, cachedPeople, fetchPeople, personUrl, cachedMeta, fetchAllDetails, fetchFeatures, fetchSeasons, genreLists } from './tmdb.js';
import { buildLink, linkHost, parseLink, SAMPLE, siteName } from './links.js';
import { checkForUpdate, currentVersion, newReleases, REPO_URL, UPDATE_PROMPT } from './update.js';
import { buildProfile, canonGenres, genreAffinity, matchedTraits, pickBatch, recKind, roundOf, ROUNDS, scoreOf } from './recommend.js';

/* =========================================================
   Helpers
   ========================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Names are compared ignoring case, accents and extra spaces ("Dune  (2021)" = "dune (2021)").
const titleKey = (s) => norm(s).replace(/\s+/g, ' ').trim();
const findDuplicate = (title, exceptId = null) => {
  const k = titleKey(title);
  return k ? S.items.find((i) => i.id !== exceptId && titleKey(i.title) === k) : null;
};
const fmtRating = (r) => (r == null ? '-' : Number.isInteger(Number(r)) ? String(Number(r)) : Number(r).toFixed(1));
const initial = (s) => (String(s || '?').trim().match(/[\p{L}\p{N}]/u) || ['?'])[0];
const fmtDate = (iso) => new Date(iso).toLocaleDateString(CONFIG.language || 'en-US', { year: 'numeric', month: 'short', day: 'numeric' });
const linkify = (escaped) => escaped.replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const nextPos = (list) => list.reduce((m, x) => Math.max(m, x.position ?? 0), -1) + 1;
const byPos = (a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.created_at).localeCompare(String(b.created_at));
const isWide = () => matchMedia('(min-width: 1000px)').matches;
const finePointer = () => matchMedia('(pointer: fine)').matches;

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.22,.8,.24,1)';
const animate = (node, frames, duration = 240, extra = {}) =>
  node.animate(frames, { duration: REDUCED ? 1 : duration, easing: EASE, ...extra });

function errMsg(err) {
  const m = err?.message || String(err);
  if (/failed to fetch|network/i.test(m)) return 'Network error. Check your connection.';
  return m;
}

/* =========================================================
   Defaults & state
   ========================================================= */
const DEFAULT_ACCENT = '#e5484d';
const ACCENTS = ['#e5484d', '#ff2d55', '#f76b15', '#ffb224', '#3dd68c', '#12a594', '#3e8ef7', '#8e4ec6', '#e93d82', '#ededef'];
const STATUS_COLORS = ['muted', 'accent', '#ededef', '#3dd68c', '#ffb224', '#3e8ef7', '#8e4ec6', '#e93d82'];
const DEFAULT_CATEGORIES = ['Movie', 'Serial', 'Anime'];
const DEFAULT_STATUSES = [
  { key: 'unwatched', name: 'Unwatched', icon: 'circle', color: 'muted' },
  { key: 'partial', name: 'Not fully watched', icon: 'circle-half', color: '#ededef' },
  { key: 'watching', name: 'Watching', icon: 'clock', color: 'accent' },
  { key: 'watched', name: 'Watched', icon: 'check', color: '#3dd68c' },
];
const DEFAULT_TAB_KEYS = ['watching', 'partial', 'unwatched', 'watched'];
const TAB_ICONS = ['bookmark', 'film', 'tv', 'star', 'flag', 'eye', 'heart', 'repeat', 'clock', 'circle'];
const TAB_TYPE_LABEL = { all: 'All items', favorites: 'Favorites', status: 'Status', category: 'Category' };
const SORTS = [
  ['az', 'Alphabet (A–Z)'],
  ['rating-desc', 'Rating: high to low'],
  ['rating-asc', 'Rating: low to high'],
  ['date', 'Date added'],
];

const S = {
  backend: null,
  user: null,
  categories: [],
  statuses: [],
  items: [],
  settings: {},
  tab: 'home',
  search: '',
  filters: {},
  filtersOpen: false,
  imgUrls: new Map(),
  lastLoad: 0,
};

const prefs = (() => {
  try { return JSON.parse(localStorage.getItem('wl-prefs')) || {}; } catch { return {}; }
})();
prefs.sidebar ??= innerWidth < 700 ? 'small' : 'normal';
prefs.filtersOpen ??= true;
const savePrefs = () => { try { localStorage.setItem('wl-prefs', JSON.stringify(prefs)); } catch { /* private mode */ } };

const root = $('#root');

/* =========================================================
   Lookups
   ========================================================= */
const catById = (id) => S.categories.find((c) => c.id === id);
const statusById = (id) => S.statuses.find((s) => s.id === id);
const statusByKey = (k) => S.statuses.find((s) => s.key === k);
const validColor = (c) => c === 'accent' || c === 'muted' || /^#[0-9a-f]{6}$/i.test(c || '');
function colorVar(c) {
  if (c === 'accent') return 'var(--accent)';
  if (c === 'muted' || !validColor(c)) return 'var(--muted)';
  return c;
}
const statusColor = (s) => (s ? colorVar(s.color) : 'var(--muted)');
const imgSrc = (item) => item.image_url || (item.image_path && S.imgUrls.get(item.image_path)) || null;

/* Tabs are stored in settings.tabs as [{ id, type, ref?, icon? }].
   type: 'all' (My Collection) | 'favorites' | 'status' (ref = status id) | 'category' (ref = category id) */
function defaultTabs() {
  return [
    { id: 'home', type: 'all' },
    ...DEFAULT_TAB_KEYS.map(statusByKey).filter(Boolean).map((s) => ({ id: `status:${s.id}`, type: 'status', ref: s.id })),
    { id: 'favorites', type: 'favorites' },
  ];
}

// Saved tabs, minus any whose status/category no longer exists. My Collection is always first.
function tabConfig() {
  const raw = Array.isArray(S.settings.tabs) && S.settings.tabs.length ? S.settings.tabs : defaultTabs();
  const ok = raw.filter((t) =>
    t.type === 'all' || t.type === 'favorites'
    || (t.type === 'status' && statusById(t.ref))
    || (t.type === 'category' && catById(t.ref)));
  const home = ok.find((t) => t.type === 'all') ?? { id: 'home', type: 'all' };
  return [home, ...ok.filter((t) => t !== home)];
}

function tabsList() {
  return tabConfig().map((t) => {
    if (t.type === 'all') return { ...t, label: 'My Collection', icon: 'home' };
    if (t.type === 'favorites') return { ...t, label: 'Favorites', icon: 'heart', color: 'var(--accent)' };
    if (t.type === 'status') {
      const s = statusById(t.ref);
      return { ...t, label: s.name, icon: s.icon, color: statusColor(s) };
    }
    return { ...t, label: catById(t.ref).name, icon: t.icon || 'bookmark' };
  });
}
const tabById = (id) => tabsList().find((t) => t.id === id);
const tabType = (id) => tabById(id)?.type;

function baseItems(tab) {
  const t = typeof tab === 'string' ? tabById(tab) : tab;
  if (!t) return [];
  if (t.type === 'favorites') return S.items.filter((i) => i.favorite);
  if (t.type === 'status') return S.items.filter((i) => i.status_id === t.ref);
  if (t.type === 'category') return S.items.filter((i) => i.category_id === t.ref);
  return S.items;
}

async function saveTabs(tabs) {
  const clean = tabs.map(({ id, type, ref, icon }) => ({ id, type, ...(ref ? { ref } : {}), ...(icon ? { icon } : {}) }));
  S.settings = await S.backend.saveSettings({ tabs: clean });
}

// After deleting a status/category, drop its tab from the saved list too.
async function pruneTabs() {
  if (!Array.isArray(S.settings.tabs)) return;
  const valid = tabConfig();
  if (valid.length !== S.settings.tabs.length) await saveTabs(valid).catch(() => {});
}

/* =========================================================
   "Watch on" sites
   ========================================================= */
// Kept in settings.watch_links as { on, sites: [{ id, name, url, on }] }; the first enabled site is
// the button itself, the rest are in its menu. If the database doesn't have that column yet
// (supabase/005_watch_links.sql), they're kept on this device instead.
const WATCH_KEY = 'wl-watch-links';
// Until a list has been saved, the sites from the config (watchSites) are used.
const defaultSites = () => [].concat(CONFIG.watchSites ?? []).map((link, i) => {
  const { url } = parseLink(link);
  return url && { id: `default-${i}`, name: siteName(url).slice(0, 24), url, on: true };
}).filter(Boolean);
function watchLinks() {
  let w = S.settings.watch_links;
  if (!w) try { w = JSON.parse(localStorage.getItem(WATCH_KEY)); } catch { /* ignore */ }
  const sites = Array.isArray(w?.sites) ? w.sites.filter((x) => x?.id && x.name && parseLink(x.url).url) : defaultSites();
  return { on: w?.on !== false, sites };
}
const activeSites = () => { const w = watchLinks(); return w.on ? w.sites.filter((x) => x.on !== false) : []; };
async function saveWatchLinks(w) {
  try {
    S.settings = await S.backend.saveSettings({ watch_links: w });
    try { localStorage.removeItem(WATCH_KEY); } catch { /* fine */ }
  } catch (e) {
    if (e?.code !== 'PGRST204') throw e;
    localStorage.setItem(WATCH_KEY, JSON.stringify(w));
  }
}

/* =========================================================
   Accent color
   ========================================================= */
function applyAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) hex = DEFAULT_ACCENT;
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const st = document.documentElement.style;
  st.setProperty('--accent', hex);
  st.setProperty('--accent-rgb', `${r} ${g} ${b}`);
  st.setProperty('--on-accent', lum > 0.62 ? '#000' : '#fff');
  try { localStorage.setItem('wl-accent', hex); } catch { /* ignore */ }
}

/* =========================================================
   Data loading
   ========================================================= */
const normItem = (i) => ({ ...i, rating: i.rating == null ? null : Number(i.rating) });

async function loadData() {
  let data = await S.backend.loadAll();
  if (!data.settings) {
    // First run: create settings + default categories and statuses.
    let accent = DEFAULT_ACCENT;
    try { accent = localStorage.getItem('wl-accent') || DEFAULT_ACCENT; } catch { /* ignore */ }
    await S.backend.saveSettings({ accent });
    if (!data.categories.length) await S.backend.insert('categories', DEFAULT_CATEGORIES.map((name, position) => ({ name, position })));
    if (!data.statuses.length) await S.backend.insert('statuses', DEFAULT_STATUSES.map((s, position) => ({ ...s, position })));
    data = await S.backend.loadAll();
  }
  S.categories = data.categories.sort(byPos);
  S.statuses = data.statuses.sort(byPos);
  S.items = data.items.map(normItem).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  S.settings = data.settings || {};
  applyAccent(S.settings.accent);
  await resolveImages();
  S.lastLoad = Date.now();
}

// Your own photos are private, so they're shown through short-lived signed links (cached for a week).
async function resolveImages() {
  if (S.backend.mode !== 'supabase') return;
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem('wl-signed')) || {}; } catch { /* ignore */ }
  const now = Date.now();
  const need = [];
  for (const it of S.items) {
    if (!it.image_path) continue;
    const c = cache[it.image_path];
    if (c && c.exp > now + 864e5) S.imgUrls.set(it.image_path, c.url);
    else need.push(it.image_path);
  }
  if (need.length) {
    try {
      for (const r of await S.backend.signedUrls(need)) {
        if (!r.url) continue;
        S.imgUrls.set(r.path, r.url);
        cache[r.path] = { url: r.url, exp: now + 7 * 864e5 };
      }
    } catch (e) {
      console.warn('Could not load photos', e);
    }
  }
  const live = new Set(S.items.map((i) => i.image_path).filter(Boolean));
  for (const k of Object.keys(cache)) if (!live.has(k)) delete cache[k];
  try { localStorage.setItem('wl-signed', JSON.stringify(cache)); } catch { /* ignore */ }
}

function upsertItem(row) {
  const i = S.items.findIndex((x) => x.id === row.id);
  if (i >= 0) S.items[i] = normItem(row);
  else S.items.unshift(normItem(row));
}

/* =========================================================
   Boot & auth
   ========================================================= */
async function boot() {
  try { applyAccent(localStorage.getItem('wl-accent')); } catch { applyAccent(DEFAULT_ACCENT); }
  try {
    S.backend = await createBackend(CONFIG);
  } catch (e) {
    root.innerHTML = `<div class="auth"><div class="auth-card"><h1>Can't start</h1><p class="muted">${esc(errMsg(e))}</p><button class="btn primary block" onclick="location.reload()">Retry</button></div></div>`;
    return;
  }
  if (S.backend.mode === 'supabase') {
    S.backend.onAuthChange((event) => {
      if (event === 'SIGNED_OUT') {
        S.user = null;
        S.items = []; S.categories = []; S.statuses = [];
        cardCache.clear();
        renderAuth();
      }
    });
    const session = await S.backend.getSession();
    if (!session) return renderAuth(S.backend.urlError ? `That email link didn't work (${S.backend.urlError}). Request a new one.` : '');
    S.user = session.user;
  }
  await startApp();
  // Opened the link from a password email: let them choose the new password right away.
  if (S.backend.recovery) openPasswordModal({ afterLink: true });
}

async function startApp() {
  root.innerHTML = '<div class="boot"><div class="spinner"></div></div>';
  try {
    await loadData();
  } catch (e) {
    root.innerHTML = `<div class="auth"><div class="auth-card"><h1>Couldn't load your list</h1><p class="muted">${esc(errMsg(e))}</p><button class="btn primary block retry">Try again</button></div></div>`;
    $('.retry', root).onclick = startApp;
    return;
  }
  S.tab = isPage(prefs.tab) || tabById(prefs.tab) ? prefs.tab : 'home';
  S.filtersOpen = isWide() && prefs.filtersOpen;
  renderApp();
  lookForUpdate();
}

function friendlyAuthError(ex) {
  const m = ex?.message || '';
  if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(m)) return 'This email is not confirmed yet.';
  if (/expired|otp|token/i.test(m)) return 'That code is wrong or expired. Try again or send a new one.';
  if (/rate limit|too many|security purposes/i.test(m)) return 'Too many attempts. Wait a little and try again.';
  if (/should be different/i.test(m)) return 'The new password must be different from the old one.';
  if (/weak|at least/i.test(m)) return m;
  return errMsg(ex);
}

function renderAuth(message = '') {
  let lastEmail = '';
  try { lastEmail = localStorage.getItem('wl-email') || ''; } catch { /* ignore */ }
  root.innerHTML = `
    <div class="auth"><div class="auth-card">
      <div class="auth-logo">${LOGO}</div>
      <h1>Watchlist</h1>
      <form class="auth-form" id="auth-login">
        <p class="muted">Sign in to your watchlist.</p>
        <input class="inp" type="email" name="email" placeholder="you@example.com" autocomplete="email" required value="${esc(lastEmail)}" aria-label="Email">
        <input class="inp" type="password" name="password" placeholder="Password" autocomplete="current-password" required aria-label="Password">
        <button class="btn primary block" type="submit">Sign in</button>
        <button class="link-btn forgot" type="button">Forgot password?</button>
      </form>
      <div class="reset-slot"></div>
      <p class="auth-err" role="alert">${esc(message)}</p>
    </div></div>`;
  const form = $('#auth-login'), err = $('.auth-err'), slot = $('.reset-slot');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    btn.classList.add('loading');
    try {
      const email = form.email.value.trim();
      const session = await S.backend.signIn(email, form.password.value);
      try { localStorage.setItem('wl-email', email); } catch { /* ignore */ }
      S.user = session.user;
      await startApp();
    } catch (ex) {
      err.textContent = friendlyAuthError(ex);
      btn.disabled = false;
      btn.classList.remove('loading');
    }
  });
  $('.forgot', form).onclick = () => {
    form.hidden = true;
    err.textContent = '';
    slot.replaceChildren(passwordFlow({
      email: form.email.value.trim(),
      onDone: async () => { toast('Password changed'); await startApp(); },
      onCancel: () => { slot.replaceChildren(); form.hidden = false; },
    }));
  };
}

// Password reset in two steps: (1) email a code, (2) enter that code + the new password.
// With needCode=false (after opening the email's link) it only asks for the new password.
function passwordFlow({ email = '', lockEmail = false, startAt = 'send', needCode = true, onDone, onCancel }) {
  const box = el(`
    <div class="pw-flow">
      <form class="auth-form pw-send" ${startAt === 'send' ? '' : 'hidden'}>
        <p class="muted">${lockEmail ? `We'll email a confirmation code to <b class="hl">${esc(email)}</b>.` : "Enter your email and we'll send you a confirmation code."}</p>
        ${lockEmail ? '' : `<input class="inp" type="email" name="email" placeholder="you@example.com" autocomplete="email" required value="${esc(email)}" aria-label="Email">`}
        <button class="btn primary block" type="submit">Send code</button>
        ${onCancel ? '<button class="link-btn cancel" type="button">Cancel</button>' : ''}
      </form>
      <form class="auth-form pw-set" ${startAt === 'set' ? '' : 'hidden'}>
        ${needCode ? `
          <p class="muted">Enter the code sent to <b class="hl em">${esc(email)}</b>. If the email has a link instead, open it on this device.</p>
          <input class="inp code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="Code" required aria-label="Code">`
        : '<p class="muted">Choose a new password.</p>'}
        <input class="inp" type="password" name="pw" autocomplete="new-password" placeholder="New password (8+ characters)" required aria-label="New password">
        <input class="inp" type="password" name="pw2" autocomplete="new-password" placeholder="Repeat new password" required aria-label="Repeat new password">
        <button class="btn primary block" type="submit">Save new password</button>
        ${needCode ? '<button class="link-btn resend" type="button">Send a new code</button>' : ''}
        ${onCancel ? '<button class="link-btn cancel" type="button">Cancel</button>' : ''}
      </form>
      <p class="auth-err" role="alert"></p>
    </div>`);
  const fSend = $('.pw-send', box), fSet = $('.pw-set', box), err = $('.auth-err', box);
  const busy = (form, on) => { const b = $('button[type=submit]', form); b.disabled = on; b.classList.toggle('loading', on); };
  let verified = !needCode;

  fSend.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!lockEmail) email = fSend.email.value.trim();
    err.textContent = '';
    busy(fSend, true);
    try {
      await S.backend.sendPasswordEmail(email);
      const em = $('.em', fSet);
      if (em) em.textContent = email;
      fSend.hidden = true;
      fSet.hidden = false;
      animate(fSet, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }]);
      if (finePointer()) fSet.code?.focus();
    } catch (ex) {
      err.textContent = friendlyAuthError(ex);
    } finally {
      busy(fSend, false);
    }
  });
  $('.resend', box)?.addEventListener('click', async () => {
    err.textContent = '';
    try {
      await S.backend.sendPasswordEmail(email);
      toast('New email sent');
    } catch (ex) {
      err.textContent = friendlyAuthError(ex);
    }
  });
  $$('.cancel', box).forEach((b) => (b.onclick = () => onCancel()));
  fSet.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const pw = fSet.pw.value;
    if (pw.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
    if (pw !== fSet.pw2.value) { err.textContent = "The passwords don't match."; return; }
    busy(fSet, true);
    try {
      if (!verified) {
        const session = await S.backend.verifyPasswordCode(email, fSet.code.value.replace(/\s/g, ''));
        S.user = session.user;
        verified = true;
        fSet.code.disabled = true;
      }
      await S.backend.setPassword(pw);
      onDone();
    } catch (ex) {
      err.textContent = friendlyAuthError(ex);
      busy(fSet, false);
    }
  });
  return box;
}

// "Change password" from Settings, or right after opening the link in a password email.
function openPasswordModal({ afterLink = false } = {}) {
  const panel = el(`<div class="confirm pw-modal" role="dialog" aria-modal="true" aria-label="Change password"><h2>${afterLink ? 'Set a new password' : 'Change password'}</h2></div>`);
  let m;
  panel.appendChild(passwordFlow({
    email: S.user?.email || '',
    lockEmail: true,
    startAt: afterLink ? 'set' : 'send',
    needCode: !afterLink,
    onDone: () => { m.close(); toast('Password changed'); },
    onCancel: () => m.close(),
  }));
  m = openModal(panel);
}

/* =========================================================
   App shell
   ========================================================= */
function renderApp() {
  root.innerHTML = `
    <div class="app" data-sidebar="${prefs.sidebar}" data-filters="closed">
      <aside class="sidebar" aria-label="Navigation"></aside>
      <main class="main"><div class="main-inner"></div></main>
      <aside class="filters" aria-label="Filters"></aside>
      <div class="filters-scrim"></div>
      <div class="sb-resizer" role="separator" aria-orientation="vertical" aria-label="Drag to resize sidebar" title="Drag to resize · click to toggle" tabindex="0"></div>
    </div>`;
  $('.filters-scrim').onclick = () => toggleFilters(false);
  wireResizer();
  renderSidebar();
  renderMain();
}

// Drag the sidebar's right border to collapse/expand it. It snaps to the nearer size on release; a plain click toggles.
function wireResizer() {
  const handle = $('.sb-resizer'), app = $('.app');
  const SMALL = 68, NORMAL = 228, MID = (SMALL + NORMAL) / 2;
  let startX = 0, startW = 0, moved = false, active = false;
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    startX = e.clientX;
    startW = $('.sidebar').getBoundingClientRect().width;
    moved = false;
    active = true;
    app.classList.add('resizing');
  });
  handle.addEventListener('pointermove', (e) => {
    if (!active) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 3) moved = true;
    if (!moved) return;
    const w = Math.max(SMALL, Math.min(NORMAL + 32, startW + dx));
    app.style.setProperty('--sbw', `${w}px`);
    app.dataset.sidebar = w < MID ? 'small' : 'normal';
  });
  const end = () => {
    if (!active) return;
    active = false;
    app.classList.remove('resizing');
    app.style.removeProperty('--sbw');
    setSidebar(moved ? app.dataset.sidebar : prefs.sidebar === 'small' ? 'normal' : 'small');
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') setSidebar('small');
    else if (e.key === 'ArrowRight') setSidebar('normal');
    else if (e.key === 'Enter' || e.key === ' ') setSidebar(prefs.sidebar === 'small' ? 'normal' : 'small');
    else return;
    e.preventDefault();
  });
}

function renderSidebar() {
  const sb = $('.sidebar');
  if (!sb) return;
  const small = prefs.sidebar === 'small';
  const tabBtn = (t) => `
    <button class="tab" type="button" data-tab="${t.id}" title="${esc(t.label)}" ${S.tab === t.id ? 'aria-current="page"' : ''}>
      <span class="tab-ico" ${t.color ? `style="color:${t.color}"` : ''}>${icon(t.icon, { size: 20 })}</span>
      <span class="label">${esc(t.label)}</span>
      <span class="count">${baseItems(t).length}</span>
    </button>`;
  sb.innerHTML = `
    <button class="add-btn" type="button" title="Add">${icon('plus', { size: 20 })}<span class="label">Add</span></button>
    <nav class="tabs">${tabsList().map(tabBtn).join('')}</nav>
    <div class="sb-spacer"></div>
    <button class="tab" type="button" data-tab="recs" title="Recommendations" ${S.tab === 'recs' ? 'aria-current="page"' : ''}>
      <span class="tab-ico">${icon('sparkle', { size: 20 })}</span><span class="label">Recommendations</span>
    </button>
    <button class="tab" type="button" data-tab="stats" title="Statistics" ${S.tab === 'stats' ? 'aria-current="page"' : ''}>
      <span class="tab-ico">${icon('chart', { size: 20 })}</span><span class="label">Statistics</span>
    </button>
    <button class="tab" type="button" data-tab="settings" title="${updateUnseen() ? 'Settings: update available' : 'Settings'}" ${S.tab === 'settings' ? 'aria-current="page"' : ''}>
      <span class="tab-ico ${updateUnseen() ? 'has-dot' : ''}">${icon('gear', { size: 20 })}</span><span class="label">Settings</span>
    </button>
    <button class="tab collapse-btn" type="button" title="${small ? 'Show names' : 'Icons only'}" aria-label="${small ? 'Expand sidebar' : 'Collapse sidebar'}">
      <span class="tab-ico">${icon(small ? 'chevrons-right' : 'chevrons-left', { size: 20 })}</span><span class="label">Collapse</span>
    </button>`;
  $('.add-btn', sb).onclick = () => openForm();
  $$('[data-tab]', sb).forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  $('.collapse-btn', sb).onclick = () => setSidebar(small ? 'normal' : 'small');
}

function setSidebar(size) {
  prefs.sidebar = size;
  savePrefs();
  $('.app').dataset.sidebar = size;
  renderSidebar();
  $$('.seg [data-v]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === size));
}

function setTab(id) {
  if (S.tab === id) return;
  S.tab = id;
  prefs.tab = id;
  savePrefs();
  renderSidebar();
  renderMain();
  $('.main').scrollTop = 0;
  const head = $('.main-head') || $('.recs-hero');
  if (head) animate(head, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], 220);
}

function renderMain() {
  const inner = $('.main-inner');
  const app = $('.app');
  // Leaving Recommendations stops whatever it was still loading.
  recRun?.io?.disconnect();
  recRun = null;
  if (isPage()) {
    app.dataset.filters = 'closed';
    $('.filters').innerHTML = '';
    if (S.tab === 'stats') { renderStats(); ensureAllPeople(); }
    else if (S.tab === 'recs') renderRecs();
    else renderSettings();
    return;
  }
  let t = tabsList().find((x) => x.id === S.tab);
  if (!t) { S.tab = 'home'; t = tabsList()[0]; }
  app.dataset.filters = S.filtersOpen ? 'open' : 'closed';
  inner.innerHTML = `
    ${S.backend.mode === 'local' ? `<div class="preview-banner">Local mode: your list is saved only in this browser. Use Settings → Export backup now and then.</div>` : ''}
    <header class="main-head">
      <h1>${esc(t.label)}</h1><span class="head-count"></span>
      ${S.tab === 'home' ? `<label class="search">${icon('search', { size: 18 })}<input class="inp" type="search" placeholder="Search by name" value="${esc(S.search)}" enterkeyhint="search" autocomplete="off" aria-label="Search by name"></label>` : ''}
      <button class="icon-btn filter-btn" type="button" aria-label="Filters" aria-expanded="${S.filtersOpen}">${icon('filter')}<span class="badge" hidden></span></button>
    </header>
    <div class="grid"></div>
    <div class="empty" hidden></div>`;
  const search = $('.search input', inner);
  if (search) search.addEventListener('input', () => { S.search = search.value; updateGrid(); });
  $('.filter-btn', inner).onclick = () => toggleFilters(!S.filtersOpen);
  renderFilters();
  updateGrid();
}

function toggleFilters(open) {
  S.filtersOpen = open;
  if (isWide()) { prefs.filtersOpen = open; savePrefs(); }
  const app = $('.app');
  if (app && !isPage()) app.dataset.filters = open ? 'open' : 'closed';
  $('.filter-btn')?.setAttribute('aria-expanded', open);
}

/* =========================================================
   Filtering
   ========================================================= */
// Settings and Statistics are pages of their own: no grid, no filters panel.
const isPage = (tab = S.tab) => tab === 'settings' || tab === 'stats' || tab === 'recs';
const defaultFilters = () => ({ categories: [], statuses: [], min: 0, max: 10, desc: '', note: '', director: '', actors: '', sort: 'date' });
const curFilters = () => (S.filters[S.tab] ??= defaultFilters());
const words = (s) => norm(s).split(/[\s,]+/).filter(Boolean);
// Director / Actors filters: comma-separated names; each one must match someone (any part of the name).
const nameTerms = (s) => String(s ?? '').split(',').map((t) => norm(t.trim())).filter(Boolean);
const isLead = (p) => Boolean(p.lead ?? (p.role === 'Director' || p.role === 'Creator'));
const peopleOf = (item, lead) => {
  const ref = tmdbRef(item);
  const people = (ref && cachedPeople(ref)) || [];
  return people.filter((p) => isLead(p) === lead).map((p) => norm(p.name));
};
const initials = (name) => String(name).split(/\s+/).map((w) => w[0] || '').slice(0, 2).join('');

// Everyone in your titles for one filter (directors/creators, or actors), with how many of
// your titles each appears in. Feeds the name suggestions.
function peoplePool(lead) {
  const pool = new Map(), titles = new Set();
  for (const item of S.items) {
    const ref = tmdbRef(item);
    if (!ref || titles.has(`${ref.type}/${ref.id}`)) continue;
    titles.add(`${ref.type}/${ref.id}`);
    for (const p of cachedPeople(ref) || []) {
      if (isLead(p) !== lead) continue;
      const e = pool.get(p.id) ?? { name: p.name, photo: p.photo, count: 0 };
      e.count++;
      pool.set(p.id, e);
    }
  }
  return [...pool.values()];
}

// Name suggestions under the Director / Actors filters: matches for the name you're typing
// (the part after the last comma), best first. Arrow keys move, Enter picks, Escape closes.
const suggestRenders = new Set();
function wireNameSuggest(inp, lead) {
  const wrap = el('<div class="ac-wrap"></div>');
  inp.replaceWith(wrap);
  wrap.appendChild(inp);
  const ac = el('<div class="ac ac-people" role="listbox" hidden></div>');
  wrap.appendChild(ac);
  inp.setAttribute('role', 'combobox');
  inp.setAttribute('aria-autocomplete', 'list');
  inp.setAttribute('aria-expanded', 'false');
  let list = [], idx = -1, quiet = false;
  const term = () => norm(inp.value.split(',').at(-1).trim());
  const hide = () => { ac.hidden = true; idx = -1; inp.setAttribute('aria-expanded', 'false'); };
  const paintActive = () => $$('.ac-item', ac).forEach((b, i) => b.classList.toggle('active', i === idx));
  const render = () => {
    if (!inp.isConnected) return suggestRenders.delete(render);
    const t = term();
    if (!t || document.activeElement !== inp) return hide();
    const picked = new Set(nameTerms(inp.value).slice(0, -1));
    const wordStart = (n) => n.split(/\s+/).some((w) => w.startsWith(t));
    list = peoplePool(lead)
      .map((p) => ({ ...p, n: norm(p.name) }))
      .filter((p) => p.n.includes(t) && !picked.has(p.n))
      .sort((a, b) => wordStart(b.n) - wordStart(a.n) || b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 6);
    if (!list.length) {
      if (!S.peopleLeft) return hide();
      ac.innerHTML = '<div class="ac-note">Getting cast from TMDB…</div>';
    } else {
      ac.innerHTML = list.map((p, i) => `
        <button type="button" class="ac-item" role="option" data-i="${i}">
          ${p.photo ? `<img src="${esc(posterUrl(p.photo, 'w92'))}" alt="" loading="lazy">` : `<span class="ac-thumb">${esc(initials(p.name))}</span>`}
          <span style="min-width:0"><div class="ac-title">${esc(p.name)}</div><div class="ac-sub">${plural(p.count, 'title')} in your list</div></span>
        </button>`).join('');
    }
    idx = -1;
    ac.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
  };
  const pick = (p) => {
    const parts = inp.value.split(',');
    parts[parts.length - 1] = `${parts.length > 1 ? ' ' : ''}${p.name}`;
    // Actors: leave a comma so you can go straight on to the next name.
    inp.value = parts.join(',') + (lead ? '' : ', ');
    quiet = true;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    quiet = false;
    hide();
  };
  suggestRenders.add(render);
  inp.addEventListener('input', () => { if (!quiet) render(); });
  inp.addEventListener('focus', () => { ensureAllPeople(); render(); });
  inp.addEventListener('blur', hide);
  ac.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the field while clicking
  ac.addEventListener('click', (e) => { const b = e.target.closest('.ac-item'); if (b) pick(list[Number(b.dataset.i)]); });
  inp.addEventListener('keydown', (e) => {
    if (ac.hidden || !list.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (e.key === 'ArrowDown') idx = idx + 1 >= list.length ? 0 : idx + 1;
      else idx = idx <= 0 ? list.length - 1 : idx - 1;
      paintActive();
    } else if (e.key === 'Enter') {
      // Nothing highlighted: Enter takes the best match.
      e.preventDefault();
      pick(list[Math.max(idx, 0)]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      hide();
    }
  });
}
const matchesPeople = (item, terms, lead) => {
  const names = peopleOf(item, lead);
  return terms.every((t) => names.some((n) => n.includes(t)));
};

// The Director and Actors filters need the people of every title, not only the ones you've
// opened. The first time either is used, they're fetched from TMDB in the background
// (8 at a time) and kept on this device; the grid fills in as they arrive.
let peopleJob = null;
function ensureAllPeople() {
  if (peopleJob || !hasTmdb()) return peopleJob;
  const seen = new Set();
  const todo = S.items.map(tmdbRef).filter((r) => {
    if (!r || (cachedPeople(r) !== undefined && cachedMeta(r) !== undefined)) return false;
    const k = `${r.type}/${r.id}`;
    return !seen.has(k) && seen.add(k);
  });
  if (!todo.length) return null;
  let next = 0, timer = null;
  S.peopleLeft = todo.length;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (S.tab === 'stats') renderStats();
      else { updateGrid(); paintPeopleHint(); suggestRenders.forEach((r) => r()); }
    }, 150);
  };
  const worker = async () => {
    while (next < todo.length) {
      try { await fetchAllDetails(todo[next++]); } catch { /* skip this title */ }
      S.peopleLeft--;
      refresh();
    }
  };
  paintPeopleHint();
  peopleJob = Promise.all(Array.from({ length: 8 }, worker)).finally(() => { peopleJob = null; S.peopleLeft = 0; refresh(); });
  return peopleJob;
}
function paintPeopleHint() {
  $$('.people-hint').forEach((h) => {
    h.hidden = !S.peopleLeft || !h.closest('.fgroup')?.querySelector('[data-k]')?.value.trim();
    h.textContent = `Getting cast from TMDB for ${plural(S.peopleLeft, 'title')}…`;
  });
}

function activeFilterCount(f, tab) {
  let n = 0;
  if (f.categories.length && tabType(tab) !== 'category') n++;
  if (f.statuses.length && tabType(tab) !== 'status') n++;
  if (f.min > 0 || f.max < 10) n++;
  if (f.desc.trim()) n++;
  if (f.note.trim()) n++;
  if (nameTerms(f.director).length) n++;
  if (nameTerms(f.actors).length) n++;
  return n;
}

function visibleItems(tab) {
  const f = S.filters[tab] ?? defaultFilters();
  let list = [...baseItems(tab)];
  if (tab === 'home' && S.search.trim()) {
    const q = norm(S.search.trim());
    list = list.filter((i) => norm(i.title).includes(q));
  }
  if (f.categories.length && tabType(tab) !== 'category') list = list.filter((i) => f.categories.includes(i.category_id ?? 'none'));
  if (f.statuses.length && tabType(tab) !== 'status') list = list.filter((i) => f.statuses.includes(i.status_id));
  if (f.min > 0 || f.max < 10) list = list.filter((i) => i.rating != null && i.rating >= f.min && i.rating <= f.max);
  const dw = words(f.desc), nw = words(f.note);
  if (dw.length) list = list.filter((i) => { const d = norm(i.description); return dw.every((w) => d.includes(w)); });
  if (nw.length) list = list.filter((i) => { const d = norm(i.note); return nw.every((w) => d.includes(w)); });
  const dt = nameTerms(f.director), at = nameTerms(f.actors);
  if (dt.length) list = list.filter((i) => matchesPeople(i, dt, true));
  if (at.length) list = list.filter((i) => matchesPeople(i, at, false));
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
  if (f.sort === 'az') list.sort(byTitle);
  else if (f.sort === 'rating-desc') list.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byTitle(a, b));
  else if (f.sort === 'rating-asc') list.sort((a, b) => (a.rating ?? 99) - (b.rating ?? 99) || byTitle(a, b));
  else list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return list;
}

function renderFilters() {
  const panel = $('.filters');
  if (!panel || isPage()) return;
  const f = curFilters();
  const showStatus = tabType(S.tab) !== 'status';
  const showCategory = tabType(S.tab) !== 'category';
  const pill = (id, label, on) => `<button type="button" class="pill pill-btn" data-id="${esc(id)}" aria-pressed="${on}">${label}</button>`;
  panel.innerHTML = `
    <div class="filters-inner">
      <div class="filters-head">
        <h2>Filters</h2>
        <button type="button" class="link-btn reset">Reset</button>
        <button type="button" class="icon-btn close-f" aria-label="Close filters">${icon('x', { size: 18 })}</button>
      </div>
      ${showCategory ? `<section class="fgroup"><h3>Category</h3>
        <div class="pills" data-group="categories">
          ${S.categories.map((c) => pill(c.id, esc(c.name), f.categories.includes(c.id))).join('')}
          ${pill('none', 'No category', f.categories.includes('none'))}
        </div>
      </section>` : ''}
      ${showStatus ? `<section class="fgroup"><h3>Status</h3>
        <div class="pills" data-group="statuses">
          ${S.statuses.map((s) => pill(s.id, `<span class="pi" style="--sc:${statusColor(s)}">${icon(s.icon, { size: 14 })}</span>${esc(s.name)}`, f.statuses.includes(s.id))).join('')}
        </div></section>` : ''}
      <section class="fgroup"><h3>Rating <span class="fval rate-val"></span></h3>
        <div class="dual">
          <div class="dual-track"><div class="dual-fill"></div></div>
          <input type="range" class="lo" min="0" max="10" step="0.5" value="${f.min}" aria-label="Minimum rating">
          <input type="range" class="hi" min="0" max="10" step="0.5" value="${f.max}" aria-label="Maximum rating">
        </div>
        <div class="dual-scale"><span>0</span><span>5</span><span>10</span></div>
        <p class="hint">Narrowing the range hides unrated items.</p>
      </section>
      <section class="fgroup"><h3>Description keywords</h3>
        <input class="inp" data-k="desc" value="${esc(f.desc)}" placeholder="e.g. space, crime" autocomplete="off" aria-label="Description keywords">
      </section>
      <section class="fgroup"><h3>Note keywords</h3>
        <input class="inp" data-k="note" value="${esc(f.note)}" placeholder="Words in your notes" autocomplete="off" aria-label="Note keywords">
      </section>
      <section class="fgroup"><h3>Director</h3>
        <input class="inp" data-k="director" value="${esc(f.director)}" placeholder="e.g. Nolan" autocomplete="off" aria-label="Director">
        <p class="hint people-hint" hidden></p>
      </section>
      <section class="fgroup"><h3>Actors</h3>
        <input class="inp" data-k="actors" value="${esc(f.actors)}" placeholder="e.g. Pitt, Norton" autocomplete="off" aria-label="Actors">
        <p class="hint">Separate several names with commas.</p>
        <p class="hint people-hint" hidden></p>
      </section>
      <section class="fgroup"><h3>Sort by</h3>
        <div class="sort-list">
          ${SORTS.map(([v, l]) => `<button type="button" class="sort-opt" data-v="${v}" aria-pressed="${f.sort === v}">${l}${icon('check', { size: 16 })}</button>`).join('')}
        </div>
      </section>
    </div>`;

  $('.close-f', panel).onclick = () => toggleFilters(false);
  $('.reset', panel).onclick = () => { S.filters[S.tab] = defaultFilters(); renderFilters(); updateGrid(); };
  $$('[data-group]', panel).forEach((group) => {
    group.addEventListener('click', (e) => {
      const b = e.target.closest('.pill-btn');
      if (!b) return;
      const arr = f[group.dataset.group];
      const i = arr.indexOf(b.dataset.id);
      if (i >= 0) arr.splice(i, 1); else arr.push(b.dataset.id);
      b.setAttribute('aria-pressed', i < 0);
      filtersChanged();
    });
  });
  const dual = $('.dual', panel), lo = $('.lo', panel), hi = $('.hi', panel);
  const paintRange = () => {
    dual.style.setProperty('--a', f.min * 10);
    dual.style.setProperty('--b', f.max * 10);
    $('.rate-val', panel).textContent = f.min === 0 && f.max === 10 ? 'Any' : `${fmtRating(f.min)} – ${fmtRating(f.max)}`;
  };
  lo.addEventListener('input', () => { f.min = Math.min(Number(lo.value), f.max); lo.value = f.min; paintRange(); filtersChanged(); });
  hi.addEventListener('input', () => { f.max = Math.max(Number(hi.value), f.min); hi.value = f.max; paintRange(); filtersChanged(); });
  paintRange();
  $$('[data-k]', panel).forEach((inp) => inp.addEventListener('input', () => {
    f[inp.dataset.k] = inp.value;
    if ((inp.dataset.k === 'director' || inp.dataset.k === 'actors') && inp.value.trim()) ensureAllPeople();
    filtersChanged();
  }));
  wireNameSuggest($('[data-k="director"]', panel), true);
  wireNameSuggest($('[data-k="actors"]', panel), false);
  paintPeopleHint();
  $$('.sort-opt', panel).forEach((b) => (b.onclick = () => {
    f.sort = b.dataset.v;
    $$('.sort-opt', panel).forEach((x) => x.setAttribute('aria-pressed', x === b));
    filtersChanged();
  }));
  updateFilterBadge();
}

function filtersChanged() {
  updateGrid();
  updateFilterBadge();
}

function updateFilterBadge() {
  const n = activeFilterCount(curFilters(), S.tab);
  const badge = $('.filter-btn .badge');
  if (badge) { badge.hidden = !n; badge.textContent = n; }
  const reset = $('.filters .reset');
  if (reset) reset.disabled = !n && curFilters().sort === 'date';
}

/* =========================================================
   Where to continue a show (season and episode)
   ========================================================= */
// next_season / next_episode: the episode to start from next time. Shows (not movies) have
// a tracker while their status is Watching or Not fully watched.
const TRACKED = ['watching', 'partial'];
const MAX_EPISODE = 9999;
// Settings → Episode counter, on unless turned off. If the database doesn't have the column yet
// (supabase/007_episode_tracker.sql), it's kept on this device instead.
const TRACKER_KEY = 'wl-episode-tracker';
function trackerOn() {
  if (S.settings.episode_tracker != null) return S.settings.episode_tracker;
  try { return localStorage.getItem(TRACKER_KEY) !== 'off'; } catch { return true; }
}
async function saveTracker(on) {
  try {
    S.settings = await S.backend.saveSettings({ episode_tracker: on });
    try { localStorage.removeItem(TRACKER_KEY); } catch { /* fine */ }
  } catch (e) {
    if (e?.code !== 'PGRST204') throw e;
    localStorage.setItem(TRACKER_KEY, on ? 'on' : 'off');
  }
}
function isTracked(item) {
  if (!trackerOn()) return false;
  if (!TRACKED.includes(statusById(item.status_id)?.key)) return false;
  const ref = tmdbRef(item);
  return ref ? ref.type === 'tv' : catKind(catById(item.category_id)?.name ?? '') !== 'movie';
}
const posOf = (item) => (item?.next_season && item.next_episode ? { season: item.next_season, episode: item.next_episode } : null);
const fmtPos = (p) => `S${p.season} · E${p.episode}`;

// The bar under a card: the position itself, and +1 for the next episode. Both open the window
// where the change is confirmed.
function trackBar(id) {
  const box = el(`
    <div class="track" data-track="${id}">
      <button type="button" class="track-main"><span class="track-cap">Continue from</span><span class="track-pos"></span></button>
      <button type="button" class="track-next" aria-label="Next episode" title="Next episode">+1</button>
    </div>`);
  $('.track-main', box).onclick = () => openProgress(id);
  $('.track-next', box).onclick = () => openProgress(id, { next: true });
  paintTrack(box);
  return box;
}

function paintTrack(box) {
  const pos = posOf(S.items.find((i) => i.id === box.dataset.track));
  box.classList.toggle('unset', !pos);
  $('.track-pos', box).textContent = pos ? fmtPos(pos) : 'Set episode';
  $('.track-main', box).title = pos ? `Season ${pos.season}, episode ${pos.episode}. Click to change` : 'Set the season and episode to continue from';
  $('.track-next', box).hidden = !pos;
}

function openProgress(id, { next = false } = {}) {
  const item = S.items.find((i) => i.id === id);
  if (!item) return;
  const old = posOf(item);
  const p = old ? { ...old } : { season: 1, episode: 1 };
  if (next) p.episode = Math.min(MAX_EPISODE, p.episode + 1);
  const stepper = (key, label) => `
    <div class="step" data-key="${key}">
      <label for="p-${key}">${label}</label>
      <div class="step-row">
        <button type="button" class="step-btn" data-by="-1" aria-label="Previous ${key}">−</button>
        <input id="p-${key}" class="step-inp" inputmode="numeric" autocomplete="off" maxlength="4">
        <button type="button" class="step-btn" data-by="1" aria-label="Next ${key}">+</button>
      </div>
    </div>`;
  const panel = el(`
    <form class="confirm progress" role="dialog" aria-modal="true" aria-label="Continue from" novalidate>
      <h2>Continue from</h2>
      <p class="muted">${esc(item.title)}</p>
      <div class="steps">${stepper('season', 'Season')}${stepper('episode', 'Episode')}</div>
      <p class="step-hint" hidden></p>
      <p class="step-change" aria-live="polite"></p>
      <div class="btn-row end">
        <button type="button" class="btn ghost no">Cancel</button>
        <button type="submit" class="btn primary yes" data-autofocus>Confirm</button>
      </div>
    </form>`);
  const yes = $('.yes', panel), hint = $('.step-hint', panel);
  let seasons = new Map(), touched = false, saving = false;

  // `typing`: the field being typed in, which is left as it is.
  const paint = (typing = null) => {
    for (const key of ['season', 'episode']) {
      const step = $(`[data-key="${key}"]`, panel), inp = $('input', step);
      if (inp !== typing) inp.value = p[key] || '';
      $('[data-by="-1"]', step).disabled = p[key] <= 1;
      $('[data-by="1"]', step).disabled = p[key] >= MAX_EPISODE;
    }
    const valid = p.season >= 1 && p.episode >= 1;
    const changed = !old || old.season !== p.season || old.episode !== p.episode;
    const total = seasons.get(p.season);
    hint.hidden = !total;
    hint.textContent = total ? `Season ${p.season} has ${plural(total, 'episode')}` : '';
    hint.classList.toggle('over', p.episode > total);
    $('.step-change', panel).innerHTML = !valid ? 'Enter a season and an episode'
      : old && changed ? `${fmtPos(old)} <span class="dim">→</span> <b>${fmtPos(p)}</b>` : `<b>${fmtPos(p)}</b>`;
    yes.disabled = saving || !valid || !changed;
  };
  const set = (key, value, typing) => {
    touched = true;
    p[key] = Math.max(0, Math.min(MAX_EPISODE, value));
    // Another season starts from its first episode; coming back restores where you were.
    if (key === 'season') p.episode = old?.season === p.season ? old.episode : 1;
    paint(typing);
  };
  $$('.step', panel).forEach((step) => {
    const { key } = step.dataset, inp = $('input', step);
    $$('.step-btn', step).forEach((b) => (b.onclick = () => set(key, p[key] + Number(b.dataset.by))));
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '');
      set(key, Number(inp.value), inp);
    });
    inp.addEventListener('blur', () => paint());
  });
  paint();

  const m = openModal(panel);
  $('.no', panel).onclick = () => m.close();
  panel.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (yes.disabled) return;
    saving = true;
    yes.disabled = true;
    yes.classList.add('loading');
    try {
      upsertItem(await S.backend.update('items', id, { next_season: p.season, next_episode: p.episode }));
      $$('.track').filter((t) => t.dataset.track === id).forEach(paintTrack);
      m.close();
      toast(`Continue from ${fmtPos(p)}`);
    } catch (err) {
      toast(err?.code === 'PGRST204' ? 'Your database needs an update first: run supabase/006_progress.sql' : errMsg(err), 'error');
      saving = false;
      yes.classList.remove('loading');
      paint();
    }
  });

  // TMDB knows how long each season is: past the last episode, +1 moves on to the next season.
  const ref = tmdbRef(item);
  if (ref?.type === 'tv' && hasTmdb()) {
    fetchSeasons(ref.id).then((map) => {
      if (!panel.isConnected || saving) return;
      seasons = map;
      if (next && !touched && old.episode === map.get(old.season) && map.has(old.season + 1)) {
        p.season = old.season + 1;
        p.episode = 1;
      }
      paint(panel.contains(document.activeElement) && document.activeElement.matches('input') ? document.activeElement : null);
    }).catch(() => {});
  }
}

/* =========================================================
   Cards grid (keyed, with smooth reordering)
   ========================================================= */
const cardCache = new Map(); // id -> { el, sig }

function cardSig(item) {
  const c = catById(item.category_id), s = statusById(item.status_id);
  return JSON.stringify([item.title, imgSrc(item), c?.name, s?.name, s?.icon, s?.color, item.rating, item.favorite, isTracked(item)]);
}

function buildCard(item) {
  const cat = catById(item.category_id), st = statusById(item.status_id), src = imgSrc(item);
  const card = el(`
    <button class="card" type="button" data-id="${item.id}">
      <div class="card-media">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<div class="ph">${esc(initial(item.title))}</div>`}</div>
      ${item.favorite ? `<span class="fav-badge" title="Favorite">${icon('heart', { size: 14, fill: true })}</span>` : ''}
      <div class="card-body">
        <div class="card-title">${esc(item.title)}</div>
        <div class="card-meta">
          ${cat ? `<span class="pill">${esc(cat.name)}</span>` : ''}
          ${st ? `<span class="st" style="color:${statusColor(st)}" title="${esc(st.name)}">${icon(st.icon, { size: 14 })}<span class="st-name">${esc(st.name)}</span></span>` : ''}
          <span class="rate ${item.rating == null ? 'dim' : ''}">${icon('star', { size: 12, fill: true })}${fmtRating(item.rating)}/10</span>
        </div>
      </div>
    </button>`);
  const img = $('img', card);
  img?.addEventListener('error', () => img.replaceWith(el(`<div class="ph">${esc(initial(item.title))}</div>`)), { once: true });
  card.addEventListener('click', () => openDetail(item.id, card));
  if (!isTracked(item)) return card;
  const cell = el('<div class="cell"></div>');
  cell.append(card, trackBar(item.id));
  return cell;
}

function updateGrid() {
  const grid = $('.grid');
  if (!grid) return;
  const list = visibleItems(S.tab);
  // Only the Watching and Not fully watched tabs show the trackers under the cards.
  grid.classList.toggle('tracks', TRACKED.includes(statusById(tabById(S.tab)?.ref)?.key));

  // Remember where cards were, so moved cards can glide to their new spot.
  const first = new Map();
  for (const [id, c] of cardCache) if (c.el.parentNode === grid) first.set(id, c.el.getBoundingClientRect());

  const keep = new Set();
  list.forEach((item, idx) => {
    const sig = cardSig(item);
    let c = cardCache.get(item.id);
    if (!c || c.sig !== sig) {
      const fresh = buildCard(item);
      if (c?.el.parentNode === grid) c.el.replaceWith(fresh);
      c = { el: fresh, sig };
      cardCache.set(item.id, c);
    }
    const track = $('.track', c.el);
    if (track) paintTrack(track);
    keep.add(item.id);
    if (grid.children[idx] !== c.el) grid.insertBefore(c.el, grid.children[idx] || null);
  });
  for (const [id, c] of cardCache) {
    if (!keep.has(id) && c.el.parentNode === grid) c.el.remove();
    if (!S.items.some((i) => i.id === id)) cardCache.delete(id);
  }

  let n = 0;
  list.forEach((item) => {
    const node = cardCache.get(item.id).el;
    const before = first.get(item.id);
    if (before) {
      const after = node.getBoundingClientRect();
      const dx = before.left - after.left, dy = before.top - after.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) animate(node, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], 300);
    } else if (n < 40) {
      animate(node, [{ opacity: 0, transform: 'translateY(8px) scale(.98)' }, { opacity: 1, transform: 'none' }], 260, { delay: Math.min(n++ * 18, 260), fill: 'backwards' });
    }
  });

  $('.head-count').textContent = list.length;
  const empty = $('.empty');
  if (list.length) {
    empty.hidden = true;
  } else {
    empty.hidden = false;
    if (!S.items.length) {
      empty.innerHTML = `<div class="empty-ico">${icon('bookmark', { size: 26 })}</div><p>Your watchlist is empty.</p><button class="btn primary add-first" type="button">${icon('plus', { size: 18 })}Add something</button>`;
      $('.add-first', empty).onclick = () => openForm();
    } else if (!baseItems(S.tab).length) {
      empty.innerHTML = `<p>Nothing here yet.</p>`;
    } else {
      empty.innerHTML = `<p>No matches.</p><button class="btn ghost clear-f" type="button">Clear search and filters</button>`;
      $('.clear-f', empty).onclick = () => {
        S.filters[S.tab] = defaultFilters();
        S.search = '';
        const s = $('.search input');
        if (s) s.value = '';
        renderFilters();
        updateGrid();
      };
    }
  }
}

// Re-render everything that shows items/categories/statuses after a change.
function refreshAll() {
  renderSidebar();
  if (S.tab === 'settings') {
    renderTabList();
    renderCatList();
    renderStatusList();
  } else if (S.tab === 'stats') {
    renderStats();
  } else if (S.tab === 'recs') {
    pruneRecs();
  } else {
    if (!tabsList().some((t) => t.id === S.tab)) { S.tab = 'home'; renderMain(); return; }
    renderFilters();
    updateGrid();
  }
}

/* =========================================================
   Modals
   ========================================================= */
const modalStack = [];

function openModal(panel, { origin = null, onRequestClose = null, onClose = null, cls = '' } = {}) {
  const prevFocus = document.activeElement;
  const layer = el(`<div class="modal-layer ${cls}"><div class="scrim"></div></div>`);
  panel.classList.add('modal');
  if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
  layer.appendChild(panel);
  document.body.appendChild(layer);
  document.body.classList.add('has-modal');
  const scrim = layer.firstElementChild;

  const fromTransform = () => {
    if (!origin?.isConnected) return 'translateY(14px) scale(.97)';
    const a = origin.getBoundingClientRect(), b = panel.getBoundingClientRect();
    const s = Math.min(1, Math.max(0.2, a.width / b.width));
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    return `translate(${dx}px, ${dy}px) scale(${s})`;
  };
  animate(scrim, [{ opacity: 0 }, { opacity: 1 }], 220);
  animate(panel, [{ transform: fromTransform(), opacity: 0 }, { transform: 'none', opacity: 1 }], origin ? 340 : 240);

  let closed = false;
  const api = {
    panel,
    async close() {
      if (closed) return;
      closed = true;
      modalStack.splice(modalStack.indexOf(api), 1);
      layer.style.pointerEvents = 'none';
      animate(scrim, [{ opacity: 1 }, { opacity: 0 }], 200, { fill: 'forwards' });
      const a = animate(panel, [{ transform: 'none', opacity: 1 }, { transform: fromTransform(), opacity: 0 }], origin ? 260 : 180, { fill: 'forwards' });
      await a.finished.catch(() => {});
      layer.remove();
      if (!modalStack.length) document.body.classList.remove('has-modal');
      onClose?.();
      if (prevFocus?.isConnected) prevFocus.focus({ preventScroll: true });
    },
    request() {
      if (onRequestClose) onRequestClose(api.close);
      else api.close();
    },
  };
  scrim.addEventListener('click', () => api.request());
  modalStack.push(api);
  const auto = finePointer() ? $('[data-autofocus]', panel) : null;
  (auto || panel).focus({ preventScroll: true });
  return api;
}

function confirmDialog({ title, message = '', confirmLabel = 'Delete', danger = true, select = null }) {
  return new Promise((resolve) => {
    let result = false;
    const panel = el(`
      <div class="confirm" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        ${message ? `<p class="muted">${esc(message)}</p>` : ''}
        ${select ? `<label class="field"><span>${esc(select.label)}</span><select class="inp">${select.options.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select></label>` : ''}
        <div class="btn-row end">
          <button type="button" class="btn ghost no">Cancel</button>
          <button type="button" class="btn ${danger ? 'danger-solid' : 'primary'} yes">${esc(confirmLabel)}</button>
        </div>
      </div>`);
    const m = openModal(panel, { onClose: () => resolve(result) });
    $('.no', panel).onclick = () => m.close();
    $('.yes', panel).onclick = () => {
      result = select ? { value: $('select', panel).value } : true;
      m.close();
    };
    $('.yes', panel).focus();
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const top = modalStack.at(-1);
    if (top) { e.preventDefault(); top.request(); return; }
    if (S.filtersOpen && !isWide() && $('.app')) toggleFilters(false);
  }
  if (e.key === '/' && !modalStack.length && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) {
    const s = $('.search input');
    if (s) { e.preventDefault(); s.focus(); }
  }
});

function toast(msg, type = 'info') {
  const t = el(`<div class="toast ${type}" role="status">${esc(msg)}</div>`);
  $('#toasts').appendChild(t);
  animate(t, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 200);
  setTimeout(async () => {
    await animate(t, [{ opacity: 1 }, { opacity: 0 }], 220, { fill: 'forwards' }).finished.catch(() => {});
    t.remove();
  }, type === 'error' ? 4500 : 2000);
}

/* =========================================================
   Stars
   ========================================================= */
function starsHTML(value, size = 18) {
  let out = '';
  for (let i = 1; i <= 10; i++) {
    const p = value == null ? 0 : value >= i ? 100 : value >= i - 0.5 ? 50 : 0;
    out += `<span class="star" style="--p:${p}%;width:${size}px;height:${size}px">${icon('star', { size, fill: true, cls: 's-bg' })}${icon('star', { size, fill: true, cls: 's-fg' })}</span>`;
  }
  return out;
}

function starsInput(initialValue, onChange) {
  let value = initialValue;
  const size = innerWidth < 400 ? 23 : 26;
  const wrap = el(`
    <div class="stars-input">
      <div class="stars" role="slider" tabindex="0" aria-label="Rating" aria-valuemin="0" aria-valuemax="10">${starsHTML(value, size)}</div>
      <span class="stars-val"></span>
      <button type="button" class="link-btn clear-r">Clear</button>
    </div>`);
  const stars = $('.stars', wrap), valEl = $('.stars-val', wrap), clearBtn = $('.clear-r', wrap);
  const starEls = $$('.star', stars);
  const paint = (v) => starEls.forEach((s, i) => s.style.setProperty('--p', v == null ? '0%' : v >= i + 1 ? '100%' : v >= i + 0.5 ? '50%' : '0%'));
  const label = () => {
    valEl.innerHTML = value == null ? '<span class="dim">-/10</span>' : `${fmtRating(value)}<span class="dim">/10</span>`;
    clearBtn.hidden = value == null;
    stars.setAttribute('aria-valuenow', value ?? 0);
    stars.setAttribute('aria-valuetext', value == null ? 'Not rated' : `${fmtRating(value)} out of 10`);
  };
  const set = (v) => { value = v; paint(v); label(); onChange(v); };
  const valueAt = (x) => {
    for (let i = 0; i < starEls.length; i++) {
      const r = starEls[i].getBoundingClientRect();
      if (x < r.right + 1.5 || i === starEls.length - 1) return x < r.left + r.width / 2 ? i + 0.5 : i + 1;
    }
    return 10;
  };
  let dragging = false;
  stars.addEventListener('pointerdown', (e) => { dragging = true; stars.setPointerCapture(e.pointerId); set(valueAt(e.clientX)); });
  stars.addEventListener('pointermove', (e) => {
    const v = valueAt(e.clientX);
    if (dragging) { if (v !== value) set(v); } else if (e.pointerType === 'mouse') paint(v);
  });
  const end = () => { dragging = false; };
  stars.addEventListener('pointerup', end);
  stars.addEventListener('pointercancel', end);
  stars.addEventListener('pointerleave', () => { if (!dragging) paint(value); });
  stars.addEventListener('keydown', (e) => {
    const v = value ?? 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') set(Math.min(10, v + 0.5));
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') set(v - 0.5 < 0.5 ? null : v - 0.5);
    else if (e.key === 'Home') set(0.5);
    else if (e.key === 'End') set(10);
    else if (e.key === 'Backspace' || e.key === 'Delete') set(null);
    else return;
    e.preventDefault();
  });
  clearBtn.onclick = () => set(null);
  label();
  return wrap;
}

/* =========================================================
   Detail view
   ========================================================= */
// "Cast" section: a scrolling row of small person cards (director or creator first),
// each opening that person's TMDB page. The heading opens the title's full cast page.
function castSection(people, ref) {
  const card = (p) => `
    <a class="person ${p.role === 'Director' || p.role === 'Creator' ? 'lead' : ''}" href="${esc(personUrl(p.id))}" target="_blank" rel="noopener noreferrer" title="${esc(p.name)} on TMDB">
      <span class="person-photo">${p.photo ? `<img src="${esc(posterUrl(p.photo, 'w185'))}" alt="" loading="lazy" decoding="async">` : `<span class="person-ini">${esc(p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join(''))}</span>`}</span>
      <span class="person-name">${esc(p.name)}</span>
      ${p.role ? `<span class="person-role">${esc(p.role)}</span>` : ''}
    </a>`;
  const sec = el(`<section class="dsec d-cast"><h3><a class="title-link" href="${esc(tmdbPageUrl(ref))}/cast" target="_blank" rel="noopener noreferrer" title="Open full cast on TMDB">Cast</a></h3><div class="cast-row">${people.map(card).join('')}</div></section>`);
  // A photo that fails to load falls back to the person's initials.
  $$('.person-photo img', sec).forEach((img) => img.addEventListener('error', () => {
    const name = img.closest('.person').querySelector('.person-name').textContent;
    img.replaceWith(el(`<span class="person-ini">${esc(name.split(/\s+/).map((w) => w[0]).slice(0, 2).join(''))}</span>`));
  }, { once: true }));
  return sec;
}

// "Watch on …" button: opens the title's search on your first site; with several sites enabled,
// the arrow beside it lists them all.
function watchButton(title) {
  const sites = activeSites();
  if (!sites.length) return null;
  const link = (s, cls, inner) => `<a class="${cls}" href="${esc(buildLink(s.url, title))}" target="_blank" rel="noopener noreferrer" title="Search for this title on ${esc(linkHost(s.url))}">${inner}</a>`;
  const [first] = sites;
  const box = el(`
    <div class="watch">
      <div class="watch-btn">
        ${link(first, 'watch-main', `<span class="watch-play">${icon('play', { size: 13, fill: true })}</span><span class="watch-label">Watch on <b>${esc(first.name)}</b></span>${icon('external', { size: 15, cls: 'watch-ext' })}`)}
        ${sites.length > 1 ? `<button type="button" class="watch-more" aria-label="Choose another site" title="Choose another site" aria-expanded="false">${icon('chevron-down', { size: 17 })}</button>` : ''}
      </div>
      ${sites.length > 1 ? `<div class="watch-menu" hidden>${sites.map((s) => link(s, 'watch-item', `<span class="watch-name">${esc(s.name)}</span><span class="watch-host">${esc(linkHost(s.url))}</span>${icon('external', { size: 15, cls: 'watch-ext' })}`)).join('')}</div>` : ''}
    </div>`);
  const more = $('.watch-more', box), menu = $('.watch-menu', box);
  const outside = (e) => { if (!box.isConnected || !box.contains(e.target)) toggle(false); };
  const toggle = (open) => {
    menu.hidden = !open;
    more.setAttribute('aria-expanded', open);
    document[open ? 'addEventListener' : 'removeEventListener']('pointerdown', outside, true);
    if (open) menu.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
  };
  if (more) {
    more.onclick = () => toggle(menu.hidden);
    menu.addEventListener('click', (e) => { if (e.target.closest('a')) toggle(false); });
    // Escape closes the menu first, and the card only after that.
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu.hidden) { e.preventDefault(); e.stopPropagation(); toggle(false); more.focus(); }
    });
  }
  return box;
}

function openDetail(id, origin) {
  const item = S.items.find((i) => i.id === id);
  if (!item) return;
  const cat = catById(item.category_id), st = statusById(item.status_id), src = imgSrc(item);
  const ref = tmdbRef(item);
  // Your own description text; without one, a TMDB title shows its synopsis.
  const ownText = stripTmdbLinks(item.description);
  const synopsis = !ownText && ref && hasTmdb() ? cachedOverview(ref) : undefined;
  const descText = ownText || synopsis || '';
  const panel = el(`
    <div class="detail" role="dialog" aria-modal="true" aria-label="${esc(item.title)}">
      <div class="detail-media">${src ? `<img src="${esc(src)}" alt="" class="zoomable" tabindex="0" role="button" aria-label="Expand poster">` : `<div class="ph">${esc(initial(item.title))}</div>`}</div>
      <div class="detail-body">
        <div class="d-curtain"><div class="d-curtain-bar" aria-hidden="true">
          <span class="d-curtain-title">${ref ? `<a class="title-link" href="${esc(tmdbPageUrl(ref))}" target="_blank" rel="noopener noreferrer" tabindex="-1">${esc(item.title)}</a>` : esc(item.title)}</span>
          ${item.favorite ? `<span class="fav-chip sm">${icon('heart', { size: 12, fill: true })}</span>` : ''}
        </div></div>
        <div class="detail-head">
          <h2>${ref ? `<a class="title-link" href="${esc(tmdbPageUrl(ref))}" target="_blank" rel="noopener noreferrer" title="Open on TMDB">${esc(item.title)}</a>` : esc(item.title)}</h2>
          ${item.favorite ? `<span class="fav-chip" title="Favorite">${icon('heart', { size: 15, fill: true })}</span>` : ''}
        </div>
        <div class="detail-tags">
          ${cat ? `<span class="pill">${esc(cat.name)}</span>` : ''}
          ${st ? `<span class="pill"><span class="pi" style="--sc:${statusColor(st)}">${icon(st.icon, { size: 15 })}</span>${esc(st.name)}</span>` : ''}
        </div>
        <div class="detail-rating">
          <span class="stars">${starsHTML(item.rating, 18)}</span>
          <span class="rnum ${item.rating == null ? 'dim' : ''}">${fmtRating(item.rating)}<span class="dim">/10</span></span>
        </div>
        ${descText ? `<section class="dsec d-desc"><h3>Description</h3><p class="prose">${linkify(esc(descText))}</p></section>` : ''}
        ${item.note ? `<section class="dsec d-note"><h3>Note</h3><p class="prose">${esc(item.note)}</p></section>` : ''}
        <div class="detail-foot">
          <span class="muted sm">Added ${fmtDate(item.created_at)}</span>
          <button type="button" class="btn primary edit">${icon('edit', { size: 17 })}Edit</button>
        </div>
      </div>
      <button type="button" class="icon-btn close-x" aria-label="Close">${icon('x', { size: 18 })}</button>
    </div>`);
  const watch = watchButton(item.title);
  if (watch) $('.detail-rating', panel).after(watch);
  const track = isTracked(item) ? trackBar(item.id) : null;
  if (track) $('.detail-rating', panel).after(track);
  const img = $('.detail-media img', panel);
  img?.addEventListener('error', () => img.replaceWith(el(`<div class="ph">${esc(initial(item.title))}</div>`)), { once: true });
  // While the poster is expanded, Escape or a click outside shrinks it back first.
  let zoom = null;
  const m = openModal(panel, { origin, cls: 'is-detail', onRequestClose: (close) => (zoom ? zoom.close() : close()) });
  $('.close-x', panel).onclick = () => m.close();
  // When the title row scrolls out of view, a slim bar with the same title slides down from the top.
  // It comes in as soon as the title starts going under the top edge, not only once it's fully gone.
  const io = new IntersectionObserver(([e]) => {
    if (!panel.isConnected) return io.disconnect();
    panel.classList.toggle('title-hidden', e.intersectionRatio < 0.98);
  }, { threshold: [0, 0.25, 0.5, 0.75, 0.98, 1] });
  io.observe($('.detail-head h2', panel));
  $('.edit', panel).onclick = () => { m.close(); openForm(item); };
  if (img) {
    const expand = () => { if (!zoom && img.isConnected) zoom = openPosterZoom(img, panel, () => { zoom = null; }); };
    img.addEventListener('click', expand);
    img.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); expand(); }
    });
  }
  // Cast: shown right away when this device already has it, otherwise fetched and eased in.
  const placeCast = (people) => {
    if (!people?.length || !panel.isConnected || $('.d-cast', panel)) return null;
    const sec = castSection(people, ref);
    const note = $('.d-note', panel);
    if (note) note.before(sec); else $('.detail-foot', panel).before(sec);
    return sec;
  };
  if (ref && hasTmdb()) {
    const known = cachedPeople(ref);
    if (known !== undefined) placeCast(known);
    else fetchPeople(ref).then((people) => {
      const sec = placeCast(people);
      if (sec) animate(sec, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 320);
    }).catch(() => {});
  }
  // First time this title is opened on this device: fetch its synopsis and ease it in.
  if (!ownText && ref && hasTmdb() && synopsis === undefined) {
    fetchOverview(ref).then((text) => {
      if (!text || !panel.isConnected) return;
      const sec = el(`<section class="dsec d-desc"><h3>Description</h3><p class="prose">${esc(text)}</p></section>`);
      (watch || track || $('.detail-rating', panel)).after(sec);
      animate(sec, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 320);
    }).catch(() => {});
  }
}

// Lifts the detail poster out of the card and grows it to almost full screen,
// dimming everything behind it.
function openPosterZoom(thumb, panel, onDone) {
  const layer = panel.parentElement;
  const src = thumb.currentSrc || thumb.src;
  const box = el(`
    <div class="poster-zoom" role="button" tabindex="-1" aria-label="Shrink poster">
      <div class="pz-dim"></div>
      <img class="pz-img" alt="">
    </div>`);
  const dim = $('.pz-dim', box), big = $('.pz-img', box);
  big.src = src;
  // TMDB posters: swap in a sharper size once it has loaded.
  const sharp = src.replace(/(image\.tmdb\.org\/t\/p\/)w\d+\//, '$1w780/');
  if (sharp !== src) {
    const pre = new Image();
    pre.onload = () => { big.src = sharp; };
    pre.src = sharp;
  }
  // Fit the whole poster inside the screen, minus the box's padding.
  const place = () => {
    const cs = getComputedStyle(box);
    const w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const nw = thumb.naturalWidth || 2, nh = thumb.naturalHeight || 3;
    const s = Math.min(w / nw, h / nh);
    big.style.width = `${nw * s}px`;
    big.style.height = `${nh * s}px`;
  };
  // Corner rounding of the small poster as it looks in the card: its own rounded corners,
  // or the card's where it touches the card's corners.
  const thumbCorners = () => {
    const a = thumb.getBoundingClientRect(), p = panel.getBoundingClientRect();
    const pc = getComputedStyle(panel), tc = getComputedStyle(thumb);
    const at = (x, y) => Math.abs(x - y) < 1.5;
    const pick = (touching, corner) => Math.max(parseFloat(tc[corner]) || 0, touching ? parseFloat(pc[corner]) || 0 : 0);
    return [
      pick(at(a.left, p.left) && at(a.top, p.top), 'borderTopLeftRadius'),
      pick(at(a.right, p.right) && at(a.top, p.top), 'borderTopRightRadius'),
      pick(at(a.right, p.right) && at(a.bottom, p.bottom), 'borderBottomRightRadius'),
      pick(at(a.left, p.left) && at(a.bottom, p.bottom), 'borderBottomLeftRadius'),
    ];
  };
  // The small poster's spot, as a transform + crop of the big one. The small one may be
  // cropped (phone layout), so the crop makes the hand-off seamless both ways. Corner
  // radii are divided by the scale so they look the same on screen at every size.
  const fromThumb = () => {
    const a = thumb.getBoundingClientRect(), b = big.getBoundingClientRect();
    const s = Math.max(a.width / b.width, a.height / b.height);
    const cx = (b.width - a.width / s) / 2, cy = (b.height - a.height / s) / 2;
    const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2);
    const r = thumbCorners().map((v) => `${v / s}px`).join(' ');
    return { transform: `translate(${dx}px, ${dy}px) scale(${s})`, clipPath: `inset(${cy}px ${cx}px round ${r})` };
  };
  const full = { transform: 'none', clipPath: 'inset(0px 0px round 14px 14px 14px 14px)' };
  layer.appendChild(box);
  place();
  animate(big, [fromThumb(), full], 420);
  animate(dim, [{ opacity: 0 }, { opacity: 1 }], 320);
  thumb.style.visibility = 'hidden';
  box.focus({ preventScroll: true });

  const ctl = new AbortController();
  addEventListener('resize', place, { signal: ctl.signal });
  let closing = false;
  const api = {
    async close() {
      if (closing) return;
      closing = true;
      ctl.abort();
      box.style.pointerEvents = 'none';
      animate(dim, [{ opacity: 1 }, { opacity: 0 }], 300, { fill: 'forwards' });
      await animate(big, [full, fromThumb()], 360, { fill: 'forwards' }).finished.catch(() => {});
      thumb.style.visibility = '';
      box.remove();
      onDone();
      // Give focus back to the poster without drawing a focus ring after a mouse click.
      if (thumb.isConnected) thumb.focus({ preventScroll: true, focusVisible: false });
    },
  };
  box.addEventListener('click', () => api.close());
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); api.close(); }
  });
  return api;
}

/* =========================================================
   Add / edit form
   ========================================================= */
async function resizeImage(file, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("This image couldn't be opened."));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't process the image."))), 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// preset: starting values for a new item (e.g. "Watched" on a recommendation); all editable.
function openForm(item = null, preset = null) {
  const isEdit = Boolean(item);
  const defStatus = statusByKey('unwatched') ?? S.statuses[0];
  item ??= null;
  const d = {
    title: item?.title ?? '',
    description: item?.description ?? '',
    image_url: item?.image_url ?? null,
    image_path: item?.image_path ?? null,
    imageBlob: null,
    preview: item ? imgSrc(item) : null,
    category_id: item?.category_id ?? null,
    status_id: item?.status_id ?? defStatus?.id ?? null,
    rating: item?.rating ?? null,
    note: item?.note ?? '',
    favorite: item?.favorite ?? false,
    tmdb_id: item?.tmdb_id ?? null,
    tmdb_type: item?.tmdb_type ?? null,
  };
  if (!item && preset) {
    Object.assign(d, Object.fromEntries(Object.entries(preset).filter(([, v]) => v != null)));
    d.preview = d.image_url;
    d.status_id ??= defStatus?.id ?? null;
  }
  // Older items kept the TMDB page link in the description: move it onto the item
  // (it now lives on the title) and leave only the text.
  const oldRef = item ? tmdbRef(item) : null;
  if (oldRef && !d.tmdb_id) { d.tmdb_id = oldRef.id; d.tmdb_type = oldRef.type; }
  d.description = stripTmdbLinks(d.description);
  // The synopsis we filled in from TMDB. Picking another title replaces it,
  // but never text you typed yourself.
  let autoDesc = !item && preset?.description ? d.description : null;
  let dirty = false;
  const touch = () => { dirty = true; };

  const panel = el(`
    <form class="form" novalidate aria-label="${isEdit ? 'Edit item' : 'Add item'}">
      <header class="form-head">
        <h2>${isEdit ? 'Edit' : 'Add to watchlist'}</h2>
        <button type="button" class="icon-btn close-x2" aria-label="Close">${icon('x', { size: 18 })}</button>
      </header>
      <div class="form-body">
        <div class="form-top">
          <div class="photo-box">
            <button type="button" class="photo-view" aria-label="Choose photo"></button>
            <button type="button" class="photo-clear" aria-label="Remove photo">${icon('x', { size: 13 })}</button>
            <input type="file" accept="image/*" hidden>
          </div>
          <div class="field">
            <label for="f-title">Name <span class="req">*</span></label>
            <div class="ac-wrap">
              <input id="f-title" class="inp f-title" data-autofocus autocomplete="off" maxlength="300" placeholder="${hasTmdb() ? 'Type to search TMDB…' : 'Name'}" value="${esc(d.title)}" role="combobox" aria-expanded="false" aria-autocomplete="list">
              <div class="ac" role="listbox" hidden></div>
            </div>
            <p class="dup-hint" role="alert" hidden></p>
          </div>
        </div>
        <div class="field">
          <label for="f-desc">Description</label>
          <textarea id="f-desc" class="inp f-desc" rows="3" placeholder="Optional">${esc(d.description)}</textarea>
        </div>
        <div class="field">
          <span class="field-label">Category</span>
          <div class="pills cat-pills"></div>
        </div>
        <div class="field">
          <span class="field-label">Status <span class="req">*</span></span>
          <div class="pills st-pills"></div>
        </div>
        <div class="rating-wrap">
          <div class="rating-inner">
            <div class="field">
              <span class="field-label">Rating</span>
              <div class="rating-row">
                <div class="stars-slot"></div>
                <button type="button" class="fav-toggle" aria-pressed="${d.favorite}">${icon('heart', { size: 17 })}Favorite</button>
              </div>
            </div>
            <div class="field">
              <label for="f-note">Note</label>
              <textarea id="f-note" class="inp f-note" rows="2" placeholder="Your thoughts (optional)">${esc(d.note)}</textarea>
            </div>
          </div>
        </div>
      </div>
      <footer class="form-foot">
        ${isEdit ? `<button type="button" class="btn ghost danger del">${icon('trash', { size: 17 })}Delete</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn ghost cancel">Cancel</button>
        <button type="submit" class="btn primary save">Save</button>
      </footer>
    </form>`);

  const m = openModal(panel, {
    onRequestClose: async (close) => {
      if (!dirty) return close();
      if (await confirmDialog({ title: 'Discard changes?', confirmLabel: 'Discard' })) close();
    },
  });
  $('.close-x2', panel).onclick = () => m.request();
  $('.cancel', panel).onclick = () => m.request();

  /* --- photo --- */
  const photoBox = $('.photo-box', panel), fileInput = $('input[type=file]', panel);
  const paintPhoto = () => {
    photoBox.classList.toggle('has-img', Boolean(d.preview));
    $('.photo-view', photoBox).innerHTML = d.preview ? `<img src="${esc(d.preview)}" alt="">` : `${icon('image', { size: 22 })}<span>Photo</span>`;
  };
  const usePhoto = async (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const blob = await resizeImage(file, S.backend.mode === 'local' ? 500 : 900);
      d.imageBlob = blob;
      d.image_url = null;
      d.preview = URL.createObjectURL(blob);
      touch();
      paintPhoto();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  $('.photo-view', photoBox).onclick = () => fileInput.click();
  fileInput.onchange = () => usePhoto(fileInput.files[0]);
  $('.photo-clear', photoBox).onclick = () => {
    Object.assign(d, { imageBlob: null, image_url: null, image_path: null, preview: null });
    touch();
    paintPhoto();
  };
  photoBox.addEventListener('dragover', (e) => { e.preventDefault(); photoBox.classList.add('drag'); });
  photoBox.addEventListener('dragleave', () => photoBox.classList.remove('drag'));
  photoBox.addEventListener('drop', (e) => { e.preventDefault(); photoBox.classList.remove('drag'); usePhoto(e.dataTransfer.files[0]); });
  paintPhoto();

  /* --- description (auto-grow) --- */
  const desc = $('.f-desc', panel);
  const grow = (t) => { t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight + 2, 320)}px`; };
  desc.addEventListener('input', () => { d.description = desc.value; touch(); grow(desc); });
  requestAnimationFrame(() => grow(desc));
  // Editing a TMDB title with no description yet: fill in its synopsis.
  const fillSynopsis = (text) => {
    if (!text || d.description.trim() || !desc.isConnected) return;
    d.description = autoDesc = text;
    desc.value = text;
    grow(desc);
  };
  if (hasTmdb() && d.tmdb_id && !d.description) {
    const ref = { type: d.tmdb_type, id: d.tmdb_id };
    const known = cachedOverview(ref);
    if (known !== undefined) fillSynopsis(known);
    else fetchOverview(ref).then(fillSynopsis).catch(() => {});
  }

  /* --- name + TMDB search --- */
  const title = $('.f-title', panel), ac = $('.ac', panel);
  let acCtl = null, acTimer = null, acResults = [], acIndex = -1;
  const hideAc = () => { ac.hidden = true; acIndex = -1; title.setAttribute('aria-expanded', 'false'); };
  const paintAcActive = () => $$('.ac-item', ac).forEach((b, i) => b.classList.toggle('active', i === acIndex));
  const renderAc = () => {
    if (!acResults.length) {
      ac.innerHTML = '<div class="ac-note">No matches on TMDB. You can keep your own name.</div>';
    } else {
      ac.innerHTML = acResults.map((r, i) => `
        <button type="button" class="ac-item" role="option" data-i="${i}">
          ${r.poster ? `<img src="${posterUrl(r.poster, 'w92')}" alt="" loading="lazy">` : `<span class="ac-thumb">${icon(r.type === 'tv' ? 'tv' : 'film', { size: 16 })}</span>`}
          <span style="min-width:0"><div class="ac-title">${esc(r.title)}</div><div class="ac-sub">${r.year || '—'} · ${r.type === 'tv' ? 'TV series' : 'Movie'}${findDuplicate(r.year ? `${r.title} (${r.year})` : r.title, item?.id) ? ' · <span class="ac-dup">Already in your list</span>' : ''}</div></span>
        </button>`).join('') + '<div class="ac-foot">Results from TMDB</div>';
    }
    ac.hidden = false;
    title.setAttribute('aria-expanded', 'true');
  };
  const runSearch = async (q) => {
    acCtl?.abort();
    acCtl = new AbortController();
    try {
      acResults = await searchTmdb(q, acCtl.signal);
      if (document.activeElement === title) renderAc();
    } catch (e) {
      if (e.name !== 'AbortError') hideAc();
    }
  };
  const choose = (r) => {
    d.title = r.year ? `${r.title} (${r.year})` : r.title;
    title.value = d.title;
    if (r.poster) {
      d.image_url = posterUrl(r.poster, 'w500');
      d.imageBlob = null;
      d.image_path = null;
      d.preview = d.image_url;
      paintPhoto();
    }
    if (!d.description.trim() || d.description === autoDesc) {
      d.description = autoDesc = r.overview;
      desc.value = d.description;
      grow(desc);
    }
    d.tmdb_id = r.id;
    d.tmdb_type = r.type;
    touch();
    hideAc();
    title.classList.remove('invalid');
    checkDuplicate();
  };
  const dupHint = $('.dup-hint', panel);
  // Shows a warning under the name when another item already has it. Returns that item.
  const checkDuplicate = () => {
    const dup = findDuplicate(d.title, item?.id);
    dupHint.hidden = !dup;
    title.classList.toggle('dup', Boolean(dup));
    if (dup) {
      const st = statusById(dup.status_id);
      dupHint.textContent = `"${dup.title}" is already in your list${st ? ` (${st.name})` : ''}.`;
    }
    return dup;
  };
  title.addEventListener('input', () => {
    d.title = title.value;
    touch();
    title.classList.remove('invalid');
    checkDuplicate();
    clearTimeout(acTimer);
    const q = d.title.trim();
    if (q.length < 2 || !hasTmdb()) { acCtl?.abort(); hideAc(); return; }
    acTimer = setTimeout(() => runSearch(q), 280);
  });
  title.addEventListener('keydown', (e) => {
    if (ac.hidden) return;
    const n = acResults.length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); acIndex = (acIndex + 1) % n; paintAcActive(); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); acIndex = (acIndex - 1 + n) % n; paintAcActive(); }
    else if (e.key === 'Enter' && acIndex >= 0) { e.preventDefault(); choose(acResults[acIndex]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideAc(); }
  });
  title.addEventListener('blur', () => setTimeout(hideAc, 150));
  ac.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the input
  ac.addEventListener('click', (e) => {
    const b = e.target.closest('.ac-item');
    if (b) choose(acResults[Number(b.dataset.i)]);
  });

  /* --- categories --- */
  const catWrap = $('.cat-pills', panel);
  const paintCats = () => {
    catWrap.innerHTML = S.categories.map((c) => `<button type="button" class="pill pill-btn" data-id="${c.id}" aria-pressed="${d.category_id === c.id}">${esc(c.name)}</button>`).join('')
      + `<button type="button" class="pill pill-btn pill-new">${icon('plus', { size: 14 })}New</button>`;
  };
  const newCategoryInput = (btn) => {
    const input = el('<input class="pill pill-input" placeholder="Category name" maxlength="40" aria-label="New category name">');
    btn.replaceWith(input);
    input.focus();
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (save && name) {
        try {
          let cat = S.categories.find((c) => norm(c.name) === norm(name));
          if (!cat) {
            [cat] = await S.backend.insert('categories', [{ name, position: nextPos(S.categories) }]);
            S.categories.push(cat);
            renderFilters();
          }
          d.category_id = cat.id;
          touch();
        } catch (e) {
          toast(errMsg(e), 'error');
        }
      }
      paintCats();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  };
  catWrap.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('pill-new')) return newCategoryInput(b);
    d.category_id = d.category_id === b.dataset.id ? null : b.dataset.id;
    touch();
    $$('[data-id]', catWrap).forEach((x) => x.setAttribute('aria-pressed', x.dataset.id === d.category_id));
  });
  paintCats();

  /* --- status --- */
  const stWrap = $('.st-pills', panel), ratingWrap = $('.rating-wrap', panel);
  const updateRatingVisibility = () => {
    const hide = statusById(d.status_id)?.key === 'unwatched';
    ratingWrap.classList.toggle('hidden', hide);
    ratingWrap.inert = hide;
  };
  stWrap.innerHTML = S.statuses.map((s) => `<button type="button" class="pill pill-btn st-pill" data-id="${s.id}" aria-pressed="${d.status_id === s.id}" style="--sc:${statusColor(s)}"><span class="pi">${icon(s.icon, { size: 15 })}</span>${esc(s.name)}</button>`).join('');
  stWrap.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    d.status_id = b.dataset.id;
    touch();
    $$('button', stWrap).forEach((x) => x.setAttribute('aria-pressed', x === b));
    updateRatingVisibility();
  });
  updateRatingVisibility();

  /* --- rating, favorite, note --- */
  $('.stars-slot', panel).replaceWith(starsInput(d.rating, (v) => { d.rating = v; touch(); }));
  const fav = $('.fav-toggle', panel);
  fav.onclick = () => {
    d.favorite = !d.favorite;
    touch();
    fav.setAttribute('aria-pressed', d.favorite);
    fav.classList.remove('pop');
    void fav.offsetWidth;
    if (d.favorite) fav.classList.add('pop');
  };
  const note = $('.f-note', panel);
  note.addEventListener('input', () => { d.note = note.value; touch(); });

  /* --- delete --- */
  $('.del', panel)?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: `Delete "${item.title}"?`, message: "This can't be undone." }))) return;
    try {
      await S.backend.remove('items', item.id);
      if (item.image_path) S.backend.removeImage(item.image_path).catch(() => {});
      S.items = S.items.filter((i) => i.id !== item.id);
      m.close();
      refreshAll();
      toast('Deleted');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  });

  /* --- save --- */
  const saveBtn = $('.save', panel);
  panel.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = d.title.trim();
    if (!name) {
      title.classList.remove('invalid');
      void title.offsetWidth;
      title.classList.add('invalid');
      title.focus();
      return;
    }
    if (checkDuplicate()) {
      title.classList.remove('invalid');
      void title.offsetWidth;
      title.classList.add('invalid');
      title.focus();
      return;
    }
    if (!d.status_id) return toast('Choose a status', 'error');
    saveBtn.disabled = true;
    saveBtn.classList.add('loading');
    try {
      let img = { image_url: d.image_url, image_path: d.image_path };
      if (d.imageBlob) img = { image_url: null, image_path: null, ...(await S.backend.uploadImage(d.imageBlob)) };
      const noRating = statusById(d.status_id)?.key === 'unwatched';
      const row = {
        title: name,
        description: d.description.trim() || null,
        ...img,
        category_id: d.category_id,
        status_id: d.status_id,
        rating: noRating ? null : d.rating,
        note: noRating ? null : d.note.trim() || null,
        favorite: noRating ? false : d.favorite,
        tmdb_id: d.tmdb_id,
        tmdb_type: d.tmdb_type,
      };
      // The watch date is set when a title becomes Watched; later edits leave it alone.
      if (noRating) row.watched_at = null;
      else if (statusById(d.status_id)?.key === 'watched' && item?.status_id !== d.status_id) row.watched_at = new Date().toISOString();
      const saved = isEdit ? await S.backend.update('items', item.id, row) : (await S.backend.insert('items', [row]))[0];
      if (isEdit && item.image_path && item.image_path !== saved.image_path) S.backend.removeImage(item.image_path).catch(() => {});
      if (saved.image_path && d.imageBlob) S.imgUrls.set(saved.image_path, d.preview);
      upsertItem(saved);
      dirty = false;
      m.close();
      refreshAll();
      toast(isEdit ? 'Saved' : 'Added');
    } catch (err) {
      toast(errMsg(err), 'error');
      saveBtn.disabled = false;
      saveBtn.classList.remove('loading');
    }
  });
}

/* =========================================================
   Recommendations
   ========================================================= */
const REC_KINDS = [['movie', 'Movies'], ['series', 'Series'], ['anime', 'Anime']];
const KIND_LABEL = { movie: 'Movie', series: 'Series', anime: 'Anime' };
// Your categories matched to those kinds by name (Movie/Film, Serial/Series/Show, Anime).
const catKind = (name) => (/anime|аниме/i.test(name) ? 'anime' : /movie|film|фильм|кино/i.test(name) ? 'movie' : /serial|series|show|tv|сериал/i.test(name) ? 'series' : null);
const categoryFor = (kind) => S.categories.find((c) => catKind(c.name) === kind) ?? null;
// Released: a year timeline with two handles. At either end it doesn't limit anything,
// so the left end means "and earlier" and the right end "up to now".
const YEAR_MIN = 1930;
const YEAR_MAX = new Date().getFullYear();
const yearRange = (f) => {
  const from = f.from ?? YEAR_MIN, to = f.to ?? YEAR_MAX;
  if (from <= YEAR_MIN && to >= YEAR_MAX) return null;
  return [from <= YEAR_MIN ? 1800 : from, to >= YEAR_MAX ? YEAR_MAX + 2 : to];
};
const yearLabel = (f) => {
  const from = f.from ?? YEAR_MIN, to = f.to ?? YEAR_MAX;
  if (from <= YEAR_MIN && to >= YEAR_MAX) return 'Any time';
  if (from <= YEAR_MIN) return `Up to ${to}`;
  if (to >= YEAR_MAX) return `${from} to now`;
  return from === to ? String(from) : `${from} – ${to}`;
};
// Your list as the recommendation engine reads it (js/recommend.js). Notes are left out.
function tasteProfile(genres) {
  const watched = statusByKey('watched')?.id;
  const p = buildProfile(S.items.map((i) => {
    const ref = tmdbRef(i);
    return {
      ref,
      kind: catKind(catById(i.category_id)?.name || '') || (ref?.type === 'movie' ? 'movie' : ref ? 'series' : null),
      rating: i.rating == null ? null : Number(i.rating),
      favorite: i.favorite,
      watched: Boolean(watched) && i.status_id === watched,
      meta: ref && cachedMeta(ref),
      people: ((ref && cachedPeople(ref)) || []).map((x) => ({ id: x.id, name: x.name, lead: isLead(x) })),
    };
  }), genres);
  p.inList = new Set(S.items.map(tmdbRef).filter(Boolean).map((r) => `${r.type}/${r.id}`));
  return p;
}

// The page's filters as the engine takes them: genre names become ids shared by movies and series.
function engineFilters(f, genres) {
  const ids = [...genres.movie, ...genres.tv].filter(([, name]) => f.genres.includes(name)).map(([id]) => id);
  return { kinds: f.kinds, genres: canonGenres(ids), years: yearRange(f) };
}

const recPasses = (c, f) => {
  if (f.kinds.length && !f.kinds.includes(recKind(c))) return false;
  if (f.genres.length && !canonGenres(c.genre_ids).some((g) => f.genres.includes(g))) return false;
  const year = Number((c.release_date || c.first_air_date || '').slice(0, 4));
  return !f.years || (year >= f.years[0] && year <= f.years[1]);
};

// "Don't show again": the list lives in your synced settings (settings.hidden_recs).
// If the database doesn't have that column yet, it's kept on this device instead.
const HIDDEN_KEY = 'wl-hidden-recs';
const localHidden = () => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY)) || []; } catch { return []; } };
function hiddenRecs() {
  const seen = new Set();
  return [...(Array.isArray(S.settings.hidden_recs) ? S.settings.hidden_recs : []), ...localHidden()]
    .filter((h) => h?.key && !seen.has(h.key) && seen.add(h.key));
}
async function saveHidden(list) {
  try {
    S.settings = await S.backend.saveSettings({ hidden_recs: list });
    try { localStorage.removeItem(HIDDEN_KEY); } catch { /* fine */ }
  } catch {
    S.settings = { ...S.settings, hidden_recs: list };
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(list)); } catch { /* storage full */ }
  }
}

// Page state: filters stay while the app is open; everything else rebuilds per visit.
S.recFilters ??= { kinds: [], genres: [], from: null, to: null };
let recRun = null;

async function renderRecs() {
  const inner = $('.main-inner');
  if (!inner) return;
  recRun?.io?.disconnect();
  const f = S.recFilters;
  inner.innerHTML = `
    <header class="recs-hero">
      <h1>Recommendations</h1>
      <p class="recs-sub"></p>
    </header>
    <div class="recs-filters"></div>
    <div class="recs-grid"></div>
    <div class="recs-more"></div>`;
  if (!hasTmdb()) {
    $('.recs-sub', inner).textContent = 'Recommendations come from TMDB. Add a TMDB key in js/config.local.js to turn them on.';
    return;
  }
  const run = (recRun = { shown: [], pool: new Map(), round: 0, loading: false, done: false, hidden: new Set(hiddenRecs().map((h) => h.key)) });
  const more = $('.recs-more', inner);
  more.innerHTML = '<div class="recs-loading"><div class="spinner"></div></div>';
  try {
    // Your taste is read from the genres, topics and people of your titles, so those have to be
    // here first. They're kept on this device: only the first visit waits.
    const details = ensureAllPeople();
    if (details) $('.recs-sub', inner).textContent = `Getting to know your taste from ${plural(S.items.length, 'title')}…`;
    const [genres] = await Promise.all([genreLists(), Promise.race([details, new Promise((done) => setTimeout(done, 20000))])]);
    if (recRun !== run) return;
    run.profile = tasteProfile(genres);
  } catch {
    if (recRun !== run) return;
    $('.recs-sub', inner).textContent = "Couldn't reach TMDB. Check your connection and open this page again.";
    more.innerHTML = '';
    return;
  }
  const p = run.profile;
  $('.recs-sub', inner).textContent = !p.cold
    ? 'Picked for your taste as a whole: your ratings, genres, topics and directors. Scroll for more.'
    : 'Rate a few titles and these will get more personal. For now, here is what people are watching.';
  paintRecFilters(p);
  run.filters = engineFilters(f, p.lists);
  // Load more whenever the end of the list comes near.
  run.io = new IntersectionObserver(([e]) => { if (e.isIntersecting) loadRecs(run); }, { root: $('.main'), rootMargin: '900px 0px' });
  run.io.observe(more);
  loadRecs(run);
}

function paintRecFilters(p) {
  const box = $('.recs-filters');
  if (!box) return;
  const f = S.recFilters;
  const liking = new Map([...p.lists.tv, ...p.lists.movie].map(([id, name]) => [name, genreAffinity(p, id)]));
  const all = [...liking.keys()].sort((a, b) => liking.get(b) - liking.get(a) || a.localeCompare(b));
  const showAll = box.dataset.all === '1';
  const visible = showAll ? all : [...new Set([...all.slice(0, 10), ...f.genres])];
  const chip = (group, v, label, on) => `<button type="button" class="pill pill-btn" data-g="${group}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
  const active = f.kinds.length || f.genres.length || yearRange(f);
  const from = f.from ?? YEAR_MIN, to = f.to ?? YEAR_MAX, span = YEAR_MAX - YEAR_MIN;
  const at = (y) => ((y - YEAR_MIN) / span) * 100;
  box.innerHTML = `
    <div class="rf-row"><span class="rf-label">Type</span><div class="pills">${REC_KINDS.map(([v, l]) => chip('kind', v, l, f.kinds.includes(v))).join('')}</div></div>
    <div class="rf-row"><span class="rf-label">Genres</span><div class="pills">${visible.map((g) => chip('genre', g, g, f.genres.includes(g))).join('')}
      ${all.length > 10 ? `<button type="button" class="link-btn rf-toggle">${showAll ? 'Fewer genres' : 'More genres'}</button>` : ''}</div></div>
    <div class="rf-row"><span class="rf-label">Released</span>
      <div class="rf-years">
        <div class="rf-years-val">${yearLabel(f)}</div>
        <div class="dual" style="--a:${at(from)};--b:${at(to)}">
          <div class="dual-track"><div class="dual-fill"></div></div>
          <input type="range" class="lo" min="${YEAR_MIN}" max="${YEAR_MAX}" step="1" value="${from}" aria-label="Released from">
          <input type="range" class="hi" min="${YEAR_MIN}" max="${YEAR_MAX}" step="1" value="${to}" aria-label="Released up to">
        </div>
        <div class="dual-scale"><span>${YEAR_MIN} and earlier</span><span>${Math.round((YEAR_MIN + YEAR_MAX) / 2 / 10) * 10}</span><span>${YEAR_MAX}</span></div>
      </div>
    </div>
    ${active ? '<button type="button" class="link-btn rf-clear">Clear filters</button>' : ''}`;
  box.onclick = (e) => {
    if (e.target.closest('.rf-toggle')) { box.dataset.all = showAll ? '0' : '1'; paintRecFilters(p); return; }
    if (e.target.closest('.rf-clear')) { S.recFilters = { kinds: [], genres: [], from: null, to: null }; renderRecs(); return; }
    const b = e.target.closest('[data-g]');
    if (!b) return;
    const { g, v } = b.dataset;
    const arr = g === 'kind' ? f.kinds : f.genres;
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1); else arr.push(v);
    renderRecs();
  };
  // Dragging updates the years shown right away; the list reloads when you let go.
  const dual = $('.rf-years .dual', box), lo = $('.lo', dual), hi = $('.hi', dual);
  const paint = () => {
    dual.style.setProperty('--a', at(Number(lo.value)));
    dual.style.setProperty('--b', at(Number(hi.value)));
    $('.rf-years-val', box).textContent = yearLabel({ from: Number(lo.value), to: Number(hi.value) });
  };
  lo.addEventListener('input', () => { if (Number(lo.value) > Number(hi.value)) lo.value = hi.value; paint(); });
  hi.addEventListener('input', () => { if (Number(hi.value) < Number(lo.value)) hi.value = lo.value; paint(); });
  const commit = () => {
    const nf = Number(lo.value), nt = Number(hi.value);
    if (nf === from && nt === to) return;
    f.from = nf <= YEAR_MIN ? null : nf;
    f.to = nt >= YEAR_MAX ? null : nt;
    renderRecs();
  };
  lo.addEventListener('change', commit);
  hi.addEventListener('change', commit);
}

const recKey = (c) => `${c.media_type === 'movie' ? 'movie' : 'tv'}/${c.id}`;
const recTitle = (c) => {
  const year = (c.release_date || c.first_air_date || '').slice(0, 4);
  const name = c.title || c.name || '';
  return year ? `${name} (${year})` : name;
};

// Runs fn over the list, a few at a time.
async function eachLimit(list, limit, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => { while (next < list.length) await fn(list[next++]); }));
}

const REC_BATCH = 12;
async function loadRecs(run) {
  if (run.loading || run.done || recRun !== run) return;
  run.loading = true;
  const more = $('.recs-more');
  more.innerHTML = '<div class="recs-loading"><div class="spinner"></div></div>';
  const p = run.profile, f = run.filters;
  const ready = () => [...run.pool.values()].filter((c) => !run.shown.includes(c) && !run.hidden.has(recKey(c)) && !p.inList.has(recKey(c)) && recPasses(c, f));
  // Keep plenty of candidates to choose from, so the last pages are still good matches.
  while (ready().length < 60 && run.round < ROUNDS) {
    await eachLimit(roundOf(p, f, run.round++), 12, async (src) => {
      const list = await src.load().catch(() => []);
      list.forEach((r, pos) => {
        if (!r?.id || r.adult || !(r.media_type === 'movie' || r.media_type === 'tv') || !r.poster_path) return;
        const k = recKey(r);
        if (!run.pool.has(k)) {
          if (findDuplicate(recTitle(r))) return;
          run.pool.set(k, { ...r, votes: [] });
        }
        if (src.votes) run.pool.get(k).votes.push(src.votes * (1 - Math.min(pos, 25) / 40));
      });
    });
    if (recRun !== run) return;
  }
  // A first look by genre, similar titles and TMDB score, then topics and people for the best.
  const best = ready().map((c) => [scoreOf(c, p), c]).sort((a, b) => b[0] - a[0]).slice(0, REC_BATCH * 5).map(([, c]) => c);
  await eachLimit(best.filter((c) => !c.features), 12, async (c) => {
    c.features = await fetchFeatures({ type: c.media_type, id: c.id }).catch(() => null);
  });
  if (recRun !== run) return;
  const pick = pickBatch(best.filter((c) => !run.hidden.has(recKey(c)) && !p.inList.has(recKey(c))), p, run.shown, REC_BATCH);
  pick.forEach((c) => {
    const traits = matchedTraits(c, p);
    c.reason = traits.length ? `Fits your taste: ${traits.join(', ')}` : p.cold ? 'Popular right now' : 'Highly rated on TMDB';
    run.shown.push(c);
  });
  const grid = $('.recs-grid');
  pick.forEach((c, k) => {
    const card = recCard(c);
    grid.appendChild(card);
    animate(card, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 360, { delay: k * 30, fill: 'backwards' });
  });
  run.loading = false;
  if (!pick.length && run.round >= ROUNDS) {
    run.done = true;
    more.innerHTML = `<p class="recs-end">${grid.children.length ? "That's everything for now. Come back after rating a few more titles." : 'Nothing matches these filters yet. Try fewer of them.'}</p>`;
    return;
  }
  more.innerHTML = '';
  // Still on screen after this batch (big window): keep going.
  requestAnimationFrame(() => {
    const r = more.getBoundingClientRect();
    if (recRun === run && r.top < innerHeight + 900) loadRecs(run);
  });
}

function recCard(c) {
  const kind = recKind(c);
  const year = (c.release_date || c.first_air_date || '').slice(0, 4);
  const card = el(`
    <article class="rec">
      <a class="rec-poster" href="${esc(tmdbPageUrl({ type: c.media_type, id: c.id }))}" target="_blank" rel="noopener noreferrer" title="Open on TMDB">
        <img src="${esc(posterUrl(c.poster_path, 'w342'))}" alt="" loading="lazy" decoding="async">
        ${c.vote_average ? `<span class="rec-score">${icon('star', { size: 11, fill: true })}${c.vote_average.toFixed(1)}</span>` : ''}
      </a>
      <div class="rec-body">
        <div class="rec-title">${esc(c.title || c.name)}</div>
        <div class="rec-meta">${KIND_LABEL[kind]}${year ? ` <span class="dim">·</span> ${year}` : ''}</div>
        <div class="rec-why">${esc(c.reason)}</div>
        <div class="rec-actions">
          <button type="button" class="btn primary rec-add">${icon('plus', { size: 15 })}Add to watchlist</button>
          <button type="button" class="btn rec-watched">${icon('check', { size: 15 })}Watched</button>
          <button type="button" class="link-btn rec-hide">Don't show again</button>
        </div>
      </div>
    </article>`);
  card.dataset.key = recKey(c);
  if (c.overview) card.title = c.overview;
  $('.rec-add', card).onclick = () => quickAdd(c, card);
  $('.rec-hide', card).onclick = async () => {
    const key = recKey(c);
    recRun?.hidden.add(key);
    dropRec(card);
    await saveHidden([...hiddenRecs().filter((h) => h.key !== key), {
      key, title: recTitle(c), poster: c.poster_path || null, kind: recKind(c),
    }]);
    toast('Hidden. You can bring it back in Settings.');
  };
  $('.rec-watched', card).onclick = () => {
    const watched = statusByKey('watched');
    openForm(null, {
      title: recTitle(c),
      description: (c.overview || '').trim(),
      image_url: posterUrl(c.poster_path, 'w500'),
      category_id: categoryFor(kind)?.id ?? null,
      status_id: watched?.id,
      tmdb_id: c.id,
      tmdb_type: c.media_type === 'movie' ? 'movie' : 'tv',
    });
  };
  return card;
}

// "Add to watchlist": pick a category and confirm; it's saved as Unwatched.
function quickAdd(c, card) {
  const kind = recKind(c);
  const guess = categoryFor(kind)?.id ?? null;
  const panel = el(`
    <div class="confirm pick-cat" role="dialog" aria-modal="true" aria-label="Choose a category">
      <h2>Add to watchlist</h2>
      <p class="muted">${esc(recTitle(c))} — which category?</p>
      <div class="pills">
        ${S.categories.map((cat) => `<button type="button" class="pill pill-btn" data-id="${cat.id}" aria-pressed="${cat.id === guess}">${esc(cat.name)}</button>`).join('')}
        <button type="button" class="pill pill-btn" data-id="" aria-pressed="${!guess}">No category</button>
      </div>
      <div class="btn-row end">
        <button type="button" class="btn ghost no">Cancel</button>
        <button type="button" class="btn primary yes">Confirm</button>
      </div>
    </div>`);
  const m = openModal(panel);
  $('.no', panel).onclick = () => m.close();
  $('.pills', panel).onclick = (e) => {
    const b = e.target.closest('.pill-btn');
    if (b && !yes.disabled) $$('.pill-btn', panel).forEach((x) => x.setAttribute('aria-pressed', x === b));
  };
  const yes = $('.yes', panel);
  yes.focus();
  yes.onclick = async () => {
    yes.disabled = true;
    yes.classList.add('loading');
    try {
      const status = statusByKey('unwatched') ?? S.statuses[0];
      const [saved] = await S.backend.insert('items', [{
        title: recTitle(c),
        description: (c.overview || '').trim() || null,
        image_url: posterUrl(c.poster_path, 'w500'),
        image_path: null,
        category_id: $('.pill-btn[aria-pressed="true"]', panel).dataset.id || null,
        status_id: status?.id ?? null,
        rating: null, note: null, favorite: false,
        tmdb_id: c.id,
        tmdb_type: c.media_type === 'movie' ? 'movie' : 'tv',
      }]);
      upsertItem(saved);
      renderSidebar();
      m.close();
      dropRec(card);
      toast('Added to watchlist');
    } catch (err) {
      yes.disabled = false;
      yes.classList.remove('loading');
      toast(errMsg(err), 'error');
    }
  };
}

// A recommendation that's now in your list fades out of the grid.
async function dropRec(card) {
  if (!card?.isConnected) return;
  recRun?.profile?.inList.add(card.dataset.key);
  await animate(card, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], 260, { fill: 'forwards' }).finished.catch(() => {});
  card.remove();
}
function pruneRecs() {
  const inList = new Set(S.items.map(tmdbRef).filter(Boolean).map((r) => `${r.type}/${r.id}`));
  $$('.rec').forEach((card) => { if (inList.has(card.dataset.key)) dropRec(card); });
}

/* =========================================================
   Statistics
   ========================================================= */
// Pointing at any chart element with data-tip shows its details in the top corner of its panel,
// a spot that is always free, so nothing on the chart gets covered. When that corner is scrolled
// away, they show in the page header, which stays on screen.
function wireTips(root) {
  const readout = (t) => {
    const own = $('.sread', t.closest('.spanel')), head = $('.stats-head', root);
    return own.getBoundingClientRect().top >= Math.max(0, head.getBoundingClientRect().bottom) ? own : $('.sread', head);
  };
  const clear = () => $$('.sread.on', root).forEach((r) => r.classList.remove('on'));
  root.addEventListener('pointerover', (e) => {
    const t = e.target.closest('[data-tip]');
    if (!t) return;
    clear();
    const r = readout(t);
    r.textContent = t.dataset.tip;
    r.classList.add('on');
  });
  root.addEventListener('pointerout', (e) => {
    const t = e.target.closest('[data-tip]');
    if (t && !t.contains(e.relatedTarget)) clear();
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);
const fmtHours = (min) => (min >= 600 ? `${Math.round(min / 60)} h` : min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);

// Without the watched_at column (supabase/004_watched_at.sql not run yet), the last save stands in.
const watchDate = (i) => ('watched_at' in i ? i.watched_at : i.updated_at);

function statsData() {
  const items = S.items;
  const watchedSt = statusByKey('watched');
  const isWatched = (i) => Boolean(watchedSt) && i.status_id === watchedSt.id;
  const rated = items.filter((i) => i.rating != null);
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  // Ratings: 1–10, a half star counts with the whole below it (8.5 → 8).
  const bins = Array.from({ length: 10 }, (_, k) => ({ v: k + 1, n: 0 }));
  rated.forEach((i) => bins[Math.min(9, Math.max(0, Math.floor(i.rating) - 1))].n++);

  const byCat = [
    ...S.categories.map((c) => ({ name: c.name, n: items.filter((i) => i.category_id === c.id).length, id: c.id })),
    { name: 'No category', n: items.filter((i) => !i.category_id).length, id: 'none' },
  ].filter((x) => x.n).sort((a, b) => b.n - a.n);

  // From TMDB (kept on this device): genres, people, running time.
  const genres = new Map(), directors = new Map(), actors = new Map(), seen = new Set();
  let minutes = 0, missing = 0;
  for (const i of items) {
    const ref = tmdbRef(i);
    if (!ref || seen.has(`${ref.type}/${ref.id}`)) continue;
    seen.add(`${ref.type}/${ref.id}`);
    const meta = cachedMeta(ref), people = cachedPeople(ref);
    if (meta === undefined || people === undefined) missing++;
    meta?.genres.forEach((g) => genres.set(g, (genres.get(g) || 0) + 1));
    if (meta && isWatched(i)) minutes += meta.minutes || 0;
    for (const p of people || []) {
      const m = isLead(p) ? directors : actors;
      const e = m.get(p.id) ?? { id: p.id, name: p.name, photo: p.photo, n: 0 };
      e.n++;
      m.set(p.id, e);
    }
  }
  const top = (m, k) => [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, k);

  const months = Array.from({ length: 12 }, (_, k) => ({ d: new Date(now.getFullYear(), now.getMonth() - 11 + k, 1), n: 0 }));
  items.forEach((i) => {
    const c = new Date(i.created_at);
    const k = (c.getFullYear() - months[0].d.getFullYear()) * 12 + c.getMonth() - months[0].d.getMonth();
    if (k >= 0 && k < 12) months[k].n++;
  });

  return {
    total: items.length,
    watched: items.filter(isWatched).length,
    rated: rated.length,
    avg: rated.length ? rated.reduce((s, i) => s + i.rating, 0) / rated.length : null,
    favorites: items.filter((i) => i.favorite).length,
    thisMonth: items.filter((i) => new Date(i.created_at) >= monthStart).length,
    byStatus: S.statuses.map((st) => ({ st, n: items.filter((i) => i.status_id === st.id).length })),
    bins, byCat,
    genres: [...genres].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 6),
    directors: top(directors, 6), actors: top(actors, 6),
    months, minutes, missing,
    lastWatched: items.filter((i) => isWatched(i) && watchDate(i)).sort((a, b) => new Date(watchDate(b)) - new Date(watchDate(a)))[0],
    latest: [...items].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0],
  };
}

// Ring chart by status, in each status's own color, with a 2px gap between segments.
function donutHTML(segs, total) {
  const R = 64, C = 2 * Math.PI * R, GAP = segs.filter((x) => x.n).length > 1 ? 3 : 0;
  let at = 0;
  const arcs = segs.filter((x) => x.n).map((x) => {
    const len = (x.n / total) * C;
    const arc = `<circle r="${R}" cx="80" cy="80" fill="none" stroke="${x.color}" stroke-width="16"
      stroke-dasharray="${Math.max(len - GAP, 0.01)} ${C}" stroke-dashoffset="${-at}" data-tip="${esc(x.label)}: ${x.n} (${pct(x.n, total)}%)"/>`;
    at += len;
    return arc;
  }).join('');
  return `<svg class="donut" viewBox="0 0 160 160" aria-hidden="true">
      <circle r="${R}" cx="80" cy="80" fill="none" stroke="rgb(255 255 255 / .06)" stroke-width="16"/>
      <g transform="rotate(-90 80 80)">${arcs}</g>
    </svg>`;
}

// Vertical bars (ratings, months): each column is a faint track with the value rising from the bottom.
function columnsHTML(cols, cls = '') {
  const max = Math.max(1, ...cols.map((c) => c.n));
  return `<div class="cols ${cls}">${cols.map((c) => `
      <div class="col" data-tip="${esc(c.tip)}">
        <span class="col-n">${c.n || ''}</span>
        <span class="col-track"><span class="col-fill ${c.hot ? 'hot' : ''}" style="height:${c.n ? Math.max(4, (c.n / max) * 100) : 0}%"></span></span>
        <span class="col-label">${esc(c.label)}</span>
      </div>`).join('')}</div>`;
}

// Horizontal bars (categories, genres, people).
function barsHTML(rows, { people = false } = {}) {
  if (!rows.length) return '';
  const max = Math.max(1, ...rows.map((r) => r.n));
  return `<div class="hbars">${rows.map((r) => {
    const tag = people ? 'button type="button"' : 'div';
    return `<${tag} class="hbar ${people ? 'hbar-person' : ''}" ${people ? `data-name="${esc(r.name)}" data-lead="${r.lead ? 1 : 0}"` : ''} data-tip="${esc(r.name)}: ${plural(r.n, 'title')}">
        ${people ? `<span class="hbar-ava">${r.photo ? `<img src="${esc(posterUrl(r.photo, 'w92'))}" alt="" loading="lazy">` : esc(initials(r.name))}</span>` : ''}
        <span class="hbar-main">
          <span class="hbar-top"><span class="hbar-name">${esc(r.name)}</span><span class="hbar-n">${r.n}</span></span>
          <span class="hbar-track"><span class="hbar-fill" style="width:${(r.n / max) * 100}%"></span></span>
        </span>
      </${people ? 'button' : 'div'}>`;
  }).join('')}</div>`;
}

function renderStats() {
  const inner = $('.main-inner');
  if (!inner) return;
  const keepScroll = $('.main')?.scrollTop ?? 0;
  const d = statsData();
  const panel = (title, sub, body, cls = '') => `
    <section class="spanel ${cls}"><div class="spanel-head"><h2>${title}</h2><span class="sread" aria-hidden="true"></span></div>${sub ? `<p class="ssub">${sub}</p>` : ''}${body}</section>`;
  const empty = (text) => `<p class="sempty">${text}</p>`;
  const kpi = (label, value, sub) => `<div class="kpi"><span class="kpi-label">${label}</span><span class="kpi-value">${value}</span><span class="kpi-sub">${sub}</span></div>`;
  const cm = new Date().getMonth();

  const statusSegs = d.byStatus.map(({ st, n }) => ({ label: st.name, n, color: statusColor(st), st }));
  const tmdbNote = d.missing && hasTmdb() ? `<p class="hint stats-loading">Getting genres and cast from TMDB for ${plural(d.missing, 'title')}…</p>` : '';

  inner.innerHTML = `
    ${S.backend.mode === 'local' ? `<div class="preview-banner">Local mode: your list is saved only in this browser.</div>` : ''}
    <header class="main-head stats-head">
      <div><h1>Statistics</h1><p class="stats-sub">Your watchlist in numbers.</p></div>
      <span class="sread" aria-hidden="true"></span>
    </header>
    ${tmdbNote}
    ${!d.total ? `<div class="empty"><p>Add a few titles and your statistics will show up here.</p></div>` : `
    <div class="stats">
      <div class="kpis">
        ${kpi('Titles', d.total, d.thisMonth ? `${d.thisMonth} added this month` : 'in your watchlist')}
        ${kpi('Watched', d.watched, `${pct(d.watched, d.total)}% of your list`)}
        ${kpi('Average rating', d.avg == null ? '–' : `${fmtRating(Math.round(d.avg * 10) / 10)}<span class="kpi-of">/10</span>`, d.rated ? `from ${plural(d.rated, 'rated title')}` : 'nothing rated yet')}
        ${kpi('Favorites', d.favorites, d.favorites ? `${pct(d.favorites, d.total)}% of your list` : 'none yet')}
      </div>
      <div class="sgrid">
        ${panel('By status', 'Where each title stands', `
          <div class="donut-wrap">
            <div class="donut-box">${donutHTML(statusSegs, d.total)}<div class="donut-mid"><b>${d.total}</b><span>${d.total === 1 ? 'title' : 'titles'}</span></div></div>
            <ul class="legend">${statusSegs.map((x) => `
              <li data-tip="${esc(x.label)}: ${x.n} (${pct(x.n, d.total)}%)"><span class="lg-dot" style="background:${x.color}"></span><span class="lg-name">${esc(x.label)}</span><span class="lg-n">${x.n}</span></li>`).join('')}
            </ul>
          </div>`)}
        ${panel('Your ratings', d.rated ? `${plural(d.rated, 'rated title')}, scored 1 to 10` : 'How you score what you watch',
          d.rated ? columnsHTML(d.bins.map((b) => ({ n: b.n, label: String(b.v), tip: `${b.v === 10 ? '10' : `${b.v} – ${b.v}.5`}: ${plural(b.n, 'title')}` }))) : empty('Rate a few titles to see how you score them.'))}
        ${panel('Categories', 'How your list splits up', barsHTML(d.byCat))}
        ${panel('Top genres', 'From TMDB, across your titles', d.genres.length ? barsHTML(d.genres) : empty('Genres appear here for titles picked from TMDB.'))}
        ${panel('Directors', 'Most frequent in your list. Click one to see their titles.',
          d.directors.length ? barsHTML(d.directors.map((p) => ({ ...p, lead: true })), { people: true }) : empty('Directors appear here for titles picked from TMDB.'))}
        ${panel('Actors', 'Most frequent in your list. Click one to see their titles.',
          d.actors.length ? barsHTML(d.actors, { people: true }) : empty('Actors appear here for titles picked from TMDB.'))}
        ${panel('Added over the last year', 'Titles added to your list each month',
          columnsHTML(d.months.map((m, k) => ({ n: m.n, label: MONTHS[m.d.getMonth()], hot: k === 11, tip: `${MONTHS[m.d.getMonth()]} ${m.d.getFullYear()}: ${plural(m.n, 'title')}` })), 'cols-months'), 'wide')}
      </div>
      <div class="facts">
        <div class="fact"><span class="kpi-label">Time watched</span><span class="fact-value">${d.minutes ? `≈ ${fmtHours(d.minutes)}` : '–'}</span><span class="kpi-sub">Running time of everything marked Watched</span></div>
        <div class="fact"><span class="kpi-label">Last watched</span><span class="fact-value">${d.lastWatched ? esc(d.lastWatched.title) : '–'}</span><span class="kpi-sub">${d.lastWatched ? fmtDate(watchDate(d.lastWatched)) : 'Nothing watched yet'}</span></div>
        <div class="fact"><span class="kpi-label">Latest added</span><span class="fact-value">${d.latest ? esc(d.latest.title) : '–'}</span><span class="kpi-sub">${d.latest ? fmtDate(d.latest.created_at) : ''}</span></div>
      </div>
    </div>`}`;

  wireTips(inner);
  // A director or actor opens My Collection filtered to their titles.
  $$('.hbar-person', inner).forEach((b) => (b.onclick = () => {
    S.filters.home = { ...defaultFilters(), [b.dataset.lead === '1' ? 'director' : 'actors']: b.dataset.name };
    S.search = '';
    setTab('home');
    if (isWide()) toggleFilters(true);
  }));
  if (keepScroll) $('.main').scrollTop = keepScroll;
}

/* =========================================================
   Settings
   ========================================================= */
let openPickerId = null;

function renderSettings() {
  const inner = $('.main-inner');
  const name = S.settings.display_name || '';
  const email = S.user?.email || '';
  const accent = S.settings.accent || DEFAULT_ACCENT;
  inner.innerHTML = `
    <header class="main-head"><h1>Settings</h1></header>
    <div class="settings">
      <div class="update-slot" hidden></div>
      <section class="panel">
        <h2>Profile</h2>
        <div class="profile">
          <div class="avatar">${esc(initial(name || email || 'W'))}</div>
          <div class="profile-info">
            <input class="inp s-name" placeholder="Display name" maxlength="40" value="${esc(name)}" aria-label="Display name">
            <div class="muted sm">${S.backend.mode === 'local' ? 'Local mode · saved only in this browser' : esc(email)}</div>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn ghost s-export">${icon('download', { size: 18 })}Export backup</button>
        </div>
      </section>

      ${S.backend.mode === 'supabase' ? `
      <section class="panel">
        <h2>Account</h2>
        <div class="acct">
          <div class="acct-row">
            <div><div class="acct-label">Email</div><div class="acct-val">${esc(email)}</div></div>
          </div>
          <div class="acct-row">
            <div><div class="acct-label">Password</div><div class="acct-val">••••••••</div></div>
            <button type="button" class="btn s-pw">${icon('edit', { size: 17 })}Change</button>
          </div>
          <div class="acct-row">
            <div><div class="acct-label">Session</div><div class="acct-val sm muted">You stay signed in on this device until you sign out.</div></div>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn ghost danger s-signout">${icon('logout', { size: 18 })}Sign out</button>
          <button type="button" class="btn ghost s-signout-all">Sign out on all devices</button>
        </div>
      </section>` : ''}

      <section class="panel">
        <h2>Appearance</h2>
        <div class="srow-label">Secondary color</div>
        <div class="swatches">
          ${ACCENTS.map((c) => `<button type="button" class="swatch" style="--c:${c}" data-c="${c}" aria-label="Color ${c}" aria-pressed="${c === accent.toLowerCase()}"></button>`).join('')}
          <label class="swatch custom" title="Custom color" style="--c:${accent}" aria-pressed="${!ACCENTS.includes(accent.toLowerCase())}">
            <input type="color" value="${accent}" aria-label="Custom color">${icon('plus', { size: 14 })}
          </label>
        </div>
        <div class="srow-label">Sidebar</div>
        <div class="seg" role="group" aria-label="Sidebar size">
          <button type="button" data-v="normal" aria-pressed="${prefs.sidebar === 'normal'}">Icons + names</button>
          <button type="button" data-v="small" aria-pressed="${prefs.sidebar === 'small'}">Icons only</button>
        </div>
      </section>

      <section class="panel">
        <div class="panel-top">
          <h2 id="watch-h">Watch button</h2>
          <button type="button" class="switch w-on" role="switch" aria-labelledby="watch-h" aria-checked="${watchLinks().on}"></button>
        </div>
        <p class="muted sm">A button on each title's card that looks the title up on your favorite site. The first enabled site opens with one click; the others are in the button's menu.</p>
        <div class="slist watch-list"></div>
        <form class="add-row watch-add" novalidate>
          <input class="inp" type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="https://example.com/search?q=fight+club" aria-label="Search link of a site" aria-describedby="watch-help">
          <button type="submit" class="btn">${icon('plus', { size: 18 })}Add</button>
        </form>
        <p class="watch-help sm" id="watch-help" aria-live="polite"></p>
      </section>

      <section class="panel">
        <div class="panel-top">
          <h2 id="track-h">Episode counter</h2>
          <button type="button" class="switch t-on" role="switch" aria-labelledby="track-h" aria-checked="${trackerOn()}"></button>
        </div>
        <p class="muted sm">Shows the season and episode to continue from under each show in Watching and Not fully watched. Turning it off hides the counters and keeps what you've set.</p>
      </section>

      <section class="panel">
        <h2>Tabs</h2>
        <p class="muted sm">Choose which tabs appear in the sidebar. A tab can show one status, one category, or your favorites.</p>
        <div class="slist tab-list"></div>
        <form class="add-row tab-add">
          <select class="inp" aria-label="New tab"></select>
          <button type="submit" class="btn">${icon('plus', { size: 18 })}Add</button>
        </form>
      </section>

      <section class="panel">
        <h2>Categories</h2>
        <div class="slist cat-list"></div>
        <form class="add-row cat-add">
          <input class="inp" placeholder="New category" maxlength="40" aria-label="New category">
          <button type="submit" class="btn">${icon('plus', { size: 18 })}Add</button>
        </form>
      </section>

      <section class="panel">
        <h2>Statuses</h2>
        <p class="muted sm">A status tab uses its status's name and icon. Items set to Unwatched can't be rated.</p>
        <div class="slist st-list"></div>
        <form class="add-row st-add">
          <input class="inp" placeholder="New status" maxlength="40" aria-label="New status">
          <button type="submit" class="btn">${icon('plus', { size: 18 })}Add</button>
        </form>
      </section>
      <details class="panel fold hidden-fold" ${hiddenOpen ? 'open' : ''}>
        <summary><h2>Hidden recommendations</h2>${icon('chevron-down', { size: 18 })}</summary>
        <p class="muted sm">Titles you chose not to see in Recommendations. Show one again and it can come back.</p>
        <div class="slist hidden-list"></div>
      </details>
      <p class="attribution">Movie and show search uses the TMDB API but is not endorsed or certified by TMDB.</p>
      <p class="attribution version-line"></p>
    </div>`;
  paintUpdate();

  // profile
  const nameInp = $('.s-name', inner);
  nameInp.addEventListener('change', async () => {
    try {
      S.settings = await S.backend.saveSettings({ display_name: nameInp.value.trim() || null });
      $('.avatar', inner).textContent = initial(S.settings.display_name || email || 'W');
      toast('Saved');
    } catch (e) { toast(errMsg(e), 'error'); }
  });
  $('.s-export', inner).onclick = exportBackup;
  const so = $('.s-signout', inner);
  if (so) {
    so.onclick = async () => {
      if (await confirmDialog({ title: 'Sign out of this device?', message: "You'll need your password to sign back in here.", confirmLabel: 'Sign out', danger: false })) S.backend.signOut('local');
    };
    $('.s-signout-all', inner).onclick = async () => {
      if (await confirmDialog({ title: 'Sign out everywhere?', message: 'This signs you out on all your devices.', confirmLabel: 'Sign out everywhere', danger: false })) S.backend.signOut('global');
    };
    $('.s-pw', inner).onclick = () => openPasswordModal();
  }

  // accent
  const saveAccent = async (c) => {
    applyAccent(c);
    $$('.swatch[data-c]', inner).forEach((s) => s.setAttribute('aria-pressed', s.dataset.c === c.toLowerCase()));
    const custom = $('.swatch.custom', inner);
    custom.style.setProperty('--c', c);
    custom.setAttribute('aria-pressed', !ACCENTS.includes(c.toLowerCase()));
    try { S.settings = await S.backend.saveSettings({ accent: c.toLowerCase() }); } catch (e) { toast(errMsg(e), 'error'); }
  };
  $$('.swatch[data-c]', inner).forEach((s) => (s.onclick = () => saveAccent(s.dataset.c)));
  const picker = $('.swatch.custom input', inner);
  picker.addEventListener('input', () => applyAccent(picker.value));
  picker.addEventListener('change', () => saveAccent(picker.value));
  $$('.seg [data-v]', inner).forEach((b) => (b.onclick = () => setSidebar(b.dataset.v)));

  // categories
  const catAdd = $('.cat-add', inner);
  catAdd.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = $('input', catAdd), name = inp.value.trim();
    if (!name) return;
    try {
      const [cat] = await S.backend.insert('categories', [{ name, position: nextPos(S.categories) }]);
      S.categories.push(cat);
      inp.value = '';
      renderCatList();
      renderTabList();
    } catch (err) { toast(errMsg(err), 'error'); }
  });

  // statuses
  const stAdd = $('.st-add', inner);
  stAdd.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = $('input', stAdd), name = inp.value.trim();
    if (!name) return;
    try {
      const [st] = await S.backend.insert('statuses', [{ name, icon: 'circle', color: 'muted', position: nextPos(S.statuses) }]);
      S.statuses.push(st);
      inp.value = '';
      renderStatusList();
      renderTabList();
    } catch (err) { toast(errMsg(err), 'error'); }
  });

  $('.tab-add', inner).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('.tab-add select', inner).value;
    if (!v) return;
    const [type, ref] = v.split(':');
    const tab = type === 'favorites' ? { id: 'favorites', type } : { id: v, type, ref };
    try {
      await saveTabs([...tabConfig(), tab]);
      renderTabList();
      renderSidebar();
      toast('Tab added');
    } catch (err) { toast(errMsg(err), 'error'); }
  });

  // episode counter
  $('.t-on', inner).onclick = async (e) => {
    const on = !trackerOn();
    try {
      await saveTracker(on);
      e.target.setAttribute('aria-checked', on);
    } catch (err) { toast(errMsg(err), 'error'); }
  };

  // watch button
  $('.w-on', inner).onclick = async (e) => {
    const w = watchLinks();
    if (await updateWatch({ ...w, on: !w.on })) e.target.setAttribute('aria-checked', !w.on);
  };
  const watchAdd = $('.watch-add', inner), watchInp = $('input', watchAdd), help = $('.watch-help', inner);
  const watchHelp = (error = '') => {
    help.textContent = error || `Search any site for “${SAMPLE}” and paste the link of the results page.`;
    help.classList.toggle('err', Boolean(error));
    watchInp.classList.toggle('invalid', Boolean(error));
  };
  watchHelp();
  watchInp.addEventListener('input', () => watchHelp());
  watchAdd.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { url, error } = parseLink(watchInp.value);
    if (error) return watchHelp(error);
    const w = watchLinks();
    if (w.sites.some((x) => x.url === url)) return watchHelp('This site is already in the list.');
    if (await updateWatch({ ...w, sites: [...w.sites, { id: crypto.randomUUID(), name: siteName(url).slice(0, 24), url, on: true }] })) {
      watchInp.value = '';
      watchHelp();
      toast('Site added');
    }
  });

  renderWatchList();
  renderTabList();
  renderCatList();
  renderStatusList();
  renderHiddenList();
  const fold = $('.hidden-fold', inner);
  fold.addEventListener('toggle', () => { hiddenOpen = fold.open; });
}

async function updateWatch(w) {
  try {
    await saveWatchLinks(w);
    renderWatchList();
    return true;
  } catch (e) { toast(errMsg(e), 'error'); return false; }
}

function renderWatchList() {
  const list = $('.watch-list');
  if (!list) return;
  const { on, sites } = watchLinks();
  list.classList.toggle('off', !on);
  list.innerHTML = sites.map((s, i) => `
    <div class="srow watch-row ${s.on === false ? 'off' : ''}" data-id="${esc(s.id)}">
      <button type="button" class="switch w-site" role="switch" aria-label="Show ${esc(s.name)}" aria-checked="${s.on !== false}"></button>
      <input class="inp w-name" value="${esc(s.name)}" maxlength="24" aria-label="Site name">
      <input class="inp w-url" type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(s.url)}" aria-label="Search link of ${esc(s.name)}">
      <span class="t-actions">
        <a class="icon-btn" href="${esc(buildLink(s.url, SAMPLE))}" target="_blank" rel="noopener noreferrer" aria-label="Try ${esc(s.name)}" title="Try it with “${SAMPLE}”">${icon('external', { size: 18 })}</a>
        <button type="button" class="icon-btn up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icon('chevron-up', { size: 18 })}</button>
        <button type="button" class="icon-btn down" aria-label="Move down" ${i === sites.length - 1 ? 'disabled' : ''}>${icon('chevron-down', { size: 18 })}</button>
        <button type="button" class="icon-btn danger del" aria-label="Remove ${esc(s.name)}">${icon('trash', { size: 18 })}</button>
      </span>
    </div>`).join('');

  $$('.watch-row', list).forEach((row, i) => {
    const s = sites[i];
    // Reads the saved list again each time, so quick edits in a row don't undo each other.
    const change = (fn) => { const w = watchLinks(); return updateWatch({ ...w, sites: fn(w.sites) }); };
    const patch = (p) => change((all) => all.map((x) => (x.id === s.id ? { ...x, ...p } : x)));
    const move = (d) => change((all) => {
      const next = [...all], k = next.findIndex((x) => x.id === s.id);
      [next[k], next[k + d]] = [next[k + d], next[k]];
      return next;
    });
    $('.w-site', row).onclick = () => patch({ on: s.on === false });
    $('.up', row).onclick = () => move(-1);
    $('.down', row).onclick = () => move(1);
    $('.del', row).onclick = () => change((all) => all.filter((x) => x.id !== s.id));
    const name = $('.w-name', row), url = $('.w-url', row);
    [name, url].forEach((inp) => inp.addEventListener('keydown', (e) => e.key === 'Enter' && inp.blur()));
    name.addEventListener('change', async () => {
      const v = name.value.trim();
      if (!v) { name.value = s.name; return; }
      if (await patch({ name: v })) toast('Saved');
    });
    url.addEventListener('change', async () => {
      const res = parseLink(url.value);
      if (res.error) { url.value = s.url; toast(res.error, 'error'); return; }
      if (await patch({ url: res.url })) toast('Saved');
    });
  });
}

/* ---------- updates ---------- */
// The dot on the Settings tab goes away once you've opened Settings for that version.
const updateUnseen = () => { const [r] = newReleases(); return Boolean(r && prefs.updateSeen !== r.version); };

async function lookForUpdate(force = false) {
  const ok = await checkForUpdate({ force });
  if (!$('.app')) return ok;
  paintUpdate();
  if (updateUnseen()) renderSidebar();
  return ok;
}

function paintUpdate() {
  const slot = $('.update-slot'), line = $('.version-line');
  if (!slot || !line) return;
  const news = newReleases(), mine = currentVersion();
  slot.hidden = !news.length;
  slot.innerHTML = news.length ? `
    <section class="panel update-panel">
      <h2>${icon('download', { size: 18 })}Version ${esc(news[0].version)} is available</h2>
      <p class="muted sm">You have version ${esc(mine)}. What's new:</p>
      <ul class="update-notes">${news.flatMap((r) => r.notes).slice(0, 12).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      <p class="muted sm">To update, paste this into an AI assistant that can work with files on your computer, such as Claude Code. Your list and keys stay.</p>
      <pre class="update-prompt" tabindex="0">${esc(UPDATE_PROMPT)}</pre>
      <div class="btn-row">
        <button type="button" class="btn primary u-copy">Copy prompt</button>
        <a class="btn ghost" href="${esc(REPO_URL)}/blob/main/docs/MANUAL_SETUP.md#7-update" target="_blank" rel="noopener noreferrer">Update by hand${icon('external', { size: 16 })}</a>
      </div>
    </section>` : '';
  if (news.length) {
    $('.u-copy', slot).onclick = async () => {
      try {
        await navigator.clipboard.writeText(UPDATE_PROMPT);
        toast('Prompt copied');
      } catch {
        // Copying can be blocked (for example without https): select the text instead.
        getSelection().selectAllChildren($('.update-prompt', slot));
        toast('Press copy: the prompt is selected');
      }
    };
    if (updateUnseen()) {
      prefs.updateSeen = news[0].version;
      savePrefs();
      renderSidebar();
    }
  }
  line.innerHTML = mine ? `Version ${esc(mine)} · <button type="button" class="link-btn u-check">Check for updates</button>` : '';
  const check = $('.u-check', line);
  if (check) check.onclick = async () => {
    check.disabled = true;
    const ok = await lookForUpdate(true);
    if (!ok) { check.disabled = false; toast("Couldn't check for updates. Try again later.", 'error'); }
    else if (newReleases().length) $('.main')?.scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
    else toast('You have the latest version');
  };
}

let hiddenOpen = false;

function renderHiddenList() {
  const list = $('.hidden-list');
  if (!list) return;
  const items = hiddenRecs();
  list.innerHTML = items.length
    ? items.map((h) => `
      <div class="srow hidden-row" data-key="${esc(h.key)}">
        <span class="hid-thumb">${h.poster ? `<img src="${esc(posterUrl(h.poster, 'w92'))}" alt="" loading="lazy">` : ''}</span>
        <span class="hid-text"><span class="t-name">${esc(h.title)}</span><span class="meta">${esc(KIND_LABEL[h.kind] || '')}</span></span>
        <button type="button" class="btn ghost hid-show">Show again</button>
      </div>`).join('')
    : `<p class="muted sm hid-empty">Nothing hidden. Use “Don't show again” on a recommendation to hide it.</p>`;
  $$('.hid-show', list).forEach((b) => (b.onclick = async () => {
    const key = b.closest('.hidden-row').dataset.key;
    b.disabled = true;
    await saveHidden(hiddenRecs().filter((h) => h.key !== key));
    renderHiddenList();
    toast('It can show up in Recommendations again');
  }));
}

let openTabPickerId = null;

function renderTabList() {
  const list = $('.tab-list');
  if (!list) return;
  const tabs = tabsList();
  list.innerHTML = tabs.map((t, i) => `
    <div class="srow" data-id="${esc(t.id)}">
      ${t.type === 'category'
        ? `<button type="button" class="icon-btn st-ico t-ico" aria-label="Change icon" aria-expanded="${openTabPickerId === t.id}">${icon(t.icon, { size: 18 })}</button>`
        : `<span class="t-ico-static" style="color:${t.color || 'var(--text)'}">${icon(t.icon, { size: 18 })}</span>`}
      <span class="t-name">${esc(t.label)}</span>
      <span class="tag">${TAB_TYPE_LABEL[t.type]}</span>
      <span class="t-actions">
        <button type="button" class="icon-btn up" aria-label="Move up" ${i <= 1 ? 'disabled' : ''}>${icon('chevron-up', { size: 18 })}</button>
        <button type="button" class="icon-btn down" aria-label="Move down" ${i === 0 || i === tabs.length - 1 ? 'disabled' : ''}>${icon('chevron-down', { size: 18 })}</button>
        <button type="button" class="icon-btn danger del" aria-label="Remove tab" ${t.type === 'all' ? 'disabled title="My Collection is always shown"' : ''}>${icon('trash', { size: 18 })}</button>
      </span>
    </div>
    ${openTabPickerId === t.id ? `
    <div class="st-picker"><div class="icon-grid" style="--sc:var(--text)">
      ${TAB_ICONS.map((ic) => `<button type="button" data-icon="${ic}" aria-label="${ic}" aria-pressed="${t.icon === ic}">${icon(ic, { size: 18 })}</button>`).join('')}
    </div></div>` : ''}`).join('');

  const update = async (next) => {
    try {
      await saveTabs(next);
      renderTabList();
      renderSidebar();
    } catch (e) { toast(errMsg(e), 'error'); }
  };
  $$('.srow', list).forEach((row) => {
    const cfg = tabConfig();
    const i = cfg.findIndex((t) => t.id === row.dataset.id);
    const swap = (j) => { const next = [...cfg]; [next[i], next[j]] = [next[j], next[i]]; update(next); };
    $('.up', row).onclick = () => swap(i - 1);
    $('.down', row).onclick = () => swap(i + 1);
    $('.del', row).onclick = () => update(cfg.filter((_, k) => k !== i));
    const ico = $('.t-ico', row);
    if (ico) ico.onclick = () => { openTabPickerId = openTabPickerId === cfg[i].id ? null : cfg[i].id; renderTabList(); };
    const picker = row.nextElementSibling?.classList.contains('st-picker') ? row.nextElementSibling : null;
    if (picker) $$('[data-icon]', picker).forEach((b) => (b.onclick = () => update(cfg.map((t, k) => (k === i ? { ...t, icon: b.dataset.icon } : t)))));
  });

  // Options for the "add tab" picker: anything that doesn't have a tab yet.
  const have = new Set(tabs.map((t) => t.id));
  const sts = S.statuses.filter((x) => !have.has(`status:${x.id}`));
  const cats = S.categories.filter((x) => !have.has(`category:${x.id}`));
  const sel = $('.tab-add select');
  sel.innerHTML = `
    ${sts.length ? `<optgroup label="Status">${sts.map((x) => `<option value="status:${x.id}">${esc(x.name)}</option>`).join('')}</optgroup>` : ''}
    ${cats.length ? `<optgroup label="Category">${cats.map((x) => `<option value="category:${x.id}">${esc(x.name)}</option>`).join('')}</optgroup>` : ''}
    ${have.has('favorites') ? '' : '<optgroup label="Other"><option value="favorites">Favorites</option></optgroup>'}`;
  const none = !sel.options.length;
  if (none) sel.innerHTML = '<option value="">Every tab is already added</option>';
  sel.disabled = none;
  $('.tab-add button').disabled = none;
}

function renderCatList() {
  const list = $('.cat-list');
  if (!list) return;
  const count = (id) => S.items.filter((i) => i.category_id === id).length;
  list.innerHTML = S.categories.length
    ? S.categories.map((c) => `
      <div class="srow" data-id="${c.id}">
        <input class="inp pill-inp" value="${esc(c.name)}" maxlength="40" aria-label="Category name">
        <span class="meta">${plural(count(c.id), "item")}</span>
        <button type="button" class="icon-btn danger del" aria-label="Delete ${esc(c.name)}">${icon('trash', { size: 18 })}</button>
      </div>`).join('')
    : '<p class="muted sm">No categories yet.</p>';
  $$('.srow', list).forEach((row) => {
    const cat = catById(row.dataset.id);
    const inp = $('input', row);
    inp.addEventListener('keydown', (e) => e.key === 'Enter' && inp.blur());
    inp.addEventListener('change', async () => {
      const name = inp.value.trim();
      if (!name) { inp.value = cat.name; return; }
      try {
        Object.assign(cat, await S.backend.update('categories', cat.id, { name }));
        renderSidebar();
        renderTabList();
        toast('Saved');
      } catch (e) { inp.value = cat.name; toast(errMsg(e), 'error'); }
    });
    $('.del', row).onclick = async () => {
      const n = count(cat.id);
      const ok = await confirmDialog({
        title: `Delete "${cat.name}"?`,
        message: (n ? `${plural(n, 'item')} will be left without a category.` : '')
          + (tabById(`category:${cat.id}`) ? ' Its tab will be removed too.' : ''),
      });
      if (!ok) return;
      try {
        await S.backend.remove('categories', cat.id);
        S.categories = S.categories.filter((c) => c.id !== cat.id);
        S.items.forEach((i) => { if (i.category_id === cat.id) i.category_id = null; });
        for (const f of Object.values(S.filters)) f.categories = f.categories.filter((x) => x !== cat.id);
        await pruneTabs();
        renderCatList();
        renderTabList();
        renderSidebar();
      } catch (e) { toast(errMsg(e), 'error'); }
    };
  });
}

function renderStatusList() {
  const list = $('.st-list');
  if (!list) return;
  const count = (id) => S.items.filter((i) => i.status_id === id).length;
  list.innerHTML = S.statuses.map((s) => `
    <div class="srow" data-id="${s.id}">
      <button type="button" class="icon-btn st-ico" style="color:${statusColor(s)}" aria-label="Change icon and color" aria-expanded="${openPickerId === s.id}">${icon(s.icon, { size: 18 })}</button>
      <input class="inp" value="${esc(s.name)}" maxlength="40" aria-label="Status name">
      ${tabById(`status:${s.id}`) ? '<span class="tag">Tab</span>' : ''}
      <span class="meta">${plural(count(s.id), "item")}</span>
      <button type="button" class="icon-btn danger del" aria-label="Delete ${esc(s.name)}">${icon('trash', { size: 18 })}</button>
    </div>
    ${openPickerId === s.id ? `
    <div class="st-picker" data-for="${s.id}">
      <div class="icon-grid" style="--sc:${statusColor(s)}">
        ${STATUS_ICONS.map((ic) => `<button type="button" data-icon="${ic}" aria-label="${ic}" aria-pressed="${s.icon === ic}">${icon(ic, { size: 18 })}</button>`).join('')}
      </div>
      <div class="color-row">
        ${STATUS_COLORS.map((c) => `<button type="button" class="swatch" data-color="${c}" style="--c:${colorVar(c)}" aria-label="${c}" aria-pressed="${s.color === c}"></button>`).join('')}
      </div>
    </div>` : ''}`).join('');

  const patchStatus = async (s, patch) => {
    try {
      Object.assign(s, await S.backend.update('statuses', s.id, patch));
      renderStatusList();
      renderTabList();
      renderSidebar();
    } catch (e) { toast(errMsg(e), 'error'); }
  };
  $$('.srow', list).forEach((row) => {
    const s = statusById(row.dataset.id);
    $('.st-ico', row).onclick = () => { openPickerId = openPickerId === s.id ? null : s.id; renderStatusList(); };
    const inp = $('input', row);
    inp.addEventListener('keydown', (e) => e.key === 'Enter' && inp.blur());
    inp.addEventListener('change', () => {
      const name = inp.value.trim();
      if (!name) { inp.value = s.name; return; }
      patchStatus(s, { name });
    });
    $('.del', row).onclick = () => deleteStatus(s);
  });
  $$('.st-picker', list).forEach((pk) => {
    const s = statusById(pk.dataset.for);
    $$('[data-icon]', pk).forEach((b) => (b.onclick = () => patchStatus(s, { icon: b.dataset.icon })));
    $$('[data-color]', pk).forEach((b) => (b.onclick = () => patchStatus(s, { color: b.dataset.color })));
  });
}

async function deleteStatus(s) {
  const others = S.statuses.filter((x) => x.id !== s.id);
  if (!others.length) return toast('You need at least one status.', 'error');
  const n = S.items.filter((i) => i.status_id === s.id).length;
  const tabNote = tabById(`status:${s.id}`) ? ` Its tab will be removed too.` : '';
  const res = await confirmDialog({
    title: `Delete "${s.name}"?`,
    message: (n ? `${plural(n, "item")} ${n === 1 ? "uses" : "use"} this status.` : "") + tabNote,
    select: n ? { label: 'Move those items to', options: others.map((o) => ({ value: o.id, label: o.name })) } : null,
  });
  if (!res) return;
  try {
    if (n) {
      await S.backend.updateWhere('items', 'status_id', s.id, { status_id: res.value });
      S.items.forEach((i) => { if (i.status_id === s.id) i.status_id = res.value; });
    }
    await S.backend.remove('statuses', s.id);
    S.statuses = others;
    for (const f of Object.values(S.filters)) f.statuses = f.statuses.filter((x) => x !== s.id);
    await pruneTabs();
    renderStatusList();
    renderTabList();
    renderSidebar();
  } catch (e) { toast(errMsg(e), 'error'); }
}

function exportBackup() {
  const data = {
    exported_at: new Date().toISOString(),
    categories: S.categories,
    statuses: S.statuses,
    items: S.items.map((i) => ({ ...i, image_url: i.image_url?.startsWith('data:') ? null : i.image_url })),
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `watchlist-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* =========================================================
   Sync when you come back to the app
   ========================================================= */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && $('.app')) lookForUpdate();
});
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !S.user || S.backend?.mode !== 'supabase') return;
  if (Date.now() - S.lastLoad < 15000 || modalStack.length) return;
  try {
    await loadData();
    if (!$('.app')) return;
    renderSidebar();
    if (S.tab === 'stats') renderStats();
    else if (S.tab === 'recs') pruneRecs();
    else if (S.tab !== 'settings') {
      if (!$('.filters')?.contains(document.activeElement)) renderFilters();
      updateGrid();
    }
  } catch { /* offline: keep what's on screen */ }
});

matchMedia('(min-width: 1000px)').addEventListener('change', (e) => {
  if (!$('.app') || isPage()) return;
  toggleFilters(e.matches ? prefs.filtersOpen : false);
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
