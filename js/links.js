// "Watch on" links: turns a site's search address into a template and fills in a title.
// A template holds {title} (words joined by + or %20) or {title-dashes} (words-joined-by-dashes).
const SLOT = /\{title(-dashes)?\}/;
// A search copied from the site for this name shows exactly where the title goes.
export const SAMPLE = 'Fight Club';
const SAMPLE_RE = /fight(\+|%20|\s|-)club/i;
// Otherwise the usual names of a search field in an address: ?q=…, ?query=…
const QUERY_RE = /([?&](?:q|query|search|search_query|s|keyword|keywords|term|title|k|text)=)[^&#]*/i;

// "Fight Club (1999)" and "Lost (2004–2010)" are searched without the years.
const plainTitle = (t) => String(t ?? '').replace(/\s*\(\d{4}(?:\s*[–-]\s*(?:\d{4})?)?\)\s*$/, '').trim() || String(t ?? '').trim();

const webAddress = (s) => {
  try {
    const u = new URL(s);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u : null;
  } catch { return null; }
};

export function buildLink(template, title) {
  const name = plainTitle(title);
  return template.replace(SLOT, (slot, dashes, at) => {
    if (dashes) return encodeURIComponent(name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''));
    const enc = encodeURIComponent(name);
    return template.slice(0, at).includes('?') ? enc.replace(/%20/g, '+') : enc;
  });
}

// Reads what was pasted. Returns { url } (a template) or { error }.
export function parseLink(input) {
  let s = String(input ?? '').trim();
  if (!s) return { error: 'Paste a search link first.' };
  if (!/^[a-z][a-z\d+.-]*:/i.test(s)) s = `https://${s}`;
  s = s.replace(/%7B(title(?:-dashes)?)%7D/gi, '{$1}');
  if (!SLOT.test(s)) {
    if (SAMPLE_RE.test(s)) s = s.replace(SAMPLE_RE, (_, sep) => (sep === '-' ? '{title-dashes}' : '{title}'));
    else s = s.replace(QUERY_RE, '$1{title}');
  }
  const u = webAddress(s.replace(SLOT, 'x'));
  if (!u) return { error: "That doesn't look like a web address." };
  // The title may only go after the site's name, never into it.
  if (u.hostname !== webAddress(s.replace(SLOT, 'y'))?.hostname) return { error: "The title can't be part of the site's name." };
  if (!SLOT.test(s)) return { error: `Can't tell where the title goes. Search the site for “${SAMPLE}” and paste that link, or put {title} in its place.` };
  return { url: s };
}

export const linkHost = (template) => webAddress(template.replace(SLOT, 'x'))?.hostname.replace(/^www\./, '') ?? '';

// "www.some-site.com" → "Some-site"
export function siteName(template) {
  const parts = linkHost(template).split('.');
  const generic = parts.length > 2 && /^(com?|org|net|gov|edu)$/.test(parts.at(-2)) ? 3 : 2;
  const n = parts.at(-generic) || parts[0] || 'Site';
  return n[0].toUpperCase() + n.slice(1);
}
