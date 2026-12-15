import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  getHolidays,
  saveHoliday,
  deleteHoliday,
  toggleHolidayStatus,
  seedHolidayPresets,
  getSettings,
  type Holiday,
  type AdminSettings,
} from '../../adminApi';
import { useAdmin } from '../../AdminApp';
import { effectiveCustomerDiscountPercent, formatDiscountPercent, maxCustomerDiscountPercent } from '../../pricing';
import {
  BackendUnavailable,
  ConfirmModal,
  ResellerHeader,
  ToggleRow,
  errorText,
  isBackendUnavailable,
  truthyFlag,
} from './pxShared';

// ─── The 23 px holiday preset cards ──────────────────────────────────
// These always render, even when the backend has no rows yet or is
// unavailable: backend rows merge into the matching preset card, and
// presets with no backend row show as "not added yet" with an Add button.
interface HolidayPreset {
  key: string;
  name: string;
  category: 'ethiopian' | 'international';
  discount_percent: number;
  monthDay: string | null; // MM-DD, null = date moves every year
  durationDays: number;
  description: string;
  emoji: string;
}

export const HOLIDAY_PRESETS: HolidayPreset[] = [
  { key: 'enkutatash', name: 'Enkutatash (Ethiopian New Year)', category: 'ethiopian', discount_percent: 20, monthDay: '09-11', durationDays: 3, description: 'Ethiopian New Year celebration sale', emoji: '🌼' },
  { key: 'meskel', name: 'Meskel', category: 'ethiopian', discount_percent: 15, monthDay: '09-27', durationDays: 2, description: 'Finding of the True Cross', emoji: '🔥' },
  { key: 'irreecha', name: 'Irreecha', category: 'ethiopian', discount_percent: 15, monthDay: '10-04', durationDays: 2, description: 'Oromo thanksgiving festival', emoji: '🌿' },
  { key: 'genna', name: 'Genna (Ethiopian Christmas)', category: 'ethiopian', discount_percent: 20, monthDay: '01-07', durationDays: 3, description: 'Ethiopian Christmas sale', emoji: '⭐' },
  { key: 'timkat', name: 'Timkat (Epiphany)', category: 'ethiopian', discount_percent: 15, monthDay: '01-19', durationDays: 2, description: 'Ethiopian Epiphany celebration', emoji: '💧' },
  { key: 'adwa', name: 'Adwa Victory Day', category: 'ethiopian', discount_percent: 15, monthDay: '03-02', durationDays: 1, description: 'Victory of Adwa commemoration', emoji: '🏆' },
  { key: 'fasika', name: 'Fasika (Ethiopian Easter)', category: 'ethiopian', discount_percent: 20, monthDay: null, durationDays: 3, description: 'Ethiopian Easter, date moves each year', emoji: '🕊️' },
  { key: 'eid-fitr', name: 'Eid al-Fitr', category: 'ethiopian', discount_percent: 20, monthDay: null, durationDays: 3, description: 'End of Ramadan, date moves each year', emoji: '🌙' },
  { key: 'eid-adha', name: 'Eid al-Adha (Arafa)', category: 'ethiopian', discount_percent: 20, monthDay: null, durationDays: 3, description: 'Festival of Sacrifice, date moves each year', emoji: '🐑' },
  { key: 'mawlid', name: 'Mawlid', category: 'ethiopian', discount_percent: 10, monthDay: null, durationDays: 1, description: 'Prophet Muhammad birthday, date moves each year', emoji: '🕌' },
  { key: 'patriots', name: 'Ethiopian Patriots Day', category: 'ethiopian', discount_percent: 10, monthDay: '05-05', durationDays: 1, description: 'Patriots Victory Day', emoji: '🇪🇹' },
  { key: 'derg', name: 'Downfall of the Derg', category: 'ethiopian', discount_percent: 10, monthDay: '05-28', durationDays: 1, description: 'National day commemoration', emoji: '🎖️' },
  { key: 'new-year', name: 'New Year', category: 'international', discount_percent: 20, monthDay: '01-01', durationDays: 3, description: 'International New Year sale', emoji: '🎆' },
  { key: 'valentine', name: "Valentine's Day", category: 'international', discount_percent: 15, monthDay: '02-14', durationDays: 2, description: "Valentine's Day offer", emoji: '💌' },
  { key: 'womens-day', name: "International Women's Day", category: 'international', discount_percent: 15, monthDay: '03-08', durationDays: 1, description: "Women's Day offer", emoji: '🌸' },
  { key: 'mothers-day', name: "Mother's Day", category: 'international', discount_percent: 15, monthDay: '05-10', durationDays: 2, description: "Mother's Day offer", emoji: '💐' },
  { key: 'ramadan', name: 'Ramadan', category: 'international', discount_percent: 15, monthDay: null, durationDays: 30, description: 'Ramadan month offer, dates move each year', emoji: '🌙' },
  { key: 'back-to-school', name: 'Back to School', category: 'international', discount_percent: 15, monthDay: '09-01', durationDays: 14, description: 'Back to school season', emoji: '🎒' },
  { key: 'singles-day', name: 'Singles Day 11.11', category: 'international', discount_percent: 25, monthDay: '11-11', durationDays: 2, description: '11.11 mega sale', emoji: '🛍️' },
  { key: 'black-friday', name: 'Black Friday', category: 'international', discount_percent: 30, monthDay: '11-27', durationDays: 4, description: 'Black Friday mega sale', emoji: '🖤' },
  { key: 'cyber-monday', name: 'Cyber Monday', category: 'international', discount_percent: 25, monthDay: '11-30', durationDays: 1, description: 'Cyber Monday online sale', emoji: '💻' },
  { key: 'christmas', name: 'Christmas', category: 'international', discount_percent: 20, monthDay: '12-25', durationDays: 4, description: 'Christmas sale', emoji: '🎄' },
  { key: 'boxing-day', name: 'Boxing Day', category: 'international', discount_percent: 20, monthDay: '12-26', durationDays: 2, description: 'Boxing Day sale', emoji: '🎁' },
];

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function presetMatches(preset: HolidayPreset, h: Holiday): boolean {
  const a = normalizeName(preset.name);
  const b = normalizeName(h.name || '');
  if (!b) return false;
  if (a === b) return true;
  const head = normalizeName(preset.name.split('(')[0]);
  return b === head || b.startsWith(`${head} `) || a.startsWith(`${b} `);
}

