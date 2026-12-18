# B2F studio concierge

A voice and text assistant for brandedtofilm.com, powered by Rezolve Labs. It answers visitors from the site's own pages, can read its answers aloud, and links to the page each answer came from.

```
visitor's browser ──► this server (secret key, limits, logging) ──► Rezolve Labs
        ▲                                                │
        └──────────── text and audio ◄──────────────────┘
```

The browser never sees the Rezolve key. It talks only to this server.

## What you need

- Node 20.12 or newer. There are no other dependencies and nothing to `npm install`.
- A **new** Rezolve Labs secret key (`rzlb_live_sk_…`). Create it under Dashboard › API Keys. It must be able to call the developer-platform, unstructured-data and voice-audio families. Revoke any key that has been pasted into a chat, email or repository.

## 1. Configure

```bash
cp env.example .env      # then paste your new key into LABS_API_KEY
```

## 2. Check the site's pages (free, no Rezolve calls)

```bash
node setup.mjs --dry-run
```

This reads up to 40 pages of brandedtofilm.com and writes them to `out/site-pages.csv`. Open that file and check that the text is what you want the assistant to know.

## 3. Set up the assistant (uses credits)

```bash
node setup.mjs
```

The script then:

1. Creates a knowledge base called "Branded to Film site pages".
2. Uploads the pages and waits until they are searchable.
3. Picks a voice. It prefers your own voices over public ones, and lists what's available.
4. Creates the "B2F studio concierge" agent.
5. Asks the agent one test question.

It saves every id to `.env`.

Expected cost: about 20 credits per MB of pages (a few pages is about 1 credit) plus 10 credits for the test question. Each charged call prints `credits=` in the log. To use a different voice, set `LABS_VOICE_ID` before you run it. To clone a real voice (500 credits), see Rezolve's "Clone the owner's voice" guide.

## 4. Run the server

```bash
node server.mjs          # http://localhost:8787 shows a demo of the assistant
```

Deploy it to any Node host, such as Render, Railway, Fly.io or a small VPS. Put it behind HTTPS and set `ALLOWED_ORIGINS` to your site's address.

## 5. Put it on the website

Add this where the "Ask us anything" box should go. It's styled to match the redesign:

```html
<link rel="stylesheet" href="https://YOUR-SERVER/widget.css">
<div id="b2f-concierge" data-api="https://YOUR-SERVER"></div>
<script src="https://YOUR-SERVER/widget.js" defer></script>
```

On WordPress, use a Custom HTML block.

## Keeping answers current

After you change pages on the site, run:

```bash
node setup.mjs --refresh
```

It uploads the new pages, waits until they're ready, then removes the old copy. The assistant never goes offline during a refresh.

## What it costs to run

| Action | Credits |
|---|---|
| Each visitor question | 10 |
| Reading an answer aloud | 1 per 100 characters, so a typical answer is 2–4 |
| Opening a chat, checking the key, listing voices | free |

Each visitor is limited to 6 questions a minute and 40 per visit. You can change both limits in `.env`.

## Locations navigator and admin

The site has a location navigator at **/locations**: search, filters by type, style and place, a map, and a page for each location at /locations/<name>. Answers from the assistant link to these pages.

**Load the Kingston Film & Media listings** (once, then whenever you want to refresh them):

```bash
node import-locations.mjs ~/Downloads/kfmc-locations.json
```

Running it again updates the imported listings but keeps any you edited in the admin, and never brings back ones you deleted.

**The admin** is at **/admin**. Set `ADMIN_PASSWORD` in `.env` (10+ characters) and restart the server. You can then:

- Add, edit, hide or delete locations.
- Pin each one on a map.
- Upload photos (JPEG, PNG or WebP, up to 8 MB each). Only upload photos you have the rights to use.
- Keep private notes, which are never shown on the site or given to the assistant.

**The assistant's feed:** the published locations are uploaded to the assistant's knowledge base as `kingston-locations.csv`, alongside the site pages. This happens a few minutes after any admin change, or right away when you press **Sync to assistant** in the admin. You can also run it by hand with `node lib/locsync.mjs`. Uploading is free. Each question about a location still costs the usual 10 credits.

**Public feeds:** other tools can read the published locations at:

- `/feeds/locations.json`
- `/feeds/locations.csv` (the same file the assistant gets)
- `/feeds/locations.md`

