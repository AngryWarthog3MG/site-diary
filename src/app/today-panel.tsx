'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { EntrySection } from '@/types/database';
import { createClient } from '@/lib/supabase/client';
import { detectSections } from '@/lib/capture/sections';
import { localDate } from '@/lib/capture/queue';
import { afterShift, shiftEndLabel } from '@/lib/home/shift';
import { Fold } from '@/components/fold';
import * as sync from '@/lib/capture/sync';
import { SectionChips } from '@/components/section-chips';
import { QueueStatus } from '@/components/queue-status';
import { ReminderToggle } from '@/components/reminder-toggle';
import { fmtDate } from '@/lib/pdf/dates';
import { isRestDay } from '@/lib/calendar';
import { OutboxStatus } from '@/components/outbox-status';

interface WeatherRow {
  temp_max: number | null;
  temp_min: number | null;
  rainfall_mm: number | null;
  wind_dir: string | null;
  wind_kmh: number | null;
  station_name: string | null;
  station_distance_km: number | null;
  source?: string | null;
}

interface TodayEntry {
  id: string;
  status: string;
  entry_no: string | null;
  transcript_raw: string | null;
  segments: number;
  awaitingTranscription: number;
  hasProposal: boolean;
  hasRecord: boolean;
}

const n = (value: number | null, unit: string, digits = 1) =>
  value == null ? '—' : `${value.toFixed(digits)}${unit}`;

/**
 * The weather in one line, saying only what was read. A dash for a missing
 * figure read as a broken screen; a reading the Bureau has not given yet is
 * simply not mentioned.
 */
function weatherLine(w: WeatherRow): string {
  const parts: string[] = [];
  if (w.temp_max != null) parts.push(n(w.temp_max, '°'));
  if (w.rainfall_mm != null) parts.push(w.rainfall_mm === 0 ? 'no rain since 9am' : `${n(w.rainfall_mm, '')} mm since 9am`);
  if (w.wind_kmh != null) parts.push(`${w.wind_dir ? `${w.wind_dir} ` : ''}${n(w.wind_kmh, '', 0)} km/h`);
  if (parts.length === 0) parts.push('No reading yet today');
  if (w.source === 'manual') parts.push('entered by hand');
  else if (w.station_name) parts.push(w.station_name);
  return parts.join(' · ');
}

function firstOrNull<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null;
  return (value as T | null) ?? null;
}

/**
 * The live half of the Today screen.
 *
 * Client-side because the entry date has to be the *device's* local date —
 * a Perth knock-off at 17:30 is already tomorrow in UTC, and the diary would
 * open the wrong day.
 */
