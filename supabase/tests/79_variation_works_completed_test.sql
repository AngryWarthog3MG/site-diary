-- The variation sheet for works completed, at cost plus (README R195): the same sheet takes a second kind; the margin
-- sits only on a works-completed sheet, between 0 and 100; the instruction is tidied and never dated ahead; and the
-- variation's claim is its lines' cost plus the margin, to the cent, wherever the claim is read — on the register,
-- after a line changes, after the margin changes, and stamped as claimed when it is submitted.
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
create function tests.claim(p_k text) returns numeric language sql security definer as $$ select r.estimated_cost from public.variation_register r where r.id = (select v from tests.ids where k = p_k) $$;
insert into auth.users (id, email) values ('11111111-7979-0000-0000-000000000001', 'sup.costplus@example.com');
insert into public.organisations (id, name, code) values ('aaaaaaaa-7979-0000-0000-000000000001', 'Cost Plus Civil', 'CPC');
insert into public.projects (id, org_id, name, code) values ('bbbbbbbb-7979-0000-0000-000000000001', 'aaaaaaaa-7979-0000-0000-000000000001', 'Cost Plus Job', 'P791');
insert into public.project_members (project_id, user_id, role) values ('bbbbbbbb-7979-0000-0000-000000000001', '11111111-7979-0000-0000-000000000001', 'admin');
-- An admin with the code entered: the build-up's lines are money (README R105, R106).
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-7979-0000-0000-000000000001","role":"authenticated","aal":"aal2"}';

-- 1. The build-up alone is the claim, as before.
insert into tests.ids select 'v', public.raise_variation('bbbbbbbb-7979-0000-0000-000000000001', 'SI#0611 Reinstatement');
insert into public.variation_cost_lines (id, register_id, project_id, kind, description, quantity, unit, rate)
select 'cccccccc-7979-0000-0000-000000000001', v, 'bbbbbbbb-7979-0000-0000-000000000001', 'labour', 'Labourer', 2, 'hour', 100 from tests.ids where k = 'v';
insert into public.variation_cost_lines (id, register_id, project_id, kind, description, quantity, unit, rate)
select 'cccccccc-7979-0000-0000-000000000002', v, 'bbbbbbbb-7979-0000-0000-000000000001', 'material', 'Mulch', 1.5, 't', 50 from tests.ids where k = 'v';
do $$ begin if tests.claim('v') <> 275.00 then raise exception 'TESTFAIL: the lines alone are the claim, got %', tests.claim('v'); end if; end $$;
do $$ begin raise notice 'PASS  1 the build-up alone is the claim, as before'; end $$;

-- 2. A works-completed sheet at cost plus ten: the claim is the cost and a tenth of it.
insert into public.variation_price_sheets (register_id, project_id, addressed_to, price_date, basis, margin_percent, instruction_ref, instruction_date)
select v, 'bbbbbbbb-7979-0000-0000-000000000001', 'Head Contractor', app.perth_today(), 'completed', 10, '  SI#0611  ', app.perth_today() from tests.ids where k = 'v';
do $$ begin
  if tests.claim('v') <> 302.50 then raise exception 'TESTFAIL: cost plus ten per cent, got %', tests.claim('v'); end if;
  if (select instruction_ref from public.variation_price_sheets) <> 'SI#0611' then raise exception 'TESTFAIL: the instruction is tidied'; end if;
end; $$;
select tests.expect_error($$ update public.variation_price_sheets set margin_percent = 150 $$, 'variation_price_sheets_margin_range');
select tests.expect_error($$ update public.variation_price_sheets set margin_percent = -1 $$, 'variation_price_sheets_margin_range');
select tests.expect_error($$ update public.variation_price_sheets set basis = 'price' $$, 'variation_price_sheets_margin_on_completed');
select tests.expect_error($$ update public.variation_price_sheets set basis = 'quote' $$, 'variation_price_sheets_basis');
select tests.expect_error($$ update public.variation_price_sheets set instruction_date = app.perth_today() + 1 $$, 'not a day ahead');
do $$ begin raise notice 'PASS  2 cost plus ten on a works-completed sheet; the margin only there, 0 to 100; the instruction never dated ahead'; end $$;

-- 3. The claim follows a line that changes, a margin that changes, and a margin taken off.
update public.variation_cost_lines set rate = 60 where id = 'cccccccc-7979-0000-0000-000000000002';
do $$ begin if tests.claim('v') <> 319.00 then raise exception 'TESTFAIL: a changed line carries the margin, got %', tests.claim('v'); end if; end $$;
update public.variation_price_sheets set margin_percent = 12.5;
do $$ begin if tests.claim('v') <> 326.25 then raise exception 'TESTFAIL: a changed margin moves the claim, got %', tests.claim('v'); end if; end $$;
update public.variation_price_sheets set margin_percent = null, basis = 'price';
do $$ begin if tests.claim('v') <> 290.00 then raise exception 'TESTFAIL: no margin, the cost alone, got %', tests.claim('v'); end if; end $$;
-- To the cent, half up: a tenth of 19,131.25 is 1,913.125.
update public.variation_cost_lines set quantity = 1, rate = 19041.25 where id = 'cccccccc-7979-0000-0000-000000000001';
update public.variation_price_sheets set basis = 'completed', margin_percent = 10;
do $$ begin if tests.claim('v') <> 21044.38 then raise exception 'TESTFAIL: 19,131.25 plus ten per cent is 21,044.38, got %', tests.claim('v'); end if; end $$;
delete from public.variation_cost_lines where id = 'cccccccc-7979-0000-0000-000000000001';
do $$ begin if tests.claim('v') <> 99.00 then raise exception 'TESTFAIL: a line removed, the margin on what is left, got %', tests.claim('v'); end if; end $$;
do $$ begin raise notice 'PASS  3 the claim follows the lines and the margin, to the cent'; end $$;

-- 4. What is stamped as claimed at submission carries the margin.
reset role;
insert into public.variation_status_events (register_id, status) select v, 'submitted' from tests.ids where k = 'v';
do $$ begin
  if (select e.claimed_total from public.variation_status_events e where e.register_id = (select v from tests.ids where k = 'v') and e.status::text = 'submitted') <> 99.00 then
    raise exception 'TESTFAIL: the claimed total is cost plus the margin';
  end if;
end; $$;
do $$ begin raise notice 'PASS  4 what is stamped as claimed carries the margin'; end $$;

rollback;
