-- A labourer who adds photographs to the day (README R199): off for everyone until whoever manages people on the
-- job switches it on; then that labourer writes a row for the job's day and reads back only their own — nothing of
-- the diary, nothing another person added; the switch is the manager's alone to set, and it is logged.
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
  ('11111111-ee83-0000-0000-000000000001', 'admin.lp@example.com'),
  ('11111111-ee83-0000-0000-000000000002', 'lab.lp@example.com'),
  ('11111111-ee83-0000-0000-000000000003', 'lab2.lp@example.com'),
  ('11111111-ee83-0000-0000-000000000004', 'lh.lp@example.com'),
  ('11111111-ee83-0000-0000-000000000005', 'sup.lp@example.com');
insert into public.organisations (id, name, code) values ('aaaaaaaa-ee83-0000-0000-000000000001', 'Labourer Photo Civil', 'LPC');
insert into public.projects (id, org_id, name, code) values
  ('bbbbbbbb-ee83-0000-0000-000000000001', 'aaaaaaaa-ee83-0000-0000-000000000001', 'Photo Job', 'X831'),
  ('bbbbbbbb-ee83-0000-0000-000000000002', 'aaaaaaaa-ee83-0000-0000-000000000001', 'Other Job', 'X832');
insert into public.project_members (project_id, user_id, role) values
  ('bbbbbbbb-ee83-0000-0000-000000000001', '11111111-ee83-0000-0000-000000000001', 'admin'),
  ('bbbbbbbb-ee83-0000-0000-000000000001', '11111111-ee83-0000-0000-000000000002', 'labourer'),
  ('bbbbbbbb-ee83-0000-0000-000000000001', '11111111-ee83-0000-0000-000000000003', 'labourer'),
  ('bbbbbbbb-ee83-0000-0000-000000000001', '11111111-ee83-0000-0000-000000000004', 'leading_hand'),
  ('bbbbbbbb-ee83-0000-0000-000000000001', '11111111-ee83-0000-0000-000000000005', 'supervisor'),
  ('bbbbbbbb-ee83-0000-0000-000000000002', '11111111-ee83-0000-0000-000000000002', 'labourer');
-- A day already open on the job, and one signed-looking day is not needed: the state function is asked for both.
insert into public.entries (id, project_id, author_id, entry_date, status)
values ('eeeeeeee-ee83-0000-0000-000000000001', 'bbbbbbbb-ee83-0000-0000-000000000001', '11111111-ee83-0000-0000-000000000005', '2026-12-14', 'draft');

set local role authenticated;

-- 1. Off by default: the labourer may not add, and the app is told so.
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000002","role":"authenticated"}';
do $$
begin
  if public.can_add_day_photos('bbbbbbbb-ee83-0000-0000-000000000001') then raise exception 'TESTFAIL: a labourer may add photos before being switched on'; end if;
  if public.day_photo_day_state('bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-14') is not null then raise exception 'TESTFAIL: the day''s state was told to someone who may not add'; end if;
end; $$;
select tests.expect_error(
  $q$insert into public.day_photos (project_id, taken_on, url) values ('bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-14', 'bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/a.jpg')$q$,
  'row-level security');

-- 2. The labourer cannot switch themselves on (no update reaches their row).
do $$
declare n integer;
begin
  update public.project_members set adds_photos = true where project_id = 'bbbbbbbb-ee83-0000-0000-000000000001' and user_id = '11111111-ee83-0000-0000-000000000002';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TESTFAIL: a labourer switched their own photos on'; end if;
end; $$;

-- 3. Nor can the leading hand or the supervisor: it is membership, and membership is the manager's.
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000004","role":"authenticated"}';
do $$
declare n integer;
begin
  update public.project_members set adds_photos = true where project_id = 'bbbbbbbb-ee83-0000-0000-000000000001' and user_id = '11111111-ee83-0000-0000-000000000002';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TESTFAIL: a leading hand switched a labourer''s photos on'; end if;
end; $$;

-- 4. The admin switches it on, and it is logged with who did it.
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000001","role":"authenticated","aal":"aal2"}';
update public.project_members set adds_photos = true where project_id = 'bbbbbbbb-ee83-0000-0000-000000000001' and user_id = '11111111-ee83-0000-0000-000000000002';
do $$
declare r public.member_access_events;
begin
  select * into r from public.member_access_events
   where project_id = 'bbbbbbbb-ee83-0000-0000-000000000001' and user_id = '11111111-ee83-0000-0000-000000000002' and kind = 'photos_on';
  if r.id is null then raise exception 'TESTFAIL: switching photos on was not logged'; end if;
  if r.changed_by <> '11111111-ee83-0000-0000-000000000001' then raise exception 'TESTFAIL: the log does not name who switched it'; end if;
  if r.new_role <> 'labourer' then raise exception 'TESTFAIL: the log does not carry the role'; end if;
end; $$;

