# Watchlist: setup

## 1. Database (once)
Supabase dashboard → **SQL Editor** → New query → paste all of `supabase/schema.sql` → **Run**.

Already ran it before tabs were added? Run `supabase/002_tabs.sql` once too (one line).

## 2. Your account (email + password)
Supabase → **Authentication → Users → Add user → Create new user**: your email + a password,
tick **Auto Confirm User**. Then **Sign In / Providers** → turn off **Allow new users to sign up**.

**Authentication → URL Configuration → Redirect URLs**: add `http://localhost:5173/**` (and later your live site's
address). This is where the link in a password email sends you.

Password emails: without custom SMTP, Supabase sends a **link** (open it on the same device). With custom SMTP
you can edit the **Reset password** template to show `{{ .Token }}` and you'll get a 6-digit **code** instead.
The app accepts both. Note: without custom SMTP, Supabase only delivers to your Supabase account's own email.

## 3. Keys
Supabase → **Project Settings → API** (or **API Keys**). Copy into `js/config.js`:
- `supabaseUrl`: Project URL (`https://xxxx.supabase.co`)
- `supabaseKey`: **anon** / **publishable** key

Never use the `service_role` / secret key.

## 4. Put it online
Any free static host works (Netlify, Cloudflare Pages, GitHub Pages). Upload this folder as is: no build step.

## 5. Install
- **iPhone (Chrome):** Share icon in the address bar → **Add to Home Screen**.
- **Mac (Chrome):** install icon in the address bar, or ⋮ → Cast, save, and share → **Install page as app**.

## Running locally
```bash
python3 -m http.server 5173
```
Then open http://localhost:5173. Add `?preview` to the address (or leave the keys empty) to use preview mode, which saves only in that browser.

## Notes
- Free Supabase projects pause after ~1 week without use. Open the dashboard and click **Restore**.
- Supabase's built-in email sender only sends a few emails per hour. That's fine for one person.
- Settings → **Export backup** downloads your whole list as JSON.
