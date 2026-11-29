# Makan Mana

Group food decider + bill splitter. React Native (Expo) · Supabase · OpenStreetMap.

PRJ 40404 Computing Project · Diploma in Information Technology

---

## What it does

1. Host creates a room, picks a cuisine and a location
2. Friends join with a 6-character code — a nickname, no signup
3. Everyone votes yes/no on nearby restaurants, live across phones
4. Unanimous like = instant match; otherwise the most-liked place wins
5. Add bill items, tap who ate what, get each person's exact total with SST and service charge
6. Whoever paid uploads their DuitNow QR so everyone can pay them back

---

## What you need first

Every team member, on their own laptop:

- **Node.js** (LTS) — nodejs.org
- **Git for Windows**
- **VS Code**
- **Expo Go** on an Android phone (Play Store)
- Optional: **Android Studio**, for an emulator to act as a second phone

One person sets up, then invites the others:

- **GitHub** repo, everyone added as a collaborator
- **Supabase** project (free tier)

---

## Setup (Windows, ~30 minutes)

### 1. Create the Expo project

```bash
npx create-expo-app@latest makan-mana --template blank-typescript
cd makan-mana
```

### 2. Install dependencies

Use `npx expo install`, not `npm install` — it picks versions that match your Expo SDK.

```bash
npx expo install expo-router react-native-safe-area-context react-native-screens expo-linking expo-constants expo-status-bar
npx expo install @supabase/supabase-js @react-native-async-storage/async-storage react-native-url-polyfill
npx expo install expo-location expo-image-picker
npm install --save-dev jest jest-expo @types/jest
```

### 3. Copy these files in

Drop the `app/`, `src/` and `supabase/` folders from this bundle into your project root, plus `.env.example` and `.gitignore`. Delete the generated `App.tsx` (expo-router uses `app/` instead).

### 4. Point package.json at expo-router

Open `package.json` and set:

```json
{
  "main": "expo-router/entry",
  "scripts": {
    "start": "expo start",
    "test": "jest"
  },
  "jest": {
    "preset": "jest-expo"
  }
}
```

### 5. Set up app.json

```json
{
  "expo": {
    "name": "Makan Mana",
    "slug": "makan-mana",
    "scheme": "makanmana",
    "version": "1.0.0",
    "orientation": "portrait",
    "userInterfaceStyle": "light",
    "plugins": [
      "expo-router",
      ["expo-location", {
        "locationWhenInUsePermission": "Makan Mana uses your location to find restaurants near you."
      }],
      ["expo-image-picker", {
        "photosPermission": "Makan Mana needs photo access so you can upload your payment QR."
      }]
    ]
  }
}
```

### 6. Create the Supabase project

1. Sign up at supabase.com, create a free project (pick Singapore as the region)
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, click **Run**
3. Go to **Authentication → Providers → Anonymous** and turn it **on**
4. Go to **Project Settings → API** and copy the Project URL and the `anon` public key

Already ran an older copy of the schema? Don't run the whole file again (the policies will clash). Just run the last section, **member actions on the room**.

### 7. Add your keys

Copy `.env.example` to `.env` and paste in your values:

```
EXPO_PUBLIC_SUPABASE_URL=https://yourproject.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
```

**Never commit `.env`.** It's already in `.gitignore`. Send it to teammates privately. The `anon` key is safe to ship inside the app — RLS protects your data — but the `service_role` key must never leave Supabase.

### 8. Run it

```bash
npx expo start
```

Open **Expo Go** on your Android phone and scan the QR code in the terminal. Your phone and laptop must be on the same wifi. On campus wifi that blocks this, try `npx expo start --tunnel`.

---

## Testing

```bash
npm test
```

11 tests cover the bill split: equal shares, per-person items, SST charged on top of service charge, rounding that never loses sen (with and without charges), unclaimed items, empty bills, and winner selection.

---

## Verify Overpass works before you build on it

In your browser open [overpass-turbo.eu](https://overpass-turbo.eu), paste this, and hit Run:

```
[out:json][timeout:25];
(
  node["amenity"~"^(restaurant|fast_food|cafe)$"](around:2000,3.0738,101.6075);
);
out body 30;
```

Those coordinates are Sunway. If you get a good list of named places, you're clear. If coverage looks thin where you plan to demo, try a different centre point or fall back to seeded demo data. Decide this early.

---

## Project structure

```
app/                      screens (expo-router: folders = routes)
  _layout.tsx             app shell, anonymous sign-in
  index.tsx               home — create or join
  create.tsx              host setup: cuisine, location, distance
  room/[code]/
    index.tsx             lobby — live member list
    vote.tsx              yes/no voting on restaurant cards
    result.tsx            the winner
  bill/[code].tsx         bill entry, split totals, QR upload

src/
  lib/
    supabase.ts           client + anonymous auth
    split.ts              bill maths and winner logic (pure, tested)
    split.test.ts         unit tests
    theme.ts              colours and text styles
  services/
    overpass.ts           nearby restaurants from OpenStreetMap
    rooms.ts              every database call

supabase/
  schema.sql              tables, RLS policies, realtime, storage, member functions
```

---

## Known limitations (write these up — don't hide them)

- **OSM coverage is patchier than Google Places.** No ratings, no photos, and thin data outside major urban areas.
- **Read policies are permissive.** Any signed-in device can read any room. Random 6-character codes and 24-hour expiry are what keep rooms private. A production version would scope reads to room members.
- **No receipt OCR.** Cut deliberately — OCR on a crumpled mamak receipt is unreliable and would have eaten the timeline. It's your headline future enhancement.
- **Voting is buttons, not swipe gestures.** Swipe is a polish item, not a core requirement.
- **Guests must install the app.** A web-based guest page would remove that barrier — worth noting in future work.

---

## For your report

- **AI usage logbook:** keep a running note of every prompt you use and what you changed afterwards. The brief asks for this explicitly.
- **Commit history:** commit at the end of every work session, each person under their own name. One giant commit at the end looks bad and loses marks.
- **Live code demo:** everyone must be able to explain, debug or edit any file. `src/lib/split.ts` is the one most likely to be probed — know why SST is charged after service charge, and why the rounding drift goes to the payer.
- **Why `decide_room()` and `set_payer()` exist:** only the host can update a room directly, but any member can cast the deciding vote or be the payer. These two functions let members do exactly those two things and nothing else. Good material for the security section.
