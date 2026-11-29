# Update: receipt scanning + open bills

What this update adds:

- **Scan the receipt.** Take a photo, the app reads the items, you check them, and everyone taps what they had on their own phone.
- **SST and service charge already in the prices.** Detected automatically by checking which version adds up to the receipt total. You can flip it on the review screen.
- **Bills stay open until everyone has paid.** Unpaid bills show on the home screen. Each person taps "I've paid", and the payer confirms the money arrived. The bill closes when everyone's confirmed.
- **Rejoin after reinstalling.** Enter the code on the home screen and pick your name to get your place back.

## Setup (about 15 minutes, one person does it)

### 1. Database
Supabase → **SQL Editor** → New query → paste all of `supabase/002_receipts_and_payments.sql` → **Run**.

It only adds things. Existing rooms and bills are kept, and it's safe to run twice.

### 2. Free OCR key
Register for a free key at https://ocr.space/OCRAPI. It's emailed to you. No card needed.

### 3. The scan-receipt function
Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
- Name it exactly `scan-receipt`
- Delete the template code and paste in `supabase/functions/scan-receipt/index.ts`
- **Deploy function**

Then add the key as a secret: in **Edge Functions**, open **Secrets**, add `OCR_SPACE_API_KEY` and paste your key in as the value.

### 4. App
```bash
npm install        # adds expo-image-manipulator (shrinks the photo before upload)
npx expo start
```
It still runs in Expo Go. Every package used is included in Expo Go.

If you're copying files into a teammate's copy instead of using this whole folder, the changed and new files are:

```
NEW      supabase/002_receipts_and_payments.sql
NEW      supabase/functions/scan-receipt/index.ts
NEW      src/lib/receiptParser.ts (+ .test.ts)
NEW      src/services/bills.ts
NEW      app/scan/[code].tsx
CHANGED  src/lib/split.ts (+ split.test.ts)
CHANGED  src/services/rooms.ts
CHANGED  app/bill/[code].tsx, app/index.tsx, app/_layout.tsx, app/room/[code]/index.tsx
CHANGED  app.json, tsconfig.json, package.json, package-lock.json
```

## Try it (two phones)

1. Phone A creates a room, phone B joins, vote, then open the bill.
2. A: **Scan receipt** → photo → check items → **Add to bill**.
3. Both phones: tap what you had. Ticks appear live on the other phone.
4. A: **I paid · upload my QR**.
5. B: close the app completely, reopen it. The home screen shows "You owe A RM …". Tap it → **I've paid**.
6. A: **Got it** next to B. The bill closes and disappears from both home screens.

Without a real receipt handy, photograph a receipt shown on a laptop screen. It works fine for testing.

## Things to know

- **OCR is never perfect** on faded thermal receipts. That's why nothing is saved until someone checks the review screen, and why it shows whether the items add up to the receipt total.
- **Free OCR limits:** 25,000 scans a month, and 500 a day per IP address. Supabase functions share IP addresses with other projects, so if scanning suddenly fails with a limit error, that's probably why. Typing the items in still works.
- **Deletes don't show live.** If someone removes an item, other phones see it next time the screen reloads. Supabase's live updates can't filter deletions by room.

## For the report

### Database changes (ERD)
- `rooms`: new columns `prices_include_charges`, `service_amount`, `sst_amount`, `rounding_amount`, `receipt_total`, `settled_at`. `status` can now also be `settled`.
- `members`: new columns `paid_status` (unpaid / claimed / confirmed) and `paid_at`.
- No new tables.

### Data retention (§6.2 needs updating)
Rooms used to expire after 24 hours. Now an unpaid bill stays for up to 30 days, and a settled one for 7 days. Note that `expires_at` is only a date stored on the room. Nothing deletes expired rooms automatically yet, so if §6.2 says rooms are deleted, either soften the wording or add a scheduled cleanup job.

### AI workflow entries (same format as the existing ones, edit to taste)

**7. Receipt scanning**
- *Specify:* The payer photographs the receipt, the app reads the items, and nothing is saved until a person has checked them. SST and service charge may already be in the prices.
- *Generate:* The AI wrote the scan-receipt Edge Function, which sends the photo to OCR.space, and receiptParser.ts, which turns the text into items and charges.
- *Review:* Reading ML Kit on the phone was considered but needs a development build, which needs a paid Apple account to install on iPhones. An Edge Function was used so the team could keep using Expo Go and the API key isn't stored in the app. Keywords like "incl." were found to be unreliable, so the parser checks which version adds up to the printed total instead.
- *Verify:* 11 unit tests use sample Mamak and kopitiam receipts, with the expected values worked out by hand.

**8. Claiming items and paying back**
- *Specify:* Everyone taps the items they had on their own phone. A person can mark themselves as paid, but only the payer can confirm it.
- *Generate:* The AI wrote database functions for tapping items, claiming and confirming payment, closing the bill and taking back a seat.
- *Review:* Updating the item from the phone was found to lose taps if two people tapped at the same moment, so the toggle runs as one database update. Members were also found to be able to edit their own row directly, which would have let them mark themselves as confirmed. Updates were limited to the name columns.
- *Verify:* The SQL was run against a real Postgres database with 22 checks, including the blocked cases (a member confirming their own payment, taking the payer's seat).

**9. Open bills**
- *Specify:* A bill stays open until everyone has paid, so people can leave the app and come back to see what they owe.
- *Generate:* The AI wrote getMyOpenBills for the home screen and the "Which one are you?" screen for rejoining.
- *Review:* Joining an open bill with the code used to add the person as a new, extra member. It was changed to ask which existing person you are.
- *Verify:* Integration test with two phones, closing and reopening the app (steps above).

### Limitation for the ethics section
Anyone with the room code can take over an **unpaid** seat. All they can do is see that person's share and mark it "I've paid", and the payer still has to confirm it, so no money can be redirected.
