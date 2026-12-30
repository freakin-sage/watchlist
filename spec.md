# Watchlist: specification

Describes the app as it is built (version 2.4). Update it when behaviour changes.

## 1. Purpose

A personal watchlist for movies, series and anime: keep track of what you watch, rate it, take notes
and find what to watch next. One list per account; no sharing or social features.

## 2. Constraints

- Static site: HTML, CSS and JavaScript modules. No build step, no server code of its own.
- Free to run: a browser and, optionally, free Supabase, TMDB and static hosting accounts.
- Works on phone and computer screens and can be installed from the browser.
- Keys never go into Git.

## 3. Modes and configuration

`js/config.js` holds empty defaults. `js/config.local.js` (ignored by Git) overrides them.

| Setting | Effect |
|---|---|
| `supabaseUrl`, `supabaseKey` | Both set: **online mode**. Otherwise: **local mode** |
| `tmdbApiKey` | v3 key or v4 read token. Without it, TMDB features are off |
| `language` | Language of TMDB data and of dates (default `en-US`). Does not translate the interface |
| `watchSites` | Search links the watch button starts with (default none), used until the list is changed in Settings |

- **Online mode:** email and password sign-in; data in Supabase, shared between devices.
- **Local mode:** no sign-in; data in this browser's `localStorage`, tied to the exact address.
- Adding `?preview` to the address forces local mode.

## 4. Data

| Entity | Fields |
|---|---|
| Item | title (1–300 characters), description, poster (`image_url`) or own photo (`image_path`), category, status, rating, note, favorite, TMDB id and type, watch date, season and episode to continue from, created and updated times |
| Category | name (1–40), position |
| Status | name (1–40), icon, color, optional built-in key, position |
| Settings | display name, accent color, sidebar tabs, hidden recommendations, watch button sites, episode counter on or off |

- Rating is 0.5–10 in half steps, or empty.
- The watch date is set when an item's status becomes Watched in the form, stays when it is edited, and is
  cleared by Unwatched. Databases without that column (`supabase/004_watched_at.sql` not run) keep
  working and use the updated time instead.
- Databases without the season and episode columns (`supabase/006_progress.sql` not run) keep working, but
  saving a position shows a message to run that file.
- On first run the app creates the categories Movie, Serial and Anime, and the statuses Unwatched,
  Not fully watched, Watching and Watched.
- Deleting a category leaves its items without one. Deleting a status moves its items to another
  status you choose. At least one status must remain.

## 5. Features

### 5.1 Collection

- Sidebar tabs: **My Collection** (everything, always first), plus tabs for statuses, categories and
  Favorites. You choose which and in what order.
- Search by name in My Collection.
- Filters, kept separately for each tab: category, status, rating range, words in the description,
  words in the note, director or creator, actors. Director and actor fields suggest names as you type.
- Sorting: date added (default), alphabet, rating high to low, rating low to high.

### 5.2 Adding and editing

- Typing a name searches TMDB (movies and series). Picking a result fills in the title, poster and
  synopsis and remembers which TMDB title it is.
- Items can also be added by hand, with your own photo.
- A status is required. A title that is already in the list can't be saved again.
- An item with the Unwatched status has no rating, note or favorite mark: saving it as Unwatched
  clears them.
- Deleting asks for confirmation.

### 5.3 Card

Poster (tap to enlarge), title linking to TMDB, category and status, rating, description (your own
text, otherwise the TMDB synopsis), note, director or creator and up to 18 cast members, date added.

**Watch button:** "Watch on (site)" opens that site's search for the title, without the year, in a new
tab. It shows once a site is added in Settings. With several sites enabled, the first is the button and
an arrow beside it lists them all.

**Where to continue:** shows whose status is Watching or Not fully watched have a tracker with the season and
episode to start from next time. It sits under the card in those two tabs, and inside the opened card.
Movies don't have one (by TMDB type, otherwise by category name). Tapping it, or **+1** for the next
episode, opens a window where the season and episode can be changed; nothing is saved until **Confirm**.
With TMDB, the window shows how many episodes the season has, and +1 after the last one moves to the next
season. The number is a hint, not a limit, because some shows are numbered differently elsewhere. The
position is kept when the status changes.

### 5.4 Statistics

