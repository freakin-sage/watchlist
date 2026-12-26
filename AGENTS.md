# Notes for AI assistants

Watchlist is a static web app (HTML, CSS and JavaScript modules, no build step) for tracking movies,
series and anime, with optional Supabase sync and TMDB data.

- **Setting the app up for someone** (they ask to install, set up or run it, or pasted the prompt from
  the README): follow `setup/AI_SETUP.md` step by step.
- **Updating someone's copy** (they ask for the latest version, or pasted the update prompt): follow
  `setup/AI_UPDATE.md` step by step.
- **Releasing:** when a change for users is ready, add a release at the top of `version.json` (version, date,
  short notes). Once it's on GitHub's `main`, every copy of the app shows the update notice. New database
  columns go in `supabase/schema.sql` as `add column if not exists`, so it stays safe to run again.
- **Keys** live only in `js/config.local.js`, which is ignored by Git. `js/config.js` holds empty
  defaults and is committed: never put keys in it, and never commit `js/config.local.js`.
- **Run locally:** `python3 -m http.server 8080`, then open http://localhost:8080. Add `?preview` to the
  address to use browser-only data even when Supabase is set up.
- **Code:** `js/app.js` (interface), `js/db.js` (Supabase and local backends with the same shape),
  `js/tmdb.js` (TMDB requests and caching), `js/recommend.js` (recommendation engine),
  `js/links.js` (watch button links), `js/update.js` (version and update notice),
  `css/styles.css`, `sw.js` (network-first service worker: bump `CACHE` when changing cached files),
  `supabase/schema.sql` (tables, access rules, storage).
