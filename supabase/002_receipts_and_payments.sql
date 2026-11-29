-- Makan Mana — update 2: receipt scanning, paying back, open bills
--
-- Run this ONCE in Supabase Studio → SQL Editor → New query → Run,
-- AFTER schema.sql. It only ADDS things, so your existing rooms, votes
-- and bills are kept. It is safe to run again if it stops halfway.
--
-- What it adds:
--   1. Receipt charges on rooms  (are SST/service already in the prices?
--      what amounts did the receipt print?)
--   2. Payment status on members (unpaid → "I've paid" → payer confirms)
--   3. A 'settled' room status, and bills that stay open until settled
--   4. Database functions for the actions a normal member must be able
--      to do, each checking membership itself (same pattern as set_payer)

-- ------------------------------------------------ 0. access (from 23 Nov)
-- Same grants you ran by hand on 23 Nov, included here so a teammate
-- setting up a fresh project gets them too. Re-running them is harmless.
grant usage on schema public to authenticated;
grant select, insert, update, delete
  on rooms, members, candidates, votes, bill_items
  to authenticated;

-- Members may update their own row, but only the columns joinRoom()
-- writes. Payment status can ONLY change through the functions below,
-- otherwise anyone could mark themselves as "confirmed paid".
revoke update on members from authenticated;
grant update (room_code, user_id, nickname) on members to authenticated;

drop policy if exists "update own membership" on members;
create policy "update own membership" on members for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ------------------------------------------------------ 1. new columns
alter table rooms add column if not exists prices_include_charges boolean not null default false;
-- Amounts printed on the receipt. NULL = not scanned, so the app falls
-- back to tax_pct / service_pct like before.
alter table rooms add column if not exists service_amount  numeric(10,2);
alter table rooms add column if not exists sst_amount      numeric(10,2);
alter table rooms add column if not exists rounding_amount numeric(10,2) not null default 0;
alter table rooms add column if not exists receipt_total   numeric(10,2);
alter table rooms add column if not exists settled_at      timestamptz;

alter table members add column if not exists paid_status text not null default 'unpaid'
  check (paid_status in ('unpaid', 'claimed', 'confirmed'));
alter table members add column if not exists paid_at timestamptz;

-- rooms.status can now also be 'settled' (no constraint to change: the
-- column is plain text). Lifecycle:
--   lobby → voting → decided → billing → settled

-- --------------------------------------------------------- 2. realtime
-- So everyone sees items being claimed and payments confirmed live.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'bill_items') then
    alter publication supabase_realtime add table bill_items;
  end if;
end $$;

-- -------------------------------------------------------- 3. functions

-- Payer uploads their QR. Same as before, plus: the room no longer
-- expires after 24 hours while people still owe money. It stays for
-- 30 days, or until the bill is settled.
create or replace function set_payer(p_code text, p_qr_url text)
returns void
language sql
security definer
set search_path = public
as $$
  update rooms
     set payer_id   = auth.uid(),
         qr_url     = p_qr_url,
         status     = 'billing',
         expires_at = greatest(expires_at, now() + interval '30 days')
   where code = p_code
     and exists (select 1 from members m
                  where m.room_code = p_code and m.user_id = auth.uid());
$$;

-- Saves a scanned receipt: its items (nobody assigned yet) and the
-- charges it printed. p_replace = true clears items already on the bill
-- first, so scanning twice doesn't add everything twice.
create or replace function apply_receipt(
  p_code      text,
  p_items     jsonb,     -- [{"label": "Teh Tarik", "amount": 7.00}, ...]
  p_include   boolean,   -- prices already include SST / service charge
  p_service   numeric,
  p_sst       numeric,
  p_rounding  numeric,
  p_total     numeric,
  p_replace   boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from members m
                  where m.room_code = p_code and m.user_id = auth.uid()) then
    raise exception 'You are not in this room';
  end if;

  if p_replace then
    delete from bill_items where room_code = p_code;
  end if;

  insert into bill_items (room_code, label, amount, eater_ids)
  select p_code, left(i->>'label', 80), (i->>'amount')::numeric, '{}'
    from jsonb_array_elements(p_items) i
   where coalesce((i->>'amount')::numeric, 0) > 0;

  update rooms
     set prices_include_charges = p_include,
         service_amount  = p_service,
         sst_amount      = p_sst,
         rounding_amount = coalesce(p_rounding, 0),
         receipt_total   = p_total
   where code = p_code;
