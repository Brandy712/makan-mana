-- Makan Mana — update 3: Google Places details on restaurant cards
--
-- Run ONCE in Supabase Studio → SQL Editor, after 002. Only adds columns,
-- so existing rooms keep working (their places just have no photo or
-- rating, same as before). Safe to run again.

alter table candidates add column if not exists source       text not null default 'osm'; -- 'google' | 'backup' | 'osm' (old rooms)
alter table candidates add column if not exists address      text;
alter table candidates add column if not exists rating       numeric(2,1);
alter table candidates add column if not exists rating_count integer;
alter table candidates add column if not exists photo_url    text;
alter table candidates add column if not exists photo_author text;  -- Google requires the photographer's name to be shown

-- osm_id now holds whichever outside ID the place came from:
--   "google/ChIJ…"  a Google place ID, which Google allows us to store
--   "seed/12"       the built-in backup list
--   "node/4567123"  OpenStreetMap, in rooms made before it was removed
comment on column candidates.osm_id is 'External place ID: google/… (Google Places), seed/… (backup list) or node/… (old OpenStreetMap rooms)';
