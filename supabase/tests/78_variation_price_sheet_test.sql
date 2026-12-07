-- The variation price sheet (README R194): a keeper raises a variation from the office (next number, "raised", a line
-- of history); writes its sheet — addressee, project line, date, validity, scope, exclusions, item order — which is
-- tidied, stamped with the variation's own job, never dated ahead; changes only while raised or priced; the leading
-- hand and the labourer neither read nor write it.
begin;
create schema tests;
grant usage on schema tests to public;
create function tests.expect_error(p_sql text, p_fragment text)
returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'TESTFAIL: expected failure but statement succeeded: %', p_sql;
exception
  when others then
    if sqlerrm like 'TESTFAIL:%' then raise; end if;
    if position(lower(p_fragment) in lower(sqlerrm)) = 0 then
      raise exception 'TESTFAIL: wrong error for [%] — got "%", expected "%"', p_sql, sqlerrm, p_fragment;
    end if;
end;
$$;
create table tests.ids (k text primary key, v uuid);
grant all on tests.ids to public;
insert into auth.users (id, email) values
  ('11111111-7878-0000-0000-000000000001', 'sup.vps@example.com'),
  ('11111111-7878-0000-0000-000000000002', 'lh.vps@example.com'),
  ('11111111-7878-0000-0000-000000000003', 'lab.vps@example.com');
insert into public.organisations (id, name, code) values ('aaaaaaaa-7878-0000-0000-000000000001', 'Price Sheet Civil', 'PSC');
insert into public.projects (id, org_id, name, code) values
  ('bbbbbbbb-7878-0000-0000-000000000001', 'aaaaaaaa-7878-0000-0000-000000000001', 'Price Sheet Job', 'P781'),
  ('bbbbbbbb-7878-0000-0000-000000000002', 'aaaaaaaa-7878-0000-0000-000000000001', 'Other Job', 'P782');
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-7878-0000-0000-000000000001', '11111111-7878-0000-0000-000000000001', 'supervisor'),
  ('bbbbbbbb-7878-0000-0000-000000000001', '11111111-7878-0000-0000-000000000002', 'leading_hand'),
  ('bbbbbbbb-7878-0000-0000-000000000001', '11111111-7878-0000-0000-000000000003', 'labourer');
set local role authenticated;

-- 1. A keeper raises a variation from the office; nobody else does.
set local request.jwt.claims = '{"sub":"11111111-7878-0000-0000-000000000002","role":"authenticated"}';
select tests.expect_error($$ select public.raise_variation('bbbbbbbb-7878-0000-0000-000000000001', 'Leading hand''s variation') $$, 'keeps the registers');
set local request.jwt.claims = '{"sub":"11111111-7878-0000-0000-000000000001","role":"authenticated"}';
select tests.expect_error($$ select public.raise_variation('bbbbbbbb-7878-0000-0000-000000000001', '   ') $$, 'needs a title');
select tests.expect_error($$ select public.raise_variation('bbbbbbbb-7878-0000-0000-000000000002', 'Not my job') $$, 'keeps the registers');
insert into tests.ids select 'v1', public.raise_variation('bbbbbbbb-7878-0000-0000-000000000001', '  Import  cracker dust, export soil ');
insert into tests.ids select 'v2', public.raise_variation('bbbbbbbb-7878-0000-0000-000000000001', 'Second variation');
reset role;
do $$
declare r public.variation_register; r2 public.variation_register;
begin
  select * into r from public.variation_register where id = (select v from tests.ids where k = 'v1');
  select * into r2 from public.variation_register where id = (select v from tests.ids where k = 'v2');
  if r.seq <> 1 or r2.seq <> 2 then raise exception 'TESTFAIL: the next numbers in turn, got % and %', r.seq, r2.seq; end if;
  if r.title <> 'Import cracker dust, export soil' or r.status::text <> 'raised' or r.raised_on <> app.perth_today() then raise exception 'TESTFAIL: raised today, tidied: %', row_to_json(r)::text; end if;
  if (select count(*) from public.variation_status_events e where e.register_id = r.id and e.status::text = 'raised' and e.changed_by = '11111111-7878-0000-0000-000000000001') <> 1 then raise exception 'TESTFAIL: one line of history, by the keeper'; end if;
end; $$;
do $$ begin raise notice 'PASS  1 a keeper raises a variation from the office; it takes the next number'; end $$;

