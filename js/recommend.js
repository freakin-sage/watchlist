// The recommendation engine: what your list says about your taste, where to look for new
// titles, and how well each one fits. No interface code here; js/app.js draws the page.
//
// 1. buildProfile: every title in your list adds to (or takes from) a score for each of its
//    genres, topics (TMDB keywords), directors, actors, its decade and its language. Your
//    rating decides how much. All titles go into one profile. Notes are never read.
// 2. roundOf: lists of candidates from TMDB. They only decide what gets considered.
// 3. scoreOf: how well a candidate fits the whole profile.
// 4. pickBatch: the best ones, varied and in proportion to what you like to watch.
import { tmdbGet } from './tmdb.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* ---------- genres ---------- */
// TMDB joins some genres for series ("Sci-Fi & Fantasy"). Splitting them into the movie ones
// lets what you like in movies count for series, and the other way round.
const TV_GENRES = { 10759: [28, 12], 10765: [878, 14], 10768: [10752], 10762: [10751] };
const ANIMATION = 16;
export const canonGenres = (ids) => [...new Set((ids || []).flatMap((id) => TV_GENRES[id] ?? [id]))];
// Back to the ids TMDB uses for this type of title.
const genresFor = (type, canon, lists) => (type === 'movie'
  ? canon.filter((id) => lists.movie.has(id))
  : [...lists.tv.keys()].filter((id) => canonGenres([id]).some((g) => canon.includes(g))));

/* ---------- kinds ---------- */
// Anime = Japanese animation (film or series).
export const recKind = (r) => (r.genre_ids?.includes(ANIMATION) && r.original_language === 'ja' ? 'anime' : r.media_type === 'movie' ? 'movie' : 'series');
const KINDS = ['movie', 'series', 'anime'];

/* ---------- 1. taste profile ---------- */
// Keywords that say how a title was made or released, not what it is about.
const PRODUCTION = /stinger|^based on|^sequel$|^prequel$|^remake$|^reboot$|^spin[- ]?off$|woman director|^anime$|^cartoon$|^live action|^miniseries$|^short film$|^imax$|^3d$|^black and white$/;
// Keywords that repeat a genre, and the tone labels TMDB puts on some titles but not others.
const VAGUE = new Set(`action,adventure,comedy,crime,drama,fantasy,horror,mystery,romance,science fiction,sci-fi,suspense,thriller,
absurd,admiring,adoring,aggressive,amused,angry,antagonistic,anxious,appreciative,approving,ardent,arrogant,assertive,audacious,awestruck,
baffled,bewildered,bitter,bold,callous,calm,candid,casual,cautionary,celebratory,cheerful,clinical,comforting,commanding,compassionate,complex,
complicated,conceited,condescending,confused,contemptuous,critical,cruel,curious,cynical,defiant,demeaning,depressing,derisive,desperate,detached,
didactic,dignified,direct,disapproving,disdainful,disgusted,disheartening,disrespectful,distressing,disturbed,dramatic,dreary,dubious,earnest,
egotistical,emotional,empathetic,enchant,encouraging,enraged,enthusiastic,euphoric,evasive,excited,exhilarated,exuberant,factual,familiar,farcical,
foreboding,forceful,formal,frantic,frightened,frustrated,gentle,ghoulish,grand,grim,hard,harsh,hilarious,hopeful,hopeless,horrified,hostile,
impassioned,incredulous,indifferent,inspirational,intense,intimate,ironic,irreverent,joyful,joyous,lighthearted,loving,malicious,matter of fact,
mean spirited,meditative,melodramatic,mischievous,mocking,mournful,nervous,nostalgic,ominous,optimistic,outrageous,patronizing,pessimistic,
playful,powerful,pretentious,provocative,questioning,reflective,relaxed,reverent,ridiculous,romantic,sad,sarcastic,sardonic,scathing,sentimental,
serious,shocking,sincere,sinister,skeptical,solemn,somber,straightforward,subdued,suspenseful,sympathetic,tense,thoughtful,tragic,understated,
urgent,vibrant,vindictive,violent,whimsical,wistful,witty,wonder,zealous`.split(',').map((x) => x.trim()));
const isTopic = (name) => !PRODUCTION.test(name) && !VAGUE.has(name);

