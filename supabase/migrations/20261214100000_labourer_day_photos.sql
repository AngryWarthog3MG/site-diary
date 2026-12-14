-- A labourer who adds photographs to the day (README R199).
--
-- Mitchell: "allow constant to upload photos too." Constant is a labourer. The crew's photographs of the day
-- (README R172, `day_photos`) are written by whoever runs the site — app.can_run_talks: leading hand and up — and a
-- labourer is not one of them. Making him a leading hand to take a photograph would hand him the gate, the
-- prestarts and the record's reads along with it. So it is a switch on the PERSON'S MEMBERSHIP, off for everyone
-- until whoever manages people on the job turns it on: `project_members.adds_photos`.
--
-- What it opens is exactly the day's photographs and nothing else: a row in `day_photos` and its file in
-- {project}/day/{date}/ of entry-photos. The labourer reads back only the photographs they added themselves — the
-- row and the file — and still reads nothing of the diary. Nothing about the photographs changes: frozen once added,
-- offered to the day's draft by the review screen, on the record only when the supervisor saves or signs.

alter table public.project_members add column if not exists adds_photos boolean not null default false;
comment on column public.project_members.adds_photos is
  'This person adds photographs to the day on this job (README R199) whatever their role — the one thing it opens. Set by whoever manages people on the job. A role that runs the site adds them anyway.';

-- Who may add a photograph to a day on this job: whoever runs the site, or a member switched on.
create or replace function app.can_add_day_photos(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_run_talks(p_project)
      or exists (select 1 from public.project_members pm
                  where pm.project_id = p_project and pm.user_id = (select auth.uid()) and pm.adds_photos);
$$;
revoke all on function app.can_add_day_photos(uuid) from public, anon;
grant execute on function app.can_add_day_photos(uuid) to authenticated, service_role;

-- The same question, for the app to ask (the labourer's home decides whether to draw the door).
create or replace function public.can_add_day_photos(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_add_day_photos(p_project);
$$;
revoke all on function public.can_add_day_photos(uuid) from public, anon;
grant execute on function public.can_add_day_photos(uuid) to authenticated;

-- Where the day's diary stands — not started, open, signed — for someone who adds photographs to it. A labourer
-- reads no entry, so the block could not tell them what happens to their photographs next; this says only that much,
-- and only to someone who may add them.
create or replace function public.day_photo_day_state(p_project uuid, p_date date)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when not app.can_add_day_photos(p_project) then null
    when exists (select 1 from public.entries e where e.project_id = p_project and e.entry_date = p_date and e.status::text <> 'signed') then 'open'
    when exists (select 1 from public.entries e where e.project_id = p_project and e.entry_date = p_date) then 'signed'
    else 'none'
  end;
$$;
revoke all on function public.day_photo_day_state(uuid, date) from public, anon;
grant execute on function public.day_photo_day_state(uuid, date) to authenticated;

-- The row: written by anyone who may add; read by the record's readers, and by the person who added it.
drop policy if exists day_photos_insert on public.day_photos;
create policy day_photos_insert on public.day_photos for insert to authenticated with check (app.can_add_day_photos(project_id));
drop policy if exists day_photos_reads_record on public.day_photos;
create policy day_photos_reads_record on public.day_photos as restrictive for select to authenticated
  using (app.reads_record(project_id) or added_by = (select auth.uid()));

create index if not exists day_photos_url on public.day_photos (url);

-- The file: written into the job's day folder by anyone who may add; read by the record's readers and by whoever
-- added the photograph it belongs to (the row names them — the file is uploaded first, the row right after).
drop policy if exists "day photos writable by crew" on storage.objects;
create policy "day photos writable by crew" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'entry-photos'
    and (storage.foldername(name))[2] = 'day'
    and app.can_add_day_photos(app.storage_project_id(name))
  );

create or replace function app.day_photo_readable(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.reads_record(app.storage_project_id(p_name))
      or exists (select 1 from public.day_photos d where d.url = p_name and d.added_by = (select auth.uid()));
$$;
revoke all on function app.day_photo_readable(text) from public, anon;
grant execute on function app.day_photo_readable(text) to authenticated;

-- The read lock on the record's media, as it stood (20261102150000) with the day folder given its own answer.
drop policy if exists "record media reads by role" on storage.objects;
create policy "record media reads by role" on storage.objects
  as restrictive
  for select to authenticated
  using (
    case
      when bucket_id in ('entry-audio', 'exports')
        then app.reads_record(app.storage_project_id(name))
      when bucket_id = 'entry-photos'
        then case
               when (storage.foldername(name))[2] = 'incident' then app.incident_photo_readable(name)
               when (storage.foldername(name))[2] = 'form' then app.form_photo_readable(name)
               when (storage.foldername(name))[2] = 'day' then app.day_photo_readable(name)
               else app.reads_record(app.storage_project_id(name))
             end
      else true
    end
  );

-- Who switched it, and when: kept with the other membership changes.
alter table public.member_access_events drop constraint member_access_events_kind_check;
alter table public.member_access_events add constraint member_access_events_kind_check
  check (kind in ('added', 'changed', 'removed', 'two_factor_reset', 'account_closed', 'account_reopened', 'photos_on', 'photos_off'));

create or replace function app.log_member_photos()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.adds_photos is distinct from old.adds_photos then
    insert into public.member_access_events (project_id, user_id, kind, old_role, new_role, old_screens, new_screens, old_finance, new_finance, money_before, money_after, changed_by)
    values (new.project_id, new.user_id, case when new.adds_photos then 'photos_on' else 'photos_off' end,
            old.role::text, new.role::text, old.screens, new.screens, old.finance, new.finance,
            app.role_sees_money(old.role::text, old.finance), app.role_sees_money(new.role::text, new.finance), auth.uid());
  end if;
  return null;
end;
$$;
drop trigger if exists project_members_log_photos on public.project_members;
create trigger project_members_log_photos after update of adds_photos on public.project_members
  for each row execute function app.log_member_photos();
