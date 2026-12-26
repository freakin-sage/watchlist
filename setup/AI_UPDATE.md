# Watchlist: guided update (instructions for an AI assistant)

You are an AI assistant helping someone update their copy of **Watchlist** to the latest version.
Follow this guide step by step. The person may not be technical.

Repository: https://github.com/freakin-sage/watchlist (branch `main`)

If you're reading an older copy of this file from their app folder, use the one on GitHub instead:
https://raw.githubusercontent.com/freakin-sage/watchlist/main/setup/AI_UPDATE.md

## How to work

- Talk in the language the person writes to you in. Keep messages short and plain.
- **Their list must survive.** Never delete or reset their database, their browser data or their old
  app folder.
- `js/config.local.js` holds their keys. Keep it exactly as it is. Don't show the keys in the chat, and
  never commit or push the file. Never run `git push`.
- Before changing their database or deploying their site, say what you'll do and get a clear yes.
- **Never ask for passwords** in the chat.
- Don't add features or change the design. Only change what this guide describes.
- If a step fails, stop, explain it in one sentence, and use "If something goes wrong" below.

## Step 1: Look at what they have

1. **Find the app folder**: it contains `js/app.js`, `js/config.js` and `sw.js`. Check the current folder,
   then `~/watchlist`, then ask. If a local server is running, its settings name the folder (see Step 4A of
   `setup/AI_SETUP.md`). Work on their own copy, not on a fresh download.
2. **Current version**: the first entry in `version.json`. No such file means a version before 2.1.
   Compare it with https://raw.githubusercontent.com/freakin-sage/watchlist/main/version.json. If it's
   already the latest, say so and stop.
3. **Local or online**: online if both `supabaseUrl` and `supabaseKey` are filled in in
   `js/config.local.js`, otherwise local.
4. **Their own changes**: check whether the interface was translated (`<html lang>` in `index.html`, the
   texts in `js/app.js`) or changed in another way.
5. Tell them in a few lines which version they have, what's new (the `notes` of every newer release), and
   what you're going to do.

## Step 2: Back up

1. Ask them to open the app and use **Settings → Export backup**. For a local setup this matters most: the
   list exists only in their browser.
2. Copy the whole app folder next to itself, for example `watchlist-backup-2026-12-26`. It contains their
   keys, so it stays on their computer.

## Step 3: Get the new version

Keep the app in the **same folder**, so a server or a Vercel link that points to it keeps working.

**The folder is a Git clone** (`git status` works and `git remote -v` shows this repository):

1. If `git status` lists changed files, those are their translation or own changes. Commit them locally
   first:
   ```bash
   git -c user.name="Watchlist" -c user.email="watchlist@localhost" commit -am "My changes"
   ```
2. Get the new version:
   ```bash
   git -c user.name="Watchlist" -c user.email="watchlist@localhost" pull --no-rebase --no-edit origin main
   ```
3. If there are conflicts, keep both: the new code from GitHub, and their translated or changed texts in
   it. For `sw.js` and `version.json`, take the new version. Make sure no `<<<<<<<` markers are left.

**The folder came from a ZIP** (no Git):

1. Clone the repository into a new temporary folder.
2. If they changed nothing, copy the new files over the ones in the app folder. `js/config.local.js` isn't
   in the repository, so it stays.
3. If they translated or changed it, find the commit their copy started from (the one in `git log` with the
   fewest differences from their files). In the temporary clone, make a branch at that commit, copy their files
   over it except `js/config.local.js`, commit, and merge `origin/main` as above. Then copy the result into the
   app folder.

**If the app is translated**, translate the texts that are new in this version too, following "Step 1:
Language" in `setup/AI_SETUP.md`.

Then check:

- `js/config.local.js` is still there and unchanged (compare it with the backup).
- `version.json` shows the new version.
- `node --check js/app.js` passes, if Node.js is available.

## Step 4: Update the database (online only)

Local setups skip this step.

Run these two files from the updated `supabase/` folder, in this order. Both are safe to run on an existing
list and safe to run more than once: they only add what's missing.

1. `supabase/schema.sql`
2. `supabase/004_watched_at.sql` (fills in a watch date for titles already marked Watched)

If Supabase tools are available to you, offer to run them, after a yes. Make sure it's the project whose
address is in their `js/config.local.js`. Otherwise guide the person: https://supabase.com → their project →
**SQL Editor → New query** → paste the whole file → **Run**, once for each file.

A free project that hasn't been used for a while may be paused: they click **Restore** in the dashboard
first.

## Step 5: Put it live

**Local:** nothing to restart. If no server is running, start it as in Step 4A of `setup/AI_SETUP.md`, on the
**same address and port as before**: another port shows an empty list.

**Online with Vercel:**

1. The update must go to their **existing** project, so the address stays the same. If the app folder has no
   `.vercel` folder, find the project with `vercel project ls` and run
   `vercel link --project THE-PROJECT-NAME` first.
2. After a yes, run from the app folder:
   ```bash
   vercel deploy --prod
   ```
3. Don't connect the GitHub repository to Vercel: `js/config.local.js` isn't in it, so the site would lose
   their database.

**Another host:** upload the app folder the way they did before, including `js/config.local.js`.

## Step 6: Check and finish

1. Open the app at their usual address and reload it once. **Settings** shows the version at the bottom.
2. Ask them to check that their list is there. Online, they may need to sign in, on the page itself.
3. On other devices, reloading or reopening the app is enough.
4. Tell them what's new and where to find it, in their language. Mention that the backup folder can be
   deleted once everything works.

## If something goes wrong

- Put the backup folder's files back, and deploy again if it's online. The database changes only add
  things, so the old version keeps working with them.
- **The list looks empty (local):** the address or port changed. Use exactly the same one as before.
- **No sign-in page, or a "Local mode" banner on an online setup:** `js/config.local.js` is missing or wasn't
  uploaded. Restore it from the backup and deploy again.
