# Google Places setup

The app now gets restaurants from Google, with real photos, ratings and addresses. If Google isn't set up or fails, it uses the built-in backup list instead and tells the host why. So nothing breaks while you're doing these steps.

OpenStreetMap has been removed: its public servers kept failing.

Takes about 20 minutes. Do it **in this order**: the database step must come before anyone runs the new app, or creating a room will fail.

---

## 1. Database (Supabase)
SQL Editor → New query → paste `supabase/003_google_places.sql` → **Run**.
(Run `002_receipts_and_payments.sql` first if you haven't yet.)

## 2. Get a key: pick one

### Option A: Maps Demo Key (no card, recommended to start)
1. Go to https://developers.google.com/maps/demo-key and sign in with a **personal Gmail**. Google Workspace accounts, which includes your Taylor's student account, can't get one.
2. Click **Get a Demo Key**, accept the terms, and copy the key. It's also emailed to you.

What you get and don't get:
- ✅ Accurate restaurants from Google, with addresses, and Mamak search
- ❌ **No photos.** Google leaves user-submitted photos and reviews out of the demo key, so cards show the cuisine emoji. Ratings may be missing too: Google doesn't say. The function handles this by itself and asks again without them.
- There's a **daily limit**. When it's hit, usage pauses until the next day: no charges, and the app uses the backup list meanwhile.
- It's meant for prototyping and testing, which fits a student project. If the key is refused on your account, your location may not be eligible. Use Option B.

Skip to step 3.

### Option B: Standard key (card required, gets photos and ratings)
Also works with a personal Gmail.

**1. Project.** Go to https://console.cloud.google.com → project picker → **New project** → `makan-mana` → Create.

**2. Billing.** ☰ → **Billing** → link a billing account (add your card). Then **Budgets & alerts** → Create budget → **RM 5**, alerts at 50%, 90%, 100%.

Free amounts each month, per type of request:

| What the app does | Free per month | Used |
|---|---|---|
| Restaurant search, including ratings | 1,000 | 1 per room created |
| Restaurant photo | 1,000 | Up to 8 per room |

**3. API and key.**
- ☰ → **APIs & Services** → **Library** → **Places API (New)** → **Enable**. It must say **(New)**.
- **Credentials** → **Create credentials** → **API key**. Edit it: **API restrictions** → *Restrict key* → only **Places API (New)**. Leave *Application restrictions* as None (the key only lives in Supabase).

**4. Daily caps (this is what guarantees no bill).** **APIs & Services** → **Places API (New)** → **Quotas & System Limits** → filter *per day*:
- Nearby search: **30 per day**
- Text search: **30 per day** (used for Mamak)
- Photo media: **30 per day**

30 a day stays under the 1,000 free a month. Photos run out first, at about 4 rooms a day. After that, cards show the emoji until the next day.

You can start with Option A and switch to B later: just replace the secret in step 3. Nothing in the app changes.

**Never paste either key into the app code, `.env`, GitHub, or your report.**

## 3. The nearby-places function (Supabase)
1. Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it exactly `nearby-places`. Delete the template and paste in `supabase/functions/nearby-places/index.ts` → **Deploy function**.
3. Edge Functions → **Secrets** → add `GOOGLE_MAPS_API_KEY` and paste your key (demo or standard) in as the value.
   Optional: add `MAX_PHOTOS` (default 8) to change how many places get a photo. Set it to `0` to turn photos off completely.

## 4. Test it
Restart the app (`npx expo start`), create a room near Taylor's or anywhere in KL/PJ, and start voting. You should see:
- real restaurants near you, with their address
- with a standard key: a photo on the first few cards ("Photo: name" in the corner), and ★ rating and review count
- "Google Maps" at the bottom of each card. Google requires this, so don't remove it.

**If you see a "Using the backup list" message,** Google failed. The message says why. For more detail: Supabase → Edge Functions → `nearby-places` → **Logs**. Common causes:
- `GOOGLE_MAPS_API_KEY secret is not set`: step 3, point 3
- `API key not valid` or `This API project is not authorized`: you enabled the old Places API instead of **(New)**, or restricted the key to the wrong API
- `Billing has not been enabled`: you used a standard key without billing. Add billing (Option B, step 2) or use a Demo Key

---

## For the report

**AI workflow, item 6 (Interface design)** currently says real photos weren't used because they need a billing account. Update it. Something like: *"Real restaurant photos and ratings were later added through Google Places. To keep the free tier, only the top eight places get a photo and the rest keep the cuisine pictures, which also act as a fallback if a photo fails to load."*

**New AI workflow entry: 10. Restaurant data**
- *Specify:* Restaurants should be accurate in Malaysia and show photos and ratings, but the app must still work if Google is unavailable.
- *Generate:* The AI wrote the nearby-places Edge Function and places.ts, which tries Google first and uses the backup list if it fails.
- *Review:* Ratings were found to move each search to a more expensive Google tier, and each photo is a separate paid request, so photos were limited to the top eight places and daily quota caps were set. Google has no "mamak" category, so Mamak uses a text search instead. The key was kept in a Supabase secret because a key inside the app can be extracted.
- *Verify:* Four unit tests cover the fallback with the network faked, and the cards were checked on a phone.

In the *Review* step, also note why OpenStreetMap was dropped: in testing its free public servers often refused or timed out, which added up to 20 seconds before reaching the backup list anyway. Anywhere else the report describes OpenStreetMap or Overpass as the place source (design, tech stack, limitations), update it to say Google Places.

**ERD:** `candidates` gains `source`, `address`, `rating`, `rating_count`, `photo_url` and `photo_author`. `osm_id` now holds a Google place ID (`google/…`) or a backup-list ID (`seed/…`). Older rooms may still have OpenStreetMap IDs (`node/…`).

**Limitation for the legal/ethics section.** Google's terms let you store place IDs permanently and coordinates for up to 30 days. Other content, such as names, ratings and photo links, shouldn't be stored. Makan Mana keeps a snapshot of each room's places so everyone votes on the same list, and keeps it for the room's lifetime (up to 30 days). A production version would store only the place IDs and fetch details fresh. That costs one request per card per person, which is why it wasn't done here. Say this openly instead of leaving it for the examiner to find.

**Attribution:** each card shows "Google Maps" and the photographer's name. Google's rules require both when Places data is shown without a Google map.