// Adds up weights per trait. Dividing by √n means a trait you rate highly every time beats one
// that is merely common in your list. `rare` traits (topics, people) seen once count for half
// of that, as one title says little about them.
function tally(rare = false) {
  const m = new Map();
  return {
    add(id, w, name = '') {
      const e = m.get(id) ?? { id, name, sum: 0, n: 0 };
      e.sum += w; e.n++;
      m.set(id, e);
    },
    finish() {
      for (const e of m.values()) e.v = (e.sum / Math.sqrt(e.n + 2)) * (rare ? e.n / (e.n + 1) : 1);
      const top = Math.max(1e-6, ...[...m.values()].map((e) => Math.abs(e.v)));
      for (const e of m.values()) e.v /= top;
      return m;
    },
  };
}
const strongest = (m, min = 0) => [...m.values()].filter((e) => e.v > min).sort((a, b) => b.v - a.v);
const decade = (year) => (year ? Math.floor(year / 10) * 10 : null);

// entries: [{ ref, kind, rating, favorite, watched, meta, people: [{ id, name, lead }] }]
export function buildProfile(entries, genres) {
  // Ratings are read against your own average, so an 8 means more from a strict rater.
  // Slightly below average is neutral: you chose to watch it, after all.
  const rated = entries.filter((e) => e.rating != null);
  const average = (rated.reduce((s, e) => s + e.rating, 0) + 6.5 * 5) / (rated.length + 5);
  const neutral = clamp(average - 1, 4.5, 7);
  const ratingWeight = (r) => (r >= neutral ? (r - neutral) / (10 - neutral) : (r - neutral) / (neutral - 0.5));
  // Unrated titles are a hint about your interests. Together they never outweigh your ratings.
  const liked = rated.reduce((s, e) => s + Math.max(0, ratingWeight(e.rating)), 0);
  const unratedWeight = rated.length ? Math.min(0.12, (0.4 * liked) / Math.max(1, entries.length - rated.length)) : 0.12;
  const weightOf = (e) => {
    const w = e.rating != null ? ratingWeight(e.rating) : unratedWeight * (e.watched ? 1.5 : 1);
    return e.favorite ? Math.max(w, 0) + 0.35 : w;
  };

  const t = { genres: tally(), topics: tally(true), directors: tally(true), actors: tally(true), decades: tally(), langs: tally() };
  const kinds = { movie: 0, series: 0, anime: 0 };
  const seeds = [];
  for (const e of entries) {
    const w = weightOf(e);
    if (e.kind) kinds[e.kind] += Math.max(w, 0.03);
    if (!e.ref) continue;
    if (w > 0) seeds.push({ ref: e.ref, w, sure: e.rating != null || e.favorite });
    if (e.meta) {
      canonGenres(e.meta.genreIds).forEach((g) => t.genres.add(g, w));
      (e.meta.keywords || []).map(([id, name]) => [id, name.trim().toLowerCase()]).filter(([, name]) => isTopic(name))
        .forEach(([id, name]) => t.topics.add(id, w, name));
      if (e.meta.year) t.decades.add(decade(e.meta.year), w);
      if (e.meta.lang) t.langs.add(e.meta.lang, w);
    }
    const people = e.people || [];
    people.filter((x) => x.lead).forEach((x) => t.directors.add(x.id, w, x.name));
    people.filter((x) => !x.lead).slice(0, 5).forEach((x) => t.actors.add(x.id, w, x.name));
  }
  const p = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.finish()]));
  const total = KINDS.reduce((s, k) => s + kinds[k], 0);
  // Every kind keeps a small share, so the page never shuts one out entirely.
  p.kinds = Object.fromEntries(KINDS.map((k) => [k, total ? 0.05 + 0.85 * (kinds[k] / total) : 1 / 3]));
  // Titles to ask TMDB "people who liked this also liked" about: the ones you rated well.
  seeds.sort((a, b) => b.w - a.w);
  const sure = seeds.filter((s) => s.sure && s.w >= 0.2);
  p.seeds = (sure.length >= 5 ? sure : seeds).slice(0, 30);
  p.lists = genres;
  p.cold = !p.seeds.length;
  return p;
}

