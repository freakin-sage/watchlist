import { CONFIG } from './config.js';

const API = 'https://api.themoviedb.org/3';

export const hasTmdb = () => Boolean(CONFIG.tmdbApiKey?.trim());

// Works with either a v3 api key or a v4 read token (a token is much longer).
function tmdbFetch(path, params, signal) {
  const key = CONFIG.tmdbApiKey.trim();
  const isToken = key.length > 40;
  const query = new URLSearchParams(params);
  if (!isToken) query.set('api_key', key);
  const send = () => fetch(`${API}${path}?${query}`, {
    signal,
    headers: isToken ? { Authorization: `Bearer ${key}` } : {},
  });
  // Too many requests at once: wait as long as TMDB asks (at least a second), then try again once.
  return send().then((res) => (res.status === 429
    ? new Promise((done) => setTimeout(done, 1000 * Math.min(10, Number(res.headers.get('retry-after')) || 1))).then(send)
    : res));
}

// Search movies and TV shows by name. Returns up to 8 results.
export async function searchTmdb(query, signal) {
  const res = await tmdbFetch('/search/multi', { query, include_adult: 'false', language: CONFIG.language || 'en-US', page: '1' }, signal);
  if (!res.ok) throw new Error(`TMDB search failed (${res.status})`);
  const data = await res.json();
  return (data.results || [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 8)
    .map((r) => ({
      id: r.id,
      type: r.media_type,
      title: r.title || r.name || '',
      year: (r.release_date || r.first_air_date || '').slice(0, 4),
      poster: r.poster_path || null,
      overview: (r.overview || '').trim(),
    }));
}

export const posterUrl = (path, size = 'w500') => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);
export const tmdbPageUrl = (r) => `https://www.themoviedb.org/${r.type}/${r.id}`;
export const TMDB_LINK_RE = /https:\/\/www\.themoviedb\.org\/(?:movie|tv)\/\d+\S*/;