## Film & crew navigator

`/films` lists three things in one place:

- **B2F productions** (`data/productions.json`, seeded with Den Mother Crimson and Doom Boogie), edited in `/admin/films`.
- **The local cast & crew directory** (`data/crew.json`), edited in `/admin/films`. A profile is only shown once you tick that the person agreed to be listed. No phone numbers or emails are shown; visitors reach people through B2F.
- **A catalogue from Wikidata** (`data/films-catalog.json`): films and series with a filming location in Ontario, plus Canadian titles since 2010 (both adjustable in the admin), with cast and crew and links to IMDb, Wikipedia and Wikidata. Wikidata is CC0, so it may be republished. IMDb itself is never crawled.

The server updates the catalogue every day at 03:07 (change it in the admin) and once shortly after it starts if the last update is over a day old. The first run reads about 6,000 titles and takes 10 to 30 minutes; later runs read only what was edited. Run it by hand with `node lib/filmsync.mjs` (or `--full` to read everything again).

Catalogue pages are marked `noindex` (thin third-party data); production pages and local profiles are indexed, are in the sitemap and are listed on `/films` for the assistant's crawl.

## Telephone receptionist

A Rezolve Labs voice agent answers calls to your Twilio number. It uses the same voice and the same knowledge (site pages and locations) as the website assistant. It can't transfer calls, take messages or book; when it can't help, it gives callers info@brandedtofilm.com.

You need three things:

1. **A Twilio account and number.** Buy a Canadian (613) number with Voice. You need its Account SID, its auth token and the number in +1 format.
2. **A LiveKit Cloud project** (cloud.livekit.io; free to start). You need its URL (wss://…), an API key and its secret.
3. **A Rezolve plan that includes live sessions.** If setup or a call is refused with `PLAN_FEATURE_NOT_INCLUDED`, your plan doesn't include them.

Fill in the phone section of `.env`, then:

```bash
node phone-setup.mjs --check      # free: checks your settings
node phone-setup.mjs              # creates the receptionist and connects your number
node phone-calls.mjs              # recent calls and what was said
node phone-setup.mjs --disconnect # gives your number back its previous call handling
```

Calls and transcripts also appear in `/admin` under **Phone calls**.

## Files

| File | What it is |
|---|---|
| `server.mjs` | Holds the key and relays chat and speech. Rate-limits visitors and only links to pages it found on the site. |
| `setup.mjs` | Reads the site and creates or refreshes the knowledge base, voice and agent. |
| `lib/labs.mjs` | The Rezolve Labs client. It sends the key in `X-API-KEY`, logs each call and its credits, and never logs the key. |
| `public/widget.js`, `public/widget.css` | The browser widget. Voice input uses the browser's built-in speech recognition (Chrome, Edge, Safari); Firefox users type instead. |
| `routes.json` | Written by setup: the pages that answers are allowed to link to. |
| `public/locations.html`, `public/admin.html` | The location navigator and the admin. |
| `lib/locations.mjs`, `lib/locsync.mjs` | The location store (`data/locations.json`), the feeds, and the upload to the assistant. |
| `import-locations.mjs` | Loads the Kingston Film & Media listings. |
| `data/` | Your locations, sync status and deleted imports. Back this folder up. |
| `phone-setup.mjs`, `phone-calls.mjs` | Set up the telephone receptionist, and read its calls. |

## Hosting on Render

The repository includes `render.yaml`, so Render can set everything up from it.

1. In Render, choose **New → Blueprint** and pick this GitHub repository.
2. Render asks for the secret values: `LABS_API_KEY`, `LABS_AGENT_ID`, `LABS_KB_ID`, `LABS_VOICE_ID`, `ADMIN_PASSWORD` and `MAP_KEY`. Copy them from your `.env`. They are stored in Render only, never in GitHub.
3. Render creates the web service with a 2 GB persistent disk at `/var/data`. Your admin data lives in `/var/data/data` and uploads in `/var/data/uploads`, so deploys never erase them.
4. To bring over what you already saved on your Mac: in your local admin, open **SEO → Site-wide settings → Download backup**. Then sign in to the admin on Render and use **Restore from backup…**. The site restarts itself with your data.
5. Every push to the main branch deploys automatically.

Optional settings (phone, social channels) can be added later under the service's **Environment** tab, using the names in `env.example`.
