# Watchlist: guided setup (instructions for an AI assistant)

You are an AI assistant helping someone set up **Watchlist**, a personal web app for tracking
movies, series and anime. Follow this guide step by step. The person may not be technical.

Repository: https://github.com/freakin-sage/watchlist

## How to work

- Talk in the language the person writes to you in. Keep messages short and plain. Ask one
  question at a time and wait for the answer.
- Before anything that creates something in one of their accounts (a Supabase project, a Vercel
  deployment, a background service), say what you'll do and get a clear yes.
- **Never ask for passwords** in the chat. They type passwords only on the official website.
- Keys go **only** in `js/config.local.js`. Never put keys in `js/config.js` or any other
  committed file, and never commit or push `js/config.local.js`.
- Only accept a Supabase **publishable** key (starts with `sb_publishable_`) or the legacy **anon**
  key. If they paste a **secret** / **service_role** key (starts with `sb_secret_`, or a JWT whose
  payload says `"role":"service_role"`), don't use it: tell them it gives full access to the
  database, shouldn't be shared, and ask for the publishable key instead.
- If something fails, explain what happened in one sentence and what you'll try next.
- Don't add features or change the design. Only change what this guide describes.

## Step 0: Get the code

You need to be able to read and write files and run commands (for example Claude Code, the Code
tab of the Claude desktop app, Codex or Cursor). If you can't, tell the person this guide needs
an AI assistant with file access, or point them to `docs/MANUAL_SETUP.md`, and stop.

1. If the current folder already contains `js/app.js` and `index.html` of this app, use it.
2. Otherwise ask where to put the app. Suggest a folder in their home folder, such as
   `~/watchlist` (on macOS, avoid Desktop, Documents and Downloads: background services can't
   read those without extra permissions). Then:
   ```bash
   git clone https://github.com/freakin-sage/watchlist.git ~/watchlist
   ```
   Without Git, download and unzip `https://github.com/freakin-sage/watchlist/archive/refs/heads/main.zip`.
3. Check that Python 3 is available (`python3 --version`, or `python --version` / `py --version`
   on Windows). It's used to serve the app locally. If it's missing, help install it from
   https://www.python.org/downloads/ (on macOS, `xcode-select --install` also provides it).

## Step 1: Language

Ask which language they want the app in. English is the default.

If they pick English, set `language: 'en-US'` in Step 3 and skip the rest of this step.

Otherwise, translate the app's interface:

1. **Pick the language code** used by TMDB, such as `de-DE`, `es-ES`, `fr-FR`, `ru-RU`, `uk-UA`,
   `pt-BR`, `ja-JP`. It goes in `js/config.local.js` (Step 3) and controls the language of titles,
   synopses and dates from TMDB.
2. **`index.html`**: set `<html lang="…">` to the short code (for example `de`). Ask whether the
   app name "Watchlist" should stay or be translated; if translated, also change `<title>`,
   `apple-mobile-web-app-title`, and `name` / `short_name` in `manifest.webmanifest`.
3. **`js/app.js`**: translate every piece of text the person sees: headings, buttons, labels,
   placeholders, `aria-label` and `title` attributes, toasts, `confirmDialog` titles and messages,
   empty states, hints, tooltips, the Statistics and Recommendations pages, and settings.
   Also translate the default names in `DEFAULT_CATEGORIES` and `DEFAULT_STATUSES` (only the
   `name` values), `REC_KINDS` and `KIND_LABEL` labels, and the TMDB credit line.
4. **`js/db.js`** and **`js/tmdb.js`**: translate error messages the person can see.
5. **Don't translate** code: variable and function names, object keys (`key: 'watching'`,
   `kind`, `type`), CSS classes, `data-*` values, ids (such as the tab id `home`), URLs, TMDB
   parameters, SQL files, or comments (comments may stay in English).
6. **Category matching**: `catKind` in `js/app.js` recognizes categories by name with a regular
   expression. Add the translated category names to it, so Recommendations still put a new title
   in the right category. Keep the existing words.
7. **Plurals**: `plural(n, word)` adds an English "s". For languages with other plural rules
   (Russian, Ukrainian, Polish, Arabic…), rewrite it with `Intl.PluralRules` and per-word forms so
   every call site still reads correctly.
8. Keep the text short so it fits the existing layout; check long words on narrow (phone) widths.
9. Check the syntax of each changed script, for example `node --check js/app.js` (if Node.js is
   available), then check the app in a browser in Step 4.

The default names are written into the person's list the first time the app starts, so translate
them before the first run. After that, categories and statuses can be renamed in the app.

