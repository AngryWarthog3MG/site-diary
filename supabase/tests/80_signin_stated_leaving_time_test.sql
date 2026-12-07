-- Signing out when the tap is not the time (README R196): gate duty states when someone left,
-- nobody else does, a stated time that cannot be true is refused rather than replaced, and the
-- reminder marks are the server's.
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

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111180', 'lh80@example.com'),
  ('22222222-2222-2222-2222-222222222280', 'lab80@example.com');
insert into public.organisations (id, name, code) values ('aaaaaaaa-0000-0000-0000-000000000080', 'Kingsbridge Civil 80', 'K80');
insert into public.projects (id, org_id, name, code) values
  ('bbbbbbbb-0000-0000-0000-000000000080', 'aaaaaaaa-0000-0000-0000-000000000080', 'Northern 80', 'N080');
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000080', '11111111-1111-1111-1111-111111111180', 'leading_hand'),
  ('bbbbbbbb-0000-0000-0000-000000000080', '22222222-2222-2222-2222-222222222280', 'labourer');
insert into public.profiles (id, email, full_name) values
  ('11111111-1111-1111-1111-111111111180', 'lh80@example.com', 'Lena Hand'),
  ('22222222-2222-2222-2222-222222222280', 'lab80@example.com', 'Mick Tan')
  on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;

-- The leading hand is on the gate. Everyone arrived nine hours ago; one row is from two days back.
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111180","role":"authenticated"}', true);
set local role authenticated;

insert into public.site_signins (id, project_id, signin_date, person_name, person_kind, signed_in_on_device_at, signed_in_by, signed_out_stated_at, signout_reminders, signout_reminded_at)
values
  ('dddddddd-0000-0000-0000-000000008001', 'bbbbbbbb-0000-0000-0000-000000000080', ((now() - interval '9 hours') at time zone 'Australia/Perth')::date, 'Danny Rowe', 'crew',
   now() - interval '9 hours', '11111111-1111-1111-1111-111111111180', now() - interval '1 hour', 5, now()),
  ('dddddddd-0000-0000-0000-000000008002', 'bbbbbbbb-0000-0000-0000-000000000080', ((now() - interval '9 hours') at time zone 'Australia/Perth')::date, 'Mick Tan', 'crew',
   now() - interval '9 hours', '11111111-1111-1111-1111-111111111180', null, 0, null),
  ('dddddddd-0000-0000-0000-000000008003', 'bbbbbbbb-0000-0000-0000-000000000080', ((now() - interval '9 hours') at time zone 'Australia/Perth')::date, 'Jo Marsh', 'crew',
   now() - interval '9 hours', '11111111-1111-1111-1111-111111111180', null, 0, null),
  ('dddddddd-0000-0000-0000-000000008004', 'bbbbbbbb-0000-0000-0000-000000000080', ((now() - interval '50 hours') at time zone 'Australia/Perth')::date, 'Kel Brady', 'crew',
   now() - interval '50 hours', '11111111-1111-1111-1111-111111111180', null, 0, null),
  ('dddddddd-0000-0000-0000-000000008005', 'bbbbbbbb-0000-0000-0000-000000000080', ((now() - interval '9 hours') at time zone 'Australia/Perth')::date, 'Ada Lowe', 'crew',
   now() - interval '9 hours', '11111111-1111-1111-1111-111111111180', null, 0, null);

do $$
declare d public.site_signins;
begin
  select * into d from public.site_signins where id = 'dddddddd-0000-0000-0000-000000008001';
  assert d.signed_out_stated_at is null, 'a sign-in was born with a leaving time';
  assert d.signout_reminders = 0 and d.signout_reminded_at is null, 'a sign-in was born already reminded';
  raise notice 'PASS  a sign-in is born with no leaving time and no reminder marks, whatever the phone sent';
end $$;

-- A leaving time is stated at the sign-out, not before it.
select tests.expect_error($q$
  update public.site_signins set signed_out_stated_at = now() - interval '2 hours' where id = 'dddddddd-0000-0000-0000-000000008001'
$q$, 'stated when they are signed out');

-- Gate duty signs Danny out late and says when he left.
update public.site_signins
   set signed_out_at = now(), signed_out_on_device_at = now(), signed_out_stated_at = now() - interval '2 hours'
 where id = 'dddddddd-0000-0000-0000-000000008001';
do $$
declare d public.site_signins;
begin
  select * into d from public.site_signins where id = 'dddddddd-0000-0000-0000-000000008001';
  assert d.signed_out_at is not null, 'the sign-out was not recorded';
  assert d.signed_out_stated_at = now() - interval '2 hours', 'the stated leaving time was not kept as given';
  assert d.signed_out_on_device_at = now(), 'the tap''s own clock was not kept beside the stated time';
  assert d.signed_out_by = '11111111-1111-1111-1111-111111111180', 'who stated the time was not recorded';
  raise notice 'PASS  gate duty states the time someone left; the tap and who tapped are kept beside it';