Counts and charts from your list: statuses, ratings, categories, titles added in the last 12 months,
and, using TMDB data, genres, directors, actors and time watched. Also the last title watched and the
latest added.
Pointing at a chart shows its details in the panel's top corner, or in the page header when that corner
is scrolled away.

### 5.5 Recommendations

- Needs a TMDB key. Loads more as you scroll.
- Every title in your list feeds one taste profile: genres and topics (TMDB keywords) count most, then
  directors a little, and actors, decade and language slightly. Notes are not used.
- Your rating decides how much a title counts, measured against your own average, and low ratings count
  against. Favorites add to it. Unrated titles are only a hint and never outweigh your ratings.
- Candidates come from searches by your strongest genres and topics, the directors you rate highly, and
  titles TMDB links to the ones you rated well (several of them agreeing counts more than one).
- Each candidate is scored against the whole profile plus its TMDB score. The page avoids showing many
  alike in a row and keeps movies, series and anime in proportion to your taste.
- The line under a title names the traits that fit. With nothing in the list yet, it shows what's popular.
- Filters: type (movies, series, anime), genre and release years.
- **Add to watchlist** asks for a category and, on **Confirm**, saves as Unwatched. **Watched** opens the filled-in
  add form. **Don't show again** hides a title; Settings lists hidden titles so you can restore them.
- Anime means Japanese animation. Categories are matched to types by their names.

### 5.6 Settings

Display name, accent color, watch button, episode counter, tabs, categories, statuses, hidden recommendations and **Export backup**
(a JSON file). Online mode also has password change and sign-out (this device or all devices).

Watch button: on or off as a whole, plus a list of sites you can add, rename, reorder, turn off and
remove. A site is added by pasting its search link; the app finds where the title goes, or you mark the
place with `{title}` (`{title-dashes}` for addresses like `/search/fight-club`). No sites are built in;
`watchSites` in the configuration sets the starting list.
Databases without the column (`supabase/005_watch_links.sql` not run) keep the sites on each device.

Episode counter: on by default. Off hides the season and episode trackers everywhere; saved positions are
kept. Databases without the column (`supabase/007_episode_tracker.sql` not run) keep the setting on each device.

### 5.7 Updates

- `version.json` lists the releases with their notes. The app's own copy is its version; the copy on
  GitHub's `main` is the latest one. The app compares them about once a day.
- When a newer version exists, the Settings tab gets a dot (until Settings is opened) and Settings shows
  what's new, a prompt to copy into an AI assistant, and a link to the manual steps. The app doesn't
  update itself.
- Settings shows the version at the bottom, with **Check for updates**.

## 6. Architecture

| File | Role |
|---|---|
| `index.html`, `css/styles.css` | Page shell and styles |
| `js/app.js` | Interface and app logic |
| `js/db.js` | Two storage backends with the same methods: Supabase and local |
| `js/tmdb.js` | TMDB requests and caching |
| `js/update.js`, `version.json` | Version number, release notes and the update notice |
| `js/links.js` | Watch button links: reading a pasted search link, filling in a title |
| `js/recommend.js` | Recommendation engine: taste profile, candidates, scoring |
| `js/icons.js` | Icons |
| `sw.js`, `manifest.webmanifest` | Offline cache and installing |
| `supabase/` | `schema.sql` and upgrade scripts for older databases |

- TMDB synopsis, cast, genres and keywords are cached in the browser after the first request.
- The service worker is network-first and caches only the app's own files.
- Online, the list reloads when you return to the app.

## 7. Security and privacy

- Row level security on every table: each account reads and changes only its own rows.
- Own photos are in a private storage bucket and shown through links that expire after a week.
- Only the Supabase publishable (anon) key is used, never the service role key.
- Sign-ups should be turned off in Supabase. This is a setup step; the code doesn't enforce it.
- Any key the app uses is visible to whoever can open the deployed site.

- The update check only downloads a public file from GitHub, without the site's address or any data from
  the list.

## 8. Known limits

- The interface is English; other languages require translating the source.
- A backup can't be imported in the app.
- A backup doesn't contain your own photos.
- Local mode doesn't sync, and clearing the browser's site data erases the list.
- Offline, TMDB and Supabase features don't work.
- No automated tests.
