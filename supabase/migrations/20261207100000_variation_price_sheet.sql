-- The variation price sheet (README R194): a variation priced in Kooboolong's own format — to whom, the project, the
-- variation, the date, how long the price stands, the items at their rates, the scope and assumptions, the exclusions
-- — typed by the office and printed to go in with the monthly claim.
--
-- Mitchell: "I need you to add Variation template into the app so I can populate it with my own figures but keeping
-- it in our format so I can submit it with our monthly claim." The format is the sheet the office already sends
-- ("KOOBOOLONG — VARIATION PRICE": Item / Description / Qty / Unit / Rate (ex GST) / Amount (ex GST), subtotal, GST,
-- total, Scope & assumptions, Exclusions, the validity line).
--
-- The FIGURES are not new: they are the variation's build-up lines (variation_cost_lines, R104), typed at the office's
-- own rates. What was missing is the rest of the sheet, a way to start a variation that no diary day has recorded yet
-- (a price given before the work), and the order the items print in. So:
--
--   variation_price_sheets  one row per variation: who it is addressed to, the project as it prints, the date, the
--                           days the price stands, scope and assumptions, exclusions, a closing line of its own if
--                           the standard one will not do, and the order of the items. No money in it — the money
--                           stays on the lines, behind the rules it already has.
--   raise_variation()       a register keeper raises a variation from the office: it takes the job's next number and
--                           is "raised", exactly like one born in a diary, and a diary day that later picks that
--                           number joins it.
--
-- The sheet follows the build-up's rule: it changes while the variation is raised or priced; once it is submitted it
-- is what was sent, and it changes again only if the variation is moved back to Priced.

create table public.variation_price_sheets (
  register_id   uuid primary key references public.variation_register (id) on delete cascade,
  project_id    uuid not null references public.projects (id),
  addressed_to  text check (addressed_to is null or length(addressed_to) <= 160),
  project_line  text check (project_line is null or length(project_line) <= 200),
  price_date    date,
  valid_days    integer check (valid_days is null or (valid_days between 1 and 365)),
  scope         text check (scope is null or length(scope) <= 6000),
  exclusions    text check (exclusions is null or length(exclusions) <= 6000),
  closing_note  text check (closing_note is null or length(closing_note) <= 600),
  -- The build-up lines in the order they print; a line not named here follows, in the build-up's own order.
  item_order    uuid[] not null default '{}' check (cardinality(item_order) <= 500),
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  updated_by    uuid references auth.users (id),
  updated_at    timestamptz not null default now()
);
comment on table public.variation_price_sheets is
  'A variation''s price sheet in the company''s format: addressee, project line, date, validity, scope, exclusions, item order. The figures are the build-up lines. Changes only while the variation is raised or priced. README R194.';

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
  if new.price_date is not null and new.price_date > app.perth_today() then
    raise exception 'A price is dated the day it is given, not a day ahead.' using errcode = 'check_violation';
  end if;
  new.updated_by := (select auth.uid()); new.updated_at := now();
  return new;
end; $$;
create trigger variation_price_sheets_guard before insert or update on public.variation_price_sheets
  for each row execute function app.variation_price_sheets_guard();

alter table public.variation_price_sheets enable row level security;
create policy variation_price_sheets_select on public.variation_price_sheets for select to authenticated using (app.can_manage_registers(project_id));
create policy variation_price_sheets_reads_record on public.variation_price_sheets as restrictive for select to authenticated using (app.reads_record(project_id));
-- The check on a write asks about the VARIATION's job, whatever project_id was sent: the trigger sets the column.
create policy variation_price_sheets_insert on public.variation_price_sheets for insert to authenticated
  with check (exists (select 1 from public.variation_register r where r.id = register_id and app.can_manage_registers(r.project_id)));
create policy variation_price_sheets_update on public.variation_price_sheets for update to authenticated
  using (app.can_manage_registers(project_id))
  with check (exists (select 1 from public.variation_register r where r.id = register_id and app.can_manage_registers(r.project_id)));
revoke all on public.variation_price_sheets from anon;
revoke delete, truncate on public.variation_price_sheets from authenticated;
grant select, insert, update on public.variation_price_sheets to authenticated;
grant all on public.variation_price_sheets to service_role;

-- A variation raised from the office: the job's next number, "raised", with its first line of history.
create or replace function public.raise_variation(p_project uuid, p_title text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_title text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
begin
  if not app.can_manage_registers(p_project) then
    raise exception 'Raising a variation is for whoever keeps the registers on this job.' using errcode = '42501';
  end if;
  if length(v_title) = 0 then
    raise exception 'A variation needs a title: what the work is.' using errcode = 'check_violation';
  end if;
  if length(v_title) > 300 then
    raise exception 'Keep the title to one line; the detail goes in the scope.' using errcode = 'check_violation';
  end if;
  insert into public.variation_register (project_id, title, raised_on)
  values (p_project, v_title, app.perth_today())
  returning id into v_id;
  insert into public.variation_status_events (register_id, status, note, changed_by)
  values (v_id, 'raised', 'Raised from the office, to be priced', (select auth.uid()));
  return v_id;
end; $$;
revoke all on function public.raise_variation(uuid, text) from public, anon;
grant execute on function public.raise_variation(uuid, text) to authenticated;