-- 5. Now the labourer adds a photograph to the job's day, and learns where the day stands.
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000002","role":"authenticated"}';
do $$
begin
  if not public.can_add_day_photos('bbbbbbbb-ee83-0000-0000-000000000001') then raise exception 'TESTFAIL: switched on, the labourer still may not add'; end if;
  if public.day_photo_day_state('bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-14') <> 'open' then raise exception 'TESTFAIL: an open day did not read as open'; end if;
  if public.day_photo_day_state('bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-13') <> 'none' then raise exception 'TESTFAIL: a day with no diary did not read as not started'; end if;
end; $$;
insert into public.day_photos (id, project_id, taken_on, url, caption) values
  ('dddddddd-ee83-0000-0000-000000000001', 'bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-14', 'bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/lab.jpg', 'Garden bed 4 planted');

-- The same rules as anyone's: the job's folder for that day, never the future, frozen.
select tests.expect_error(
  $q$insert into public.day_photos (project_id, taken_on, url) values ('bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-14', 'bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-13/x.jpg')$q$,
  'folder');
do $$
declare n integer;
begin
  update public.day_photos set caption = 'changed' where id = 'dddddddd-ee83-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TESTFAIL: the labourer changed a day photo'; end if;
  delete from public.day_photos where id = 'dddddddd-ee83-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'TESTFAIL: the labourer deleted a day photo'; end if;
end; $$;

-- 6. The switch is the JOB's: on the other job this same labourer still may not.
select tests.expect_error(
  $q$insert into public.day_photos (project_id, taken_on, url) values ('bbbbbbbb-ee83-0000-0000-000000000002', '2026-12-14', 'bbbbbbbb-ee83-0000-0000-000000000002/day/2026-12-14/o.jpg')$q$,
  'row-level security');

-- 7. The leading hand adds one too (as before), and the supervisor reads both.
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000004","role":"authenticated"}';
insert into public.day_photos (id, project_id, taken_on, url) values
  ('dddddddd-ee83-0000-0000-000000000002', 'bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-14', 'bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/lh.jpg');
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000005","role":"authenticated"}';
do $$
begin
  if (select count(*) from public.day_photos where project_id = 'bbbbbbbb-ee83-0000-0000-000000000001') <> 2 then raise exception 'TESTFAIL: the supervisor does not read both photographs'; end if;
  if not app.day_photo_readable('bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/lab.jpg') then raise exception 'TESTFAIL: the supervisor cannot read the labourer''s file'; end if;
end; $$;

-- 8. The labourer reads back ONLY their own — row and file — and still nothing of the diary.
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000002","role":"authenticated"}';
do $$
begin
  if (select count(*) from public.day_photos) <> 1 then raise exception 'TESTFAIL: the labourer reads other than their own photographs'; end if;
  if (select id from public.day_photos) <> 'dddddddd-ee83-0000-0000-000000000001' then raise exception 'TESTFAIL: the labourer reads the wrong photograph'; end if;
  if not app.day_photo_readable('bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/lab.jpg') then raise exception 'TESTFAIL: the labourer cannot read their own file'; end if;
  if app.day_photo_readable('bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/lh.jpg') then raise exception 'TESTFAIL: the labourer reads the leading hand''s file'; end if;
  if (select count(*) from public.entries) <> 0 then raise exception 'TESTFAIL: the labourer reads the diary'; end if;
end; $$;

-- 9. The other labourer, not switched on, writes none and reads none.
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000003","role":"authenticated"}';
select tests.expect_error(
  $q$insert into public.day_photos (project_id, taken_on, url) values ('bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-14', 'bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/b.jpg')$q$,
  'row-level security');
do $$
begin
  if (select count(*) from public.day_photos) <> 0 then raise exception 'TESTFAIL: a labourer not switched on reads the day photos'; end if;
  if app.day_photo_readable('bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/lab.jpg') then raise exception 'TESTFAIL: a labourer not switched on reads a file'; end if;
end; $$;

-- 10. Switched off again: logged, the labourer adds no more, and keeps reading what they added.
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000001","role":"authenticated","aal":"aal2"}';
update public.project_members set adds_photos = false where project_id = 'bbbbbbbb-ee83-0000-0000-000000000001' and user_id = '11111111-ee83-0000-0000-000000000002';
do $$
begin
  if not exists (select 1 from public.member_access_events where user_id = '11111111-ee83-0000-0000-000000000002' and kind = 'photos_off') then
    raise exception 'TESTFAIL: switching photos off was not logged';
  end if;
end; $$;
set local request.jwt.claims = '{"sub":"11111111-ee83-0000-0000-000000000002","role":"authenticated"}';
select tests.expect_error(
  $q$insert into public.day_photos (project_id, taken_on, url) values ('bbbbbbbb-ee83-0000-0000-000000000001', '2026-12-14', 'bbbbbbbb-ee83-0000-0000-000000000001/day/2026-12-14/c.jpg')$q$,
  'row-level security');
do $$
begin
  if (select count(*) from public.day_photos) <> 1 then raise exception 'TESTFAIL: switched off, the labourer lost sight of the photograph they added'; end if;
end; $$;

rollback;
