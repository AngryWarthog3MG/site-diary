'use client';

import type { MoneyState } from '@/lib/auth';
import { useCallback, useEffect, useMemo, useRef, useState, createContext, useContext } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { labourRowsText, labourRowsTotal, readLabourRows } from '@/lib/pdf/labour-rows';
import { begin, record, undo as undoStep, redo as redoStep, canUndo, canRedo, depth, type History } from '@/lib/undo/history';
import { SECTIONS, PHOTO_FIELDS, type FieldDef, type SectionDef } from '@/lib/review/fields';
import {
  GAP_PROMPTS,
  PHOTO_CATEGORIES,
  WARNING_GROUPS,
  WARNING_PROMPTS,
  reviewBlockingGaps,
  reviewQualityWarnings,
  type ItemGroup,
  type PhotoCategory,
  type ReviewPhoto,
  type ReviewSignature,
  type ReviewWeatherReading,
  type ReviewPayload,
} from '@/lib/review/schema';
import { matchRegister, plantNeedingPrestart, prestartHref } from '@/lib/review/warning-targets';
import { VariationRegisterPanel, type RegisterRow } from './variation-register-panel';
import { DayworksApproval } from './dayworks-approval';
import { moveDayworkToVariations } from '@/lib/review/move';
import { SECTION_KEYS, type SectionKey } from '@/lib/extraction/schema';
import {
  reconcilePour,
  type DocketChange,
  type DocketRead,
  type PourLike,
} from '@/lib/docket/reconcile';
import { compressPhoto } from '@/lib/photos/compress';
import { photoTakenAt } from '@/lib/photos/taken-at';
import { localDate } from '@/lib/capture/queue';
import {
  STANDARD_DAY_START,
  STANDARD_DAY_FINISH,
  STANDARD_DAY_HOURS,
} from '@/lib/extraction/completeness';
import { BrandMark } from '@/components/brand-mark';
import { DayNav } from '@/components/day-nav';
import type { DayNeighbours } from '@/lib/entries/neighbours';
import { SignaturePad } from '@/components/signature-pad';
import { SpecBlock, type SpecLine } from './spec-block';
import type { ReviewWeather } from './page';
import { fmtDate } from '@/lib/pdf/dates';
import { minutesBetween } from '@/lib/review/minutes';
import { workedHours } from '@/lib/review/hours';
import { freshDayPhotos } from '@/lib/photos/day';
import { fromGate, mergeGateIntoLabour, GATE_CLOCK_FIELDS, GATE_EDITED, GATE_CONFIRMED, normaliseName as gateName, type GateSignIn, type LabourItem } from '@/lib/signin/labour';
import { loadPlantOnJob, asKnownPlant } from '@/lib/plant/on-job';

type Item = Record<string, unknown>;

const SECTION_QUESTIONS: Record<SectionKey, string> = {
  labour: 'Nobody recorded on labour today — is that right?',
  plant: 'Nothing on plant today — is that right?',
  work_items: 'Nothing recorded as completed today — is that right?',
  variations: 'No variations today — is that right?',
  delays: 'No delays today — is that right?',
  site_events: 'Any instructions from the head contractor today, or anything outside our scope? Say "none" if not.',
  weather: 'Did the weather affect the work today?',
};

/** The six required sections map onto these groups; pours and quantities are extra. */
const REQUIRED_GROUP: Partial<Record<SectionKey, ItemGroup>> = {
  labour: 'labour',
  plant: 'plant',
  work_items: 'work_items',
  variations: 'variations',
  delays: 'delays',
  site_events: 'site_events',
};

const PHOTO_BUCKET = 'entry-photos';
type ReviewTab = ItemGroup | 'photos' | 'weather' | 'notes' | 'signoff' | 'spec';
/**
 * Tabs taken off the day's screen at Mitchell's request (README R144): the Spec look-up, and Instructions & events.
 * Events still exist as the diary's seventh section — the tab comes back the moment a day carries one (a proposal
 * heard an instruction, or an older day recorded one), so nothing on the record is ever hidden; with none, the day
 * asserts none, as a confirmed nil, rather than asking.
 */
const HIDDEN_TABS = new Set<ReviewTab>(['site_events', 'spec']);
const REVIEW_TABS: Array<{ key: ReviewTab; label: string }> = [
  ...SECTIONS.map((section) => ({ key: section.group, label: section.group === 'work_items' ? 'Works' : section.title })),
  { key: 'spec', label: 'Spec' },
  { key: 'photos', label: 'Photos' },
  { key: 'weather', label: 'Weather' },
  { key: 'notes', label: 'Notes' },
  { key: 'signoff', label: 'Sign-off' },
];

/**
 * One signing request for a batch of storage paths instead of one per photo.
 * A review with a dozen photos on a weak on-site connection should not fire
 * a dozen separate calls for thumbnails.
 */