// How much you like a genre as TMDB names it (used to order the genre filter).
export function genreAffinity(p, id) {
  const v = canonGenres([id]).map((g) => p.genres.get(g)?.v || 0);
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/* ---------- 2. where to look ---------- */
export const ROUNDS = 20;

// One round of requests. The first covers your whole profile; later ones go deeper, so
// scrolling doesn't run dry. `votes`: being on this list is itself a sign of a good match.
// filters: { kinds, genres (canonical ids), years: [from, to] | null }
export function roundOf(p, filters, round) {
  const out = [];
  const page = String(round + 1);
  const kinds = filters.kinds.length ? filters.kinds : KINDS.filter((k) => p.cold || p.kinds[k] >= 0.1);
  const topGenres = strongest(p.genres, 0.2).map((g) => g.id).filter((g) => g !== ANIMATION);
  const topics = strongest(p.topics, 0.15).slice(0, 25).map((k) => k.id);

  const discover = (type, kind, { any = [], all = [], words = [], sort = 'popularity.desc' }) => {
    const best = sort.startsWith('vote_average');
    const q = {
      sort_by: sort, include_adult: 'false', page,
      'vote_count.gte': type === 'movie' ? (best ? 500 : 150) : best ? 150 : 60,
    };
    let need = genresFor(type, all, p.lists), some = genresFor(type, any, p.lists);
    if (filters.genres.length) { need = []; some = genresFor(type, filters.genres, p.lists); }
    if (filters.genres.length && !some.length) return;
    if (kind === 'anime') {
      // TMDB can't mix "all of" and "any of", and anime needs Animation: the topics and
      // the score take care of the rest.
      need = [ANIMATION, ...(filters.genres.length === 1 ? some : need).filter((g) => g !== ANIMATION)];
      some = [];
      q.with_original_language = 'ja';
    } else if (kind === 'series' && !filters.genres.includes(ANIMATION)) q.without_genres = String(ANIMATION);
    if (need.length) q.with_genres = need.join(',');
    else if (some.length) q.with_genres = some.join('|');
    if (words.length) q.with_keywords = words.join('|');
    if (filters.years) {
      const k = type === 'movie' ? 'primary_release_date' : 'first_air_date';
      q[`${k}.gte`] = `${filters.years[0]}-01-01`;
      q[`${k}.lte`] = `${filters.years[1]}-12-31`;
    }
    out.push({ load: () => tmdbGet(`/discover/${type}`, q).then((d) => (d.results || []).map((r) => ({ ...r, media_type: type }))) });
  };

  for (const kind of kinds) {
    for (const type of kind === 'movie' ? ['movie'] : kind === 'series' ? ['tv'] : ['tv', 'movie']) {
      if (topics.length) {
        discover(type, kind, { any: topGenres.slice(0, 5), words: topics });
        discover(type, kind, { any: topGenres.slice(0, 5), words: topics, sort: 'vote_average.desc' });
      }
      if (topGenres.length > 1) discover(type, kind, { all: topGenres.slice(0, 2), sort: 'vote_average.desc' });
      if (!topics.length || round > 0) discover(type, kind, { any: topGenres.slice(0, 4) });
    }
  }
  if (round < 2) {
    p.seeds.forEach((s) => out.push({
      votes: s.w,
      load: () => tmdbGet(`/${s.ref.type}/${s.ref.id}/recommendations`, { page })
        .then((d) => (d.results || []).map((r) => ({ ...r, media_type: r.media_type || s.ref.type }))),
    }));
  }
  if (round === 0) {
    strongest(p.directors, 0.4).slice(0, 5).forEach((x) => out.push({
      load: () => tmdbGet(`/person/${x.id}/combined_credits`).then((d) => (d.crew || [])
        .filter((c) => c.job === 'Director' || c.job === 'Creator')
        .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).slice(0, 15)),
    }));
  }
  if (p.cold) out.push({ votes: 0.6, load: () => tmdbGet('/trending/all/week', { page }).then((d) => d.results || []) });
  return out;
}

/* ---------- 3. how well a title fits ---------- */
const WEIGHTS = { genres: 0.3, topics: 0.32, similar: 0.22, quality: 0.2, directors: 0.1, actors: 0.04, decade: 0.04, lang: 0.04 };

