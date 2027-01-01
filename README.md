# Recipe Box

Personal phone-first recipe search over your HelloFresh cards (and later, web recipes).

Recipes, ratings, notes, and edits live in **Neon Postgres** so they persist on Vercel.

## Setup

1. Create a free [Neon](https://console.neon.tech) project and copy the connection string.
2. Install and configure env:

```bash
npm install
copy .env.example .env.local
```

Set `DATABASE_URL` (required), `OPENAI_API_KEY` (URL and photo import), `AUTH_SECRET`, and `SITE_PASSWORD`. Optionally set `SITE_PASSWORD_2` for a second household password.

3. Create the table and load existing JSON:

```bash
npm run db:push
npm run db:seed
npm run dev
```

Open the local URL on your phone (same Wi-Fi) or use the browser. Add to Home Screen from Safari/Chrome for an app-like feel.

Search and handwritten recipes work without an API key. **Paste URL** and **Photo** import need `OPENAI_API_KEY`.

## Add recipes

Use the **Add** tab in the app: paste a recipe URL, photograph a recipe card or book page, or type title / ingredients / steps. URL import also picks the dish photo from the page (the AI chooses among the page's recipe, share and article images) and shows it on the review screen, where you can change, refocus or remove it. Photo import reads the recipe text only — add a dish photo on the review screen before you save. After save, the detail page can still edit ingredients, steps, ratings, and notes.

## Offline use

Open the app once with a connection while signed in. After that it opens without one, with every recipe and its photo, the calendar, categories and the shopping list. Shopping list, calendar, favourite, pin, rating and note changes made offline sync the next time the app is open and connected. Adding, importing and editing recipes needs a connection. Photos download in the background after the first open, in the lighter of the two sizes.

- `app/sw.ts`: service worker that saves the app itself. Built by `npm run build` only, so test offline with `NEXT_DEPLOYMENT_ID=test npm run build && npm start`, not `npm run dev`. The ID makes script addresses carry `?dpl=`, as they do on Vercel. Browsers only allow it on HTTPS or `localhost`.
- `lib/recipe-store.ts` and `lib/local-db.ts`: the copy of the household's data on the phone.
- `lib/photo-cache.ts`: the photos saved on the phone.
- `lib/sync-status.ts`: what the "Offline · 3 changes waiting" line shows.
- `lib/op-queue.ts`: changes waiting to be sent, oldest first. If two phones change the same thing, the last to sync wins.

## Add more HelloFresh PDFs

1. Drop `pork.pdf` / `veggie.pdf` (or any `*.pdf`) into `data/pdfs/`
2. `pip install -r requirements.txt`
3. `python scripts/ingest.py --force`  (or omit `--force` to skip PDFs already extracted)
4. `npm run db:seed` to upsert into Neon (existing notes/ratings are kept)

Each PDF page is treated as one recipe card.

## Check HelloFresh recipes against the printed cards

The automated PDF reading sometimes dropped text (IMPORTANT safety notes, tips, whole sentences) or misread ingredients. `data/hf-cards/*.json` holds hand-checked transcriptions of the scanned card backs. Recipes are matched to cards by ingredients and method text, since the backs carry no title.

```bash
npm run hf:review                  # dry run: lists every difference, writes nothing
npm run hf:review -- --apply       # restores steps and ingredients from the cards
```

`--apply` backs up every row it changes to `backups/` first, writes them in one transaction, and prints the command to undo it (`npm run hf:review -- --restore backups/<file>`). The app's edit form saves ingredients, pantry and steps whenever you save a recipe (even just a new title), so unchanged copies are cleared to let the fix show; your title, rating and notes stay. Steps or ingredients you really changed in the app are kept, and the report shows how they differ from the card; add `--replace-edits` to use the card instead. `--files` runs the same review on `data/recipes/*.json`.

## Check basket prices (trial)

`npm run price:proof` prices five recipes as one Sainsbury's shop, in whole packs, for 2 people (`npm run price:proof -- 4` for 4). It doesn't touch the app or the database. Prices, pack sizes and sachet weights are in `data/pricing/sainsburys-proof.json`; correct them there from a receipt. The sums are in `lib/basket.ts`.

## Deploy

On Vercel, set `DATABASE_URL`, `OPENAI_API_KEY`, `AUTH_SECRET`, and `SITE_PASSWORD` (plus optional `SITE_PASSWORD_2`). Generate `AUTH_SECRET` with `openssl rand -base64 32`. After deploy, the site asks for the household password; the session stays valid for 90 days on that browser or Home Screen app.