function dateOnly(val: unknown): string {
  if (!val) return '';
  const s = String(val).split('T')[0];
  return s === 'null' || s === 'undefined' ? '' : s;
}

function eatDateOnly(val: unknown, utcVal?: unknown): string {
  // Backend returns start_date/end_date already in Africa/Addis_Ababa and
  // start_at_utc/end_at_utc in UTC. Compare calendar dates in EAT, never
  // by slicing a UTC timestamp (which shifts the day near midnight).
  const direct = dateOnly(val);
  if (/^\d{4}-\d{2}-\d{2}$/.test(direct)) return direct;
  const raw = utcVal || val;
  if (!raw) return '';
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return direct;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

function formatDate(val: unknown): string {
  const str = dateOnly(val);
  if (!str) return 'Anytime';
  const d = new Date(`${str}T00:00:00`);
  if (Number.isNaN(d.getTime())) return str;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateTime(val: unknown): string {
  if (!val) return '';
  const d = new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

function toLocalInput(val: unknown): string {
  if (!val) return '';
  const d = new Date(String(val));
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type ScheduleState = 'active' | 'scheduled' | 'upcoming' | 'ended' | 'inactive' | 'preset';

function scheduleState(h: Holiday | null): ScheduleState {
  if (!h) return 'preset';
  const now = Date.now();
  const schedStart = h.scheduled_start ? new Date(h.scheduled_start).getTime() : NaN;
  if (h.status === 'scheduled' || (!Number.isNaN(schedStart) && schedStart > now && h.status !== 'active')) {
    return 'scheduled';
  }
  if (h.status === 'active') return 'active';
  const start = dateOnly(h.start_date) ? new Date(`${dateOnly(h.start_date)}T00:00:00`).getTime() : NaN;
  const end = dateOnly(h.end_date) ? new Date(`${dateOnly(h.end_date)}T23:59:59`).getTime() : NaN;
  if (!Number.isNaN(start) && start > now) return 'upcoming';
  if (!Number.isNaN(end) && end < now) return 'ended';
  return 'inactive';
}

const STATE_LABEL: Record<ScheduleState, string> = {
  active: '● Active now',
  scheduled: '◷ Scheduled',
  upcoming: 'Upcoming',
  ended: 'Ended',
  inactive: 'Inactive',
  preset: 'Preset · not added yet',
};

// Next occurrence, px style: the calendar itself knows what comes next.
// Fixed month/day presets roll to next year once passed; backend rows use
// their dates, recurring rows roll forward a year at a time; scheduled
// rows count to their scheduled start. Moving-date holidays (Fasika, Eid)
// have no fixed day, so they sort after dated upcoming ones.
interface Occurrence { start: Date; end: Date; }

function occurrenceFor(card: { preset: HolidayPreset | null; holiday: Holiday | null }, now: Date): Occurrence | null {
  const h = card.holiday;
  if (h?.scheduled_start && scheduleState(h) === 'scheduled') {
    const start = new Date(h.scheduled_start);
    const end = h.scheduled_end ? new Date(h.scheduled_end) : new Date(start.getTime() + 86400000);
    if (!Number.isNaN(start.getTime())) return { start, end };
  }
  const startStr = dateOnly(h?.start_date);
  if (startStr) {
    let start = new Date(`${startStr}T00:00:00`);
    const endStr = dateOnly(h?.end_date);
    let end = endStr ? new Date(`${endStr}T23:59:59`) : new Date(start.getTime() + 86399000);
    if (Number.isNaN(start.getTime())) return null;
    if (end < now && truthyFlag(h?.is_recurring)) {
      while (end < now) {
        start = new Date(start); start.setFullYear(start.getFullYear() + 1);
        end = new Date(end); end.setFullYear(end.getFullYear() + 1);
      }
    }
    return { start, end };
  }
  const preset = card.preset;
  if (preset?.monthDay) {
    const [m, d] = preset.monthDay.split('-').map(Number);
    let start = new Date(now.getFullYear(), m - 1, d);
    let end = new Date(start); end.setDate(end.getDate() + Math.max(0, preset.durationDays - 1)); end.setHours(23, 59, 59);
    if (end < now) {
      start = new Date(now.getFullYear() + 1, m - 1, d);
      end = new Date(start); end.setDate(end.getDate() + Math.max(0, preset.durationDays - 1)); end.setHours(23, 59, 59);
    }
    return { start, end };
  }
  return null;
}

function countdownParts(target: Date, now: Date): { days: number; hours: number; mins: number; secs: number } {
  const diff = Math.max(0, target.getTime() - now.getTime());
  return {
    days: Math.floor(diff / 86400000),
    hours: Math.floor(diff / 3600000) % 24,
    mins: Math.floor(diff / 60000) % 60,
    secs: Math.floor(diff / 1000) % 60,
  };
}

function relativeLabel(occ: Occurrence | null, state: ScheduleState, now: Date): string {
  if (!occ) return 'Date moves each year';
  if (state === 'active' || (occ.start <= now && occ.end >= now)) {
    const c = countdownParts(occ.end, now);
    return c.days > 0 ? `Ends in ${c.days}d ${c.hours}h` : `Ends in ${c.hours}h ${c.mins}m`;
  }
  const c = countdownParts(occ.start, now);
  if (c.days === 0) return c.hours === 0 ? `Starts in ${c.mins}m` : `Today · in ${c.hours}h ${c.mins}m`;
  if (c.days === 1) return `Tomorrow · in 1d ${c.hours}h`;
  return `In ${c.days} days`;
}

interface CardItem {
  key: string;
  preset: HolidayPreset | null;
  holiday: Holiday | null;
  name: string;
  category: string;
  discount: number;
  emoji: string;
}

type Filter = 'all' | 'ethiopian' | 'international' | 'active' | 'upcoming' | 'scheduled';

export function HolidaysPage() {
  const { showToast } = useAdmin();
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [backendDown, setBackendDown] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [propagationWarning, setPropagationWarning] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'calendar'>('cards');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Partial<Holiday> | null>(null);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [busyId, setBusyId] = useState<number | string | null>(null);
  const [deleting, setDeleting] = useState<Holiday | null>(null);
  const [confirmActivate, setConfirmActivate] = useState<Holiday | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const fetchAll = useCallback(async (): Promise<{ holidays: Holiday[]; settings: AdminSettings | null }> => {
    const data = await getHolidays();
    const rows = Array.isArray((data as any)?.holidays)
      ? (data as any).holidays
      : Array.isArray(data)
        ? (data as unknown as Holiday[])
        : [];
    setHolidays(rows);
    let freshSettings: AdminSettings | null = null;
    try {
      freshSettings = await getSettings();
      setSettings(freshSettings);
    } catch {
      // Settings is the live-to-users check; its failure is surfaced by
      // the activate verification, not by blocking the calendar list.
    }
    return { holidays: rows, settings: freshSettings };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await fetchAll();
      setBackendDown(false);
      setLoadError('');
    } catch (err) {
      setBackendDown(isBackendUnavailable(err));
      setLoadError(errorText(err, 'Failed to load holiday calendar'));
      setHolidays([]);
    } finally {
      setLoading(false);
    }
  }, [fetchAll]);

  useEffect(() => { load(); }, [load]);

  // Merge backend rows into the guaranteed 23 preset cards; custom rows
  // that match no preset are appended as their own cards.
  const cards: CardItem[] = useMemo(() => {
    const used = new Set<number>();
    const items: CardItem[] = HOLIDAY_PRESETS.map(preset => {
      const match = holidays.find(h => !used.has(h.id) && presetMatches(preset, h)) || null;
      if (match) used.add(match.id);
      return {
        key: `preset-${preset.key}`,
        preset,
        holiday: match,
        name: match?.name || preset.name,
        category: match?.category || preset.category,
        discount: Number(match?.discount_percent ?? preset.discount_percent),
        emoji: preset.emoji,
      };
    });
    for (const h of holidays) {
      if (used.has(h.id)) continue;
      items.push({
        key: `holiday-${h.id}`,
        preset: null,
        holiday: h,
        name: h.name,
        category: h.category || 'custom',
        discount: Number(h.discount_percent ?? 0),
        emoji: '⭐',
      });
    }
    return items;
  }, [holidays]);

  // Arrange like px: active/today first, then next coming holiday by date,
  // moving-date presets after dated ones, ended last.
  const sortedCards = useMemo(() => {
    const rank = (c: CardItem) => {
      const state = scheduleState(c.holiday);
      const occ = occurrenceFor(c, now);
      if (state === 'active' || (occ && occ.start <= now && occ.end >= now)) return 0;
      if (occ && occ.start > now) return 1;
      if (!occ) return 2;
      return 3;
    };
    return [...cards].sort((a, b) => {
      const ra = rank(a); const rb = rank(b);
      if (ra !== rb) return ra - rb;
      const oa = occurrenceFor(a, now); const ob = occurrenceFor(b, now);
      if (oa && ob) return oa.start.getTime() - ob.start.getTime();
      if (oa) return -1;
      if (ob) return 1;
      return a.name.localeCompare(b.name);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, Math.floor(now.getTime() / 60000)]);

  const nextCard = sortedCards.find(c => {
    const occ = occurrenceFor(c, now);
    return occ && occ.end >= now && scheduleState(c.holiday) !== 'active';
  }) || null;
  const nextOcc = nextCard ? occurrenceFor(nextCard, now) : null;

  const presentCount = cards.filter(c => c.preset && c.holiday).length;
  const activeHoliday = holidays.find(h => h.status === 'active') || null;

  const filtered = sortedCards.filter(c => {
    const state = scheduleState(c.holiday);
    if (filter === 'ethiopian' && c.category !== 'ethiopian') return false;
    if (filter === 'international' && c.category !== 'international') return false;
    if (filter === 'active' && state !== 'active') return false;
    if (filter === 'upcoming' && state !== 'upcoming' && state !== 'scheduled') return false;
    if (filter === 'scheduled' && state !== 'scheduled') return false;
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = `${c.name} ${c.category} ${c.holiday?.description || c.preset?.description || ''} ${c.holiday?.message || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  function buildPayload(h: Partial<Holiday>, status: string): Partial<Holiday> {
    return {
      id: h.id,
      name: (h.name || '').trim(),
      discount_percent: Number(h.discount_percent ?? 0),
      status,
      start_date: dateOnly(h.start_date) || null,
      end_date: dateOnly(h.end_date) || null,
      category: (h.category as Holiday['category']) || 'custom',
      is_recurring: truthyFlag(h.is_recurring) ? 1 : 0,
      description: h.description || '',
      broadcast_enabled: truthyFlag(h.broadcast_enabled) ? 1 : 0,
      notification_enabled: truthyFlag(h.notification_enabled) ? 1 : 0,
      message: h.message || '',
      scheduled_start: h.scheduled_start || null,
      scheduled_end: h.scheduled_end || null,
    };
  }

  /**
   * Verify an activation actually reached users: the holiday row must come
   * back active with the same discount/dates, AND the live settings
   * (holiday_name / discount_percent, which the customer app reads) must
   * reflect it. Returns a warning string when propagation is unconfirmed.
   */
  function propagationCheck(
    rows: Holiday[],
    freshSettings: AdminSettings | null,
    payload: Partial<Holiday>,
  ): string {
    const sameName = rows.filter(r => normalizeName(r.name || '') === normalizeName(payload.name || ''));
    // Newly created holidays have no payload.id yet, and preset/custom rows
    // can share a name. Verify against the active matching row with the
    // newest id, not the first inactive duplicate.
    const row = rows.find(r => payload.id && r.id === payload.id)
      || sameName
        .filter(r => payload.status !== 'active' || r.status === 'active')
        .sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0]
      || sameName.sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0];
    if (!row) return 'the holiday row was not returned by the backend after saving';
    if (payload.status === 'active') {
      if (row.status !== 'active') return `backend still reports status "${row.status}", not active`;
      if (Number(row.discount_percent) !== Number(payload.discount_percent)) {
        return `backend discount is ${row.discount_percent}%, not ${payload.discount_percent}%`;
      }
      if (dateOnly(payload.start_date) && eatDateOnly(row.start_date, (row as any).start_at_utc) !== dateOnly(payload.start_date)) {
        return 'backend start date does not match the activated dates';
      }
      if (dateOnly(payload.end_date) && eatDateOnly(row.end_date, (row as any).end_at_utc) !== dateOnly(payload.end_date)) {
        return 'backend end date does not match the activated dates';
      }
      if (!freshSettings) return 'live settings could not be read, so user visibility is unconfirmed';
      const liveDiscount = parseFloat(String(freshSettings.discount_percent ?? ''));
      const activeHoliday: any = (freshSettings as any).active_holiday;
      const liveName = String(activeHoliday?.name || freshSettings.holiday_name || '').trim();
      if ((freshSettings as any).holiday_active === true && activeHoliday
        && normalizeName(activeHoliday.name || '') === normalizeName(payload.name || '')
        && Number(activeHoliday.discount_percent) === Number(payload.discount_percent)) {
        return '';
      }
      const nameOk = !liveName || normalizeName(liveName) === normalizeName(payload.name || '')
        || normalizeName(payload.name || '').startsWith(normalizeName(liveName));
      const discountOk = Number.isNaN(liveDiscount) || liveDiscount === Number(payload.discount_percent);
      if (!nameOk || !discountOk) {
        return `live settings still show "${liveName || 'no holiday'}" at ${freshSettings.discount_percent ?? '?'}% — the backend did not propagate the activation to users`;
      }
    } else if (row.status === 'active') {
      return 'backend still reports the holiday as active';
    }
    return '';
  }

  async function applyStatus(h: Holiday, status: 'active' | 'inactive') {
    const payload = buildPayload(h, status);
    if (status === 'active') {
      if (!payload.name) { showToast('error', 'Holiday name is required before activating'); return; }
      if (!(Number(payload.discount_percent) > 0)) {
        showToast('error', 'Set a discount above 0% before activating, or users will see no offer');
        return;
      }
      if (payload.start_date && payload.end_date && payload.end_date < payload.start_date) {
        showToast('error', 'End date is before start date');
        return;
      }
    }
    setBusyId(h.id);
    setPropagationWarning('');
    try {
      // 1) Save the full intended state, not a bare toggle flip.
      const saved: any = await saveHoliday(payload);
      if (saved?.holiday?.id) payload.id = saved.holiday.id;
      else if (saved?.id) payload.id = saved.id;
      // 2) Refresh list + live settings and verify propagation.
      let fresh = await fetchAll();
      let warning = propagationCheck(fresh.holidays, fresh.settings, payload);
      const rowNow = fresh.holidays.find(r => r.id === h.id);
      if (warning && rowNow && rowNow.status !== status) {
        // Row did not move: try the toggle endpoint with the same payload.
        await toggleHolidayStatus(h.id, payload);
        fresh = await fetchAll();
        warning = propagationCheck(fresh.holidays, fresh.settings, payload);
      }
      setBackendDown(false);
      if (warning) {
        const text = `${payload.name}: saved, but NOT confirmed live to users — ${warning}.`;
        setPropagationWarning(text);
        showToast('error', text);
      } else if (status === 'active') {
        showToast(
          'success',
          `${payload.name} is now ACTIVE and live to users: ${formatDiscountPercent(effectiveDiscount(Number(payload.discount_percent)))} OFF`
            + (payload.start_date ? `, ${formatDate(payload.start_date)} to ${formatDate(payload.end_date)}` : ''),
        );
      } else {
        showToast('success', `${payload.name} deactivated and no longer live to users`);
      }
    } catch (err) {
      if (isBackendUnavailable(err)) setBackendDown(true);
      showToast('error', errorText(err, `Failed to ${status === 'active' ? 'activate' : 'deactivate'} holiday`));
      // Refresh so the switch never shows a state the backend rejected.
      try { await fetchAll(); } catch { /* keep current list */ }
    } finally {
      setBusyId(null);
      setConfirmActivate(null);
    }
  }

  async function handleAddPreset(preset: HolidayPreset) {
    const year = new Date().getFullYear();
    const start = preset.monthDay ? `${year}-${preset.monthDay}` : new Date().toISOString().split('T')[0];
    const endDate = new Date(`${start}T00:00:00`);
    endDate.setDate(endDate.getDate() + Math.max(0, preset.durationDays - 1));
    const end = endDate.toISOString().split('T')[0];
    setBusyId(`preset-${preset.key}`);
    try {
      await saveHoliday({
        name: preset.name,
        discount_percent: preset.discount_percent,
        status: 'inactive',
        start_date: start,
        end_date: end,
        category: preset.category,
        is_recurring: 1,
        description: preset.description,
        broadcast_enabled: 0,
        notification_enabled: 0,
        message: '',
        scheduled_start: null,
        scheduled_end: null,
      });
      showToast('success', `${preset.name} added. Edit dates/discount, then Activate when ready.`);
      await fetchAll();
      setBackendDown(false);
    } catch (err) {
      if (isBackendUnavailable(err)) setBackendDown(true);
      showToast('error', errorText(err, 'Failed to add preset'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleSeed() {
    setSeeding(true);
    try {
      const res = await seedHolidayPresets();
      showToast('success', res.message || 'Holiday presets loaded');
      await fetchAll();
      setBackendDown(false);
    } catch (err) {
      if (isBackendUnavailable(err)) setBackendDown(true);
      showToast('error', errorText(err, 'Failed to seed presets'));
    } finally {
      setSeeding(false);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setBusyId(deleting.id);
    try {
      await deleteHoliday(deleting.id);
      showToast('success', `Deleted "${deleting.name}"`);
      setDeleting(null);
      await fetchAll();
    } catch (err) {
      showToast('error', errorText(err, 'Failed to delete holiday'));
    } finally {
      setBusyId(null);
    }
  }

  function openEdit(card: CardItem) {
    if (card.holiday) {
      const h = card.holiday;
      setEditing({
        ...h,
        start_date: dateOnly(h.start_date),
        end_date: dateOnly(h.end_date),
        scheduled_start: toLocalInput(h.scheduled_start),
        scheduled_end: toLocalInput(h.scheduled_end),
        broadcast_enabled: truthyFlag(h.broadcast_enabled) ? 1 : 0,
        notification_enabled: truthyFlag(h.notification_enabled) ? 1 : 0,
        message: h.message || '',
      });
    } else if (card.preset) {
      const year = new Date().getFullYear();
      const start = card.preset.monthDay
        ? `${year}-${card.preset.monthDay}`
        : new Date().toISOString().split('T')[0];
      setEditing({
        name: card.preset.name,
        discount_percent: card.preset.discount_percent,
        status: 'inactive',
        category: card.preset.category,
        is_recurring: 1,
        start_date: start,
        end_date: start,
        description: card.preset.description,
        broadcast_enabled: 0,
        notification_enabled: 0,
        message: '',
        scheduled_start: '',
        scheduled_end: '',
      });
    }
    setShowModal(true);
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    if (!editing?.name?.trim()) { showToast('error', 'Event name is required'); return; }
    const discount = Number(editing.discount_percent ?? 0);
    if (Number.isNaN(discount) || discount < 0 || discount > 100) {
      showToast('error', 'Discount must be between 0 and 100%');
      return;
    }
    if (editing.start_date && editing.end_date && editing.end_date < editing.start_date) {
      showToast('error', 'End date is before start date');
      return;
    }
    const status = String(editing.status || 'inactive');
    const payload = buildPayload(
      {
        ...editing,
        scheduled_start: editing.scheduled_start ? new Date(editing.scheduled_start).toISOString() : null,
        scheduled_end: editing.scheduled_end ? new Date(editing.scheduled_end).toISOString() : null,
      },
      status,
    );
    setSaving(true);
    setPropagationWarning('');
    try {
      const saved: any = await saveHoliday(payload);
      if (saved?.holiday?.id) payload.id = saved.holiday.id;
      else if (saved?.id) payload.id = saved.id;
      const fresh = await fetchAll();
      setBackendDown(false);
      setShowModal(false);
      setEditing(null);
      if (status === 'active') {
        const warning = propagationCheck(fresh.holidays, fresh.settings, payload);
        if (warning) {
          const text = `${payload.name}: saved as active, but NOT confirmed live to users — ${warning}.`;
          setPropagationWarning(text);
          showToast('error', text);
        } else {
          showToast('success', `${payload.name} is now ACTIVE and live to users: ${formatDiscountPercent(effectiveDiscount(discount))} OFF`);
        }
      } else {
        showToast('success', payload.id ? 'Holiday updated' : 'Holiday created');
      }
    } catch (err) {
      if (isBackendUnavailable(err)) setBackendDown(true);
      showToast('error', errorText(err, 'Failed to save holiday'));
    } finally {
      setSaving(false);
    }
  }

  const liveDiscount = settings ? parseFloat(String(settings.discount_percent ?? '')) : NaN;
  const profitPercent = Number(settings?.profit_percent ?? 0);
  const maxDiscount = Number(settings?.max_discount_percent ?? maxCustomerDiscountPercent(profitPercent));
  const effectiveDiscount = (discount: number, holiday?: Holiday | null) => Number(
    holiday?.effective_discount_percent ?? effectiveCustomerDiscountPercent(profitPercent, discount),
  );
  const filters: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: cards.length },
    { id: 'ethiopian', label: '🇪🇹 Ethiopian', count: cards.filter(c => c.category === 'ethiopian').length },
    { id: 'international', label: '🌐 International', count: cards.filter(c => c.category === 'international').length },
    { id: 'active', label: '● Active', count: cards.filter(c => scheduleState(c.holiday) === 'active').length },
    { id: 'upcoming', label: 'Upcoming', count: cards.filter(c => ['upcoming', 'scheduled'].includes(scheduleState(c.holiday))).length },
    { id: 'scheduled', label: '◷ Scheduled', count: cards.filter(c => scheduleState(c.holiday) === 'scheduled').length },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingBottom: 40 }}>
      <style>{`
        .hb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr));gap:16px}
        .hb-filters{display:flex;gap:8px;flex-wrap:wrap;background:rgba(0,0,0,.3);padding:4px;border-radius:12px;border:1px solid var(--border-color)}
        .hb-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
        @media (max-width:640px){.hb-form-grid{grid-template-columns:1fr}}
      `}</style>

      <ResellerHeader
        title="Holiday Calendar"
        subtitle={`${presentCount}/23 preset cards in database`}
        right={(
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn--secondary btn--sm" onClick={() => setViewMode(viewMode === 'cards' ? 'calendar' : 'cards')}>
              {viewMode === 'cards' ? '📅 Timeline' : '📇 Cards'}
            </button>
            <button className="btn btn--secondary btn--sm" disabled={seeding} onClick={handleSeed}>
              {seeding ? 'Loading presets…' : '✨ Load Holiday Presets'}
            </button>
            <button
              className="btn btn--primary btn--sm"
              onClick={() => {
                const today = new Date().toISOString().split('T')[0];
                setEditing({
                  name: '', discount_percent: 15, status: 'inactive', category: 'custom',
                  is_recurring: 1, start_date: today, end_date: today, description: '',
                  broadcast_enabled: 0, notification_enabled: 0, message: '',
                  scheduled_start: '', scheduled_end: '',
                });
                setShowModal(true);
              }}
            >
              + Add Holiday
            </button>
          </div>
        )}
      />

      {backendDown && (
        <BackendUnavailable
          title="Holiday backend unavailable"
          detail={`Could not load holidays (${loadError || 'no response'}). The 23 preset cards below are shown from the built-in calendar; adding, activating and editing need the backend.`}
          onRetry={load}
          retrying={loading}
        />
      )}
      {!backendDown && loadError && (
        <BackendUnavailable title="Could not load holidays" detail={loadError} onRetry={load} retrying={loading} />
      )}
      {propagationWarning && (
        <BackendUnavailable
          title="Activation not confirmed live to users"
          detail={propagationWarning}
          onRetry={load}
          retrying={loading}
        />
      )}

      {/* Live-to-users status, from the settings the customer app reads */}
      {activeHoliday ? (
        <div style={{
          background: 'linear-gradient(135deg, var(--accent-glow), var(--secondary-glow))',
          border: '1px solid var(--border-active)', borderRadius: 16, padding: '18px 22px',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14,
        }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--accent-hover)' }}>
              ● ACTIVE PROMOTION — LIVE TO USERS
            </div>
            <div style={{ fontSize: 19, fontWeight: 800, color: 'var(--text-primary)', marginTop: 2 }}>
              {activeHoliday.name} · {formatDiscountPercent(effectiveDiscount(activeHoliday.discount_percent, activeHoliday))} OFF
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
              {formatDate(activeHoliday.start_date)} — {formatDate(activeHoliday.end_date)}
              {settings && (
                <> · live settings: {settings.holiday_name || 'no holiday name'}
                  {!Number.isNaN(liveDiscount) ? ` at ${liveDiscount}%` : ''}</>
              )}
            </div>
            {activeHoliday.message && (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>{activeHoliday.message}</div>
            )}
          </div>
          <button
            className="btn btn--secondary btn--sm"
            disabled={busyId === activeHoliday.id}
            onClick={() => applyStatus(activeHoliday, 'inactive')}
          >
            {busyId === activeHoliday.id ? 'Working…' : 'Deactivate'}
          </button>
        </div>
      ) : (
        <div style={{
          background: 'rgba(255,255,255,0.03)', border: '1px dashed var(--border-color)',
          borderRadius: 16, padding: '14px 20px', color: 'var(--text-muted)', fontSize: 14,
        }}>
          No active holiday discount is live to users right now. Activate a card below to publish one.
          {settings && (settings.holiday_name || (!Number.isNaN(liveDiscount) && liveDiscount > 0)) && (
            <> Live settings currently show: {settings.holiday_name || '—'}
              {!Number.isNaN(liveDiscount) ? ` at ${liveDiscount}%` : ''}.</>
          )}
        </div>
      )}

      {/* Next coming holiday, auto-arranged with live countdown, like px */}
      {nextCard && nextOcc && (() => {
        const c = countdownParts(nextOcc.start, now);
        const isToday = nextOcc.start <= now && nextOcc.end >= now;
        const units: Array<[number, string]> = [[c.days, 'Days'], [c.hours, 'Hours'], [c.mins, 'Mins'], [c.secs, 'Secs']];
        return (
          <div style={{
            background: 'linear-gradient(135deg, var(--accent-glow), var(--secondary-glow))',
            border: '1px solid var(--brand-secondary)', borderRadius: 16, padding: '18px 22px',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16,
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--accent-hover)' }}>
                {isToday ? '🎉 HAPPENING NOW' : '⏳ NEXT COMING HOLIDAY'}
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', marginTop: 2 }}>
                {nextCard.emoji} {nextCard.name} · {formatDiscountPercent(effectiveDiscount(nextCard.discount, nextCard.holiday))} OFF
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                {nextOcc.start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                {' — '}
                {nextOcc.end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                {' · '}{nextCard.category === 'ethiopian' ? '🇪🇹 Ethiopian' : nextCard.category === 'international' ? '🌐 International' : 'Custom'}
                {' · '}{relativeLabel(nextOcc, scheduleState(nextCard.holiday), now)}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                {nextCard.holiday ? (
                  <>
                    <button className="btn btn--primary btn--sm" disabled={backendDown} onClick={() => setConfirmActivate(nextCard.holiday)}>
                      Activate now
                    </button>
                    <button className="btn btn--secondary btn--sm" onClick={() => openEdit(nextCard)}>✏️ Edit / Schedule</button>
                  </>
                ) : (
                  <>
                    <button className="btn btn--primary btn--sm" disabled={backendDown} onClick={() => nextCard.preset && handleAddPreset(nextCard.preset)}>
                      + Add holiday
                    </button>
                    <button className="btn btn--secondary btn--sm" onClick={() => openEdit(nextCard)}>✏️ Edit &amp; add</button>
                  </>
                )}
              </div>
            </div>
            {!isToday && (
              <div style={{ display: 'flex', gap: 8 }}>
                {units.map(([v, label]) => (
                  <div key={label} style={{
                    background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border-active)', borderRadius: 12,
                    padding: '10px 0', width: 62, textAlign: 'center',
                  }}>
                    <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.1 }}>
                      {String(v).padStart(2, '0')}
                    </div>
                    <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      {label}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Search + filters */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div className="hb-filters">
          {filters.map(f => (
            <button
              key={f.id}
              className={`btn btn--sm ${filter === f.id ? 'btn--primary' : 'btn--secondary'}`}
              style={{ border: 'none' }}
              onClick={() => setFilter(f.id)}
            >
              {f.label} ({f.count})
            </button>
          ))}
        </div>
        <input
          type="search"
          className="form-input"
          placeholder="Search holidays…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ minWidth: 200, flex: '0 1 280px' }}
          aria-label="Search holidays"
        />
      </div>

      {loading ? (
        <div className="loading-center"><div className="spinner" /></div>
      ) : viewMode === 'cards' ? (
        <div className="hb-grid">
          {filtered.length === 0 && (
            <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
              No holidays match this filter{search ? ` and search "${search}"` : ''}.
            </div>
          )}
          {filtered.map(card => {
            const h = card.holiday;
            const state = scheduleState(h);
            const occ = occurrenceFor(card, now);
            const isNext = !!nextCard && card.key === nextCard.key;
            const busy = busyId === (h?.id ?? `preset-${card.preset?.key}`);
            return (
              <div
                key={card.key}
                style={{
                  background: state === 'active'
                    ? 'linear-gradient(135deg, var(--accent-glow), var(--secondary-glow))'
                    : 'rgba(255,255,255,0.03)',
                  border: `1px solid ${state === 'active' || isNext ? 'var(--brand-secondary)' : 'rgba(255,255,255,0.08)'}`,
                  borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column',
                  justifyContent: 'space-between', gap: 14, opacity: state === 'preset' ? 0.82 : 1,
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 8 }}>
                    <span style={{
                      fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6,
                      background: card.category === 'ethiopian' ? 'var(--accent-glow)' : 'var(--secondary-glow)',
                      color: 'var(--accent-hover)', textTransform: 'uppercase', letterSpacing: '0.05em',
                    }}>
                      {card.emoji} {card.category === 'ethiopian' ? 'Ethiopian' : card.category === 'international' ? 'International' : 'Custom'}
                    </span>
                    <span style={{
                      fontSize: 14, fontWeight: 800, color: 'var(--brand-secondary)',
                      background: 'var(--secondary-glow)', padding: '2px 8px', borderRadius: 6,
                    }}>
                      {formatDiscountPercent(effectiveDiscount(card.discount, card.holiday))} OFF
                    </span>
                  </div>
                  <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 6px', color: 'var(--text-primary)' }}>
                    {card.name}
                  </h3>
                  {(h?.description || card.preset?.description) && (
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 10px', lineHeight: 1.45 }}>
                      {h?.description || card.preset?.description}
                    </p>
                  )}
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span>
                      🗓️ {h
                        ? `${formatDate(h.start_date)} — ${formatDate(h.end_date)}`
                        : card.preset?.monthDay
                          ? `Every year from ${card.preset.monthDay.slice(3)}/${card.preset.monthDay.slice(0, 2)} · ${card.preset.durationDays} day(s)`
                          : 'Date moves each year'}
                    </span>
                    <span style={{ fontWeight: 700, color: state === 'active' ? 'var(--brand-secondary)' : 'var(--text-muted)' }}>
                      {STATE_LABEL[state]}
                      {state === 'scheduled' && h?.scheduled_start ? ` · starts ${formatDateTime(h.scheduled_start)}` : ''}
                      {state === 'scheduled' && h?.scheduled_end ? ` · ends ${formatDateTime(h.scheduled_end)}` : ''}
                    </span>
                    <span style={{ fontWeight: 800, color: isNext || state === 'active' ? 'var(--brand-secondary)' : 'var(--accent-hover)' }}>
                      {isNext ? '⏳ Next · ' : ''}{relativeLabel(occ, state, now)}
                      {occ ? ` · ${occ.start.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}
                    </span>
                    {h && (
                      <span>
                        {truthyFlag(h.broadcast_enabled) ? '📢 Broadcast on' : '📢 Broadcast off'}
                        {' · '}
                        {truthyFlag(h.notification_enabled) ? '🔔 Notification on' : '🔔 Notification off'}
                      </span>
                    )}
                    {h?.message && <span>💬 {h.message}</span>}
                  </div>
                </div>

                <div style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
                  flexWrap: 'wrap', paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.06)',
                }}>
                  {h ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <label className="toggle">
                          <input
                            type="checkbox"
                            checked={state === 'active'}
                            disabled={busy || backendDown}
                            onChange={e => (e.target.checked ? setConfirmActivate(h) : applyStatus(h, 'inactive'))}
                          />
                          <span className="toggle__slider" />
                        </label>
                        <span style={{ fontSize: 12, fontWeight: 600, color: state === 'active' ? 'var(--brand-secondary)' : 'var(--text-muted)' }}>
                          {busy ? 'Working…' : state === 'active' ? 'Active · live' : 'Inactive'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {state !== 'active' && (
                          <button
                            className="btn btn--primary btn--sm"
                            disabled={busy || backendDown}
                            onClick={() => setConfirmActivate(h)}
                          >
                            Activate
                          </button>
                        )}
                        <button className="btn btn--secondary btn--sm" disabled={busy} onClick={() => openEdit(card)}>
                          ✏️ Edit
                        </button>
                        <button
                          className="btn btn--secondary btn--sm"
                          disabled={busy || backendDown}
                          onClick={() => setDeleting(h)}
                          style={{ color: '#ef4444' }}
                          aria-label={`Delete ${h.name}`}
                        >
                          🗑️
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Preset card</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="btn btn--secondary btn--sm" disabled={busy} onClick={() => openEdit(card)}>
                          ✏️ Edit &amp; add
                        </button>
                        <button
                          className="btn btn--primary btn--sm"
                          disabled={busy || backendDown}
                          onClick={() => card.preset && handleAddPreset(card.preset)}
                        >
                          {busy ? 'Adding…' : '+ Add'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', borderRadius: 16, padding: 20 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 16px' }}>🗓️ Holidays timeline</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {filtered.map(card => {
              const state = scheduleState(card.holiday);
              return (
                <div
                  key={card.key}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
                    padding: '12px 16px', borderRadius: 8,
                    background: state === 'active' ? 'var(--accent-glow)' : 'rgba(0,0,0,0.2)',
                    borderLeft: `4px solid ${card.category === 'ethiopian' ? 'var(--brand-primary)' : 'var(--brand-secondary)'}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <span style={{ fontSize: 20 }}>{card.emoji}</span>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{card.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {card.holiday
                          ? `${formatDate(card.holiday.start_date)} to ${formatDate(card.holiday.end_date)}`
                          : 'Preset · not added yet'}
                        {' · '}{STATE_LABEL[state]}
                        {' · '}{relativeLabel(occurrenceFor(card, now), state, now)}
                        {state === 'scheduled' && card.holiday?.scheduled_start
                          ? ` · ${formatDateTime(card.holiday.scheduled_start)}` : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span style={{ fontWeight: 800, color: 'var(--brand-secondary)' }}>{formatDiscountPercent(effectiveDiscount(card.discount, card.holiday))} OFF</span>
                    {card.holiday ? (
                      <button
                        className={`btn btn--sm ${state === 'active' ? 'btn--secondary' : 'btn--primary'}`}
                        disabled={busyId === card.holiday.id || backendDown}
                        onClick={() => (state === 'active'
                          ? applyStatus(card.holiday as Holiday, 'inactive')
                          : setConfirmActivate(card.holiday))}
                      >
                        {state === 'active' ? 'Deactivate' : 'Activate'}
                      </button>
                    ) : (
                      <button
                        className="btn btn--primary btn--sm"
                        disabled={backendDown}
                        onClick={() => card.preset && handleAddPreset(card.preset)}
                      >
                        + Add
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No holidays match.</div>
            )}
          </div>
        </div>
      )}

      {/* Activate confirm: shows exactly what will go live to users */}
      {confirmActivate && (
        <ConfirmModal
          title="Activate holiday?"
          confirmLabel="Activate · go live"
          busy={busyId === confirmActivate.id}
          onCancel={() => setConfirmActivate(null)}
          onConfirm={() => applyStatus(confirmActivate, 'active')}
        >
          <p style={{ marginTop: 0 }}>
            <strong>{confirmActivate.name}</strong> will go live to users at{' '}
            <strong>{formatDiscountPercent(effectiveDiscount(confirmActivate.discount_percent, confirmActivate))} OFF</strong>,{' '}
            {formatDate(confirmActivate.start_date)} — {formatDate(confirmActivate.end_date)}.
          </p>
          {confirmActivate.message && <p>Message: {confirmActivate.message}</p>}
          <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            Broadcast {truthyFlag(confirmActivate.broadcast_enabled) ? 'on' : 'off'} · Notification{' '}
            {truthyFlag(confirmActivate.notification_enabled) ? 'on' : 'off'}. After activating, the
            calendar and live settings are refreshed and checked; you will see an error here if the
            backend does not propagate it to users.
          </p>
        </ConfirmModal>
      )}

      {deleting && (
        <ConfirmModal
          title="Delete holiday?"
          confirmLabel="Delete"
          danger
          busy={busyId === deleting.id}
          onCancel={() => setDeleting(null)}
          onConfirm={handleDelete}
        >
          Delete <strong>{deleting.name}</strong>? This removes the card from the database; the preset
          card will show again as not added.
        </ConfirmModal>
      )}

      {/* Add / edit modal */}
      {showModal && editing && (
        <div className="modal-overlay" onClick={() => !saving && setShowModal(false)}>
          <div
            className="modal"
            onClick={e => e.stopPropagation()}
            style={{ width: 'min(560px, 94vw)', maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div className="modal__header">
              <h2 className="modal__title">{editing.id ? '✏️ Edit Holiday' : '✨ Add Holiday'}</h2>
              <button className="modal__close" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveForm} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="form-label">Event / holiday name</label>
                <input
                  type="text" className="form-input" required
                  placeholder="e.g. Enkutatash Sale 🌼"
                  value={editing.name || ''}
                  onChange={e => setEditing({ ...editing, name: e.target.value })}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
              <div className="hb-form-grid">
                <div>
                  <label className="form-label">Discount % off customer price</label>
                  <input
                    type="number" className="form-input" min="0" max="100" required
                    value={editing.discount_percent ?? 15}
                    onChange={e => setEditing({ ...editing, discount_percent: parseInt(e.target.value, 10) || 0 })}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label className="form-label">Category</label>
                  <select
                    className="form-input"
                    value={editing.category || 'custom'}
                    onChange={e => setEditing({ ...editing, category: e.target.value as Holiday['category'] })}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  >
                    <option value="ethiopian">🇪🇹 Ethiopian holiday</option>
                    <option value="international">🌐 International holiday</option>
                    <option value="custom">⭐ Custom event</option>
                  </select>
                </div>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
                Real percent off the customer price, capped at profit so price never goes below cost.
                At Profit {formatDiscountPercent(profitPercent)}, max real discount is {formatDiscountPercent(maxDiscount)}.
                This holiday effective discount: {formatDiscountPercent(effectiveDiscount(Number(editing.discount_percent ?? 0)))} OFF.
                Example: cost 5 ETB, customer price {(5 * (1 + profitPercent / 100)).toFixed(2)} ETB, customer pays {Math.max(5, 5 * (1 + profitPercent / 100) * (1 - Number(editing.discount_percent ?? 0) / 100)).toFixed(2)} ETB.
              </div>
              <div className="hb-form-grid">
                <div>
                  <label className="form-label">Start date</label>
                  <input
                    type="date" className="form-input"
                    value={dateOnly(editing.start_date)}
                    onChange={e => setEditing({ ...editing, start_date: e.target.value })}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label className="form-label">End date</label>
                  <input
                    type="date" className="form-input"
                    value={dateOnly(editing.end_date)}
                    onChange={e => setEditing({ ...editing, end_date: e.target.value })}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
              </div>
              <div>
                <label className="form-label">Status</label>
                <select
                  className="form-input"
                  value={String(editing.status || 'inactive')}
                  onChange={e => setEditing({ ...editing, status: e.target.value })}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                >
                  <option value="inactive">Inactive</option>
                  <option value="active">Active now (live to users)</option>
                  <option value="scheduled">Scheduled</option>
                </select>
              </div>
              {String(editing.status) === 'scheduled' && (
                <div className="hb-form-grid">
                  <div>
                    <label className="form-label">Scheduled start</label>
                    <input
                      type="datetime-local" className="form-input"
                      value={String(editing.scheduled_start || '')}
                      onChange={e => setEditing({ ...editing, scheduled_start: e.target.value })}
                      style={{ width: '100%', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label className="form-label">Scheduled end</label>
                    <input
                      type="datetime-local" className="form-input"
                      value={String(editing.scheduled_end || '')}
                      onChange={e => setEditing({ ...editing, scheduled_end: e.target.value })}
                      style={{ width: '100%', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="form-label">Description</label>
                <textarea
                  className="form-input" rows={2}
                  placeholder="Optional notes about this holiday…"
                  value={editing.description || ''}
                  onChange={e => setEditing({ ...editing, description: e.target.value })}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label className="form-label">Message to users</label>
                <textarea
                  className="form-input" rows={3}
                  placeholder="e.g. 🎉 Enkutatash sale is live: 20% OFF all services!"
                  value={editing.message || ''}
                  onChange={e => setEditing({ ...editing, message: e.target.value })}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
              <ToggleRow
                label="Broadcast"
                hint="Send the message as a broadcast when this holiday activates"
                checked={truthyFlag(editing.broadcast_enabled)}
                onChange={v => setEditing({ ...editing, broadcast_enabled: v ? 1 : 0 })}
              />
              <ToggleRow
                label="Notification"
                hint="Show an in-app notification for this holiday"
                checked={truthyFlag(editing.notification_enabled)}
                onChange={v => setEditing({ ...editing, notification_enabled: v ? 1 : 0 })}
              />
              <ToggleRow
                label="Recurring every year"
                checked={truthyFlag(editing.is_recurring)}
                onChange={v => setEditing({ ...editing, is_recurring: v ? 1 : 0 })}
              />
              <div className="modal__footer">
                <button type="button" className="btn btn--secondary" onClick={() => setShowModal(false)} disabled={saving}>
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={saving || backendDown}>
                  {saving
                    ? 'Saving…'
                    : String(editing.status) === 'active'
                      ? 'Save & activate live'
                      : editing.id ? 'Save changes' : 'Create holiday'}
                </button>
              </div>
              {backendDown && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Backend unavailable: saving is disabled until it responds.
                </div>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
