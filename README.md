# Watchlist

A personal watchlist for movies, series, anime, etc. Track what you watch, rate it, take notes, browse
your collection by status and category, see statistics, and get recommendations based on your taste.

It's a small static web app: plain HTML, CSS and JavaScript, no build step, no server code. Run it on
your own computer, or put it online with your own free database to sync it between your phone and
computers.

## Features

- **Your collection:** sidebar tabs by status and category, search, and filters by rating, description
  and note words, director and actors.
- **Add by name:** search TMDB and get the poster, year, synopsis, genres and cast filled in.
- **Cards:** a large poster, synopsis, your note, rating, and the cast with links to TMDB.
- **Where you stopped:** the season and episode to continue from, under each show you're partway through.
- **Watch button:** jump from a card to the title's search on any site you add in Settings.
- **Statistics:** charts and numbers about your list.
- **Recommendations:** an endless feed that combines your ratings, favorite genres, topics and directors,
  with filters, one-click adding, and a list of titles you've hidden.
- **Your own setup:** custom categories, statuses, tabs and accent colour; export a backup any time.
- **Works like an app:** install it on your phone and computer from the browser.

## Set it up with AI (recommended)

You need an AI assistant that can work with files and run commands on your computer, such as
[Claude Code](https://claude.com/claude-code) (also in the Code tab of the Claude desktop app), Codex or
Cursor. Paste this into it:

```text
Set up the Watchlist app for me: https://github.com/freakin-sage/watchlist
Follow the setup guide in setup/AI_SETUP.md of that repository, step by step.
```

The assistant will:

1. Ask which **language** you want the app in, and translate the interface if it isn't English.
2. Ask whether you want it **local** (on this computer only) or **online** (synced between devices).
3. Help you get a free **TMDB** key, which powers search, posters and recommendations.
4. **Local:** set it up so it's always available at a `localhost` address.
   **Online:** help you connect your own free **Supabase** database and deploy to **Vercel**, doing it
   for you if their command-line tools are already logged in.
5. Show you how to use it.

You type passwords only on the official websites, never in the chat.

## Update to the latest version

Already have Watchlist? Paste this into your AI assistant:

```text
Update my Watchlist app to the latest version from https://github.com/freakin-sage/watchlist
Follow setup/AI_UPDATE.md from that repository, step by step.
```

It backs up your copy, gets the new version, updates your database and site if you use Watchlist online,
and keeps your keys, your list and your translation. To do it by hand, see
[Update](docs/MANUAL_SETUP.md#7-update) in the manual guide.

From version 2.1, the app tells you in **Settings** when a new version is available.

## Set it up yourself

See [docs/MANUAL_SETUP.md](docs/MANUAL_SETUP.md). The short version:

```bash
git clone https://github.com/freakin-sage/watchlist.git watchlist
cd watchlist
python3 -m http.server 8080
```

Then open http://localhost:8080. Without any keys it runs in local mode: no sign-in, saved in this browser. Add your
keys in `js/config.local.js` to turn on TMDB and syncing.

## What you need

| | Local | Online |
|---|---|---|
| TMDB account (free) | Needed for search, posters, cast, recommendations | Same |
| Supabase account (free) | Not needed | Stores your list, with your own login |
| Vercel account (free) | Not needed | Hosts the site (any static host works) |
| Python 3 | Runs the local server | Only for testing locally |
| Sign-in | None | Your own email and password |

## Privacy

Your keys stay in `js/config.local.js` on your computer; it isn't part of this repository. Online, your
list is in your own Supabase project, protected by your login and database access rules (each user sees
only their own rows), with sign-ups turned off so nobody else can create an account. Local mode stores
everything in your browser. About once a day the app downloads the latest version number from GitHub to
tell you about updates; nothing about you or your list is sent.

## Project structure

```text
index.html, manifest.webmanifest, sw.js   app shell, install info, offline support
css/styles.css                            all styles
js/app.js                                 the interface
js/db.js                                  Supabase and local storage
js/tmdb.js                                TMDB search and details
js/update.js                              version number and update notice
js/links.js                               links of the watch button
js/recommend.js                           the recommendation engine
js/config.js                              default settings (keys go in js/config.local.js)
supabase/                                 database schema and upgrade scripts
setup/AI_SETUP.md                         setup guide for AI assistants
setup/AI_UPDATE.md                        update guide for AI assistants
version.json                              version number and what's new in each release
docs/MANUAL_SETUP.md                      setup guide for people
```

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB. Movie and show data and images
come from [The Movie Database (TMDB)](https://www.themoviedb.org/) that you set up by yourself with your own personal non-commercial API key.

## License

[GPL-3.0](LICENSE). You can use, change and share it; if you share a changed version, it must stay under
the same license with its source code available.
