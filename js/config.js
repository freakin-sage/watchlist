// Default settings. Don't put keys here: this file is committed to Git.
// Put your own values in js/config.local.js (not committed), for example:
//
//   export const CONFIG = {
//     supabaseUrl: 'https://xxxx.supabase.co',
//     supabaseKey: 'sb_publishable_...',
//     tmdbApiKey: 'your TMDB key',
//     language: 'en-US',
//     watchSites: ['https://example.com/search?q=fight+club'],
//   };
//
// Without Supabase values the app runs in local mode: the list is saved only in this browser.
// Supabase: Project Settings → API (or "API Keys"). Use the publishable / anon key, never the
// service_role / secret key. Your data is protected by the access rules in supabase/schema.sql.
const DEFAULTS = {
  supabaseUrl: '',
  supabaseKey: '',
  // TMDB key (v3 key or v4 read token): search, posters, synopsis, cast and recommendations.
  tmdbApiKey: '',
  // Language of TMDB data (titles, synopses) and dates, as a TMDB language code like 'en-US' or 'de-DE'.
  language: 'en-US',
  // Sites the "Watch on" button starts with, as search links (see Settings → Watch button).
  // Used until the list is changed in Settings.
  watchSites: [],
};

let local = {};
try {
  local = (await import('./config.local.js')).CONFIG || {};
} catch {
  // No config.local.js: use the defaults.
}

export const CONFIG = { ...DEFAULTS, ...local };