function useSignedUrls(paths: readonly string[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = paths.join('\n');
  useEffect(() => {
    if (!key) {
      setUrls({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data } = await supabase.storage
        .from(PHOTO_BUCKET)
        .createSignedUrls(key.split('\n'), 3600);
      if (!cancelled) {
        const next: Record<string, string> = {};
        for (const row of data ?? []) {
          if (row.path && row.signedUrl) next[row.path] = row.signedUrl;
        }
        setUrls(next);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);
  return urls;
}

const PHOTO_LABELS: Record<PhotoCategory, string> = {
  progress: 'Progress',
  works: 'Works',
  delay: 'Delay',
  variation: 'Variation',
  pour: 'Pour',
  safety: 'Safety',
  general: 'General',
};


/** The variation register for the Variations tab (README R100): rows, whether this person may price, a reload after a save. */
const RegisterCtx = createContext<{ rows: RegisterRow[]; canManage: boolean; seesMoney: boolean; moneyLock: MoneyState; reload: () => void; projectId: string }>({ rows: [], canManage: false, seesMoney: false, moneyLock: 'none', reload: () => {}, projectId: '' });

export function ReviewScreen(props: {
  entryId: string;
  projectId: string;
  projectName: string;
  projectCode: string;
  entryDate: string;
  transcript: string | null;
  initial: ReviewPayload;
  initialNilConfirmed: SectionKey[];
  weather: ReviewWeather | null;
  hasProposal: boolean;
  hasStored: boolean;
  /** A correction of a signed day: it starts from what was signed and changes only by hand — the gate does not feed it (README R121). */
  isCorrection?: boolean;
  /** Set when someone else started this day and the viewer is helping with it. */
  startedBy?: string | null;
  /** Register names of plant with a signed plant prestart on this day. */
  plantPrestarted?: string[];
  /** The job's plant register (id, name), so a warning about a machine can open its prestart form (README R99). */
  plantRegister?: Array<{ id: string; name: string }>;
  /** Whether this person keeps the registers — prices and names on the Variations tab (README R100). */
  canManageRegisters?: boolean;
  /** The head contractor's name, for the signature on the Dayworks tab (README R192). */
  clientName?: string;
  /** Money access on this job (README R105), with the code entered (R106). */
  seesMoney?: boolean;
  /** Why the money is shut, when it is: the Variations tab says so and links to the code (R106). */
  moneyLock?: MoneyState;
  /** The day before and after, as recorded — back/forward from this day. */
  neighbours?: DayNeighbours;
  /** The one account that closes the day on this job (README R126); null = anyone with an authoring role. */
  closer?: { id: string; name: string } | null;
  viewerId?: string;
  /** When the day was handed over for the closer's sign-off, and by whom. */
  handedOver?: { at: string; byName: string; note: string | null } | null;
  /** Deliveries booked for this day (README R127) — a prompt for what to record, not a record itself. */
  deliveriesToday?: Array<{ id: string; text: string; received: boolean; docket: string | null }>;
}) {
  const router = useRouter();
  const [payload, setPayload] = useState<ReviewPayload>(props.initial);
  // Undo and redo for the day being written up (README R79). A step is a whole snapshot of what the
  // screen holds; putting one back saves the same way any other change does. Signing is not undoable
  // — a signed day is immutable and a correction is a new entry — so this ends at the signature.
  type Snapshot = { payload: ReviewPayload; nil: SectionKey[] };
  const [history, setHistory] = useState<History<Snapshot>>(() => begin({ payload: props.initial, nil: [...props.initialNilConfirmed] }));
  // A change made BY undo or redo is not itself a step.
  const steppingRef = useRef(false);
  const [nilConfirmed, setNilConfirmed] = useState<Set<SectionKey>>(
    new Set(props.initialNilConfirmed),
  );
  const [busy, setBusy] = useState<null | 'saving' | 'signing' | 'handing'>(null);
  // Signing is the one thing here that cannot be undone, so it takes two
  // taps: the first arms it and says so, the second signs. It disarms on
  // its own if the second tap does not come.
  const [signArmed, setSignArmed] = useState(false);
  useEffect(() => {
    if (!signArmed) return;
    const timer = window.setTimeout(() => setSignArmed(false), 8000);
    return () => window.clearTimeout(timer);
  }, [signArmed]);
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [activeTab, setActiveTab] = useState<ReviewTab>('labour');
  // The variation register, for the Variations tab (README R100).
  const [registerRows, setRegisterRows] = useState<RegisterRow[]>([]);
  const loadRegister = useCallback(async () => {
    const supabase = createClient();
    // The values come only through the locked function (README R105): empty for anyone without money access.
    const [{ data }, { data: values }] = await Promise.all([
      supabase.from('variation_register').select('id, seq, title, status, vr_ref, notes, estimate_source').eq('project_id', props.projectId),
      supabase.rpc('variation_values', { p_project: props.projectId }),
    ]);
    const money = new Map(((values ?? []) as Array<{ register_id: string; estimated_cost: unknown; agreed_cost: unknown }>).map((v) => [v.register_id, v]));
    setRegisterRows(((data ?? []) as Array<Omit<RegisterRow, 'estimated_cost' | 'agreed_cost'>>).map((r) => {
      const v = money.get(r.id);
      return { ...r, estimated_cost: v?.estimated_cost == null ? null : Number(v.estimated_cost), agreed_cost: v?.agreed_cost == null ? null : Number(v.agreed_cost) };
    }));
  }, [props.projectId]);
  useEffect(() => { void loadRegister(); }, [loadRegister]);

  const gaps = useMemo(() => reviewBlockingGaps(payload), [payload]);
  const qualityWarnings = useMemo(
    () => reviewQualityWarnings(payload, { plantPrestarted: props.plantPrestarted }),
    [payload, props.plantPrestarted],
  );
  const gapGroups = useMemo(
    () => new Set(gaps.map((gap) => GAP_PROMPTS[gap]?.group).filter(Boolean) as ItemGroup[]),
    [gaps],
  );
  const warningTabs = useMemo(
    () => new Set(qualityWarnings.map((warning) => WARNING_GROUPS[warning]).filter(Boolean)),
    [qualityWarnings],
  );

  /**
   * Autosave, debounced.
   *
   * Edits used to live only in this page's memory until Sign or "Save and
   * finish later" — so a stale tab, a crash or a dead battery ate them. A
   * supervisor's typed VR reference is part of the record's raw material;
   * losing it to a page reload is not acceptable. Every change now applies
   * to the draft a few seconds after they stop typing. Best effort and
   * silent: a failed autosave changes nothing visible, because Sign still
   * applies everything it can see.
   */
  const skipFirstAutosave = useRef(true);
  // The latest body, readable from a timer or a pagehide handler without a
  // stale closure; and whether anything is waiting to be saved.
  const latestBody = useRef<() => unknown>(() => ({}));
  latestBody.current = bodyForSubmit;
  const dirtyRef = useRef(false);
  // A photo or a signature is worth more than a keystroke and is often the
  // last thing done before the phone goes to the camera or the pocket, so
  // those save at once rather than after the typing pause.
  const urgentRef = useRef(false);
  // What the phone knows about the last save. Silence was the old behaviour
  // and it cost two days of photos; now a failure says so and keeps trying.
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const retryRef = useRef<{ timer: number | null; attempt: number }>({ timer: null, attempt: 0 });
  const autosaveTimerRef = useRef<number | null>(null);
  const inflightRef = useRef<Promise<unknown> | null>(null);
  const flush = useCallback((keepalive = false) => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    setSaveState('saving');
    inflightRef.current = fetch(`/api/entries/${props.entryId}/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(latestBody.current()),
      keepalive,
    })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        retryRef.current.attempt = 0;
        setSaveState('saved');
      })
      .catch(() => {
        dirtyRef.current = true;
        setSaveState('failed');
        // 5 s, 15 s, 45 s, then every two minutes, until it lands.
        const attempt = Math.min(retryRef.current.attempt + 1, 4);
        retryRef.current.attempt = attempt;
        const delay = [5_000, 15_000, 45_000, 120_000][attempt - 1];
        if (retryRef.current.timer) window.clearTimeout(retryRef.current.timer);
        retryRef.current.timer = window.setTimeout(() => flush(), delay);
      });
  }, [props.entryId]);
  // One step per pause in the work, not one per keystroke: a burst of typing undoes in one tap.
  useEffect(() => {
    if (steppingRef.current) { steppingRef.current = false; return; }
    const timer = window.setTimeout(() => {
      setHistory((h) => {
        // Opening the day is not a step, and neither is a change that left everything as it was.
        const sameNil = h.present.nil.length === nilConfirmed.size && h.present.nil.every((k) => nilConfirmed.has(k));
        if (h.present.payload === payload && sameNil) return h;
        return record(h, { payload, nil: [...nilConfirmed] });
      });
    }, 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, nilConfirmed]);

  const stepTo = useCallback((next: History<Snapshot>) => {
    steppingRef.current = true;
    setHistory(next);
    setPayload(next.present.payload);
    setNilConfirmed(new Set(next.present.nil));
  }, []);
  const stepBack = useCallback(() => { if (canUndo(history)) stepTo(undoStep(history)); }, [history, stepTo]);
  const stepForward = useCallback(() => { if (canRedo(history)) stepTo(redoStep(history)); }, [history, stepTo]);

  // The usual keys, but never over a text box's own undo: inside a field the browser's is better.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      if (e.shiftKey) stepForward(); else stepBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepBack, stepForward]);

  useEffect(() => {
    if (skipFirstAutosave.current) {
      skipFirstAutosave.current = false;
      return;
    }
    if (busy) return;
    dirtyRef.current = true;
    const delay = urgentRef.current ? 250 : 2500;
    urgentRef.current = false;
    const timer = window.setTimeout(() => flush(), delay);
    autosaveTimerRef.current = timer;
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, nilConfirmed]);
  // iOS reloads a backgrounded page without warning — a trip to the camera
  // is enough. Whatever is pending goes out the moment the page is hidden,
  // on a request the browser keeps alive after the page is gone.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush(true); };
    const onPageHide = () => flush(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flush]);

  const update = useCallback((group: ItemGroup, index: number, key: string, value: unknown) => {
    setPayload((prev) => {
      const items = [...(prev[group] as Item[])];
      items[index] = { ...items[index], [key]: value };
      return { ...prev, [group]: items };
    });
  }, []);

  // Several fields at once — a docket read can overrule volume, mix and
  // supplier in the same breath, and applying them one keystroke at a time
  // would race the autosave.
  const patchItem = useCallback((group: ItemGroup, index: number, patch: Item) => {
    setPayload((prev) => {
      const items = [...(prev[group] as Item[])];
      items[index] = { ...items[index], ...patch };
      return { ...prev, [group]: items };
    });
  }, []);

  // Several rows at once — crew chips and copy-from-last-entry land as a
  // batch, and answer the section's nil question the same way adding one does.
  const bulkAdd = useCallback((group: ItemGroup, items: Item[]) => {
    if (items.length === 0) return;
    setPayload((prev) => ({
      ...prev,
      [group]: [...(prev[group] as Item[]), ...items],
    }));
    setNilConfirmed((prev) => {
      const next = new Set(prev);
      for (const [key, mapped] of Object.entries(REQUIRED_GROUP)) {
        if (mapped === group) next.delete(key as SectionKey);
      }
      return next;
    });
  }, []);

  const addItem = useCallback((section: SectionDef) => {
    setPayload((prev) => ({
      ...prev,
      [section.group]: [...(prev[section.group] as Item[]), section.blank()],
    }));
    // Adding something answers the question.
    setNilConfirmed((prev) => {
      const next = new Set(prev);
      for (const [key, group] of Object.entries(REQUIRED_GROUP)) {
        if (group === section.group) next.delete(key as SectionKey);
      }
      return next;
    });
  }, []);

  const removeItem = useCallback((group: ItemGroup, index: number) => {
    setPayload((prev) => ({
      ...prev,
      [group]: (prev[group] as Item[]).filter((_, i) => i !== index),
    }));
  }, []);

  /**
   * Work filed under dayworks that belongs to a variation (README R81). One
   * tap moves the row, carrying its hours, photos and everything a variation
   * has no field for; the day's undo puts it back like any other change.
   */
  const moveToVariations = useCallback((index: number, registerSeq: number | null) => {
    setPayload((prev) => moveDayworkToVariations(prev, index, registerSeq) as ReviewPayload);
    // A variation now exists, so "no variations today" is no longer the answer.
    setNilConfirmed((prev) => {
      const next = new Set(prev);
      for (const [key, group] of Object.entries(REQUIRED_GROUP)) {
        if (group === 'variations') next.delete(key as SectionKey);
      }
      return next;
    });
    setActiveTab('variations');
  }, []);

  /**
   * The gate feeds the labour list. Whoever signed in at the gate today is on
   * it with the clock the gate saw; when they sign out, their finish and hours
   * follow — as long as the row is still the gate's (see src/lib/signin/labour.ts).
   * Checked when the screen opens, when it comes back to the front, and every
   * minute while it is open. Nothing here is stored until the supervisor saves
   * or signs, like everything else on this screen.
   */
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    async function syncGate() {
      // A correction is the supervisor's hand on a confirmed day. The gate fed the day before it was signed; feeding it
      // again put back people who had been taken off and wrote gate clocks over corrected ones (README R121).
      if (props.isCorrection) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const [{ data: gate }, { data: crewRows }] = await Promise.all([
          supabase
            .from('site_signins')
            .select('person_name, company, person_kind, signed_in_at, signed_in_on_device_at, signed_out_at, signed_out_on_device_at, signed_out_stated_at')
            .eq('project_id', props.projectId)
            .eq('signin_date', props.entryDate)
            .in('person_kind', ['crew', 'subcontractor']),
          supabase.from('crew').select('name, role').eq('project_id', props.projectId).eq('active', true),
        ]);
        if (cancelled || !gate || gate.length === 0) return;
        const roles = new Map<string, string | null>();
        for (const c of (crewRows ?? []) as Array<{ name: string; role: string | null }>) roles.set(gateName(c.name), c.role);
        let touched = false;
        setPayload((prev) => {
          const r = mergeGateIntoLabour(prev.labour as unknown as LabourItem[], gate as GateSignIn[], roles);
          if (!r.changed) return prev;
          touched = true;
          return { ...prev, labour: r.items as unknown as ReviewPayload['labour'] };
        });
        // Rows landing answers the section's nil question, as adding one by hand does.
        if (touched) {
          setNilConfirmed((prev) => {
            const next = new Set(prev);
            for (const [key, mapped] of Object.entries(REQUIRED_GROUP)) if (mapped === 'labour') next.delete(key as SectionKey);
            return next;
          });
        }
      } catch {
        // No signal: the list stands as it is until the next look.
      }
    }
    void syncGate();
    const timer = window.setInterval(() => void syncGate(), 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void syncGate(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [props.projectId, props.entryDate]);

  /**
   * The crew's progress photos feed the day (README R172): whatever was taken on this job today sits in
   * `day_photos`, and each is put on the draft once — a photograph the supervisor took off stays off, because
   * everything offered is remembered. Same cadence as the gate. Nothing is stored until the supervisor saves or signs.
   */
  const offeredPhotosRef = useRef<Set<string>>(new Set(props.initial.photos.map((p) => p.url)));
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    async function syncDayPhotos() {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const { data } = await supabase.from('day_photos').select('url, caption, taken_at').eq('project_id', props.projectId).eq('taken_on', props.entryDate).order('created_at');
        if (cancelled || !data || data.length === 0) return;
        const fresh = freshDayPhotos(data as Array<{ url: string; caption: string | null; taken_at: string | null }>, offeredPhotosRef.current);
        if (fresh.length === 0) return;
        for (const f of fresh) offeredPhotosRef.current.add(f.url);
        setPayload((prev) => ({ ...prev, photos: [...prev.photos, ...fresh] }));
      } catch {
        // No signal: the photos stand as they are until the next look.
      }
    }
    void syncDayPhotos();
    const timer = window.setInterval(() => void syncDayPhotos(), 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void syncDayPhotos(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [props.projectId, props.entryDate]);

  /**
   * The request body. The weather object is included only when it actually
   * holds a reading — an all-null weather block is not a manual entry, and
   * sending one would have the server treat prefilled emptiness as intent.
   */
  function bodyForSubmit() {
    const w = payload.weather;
    const hasReading =
      w != null &&
      (w.temp_max != null ||
        w.temp_min != null ||
        w.rainfall_mm != null ||
        w.wind_kmh != null ||
        Boolean(w.wind_dir?.trim()));
    const { weather: _weather, ...rest } = payload;
    return { ...rest, ...(hasReading ? { weather: w } : {}), sections: sectionsForSubmit() };
  }

  function sectionsForSubmit() {
    return SECTION_KEYS.map((key) => {
      const group = REQUIRED_GROUP[key];
      const count = group
        ? (payload[group] as Item[]).length
        : payload.weather_impact?.trim()
          ? 1
          : 0;

      // A hidden section with nothing in it is a confirmed nil by policy (README R144), never an open gap.
      const state = count > 0 ? 'captured' : nilConfirmed.has(key) || HIDDEN_TABS.has(key as ReviewTab) ? 'nil_confirmed' : 'gap';
      return { section: key, state, note: null } as const;
    });
  }

  const canClose = !props.closer || props.closer.id === props.viewerId;

  async function submit(mode: 'saving' | 'signing' | 'handing') {
    setBusy(mode);
    setError(null);
    // Sign and save carry the whole payload themselves. Nothing older may be
    // in flight or queued behind them.
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    if (retryRef.current.timer) window.clearTimeout(retryRef.current.timer);
    dirtyRef.current = false;
    await inflightRef.current?.catch(() => {});

    const body = bodyForSubmit();
    const url =
      mode === 'signing'
        ? `/api/entries/${props.entryId}/sign`
        : `/api/entries/${props.entryId}/apply`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(json?.error?.message ?? 'That did not save. Nothing was lost — try again.');
        return;
      }

      if (mode === 'signing') {
        router.push(`/entries/${props.entryId}/signed`);
        return;
      }
      if (mode === 'handing') {
        // Saved; now the hand-over itself, which stamps the day and tells the closer (README R126).
        const handed = await fetch(`/api/entries/${props.entryId}/ready`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
        const hj = await handed.json().catch(() => ({}));
        if (!handed.ok) { setError(hj?.error?.message ?? 'Saved, but the hand-over did not go through. Try again.'); return; }
      }

      router.push('/');
      return;
    } catch {
      setError('No signal. Nothing was saved — your recording is still safe on this phone.');
    } finally {
      setBusy(null);
    }
  }

  const unanswered = SECTION_KEYS.filter((key) => {
    const group = REQUIRED_GROUP[key];
    const count = group
      ? (payload[group] as Item[]).length
      : payload.weather_impact?.trim()
        ? 1
        : 0;
    return count === 0 && !nilConfirmed.has(key) && !HIDDEN_TABS.has(key as ReviewTab);
  });
  const unansweredSet = new Set(unanswered);
  const activeSection = SECTIONS.find((section) => section.group === activeTab);
  // The lines the Spec tab looks up: what was done and where, as typed now.
  const specLines: SpecLine[] = [
    ...payload.work_items.map((item, i) => ({ key: `work_items:${i}`, group: 'work_items' as const, text: String(item.description ?? ''), area: (item.area as string | null) ?? null })),
    ...payload.pours.map((item, i) => ({ key: `pours:${i}`, group: 'pours' as const, text: [item.location, item.mix_spec].filter(Boolean).join(' — '), area: null })),
    ...payload.variations.map((item, i) => ({ key: `variations:${i}`, group: 'variations' as const, text: String(item.description ?? ''), area: null })),
  ].filter((l) => l.text.trim());
  const activeReasons =
    activeSection == null
      ? []
      : gaps
          .filter((gap) => GAP_PROMPTS[gap]?.group === activeSection.group)
          .map((gap) => `${GAP_PROMPTS[gap].short}. ${GAP_PROMPTS[gap].why}`);

  function tabMeta(tab: ReviewTab) {
    if (tab === 'spec') {
      return { count: specLines.length, needsAnswer: false, hasGap: false, low: false };
    }
    if (tab === 'weather') {
      return {
        count: payload.weather_impact?.trim() ? 1 : 0,
        needsAnswer: unansweredSet.has('weather'),
        hasGap: warningTabs.has('weather'),
        low: false,
      };
    }
    if (tab === 'notes') {
      return {
        count: payload.notes?.trim() ? 1 : 0,
        needsAnswer: false,
        hasGap: false,
        low: false,
      };
    }
    if (tab === 'photos') {
      return {
        count: payload.photos.length,
        needsAnswer: false,
        hasGap: false,
        low: false,
      };
    }
    if (tab === 'signoff') {
      return {
        count: payload.signatures.length,
        needsAnswer: false,
        hasGap: false,
        low: false,
      };
    }
    const section = SECTIONS.find((s) => s.group === tab);
    const items = (payload[tab] as Item[]) ?? [];
    const sectionKey = Object.entries(REQUIRED_GROUP).find(([, group]) => group === tab)?.[0] as
      | SectionKey
      | undefined;
      return {
        count: items.length,
        needsAnswer: sectionKey ? unansweredSet.has(sectionKey) : false,
        hasGap: gapGroups.has(tab) || warningTabs.has(tab),
        low: section ? items.some((item) => item.confidence === 'low') : false,
      };
  }

  return (
    <RegisterCtx.Provider value={{ rows: registerRows, canManage: Boolean(props.canManageRegisters), seesMoney: Boolean(props.seesMoney), moneyLock: props.moneyLock ?? 'none', reload: () => void loadRegister(), projectId: props.projectId }}>
    <main className="app-shell review-shell">
      <section className="sheet review-sheet">
        <header className="review-hero">
          <div>
            <p className="label"><BrandMark size={18} /> {props.projectName}</p>
            {/*
              "Review diary" told you what the screen was for only if you had
              arrived from a recording. Half the time you have come here to
              write the day up from nothing, and there is nothing to review
              yet. Name it after the thing itself — the day's diary — and let
              the date say which day.
            */}
            <h1 className="page-title">
              {props.entryDate === localDate() ? 'Today’s diary' : `Diary for ${fmtDate(props.entryDate)}`}
            </h1>
            <p className="mono page-subtitle">
              {props.entryDate === localDate() ? `${props.projectCode} · ${fmtDate(props.entryDate)}` : props.projectCode}
            </p>
          </div>
          <div
            className={`review-state${gaps.length === 0 ? ' review-state--ready' : ' review-state--gaps'}`}
            aria-label="What is blocking signing"
          >
            {gaps.length === 0 ? (
              <span>Ready to sign</span>
            ) : (
              <>
                <strong>{gaps.length}</strong>
                <span>to fix before signing</span>
              </>
            )}
          </div>
        </header>
        <div className="review-undo" role="group" aria-label="Undo and redo">
          <button
            type="button"
            className="button button--quiet"
            onClick={stepBack}
            disabled={!canUndo(history) || busy !== null}
            title={canUndo(history) ? `Undo the last change to this day (${depth(history).back} to go back through)` : 'Nothing to undo on this day yet'}
          >
            ↶ Undo
          </button>
          <button
            type="button"
            className="button button--quiet"
            onClick={stepForward}
            disabled={!canRedo(history) || busy !== null}
            title={canRedo(history) ? `Put back what you just undid (${depth(history).forward})` : 'Nothing to put back'}
          >
            ↷ Redo
          </button>
          <span className="caption">Your changes to this day, until you sign it.</span>
        </div>
        {/* Talking it in is a choice here, not the front door (README R143): what is said is written up into these fields. */}
        <div className="review-talk">
          <Link className="button button--quiet review-talk__btn" href={`/record?project=${props.projectId}&date=${props.entryDate}`}>
            <span aria-hidden>🎙</span> Talk it in
          </Link>
          <span className="caption">Say what happened — labour, plant, works, delays — and it is written up into the fields below for you to check. Anything already here stays.</span>
        </div>
        {props.neighbours && <DayNav neighbours={props.neighbours} target="day" />}
        {saveState === 'failed' && (
          <p className="alert savestate" role="status">
            Not saved yet — the last save did not get through. Trying again; keep the app open
            until this clears. Nothing on the page is lost.
          </p>
        )}
        {saveState === 'saving' && <p className="caption savestate" role="status">Saving…</p>}
        {props.startedBy && (
          <p className="notice" style={{ marginTop: '0.75rem' }}>
            Started by {props.startedBy}. You are both working on this day — whoever saves last
            wins, so agree who finishes it. Whoever signs puts their name to it.
          </p>
        )}
        {(props.deliveriesToday?.length ?? 0) > 0 && (
          <p className="notice" style={{ marginTop: '0.75rem' }}>
            Booked to arrive this day: {props.deliveriesToday!.map((d) => `${d.text}${d.received ? ` (received${d.docket ? `, docket ${d.docket}` : ''})` : ''}`).join('; ')}.
            {' '}Record what actually came, and the docket, under Materials.
          </p>
        )}
        <p className="review-intro">
          {props.hasStored
            ? 'Your saved entry. Change anything that is not right.'
            : props.hasProposal
              ? 'Taken from your capture. Nothing here is on the record until you sign it.'
              : 'Nothing extracted yet. Add what happened by hand.'}
        </p>

      {props.hasProposal && !props.hasStored && payload.labour.length === 0 &&
        payload.plant.length === 0 && payload.work_items.length === 0 &&
        payload.variations.length === 0 && payload.delays.length === 0 &&
        payload.pours.length === 0 && payload.quantities.length === 0 && (
        <p className="notice" style={{ marginTop: '1rem' }}>
          Nothing in the recording described work that had already happened, so nothing was
          put in the entry — the diary records what was done, not what is planned. Add items
          by hand below, or record again at knock-off and this fills itself in.
        </p>
      )}

      {props.transcript && (
        <section className="review-transcript">
          <button
            type="button"
            className="quotebtn"
            onClick={() => setShowTranscript((v) => !v)}
          >
            {showTranscript ? 'Hide transcript' : 'Show full transcript'}
          </button>
          {showTranscript && <blockquote className="quote">{props.transcript}</blockquote>}
        </section>
      )}

      {gaps.length > 0 && (
        <div className="notice gap" style={{ marginTop: '1rem' }}>
          <p className="label" style={{ color: 'var(--amber)', margin: 0 }}>
            Before you can sign
          </p>
          <ul className="gaplist">
            {gaps.map((gap) => (
              <li key={gap}>{GAP_PROMPTS[gap]?.short ?? gap}</li>
            ))}
          </ul>
        </div>
      )}

      {qualityWarnings.length > 0 && (
        <section className="quality-panel">
          <div>
            <p className="label">Quality check</p>
            <p>{qualityWarnings.length} warning{qualityWarnings.length === 1 ? '' : 's'} before signing.</p>
          </div>
          <ul className="gaplist">
            {qualityWarnings.map((warning) => {
              const group = WARNING_GROUPS[warning];
              const tabLabel = group ? REVIEW_TABS.find((t) => t.key === group)?.label : null;
              const machines = warning === 'plant_without_prestart' ? plantNeedingPrestart(payload, props.plantPrestarted ?? []) : [];
              return (
                <li key={warning}>
                  {WARNING_PROMPTS[warning] ?? warning}
                  {/* Straight to the issue: the machine's own prestart form, or the section it lives in (README R99). */}
                  <span className="gaplist__doors">
                    {machines.map((name) => (
                      <Link key={name} className="quotebtn gaplist__door" href={prestartHref(props.projectId, matchRegister(name, props.plantRegister ?? []))}>
                        Do the prestart · {name}
                      </Link>
                    ))}
                    {group && tabLabel && (
                      <button type="button" className="quotebtn gaplist__door" onClick={() => { setActiveTab(group); document.querySelector('.review-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
                        Go to {tabLabel}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <nav className="review-tabs" aria-label="Review sections">
        {REVIEW_TABS.filter((tab) => !HIDDEN_TABS.has(tab.key) || tabMeta(tab.key).count > 0).map((tab) => {
          const meta = tabMeta(tab.key);
          const attention = meta.hasGap || meta.needsAnswer || meta.low;
          return (
            <button
              key={tab.key}
              type="button"
              className={`review-tab${activeTab === tab.key ? ' is-active' : ''}${
                attention ? ' review-tab--attention' : ''
              }`}
              onClick={() => setActiveTab(tab.key)}
            >
              <span>{tab.label}</span>
              <span className="review-tab__count mono">{meta.count}</span>
            </button>
          );
        })}
      </nav>

      <section className="review-panel">
        {activeSection && (
          <DocketSection
            section={activeSection}
            reasons={activeReasons}
            items={payload[activeSection.group] as Item[]}
            projectId={props.projectId}
            entryId={props.entryId}
            entryDate={props.entryDate}
            approval={{
              clientName: props.clientName?.trim() || 'the head contractor',
              canRecord: Boolean(props.canManageRegisters),
              // The draft goes first, so what is signed for is what is kept; the signature does not wait on a failure.
              beforeSign: async () => { flush(); await inflightRef.current?.catch(() => undefined); },
            }}
            onChange={update}
            onPatch={patchItem}
            onAdd={addItem}
            onBulkAdd={bulkAdd}
            onRemove={removeItem}
            onMoveToVariations={moveToVariations}
          />
        )}

        {activeTab === 'spec' && (
          <SpecBlock entryId={props.entryId} projectId={props.projectId} lines={specLines} />
        )}

        {activeTab === 'signoff' && (
          <SignaturesBlock
            projectId={props.projectId}
            entryId={props.entryId}
            signatures={payload.signatures}
            closerName={props.closer?.name ?? null}
            onChange={(signatures) => { urgentRef.current = true; setPayload((prev) => ({ ...prev, signatures })); }}
          />
        )}

        {activeTab === 'weather' && (
          <WeatherBlock
            weather={props.weather}
            reading={payload.weather}
            impact={payload.weather_impact}
            onReadingChange={(weather) => setPayload((prev) => ({ ...prev, weather }))}
            onChange={(value) => setPayload((prev) => ({ ...prev, weather_impact: value }))}
          />
        )}

        {activeTab === 'photos' && (
          <PhotosBlock
            photos={payload.photos}
            projectId={props.projectId}
            entryId={props.entryId}
            onChange={(photos) => { urgentRef.current = true; setPayload((prev) => ({ ...prev, photos })); }}
          />
        )}

        {activeTab === 'notes' && (
          <section>
            <div className="review-section-head">
              <div>
                <p className="label">Additional notes</p>
                <h2>Notes</h2>
              </div>
            </div>
            <p className="review-muted">
              Anything worth recording that fits no section above. Part of the signed record.
            </p>
            <label className="fieldcell">
              <textarea
                className="field field--sm"
                rows={5}
                value={payload.notes ?? ''}
                placeholder="Toolbox talk held. Concrete booked for Thursday."
                onChange={(e) =>
                  setPayload((prev) => ({
                    ...prev,
                    notes: e.target.value === '' ? null : e.target.value,
                  }))
                }
              />
            </label>
          </section>
        )}
      </section>

      {unanswered.length > 0 && (
        <section className="review-unanswered">
          <p className="label">Still to answer</p>
          {unanswered.map((key) => (
            <div key={key} className="notice gap review-question">
              <p style={{ margin: 0 }}>{SECTION_QUESTIONS[key]}</p>
              <button
                type="button"
                className="button button--quiet"
                onClick={() =>
                  setNilConfirmed((prev) => {
                    const next = new Set(prev);
                    next.add(key);
                    return next;
                  })
                }
              >
                {key === 'weather' ? 'No — it made no difference' : 'Correct — nothing today'}
              </button>
            </div>
          ))}
        </section>
      )}

      <hr className="rule" />

      {error && <p className="alert">{error}</p>}

      {props.handedOver && (
        <p className="notice" style={{ marginBottom: '0.75rem' }}>
          Handed over for sign-off by {props.handedOver.byName} at {new Date(props.handedOver.at).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', timeZone: 'Australia/Perth' })}
          {props.handedOver.note ? ` — “${props.handedOver.note}”` : ''}.{canClose ? ' Review it, then sign to close the day.' : ''}
        </p>
      )}
      {canClose ? (
        <button
          type="button"
          className={`button${signArmed ? ' button--armed' : ''}`}
          disabled={busy !== null || gaps.length > 0}
          onClick={() => {
            if (!signArmed) {
              setSignArmed(true);
              return;
            }
            setSignArmed(false);
            submit('signing');
          }}
        >
          {busy === 'signing'
            ? 'Signing…'
            : signArmed
              ? 'Tap again to sign — this locks the day'
              : 'Sign this entry'}
        </button>
      ) : (
        <>
          <button type="button" className="button" disabled={busy !== null || gaps.length > 0} onClick={() => submit('handing')}>
            {busy === 'handing' ? 'Handing over…' : props.handedOver ? `Hand over to ${props.closer?.name} again` : `Hand over to ${props.closer?.name} for sign-off`}
          </button>
          <p className="way-hint" style={{ marginTop: '0.4rem' }}>
            On this job only {props.closer?.name} signs and closes the day. This saves what is on the screen and tells them it is ready;
            the day stays open until they sign. Your own sign-off is your drawn mark on the Sign-off tab.
          </p>
        </>
      )}
      {canClose && signArmed && busy === null && (
        <p className="way-hint" style={{ marginTop: '0.4rem' }}>
          Once signed, nothing in this day can be changed. Not ready? Use &ldquo;Save and finish
          later&rdquo; and come back to it — you can edit as much as you like until you sign.
        </p>
      )}

      {gaps.length > 0 && (
        <p style={{ marginTop: '0.5rem', color: 'var(--amber)', fontSize: '0.875rem' }}>
          {gaps.length} thing{gaps.length === 1 ? '' : 's'} to clear before {canClose ? 'you can sign' : 'it can be handed over'}.
        </p>
      )}

      <button
        type="button"
        className="button button--quiet"
        disabled={busy !== null}
        onClick={() => submit('saving')}
      >
        {busy === 'saving' ? 'Saving…' : 'Save and finish later'}
      </button>

      <p style={{ marginTop: '1.5rem', color: 'var(--ink-60)', fontSize: '0.8125rem' }}>
        Signing is final. A signed entry cannot be edited — a correction is a new entry that
        refers back to this one.
      </p>

      <Link className="button button--quiet" href="/">
        Home
      </Link>
      </section>
    </main>
    </RegisterCtx.Provider>
  );
}

function PhotosBlock({
  photos,
  projectId,
  entryId,
  onChange,
}: {
  photos: ReviewPhoto[];
  projectId: string;
  entryId: string;
  onChange: (photos: ReviewPhoto[]) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const photoUrls = useSignedUrls(photos.map((photo) => photo.url));

  async function upload(files: File[]) {
    setUploading(true);
    setUploadError(null);
    try {
      const supabase = createClient();
      // Each photo joins the diary the moment its upload lands, so a failure on
      // the third never loses the first two — and nothing between the upload
      // and this line can throw (see photoTakenAt).
      const added: ReviewPhoto[] = [];
      for (const file of files) {
        const photo = await compressPhoto(file);
        const path = `${projectId}/${entryId}/${crypto.randomUUID()}.${photo.extension}`;
        const { error } = await supabase.storage
          .from(PHOTO_BUCKET)
          .upload(path, photo.blob, { contentType: photo.contentType, upsert: false });
        if (error) throw new Error(error.message);
        added.push({
          url: path,
          caption: null,
          category: 'progress',
          // A photo picked from the gallery was taken when the file says it
          // was, not when it was attached — the gap between the two can be
          // a whole shift, and the record cares which end of it is true.
          taken_at: photoTakenAt(file),
          lat: null,
          lng: null,
        });
        onChange([...photos, ...added]);
      }
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? `Photo did not upload: ${err.message}`
          : 'Photo did not upload.',
      );
    } finally {
      setUploading(false);
    }
  }

  function patch(index: number, patch: Partial<ReviewPhoto>) {
    onChange(photos.map((photo, i) => (i === index ? { ...photo, ...patch } : photo)));
  }

  return (
    <section>
      <div className="review-section-head">
        <div>
          <p className="label">Site photos {photos.length > 0 && <span className="mono">· {photos.length}</span>}</p>
          <h2>Daily progress photos</h2>
        </div>
        <div className="photo-add-pair">
          <label className="button button--quiet review-add">
            {uploading ? 'Uploading…' : 'Take photo'}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              disabled={uploading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload([file]);
                event.target.value = '';
              }}
            />
          </label>
          <label className="button button--quiet review-add">
            {uploading ? 'Uploading…' : 'From phone'}
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              disabled={uploading}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                if (files.length > 0) void upload(files);
                event.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {uploadError && <p className="alert">{uploadError}</p>}
      {photos.length === 0 && <p className="review-empty">No daily progress photos attached.</p>}

      {photos.length > 0 && (
        <div className="photo-review-grid">
          {photos.map((photo, index) => (
            <PhotoCard
              key={photo.url}
              photo={photo}
              index={index}
              src={photoUrls[photo.url] ?? null}
              onPatch={(change) => patch(index, change)}
              onRemove={() => onChange(photos.filter((_, i) => i !== index))}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function PhotoCard({
  photo,
  index,
  src,
  onPatch,
  onRemove,
}: {
  photo: ReviewPhoto;
  index: number;
  src: string | null;
  onPatch: (patch: Partial<ReviewPhoto>) => void;
  onRemove: () => void;
}) {
  return (
    <article className="photo-card">
      <div className="photo-card__image">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={photo.caption ?? `Site photo ${index + 1}`} />
        ) : (
          <span className="mono">Photo {index + 1}</span>
        )}
      </div>

      <div className="photo-card__body">
        <div className="itemhead">
          <div>
            <p className="label">Photo {index + 1}</p>
            <h3>{PHOTO_LABELS[(photo.category ?? 'general') as PhotoCategory]}</h3>
          </div>
          <button type="button" className="quotebtn quotebtn--remove" onClick={onRemove}>
            Remove
          </button>
        </div>

        <label className="fieldcell">
          <span className="label">Section</span>
          <select
            className="field field--sm"
            value={photo.category ?? 'general'}
            onChange={(event) => onPatch({ category: event.target.value as PhotoCategory })}
          >
            {PHOTO_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {PHOTO_LABELS[category]}
              </option>
            ))}
          </select>
        </label>

        <label className="fieldcell" style={{ marginTop: '0.65rem' }}>
          <span className="label">Caption</span>
          <textarea
            className="field field--sm"
            rows={2}
            value={photo.caption ?? ''}
            placeholder="Area, detail, or reason this matters."
            onChange={(event) => onPatch({ caption: event.target.value === '' ? null : event.target.value })}
          />
        </label>
      </div>
    </article>
  );
}

/**
 * Plant on a daywork: pick from the machines on this job, or type the small
 * plant that is never on a register — a Stihl saw, a plate compactor. Both
 * land in the one text the sheet prints, comma-separated.
 */
function PlantField({ field, value, projectId, onChange }: {
  field: FieldDef; value: string | null; projectId: string; onChange: (value: unknown) => void;
}) {
  const [onJob, setOnJob] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const rows = await loadPlantOnJob(supabase, projectId).catch(() => []);
      if (!cancelled) setOnJob(rows.map((r) => r.name));
    })();
    return () => { cancelled = true; };
  }, [projectId]);
  const chosen = (value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
  const remaining = onJob.filter((n) => !chosen.some((c) => c.toLowerCase() === n.toLowerCase()));
  return (
    <div className="fieldcell">
      <span className="label">{field.label}</span>
      {remaining.length > 0 && (
        <select className="field field--sm" value="" onChange={(e) => { if (!e.target.value) return; onChange([...chosen, e.target.value].join(', ')); }}>
          <option value="">Add plant on site…</option>
          {remaining.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      )}
      <input
        className="field field--sm"
        style={remaining.length > 0 ? { marginTop: '0.35rem' } : undefined}
        value={value ?? ''}
        placeholder={field.placeholder}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
      />
    </div>
  );
}

/**
 * Which variation on the register this day's work belongs to. V-001 to V-050
 * are always offered; a number already in use shows its title, an unused one
 * says so, and picking an unused one opens it on the register with this day's
 * description as its title.
 */
function RegisterNumberField({ field, value, projectId, onChange }: {
  field: FieldDef; value: number | null; projectId: string; onChange: (value: unknown) => void;
}) {
  const [titles, setTitles] = useState<Record<number, string>>({});
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data } = await supabase.from('variation_register').select('seq, title').eq('project_id', projectId);
      if (cancelled) return;
      const next: Record<number, string> = {};
      for (const r of data ?? []) next[Number(r.seq)] = String(r.title ?? '');
      setTitles(next);
    })();
    return () => { cancelled = true; };
  }, [projectId]);
  const top = Math.max(50, ...Object.keys(titles).map(Number), value ?? 0);
  const numbers = Array.from({ length: top }, (_, i) => i + 1);
  const label = (n: number) => `V-${String(n).padStart(3, '0')}${titles[n] ? ` — ${titles[n]}` : ' — not used yet'}`;
  return (
    <label className="fieldcell">
      <span className="label">{field.label}</span>
      <select className="field field--sm" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">Pick the variation…</option>
        {numbers.map((n) => <option key={n} value={n}>{label(n)}</option>)}
      </select>
    </label>
  );
}

/**
 * A list of people: tap a name from the job's crew, or type one. Used for who
 * did a variation, so the register can say whose hours it was.
 */
/** The people who can be labour on a day: the job's crew list, then whoever else signed in at the gate that day. */
interface RosterPerson { name: string; role: string | null; from: 'crew' | 'gate' }
const rosterCache = new Map<string, Promise<RosterPerson[]>>();
function loadRoster(projectId: string, entryId: string): Promise<RosterPerson[]> {
  const key = `${projectId}|${entryId}`;
  const cached = rosterCache.get(key);
  if (cached) return cached;
  const p = (async () => {
    const supabase = createClient();
    const { data: entry } = await supabase.from('entries').select('entry_date').eq('id', entryId).maybeSingle();
    const [{ data: crew }, { data: gate }] = await Promise.all([
      supabase.from('crew').select('name, role').eq('project_id', projectId).eq('active', true).order('sort_order').order('name'),
      entry?.entry_date
        ? supabase.from('site_signins').select('person_name, company').eq('project_id', projectId).eq('signin_date', entry.entry_date as string).in('person_kind', ['crew', 'subcontractor'])
        : Promise.resolve({ data: [] as Array<{ person_name: string; company: string | null }> }),
    ]);
    const out: RosterPerson[] = ((crew ?? []) as Array<{ name: string; role: string | null }>).map((c) => ({ name: c.name, role: c.role, from: 'crew' as const }));
    const seen = new Set(out.map((r) => r.name.trim().toLowerCase()));
    for (const g of (gate ?? []) as Array<{ person_name: string; company: string | null }>) {
      const k = g.person_name.trim().toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ name: g.person_name, role: g.company ? `${g.company} · signed in` : 'signed in at the gate', from: 'gate' });
    }
    return out;
  })();
  rosterCache.set(key, p);
  p.catch(() => rosterCache.delete(key));
  return p;
}

/**
 * The people on a daywork and each one's hours (README R129). Names are picked from the job's list, as labour names
 * are; hours are typed per person and never derived from a total. What was said about the labour, when nobody has
 * been listed yet, is shown so the supervisor can turn it into names.
 */
function CrewHoursField({ field, value, projectId, entryId, onChange, asSaid }: {
  field: FieldDef; value: Array<{ person_name: string; hours: number | null }>; projectId: string; entryId: string;
  onChange: (value: unknown) => void; asSaid: string | null;
}) {
  const [roster, setRoster] = useState<RosterPerson[]>([]);
  useEffect(() => {
    let cancelled = false;
    loadRoster(projectId, entryId).then((r) => { if (!cancelled) setRoster(r); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [projectId, entryId]);
  const have = new Set(value.map((p) => p.person_name.trim().toLowerCase()));
  const offer = roster.filter((r) => !have.has(r.name.trim().toLowerCase()));
  const set = (rows: Array<{ person_name: string; hours: number | null }>) => onChange(rows.length ? rows : null);
  return (
    <div className="fieldcell crewhours">
      <span className="label">{field.label}</span>
      {value.length === 0 && asSaid && <p className="caption">As said: “{asSaid}”. Add each person below with their own hours.</p>}
      {value.map((p, i) => (
        <div key={`${p.person_name}-${i}`} className="crewhours__row">
          <span className="crewhours__name">{p.person_name}</span>
          <input
            className="field field--sm crewhours__hours"
            type="number" inputMode="decimal" step="0.25" min="0" placeholder="hours"
            aria-label={`${p.person_name}’s hours`}
            value={p.hours == null ? '' : String(p.hours)}
            onChange={(e) => {
              const n = e.target.value === '' ? null : Number(e.target.value);
              set(value.map((q, j) => (j === i ? { ...q, hours: n != null && Number.isFinite(n) && n >= 0 ? n : null } : q)));
            }}
          />
          <button type="button" className="quotebtn quotebtn--remove" aria-label={`Take ${p.person_name} off`} onClick={() => set(value.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <select
        className="field field--sm"
        value=""
        aria-label="Add a person to the daywork"
        onChange={(e) => { const v = e.target.value; if (v) set([...value, { person_name: v, hours: null }]); }}
      >
        <option value="">Add a person…</option>
        {offer.filter((r) => r.from === 'crew').length > 0 && <optgroup label="Crew list">{offer.filter((r) => r.from === 'crew').map((r) => <option key={r.name} value={r.name}>{r.name}{r.role ? ` — ${r.role}` : ''}</option>)}</optgroup>}
        {offer.filter((r) => r.from === 'gate').length > 0 && <optgroup label="Signed in at the gate">{offer.filter((r) => r.from === 'gate').map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}</optgroup>}
      </select>
    </div>
  );
}

/**
 * The labour row's name (README R128): a pick from the people on the job, never typed as a nickname. The crew list first,
 * then anyone else who signed in at the gate that day. A name already on the row that is on neither list is kept and
 * said to be off the list; "Someone else" opens a plain field for the one-off — a subbie's operator, a visitor who
 * worked — so nothing a supervisor needs to record is refused.
 */
function PersonNameField({ field, value, projectId, entryId, onChange }: {
  field: FieldDef; value: string | null; projectId: string; entryId: string; onChange: (value: unknown) => void;
}) {
  const [roster, setRoster] = useState<RosterPerson[]>([]);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadRoster(projectId, entryId).then((r) => { if (!cancelled) setRoster(r); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [projectId, entryId]);
  const current = (value ?? '').trim();
  const onList = roster.some((r) => r.name.trim().toLowerCase() === current.toLowerCase());
  const crew = roster.filter((r) => r.from === 'crew');
  const gate = roster.filter((r) => r.from === 'gate');
  if (typing) {
    return (
      <label className="fieldcell">
        <span className="label">{field.label}</span>
        <input className="field field--sm" value={current} placeholder="Their name" autoComplete="off" onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)} />
        <button type="button" className="quotebtn" onClick={() => setTyping(false)}>Pick from the list instead</button>
      </label>
    );
  }
  return (
    <label className="fieldcell">
      <span className="label">{field.label}</span>
      <select
        className="field field--sm"
        value={current}
        onChange={(e) => {
          const v = e.target.value;
          if (v === '__other__') { setTyping(true); return; }
          onChange(v === '' ? null : v);
        }}
      >
        <option value="">Choose a name…</option>
        {current && !onList && <option value={current}>{current} — not on the list</option>}
        {crew.length > 0 && <optgroup label="Crew list">{crew.map((r) => <option key={r.name} value={r.name}>{r.name}{r.role ? ` — ${r.role}` : ''}</option>)}</optgroup>}
        {gate.length > 0 && <optgroup label="Signed in at the gate">{gate.map((r) => <option key={r.name} value={r.name}>{r.name}{r.role ? ` — ${r.role}` : ''}</option>)}</optgroup>}
        <option value="__other__">Someone else…</option>
      </select>
    </label>
  );
}

function NamesField({ field, value, projectId, onChange }: {
  field: FieldDef; value: string[]; projectId: string; onChange: (value: unknown) => void;
}) {
  const [roster, setRoster] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data } = await supabase.from('crew').select('name').eq('project_id', projectId).eq('active', true).order('sort_order').order('name');
      if (!cancelled) setRoster((data ?? []).map((r) => String(r.name)));
    })();
    return () => { cancelled = true; };
  }, [projectId]);
  const have = new Set(value.map((v) => v.trim().toLowerCase()));
  const add = (name: string) => { const n = name.trim(); if (!n || have.has(n.toLowerCase())) return; onChange([...value, n]); };
  return (
    <div className="fieldcell">
      <span className="label">{field.label}</span>
      {value.length > 0 && (
        <div className="crewchips">
          {value.map((n) => (
            <button key={n} type="button" className="quotebtn crewchip crewchip--on" onClick={() => onChange(value.filter((v) => v !== n))} title="Remove">
              {n} ×
            </button>
          ))}
        </div>
      )}
      {roster.filter((n) => !have.has(n.toLowerCase())).length > 0 && (
        <div className="crewchips">
          {roster.filter((n) => !have.has(n.toLowerCase())).map((n) => (
            <button key={n} type="button" className="quotebtn crewchip" onClick={() => add(n)}>+ {n}</button>
          ))}
        </div>
      )}
      <div className="photo-add-pair">
        <input className="field field--sm" value={typed} placeholder="Someone else — type a name" onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(typed); setTyped(''); } }} />
        <button type="button" className="button button--quiet" style={{ marginTop: 0 }} disabled={!typed.trim()} onClick={() => { add(typed); setTyped(''); }}>Add</button>
      </div>
    </div>
  );
}

/**
 * Dayworks belong to the day they were done. If that is not today, the
 * sheet is on that day's diary — open it, or start it if there is none.
 */
function AnotherDay({ projectId, entryDate }: { projectId: string; entryDate: string }) {
  const router = useRouter();
  const [date, setDate] = useState('');
  const [note, setNote] = useState<string | null>(null);
  async function go() {
    if (!date || date === entryDate) return;
    setNote('Opening…');
    const supabase = createClient();
    const { data } = await supabase
      .from('entries')
      .select('id, status, supersedes_entry_id')
      .eq('project_id', projectId)
      .eq('entry_date', date)
      .order('created_at', { ascending: false });
    const rows = data ?? [];
    const open = rows.find((r) => r.status !== 'signed');
    if (open) { router.push(`/entries/${open.id}/review`); return; }
    const signed = rows.find((r) => r.status === 'signed' && !rows.some((x) => x.supersedes_entry_id === r.id));
    if (signed) { setNote(`${fmtDate(date)} is signed. Dayworks for it go on a correction — open that day and record one.`); window.setTimeout(() => router.push(`/entries/${signed.id}/signed`), 1200); return; }
    router.push(`/record?project=${projectId}&date=${date}`);
  }
  return (
    <div className="anotherday">
      <span className="caption">Dayworks for another day go on that day&rsquo;s diary.</span>
      <div className="photo-add-pair">
        <input className="field field--sm" type="date" value={date} max={localDate()} onChange={(e) => setDate(e.target.value)} />
        <button type="button" className="button button--quiet" style={{ marginTop: 0 }} disabled={!date || date === entryDate} onClick={() => void go()}>Open that day</button>
      </div>
      {note && <p className="caption">{note}</p>}
    </div>
  );
}

function DocketSection({
  section,
  reasons,
  items,
  projectId,
  entryId,
  entryDate,
  approval,
  onChange,
  onPatch,
  onAdd,
  onBulkAdd,
  onRemove,
  onMoveToVariations,
}: {
  section: SectionDef;
  reasons: string[];
  items: Item[];
  projectId: string;
  entryId: string;
  entryDate: string;
  /** The head contractor's signature on the Dayworks tab (README R192). */
  approval: { clientName: string; canRecord: boolean; beforeSign: () => Promise<void> };
  onChange: (group: ItemGroup, index: number, key: string, value: unknown) => void;
  onPatch: (group: ItemGroup, index: number, patch: Item) => void;
  onAdd: (section: SectionDef) => void;
  onBulkAdd: (group: ItemGroup, items: Item[]) => void;
  onRemove: (group: ItemGroup, index: number) => void;
  onMoveToVariations: (index: number, registerSeq: number | null) => void;
}) {
  return (
    <section>
      <div className="review-section-head">
        <div className="review-section-title">
          <h2>{section.title}</h2>
          {items.length > 0 && <span className="review-count mono">{items.length}</span>}
        </div>
        <button type="button" className="button button--quiet review-add" onClick={() => onAdd(section)}>
          Add {section.noun}
        </button>
      </div>

      {section.group === 'dayworks' && <AnotherDay projectId={projectId} entryDate={entryDate} />}
      {section.group === 'labour' && (
        <CrewShortcuts
          projectId={projectId}
          entryId={entryId}
          entryDate={entryDate}
          existingNames={items.map((item) => String(item.person_name ?? ''))}
          onBulkAdd={onBulkAdd}
        />
      )}

      {section.group === 'plant' && (
        <PlantShortcuts
          projectId={projectId}
          existingItems={items.map((item) => String(item.item ?? ''))}
          onBulkAdd={onBulkAdd}
        />
      )}

      {reasons.map((reason) => (
        <p key={reason} className="notice gap">
          {reason}
        </p>
      ))}

      {items.length === 0 && (
        <p className="review-empty">
          Nothing recorded.
        </p>
      )}

      {items.map((item, index) => (
        <ItemCard
          key={index}
          section={section}
          item={item}
          index={index}
          projectId={projectId}
          entryId={entryId}
          onChange={onChange}
          onPatch={onPatch}
          onRemove={onRemove}
          onMoveToVariations={onMoveToVariations}
        />
      ))}

      {section.group === 'dayworks' && (
        <DayworksApproval projectId={projectId} entryDate={entryDate} items={items} clientName={approval.clientName} canRecord={approval.canRecord} beforeSign={approval.beforeSign} />
      )}
    </section>
  );
}

/** The register item behind this variation row, from the screen's register (README R100). */
function VariationRegisterCard({ seq }: { seq: number | null }) {
  const { rows, canManage, seesMoney, moneyLock, reload, projectId } = useContext(RegisterCtx);
  const row = seq == null ? null : rows.find((r) => r.seq === seq) ?? null;
  if (seq == null) return null;
  if (!row) return <p className="caption vreg__none">V-{String(seq).padStart(3, '0')} is not on the register yet — it is registered when the day is saved.</p>;
  return <VariationRegisterPanel row={row} canManage={canManage} seesMoney={seesMoney} moneyLock={moneyLock} onChanged={reload} projectId={projectId} />;
}

type DocketState =
  | { status: 'reading' }
  | { status: 'done'; changes: DocketChange[]; issue: string | null }
  | { status: 'failed'; message: string };

function ItemCard({
  section,
  item,
  index,
  projectId,
  entryId,
  onChange,
  onPatch,
  onRemove,
  onMoveToVariations,
}: {
  section: SectionDef;
  item: Item;
  index: number;
  projectId: string;
  entryId: string;
  onChange: (group: ItemGroup, index: number, key: string, value: unknown) => void;
  onPatch: (group: ItemGroup, index: number, patch: Item) => void;
  onRemove: (group: ItemGroup, index: number) => void;
  onMoveToVariations: (index: number, registerSeq: number | null) => void;
}) {
  const [showQuote, setShowQuote] = useState(false);
  const [docket, setDocket] = useState<DocketState | null>(null);
  // Moving this row into variations: open, and the number it is going to.
  const [moving, setMoving] = useState(false);
  const [moveSeq, setMoveSeq] = useState<number | null>(null);
  const quote = item.source_quote as string | null;
  const low = item.confidence === 'low';
  const heading = String(item[section.identity] ?? '').trim() || `${section.noun} ${index + 1}`;
  // Less on the screen (README R101): a row that has its name and nothing flagged opens as one line of facts
  // with Edit; a row that needs a look (low confidence, no name yet, just added) opens with its fields showing.
  // The folded line leads with the name — the sheet hides the card's heading, so this is the only place it shows.
  const named = Boolean(String(item[section.identity] ?? '').trim());
  const [expanded, setExpanded] = useState<boolean>(low || !named);
  const clock = (v: unknown) => (typeof v === 'string' && /^\d\d:\d\d/.test(v) ? v.slice(0, 5) : null);
  const span = clock(item.start_time) && clock(item.finish_time ?? item.end_time) ? `${clock(item.start_time)}–${clock(item.finish_time ?? item.end_time)}` : null;
  const summary = [
    ...(span ? [span] : []),
    ...section.fields
      .filter((f) => f.key !== section.identity && !['list', 'textarea'].includes(f.kind) && !(span && ['start_time', 'finish_time', 'end_time'].includes(f.key)))
      .map((f) => {
        const v = item[f.key];
        if (v == null || v === '' || (Array.isArray(v) && v.length === 0)) return null;
        if (f.kind === 'crewhours') return labourRowsText(readLabourRows(v));
        const text = Array.isArray(v) ? v.join(', ') : clock(v) ?? String(v);
        if (f.kind === 'regno') return `V-${String(v).padStart(3, '0')}`;
        if (f.key === 'hours' || f.key === 'duration_mins') return f.key === 'hours' ? `${text} h` : `${text} min`;
        return f.suffix ? `${text} ${f.suffix}` : f.kind === 'number' ? `${f.label.toLowerCase()} ${text}` : text;
      })
      .filter((x): x is string => Boolean(x)),
  ].slice(0, 5);

  /**
   * A new docket photo on a pour gets read straight away (brief §4): OCR the
   * m³, mix and docket number, and where the docket differs from what was
   * spoken, the docket wins — with the difference shown, not slipped in.
   */
  async function readDocket(path: string, pourAtUpload: Item) {
    setDocket({ status: 'reading' });
    try {
      const response = await fetch(`/api/entries/${entryId}/docket-ocr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo_path: path }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        setDocket({
          status: 'failed',
          message: json?.error?.message ?? 'The docket could not be read. The photo is kept.',
        });
        return;
      }
      const read = json.read as DocketRead;
      if (!read.legible) {
        setDocket({
          status: 'failed',
          message: `Could not read that as a docket${read.issue ? ` — ${read.issue}` : ''}. The photo is kept; enter the figures by hand.`,
        });
        return;
      }
      const { patch, changes } = reconcilePour(pourAtUpload as PourLike, read);
      if (Object.keys(patch).length > 0) onPatch(section.group, index, patch as Item);
      setDocket({ status: 'done', changes, issue: read.issue });
    } catch {
      setDocket({ status: 'failed', message: 'No signal — the photo is kept, try the read again later.' });
    }
  }

  return (
    <article className={`item${low ? ' item--low' : ''}`}>
      <header className="itemhead">
        <div>
          <h3>{heading}</h3>
        </div>
        <div className="itemhead__actions">
          {section.group === 'dayworks' && (
            <button type="button" className="quotebtn" onClick={() => setMoving((open) => !open)}>
              {moving ? 'Leave it here' : 'Move to variations'}
            </button>
          )}
          <button type="button" className="quotebtn" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}>
            {expanded ? 'Done' : 'Edit'}
          </button>
          <button
            type="button"
            className="quotebtn quotebtn--remove"
            onClick={() => onRemove(section.group, index)}
          >
            Remove
          </button>
        </div>
      </header>
      {section.group === 'variations' && <VariationRegisterCard seq={(item.register_seq as number | null) ?? null} />}

      {moving && (
        <div className="itemmove">
          <p className="label">
            Work directed as a variation belongs on the variation — that is where the register adds up its
            hours and where a claim finds it. Everything on this row comes across; Undo puts it back.
          </p>
          <RegisterNumberField
            field={{ key: 'register_seq', label: 'Which variation is it?', kind: 'regno' }}
            value={moveSeq}
            projectId={projectId}
            onChange={(value) => setMoveSeq((value as number | null) ?? null)}
          />
          <button
            type="button"
            className="button button--quiet"
            disabled={moveSeq == null}
            onClick={() => {
              setMoving(false);
              onMoveToVariations(index, moveSeq);
            }}
          >
            {moveSeq == null ? 'Pick the variation first' : `Move to V-${String(moveSeq).padStart(3, '0')}`}
          </button>
        </div>
      )}

      {low && (
        <p className="label" style={{ color: 'var(--amber)' }}>
          Check this one
        </p>
      )}

      {!expanded && (
        <button type="button" className="item__summary" onClick={() => setExpanded(true)}>
          <span className="item__summary-name">{heading}</span>
          <span className="item__summary-facts">{summary.length > 0 ? summary.join(' · ') : 'Nothing else recorded — tap to add'}</span>
        </button>
      )}

      <div className="fieldgrid" hidden={!expanded}>
        {section.fields.map((field) => (
          <Field
            key={field.key}
            field={field}
            fieldId={`${section.group}-${index}-${field.key}`}
            value={item[field.key]}
            projectId={projectId}
            entryId={entryId}
            // Both clocks present: hours are arithmetic, and the record recomputes them at save
            // (apply_entry_review). Typing over the box would look like it worked and not have.
            lockedBecause={
              section.group === 'labour' && field.key === 'hours' && item.start_time && item.finish_time
                ? 'From the start, finish and break — change one of those'
                : section.group === 'dayworks' && field.key === 'hours' && labourRowsTotal(readLabourRows(item.labour_rows)) != null
                  ? 'The people’s hours added up — change theirs'
                  : undefined
            }
            asSaid={section.group === 'dayworks' && field.key === 'labour_rows' ? ((item.labour as string | null) ?? null) : null}
            onChange={(value) => {
              onChange(section.group, index, field.key, value);
              // The people's hours are the daywork's hours when everyone has theirs (README R129) — the record
              // recomputes it at save; the screen shows the same figure as it goes.
              if (section.group === 'dayworks' && field.key === 'labour_rows') {
                const total = labourRowsTotal(readLabourRows(value));
                if (total != null) onPatch(section.group, index, { hours: total });
              }
              // A clock touched by hand hands the row over from the gate; it stops following sign-outs.
              if (section.group === 'labour' && GATE_CLOCK_FIELDS.has(field.key) && fromGate(item)) {
                onPatch(section.group, index, { source_quote: GATE_EDITED });
              }
              if (
                section.group === 'labour' &&
                (field.key === 'start_time' || field.key === 'finish_time' || field.key === 'break_mins')
              ) {
                const next = { ...item, [field.key]: value } as {
                  start_time?: string | null;
                  finish_time?: string | null;
                  break_mins?: number | null;
                };
                const computed = workedHours(next.start_time, next.finish_time, next.break_mins);
                if (computed != null) onPatch(section.group, index, { hours: computed });
              }
              if (section.group === 'delays' && (field.key === 'start_time' || field.key === 'end_time')) {
                const next = { ...item, [field.key]: value } as { start_time?: string | null; end_time?: string | null };
                const mins = minutesBetween(next.start_time, next.end_time);
                if (mins != null) onPatch(section.group, index, { duration_mins: mins });
              }
              if (section.group === 'pours' && field.key === 'docket_photo_urls') {
                const previous = (item[field.key] as string[] | null) ?? [];
                const next = (value as string[] | null) ?? [];
                const added = next.find((path) => !previous.includes(path));
                if (added) void readDocket(added, item);
              }
            }}
          />
        ))}
      </div>

      {docket?.status === 'reading' && (
        <p className="notice" style={{ marginTop: '0.5rem' }}>
          Reading the docket…
        </p>
      )}
      {docket?.status === 'failed' && (
        <p className="notice gap" style={{ marginTop: '0.5rem' }}>
          {docket.message}
        </p>
      )}
      {docket?.status === 'done' && (
        <div className="notice" style={{ marginTop: '0.5rem' }}>
          {docket.changes.length === 0 ? (
            <p style={{ margin: 0 }}>Docket read — it agrees with what was said.</p>
          ) : (
            <>
              <p className="label" style={{ margin: 0 }}>
                From the docket — the docket wins
              </p>
              <ul className="gaplist">
                {docket.changes.map((change) => (
                  <li key={change.field}>
                    {change.label}: {change.from} → <strong>{change.to}</strong>
                  </li>
                ))}
              </ul>
            </>
          )}
          {docket.issue && <p style={{ margin: '0.25rem 0 0' }}>{docket.issue}</p>}
        </div>
      )}

      <div className="itemfoot">
        {quote && fromGate(item) ? (
          <>
            <span className="quotebtn quotebtn--muted" title="Follows the gate until a clock is edited or confirmed by hand">{quote.replace(/^Gate:/, 'From the gate —')}</span>
            {/* The clocks are right as the gate saw them: say so, and the row is the supervisor's (README R171). */}
            {section.group === 'labour' && (
              <button type="button" className="quotebtn" title="The gate's clocks are not hours for pay until you confirm or edit them" onClick={() => onPatch(section.group, index, { source_quote: GATE_CONFIRMED })}>
                Confirm clocks
              </button>
            )}
          </>
        ) : quote === GATE_EDITED || quote === GATE_CONFIRMED ? (
          <span className="quotebtn quotebtn--muted">{quote}</span>
        ) : quote ? (
          <button type="button" className="quotebtn" onClick={() => setShowQuote((v) => !v)}>
            {showQuote ? 'Hide what was said' : 'What was said'}
          </button>
        ) : (
          <span className="quotebtn quotebtn--muted">Added by hand</span>
        )}
      </div>

      {showQuote && quote && <blockquote className="quote">“{quote}”</blockquote>}
    </article>
  );
}

function Field({
  field,
  fieldId,
  value,
  projectId,
  entryId,
  onChange,
  lockedBecause,
  asSaid,
}: {
  field: FieldDef;
  fieldId: string;
  value: unknown;
  projectId: string;
  entryId: string;
  onChange: (value: unknown) => void;
  /** Set when the value is arithmetic over other fields and cannot be typed over; says which. */
  lockedBecause?: string;
  /** For the people-and-hours editor: the labour as it was said, when nobody has been listed yet (README R129). */
  asSaid?: string | null;
}) {
  const id = fieldId;

  if (field.kind === 'list') {
    return (
      <ListField
        field={field}
        value={(value as string[] | null) ?? []}
        projectId={projectId}
        entryId={entryId}
        onChange={onChange}
      />
    );
  }
  if (field.kind === 'plant') {
    return <PlantField field={field} value={(value as string | null) ?? null} projectId={projectId} onChange={onChange} />;
  }
  if (field.kind === 'names') {
    return <NamesField field={field} value={(value as string[] | null) ?? []} projectId={projectId} onChange={onChange} />;
  }
  if (field.kind === 'regno') {
    return <RegisterNumberField field={field} value={(value as number | null) ?? null} projectId={projectId} onChange={onChange} />;
  }
  if (field.kind === 'person') {
    return <PersonNameField field={field} value={(value as string | null) ?? null} projectId={projectId} entryId={entryId} onChange={onChange} />;
  }
  if (field.kind === 'crewhours') {
    return <CrewHoursField field={field} value={readLabourRows(value)} projectId={projectId} entryId={entryId} onChange={onChange} asSaid={asSaid ?? null} />;
  }

  const common = {
    id,
    className: `field field--sm${lockedBecause ? ' field--locked' : ''}`,
    value: value == null ? '' : String(value),
    readOnly: Boolean(lockedBecause),
    title: lockedBecause,
  };

  return (
    <label className={field.narrow ? 'fieldcell fieldcell--narrow' : 'fieldcell'} htmlFor={id}>
      <span className="label">
        {field.label}
        {field.suffix ? ` (${field.suffix})` : ''}
      </span>

      {field.kind === 'textarea' ? (
        <textarea
          {...common}
          rows={2}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
        />
      ) : field.kind === 'select' ? (
        <select
          {...common}
          onChange={(e) =>
            onChange(
              e.target.value === ''
                ? null
                : field.numeric
                  ? Number(e.target.value)
                  : e.target.value,
            )
          }
        >
          <option value="">—</option>
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type={field.kind === 'number' ? 'number' : field.kind === 'time' ? 'time' : field.kind === 'datetime' ? 'datetime-local' : 'text'}
          inputMode={field.kind === 'number' ? 'decimal' : undefined}
          step={field.step}
          placeholder={field.placeholder}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === '') {
              onChange(null);
            } else if (field.kind === 'number') {
              const parsed = Number(raw);
              onChange(Number.isFinite(parsed) ? parsed : null);
            } else {
              onChange(raw);
            }
          }}
        />
      )}
    </label>
  );
}