## Step 2: Local or online

Ask how they want to use it, explaining:

- **Local (this computer only):** the app runs on this computer and the list is saved in this
  browser. No account and no sign-in. Only a TMDB key is needed. It won't sync to a phone. Clearing the browser's site data
  erases the list, so they should use **Settings → Export backup** now and then. Uploaded photos
  are stored in the browser too, which only has a few megabytes; TMDB posters don't use that
  space.
- **Online (any device, synced):** the app gets its own web address and works on a phone and
  computers, with the list stored in their own free Supabase database behind their own login.
  Needs free accounts at Supabase and Vercel.

## Step 3: TMDB key (both ways)

TMDB (The Movie Database) provides search, posters, synopses, cast and recommendations. Give
these instructions:

1. Create a free account at https://www.themoviedb.org/signup and confirm the email.
2. Open https://www.themoviedb.org/settings/api and request an API key: choose **Developer**,
   accept the terms, and fill in the form (personal, non-commercial use; a short description such
   as "Personal watchlist app" is fine).
3. Copy the **API Key** (a 32-character code) and paste it here. The longer **API Read Access
   Token** works too.

Check it (replace KEY; expect HTTP 200):

```bash
curl -s -o /dev/null -w "%{http_code}\n" "https://api.themoviedb.org/3/configuration?api_key=KEY"
```

(For a Read Access Token, send it as `-H "Authorization: Bearer TOKEN"` instead.)

Create `js/config.local.js`:

```js
// Your own keys. This file is not committed to Git (see .gitignore).
export const CONFIG = {
  supabaseUrl: '',
  supabaseKey: '',
  tmdbApiKey: 'THE KEY',
  language: 'en-US', // the code from Step 1
};
```

Confirm it's ignored: `git check-ignore js/config.local.js` should print the path.

## Step 4A: Local

1. Start the app from the app folder:
   ```bash
   python3 -m http.server 8080 --bind 127.0.0.1
   ```
   and open **http://localhost:8080**. Opening `index.html` by double-clicking doesn't work.
2. Check that it loads, shows a "Local mode" banner, and that **+ Add** finds a movie by name.
   If you translated the app, look through every page.
3. **Sign-in and accounts are off in local mode.** With `supabaseUrl` and `supabaseKey` empty in
   `js/config.local.js`, the app has no sign-in screen, no Account section in Settings and no
   sign-out, and it doesn't load the Supabase code at all. Check that the app opens straight to
   the list and that Settings has no Account section. Tell the person there's no login to remember.
   **Don't delete or edit the sign-in code**: it only runs when Supabase keys are set. Keeping it
   lets them switch to online later just by adding keys, and lets `git pull` update cleanly.
4. **Explain one important detail:** the list belongs to the exact address. `localhost:8080`,
   `127.0.0.1:8080` and `localhost:8081` are three different, empty lists. Always use the same
   address.
5. **Keep it always available.** Offer to start the server automatically at login. Ask first.
   Use the absolute path of the app folder and of Python (`which python3` / `where python`).

   **macOS**: create `~/Library/LaunchAgents/com.watchlist.server.plist`:
   ```xml
   <?xml version="1.0" encoding="UTF-8"?>
   <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
   <plist version="1.0">
   <dict>
     <key>Label</key><string>com.watchlist.server</string>
     <key>ProgramArguments</key>
     <array>
       <string>/ABSOLUTE/PATH/TO/python3</string>
       <string>-m</string><string>http.server</string><string>8080</string>
       <string>--bind</string><string>127.0.0.1</string>
       <string>--directory</string><string>/ABSOLUTE/PATH/TO/watchlist</string>
     </array>
     <key>RunAtLoad</key><true/>
     <key>KeepAlive</key><true/>
   </dict>
   </plist>
   ```
   Load it with `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.watchlist.server.plist`.
   To remove it later: `launchctl bootout gui/$(id -u)/com.watchlist.server` and delete the file.

   **Windows**: a task that starts at login without a window:
   ```bat
   schtasks /Create /SC ONLOGON /TN "Watchlist" /TR "\"C:\PATH\TO\pythonw.exe\" -m http.server 8080 --bind 127.0.0.1 --directory \"C:\PATH\TO\watchlist\""
   ```
   Start it now with `schtasks /Run /TN "Watchlist"`. Remove with `schtasks /Delete /TN "Watchlist" /F`.

   **Linux**: a systemd user service at `~/.config/systemd/user/watchlist.service`:
   ```ini
   [Unit]
   Description=Watchlist local server

   [Service]
   ExecStart=/usr/bin/python3 -m http.server 8080 --bind 127.0.0.1 --directory /ABSOLUTE/PATH/TO/watchlist
   Restart=always

   [Install]
   WantedBy=default.target
   ```
   Then `systemctl --user daemon-reload && systemctl --user enable --now watchlist`.

   If the port is taken, pick another one and use it everywhere. Check the address opens after
   setting this up.
