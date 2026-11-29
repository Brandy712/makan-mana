-- Makan Mana — update 5: service charge and SST each optional
--
-- Many places (kopitiams, hawkers, most mamaks) don't add a service
-- charge, and some include SST in the menu price. Each charge now has its
-- own on/off switch, so a bill can have both, either, or neither.
--
-- Run once in SQL Editor, after 002–004. Safe to run again.

-- ------------------------------------------------------- 1. two switches
alter table rooms add column if not exists charge_service boolean not null default true;
alter table rooms add column if not exists charge_sst     boolean not null default true;

-- Existing rooms whose prices already included the charges: switch both off
update rooms
   set charge_service = false, charge_sst = false
 where prices_include_charges;

-- --------------------------------------------- 2. change the switches
-- Any member can change them (usually the payer, looking at the receipt).
-- Locked once anyone has said "I've paid", so nobody's amount changes
-- after they've already paid it.
create or replace function set_charges(p_code text, p_service boolean, p_sst boolean)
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

  if exists (select 1 from members m
              where m.room_code = p_code and m.paid_status <> 'unpaid') then
    raise exception 'Someone has already paid, so the charges can''t be changed now';
  end if;

  update rooms
     set charge_service = p_service,
         charge_sst = p_sst,
         prices_include_charges = not (p_service or p_sst)
   where code = p_code
     and status in ('lobby', 'voting', 'decided', 'billing');
end;
$$;

revoke execute on function set_charges(text, boolean, boolean) from public, anon;
grant  execute on function set_charges(text, boolean, boolean) to authenticated;

-- ------------------------------------ 3. receipts set each switch too
-- Replaces the version from 002 (same name, two extra settings at the end).
drop function if exists apply_receipt(text, jsonb, boolean, numeric, numeric, numeric, numeric, boolean);

create or replace function apply_receipt(
  p_code      text,
  p_items     jsonb,
  p_include   boolean,   -- kept for old callers: true = both switches off
  p_service   numeric,
  p_sst       numeric,
  p_rounding  numeric,
  p_total     numeric,
  p_replace   boolean,
  p_add_service boolean default null,
  p_add_sst     boolean default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_service boolean := coalesce(p_add_service, not p_include);
  v_sst     boolean := coalesce(p_add_sst, not p_include);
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
     set charge_service  = v_service,
         charge_sst      = v_sst,
         prices_include_charges = not (v_service or v_sst),
         service_amount  = p_service,
         sst_amount      = p_sst,
         rounding_amount = coalesce(p_rounding, 0),
         receipt_total   = p_total
   where code = p_code;
end;
$$;

revoke execute on function apply_receipt(text, jsonb, boolean, numeric, numeric, numeric, numeric, boolean, boolean, boolean) from public, anon;
grant  execute on function apply_receipt(text, jsonb, boolean, numeric, numeric, numeric, numeric, boolean, boolean, boolean) to authenticated;