function ListField({
  field,
  value,
  projectId,
  entryId,
  onChange,
}: {
  field: FieldDef;
  value: string[];
  projectId: string;
  entryId: string;
  onChange: (value: string[]) => void;
}) {
  const isPhotos = PHOTO_FIELDS.has(field.key);
  const [text, setText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const signedUrls = useSignedUrls(isPhotos ? value : []);

  async function upload(files: File[]) {
    setUploading(true);
    setUploadError(null);
    try {
      const supabase = createClient();
      const added: string[] = [];
      for (const file of files) {
        const photo = await compressPhoto(file);
        const path = `${projectId}/${entryId}/${crypto.randomUUID()}.${photo.extension}`;
        const { error } = await supabase.storage
          .from(PHOTO_BUCKET)
          .upload(path, photo.blob, { contentType: photo.contentType, upsert: false });
        if (error) throw new Error(error.message);
        added.push(path);
      }
      onChange([...value, ...added]);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? `Photo did not upload: ${err.message}`
          : 'Photo did not upload.',
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="fieldcell">
      <span className="label">{field.label}</span>

      {!isPhotos && value.length > 0 && (
        <ul className="chips" style={{ marginBottom: '0.5rem' }}>
          {value.map((entry) => (
            <li key={entry} className="chip chip--on">
              {entry}
              <button
                type="button"
                className="chipx"
                aria-label={`Remove ${entry}`}
                onClick={() => onChange(value.filter((v) => v !== entry))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {isPhotos ? (
        <>
          {value.length > 0 && (
            <div className="inline-photo-grid">
              {value.map((path, index) => (
                <figure key={path} className="inline-photo">
                  <div className="inline-photo__image">
                    {signedUrls[path] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={signedUrls[path]} alt={`${field.label} ${index + 1}`} />
                    ) : (
                      <span className="mono">Photo {index + 1}</span>
                    )}
                  </div>
                  <figcaption>
                    <span className="mono">{path.split('/').pop()?.slice(0, 12) ?? `Photo ${index + 1}`}</span>
                    <button
                      type="button"
                      className="quotebtn quotebtn--remove"
                      onClick={() => onChange(value.filter((v) => v !== path))}
                    >
                      Remove
                    </button>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
          <div className="photo-add-pair">
            <label className="button button--quiet" style={{ marginTop: 0 }}>
              {uploading ? 'Uploading…' : 'Take photo'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload([file]);
                  e.target.value = '';
                }}
              />
            </label>
            <label className="button button--quiet" style={{ marginTop: 0 }}>
              {uploading ? 'Uploading…' : 'From phone'}
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                disabled={uploading}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length > 0) void upload(files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {uploadError && <p className="alert">{uploadError}</p>}
        </>
      ) : (
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <input
            className="field field--sm"
            value={text}
            placeholder="Add"
            onChange={(e) => setText(e.target.value)}
          />
          <button
            type="button"
            className="button button--quiet"
            style={{ marginTop: 0, width: 'auto', padding: '0 1rem' }}
            onClick={() => {
              const trimmed = text.trim();
              if (!trimmed) return;
              onChange([...value, trimmed]);
              setText('');
            }}
          >
            Add
          </button>
        </div>
      )}
    </div>
  );
}

function WeatherBlock({
  weather,
  reading,
  impact,
  onReadingChange,
  onChange,
}: {
  weather: ReviewWeather | null;
  reading: ReviewWeatherReading;
  impact: string | null;
  onReadingChange: (value: ReviewWeatherReading) => void;
  onChange: (value: string | null) => void;
}) {
  const n = (value: number | null, unit: string, digits = 1) =>
    value == null ? '—' : `${value.toFixed(digits)}${unit}`;
  const hasStation = Boolean(weather?.station_name);

  function numberValue(value: number | null | undefined): string {
    return value == null ? '' : String(value);
  }

  function patch(patch: Partial<ReviewWeatherReading>) {
    onReadingChange({ ...reading, ...patch });
  }

  // One blank-vs-NaN rule for every numeric weather field — the schema test
  // "manual weather readings keep blanks as null" pins these semantics, and
  // four hand-rolled copies of them had already started to accumulate.
  const numberChange =
    (key: 'temp_min' | 'temp_max' | 'rainfall_mm' | 'wind_kmh') =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const raw = event.target.value;
      const parsed = Number(raw);
      patch({ [key]: raw === '' || !Number.isFinite(parsed) ? null : parsed });
    };

  return (
    <section>
      <div className="review-section-head">
        <div>
          <p className="label">Weather</p>
          <h2>Weather</h2>
        </div>
      </div>

      <p className="mono" style={{ margin: '0.5rem 0 0' }}>
        {reading
          ? `${n(reading.temp_min, '°')} / ${n(reading.temp_max, '°')} · ${n(
              reading.rainfall_mm,
              ' mm',
            )} · ${reading.wind_dir ?? '—'} ${n(reading.wind_kmh, ' km/h', 0)}`
          : '—'}
      </p>
      {weather?.station_name && (
        <p className="mono" style={{ margin: 0, color: 'var(--ink-60)', fontSize: '0.75rem' }}>
          {weather.station_name}
          {weather.station_distance_km != null
            ? ` · ${weather.station_distance_km.toFixed(1)} km from site`
            : ''}
        </p>
      )}
      <p style={{ margin: '0.25rem 0 0.75rem', color: 'var(--ink-60)', fontSize: '0.8125rem' }}>
        {hasStation
          ? 'Readings came from the Bureau of Meteorology. Change them only when the site reading is better.'
          : 'No Bureau reading is attached. Enter the site reading if you have one.'}
      </p>

      <div className="fieldgrid" style={{ marginBottom: '0.75rem' }}>
        <label className="fieldcell fieldcell--narrow">
          <span className="label">Minimum temp (°C)</span>
          <input
            className="field field--sm"
            type="number"
            inputMode="decimal"
            step="0.1"
            value={numberValue(reading.temp_min)}
            onChange={numberChange('temp_min')}
          />
        </label>
        <label className="fieldcell fieldcell--narrow">
          <span className="label">Maximum temp (°C)</span>
          <input
            className="field field--sm"
            type="number"
            inputMode="decimal"
            step="0.1"
            value={numberValue(reading.temp_max)}
            onChange={numberChange('temp_max')}
          />
        </label>
        <label className="fieldcell fieldcell--narrow">
          <span className="label">Rainfall (mm)</span>
          <input
            className="field field--sm"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.1"
            value={numberValue(reading.rainfall_mm)}
            onChange={numberChange('rainfall_mm')}
          />
        </label>
        <label className="fieldcell fieldcell--narrow">
          <span className="label">Wind direction</span>
          <input
            className="field field--sm"
            value={reading.wind_dir ?? ''}
            placeholder="SW"
            onChange={(event) =>
              patch({ wind_dir: event.target.value.trim() === '' ? null : event.target.value })
            }
          />
        </label>
        <label className="fieldcell fieldcell--narrow">
          <span className="label">Wind (km/h)</span>
          <input
            className="field field--sm"
            type="number"
            inputMode="decimal"
            min="0"
            step="1"
            value={numberValue(reading.wind_kmh)}
            onChange={numberChange('wind_kmh')}
          />
        </label>
      </div>

      <label className="fieldcell">
        <span className="label">What it did to the work</span>
        <textarea
          className="field field--sm"
          rows={2}
          value={impact ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
        />
      </label>
    </section>
  );
}

/**
 * The fastest way to fill a normal day: yesterday's crew and plant in one
 * tap, and chips for the people this project already knows. Everything added
 * this way is "Added by hand" — no source quote, no confidence — because it
 * came from the supervisor's thumb, not the recording.
 */
function CrewShortcuts({
  projectId,
  entryId,
  entryDate,
  existingNames,
  onBulkAdd,
}: {
  projectId: string;
  entryId: string;
  entryDate: string;
  existingNames: string[];
  onBulkAdd: (group: ItemGroup, items: Item[]) => void;
}) {
  const [last, setLast] = useState<null | {
    entryNo: string;
    date: string;
    labour: Item[];
    plant: Item[];
  }>(null);
  const [copied, setCopied] = useState(false);
  // The project's own crew list — name and role — kept in Settings.
  const [roster, setRoster] = useState<Array<{ name: string; role: string | null }>>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const [{ data: prev }, { data: crewRows }, { data: gate }] = await Promise.all([
        supabase
          .from('entries')
          .select('id, entry_no, entry_date')
          .eq('project_id', projectId)
          .eq('status', 'signed')
          .lt('entry_date', entryDate)
          .order('entry_date', { ascending: false })
          .order('signed_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('crew')
          .select('name, role')
          .eq('project_id', projectId)
          .eq('active', true)
          .order('sort_order')
          .order('name'),
        // Crew and subbies who signed in at the gate that day are on the list
        // too — a subbie who worked is labour. Visitors and deliveries are not.
        supabase
          .from('site_signins')
          .select('person_name, person_kind, company')
          .eq('project_id', projectId)
          .eq('signin_date', entryDate)
          .in('person_kind', ['crew', 'subcontractor'])
          .order('signed_in_on_device_at'),
      ]);
      if (cancelled) return;
      const rosterRows = ((crewRows ?? []) as Array<{ name: string; role: string | null }>).slice();
      const rosterKeys = new Set(rosterRows.map((r) => r.name.trim().toLowerCase()));
      for (const g of (gate ?? []) as Array<{ person_name: string; person_kind: string; company: string | null }>) {
        const key = g.person_name.trim().toLowerCase();
        if (rosterKeys.has(key)) continue;
        rosterKeys.add(key);
        rosterRows.push({ name: g.person_name, role: g.company ? `${g.company} · signed in` : 'signed in at the gate' });
      }
      setRoster(rosterRows);

      if (prev) {
        const [{ data: labour }, { data: plant }] = await Promise.all([
          supabase
            .from('labour')
            .select('person_name, role, area, hours, overtime_hours')
            .eq('entry_id', prev.id),
          supabase
            .from('plant')
            .select('item, hire_type, hours, idle_hours, supplier')
            .eq('entry_id', prev.id),
        ]);
        if (cancelled) return;
        setLast({
          entryNo: String(prev.entry_no),
          date: String(prev.entry_date),
          labour: (labour ?? []) as Item[],
          plant: (plant ?? []) as Item[],
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, entryId, entryDate]);

  const have = new Set(existingNames.map((name) => name.trim().toLowerCase()).filter(Boolean));
  // Only the people on the job (README R128): the crew list and the day's gate — never names harvested from old
  // recordings, which is where the nicknames came from.
  const listed = roster.filter((r) => !have.has(r.name.trim().toLowerCase()));

  const byHand = { source_quote: null, confidence: null };

  /** One pick from the dropdown is one labour row, name and role filled in. */
  function addPerson(name: string, role: string | null) {
    onBulkAdd('labour', [
      {
        person_name: name,
        role,
        area: null,
        // The site's standard day; the supervisor corrects the exceptions
        // rather than typing the rule every time.
        start_time: STANDARD_DAY_START,
        finish_time: STANDARD_DAY_FINISH,
        break_mins: null,
        hours: STANDARD_DAY_HOURS,
        overtime_hours: null,
        ...byHand,
      },
    ]);
  }

  function copyLast() {
    if (!last) return;
    onBulkAdd(
      'labour',
      last.labour
        .filter((row) => !have.has(String(row.person_name ?? '').trim().toLowerCase()))
        .map((row) => ({ ...row, ...byHand })),
    );
    onBulkAdd('plant', last.plant.map((row) => ({ ...row, ...byHand })));
    setCopied(true);
  }

  if (!last && listed.length === 0) return null;

  return (
    <div className="crew-shortcuts">
      {last && !copied && existingNames.filter(Boolean).length === 0 && (
        <button type="button" className="button button--quiet" onClick={copyLast}>
          Same crew &amp; plant as {fmtDate(last.date)} ({last.labour.length}{' '}
          {last.labour.length === 1 ? 'person' : 'people'}
          {last.plant.length > 0 ? `, ${last.plant.length} plant` : ''})
        </button>
      )}
      {listed.length > 0 && (
        <label className="crew-select">
          <span className="label">Add from the crew list</span>
          <select
            className="field field--sm"
            value=""
            onChange={(e) => {
              const value = e.target.value;
              if (!value) return;
              const pick = listed.find((r) => r.name === value);
              addPerson(value, pick?.role ?? null);
            }}
          >
            <option value="">Choose a name…</option>
            {listed.length > 0 && (
              <optgroup label="Crew list">
                {listed.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}{r.role ? ` — ${r.role}` : ''}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      )}
    </div>
  );
}


/**
 * The plant list as a dropdown: one pick, one row, with whatever the list
 * knows about the machine (hire type, supplier) already filled in. Hours are
 * left for the supervisor — a machine's day is not a rule the way a
 * person's standard day is.
 */
function PlantShortcuts({
  projectId,
  existingItems,
  onBulkAdd,
}: {
  projectId: string;
  existingItems: string[];
  onBulkAdd: (group: ItemGroup, items: Item[]) => void;
}) {
  const [list, setList] = useState<Array<{ item: string; hire_type: string | null; supplier: string | null }>>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const onJob = await loadPlantOnJob(supabase, projectId);
      if (!cancelled) setList(asKnownPlant(onJob));
    })();
    return () => { cancelled = true; };
  }, [projectId]);

  const have = new Set(existingItems.map((v) => v.trim().toLowerCase()).filter(Boolean));
  const listed = list.filter((row) => !have.has(row.item.trim().toLowerCase()));
  if (listed.length === 0) return null;

  return (
    <label className="crew-select">
      <span className="label">Add from the plant list</span>
      <select
        className="field field--sm"
        value=""
        onChange={(e) => {
          const pick = listed.find((row) => row.item === e.target.value);
          if (!pick) return;
          onBulkAdd('plant', [
            {
              item: pick.item,
              hire_type: pick.hire_type,
              supplier: pick.supplier,
              hours: null,
              idle_hours: null,
              source_quote: null,
              confidence: null,
            },
          ]);
        }}
      >
        <option value="">Choose a machine…</option>
        {listed.map((row) => (
          <option key={row.item} value={row.item}>
            {row.item}
            {row.hire_type ? ` — ${row.hire_type} hire` : ''}
            {row.supplier ? ` (${row.supplier})` : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The sign-off tab: the supervisor's mark and the client's, drawn on the
 * phone before the database issues the formal signature. Both are optional —
 * a client is not always on site — and each saved mark is an image in the
 * entry's own storage path, frozen with everything else at signing.
 */
function SignaturesBlock({
  projectId,
  entryId,
  signatures,
  onChange,
  closerName,
}: {
  projectId: string;
  entryId: string;
  signatures: ReviewSignature[];
  onChange: (signatures: ReviewSignature[]) => void;
  /** Who closes the day on this job (README R126), when the job names one. */
  closerName?: string | null;
}) {
  const urls = useSignedUrls(signatures.map((s) => s.image_path));

  return (
    <section>
      <div className="review-section-head">
        <div>
          <p className="label">Sign-off</p>
          <h2>Sign-off</h2>
        </div>
      </div>
      <p style={{ margin: '0.25rem 0 1rem', color: 'var(--ink-60)', fontSize: '0.875rem' }}>
        Sign with a finger. Both marks print on the docket beside the entry&apos;s serial and
        hash. The client&apos;s is optional — capture it when they are on site. Neither closes the day: that is the signature
        on the Summary tab{closerName ? `, which on this job only ${closerName} gives` : ''}.
      </p>
      {(['supervisor', 'client'] as const).map((role) => (
        <SignatureSlot
          key={role}
          role={role}
          projectId={projectId}
          entryId={entryId}
          existing={signatures.find((s) => s.role === role) ?? null}
          existingUrl={
            urls[signatures.find((s) => s.role === role)?.image_path ?? ''] ?? null
          }
          onSaved={(signature) =>
            onChange([...signatures.filter((s) => s.role !== role), signature])
          }
          onRemoved={() => onChange(signatures.filter((s) => s.role !== role))}
        />
      ))}
    </section>
  );
}

function SignatureSlot({
  role,
  projectId,
  entryId,
  existing,
  existingUrl,
  onSaved,
  onRemoved,
}: {
  role: 'supervisor' | 'client';
  projectId: string;
  entryId: string;
  existing: ReviewSignature | null;
  existingUrl: string | null;
  onSaved: (signature: ReviewSignature) => void;
  onRemoved: () => void;
}) {
  const [name, setName] = useState(existing?.signatory_name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(blob: Blob) {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Put the signatory’s name in first.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      const path = `${projectId}/${entryId}/signature-${role}-${crypto.randomUUID()}.png`;
      const { error: uploadError } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, blob, { contentType: 'image/png', upsert: false });
      if (uploadError) throw new Error(uploadError.message);
      onSaved({ role, signatory_name: trimmed, image_path: path });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The signature did not save.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="item sigslot">
      <p className="label">{role === 'supervisor' ? 'Supervisor' : 'Client / principal'}</p>
      {existing && existingUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="sigslot__image" src={existingUrl} alt={`${existing.signatory_name} signature`} />
          <p style={{ margin: '0.25rem 0 0.5rem' }}>{existing.signatory_name}</p>
          <button type="button" className="quotebtn quotebtn--remove" onClick={onRemoved}>
            Remove and redo
          </button>
        </>
      ) : (
        <>
          <label className="fieldcell">
            <span className="label">Name</span>
            <input
              className="field field--sm"
              value={name}
              placeholder={role === 'supervisor' ? 'Matty' : 'J. Smith — Lendlease'}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <SignaturePad saving={saving} onSave={save} />
          {error && <p className="alert">{error}</p>}
        </>
      )}
    </article>
  );
}