end;
$$;

-- Tap an item to say "I had this" (or tap again to undo). Done in one
-- UPDATE so two friends tapping at the same moment can't overwrite each
-- other's tap, which a read-then-write from the phone could.
-- p_member can be someone else, so one person can assign for a friend
-- who doesn't have the app.
create or replace function toggle_eater(p_item uuid, p_member uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update bill_items b
     set eater_ids = case
           when p_member = any(b.eater_ids) then array_remove(b.eater_ids, p_member)
           else array_append(b.eater_ids, p_member)
         end
   where b.id = p_item
     and exists (select 1 from members m
                  where m.room_code = b.room_code and m.user_id = auth.uid())
     and exists (select 1 from members m
                  where m.room_code = b.room_code and m.id = p_member);
$$;

-- "I've paid" — a member can only flag THEMSELVES, and only as
-- 'claimed'. The payer still has to confirm the money arrived, because
-- the app can't see DuitNow transfers.
create or replace function claim_paid(p_code text)
returns void
language sql
security definer
set search_path = public
as $$
  update members
     set paid_status = 'claimed', paid_at = now()
   where room_code = p_code
     and user_id = auth.uid()
     and paid_status = 'unpaid';
$$;

-- Payer only: confirm someone paid (p_paid = true), or undo it.
create or replace function confirm_paid(p_member uuid, p_paid boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update members m
     set paid_status = case when p_paid then 'confirmed' else 'unpaid' end,
         paid_at     = case when p_paid then now() else null end
    from rooms r
   where m.id = p_member
     and r.code = m.room_code
     and r.payer_id = auth.uid();

  if not found then
    raise exception 'Only the person who paid can confirm payments';
  end if;
end;
$$;

-- Payer (or host) closes the bill. The app calls this automatically once
-- everyone who owes something is confirmed. Settled bills are kept for
-- 7 days so people can still look back at them.
create or replace function close_bill(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update rooms
     set status = 'settled', settled_at = now(),
         expires_at = now() + interval '7 days'
   where code = p_code
     and (payer_id = auth.uid() or host_id = auth.uid());

  if not found then
    raise exception 'Only the person who paid can close the bill';
  end if;
end;
$$;

-- Rejoin after reinstalling. Deleting the app (or clearing its data)
-- loses the anonymous sign-in, so the phone comes back as a stranger.
-- This lets that phone take over its old seat on an OPEN bill.
-- Limits: not if you're already in the room, not the payer's seat, and
-- not a seat that's already been confirmed paid.
-- LIMITATION for the ethics section: anyone with the code could take an
-- unpaid seat. All they gain is seeing that person's share and marking
-- it "I've paid", which the payer still has to confirm.
create or replace function claim_seat(p_code text, p_member uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from members
              where room_code = p_code and user_id = auth.uid()) then
    raise exception 'You are already in this bill';
  end if;

  update members m
     set user_id = auth.uid()
    from rooms r
   where m.id = p_member
     and m.room_code = p_code
     and r.code = p_code
     and r.status in ('decided', 'billing')
     and m.paid_status <> 'confirmed'
     and m.user_id is distinct from r.payer_id;

  if not found then
    raise exception 'That seat can''t be taken over';
  end if;
end;
$$;

revoke execute on function set_payer(text, text) from public, anon;
revoke execute on function apply_receipt(text, jsonb, boolean, numeric, numeric, numeric, numeric, boolean) from public, anon;
revoke execute on function toggle_eater(uuid, uuid) from public, anon;
revoke execute on function claim_paid(text)         from public, anon;
revoke execute on function confirm_paid(uuid, boolean) from public, anon;
revoke execute on function close_bill(text)         from public, anon;
revoke execute on function claim_seat(text, uuid)   from public, anon;

grant execute on function set_payer(text, text) to authenticated;
grant execute on function apply_receipt(text, jsonb, boolean, numeric, numeric, numeric, numeric, boolean) to authenticated;
grant execute on function toggle_eater(uuid, uuid) to authenticated;
grant execute on function claim_paid(text)         to authenticated;
grant execute on function confirm_paid(uuid, boolean) to authenticated;
grant execute on function close_bill(text)         to authenticated;
grant execute on function claim_seat(text, uuid)   to authenticated;
