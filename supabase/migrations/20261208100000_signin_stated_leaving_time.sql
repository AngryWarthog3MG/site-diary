-- ============================================================================
-- Signing out, when the tap is not the time (README R196).
--
-- Four weeks of the gate on Curtin: 107 crew sign-ins, 34 signed out by the
-- person, 44 by a supervisor — eleven of those between 8 pm and 11 pm, each
-- recorded as the time of the tap, so the register read fourteen-hour days —
-- and 29 never signed out at all. The gate had no way to say "they left at
-- half past three"; the only clock it kept was the phone's at the moment of
-- the tap.
--
--   * signed_out_stated_at — the time the person left, as stated by whoever
--     signed them out. Null means the tap is the time, as it always was. The
--     tap's own clocks (signed_out_on_device_at, signed_out_at) and
--     signed_out_by are kept beside it: the record says both when they left
--     and who said so, when.
--   * Only gate duty states a time (app.can_run_talks) — never a labourer,
--     and never the server: a stated time is somebody's statement. It is after
--     the sign-in, not in the future, and within a day of the sign-in. A time
--     that fails is refused, never replaced — the phone-clock fallback is for
--     a tap, not for a statement.
--   * signout_reminded_at / signout_reminders — the server's marks for the
--     "still signed in" reminder to the person, so one row is told a bounded
--     number of times; signout_digest_at — the mark that the row has been
--     named to gate duty in the evening's list, so a cron fired twice names
--     nobody twice. No account writes any of the three.
-- ============================================================================

alter table public.site_signins
  add column signed_out_stated_at timestamptz,
  add column signout_reminded_at  timestamptz,
  add column signout_reminders    smallint not null default 0,
  add column signout_digest_at    timestamptz;

comment on column public.site_signins.signed_out_stated_at is
  'The time the person left, stated by whoever signed them out (gate duty only). Null = the tap is the time. README R196.';
comment on column public.site_signins.signout_reminded_at is
  'When the "still signed in" reminder last went for this row. Server only. README R196.';
comment on column public.site_signins.signout_reminders is
  'How many "still signed in" reminders this row has had. Server only. README R196.';
comment on column public.site_signins.signout_digest_at is
  'When this open row was named to gate duty in the evening list. Server only. README R196.';

-- A sign-in is born with none of it, whatever the phone sent.
create or replace function app.site_signins_fresh()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.signed_out_stated_at := null;
  new.signout_reminded_at := null;
  new.signout_reminders := 0;
  new.signout_digest_at := null;
  return new;
end;
$$;
create trigger b_site_signins_fresh
  before insert on public.site_signins
  for each row execute function app.site_signins_fresh();

-- The sign-out, as it stood (20260914210000), plus the stated time and the server's marks.
create or replace function app.site_signins_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.signed_out_at is not null then
    raise exception 'This sign-in is signed out and frozen.' using errcode = 'check_violation';
  end if;
  if new.project_id is distinct from old.project_id
     or new.signin_date is distinct from old.signin_date
     or new.person_name is distinct from old.person_name
     or new.company is distinct from old.company
     or new.contact is distinct from old.contact
     or new.person_kind is distinct from old.person_kind
     or new.inducted is distinct from old.inducted
     or new.self_signed is distinct from old.self_signed
     or new.signature_path is distinct from old.signature_path
     or new.rules_acknowledged_at is distinct from old.rules_acknowledged_at
     or new.signed_in_at is distinct from old.signed_in_at
     or new.signed_in_on_device_at is distinct from old.signed_in_on_device_at
     or new.signed_in_by is distinct from old.signed_in_by then
    raise exception 'A sign-in can only be signed out; nothing else on it changes.' using errcode = 'check_violation';
  end if;
  if (new.signout_reminded_at is distinct from old.signout_reminded_at
      or new.signout_reminders is distinct from old.signout_reminders
      or new.signout_digest_at is distinct from old.signout_digest_at)
     and auth.uid() is not null then
    raise exception 'The reminder marks on a sign-in are the server''s.' using errcode = 'insufficient_privilege';
  end if;
  if new.signed_out_at is null then
    if new.signed_out_stated_at is not null then
      raise exception 'The time someone left is stated when they are signed out, not before.' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  new.signed_out_at := now();
  new.signed_out_by := coalesce(auth.uid(), new.signed_out_by);
  if new.signed_out_on_device_at is null
     or new.signed_out_on_device_at < old.signed_in_on_device_at
     or new.signed_out_on_device_at > (old.signin_date::timestamp at time zone 'Australia/Perth') + interval '2 days' then
    new.signed_out_on_device_at := now();
    new.notes := concat_ws(' · ', new.notes, 'phone clock out of range at sign-out; server time used');
  end if;

  if new.signed_out_stated_at is not null then
    if auth.uid() is null or not app.can_run_talks(old.project_id) then
      raise exception 'Only whoever runs the gate states the time someone left.' using errcode = 'insufficient_privilege';
    end if;
    if new.signed_out_stated_at <= old.signed_in_on_device_at then
      raise exception 'The time they left is not after the time they signed in.' using errcode = 'check_violation';
    end if;
    if new.signed_out_stated_at > now() + interval '1 minute' then
      raise exception 'The time they left has not happened yet.' using errcode = 'check_violation';
    end if;
    if new.signed_out_stated_at > old.signed_in_on_device_at + interval '24 hours' then
      raise exception 'The time they left is more than a day after they signed in.' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