end $$;

-- Signed out is frozen, the stated time with it: the policy gives the account no row to change …
update public.site_signins set signed_out_stated_at = now() - interval '3 hours' where id = 'dddddddd-0000-0000-0000-000000008001';
do $$ begin
  assert (select signed_out_stated_at from public.site_signins where id = 'dddddddd-0000-0000-0000-000000008001') = now() - interval '2 hours',
    'a stated leaving time was changed after the sign-out';
end $$;

-- A time that cannot be true is refused, never replaced.
select tests.expect_error($q$
  update public.site_signins set signed_out_at = now(), signed_out_stated_at = now() - interval '10 hours' where id = 'dddddddd-0000-0000-0000-000000008003'
$q$, 'not after the time they signed in');
select tests.expect_error($q$
  update public.site_signins set signed_out_at = now(), signed_out_stated_at = now() + interval '30 minutes' where id = 'dddddddd-0000-0000-0000-000000008003'
$q$, 'has not happened yet');
select tests.expect_error($q$
  update public.site_signins set signed_out_at = now(), signed_out_stated_at = now() - interval '1 hour' where id = 'dddddddd-0000-0000-0000-000000008004'
$q$, 'more than a day after');
do $$ begin
  assert (select signed_out_at from public.site_signins where id = 'dddddddd-0000-0000-0000-000000008003') is null, 'a refused sign-out still signed the row out';
  raise notice 'PASS  a leaving time before the sign-in, in the future or more than a day on is refused';
end $$;

-- A row left open two days ago is closed with the time they left that day.
update public.site_signins
   set signed_out_at = now(), signed_out_stated_at = now() - interval '42 hours'
 where id = 'dddddddd-0000-0000-0000-000000008004';
do $$ begin
  assert (select signed_out_stated_at from public.site_signins where id = 'dddddddd-0000-0000-0000-000000008004') = now() - interval '42 hours',
    'an old open row could not be closed with the time they left';
  raise notice 'PASS  a row left open on an earlier day is closed with the time they left that day';
end $$;

-- An account does not write the reminder marks.
select tests.expect_error($q$
  update public.site_signins set signout_reminders = 1, signout_reminded_at = now() where id = 'dddddddd-0000-0000-0000-000000008003'
$q$, 'are the server');
select tests.expect_error($q$
  update public.site_signins set signout_digest_at = now() where id = 'dddddddd-0000-0000-0000-000000008003'
$q$, 'are the server');

-- The labourer signs himself out by the tap, and cannot say he left earlier.
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222280","role":"authenticated"}', true);
set local role authenticated;
select tests.expect_error($q$
  update public.site_signins set signed_out_at = now(), signed_out_stated_at = now() - interval '3 hours' where id = 'dddddddd-0000-0000-0000-000000008002'
$q$, 'Only whoever runs the gate');
update public.site_signins set signed_out_at = now(), signed_out_on_device_at = now() where id = 'dddddddd-0000-0000-0000-000000008002';
do $$
declare m public.site_signins;
begin
  select * into m from public.site_signins where id = 'dddddddd-0000-0000-0000-000000008002';
  assert m.signed_out_at is not null and m.signed_out_stated_at is null, 'a labourer''s own tap did not sign him out as a tap';
  raise notice 'PASS  a labourer signs out by the tap alone; a stated time is not his to give';
end $$;

-- The server marks a reminder on an open row, and states nothing.
reset role;
select set_config('request.jwt.claims', '', true);
update public.site_signins set signout_reminders = signout_reminders + 1, signout_reminded_at = now(), signout_digest_at = now() where id = 'dddddddd-0000-0000-0000-000000008003';
select tests.expect_error($q$
  update public.site_signins set signed_out_at = now(), signed_out_stated_at = now() - interval '1 hour' where id = 'dddddddd-0000-0000-0000-000000008005'
$q$, 'Only whoever runs the gate');
-- … and the trigger refuses whoever the policy does not stop.
select tests.expect_error($q$
  update public.site_signins set signed_out_stated_at = now() - interval '3 hours' where id = 'dddddddd-0000-0000-0000-000000008001'
$q$, 'frozen');
do $$
declare j public.site_signins;
begin
  select * into j from public.site_signins where id = 'dddddddd-0000-0000-0000-000000008003';
  assert j.signout_reminders = 1 and j.signout_reminded_at is not null and j.signout_digest_at is not null, 'the server could not mark a reminder';
  assert j.signed_out_at is null, 'marking a reminder signed the row out';
  raise notice 'PASS  the server marks a reminder on an open row and cannot state a leaving time; a signed-out row is frozen';
end $$;

do $$ begin raise notice 'ALL STATED LEAVING TIME TESTS PASSED'; end $$;
rollback;
