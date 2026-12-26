# Watchlist: manual setup

Setting it up yourself, without an AI assistant. (With one, see the README: it's quicker.)

## 1. Get the code

```bash
git clone https://github.com/freakin-sage/watchlist.git watchlist
cd watchlist
```

## 2. Keys

Create `js/config.local.js` (it's ignored by Git, so your keys stay on your computer):

```js
export const CONFIG = {
  supabaseUrl: '',   // leave empty for local mode
  supabaseKey: '',   // leave empty for local mode
  tmdbApiKey: '',    // https://www.themoviedb.org/settings/api
  language: 'en-US', // language of TMDB data and dates
};
```

- **TMDB:** free account at https://www.themoviedb.org/signup, then
  https://www.themoviedb.org/settings/api → request an API key (Developer). Copy the **API Key**
  (or the longer **API Read Access Token**). Without it, you can still add titles by hand, but search,
  posters, cast and recommendations are off.
- **Supabase:** only for syncing between devices (step 4).

## 3. Run it locally

```bash
python3 -m http.server 8080
```

Open http://localhost:8080. Don't open `index.html` by double-clicking: the scripts won't load.

Without Supabase values the app is in **local mode**: no sign-in or account, and the list is saved only
in this browser, at this exact address. To go online later, add the Supabase values; nothing else changes. Use **Settings → Export backup** now and then. Add `?preview` to the address to try local
mode even when Supabase is set up.

## 4. Online with Supabase (optional)

1. Create a free project at https://supabase.com.
2. **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run**.
3. **Authentication → Users → Add user → Create new user**: your email and a password, tick
   **Auto Confirm User**. Then **Sign In / Providers** → turn off **Allow new users to sign up**.
4. **Project Settings → API Keys**: copy the **Project URL** and the **publishable** key into
   `js/config.local.js`. Never use the `service_role` / secret key.
5. **Authentication → URL Configuration**: set **Site URL** to your site's address and add
   `https://your-address/**` and `http://localhost:8080/**` to **Redirect URLs**. This is where the
   link in a password email sends you.

Password emails: without your own email server (custom SMTP), Supabase sends a **link** and only to your
Supabase account's own email, a few per hour. With custom SMTP you can edit the **Reset password**
template to show `{{ .Token }}` and get a 6-digit **code** instead. The app accepts both.

Free Supabase projects pause after about a week without use: open the dashboard and click **Restore**.

## 5. Put it online

It's a static site with no build step. With the Vercel CLI, from the app folder:

```bash
vercel deploy --prod
```

`.vercelignore` makes sure `js/config.local.js` is uploaded. Other static hosts work too (Netlify,
Cloudflare Pages), as long as `js/config.local.js` is uploaded with the rest. Deploying straight from a
GitHub repository won't include it, because it isn't in the repository.

## 6. Install

- **iPhone:** open your address, then Share → **Add to Home Screen**.
- **Android / computer (Chrome, Edge):** the install icon in the address bar.

## 7. Update

**Settings** shows your version at the bottom, and tells you when a new one is available.

1. Use **Settings → Export backup** and keep a copy of the app folder.
2. In the app folder, get the new version. Your `js/config.local.js` stays.
   ```bash
   git pull origin main
   ```
   Downloaded a ZIP instead? Download the new one and copy its files over the old ones.
3. Online only: in Supabase, **SQL Editor → New query**, run all of `supabase/schema.sql`, then all of
   `supabase/004_watched_at.sql`. Both are safe to run again on an existing list.
4. Online only: deploy again from the same folder (`vercel deploy --prod`), to the same project.
5. Reload the app.

If you translated or changed the app, `git pull` may ask you to commit your changes first or report
conflicts. An AI assistant can sort that out: use the update prompt in the README.

## Translating the interface

The text is written directly in `js/app.js` (plus a few messages in `js/db.js` and `js/tmdb.js`, and the
name in `index.html` and `manifest.webmanifest`). See "Step 1: Language" in `setup/AI_SETUP.md` for what to
change and what to leave alone.