// Description text without TMDB page links (the link now lives on the title).
export const stripTmdbLinks = (text) =>
  (text || '').replace(new RegExp(TMDB_LINK_RE.source, 'g'), '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// Which TMDB title an item points to: saved when picked from search,
// otherwise read from a TMDB link in its description (older items).
export function tmdbRef(item) {
  if (item.tmdb_id && (item.tmdb_type === 'movie' || item.tmdb_type === 'tv')) return { type: item.tmdb_type, id: item.tmdb_id };
  const m = item.description?.match(/themoviedb\.org\/(movie|tv)\/(\d+)/);
  return m ? { type: m[1], id: Number(m[2]) } : null;
}

// What a card shows from TMDB beyond the poster: the synopsis ("Overview") and the people
// (director or creator first, then the cast). One request fetches both; both are kept on
// this device afterwards, so a card opens with them instantly next time.
const OVERVIEW_KEY = 'wl-overview-v1';
const PEOPLE_KEY = 'wl-people-v1';
// Genres, running time (minutes; for a series, all episodes), keywords, language and year:
// used by Statistics and Recommendations.
const META_KEY = 'wl-meta-v2';
try { localStorage.removeItem('wl-meta-v1'); } catch { /* fine */ }
const stores = {};
const store = (key) => {
  if (!stores[key]) {
    try { stores[key] = JSON.parse(localStorage.getItem(key)) || {}; } catch { stores[key] = {}; }
  }
  return stores[key];
};
const remember = (key, ref, value) => {
  store(key)[`${ref.type}/${ref.id}`] = value;
  try { localStorage.setItem(key, JSON.stringify(stores[key])); } catch { /* storage full: just refetch next time */ }
};

// undefined = not fetched yet, '' / [] = TMDB has none.
export const cachedOverview = (ref) => store(OVERVIEW_KEY)[`${ref.type}/${ref.id}`];
export const cachedPeople = (ref) => store(PEOPLE_KEY)[`${ref.type}/${ref.id}`];
export const cachedMeta = (ref) => store(META_KEY)[`${ref.type}/${ref.id}`];

const person = (p, role, lead = false) => ({ id: p.id, name: p.name, photo: p.profile_path || null, role: role || '', lead });
const MAX_CAST = 18;
// TMDB calls the list "keywords" for movies and "results" for series.
const keywordsOf = (d) => d.keywords?.keywords || d.keywords?.results || [];

const inflight = new Map();
function fetchDetails(ref) {
  const k = `${ref.type}/${ref.id}`;
  if (!inflight.has(k)) {
    const extra = ref.type === 'tv' ? 'aggregate_credits' : 'credits';
    const job = tmdbFetch(`/${ref.type}/${ref.id}`, { language: CONFIG.language || 'en-US', append_to_response: `${extra},keywords` })
      .then(async (res) => {
        if (!res.ok && res.status !== 404) throw new Error(`TMDB request failed (${res.status})`);
        const d = res.ok ? await res.json() : {};
        const lead = ref.type === 'tv'
          ? (d.created_by || []).map((p) => person(p, 'Creator', true))
          : (d.credits?.crew || []).filter((c) => c.job === 'Director').map((p) => person(p, 'Director', true));
        const cast = ref.type === 'tv'
          ? (d.aggregate_credits?.cast || []).map((p) => person(p, p.roles?.[0]?.character))
          : (d.credits?.cast || []).map((p) => person(p, p.character));
        const seen = new Set();
        const people = [...lead.filter((p) => !seen.has(p.id) && seen.add(p.id)), ...cast.slice(0, MAX_CAST)];
        const overview = (d.overview || '').trim();
        const episodeMinutes = d.episode_run_time?.[0] || d.last_episode_to_air?.runtime || 0;
        const meta = {
          genres: (d.genres || []).map((g) => g.name),
          genreIds: (d.genres || []).map((g) => g.id),
          keywords: keywordsOf(d).map((k) => [k.id, k.name]),
          lang: d.original_language || '',
          year: Number((d.release_date || d.first_air_date || '').slice(0, 4)) || null,
          minutes: ref.type === 'tv' ? episodeMinutes * (d.number_of_episodes || 0) : d.runtime || 0,
        };
        remember(OVERVIEW_KEY, ref, overview);
        remember(PEOPLE_KEY, ref, people);
        remember(META_KEY, ref, meta);
        return { overview, people, meta };
      })
      .finally(() => inflight.delete(k));
    inflight.set(k, job);
  }
  return inflight.get(k);
}

export const fetchOverview = (ref) => fetchDetails(ref).then((d) => d.overview);
export const fetchPeople = (ref) => fetchDetails(ref).then((d) => d.people);
export const fetchAllDetails = fetchDetails;
export const personUrl = (id) => `https://www.themoviedb.org/person/${id}`;

// Plain GET against TMDB, remembered for this visit (recommendation lists, discover pages).
const getCache = new Map();
export function tmdbGet(path, params = {}) {
  const k = `${path}?${new URLSearchParams(params)}`;
  if (!getCache.has(k)) {
    const job = tmdbFetch(path, { language: CONFIG.language || 'en-US', ...params }).then((res) => {
      if (!res.ok) throw new Error(`TMDB request failed (${res.status})`);
      return res.json();
    });
    job.catch(() => getCache.delete(k));
    getCache.set(k, job);
  }
  return getCache.get(k);
}

// Season number → how many episodes it has (specials left out).
export const fetchSeasons = (id) => tmdbGet(`/tv/${id}`).then((d) =>
  new Map((d.seasons || []).filter((s) => s.season_number > 0).map((s) => [s.season_number, s.episode_count])));

// What a recommendation candidate is about and who made it, as ids. The latest ones are kept
// on this device, so the page opens faster next time.
const FEATURES_KEY = 'wl-rec-features-v1';
const MAX_FEATURES = 800;
let featuresTimer = null;
export async function fetchFeatures(ref) {
  const k = `${ref.type}/${ref.id}`;
  const known = store(FEATURES_KEY);
  if (known[k]) return known[k];
  const res = await tmdbFetch(`/${k}`, { append_to_response: 'keywords,credits' });
  if (!res.ok) throw new Error(`TMDB request failed (${res.status})`);
  const d = await res.json();
  const lead = ref.type === 'tv' ? d.created_by || [] : (d.credits?.crew || []).filter((c) => c.job === 'Director');
  known[k] = {
    topics: keywordsOf(d).map((x) => x.id),
    directors: [...new Set(lead.map((x) => x.id))],
    actors: (d.credits?.cast || []).slice(0, 5).map((x) => x.id),
    collection: d.belongs_to_collection?.id ?? null,
  };
  clearTimeout(featuresTimer);
  featuresTimer = setTimeout(() => {
    Object.keys(known).slice(0, -MAX_FEATURES).forEach((old) => delete known[old]);
    try { localStorage.setItem(FEATURES_KEY, JSON.stringify(known)); } catch { /* storage full */ }
  }, 800);
  return known[k];
}

// Genre id → name for movies and series (TMDB uses different ids for each).
let genreJob = null;
export function genreLists() {
  genreJob ??= Promise.all([tmdbGet('/genre/movie/list'), tmdbGet('/genre/tv/list')])
    .then(([m, t]) => ({
      movie: new Map((m.genres || []).map((g) => [g.id, g.name])),
      tv: new Map((t.genres || []).map((g) => [g.id, g.name])),
    }))
    .catch((e) => { genreJob = null; throw e; });
  return genreJob;
}
