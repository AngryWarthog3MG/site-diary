-- The variation sheet for WORKS COMPLETED, at cost plus (README R195).
--
-- Mitchell, on seeing the price sheet (R194): "the variation price is good, but I actually just wanted to give the
-- price of works completed. They sent me a site instruction to proceed with the works and I only want to give them
-- the rates and price for the works we done. Cost plus 10%." And: "take the data from the sheets I've just done, I
-- don't want to redo it."
--
-- So the sheet has two kinds, and it is the SAME sheet — the same row, the same build-up lines, nothing re-entered:
--   price      a price given before the work: how long it stands, scope and assumptions, exclusions (R194, unchanged).
--   completed  the work is done, under the client's site instruction: the instruction's number and date in place of
--              the validity, the items at COST, and the margin as a line of its own — cost plus so many per cent.
--
-- The margin is not decoration on a printout. A variation's claim is its build-up (R104), and the register's figure,
-- the tracker and what is stamped as claimed at submission all read it — so the margin goes into that figure, worked
-- out by the database: the cost of the lines, plus the sheet's percentage of it to the cent. One function says what
-- a variation's claim is (app.variation_claim_total); the lines' sync and the sheet's both use it.

alter table public.variation_price_sheets
  add column basis text not null default 'price'
    constraint variation_price_sheets_basis check (basis in ('price', 'completed')),
  add column margin_percent numeric(5,2)
    constraint variation_price_sheets_margin_range check (margin_percent is null or (margin_percent >= 0 and margin_percent <= 100)),
  add column instruction_ref text
    constraint variation_price_sheets_instruction_ref_len check (instruction_ref is null or length(instruction_ref) <= 120),
  add column instruction_date date,
  -- A price given before the work carries its margin in its rates; only a cost-plus sheet names one.
  add constraint variation_price_sheets_margin_on_completed check (margin_percent is null or basis = 'completed');
comment on column public.variation_price_sheets.margin_percent is
  'Cost plus this many per cent, on a works-completed sheet: added to the build-up''s cost to make the variation''s claim (app.variation_claim_total). README R195.';

-- What a variation claims: its lines' cost, plus the sheet's margin on it. Null while it has no priced line.
create or replace function app.variation_claim_total(p_register uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when c.cost is null then null
              else (c.cost + round(c.cost * coalesce((select s.margin_percent from public.variation_price_sheets s where s.register_id = p_register), 0) / 100, 2))::numeric(14,2)
         end
    from (select sum(l.amount)::numeric(14,2) as cost from public.variation_cost_lines l where l.register_id = p_register) c;
$$;

-- The build-up is the estimate (R104) — now with the sheet's margin on it. Otherwise as it was.
create or replace function app.variation_cost_lines_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_register uuid := case when tg_op = 'DELETE' then old.register_id else new.register_id end;
  v_lines integer;
begin
  select count(*) into v_lines from public.variation_cost_lines l where l.register_id = v_register;
  update public.variation_register r
     set estimated_cost = case when v_lines > 0 then app.variation_claim_total(v_register) else null end,
         estimate_source = case when v_lines > 0 then 'build_up' else 'manual' end
   where r.id = v_register
     and (v_lines > 0 or r.estimate_source = 'build_up');
  return null;
end;
$$;

-- A margin set, changed or taken off moves the claim with it.
create or replace function app.variation_price_sheets_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.margin_percent is distinct from old.margin_percent then
    update public.variation_register r
       set estimated_cost = app.variation_claim_total(r.id)
     where r.id = new.register_id and r.estimate_source = 'build_up';
  end if;
  return null;
end; $$;
create trigger variation_price_sheets_sync after insert or update on public.variation_price_sheets
  for each row execute function app.variation_price_sheets_sync();

-- The sheet's guard, as it was (20261207100000) with the instruction tidied and never dated ahead.
create or replace function app.variation_price_sheets_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_seq integer;
  v_status text;
begin
  select r.project_id, r.seq, r.status::text into v_project, v_seq, v_status from public.variation_register r where r.id = new.register_id;
  if v_project is null then
    raise exception 'No such variation on the register.' using errcode = 'foreign_key_violation';
  end if;
  if v_status not in ('raised', 'priced') then
    raise exception 'V-% has been %: its price sheet is what was sent. Move it back to Priced to change it.', lpad(v_seq::text, 3, '0'), v_status
      using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' then
    if new.register_id <> old.register_id then
      raise exception 'A price sheet stays on its variation.' using errcode = 'check_violation';
    end if;
    new.created_by := old.created_by; new.created_at := old.created_at;
  else
    new.created_by := (select auth.uid()); new.created_at := now();
  end if;
  new.project_id := v_project;
  new.addressed_to := nullif(btrim(regexp_replace(coalesce(new.addressed_to, ''), '\s+', ' ', 'g')), '');
  new.project_line := nullif(btrim(regexp_replace(coalesce(new.project_line, ''), '\s+', ' ', 'g')), '');
  new.scope := nullif(btrim(coalesce(new.scope, '')), '');
  new.exclusions := nullif(btrim(coalesce(new.exclusions, '')), '');
  new.closing_note := nullif(btrim(regexp_replace(coalesce(new.closing_note, ''), '\s+', ' ', 'g')), '');
  new.instruction_ref := nullif(btrim(regexp_replace(coalesce(new.instruction_ref, ''), '\s+', ' ', 'g')), '');
  if new.price_date is not null and new.price_date > app.perth_today() then
    raise exception 'A price is dated the day it is given, not a day ahead.' using errcode = 'check_violation';
  end if;
  if new.instruction_date is not null and new.instruction_date > app.perth_today() then
    raise exception 'An instruction is dated the day it was given, not a day ahead.' using errcode = 'check_violation';
  end if;
  new.updated_by := (select auth.uid()); new.updated_at := now();
  return new;
end; $$;
