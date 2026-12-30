// Data layer. Two backends with the same shape:
//  - supabase: synced between devices (used when config has URL + key)
//  - local:    preview mode, saved in this browser only
const SUPABASE_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.116.0/+esm';

export async function createBackend(cfg) {
  // Adding ?preview to the address forces the browser-only mode (handy for trying things out).
  const forcePreview = new URLSearchParams(location.search).has('preview');
  const ok = !forcePreview && cfg.supabaseUrl?.startsWith('https://') && cfg.supabaseKey;
  return ok ? supabaseBackend(cfg) : localBackend();
}

async function supabaseBackend(cfg) {
  // A password-reset email link brings you back with "#...type=recovery" (or an error) in the address.
  const hash = new URLSearchParams(location.hash.slice(1));
  const recovery = hash.get('type') === 'recovery';
  const urlError = hash.get('error_description');
  if (urlError) history.replaceState(null, '', location.pathname + location.search);

  const { createClient } = await import(SUPABASE_CDN);
  const sb = createClient(cfg.supabaseUrl.trim(), cfg.supabaseKey.trim(), {
    // persistSession keeps you signed in on this device until you sign out.
    // "implicit" lets an email link work even when it opens in a different browser/app than the one that asked.
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
  });
  const redirectTo = location.origin + location.pathname;
  const unwrap = ({ data, error }) => {
    if (error) throw error;
    return data;
  };
  let uid = null;
  // A database that hasn't run supabase/004_watched_at.sql has no watched_at column. PostgREST
  // then refuses the whole row (PGRST204), so it's sent again without the watch date.
  const write = async (rows, send) => {
    const res = await send(rows);
    if (res.error?.code !== 'PGRST204' || !res.error.message?.includes('watched_at')) return unwrap(res);
    const strip = ({ watched_at, ...rest }) => rest;
    return unwrap(await send(Array.isArray(rows) ? rows.map(strip) : strip(rows)));
  };

  return {
    mode: 'supabase',
    recovery,
    urlError,
    async getSession() {
      const { data } = await sb.auth.getSession();
      uid = data.session?.user?.id ?? null;
      return data.session;
    },
    onAuthChange(cb) {
      sb.auth.onAuthStateChange((event, session) => {
        uid = session?.user?.id ?? null;
        cb(event, session);
      });
    },
    async signIn(email, password) {
      const data = unwrap(await sb.auth.signInWithPassword({ email, password }));
      uid = data.user?.id ?? null;
      return data.session;
    },
    // Emails a password-reset message (a code if the template has {{ .Token }}, otherwise a link).
    async sendPasswordEmail(email) {
      unwrap(await sb.auth.resetPasswordForEmail(email, { redirectTo }));
    },
    // Checks the emailed code; on success you're signed in and allowed to set a new password.
    async verifyPasswordCode(email, token) {
      const data = unwrap(await sb.auth.verifyOtp({ email, token, type: 'recovery' }));
      uid = data.user?.id ?? null;
      return data.session;
    },
    async setPassword(password) {
      unwrap(await sb.auth.updateUser({ password }));
    },
    async signOut(scope = 'local') {
      await sb.auth.signOut({ scope });
    },
    async loadAll() {
      const [c, s, i, st] = await Promise.all([
        sb.from('categories').select('*').order('position').order('created_at'),
        sb.from('statuses').select('*').order('position').order('created_at'),
        sb.from('items').select('*').order('created_at', { ascending: false }),
        sb.from('settings').select('*').maybeSingle(),
      ]);
      return { categories: unwrap(c), statuses: unwrap(s), items: unwrap(i), settings: unwrap(st) };
    },
    async insert(table, rows) {
      return write(rows, (r) => sb.from(table).insert(r).select());
    },
    async update(table, id, patch) {
      return write(patch, (r) => sb.from(table).update(r).eq('id', id).select().single());
    },
    async updateWhere(table, column, value, patch) {
      unwrap(await sb.from(table).update(patch).eq(column, value));
    },
    async remove(table, id) {
      unwrap(await sb.from(table).delete().eq('id', id));
    },
    async saveSettings(patch) {
      return unwrap(await sb.from('settings').upsert({ user_id: uid, ...patch }).select().single());
    },
    async uploadImage(blob) {
      const path = `${uid}/${crypto.randomUUID()}.jpg`;
      unwrap(await sb.storage.from('covers').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }));
      return { image_path: path };
    },
    async removeImage(path) {
      await sb.storage.from('covers').remove([path]);
    },
    async signedUrls(paths) {
      const data = unwrap(await sb.storage.from('covers').createSignedUrls(paths, 60 * 60 * 24 * 7));
      return data.map((x) => ({ path: x.path, url: x.signedUrl }));
    },
  };
}

function localBackend() {
  const KEY = 'watchlist-preview-v1';
  const DEFAULTS = {
    items: {
      description: null, image_url: null, image_path: null, category_id: null, status_id: null,
      rating: null, note: null, favorite: false, tmdb_id: null, tmdb_type: null, watched_at: null,
      next_season: null, next_episode: null,
    },
    categories: { position: 0 },
    statuses: { icon: 'circle', color: 'muted', key: null, position: 0 },
  };
  let db;
  try {
    db = JSON.parse(localStorage.getItem(KEY));
  } catch {
    db = null;
  }
  db ||= { categories: [], statuses: [], items: [], settings: null };
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch {
      throw new Error('Browser storage is full. Try a smaller photo.');
    }
  };
  const now = () => new Date().toISOString();
  const clone = (x) => JSON.parse(JSON.stringify(x));

  return {
    mode: 'local',
    async loadAll() {
      return clone(db);
    },
    async insert(table, rows) {
      const list = (Array.isArray(rows) ? rows : [rows]).map((r) => ({
        id: crypto.randomUUID(),
        created_at: now(),
        ...(table === 'items' ? { updated_at: now() } : {}),
        ...DEFAULTS[table],
        ...r,
      }));
      db[table].push(...list);
      save();
      return clone(list);
    },
    async update(table, id, patch) {
      const row = db[table].find((x) => x.id === id);
      if (!row) throw new Error('Not found');
      Object.assign(row, patch, table === 'items' ? { updated_at: now() } : {});
      save();
      return clone(row);
    },
    async updateWhere(table, column, value, patch) {
      db[table].filter((x) => x[column] === value).forEach((x) => Object.assign(x, patch));
      save();
    },
    async remove(table, id) {
      db[table] = db[table].filter((x) => x.id !== id);
      if (table === 'categories') db.items.forEach((i) => i.category_id === id && (i.category_id = null));
      if (table === 'statuses') db.items.forEach((i) => i.status_id === id && (i.status_id = null));
      save();
    },
    async saveSettings(patch) {
      db.settings = { accent: '#e5484d', display_name: null, ...(db.settings || {}), ...patch };
      save();
      return clone(db.settings);
    },
    async uploadImage(blob) {
      const url = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(new Error('Could not read the image'));
        r.readAsDataURL(blob);
      });
      return { image_url: url };
    },
    async removeImage() {},
    async signedUrls() {
      return [];
    },
  };
}