export function TodayPanel({
  projectId,
  canRecord,
  addsPhotos,
  canPrestart,
  roleLabel,
  doors = { prestart: true, permits: true, incidents: true, signin: true, plant: true, entries: true, weekly: true },
}: {
  projectId: string;
  canRecord: boolean;
  /** Runs the site but does not write the draft (the leading hand): adds the day's photographs from the diary (README R172). */
  addsPhotos?: boolean;
  canPrestart: boolean;
  roleLabel: string;
  /** Which of the screens this panel links to are ticked for this person (README R57). A row for a closed screen is not drawn. */
  doors?: { prestart: boolean; permits: boolean; incidents: boolean; signin: boolean; plant: boolean; entries?: boolean; weekly?: boolean };
}) {
  const router = useRouter();
  const [date, setDate] = useState('');
  const [writingOut, setWritingOut] = useState(false);
  const [entry, setEntry] = useState<TodayEntry | null>(null);
  // Today's diary when someone else on the job opened it first. One document
  // per day: a second recording would be refused, so the button gives way to
  // a line saying who has it and a way to look.
  const [othersToday, setOthersToday] = useState<{ id: string; who: string; labour: number } | null>(null);
  // Machines whose last plant prestart today said Not to be used.
  const [taggedOut, setTaggedOut] = useState<string[]>([]);
  // Deliveries booked for today on this job, and how many for tomorrow (README R127).
  const [deliveries, setDeliveries] = useState<{ today: Array<{ id: string; text: string }>; tomorrow: number }>({ today: [], tomorrow: 0 });
  const [prestart, setPrestart] = useState<{ id: string; done: boolean; signed: number } | null>(null);
  // The day's plant checks beside the prestart (README R152): machines on the job, how many walked around today, how many tagged out.
  const [plantChecks, setPlantChecks] = useState<{ machines: number; checked: number; tagged: number } | null>(null);
  const [tomorrowPrestart, setTomorrowPrestart] = useState<{ id: string; date: string } | null>(null);
  // The diary opens after the shift (README R97). False on the server so the first paint matches; the clock ticks once a minute.
  const [afterTheShift, setAfterTheShift] = useState(false);
  useEffect(() => {
    const tick = () => setAfterTheShift(afterShift(new Date()));
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);
  const [onSite, setOnSite] = useState(0);
  const [safety, setSafety] = useState({ open: 0, overdue: 0 });
  const [permits, setPermits] = useState({ live: 0, expired: 0 });
  const [weather, setWeather] = useState<WeatherRow | null>(null);
  const [weatherNote, setWeatherNote] = useState<string | null>(null);
  const [attribution, setAttribution] = useState<string | null>(null);
  const [missingDays, setMissingDays] = useState<string[]>([]);
  const [unfinished, setUnfinished] = useState<Array<{
    id: string; date: string; mine: boolean; labour: number; words: boolean; correctionOf: string | null;
  }>>([]);
  const [binning, setBinning] = useState<string | null>(null);
  const [week, setWeek] = useState<Array<{ date: string; label: string; state: string; href: string | null }>>([]);
  // The week's weather, one reading per day, from the same entries the strip
  // is built from. Wet days are what a delay claim leans on later.
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  /**
   * Work already retried this session.
   *
   * Transcription and extraction are kicked off by the sync queue, and the
   * queue item is deleted as soon as the recording is safely on the server —
   * which is correct, but it means a *failed* transcript has nothing left to
   * retry it. A bad API key, a rate limit, a dropped connection, and the entry
   * sits there with audio and no words, for good.
   *
   * So Today picks up the unfinished work. The set stops it looping on
   * something that keeps failing: one attempt per entry per visit, and
   * reopening the screen tries again.
   */
  const attempted = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    const today = localDate();
    setDate(today);

    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data } = await supabase
        .from('entries')
        .select(
          `id, status, entry_no, transcript_raw, entry_audio(id, transcript_status), weather(*),
           entry_extractions(id, status), labour(id)`,
        )
        .eq('project_id', projectId)
        .eq('entry_date', today)
        .eq('author_id', user.id)
        .is('supersedes_entry_id', null)
        .maybeSingle();

      // Today's prestart: done, open, or not started. It is the first thing
      // that happens on a site each morning, so it sits at the top of Today.
      {
        const { data: ps } = await supabase
          .from('prestarts')
          .select('id, completed_at, prestart_attendees(id)')
          .eq('project_id', projectId)
          .eq('prestart_date', today)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        setPrestart(
          ps
            ? { id: ps.id as string, done: Boolean(ps.completed_at),
                signed: ((ps.prestart_attendees ?? []) as unknown[]).length }
            : null,
        );
        const [{ data: onJob }, { data: checks }] = await Promise.all([
          supabase.from('project_plant').select('plant_id').eq('project_id', projectId).eq('active', true),
          supabase.from('plant_prestarts').select('plant_id, fit_for_use').eq('project_id', projectId).eq('prestart_date', today).not('completed_at', 'is', null),
        ]);
        const machineIds = new Set(((onJob ?? []) as Array<{ plant_id: string }>).map((r) => r.plant_id));
        const seen = new Map<string, boolean>();
        for (const c of (checks ?? []) as Array<{ plant_id: string; fit_for_use: boolean }>) if (machineIds.has(c.plant_id) && !seen.has(c.plant_id)) seen.set(c.plant_id, Boolean(c.fit_for_use));
        setPlantChecks({ machines: machineIds.size, checked: seen.size, tagged: [...seen.values()].filter((fit) => !fit).length });
        // One saved the night before shows here so the evening's work is visible.
        const next = new Date(`${today}T12:00:00`);
        next.setDate(next.getDate() + 1);
        const { data: tm } = await supabase
          .from('prestarts')
          .select('id, prestart_date')
          .eq('project_id', projectId)
          .eq('prestart_date', localDate(next))
          .is('completed_at', null)
          .limit(1)
          .maybeSingle();
        setTomorrowPrestart(tm ? { id: tm.id as string, date: tm.prestart_date as string } : null);
      }

      {
        // Who is on site right now — the gate's list, for everyone on the job.
        const { count } = await supabase
          .from('site_signins')
          .select('id', { count: 'exact', head: true })
          .eq('project_id', projectId)
          .eq('signin_date', today)
          .is('signed_out_at', null);
        setOnSite(count ?? 0);
      }

      {
        // Safety: what is open, and what is late.
        const { data: inc } = await supabase
          .from('incidents')
          .select('id, incident_actions(due_on, done_at)')
          .eq('project_id', projectId)
          .neq('status', 'closed');
        const rows = (inc ?? []) as Array<{ id: string; incident_actions: Array<{ due_on: string | null; done_at: string | null }> }>;
        const { data: ia } = await supabase
          .from('inspection_actions')
          .select('due_on, done_at, inspection:inspections!inner(project_id)')
          .eq('inspection.project_id', projectId)
          .is('done_at', null);
        const lateInspections = ((ia ?? []) as Array<{ due_on: string | null; done_at: string | null }>).filter((a) => a.due_on != null && a.due_on < today).length;
        const { data: pm } = await supabase.from('permits').select('valid_from, valid_to').eq('project_id', projectId).eq('status', 'issued');
        const nowIso = new Date().toISOString();
        const permitRows = (pm ?? []) as Array<{ valid_from: string; valid_to: string }>;
        setPermits({ live: permitRows.filter((p) => p.valid_from <= nowIso && nowIso <= p.valid_to).length, expired: permitRows.filter((p) => p.valid_to < nowIso).length });
        setSafety({
          open: rows.length,
          overdue: rows.reduce((n, r) => n + r.incident_actions.filter((a) => a.done_at == null && a.due_on != null && a.due_on < today).length, 0) + lateInspections,
        });
      }

      {
        const { data: pp } = await supabase
          .from('plant_prestarts')
          .select('plant_id, fit_for_use, completed_at, plant:plant_register!inner(name)')
          .eq('project_id', projectId)
          .eq('prestart_date', today)
          .not('completed_at', 'is', null)
          .order('completed_at', { ascending: false });
        const latest = new Map<string, { fit: boolean; name: string }>();
        for (const r of pp ?? []) {
          if (latest.has(r.plant_id as string)) continue;
          const pl = firstOrNull<{ name: string }>(r.plant);
          latest.set(r.plant_id as string, { fit: Boolean(r.fit_for_use), name: pl?.name ?? 'A machine' });
        }
        setTaggedOut([...latest.values()].filter((v) => !v.fit).map((v) => v.name));
        // What is booked to arrive today, and tomorrow's count — booked only; received and cancelled are history.
        const tomorrow = new Date(`${today}T00:00:00Z`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
        const { data: dl } = await supabase
          .from('deliveries')
          .select('id, booked_for, item, quantity, supplier, window_text')
          .eq('project_id', projectId)
          .eq('status', 'booked')
          .in('booked_for', [today, tomorrow.toISOString().slice(0, 10)])
          .order('created_at');
        setDeliveries({
          today: (dl ?? []).filter((r) => r.booked_for === today).map((r) => ({ id: r.id as string, text: [r.item, r.quantity, r.supplier, r.window_text].filter(Boolean).join(' · ') })),
          tomorrow: (dl ?? []).filter((r) => r.booked_for !== today).length,
        });
      }

      {
        const { data: theirs } = await supabase
          .from('entries')
          .select('id, author_id, labour(id), author:profiles!entries_author_profiles_fkey(full_name, email)')
          .eq('project_id', projectId)
          .eq('entry_date', today)
          .neq('status', 'signed')
          .neq('author_id', user.id)
          .is('supersedes_entry_id', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (theirs) {
          const who = firstOrNull<{ full_name: string | null; email: string | null }>(theirs.author);
          setOthersToday({
            id: theirs.id as string,
            who: who?.full_name ?? who?.email ?? 'someone else',
            labour: ((theirs.labour ?? []) as unknown[]).length,
          });
        } else {
          setOthersToday(null);
        }
      }

      if (data) {
        const segments = (data.entry_audio ?? []) as Array<{ transcript_status: string }>;
        const extractions = (data.entry_extractions ?? []) as Array<{ status: string }>;
        setEntry({
          id: data.id,
          status: data.status,
          entry_no: (data.entry_no as string | null) ?? null,
          transcript_raw: data.transcript_raw,
          segments: segments.length,
          awaitingTranscription: segments.filter((s) => s.transcript_status !== 'done').length,
          hasProposal: extractions.some((e) => e.status === 'pending'),
          hasRecord: ((data.labour ?? []) as unknown[]).length > 0,
        });
        // PostgREST returns an embedded one-to-one as an object, but the
        // untyped client cannot know that — accept either shape.
        setWeather(firstOrNull<WeatherRow>(data.weather));
      } else {
        setEntry(null);
      }
      setOffline(false);

      // The last week's holes: days after the project's first entry with no
      // entry from anyone. Silence is the failure mode a diary can't see.
      {
        const since = new Date(`${today}T00:00:00`);
        since.setDate(since.getDate() - 7);
        const sinceStr = localDate(since);
        const { data: recent } = await supabase
          .from('entries')
          .select('id, entry_date, status, author_id, supersedes_entry_id, weather(temp_max, temp_min, rainfall_mm, wind_dir, wind_kmh, source)')
          .eq('project_id', projectId)
          .gte('entry_date', sinceStr);
        const { data: first } = await supabase
          .from('entries')
          .select('entry_date')
          .eq('project_id', projectId)
          .order('entry_date', { ascending: true })
          .limit(1)
          .maybeSingle();

        // The week at a glance: the trailing seven days, each with its
        // strongest state — a signed day beats a lingering draft on the
        // same date. The strip is the habit made visible.
        {
          // Each day's best row, and where a tap on it should go: the current
          // signed version if there is one, otherwise the open draft (yours
          // to finish, someone else's to look at), otherwise record that day.
          type RecentRow = { id: string; entry_date: string; status: string; author_id: string; supersedes_entry_id: string | null; weather?: unknown };
          const rows = (recent ?? []) as RecentRow[];
          const replaced = new Set(rows.filter((r) => r.status === 'signed' && r.supersedes_entry_id).map((r) => r.supersedes_entry_id as string));
          const byDate = new Map<string, { status: string; href: string }>();
          for (const row of rows) {
            const date = row.entry_date;
            const have = byDate.get(date);
            if (row.status === 'signed') {
              if (replaced.has(row.id)) continue;
              byDate.set(date, { status: 'signed', href: `/entries/${row.id}/signed` });
            } else if (!have || have.status !== 'signed') {
              const mine = row.author_id === user.id || canRecord;
              if (!have || (mine && !have.href.endsWith('/review'))) {
                byDate.set(date, { status: 'draft', href: mine ? `/entries/${row.id}/review` : `/entries/${row.id}/signed` });
              }
            }
          }
          const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
          const strip: Array<{ date: string; label: string; state: string; href: string | null }> = [];
          const cursor = new Date(`${today}T00:00:00`);
          cursor.setDate(cursor.getDate() - 6);
          for (let i = 0; i < 7; i += 1) {
            const date = localDate(cursor);
            const best = byDate.get(date);
            strip.push({
              date,
              label: DOW[cursor.getDay()],
              state: best ? best.status : date === today ? 'today' : isRestDay(date) ? 'rest' : 'gap',
              href: best ? best.href : date === today ? null : `/record?project=${projectId}&date=${date}`,
            });
            cursor.setDate(cursor.getDate() + 1);
          }
          setWeek(strip);
        }

        if (first) {
          // A day with only a draft has no record. It used to count as
          // covered here, which is how five half-finished days on one job
          // sat invisible for a week.
          const have = new Set(
            (recent ?? []).filter((r) => r.status === 'signed').map((r) => r.entry_date as string),
          );
          const gaps: string[] = [];
          const cursor = new Date(`${today}T00:00:00`);
          cursor.setDate(cursor.getDate() - 1);
          for (let i = 0; i < 7; i += 1) {
            const day = localDate(cursor);
            if (day < (first.entry_date as string)) break;
            // A weekend with nothing recorded is a rest day, not a missing one.
            if (!have.has(day) && !isRestDay(day)) gaps.push(day);
            cursor.setDate(cursor.getDate() - 1);
          }
          setMissingDays(gaps);
        }
      }

      // Days started and never signed. The data is already typed in for
      // some of them; the record just does not know yet.
      {
        const { data: drafts } = await supabase
          .from('entries')
          .select('id, entry_date, author_id, transcript_raw, supersedes_entry_id, labour(id)')
          .eq('project_id', projectId)
          .eq('status', 'draft')
          .lt('entry_date', today)
          .order('entry_date', { ascending: true })
          .limit(20);
        // The serials of the signed days these corrections point at — a
        // plain second lookup rather than a self-join the client has to
        // know the constraint name for.
        const priorIds = (drafts ?? [])
          .map((d) => d.supersedes_entry_id as string | null)
          .filter((v): v is string => Boolean(v));
        const priorNo = new Map<string, string>();
        if (priorIds.length > 0) {
          const { data: priors } = await supabase.from('entries').select('id, entry_no').in('id', priorIds);
          for (const p of priors ?? []) if (p.entry_no) priorNo.set(p.id as string, p.entry_no as string);
        }
        setUnfinished(
          (drafts ?? []).map((d) => ({
            id: d.id as string,
            date: d.entry_date as string,
            mine: d.author_id === user.id,
            labour: ((d.labour ?? []) as unknown[]).length,
            words: Boolean(d.transcript_raw),
            correctionOf: d.supersedes_entry_id ? (priorNo.get(d.supersedes_entry_id as string) ?? null) : null,
          })),
        );
      }

      // Everything the screen needs to say what today is has arrived. The
      // weather and any stalled-work retries below can take seconds on a
      // weak connection; the status line and prestart row should not wait.
      setLoading(false);

      // Pick up anything the sync queue started and could not finish.
      if (data) {
        const segments = (data.entry_audio ?? []) as Array<{ transcript_status: string }>;
        const stalled = segments.some((s) => s.transcript_status !== 'done');
        const extractions = (data.entry_extractions ?? []) as Array<{ status: string }>;
        const needsExtraction =
          Boolean(data.transcript_raw) && !extractions.some((e) => e.status === 'pending');

        const resume = async (kind: string, path: string) => {
          const key = `${data.id}:${kind}`;
          if (attempted.current.has(key)) return false;
          attempted.current.add(key);
          const response = await fetch(path, { method: 'POST' }).catch(() => null);
          return Boolean(response?.ok);
        };

        if (stalled && (await resume('transcribe', `/api/entries/${data.id}/transcribe`))) {
          void load();
          return;
        }
        if (needsExtraction && (await resume('extract', `/api/entries/${data.id}/extract`))) {
          void load();
          return;
        }
      }

      // Attach observations to the draft if there is one, otherwise just show
      // the current conditions. Both are best effort — no signal simply means
      // no weather on screen, and none of it blocks recording.
      const refresh =
        data && data.status !== 'signed'
          ? fetch(`/api/entries/${data.id}/weather`, { method: 'POST' })
          : fetch(`/api/projects/${projectId}/weather?date=${today}`);

      const result = await refresh.then((r) => (r.ok ? r.json() : null));
      if (result) {
        if (result.weather) setWeather(result.weather as WeatherRow);
        setWeatherNote(result.reason ?? null);
        setAttribution(result.attribution ?? null);
      }
    } catch {
      // No signal: the queue below still tells the supervisor what is on the phone.
      setOffline(true);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
    // A finished sync changes what today looks like.
    return sync.subscribe(() => void load());
  }, [load]);

  /** Bin a draft that will never be finished. Signed days cannot be binned. */
  async function binDraft(id: string) {
    if (!window.confirm('Bin this unfinished day? Anything typed into it is thrown away. Signed days are never affected.')) return;
    setBinning(id);
    try {
      const response = await fetch(`/api/entries/${id}/discard`, { method: 'POST' });
      if (response.ok) void load();
    } finally {
      setBinning(null);
    }
  }

  /**
   * The written way in.
   *
   * Talking is faster on a good day, but not every day is one — a supervisor
   * on a quiet site, or one who would simply rather type, should not have to
   * record a word to keep the diary. This opens today's draft (the same draft
   * a recording would open) and goes straight to the review screen, where
   * every section already takes items by hand.
   */
  async function writeItOut() {
    setWritingOut(true);
    try {
      if (entry) {
        router.push(`/entries/${entry.id}/review`);
        return;
      }
      const response = await fetch('/api/entries', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectId, entryDate: localDate() }),
      });
      const json = await response.json().catch(() => null);
      if (response.ok && json?.entryId) {
        router.push(`/entries/${json.entryId}/review`);
        return;
      }
      setWritingOut(false);
    } catch {
      // No signal. Recording still queues offline; typing needs the server.
      setOffline(true);
      setWritingOut(false);
    }
  }

  const covered: Set<EntrySection> = detectSections(entry?.transcript_raw ?? '');

  const weekday = date ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(`${date}T12:00:00`).getDay()] : '';
  const holes = missingDays.filter((d) => !unfinished.some((u) => u.date === d));

  // One line says what today is. The button says what to do about it, so the
  // status only speaks when there is something the button does not say.
  const status = loading
    ? null
    : offline
      ? 'No signal — this is what is saved on the phone. It syncs when you are back in range.'
      : entry
        ? entry.status === 'signed'
          ? `Signed and on the record as ${entry.entry_no ?? 'today’s entry'}.`
          : entry.awaitingTranscription > 0
            ? `${entry.segments} recording${entry.segments === 1 ? '' : 's'} saved · ${entry.awaitingTranscription} still turning into words.`
            : entry.transcript_raw
              ? `${entry.segments} recording${entry.segments === 1 ? '' : 's'} saved and written up. Check it over, then sign.`
              : null
        : null;

  return (
    <section className="home-today" aria-label="Today">
      <p className="label">Today on site</p>
      <h2 className="home-date">
        {weekday || ' '} <span className="mono home-date__num">{date ? fmtDate(date) : ''}</span>
      </h2>
      {status && <p className="today-status">{status}</p>}

      {!loading && doors.signin && (
        <div className={`prestart-row ${onSite > 0 ? 'prestart-row--done' : ''}`}>
          <span><b className="row-kicker">Gate</b>{onSite > 0 ? `On site now · ${onSite}` : 'Nobody signed in at the gate yet'}</span>
          <Link href={`/signin?project=${projectId}`}>{canPrestart ? 'Sign-in' : 'Look'}</Link>
        </div>
      )}
      {!loading && canPrestart && doors.prestart && (
        <div className={`prestart-row ${prestart?.done ? 'prestart-row--done' : prestart ? 'prestart-row--open' : ''}`}>
          <span>
            <b className="row-kicker">Prestart</b>
            {prestart?.done
              ? `Prestart done · ${prestart.signed} signed on`
              : prestart
                ? prestart.signed === 0
                  ? 'Prestart ready · read it out and sign the crew on'
                  : `Prestart open · ${prestart.signed} signed on so far`
                : 'No prestart yet today'}
            {plantChecks && plantChecks.machines > 0 && (
              <span className={`row-sub${plantChecks.checked < plantChecks.machines ? ' staff__flag' : ''}`}>
                {plantChecks.checked} of {plantChecks.machines} machine{plantChecks.machines === 1 ? '' : 's'} checked
                {plantChecks.tagged > 0 ? ` · ${plantChecks.tagged} tagged out` : ''}
              </span>
            )}
          </span>
          {prestart ? (
            <Link className="prestart-row__go" href={`/prestart/${prestart.id}`}>{prestart.done ? 'View' : prestart.signed === 0 ? 'Open it' : 'Finish it'}</Link>
          ) : (
            <Link className="prestart-row__go" href={`/prestart/new?project=${projectId}`}>Start it</Link>
          )}
        </div>
      )}
      {!loading && canPrestart && doors.prestart && tomorrowPrestart && (
        <div className="prestart-row prestart-row--done">
          <span><b className="row-kicker">Prestart</b>Tomorrow&rsquo;s prestart is ready · {fmtDate(tomorrowPrestart.date)}</span>
          <Link href={`/prestart/${tomorrowPrestart.id}`}>Look it over</Link>
        </div>
      )}

      {/* The box is for the big button; a quiet row inside it was a box in a box (README R155). A member whose
          screens leave the diary out gets no box at all (README R168). */}
      {doors.entries !== false && (
      <div className={`home-actions${entry?.status !== 'signed' && ((othersToday && !entry) || (canRecord && !(entry?.segments || afterTheShift))) ? ' home-actions--flat' : ''}`}>
        {entry?.status === 'signed' ? (
          <>
            <Link className="button" href={`/entries/${entry.id}/signed`}>View the signed entry</Link>
            {canRecord && (
              <Link className="button button--quiet" href={`/record?project=${projectId}`}>Record a correction</Link>
            )}
          </>
        ) : othersToday && !entry ? (
          <div className="prestart-row prestart-row--open home-theirs">
            <span>
              <b className="row-kicker">Diary</b>
              {othersToday.who} has today&rsquo;s diary open
              {othersToday.labour > 0 ? ` · ${othersToday.labour} on labour so far` : ''}
            </span>
            <Link href={`/entries/${othersToday.id}/${canRecord ? 'review' : 'signed'}`}>{canRecord ? 'Open it' : 'Look'}</Link>
          </div>
        ) : canRecord ? (
          entry?.segments || afterTheShift ? (
            <>
              {/* The button opens the day to complete (README R143); talking it in is a choice on that screen.
                  With no signal the screen cannot open, and the recorder — which queues offline — is offered instead. */}
              <button className="button button--record" type="button" disabled={writingOut} onClick={writeItOut}>
                {writingOut ? 'Opening…' : entry ? 'Complete the Daily Diary' : 'Start the Daily Diary'}
              </button>
              {offline && (
                <Link className="home-typeit" href={`/record?project=${projectId}`}>No signal — talk it in instead; it keeps on the phone</Link>
              )}
            </>
          ) : (
            <div className="prestart-row home-later">
              <span><b className="row-kicker">Diary</b>{entry ? 'Complete the Daily Diary' : 'Start the Daily Diary'} — after the shift · from {shiftEndLabel()}</span>
              <button type="button" className="linklike" disabled={writingOut} onClick={writeItOut}>{writingOut ? 'Opening…' : entry ? 'Open it now' : 'Start it now'}</button>
            </div>
          )
        ) : (
          <p className="notice">
            You are on this job as {roleLabel}. Recording the diary is the site supervisor&rsquo;s;
            {canPrestart ? ' your prestarts and toolbox talks are in the menu.' : roleLabel === 'the labourer' ? ' sign in and out at the gate and report a hazard from the buttons above.' : ' the record and reports are in the menu.'}
          </p>
        )}
      </div>
      )}

      {doors.entries !== false && !canRecord && addsPhotos && (
        <Link className="button button--quiet home-review" href={`/entries?project=${projectId}`}>Add photos to today’s diary</Link>
      )}
      {doors.entries !== false && canRecord && entry && entry.status !== 'signed' && (entry.hasProposal || entry.hasRecord) && (
        <Link className="button button--quiet home-review" href={`/entries/${entry.id}/review`}>
          {entry.hasRecord ? 'Check today’s entry over and sign' : 'Check it over and sign'}
        </Link>
      )}



      {!loading && doors.permits && (permits.live > 0 || permits.expired > 0) && (
        <div className={`prestart-row ${permits.expired > 0 ? 'prestart-row--open' : 'prestart-row--done'}`}>
          <span><b className="row-kicker">Permits</b>{permits.live > 0 ? `${permits.live} permit${permits.live === 1 ? '' : 's'} to work live` : ''}{permits.live > 0 && permits.expired > 0 ? ' · ' : ''}{permits.expired > 0 ? `${permits.expired} past ${permits.expired === 1 ? 'its' : 'their'} window, not closed` : ''}</span>
          <Link href={`/permits?project=${projectId}`}>Permits</Link>
        </div>
      )}
      {!loading && doors.incidents && (safety.open > 0 || safety.overdue > 0) && (
        <div className={`prestart-row ${safety.overdue > 0 ? 'prestart-row--open' : ''}`}>
          <span><b className="row-kicker">Safety</b>{safety.open} safety report{safety.open === 1 ? '' : 's'} open{safety.overdue > 0 ? ` · ${safety.overdue} action${safety.overdue === 1 ? '' : 's'} overdue` : ''}</span>
          <Link href={`/incidents?project=${projectId}`}>Open</Link>
        </div>
      )}

      {(deliveries.today.length > 0 || deliveries.tomorrow > 0) && (
        <div className="prestart-row home-deliveries">
          <span>
            <b className="row-kicker">Deliveries</b>
            {deliveries.today.length > 0
              ? <>Arriving today: {deliveries.today.map((d) => d.text).join('; ')}{deliveries.tomorrow > 0 ? ` · ${deliveries.tomorrow} booked for tomorrow` : ''}</>
              : <>{deliveries.tomorrow} deliver{deliveries.tomorrow === 1 ? 'y' : 'ies'} booked for tomorrow</>}
          </span>
          <Link href={`/deliveries?project=${projectId}`}>Deliveries calendar</Link>
        </div>
      )}

      {taggedOut.length > 0 && (
        <div className="prestart-row prestart-row--open home-tagged">
          <span><b className="row-kicker">Plant</b>Not to be used today: {taggedOut.join(', ')}</span>
          {doors.plant && <Link href={`/plant?project=${projectId}`}>Plant</Link>}
        </div>
      )}
      {covered.size > 0 && (
        <div className="home-chips">
          <p className="caption">What you have talked about so far</p>
          <SectionChips covered={covered} />
        </div>
      )}
      <QueueStatus />
      <OutboxStatus />

      {week.length > 0 && (
        <div className="weekstrip home-week" aria-label="The last seven days">
          {week.map((day) => {
            const title = `${fmtDate(day.date)} — ${day.state === 'signed' ? 'signed · open the diary' : day.state === 'draft' ? 'started, not signed · open it' : day.state === 'today' ? 'today' : day.state === 'rest' ? 'weekend · rest day' : 'nothing written down · record it'}`;
            return day.href && doors.entries !== false ? (
              <Link key={day.date} href={day.href} className={`weekstrip__day weekstrip__day--${day.state} weekstrip__day--link`} title={title} aria-label={title}>
                <span className="weekstrip__num mono">{Number(day.date.slice(8, 10))}</span>
                <span className="weekstrip__dow">{day.label}</span>
              </Link>
            ) : (
              <span key={day.date} className={`weekstrip__day weekstrip__day--${day.state}`} title={title}>
                <span className="weekstrip__num mono">{Number(day.date.slice(8, 10))}</span>
                <span className="weekstrip__dow">{day.label}</span>
              </span>
            );
          })}
        </div>
      )}

      {doors.entries !== false && (unfinished.length > 0 || holes.length > 0) && (
        <div className="unfinished home-unfinished">
          <Fold label="Not signed yet" count={unfinished.length + holes.length}>
          {holes.map((d) => (
            <div key={d} className="unfinished__row">
              <div>
                <p className="mono unfinished__date">{fmtDate(d)}</p>
                <p className="unfinished__what">nothing written down</p>
              </div>
              <div className="unfinished__actions">
                <Link className="button button--quiet" href={`/record?project=${projectId}&date=${d}`}>Record it</Link>
              </div>
            </div>
          ))}
          {unfinished.map((d) => (
            <div key={d.id} className="unfinished__row">
              <div>
                <p className="mono unfinished__date">{fmtDate(d.date)}</p>
                <p className="unfinished__what">
                  {d.correctionOf ? `Correction to ${d.correctionOf} · ` : ''}
                  {d.labour > 0 ? `${d.labour} on labour` : 'no labour yet'}
                  {d.words ? ' · recording made' : ''}
                  {!d.mine ? ' · started by someone else' : ''}
                </p>
              </div>
              {d.mine || canRecord ? (
                <div className="unfinished__actions">
                  <Link className="button button--quiet" href={`/entries/${d.id}/review`}>Finish</Link>
                  {d.mine && (
                    <button type="button" className="quotebtn quotebtn--remove" disabled={binning === d.id} onClick={() => void binDraft(d.id)}>
                      {binning === d.id ? 'Binning…' : 'Bin'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="unfinished__actions">
                  <Link className="button button--quiet" href={`/entries/${d.id}/signed`}>Look</Link>
                </div>
              )}
            </div>
          ))}
          </Fold>
        </div>
      )}

      {!loading && (
        <p className="home-wx mono">
          {weather ? weatherLine(weather) : 'No weather reading yet today'}
          {' · '}
          {doors.weekly !== false && <Link className="linklike" href={`/reports/weekly?project=${projectId}`}>this week</Link>}
        </p>
      )}
      {weatherNote && <p className="notice gap">{weatherNote}</p>}
      <ReminderToggle />
    </section>
  );
}