// How many of your well-rated titles lead to this one. The biggest single vote counts half,
// so something several of your favorites agree on beats the closest match to just one.
function agreement(votes) {
  if (!votes?.length) return 0;
  const x = votes.reduce((a, b) => a + b, 0) - Math.max(...votes) / 2;
  return x / (x + 0.7);
}

// c.features (topics, directors, actors) is filled in for the most promising candidates.
export function scoreOf(c, p) {
  const g = canonGenres(c.genre_ids).map((id) => p.genres.get(id)?.v || 0);
  const f = c.features;
  const best = (ids, m) => (ids || []).reduce((top, id) => {
    const v = m.get(id)?.v || 0;
    return Math.abs(v) > Math.abs(top) ? v : top;
  }, 0);
  const topicSum = (f?.topics || []).reduce((s, id) => s + (p.topics.get(id)?.v || 0), 0);
  // Few votes pull the TMDB score towards an ordinary 6.6, so a 9.5 from ten people doesn't win.
  const n = c.vote_count || 0;
  const fair = (n * (c.vote_average || 0) + 200 * 6.6) / (n + 200);
  const year = Number((c.release_date || c.first_air_date || '').slice(0, 4));
  return WEIGHTS.genres * (g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0)
    + WEIGHTS.topics * Math.tanh(topicSum / 1.5 / Math.sqrt(Math.max(8, f?.topics?.length || 0) / 8))
    + WEIGHTS.similar * agreement(c.votes)
    + WEIGHTS.quality * (clamp((fair - 6.6) / 1.6, -1, 1) - (n < 40 ? 0.5 : 0))
    + WEIGHTS.directors * best(f?.directors, p.directors)
    + WEIGHTS.actors * best(f?.actors, p.actors)
    + WEIGHTS.decade * (p.decades.get(decade(year))?.v || 0)
    + WEIGHTS.lang * (p.langs.get(c.original_language)?.v || 0);
}

// The traits of this title you like most, for the line under it.
export function matchedTraits(c, p) {
  const names = c.media_type === 'movie' ? p.lists.movie : p.lists.tv;
  const genres = (c.genre_ids || []).filter((id) => id !== ANIMATION && genreAffinity(p, id) > 0.3 && names.has(id))
    .sort((a, b) => genreAffinity(p, b) - genreAffinity(p, a)).slice(0, 2).map((id) => names.get(id));
  const top = (ids, m, min, k) => (ids || []).map((id) => m.get(id)).filter((e) => e?.name && e.v > min)
    .sort((a, b) => b.v - a.v).slice(0, k).map((e) => e.name);
  const people = top(c.features?.directors, p.directors, 0.3, 1);
  return [...genres, ...top(c.features?.topics, p.topics, 0.2, 2 - people.length), ...people];
}

/* ---------- 4. choosing what to show ---------- */
const overlap = (a, b) => {
  if (!a?.length || !b?.length) return 0;
  const set = new Set(b);
  return a.filter((x) => set.has(x)).length / Math.min(a.length, b.length);
};
const likeness = (a, b) => 0.4 * overlap(canonGenres(a.genre_ids), canonGenres(b.genre_ids)) + 0.6 * overlap(a.features?.topics, b.features?.topics);

// Takes the best title, then the best of what's left that isn't more of the same, and so on.
// shown: what is already on the page, in order.
export function pickBatch(candidates, p, shown, size) {
  const left = candidates.map((c) => ({ c, score: scoreOf(c, p) }));
  const all = [...shown], out = [];
  const count = { movie: 0, series: 0, anime: 0 };
  all.forEach((c) => count[recKind(c)]++);
  while (out.length < size && left.length) {
    const recent = all.slice(-size);
    let at = 0, top = -Infinity;
    left.forEach(({ c, score }, i) => {
      const kind = recKind(c);
      const same = recent.reduce((m, x) => Math.max(m, likeness(c, x)), 0);
      const series = c.features?.collection && all.some((x) => x.features?.collection === c.features.collection);
      // Keeps the mix of movies, series and anime close to how much you like each.
      const balance = p.kinds[kind] - count[kind] / Math.max(1, all.length);
      const v = score - 0.18 * same + 0.2 * balance - (series ? 0.4 : 0);
      if (v > top) { top = v; at = i; }
    });
    const [{ c }] = left.splice(at, 1);
    out.push(c);
    all.push(c);
    count[recKind(c)]++;
  }
  return out;
}
