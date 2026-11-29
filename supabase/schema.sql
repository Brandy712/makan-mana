-- Makan Mana — database schema
-- Run this in Supabase Studio → SQL Editor → New query → Run.
-- Every table uses Row Level Security so a signed-in device can only
-- write its own rows. Read it before your live demo: you will be asked.

-- ---------------------------------------------------------------- rooms
create table if not exists rooms (
  code          text primary key,                  -- 6-char join code, e.g. "K7F2QX"
  host_id       uuid not null,                     -- auth.uid() of whoever created it
  cuisine       text,                              -- null = "anything"
  lat           double precision not null,
  lng           double precision not null,
  radius_m      integer not null default 2000,
  status        text not null default 'lobby',     -- lobby | voting | decided | billing
  winner_id     uuid,                              -- candidates.id once decided
  payer_id      uuid,                              -- auth.uid() of whoever paid
  qr_url        text,                              -- storage path of the DuitNow QR
  tax_pct       numeric(5,2) not null default 6.0, -- SST
  service_pct   numeric(5,2) not null default 10.0,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '24 hours'
);

-- -------------------------------------------------------------- members
create table if not exists members (
  id          uuid primary key default gen_random_uuid(),
  room_code   text not null references rooms(code) on delete cascade,
  user_id     uuid not null,
  nickname    text not null,
  joined_at   timestamptz not null default now(),
  unique (room_code, user_id)
);

-- ----------------------------------------------------------- candidates
-- Restaurants are snapshotted into the room when it is created, so the
-- group always votes on the same list even if Overpass changes later.
create table if not exists candidates (
  id          uuid primary key default gen_random_uuid(),
  room_code   text not null references rooms(code) on delete cascade,
  osm_id      text not null,
  name        text not null,
  cuisine     text,
  lat         double precision,
  lng         double precision,
  unique (room_code, osm_id)
);

-- ---------------------------------------------------------------- votes
create table if not exists votes (
  id            uuid primary key default gen_random_uuid(),
  room_code     text not null references rooms(code) on delete cascade,
  candidate_id  uuid not null references candidates(id) on delete cascade,
  user_id       uuid not null,
  liked         boolean not null,
  created_at    timestamptz not null default now(),
  unique (candidate_id, user_id)        -- one vote per person per place
);

-- ----------------------------------------------------------- bill_items
create table if not exists bill_items (
  id          uuid primary key default gen_random_uuid(),
  room_code   text not null references rooms(code) on delete cascade,
  label       text not null,
  amount      numeric(10,2) not null check (amount >= 0),
  eater_ids   uuid[] not null default '{}',   -- members.id of everyone sharing it
  created_at  timestamptz not null default now()
);

create index if not exists idx_members_room    on members(room_code);
create index if not exists idx_candidates_room on candidates(room_code);
create index if not exists idx_votes_room      on votes(room_code);
create index if not exists idx_bill_items_room on bill_items(room_code);

-- ------------------------------------------------------------------ RLS
alter table rooms      enable row level security;
alter table members    enable row level security;
alter table candidates enable row level security;
alter table votes      enable row level security;
alter table bill_items enable row level security;

-- Anyone signed in (we use anonymous sign-in) can READ. Join codes are
-- random and rooms expire in 24h, which is what keeps a room private.
-- LIMITATION worth writing up in your ethics section: a determined user
-- could guess codes. A production version would scope reads to members only.
create policy "read rooms"      on rooms      for select to authenticated using (true);
create policy "read members"    on members    for select to authenticated using (true);
create policy "read candidates" on candidates for select to authenticated using (true);
create policy "read votes"      on votes      for select to authenticated using (true);
create policy "read bill items" on bill_items for select to authenticated using (true);

-- WRITES are locked to the row's owner.
create policy "create room" on rooms for insert to authenticated
  with check (auth.uid() = host_id);
create policy "host updates room" on rooms for update to authenticated
  using (auth.uid() = host_id) with check (auth.uid() = host_id);

create policy "join as self" on members for insert to authenticated
  with check (auth.uid() = user_id);

create policy "host adds candidates" on candidates for insert to authenticated
  with check (exists (
    select 1 from rooms r where r.code = room_code and r.host_id = auth.uid()
  ));

create policy "vote as self" on votes for insert to authenticated
  with check (auth.uid() = user_id);
create policy "change own vote" on votes for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "members edit bill" on bill_items for all to authenticated
  using (exists (
    select 1 from members m where m.room_code = bill_items.room_code and m.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from members m where m.room_code = bill_items.room_code and m.user_id = auth.uid()
  ));

-- --------------------------------------------------- realtime + storage
alter publication supabase_realtime add table members;
alter publication supabase_realtime add table votes;
alter publication supabase_realtime add table rooms;

insert into storage.buckets (id, name, public)
values ('qr', 'qr', true)
on conflict (id) do nothing;

create policy "anyone reads qr" on storage.objects for select
  using (bucket_id = 'qr');
create policy "signed in uploads qr" on storage.objects for insert to authenticated
  with check (bucket_id = 'qr');

-- ------------------------------------------- member actions on the room
-- Only the host can UPDATE rooms (policy above). But two things a normal
-- member must be able to do:
--   1. cast the last vote that decides the winner
--   2. be the payer and attach their DuitNow QR
-- Without these functions, those updates are silently blocked by RLS
-- (Supabase returns no error, it just updates 0 rows).
--
-- "security definer" runs the function with the owner's rights, so each
-- one checks membership itself and only touches the columns it needs.
-- A member still can't change the host, location or charges.
--
-- If you already ran the rest of this file earlier, you can run just
-- this section on its own.

create or replace function decide_room(p_code text, p_winner uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update rooms
     set winner_id = p_winner, status = 'decided'
   where code = p_code
     and exists (select 1 from members m
                  where m.room_code = p_code and m.user_id = auth.uid())
     and exists (select 1 from candidates c
                  where c.id = p_winner and c.room_code = p_code);
$$;

create or replace function set_payer(p_code text, p_qr_url text)
returns void
language sql
security definer
set search_path = public
as $$
  update rooms
     set payer_id = auth.uid(), qr_url = p_qr_url, status = 'billing'
   where code = p_code
     and exists (select 1 from members m
                  where m.room_code = p_code and m.user_id = auth.uid());
$$;

revoke execute on function decide_room(text, uuid) from public, anon;
revoke execute on function set_payer(text, text)   from public, anon;
grant  execute on function decide_room(text, uuid) to authenticated;
grant  execute on function set_payer(text, text)   to authenticated;