6. Suggest installing it as an app: in Chrome or Edge, the install icon in the address bar.

Go to Step 5.

## Step 4B: Online

### Supabase (database and login)

If Supabase tools are available to you (a Supabase MCP server, or the `supabase` CLI after
`supabase login`), offer to do the parts they cover, after a yes. Otherwise guide the person:

1. Sign up at https://supabase.com and create a **New project** (name: `watchlist`; pick the
   region closest to them). They choose a database password on the site and keep it to
   themselves: the app doesn't need it.
2. **SQL Editor → New query**: paste the whole of `supabase/schema.sql` and click **Run**. (Or run
   it yourself with the available tools.) It creates the tables, the access rules (each person
   sees only their own data) and the private storage for photos.
3. **Authentication → Users → Add user → Create new user**: their email and a password, with
   **Auto Confirm User** ticked. They type the password on the site.
4. **Authentication → Sign In / Providers**: turn off **Allow new users to sign up**, so nobody
   else can create an account in their app.
5. **Project Settings → API Keys**: ask them to paste the **Project URL**
   (`https://xxxx.supabase.co`) and the **publishable** key. Put them in `js/config.local.js`.
6. Start the app locally (Step 4A, step 1) and have them sign in at http://localhost:8080 to
   check the connection.

### Vercel (the web address)

1. If the `vercel` CLI is installed, check `vercel whoami`. If it isn't installed or logged in,
   offer `npm i -g vercel` (needs Node.js) and `vercel login` (they log in in the browser).
2. After a yes, deploy from the app folder:
   ```bash
   vercel deploy --prod
   ```
   Accept the defaults (no build command, output is the folder itself). The project name becomes
   part of the address. `.vercelignore` makes sure `js/config.local.js` is uploaded, because the
   app needs it.
3. **Don't** connect the GitHub repository to Vercel for deployment: the repository has no
   `js/config.local.js`, so that copy would run without their database.
4. Open the address and check that sign-in works.
5. Back in Supabase, **Authentication → URL Configuration**: set **Site URL** to the new address
   and add `https://THE-ADDRESS/**` and `http://localhost:8080/**` to **Redirect URLs** (used by
   password emails).
6. Optional: a nicer address in Vercel → the project → **Settings → Domains** (a free
   `name.vercel.app` if it's available). Update the Supabase URLs if it changes.
7. Install it on the phone: open the address in the phone's browser and choose **Add to Home
   Screen** (Safari or Chrome on iPhone, Chrome on Android). On a computer, use the install icon
   in Chrome's address bar.

Notes for them: free Supabase projects pause after about a week without use (open the Supabase
dashboard and click **Restore**). Supabase's built-in email sender only sends a few emails an
hour, and only to the project owner's email address unless they set up their own email (SMTP).

To update the site after changes: run `vercel deploy --prod` again from the app folder.

## Step 5: Finish

Congratulate them warmly, give them their address (local or online), and a short guide in their
language, adjusted to what they set up:

- **Add a title**: **+ Add**, type the name, pick it from the TMDB results. Poster, year and
  synopsis fill in; choose a category, status and rating, add a note if they like.
- **Open a card**: click a poster. Click the poster again to see it large; the title links to
  TMDB; the card shows cast and director.
- **Find things**: the sidebar tabs, search, and **Filters** (category, status, rating, words in
  the description or note, director, actors) with sorting.
- **Statistics**: charts and numbers about their list.
- **Recommendations**: picks based on their list, with optional filters (type, genre, years).
  **Add to watchlist** saves a title as
  unwatched, **Watched** opens it pre-filled, and they can hide titles they don't want.
- **Settings**: accent colour, tabs, categories and statuses, **Export backup**.
- Local mode: export a backup now and then. Online: sign in with the email and password they
  created; it stays signed in on each device.

## Updating later

To get a newer version: `git pull` in the app folder (their `js/config.local.js` stays). If the
app was translated, the pull may conflict with the translated files; resolve it by keeping their
translations and applying the new changes. For online setups, run any new SQL files in
`supabase/` that they haven't run yet, then `vercel deploy --prod`.