-- 2. The sheet: written by the keeper, tidied, on the variation's own job, never dated ahead.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-7878-0000-0000-000000000001","role":"authenticated"}';
insert into public.variation_price_sheets (register_id, project_id, addressed_to, project_line, price_date, valid_days, scope, exclusions, item_order)
select v, 'bbbbbbbb-7878-0000-0000-000000000002', '  Head   Contractor ', ' Price Sheet Job  (Job 6425) ', app.perth_today(), 30,
       E'  Supply, place and compact.\nBased on 4 weeks on site.  ', E'Rock and latent conditions.\nDelays by others.', '{}'
  from tests.ids where k = 'v1';
do $$
declare s public.variation_price_sheets;
begin
  select * into s from public.variation_price_sheets where register_id = (select v from tests.ids where k = 'v1');
  if s.project_id <> 'bbbbbbbb-7878-0000-0000-000000000001' then raise exception 'TESTFAIL: the sheet sits on the variation''s own job'; end if;
  if s.addressed_to <> 'Head Contractor' or s.project_line <> 'Price Sheet Job (Job 6425)' then raise exception 'TESTFAIL: tidied: %', row_to_json(s)::text; end if;
  if s.scope <> E'Supply, place and compact.\nBased on 4 weeks on site.' then raise exception 'TESTFAIL: the scope keeps its lines'; end if;
  if s.created_by <> '11111111-7878-0000-0000-000000000001' or s.updated_by <> s.created_by then raise exception 'TESTFAIL: stamped with the keeper'; end if;
end; $$;
select tests.expect_error($$ update public.variation_price_sheets set valid_days = 0 where register_id = (select v from tests.ids where k = 'v1') $$, 'check constraint');
select tests.expect_error($$ update public.variation_price_sheets set price_date = app.perth_today() + 1 where register_id = (select v from tests.ids where k = 'v1') $$, 'not a day ahead');
select tests.expect_error($$ update public.variation_price_sheets set register_id = (select v from tests.ids where k = 'v2') where register_id = (select v from tests.ids where k = 'v1') $$, 'stays on its variation');
update public.variation_price_sheets set valid_days = 14, closing_note = '  Subject to   written instruction. ' where register_id = (select v from tests.ids where k = 'v1');
do $$ begin
  if (select closing_note from public.variation_price_sheets where register_id = (select v from tests.ids where k = 'v1')) <> 'Subject to written instruction.' then raise exception 'TESTFAIL: the closing line is tidied'; end if;
end; $$;
do $$ begin raise notice 'PASS  2 the sheet is the keeper''s: tidied, on its own job, never dated ahead'; end $$;

-- 3. The leading hand and the labourer neither read nor write it.
set local request.jwt.claims = '{"sub":"11111111-7878-0000-0000-000000000002","role":"authenticated"}';
do $$ begin if (select count(*) from public.variation_price_sheets) <> 0 then raise exception 'TESTFAIL: the leading hand reads the sheet'; end if; end $$;
select tests.expect_error($$ insert into public.variation_price_sheets (register_id, project_id) select v, 'bbbbbbbb-7878-0000-0000-000000000001' from tests.ids where k = 'v2' $$, 'row-level security');
set local request.jwt.claims = '{"sub":"11111111-7878-0000-0000-000000000003","role":"authenticated"}';
do $$ begin if (select count(*) from public.variation_price_sheets) <> 0 then raise exception 'TESTFAIL: the labourer reads the sheet'; end if; end $$;
do $$ begin raise notice 'PASS  3 the leading hand and the labourer neither read nor write it'; end $$;

-- 4. Submitted, it is what was sent; moved back to Priced, it changes again.
reset role;
update public.variation_register set status = 'submitted' where id = (select v from tests.ids where k = 'v1');
select tests.expect_error($$ update public.variation_price_sheets set scope = 'Changed after sending' where register_id = (select v from tests.ids where k = 'v1') $$, 'what was sent');
update public.variation_register set status = 'priced' where id = (select v from tests.ids where k = 'v1');
update public.variation_price_sheets set scope = 'Changed once it was back to priced' where register_id = (select v from tests.ids where k = 'v1');
do $$ begin
  if (select scope from public.variation_price_sheets where register_id = (select v from tests.ids where k = 'v1')) <> 'Changed once it was back to priced' then raise exception 'TESTFAIL: back to priced, it changes again'; end if;
end; $$;
do $$ begin raise notice 'PASS  4 submitted, it is what was sent; back to priced, it changes again'; end $$;

rollback;
