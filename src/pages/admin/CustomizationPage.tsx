import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAdminServices, getDeposits, getOrders, getSettings, getUsers, updateSetting } from '../../adminApi';
import { useAdmin } from '../../AdminApp';
import {
  CUSTOM_BLOCK_TYPES, CONTROL_DEFS, DEFAULT_CUSTOMIZATION, FUNCTIONAL_BLOCKS, PAGE_IDS, PAGE_LABELS,
  HEADER_ICONS, SHAPE_KINDS, isCustomBlock, makeBlock, normalizeCustomization, shapeCssVars, transformVariantForMode, variantFromCore,
  DEFAULT_HISTORY_COLORS, historyColorCssVars,
  type AppCustomization, type HistoryColors, type LayoutBlock, type NewsMode, type PageId, type ShapeKind, type ThemeMode, type ThemePreference,
} from '../../customization';
import {
  DEFAULT_BRAND_PRIMARY, DEFAULT_BRAND_SECONDARY, applyBrandTheme, ensureContrast, isLightColor, mutedOn, normalizeHex, readableTextOn,
} from '../../brandTheme';
import {
  CUSTOMIZATION_TEMPLATES, HISTORY_TEMPLATE_GALLERY, SHAPE_TEMPLATES, applyCustomizationTemplate, type CustomizationTemplate,
} from '../../customizationTemplates';
import { CUSTOMER_TABS, HeaderIcon, PLATFORM_ICONS, TAB_ICONS as CUSTOMER_TAB_ICONS } from '../../customerIcons';
import '../../customerPreview.css';
import {
  CUSTOMIZATION_DRAFT_KEY, RESELLER_ID, RESELLER_INITIAL, RESELLER_NAME,
  scopedLocalGet, scopedLocalRemove, scopedLocalSet, serverResellerMismatch,
} from '../../reseller';

interface VariantDraft { c: AppCustomization; primary: string; secondary: string }
interface Draft extends VariantDraft {
  editingMode: ThemeMode;
  canonicalMode: ThemeMode;
  defaultMode: ThemePreference;
  variants: Record<ThemeMode, VariantDraft>;
}
function draftFromCustomization(c: AppCustomization, primary: string, secondary: string): Draft {
  const appearance = c.appearance!;
  const toVariant = (mode: ThemeMode): VariantDraft => {
    const v = appearance[mode];
    const { brandPrimaryColor, brandSecondaryColor, ...core } = v as any;
    return { c: normalizeCustomization(core), primary: brandPrimaryColor, secondary: brandSecondaryColor };
  };
  const variants = { dark: toVariant('dark'), light: toVariant('light') };
  // Legacy published theme is the one matching page bg; start editing there
  // with its real brand colors, other variant keeps its own.
  const legacyLight = isLightColor(c.layout.pageStyles.order.bg || '#080d19');
  const editingMode: ThemeMode = appearance.mode === 'dark' || appearance.mode === 'light'
    ? appearance.mode : legacyLight ? 'light' : 'dark';
  if (!c.appearance || !(c as any).__hasAppearance) {
    variants.dark.primary = variants.light.primary = primary;
    variants.dark.secondary = variants.light.secondary = secondary;
  }
  const current = variants[editingMode];
  return { c: structuredClone(current.c), primary: current.primary, secondary: current.secondary,
    editingMode, canonicalMode: appearance.canonicalMode || editingMode,
    defaultMode: appearance.mode, variants };
}
function forceThemeVisible(c: AppCustomization) {
  for (const b of c.layout.pages.more) if (b.type === 'theme') b.visible = true;
}
function forceDraftThemeVisible(d: Draft) {
  forceThemeVisible(d.c);
  forceThemeVisible(d.variants.dark.c);
  forceThemeVisible(d.variants.light.c);
}
function syncDraftVariant(d: Draft) {
  const core = structuredClone(d.c); delete core.appearance;
  d.variants[d.editingMode] = { c: core, primary: d.primary, secondary: d.secondary };
}
// One canonical base: editing structure/brand in either preview mode
// derives the other mode by surface contrast transform only.
function syncCanonicalDraft(d: Draft, edited = false) {
  if (edited) d.canonicalMode = d.editingMode;
  if (!d.canonicalMode) d.canonicalMode = d.editingMode;
  syncDraftVariant(d);
  const source = d.variants[d.canonicalMode];
  const other: ThemeMode = d.canonicalMode === 'dark' ? 'light' : 'dark';
  const derived = transformVariantForMode(source.c, d.canonicalMode, other, source.primary, source.secondary);
  const { brandPrimaryColor, brandSecondaryColor, ...core } = derived as any;
  d.variants[other] = { c: core, primary: brandPrimaryColor, secondary: brandSecondaryColor };
  d.variants[d.canonicalMode].primary = source.primary;
  d.variants[d.canonicalMode].secondary = source.secondary;
  if (d.editingMode === other) {
    d.c = structuredClone(core); d.primary = brandPrimaryColor; d.secondary = brandSecondaryColor;
  }
}
function draftSemantic(d: Draft): string {
  const copy = structuredClone(d); syncCanonicalDraft(copy);
  return JSON.stringify({ mode: copy.defaultMode, variants: copy.variants });
}
// Draft format v2 = one canonical base shared by Black/Light. Older
// drafts stored two divergent variants and restoring them variant by
// variant let an untouched Light default (circles, yellow) replace the
// admin's custom Black design (squares). Migration therefore rebuilds
// a full appearance payload and runs the same canonical normalization
// as published settings: the customised variant wins, the other mode
// is derived by surface contrast only, intentional edits in the core
// (last edited slot) are preserved.
const DRAFT_VERSION = 2;
function restoreDraft(parsed: any, initial: Draft): Draft | null {
  const saved = parsed?.draft;
  if (!saved?.c) return null;
  let draft: Draft;
  if (saved.variants?.dark?.c && saved.variants?.light?.c) {
    const core = structuredClone(saved.c); delete core.appearance;
    const payload = { ...core, appearance: {
      mode: ['system', 'dark', 'light'].includes(saved.defaultMode) ? saved.defaultMode : 'system',
      // Only v2 drafts carry a trustworthy canonical slot; for older
      // drafts canonicalMode was just the preview mode, so omit it and
      // let normalization pick the genuinely customised variant.
      ...(parsed.draftVersion >= DRAFT_VERSION && saved.canonicalMode
        ? { canonicalMode: saved.canonicalMode } : {}),
      dark: variantFromCore(saved.variants.dark.c,
        normalizeHex(saved.variants.dark.primary, initial.primary),
        normalizeHex(saved.variants.dark.secondary, initial.secondary)),
      light: variantFromCore(saved.variants.light.c,
        normalizeHex(saved.variants.light.primary, initial.primary),
        normalizeHex(saved.variants.light.secondary, initial.secondary)),
    } };
    draft = draftFromCustomization(normalizeCustomization(payload), initial.primary, initial.secondary);
  } else {
    draft = draftFromCustomization(normalizeCustomization(saved.c),
      normalizeHex(saved.primary, initial.primary),
      normalizeHex(saved.secondary, initial.secondary));
  }
  if (['system', 'dark', 'light'].includes(saved.defaultMode)) draft.defaultMode = saved.defaultMode;
  // Keep the preview mode the admin left, but its content is now the
  // canonical base transformed for that mode, never a stale default.
  if (saved.editingMode === 'dark' || saved.editingMode === 'light') {
    draft.editingMode = saved.editingMode;
    const v = draft.variants[draft.editingMode];
    draft.c = structuredClone(v.c); draft.primary = v.primary; draft.secondary = v.secondary;
  }
  forceDraftThemeVisible(draft);
  syncCanonicalDraft(draft);
  return draft;
}
function draftPublishPayload(d: Draft): AppCustomization {
  const copy = structuredClone(d); forceDraftThemeVisible(copy); syncCanonicalDraft(copy);
  const payloadVariant = (mode: ThemeMode) => variantFromCore(copy.variants[mode].c,
    copy.variants[mode].primary.toLowerCase(), copy.variants[mode].secondary.toLowerCase());
  const core = structuredClone(copy.variants[copy.canonicalMode || copy.editingMode].c); delete core.appearance;
  return { ...core, appearance: { mode: copy.defaultMode, canonicalMode: copy.canonicalMode || copy.editingMode,
    dark: payloadVariant('dark'), light: payloadVariant('light') } };
}
type Selection =
  | { kind: 'block'; page: PageId; id: string }
  | { kind: 'tab'; id: string }
  | { kind: 'social'; id: string }
  | { kind: 'element'; id: string }
  | null;

interface PreviewData {
  live: boolean; name: string; username: string; tgId: string; photoUrl: string;
  balance: number; inviteCode: string;
  orders: { id: string; name: string; status: string; charge: string; date: string;
    service?: string; link?: string; quantity?: number; start?: number; remains?: number; dateTime?: string }[];
  deposits: { amount: string; method: string; status: string; date: string }[];
  category: string; service: string;
}
const SAMPLE_PREVIEW: PreviewData = {
  live: false, name: 'Paxyo', username: 'Paxyo', tgId: '779060335', photoUrl: '',
  balance: 973.63, inviteCode: 'REF7BA874335',
  orders: [
    { id: '#79640041', name: '#6766 TikTok Video Views ×100', status: 'Cancelled', charge: '', date: '',
      service: '#6766 TikTok Video Views', link: 'https://tiktok.com/@example/video/123', quantity: 100, start: 0, remains: 100, dateTime: 'Dec 12, 2026, 08:24 PM' },
    { id: '#77132347', name: '#5060 TikTok Likes ×100', status: 'Processing', charge: '', date: '',
      service: '#5060 TikTok Likes', link: 'https://tiktok.com/@example', quantity: 100, start: 0, remains: 100, dateTime: 'Dec 12, 2026, 07:10 PM' },
  ],
  deposits: [{ amount: '500.00 ETB', method: 'Chapa', status: 'Completed', date: 'Today' }],
  category: 'Select a category', service: 'Select a service',
};

const SOCIAL_ICONS = ['top', 'youtube', 'tiktok', 'telegram', 'facebook', 'instagram', 'twitter', 'other'];
const TAB_ICONS = ['grid', 'clock', 'card', 'menu', 'star', 'wallet', 'gift', 'user'];
const FEATURE_LABELS: Record<string, string> = {
  verifyPhone: 'Verify phone banner', search: 'Search button', notifications: 'Notifications bell',
  categories: 'Social categories', topServices: 'Top services', historyFilters: 'History filters',
  deposit: 'Deposit feature', withdraw: 'Withdraw commission', support: 'Support / Contact Us',
  holidayPromo: 'Holiday / promo discount',
};

const NEWS_TYPE_CHOICES: { mode: NewsMode; name: string; hint: string }[] = [
  { mode: 'scrolling', name: 'Scrolling ticker', hint: 'Text moves sideways, loop' },
  { mode: 'static', name: 'Static banner', hint: 'Full text stays, wraps' },
  { mode: 'fade', name: 'Fade / slide', hint: 'Gently fades in and out' },
  { mode: 'typewriter', name: 'Typewriter', hint: 'Types letter by letter' },
  { mode: 'pulse', name: 'Pulse', hint: 'Soft blink, still readable' },
  { mode: 'card', name: 'Announcement card', hint: 'Big card, label on top' },
  { mode: 'minimal', name: 'Minimal text', hint: 'Text only, no card/badge' },
  { mode: 'disabled', name: 'Disable / off', hint: 'Hide normal message' },
];
function NewsTypeChooser({ value, onChange }: { value: NewsMode; onChange: (m: NewsMode) => void }) {
  return (
    <div>
      <div className="cz-news-types" role="radiogroup" aria-label="NEWS display type">
        {NEWS_TYPE_CHOICES.map(t => (
          <button key={t.mode} type="button" role="radio" aria-checked={value === t.mode}
            className={`cz-news-type${value === t.mode ? ' cz-news-type--active' : ''}${t.mode === 'disabled' ? ' cz-news-type--disabled' : ''}`}
            onClick={() => onChange(t.mode)}>
            <b>{value === t.mode ? '✓ ' : ''}{t.name}</b><small>{t.hint}</small>
          </button>
        ))}
      </div>
      <p className="cz-hint">Disabled hides the normal message. An active holiday still shows as a static SALE banner so customers see the discount.</p>
    </div>
  );
}

const BRAND_PRESETS = [
  { name: 'Primora Gold', primary: '#ffd700', secondary: '#00f5d4' },
  { name: 'Ocean', primary: '#38bdf8', secondary: '#2dd4bf' },
  { name: 'Emerald', primary: '#22c55e', secondary: '#facc15' },
  { name: 'Sunset Orange', primary: '#f97316', secondary: '#facc15' },
  { name: 'Crimson', primary: '#ef4444', secondary: '#f59e0b' },
  { name: 'Mono Silver', primary: '#e5e7eb', secondary: '#94a3b8' },
];
const GLYPHS: Record<string, string> = {
  top: '★', youtube: '▶', tiktok: '♪', telegram: '✈', facebook: 'f', instagram: '◎',
  twitter: '𝕏', other: '•••', grid: '▦', clock: '◷', card: '▭', menu: '☰', star: '★',
  wallet: '▣', gift: '🎁', user: '👤', plus: '+', none: '',
};
const CARD_TYPES = new Set([
  'verify', 'category', 'service', 'orderForm', 'topServices', 'filters', 'search', 'orders',
  'balance', 'amount', 'methods', 'depositStatus', 'depositHistory', 'userId', 'invite',
  'referralEarnings', 'promote', 'contact', 'terms', 'withdraw', 'settings', 'theme',
  'language', 'logout', 'banner',
]);

function move<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const next = [...list];
  const target = index + dir;
  if (target < 0 || target >= next.length) return list;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Keep legacy switches and layout blocks in sync, whichever side changed. */
function syncLegacy(prev: AppCustomization, next: AppCustomization) {
  const block = (c: AppCustomization, page: PageId, type: string) =>
    c.layout.pages[page].find(b => b.type === type);
  const pairs: {
    page: PageId; type: string;
    get: (c: AppCustomization) => boolean; set: (c: AppCustomization, v: boolean) => void;
  }[] = [
    { page: 'order', type: 'news', get: c => c.news.mode !== 'disabled', set: (c, v) => { c.news.mode = v ? (c.news.mode === 'disabled' ? 'scrolling' : c.news.mode) : 'disabled'; } },
    { page: 'order', type: 'verify', get: c => !!c.features.verifyPhone, set: (c, v) => { c.features.verifyPhone = v; } },
    { page: 'order', type: 'socials', get: c => !!c.features.categories, set: (c, v) => { c.features.categories = v; } },
    { page: 'order', type: 'topServices', get: c => !!c.features.topServices, set: (c, v) => { c.features.topServices = v; } },
    { page: 'history', type: 'filters', get: c => !!c.features.historyFilters, set: (c, v) => { c.features.historyFilters = v; } },
    { page: 'more', type: 'invite', get: c => !!c.invite.enabled, set: (c, v) => { c.invite.enabled = v; } },
    { page: 'more', type: 'withdraw', get: c => !!c.features.withdraw, set: (c, v) => { c.features.withdraw = v; } },
    { page: 'more', type: 'contact', get: c => !!c.features.support, set: (c, v) => { c.features.support = v; } },
  ];
  for (const p of pairs) {
    const prevBlock = block(prev, p.page, p.type);
    const nextBlock = block(next, p.page, p.type);
    if (!nextBlock) continue;
    if (p.get(prev) !== p.get(next)) nextBlock.visible = p.get(next);
    else if (prevBlock && prevBlock.visible !== nextBlock.visible) p.set(next, nextBlock.visible);
  }
  // Labels: NEWS block <-> news.label, Invite block <-> invite.label
  const labelPairs = [
    { page: 'order' as PageId, type: 'news', get: (c: AppCustomization) => c.news.label, set: (c: AppCustomization, v: string) => { c.news.label = v.slice(0, 16); } },
    { page: 'more' as PageId, type: 'invite', get: (c: AppCustomization) => c.invite.label, set: (c: AppCustomization, v: string) => { c.invite.label = v.slice(0, 40); } },
  ];
  for (const p of labelPairs) {
    const prevBlock = block(prev, p.page, p.type);
    const nextBlock = block(next, p.page, p.type);
    if (!nextBlock || !prevBlock) continue;
    if (p.get(prev) !== p.get(next)) nextBlock.label = p.get(next);
    else if (prevBlock.label !== nextBlock.label) p.set(next, nextBlock.label);
  }
}

export function CustomizationPage() {
  const { showToast } = useAdmin();
  const [live, setLive] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState<PageId>('order');
  const [builderTab, setBuilderTab] = useState<'theme' | 'shape' | 'history'>('theme');
  const [selection, setSelection] = useState<Selection>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [showDisabled, setShowDisabled] = useState(false);
  const [past, setPast] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);
  const [mismatch, setMismatch] = useState<string | null>(null);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [readyToPublish, setReadyToPublish] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'publish' | 'discard' | 'reset' | null>(null);
  const [appliedTemplate, setAppliedTemplate] = useState('');
  const [preview, setPreview] = useState<PreviewData>(SAMPLE_PREVIEW);
  const liveRef = useRef<Draft | null>(null);
  const dragRef = useRef<{ page: PageId; id: string } | null>(null);
  const lastPush = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  const load = useCallback(async () => {
    setLoading(true); setLoadError('');
    try {
      const s = await getSettings();
      const normalized = normalizeCustomization(s.customization);
      (normalized as any).__hasAppearance = !!s.customization?.appearance;
      const initial: Draft = draftFromCustomization(normalized,
        normalizeHex(s.brand_primary_color, DEFAULT_BRAND_PRIMARY),
        normalizeHex(s.brand_secondary_color, DEFAULT_BRAND_SECONDARY));
      // Simulation mirrors the customer app as the admin's own bot user.
      // Telegram identity selects exactly that user; other customers' rows
      // are filtered out, and missing fields keep clearly-labelled samples.
      try {
        const tgUser = (window as any).Telegram?.WebApp?.initDataUnsafe?.user;
        const tgId = tgUser?.id ? String(tgUser.id) : '';
        const [usersRes, ordersRes, depositsRes, servicesRes] = await Promise.allSettled([
          tgId ? getUsers(1, tgId) : Promise.reject(new Error('no telegram user')),
          tgId ? getOrders(1, tgId) : Promise.reject(new Error('no telegram user')),
          tgId ? getDeposits(1, tgId) : Promise.reject(new Error('no telegram user')),
          getAdminServices(),
        ]);
        const own = usersRes.status === 'fulfilled'
          ? usersRes.value.users.find(u => String(u.tg_id) === tgId) : undefined;
        const ownOrders = ordersRes.status === 'fulfilled'
          ? ordersRes.value.orders.filter(o => String(o.user_id) === tgId).slice(0, 4) : [];
        const ownDeposits = depositsRes.status === 'fulfilled'
          ? depositsRes.value.deposits.filter(d => String(d.user_id) === tgId).slice(0, 4) : [];
        const services = servicesRes.status === 'fulfilled' ? servicesRes.value : [];
        if (tgId || services.length) {
          setPreview({
            live: !!own,
            name: own?.first_name || tgUser?.first_name || SAMPLE_PREVIEW.name,
            username: own?.username || tgUser?.username || SAMPLE_PREVIEW.username,
            tgId: tgId || SAMPLE_PREVIEW.tgId,
            photoUrl: own?.photo_url || tgUser?.photo_url || '',
            balance: own ? Number(own.balance) : SAMPLE_PREVIEW.balance,
            inviteCode: (own as any)?.referral_code || (own as any)?.invite_code || SAMPLE_PREVIEW.inviteCode,
            orders: ownOrders.length ? ownOrders.map(o => ({
              id: `#${o.provider_order_id || o.id}`,
              name: `#${o.service_id} ${o.target_link || 'Service'} ×${o.quantity}`,
              status: o.status, charge: o.charge != null ? `${Number(o.charge).toFixed(2)} ETB` : '',
              date: o.created_at ? new Date(o.created_at).toLocaleDateString() : '',
              service: `#${o.service_id} Service`, link: o.target_link || '',
              quantity: Number(o.quantity || 0), start: Number(o.start_count || 0), remains: Number(o.remains || 0),
              dateTime: o.created_at ? new Date(o.created_at).toLocaleString('en-US', {
                month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
              }) : '-',
            })) : SAMPLE_PREVIEW.orders,
            deposits: ownDeposits.length ? ownDeposits.map(d => ({
              amount: `${Number(d.amount).toFixed(2)} ETB`, method: 'Chapa',
              status: d.status, date: d.created_at ? new Date(d.created_at).toLocaleDateString() : '',
            })) : SAMPLE_PREVIEW.deposits,
            category: services[0]?.category || SAMPLE_PREVIEW.category,
            service: services[0] ? `#${services[0].service} ${services[0].name}` : SAMPLE_PREVIEW.service,
          });
        }
      } catch { /* sample preview remains */ }
      setMismatch(serverResellerMismatch(s.reseller_id));
      liveRef.current = initial;
      setLive(initial);
      // Restore this reseller's unsaved local draft, if one was left behind.
      // The draft key is scoped per reseller, so another reseller's build on
      // the same origin never sees it. Live settings stay untouched.
      let restored: Draft | null = null;
      try {
        const raw = scopedLocalGet(CUSTOMIZATION_DRAFT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.resellerId === RESELLER_ID && parsed?.draft?.c) {
            const candidate = restoreDraft(parsed, initial);
            // A stale draft that canonicalises back to the live design
            // is dropped instead of reverting the builder to defaults.
            if (candidate && draftSemantic(candidate) !== draftSemantic(initial)) restored = candidate;
            else scopedLocalRemove(CUSTOMIZATION_DRAFT_KEY);
          }
        }
      } catch { scopedLocalRemove(CUSTOMIZATION_DRAFT_KEY); }
      setDraft(restored ?? structuredClone(initial));
      setRestoredDraft(!!restored);
      setAppliedTemplate('');
      setPast([]); setFuture([]); setSelection(null);
      applyBrandTheme(initial.primary, initial.secondary);
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load customization');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Draft brand colors preview the whole admin chrome; restore saved on exit.
  useEffect(() => {
    if (draft) applyBrandTheme(draft.primary, draft.secondary, false);
  }, [draft?.primary, draft?.secondary]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    const saved = liveRef.current;
    if (saved) applyBrandTheme(saved.primary, saved.secondary);
  }, []);

  // Keyboard-safe visible height: when the phone keyboard opens, the
  // preview shrinks and the editor sheet stays above the keyboard
  // instead of the edited block disappearing under it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => document.documentElement.style.setProperty('--cz-vvh', `${Math.round(vv.height)}px`);
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      document.documentElement.style.removeProperty('--cz-vvh');
    };
  }, []);

  // Autosave the unsaved draft under this reseller's scoped key only.
  // Publishing or discarding makes draft == live, which clears the key.
  useEffect(() => {
    if (!draft || !live) return;
    if (draftSemantic(draft) === draftSemantic(live)) {
      scopedLocalRemove(CUSTOMIZATION_DRAFT_KEY);
    } else {
      scopedLocalSet(CUSTOMIZATION_DRAFT_KEY, JSON.stringify({
        resellerId: RESELLER_ID, draftVersion: DRAFT_VERSION, draft, savedAt: new Date().toISOString(),
      }));
    }
  }, [draft, live]);

  const unsaved = useMemo(
    () => !!draft && !!live && draftSemantic(draft) !== draftSemantic(live),
    [draft, live],
  );

  const apply = useCallback((mutate: (d: Draft) => void, coalesceKey = '', canonicalSync = true) => {
    setReadyToPublish(false);
    setDraft(prev => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      mutate(next);
      forceDraftThemeVisible(next);
      syncLegacy(prev.c, next.c);
      if (canonicalSync) syncCanonicalDraft(next, true); else syncDraftVariant(next);
      const now = Date.now();
      const coalesce = coalesceKey && lastPush.current.key === coalesceKey && now - lastPush.current.at < 900;
      if (!coalesce) {
        setPast(p => [...p.slice(-99), JSON.stringify(prev)]);
        setFuture([]);
      }
      lastPush.current = { key: coalesceKey, at: now };
      return next;
    });
  }, []);

  const undo = () => {
    if (!draft || !past.length) return;
    setReadyToPublish(false);
    setFuture(f => [JSON.stringify(draft), ...f]);
    setDraft(JSON.parse(past[past.length - 1]));
    setPast(past.slice(0, -1));
  };
  const redo = () => {
    if (!draft || !future.length) return;
    setReadyToPublish(false);
    setPast(p => [...p, JSON.stringify(draft)]);
    setDraft(JSON.parse(future[0]));
    setFuture(future.slice(1));
  };

  if (loading) return <div className="loading-center"><div className="spinner" /></div>;
  if (!draft || !live) {
    return (
      <div className="settings-card" style={{ maxWidth: 520 }}>
        <h3 className="settings-card__title">Customization</h3>
        <p style={{ color: '#f87171', fontSize: 13, marginBottom: 14 }}>{loadError || 'Failed to load customization'}</p>
        <button type="button" className="btn btn--primary" onClick={load}>Retry</button>
      </div>
    );
  }

  const c = draft.c;
  const blocks = c.layout.pages[page];
  const pageStyle = c.layout.pageStyles[page];
  const selectedBlock = selection?.kind === 'block'
    ? c.layout.pages[selection.page].find(b => b.id === selection.id) : undefined;
  const selectedTab = selection?.kind === 'tab' ? c.tabs.find(t => t.id === selection.id) : undefined;
  const selectedSocial = selection?.kind === 'social' ? c.socials.find(s => s.id === selection.id) : undefined;
  const missingFunctional = FUNCTIONAL_BLOCKS[page].filter(f => !blocks.some(b => b.type === f.type));
  const depositTab = c.tabs.find(t => t.id === 'deposit');
  const depositWarning = (!c.features.deposit || depositTab?.visible === false)
    && !(c.profileButton.visible && c.profileButton.action === 'deposit');
  const hiddenOrderPickers = ['category', 'service'].filter(type =>
    !c.layout.pages.order.some(b => b.type === type && b.visible));

  const patchBlock = (id: string, fn: (b: LayoutBlock) => void, key = '') =>
    apply(d => { const b = d.c.layout.pages[page].find(x => x.id === id); if (b) fn(b); }, key);
  const reorderBlock = (fromId: string, toId: string, recordHistory: boolean) => {
    if (fromId === toId) return;
    const mutate = (d: Draft) => {
      const list = d.c.layout.pages[page];
      const from = list.findIndex(b => b.id === fromId);
      const to = list.findIndex(b => b.id === toId);
      if (from < 0 || to < 0) return;
      const [item] = list.splice(from, 1);
      list.splice(to, 0, item);
      if (page === 'order') d.c.layout.orderCustomized = true;
    };
    if (recordHistory) apply(mutate);
    else setDraft(prev => { if (!prev) return prev; const n = structuredClone(prev); mutate(n); return n; });
  };

  const publish = async () => {
    if (mismatch) {
      setError(`Backend reseller scope is "${mismatch}" but this admin build is "${RESELLER_ID}". `
        + 'Publish is blocked until VITE_RESELLER_ID and the backend RESELLER_ID match, '
        + 'so one reseller cannot publish into another reseller scope.');
      return false;
    }
    const urls = [
      ...c.socials.map(s => s.target),
      c.profileButton.action === 'url' ? c.profileButton.url : '',
      ...PAGE_IDS.flatMap(p => c.layout.pages[p].map(b => b.url)),
      ...PAGE_IDS.flatMap(p => c.layout.pages[p].map(b => b.imageUrl || '')),
      c.profileButton.imageUrl || '',
      ...Object.values(c.controls || {}).map(x => x.imageUrl),
    ].filter(Boolean);
    if (urls.some(u => !(/^https:\/\/[^\s<>"']+$/i.test(u) || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(u)))) {
      setError('Links and photos must start with https:// (uploaded photos are saved automatically)'); return false;
    }
    if (c.profileButton.action === 'url' && !c.profileButton.url) {
      setError('Enter the custom profile button link, or choose another button action.'); return false;
    }
    const allColors = [
      draft.primary, draft.secondary, ...Object.values(c.historyColors || {}),
      ...c.tabs.flatMap(t => [t.textColor, t.bgColor, t.activeColor, t.iconColor]),
      ...c.socials.flatMap(x => [x.textColor, x.iconColor, x.bgColor]),
      ...Object.values(c.controls || {}).flatMap(x => [x.textColor, x.bgColor, x.borderColor]),
      ...Object.values(c.depositPresetStyle || {}).filter(x => typeof x === 'string'),
      ...PAGE_IDS.flatMap(p => [
        c.layout.pageStyles[p].bg, c.layout.pageStyles[p].text,
        ...c.layout.pages[p].flatMap(b => Object.values(b.colors)),
      ]),
    ].filter(Boolean);
    if (allColors.some(v => !/^#[0-9a-f]{6}$/i.test(v))) {
      setError('Colors must be hex colors like #2481cc, or empty to inherit.'); return false;
    }
    setError(''); setPublishing(true);
    const snapshot = structuredClone(draft);
    try {
      await updateSetting('app_customization', JSON.stringify(draftPublishPayload(snapshot)));
      setLive(prev => { const n = prev ? { ...prev, c: snapshot.c } : prev; liveRef.current = n; return n; });
      await updateSetting('brand_primary_color', snapshot.primary.toLowerCase());
      setLive(prev => { const n = prev ? { ...prev, primary: snapshot.primary } : prev; liveRef.current = n; return n; });
      await updateSetting('brand_secondary_color', snapshot.secondary.toLowerCase());
      liveRef.current = snapshot; setLive(snapshot);
      scopedLocalRemove(CUSTOMIZATION_DRAFT_KEY);
      setRestoredDraft(false);
      applyBrandTheme(snapshot.primary, snapshot.secondary);
      setReadyToPublish(false);
      showToast('success', `✓ Published for ${RESELLER_NAME} (${RESELLER_ID})`);
      return true;
    } catch (err: any) {
      setError(err?.message || 'Publish failed. Unsaved changes are still in the builder.');
      showToast('error', 'Publish failed');
      return false;
    } finally { setPublishing(false); }
  };

  const discard = () => {
    setDraft(structuredClone(live)); setPast([]); setFuture([]); setError('');
    setRestoredDraft(false); setAppliedTemplate(''); setReadyToPublish(false); setConfirmAction(null); setSelection(null);
    scopedLocalRemove(CUSTOMIZATION_DRAFT_KEY);
    applyBrandTheme(live.primary, live.secondary, false);
    showToast('info', 'Draft discarded. Live customization restored.');
  };
  // Reset = back to the standard users app design (same default as the
  // main users app: blue, white/black, all socials, NEWS and Add Funds
  // on, Original Panel history), in the
  // builder draft only. Nothing goes live until Confirm Publish;
  // Discard (or Undo) brings the live design back before publishing.
  const resetDefaults = () => {
    setAppliedTemplate('');
    setSelection(null);
    setConfirmAction(null);
    apply(d => {
      const fresh = draftFromCustomization(
        normalizeCustomization(structuredClone(DEFAULT_CUSTOMIZATION)),
        DEFAULT_BRAND_PRIMARY, DEFAULT_BRAND_SECONDARY);
      d.variants = fresh.variants;
      d.canonicalMode = fresh.canonicalMode;
      d.defaultMode = 'system';
      const current = fresh.variants[d.editingMode];
      d.c = structuredClone(current.c);
      d.primary = current.primary; d.secondary = current.secondary;
    });
    showToast('info', 'Reset to standard users design in the builder. Not live yet: Publish to save, Discard to go back.');
  };
  // Templates change the draft only (undoable, autosaved locally per
  // reseller). They carry no profit/discount/balance fields at all.
  const switchMode = (mode: ThemeMode) => {
    if (!draft || draft.editingMode === mode) return;
    apply(d => {
      syncDraftVariant(d);
      d.editingMode = mode;
      const v = d.variants[mode];
      d.c = structuredClone(v.c); d.primary = v.primary; d.secondary = v.secondary;
    }, '', false);
    setSelection(null); setAppliedTemplate('');
  };
  const applyTemplate = (template: CustomizationTemplate) => {
    apply(d => {
      const result = applyCustomizationTemplate(d.c, template);
      const derived = transformVariantForMode(result.c, template.mode, d.editingMode,
        result.primary, result.secondary);
      const { brandPrimaryColor, brandSecondaryColor, ...core } = derived as any;
      d.c = core; d.primary = brandPrimaryColor; d.secondary = brandSecondaryColor;
    });
    setAppliedTemplate(template.name);
    setSelection(null);
    showToast('info', `${template.name} applied as the shared base for Light and Black. Publish to save.`);
  };

  // Changed-section summary for the sticky bar + confirm dialog.
  const changedSections: string[] = [];
  if (draft.defaultMode !== live.defaultMode) changedSections.push('Default theme mode');
  {
    const a = live.variants.dark; const b = draft.variants.dark;
    if (a.primary !== b.primary || a.secondary !== b.secondary) changedSections.push('Brand colors (both modes)');
    const section = (name: string, x: unknown, y: unknown) => {
      if (JSON.stringify(x) !== JSON.stringify(y)) changedSections.push(`${name} (both modes)`);
    };
    section('Layout blocks', a.c.layout.pages, b.c.layout.pages);
    section('Page styles', a.c.layout.pageStyles, b.c.layout.pageStyles);
    section('Social buttons', a.c.socials, b.c.socials);
    section('Bottom tabs', a.c.tabs, b.c.tabs);
    section('NEWS ticker', a.c.news, b.c.news);
    section('Header / profile', [a.c.header, a.c.profileButton], [b.c.header, b.c.profileButton]);
    section('Invite + features', [a.c.invite, a.c.features], [b.c.invite, b.c.features]);
    section('Shapes', a.c.shapes, b.c.shapes);
    section('History template', a.c.historyTemplate, b.c.historyTemplate);
    section('History colors', a.c.historyColors, b.c.historyColors);
    section('Buttons', a.c.controls, b.c.controls);
    section('Deposit amount presets', [a.c.depositPresets, a.c.depositPresetStyle], [b.c.depositPresets, b.c.depositPresetStyle]);
  }
  const changeCount = changedSections.length;
  const disabledCount = collectDisabledItems(c).length;

  // Done = finish editing this element, save the draft on this device,
  // and show it is ready. Nothing goes live until Confirm Publish.
  const done = () => {
    setSelection(null);
    if (unsaved) {
      scopedLocalSet(CUSTOMIZATION_DRAFT_KEY, JSON.stringify({
        resellerId: RESELLER_ID, draftVersion: DRAFT_VERSION, draft, savedAt: new Date().toISOString(),
      }));
      setReadyToPublish(true);
      showToast('success', 'Done — draft saved on this device. Ready to Publish.');
    } else {
      showToast('info', 'Done — no unsaved changes. This is already live.');
    }
  };
  const confirmPublish = async () => {
    if (await publish()) setConfirmAction(null);
  };

  // Shared by the phone simulation and the editor sheet below it, so
  // sliders in the sheet update the preview above in real time.
  const simActions: InlineActions = {
    apply,
    patchBlock: (id, fn, key) => patchBlock(id, fn, key),
    patchTab: (id, fn, key) => apply(d => { const t = d.c.tabs.find(x => x.id === id); if (t) fn(t); }, key),
    patchSocial: (id, fn, key) => apply(d => { const x = d.c.socials.find(y => y.id === id); if (x) fn(x); }, key),
    onMoveBlock: (id, dir) => apply(d => {
      const list = d.c.layout.pages[page];
      d.c.layout.pages[page] = move(list, list.findIndex(b => b.id === id), dir);
      if (page === 'order') d.c.layout.orderCustomized = true;
    }),
    onDuplicateBlock: id => {
      const src = blocks.find(b => b.id === id); if (!src) return;
      const copy = structuredClone(src);
      copy.id = `${src.type}-${Math.random().toString(36).slice(2, 9)}`;
      copy.label = `${src.label} copy`;
      apply(d => {
        const list = d.c.layout.pages[page];
        list.splice(list.findIndex(b => b.id === id) + 1, 0, copy);
      });
      setSelection({ kind: 'block', page, id: copy.id });
    },
    onRemoveBlock: id => {
      apply(d => {
        const b = d.c.layout.pages[page].find(x => x.id === id);
        if (!b) return;
        if (b.type === 'theme') b.visible = true;
        else if (isCustomBlock(b.type)) d.c.layout.pages[page] = d.c.layout.pages[page].filter(x => x.id !== id);
        else b.visible = false;
      });
      setSelection(null);
    },
    onAddBlock: (type, label) => {
      const b = makeBlock(page, type, label);
      apply(d => { d.c.layout.pages[page].push(b); });
      setSelection({ kind: 'block', page, id: b.id });
    },
    onSelectElement: id => setSelection({ kind: 'element', id }),
  };

  return (
    <div className={`cz${selection ? ' cz--editing' : ''}`}>
      {/* Toolbar */}
      <div className="cz-toolbar">
        <div>
          <h2 className="cz-title">Customization Builder</h2>
          <div className="cz-subtitle">
            {RESELLER_NAME} · reseller {RESELLER_ID}. Design the customer Mini App for this
            reseller only. Nothing changes for customers until you Publish, and Publish saves
            to this reseller backend scope.
          </div>
        </div>
        <div className="cz-toolbar__actions">
          <span className={`cz-badge ${unsaved ? 'cz-badge--unsaved' : 'cz-badge--live'}`}>
            {unsaved ? `● ${changeCount} unsaved change${changeCount === 1 ? '' : 's'}` : '✓ Live'}
          </span>
          <button type="button" className="btn btn--secondary btn--sm" disabled={!past.length} onClick={undo} title="Undo">↩ Undo</button>
          <button type="button" className="btn btn--secondary btn--sm" disabled={!future.length} onClick={redo} title="Redo">↪ Redo</button>
          <button type="button" className="btn btn--secondary btn--sm cz-reset-btn" onClick={() => setConfirmAction('reset')} title="Back to the standard users design (draft only, Publish to save)">↺ Reset</button>
          <button type="button" className={`btn btn--secondary btn--sm cz-disabled-btn${showDisabled ? ' cz-disabled-btn--open' : ''}`}
            aria-expanded={showDisabled} aria-controls="cz-disabled-drawer"
            onClick={() => setShowDisabled(v => !v)}
            title="Disabled features, blocks, socials, tabs and header elements. Enable any of them here, then Publish.">
            🚫 Disabled <span className="cz-disabled-count" aria-label={`${disabledCount} disabled`}>{disabledCount}</span>
          </button>
          <button type="button" className="btn btn--primary" disabled={!unsaved || publishing} onClick={() => setConfirmAction('publish')}>
            {publishing ? 'Publishing…' : 'Publish'}
          </button>
        </div>
      </div>
      {error && <div className="cz-error">{error}</div>}
      {hiddenOrderPickers.length > 0 && (
        <div className="cz-warning">
          Warning: {hiddenOrderPickers.join(' and ')} picker hidden. Customers can still start from a social platform, but cannot change that selection from the Order page until you restore it from the + library.
        </div>
      )}
      {depositWarning && (
        <div className="cz-warning">
          Warning: Deposit is hidden and the profile button does not open Deposit, so customers may have no way to add funds.
        </div>
      )}
      {mismatch && (
        <div className="cz-warning">
          Backend reports reseller scope “{mismatch}” but this admin build is “{RESELLER_ID}”.
          The backend scope is authoritative for writes, so Publish is blocked until
          VITE_RESELLER_ID and the backend RESELLER_ID match.
        </div>
      )}
      {restoredDraft && unsaved && (
        <div className="cz-warning">
          Restored an unsaved {RESELLER_NAME} draft saved on this device. It is not live.
          Publish to save it for reseller {RESELLER_ID}, or Discard draft to throw it away.
        </div>
      )}

      {showDisabled && (
        <section id="cz-disabled-drawer" className="cz-disabled-drawer" aria-label="Disabled list">
          <div className="cz-disabled-drawer__head">
            <strong>🚫 Disabled ({disabledCount})</strong>
            <span>Enable anything here, then Publish. Preview stays below.</span>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => setShowDisabled(false)}>Close</button>
          </div>
          <DisabledPanel draft={draft} apply={apply}
            onOpen={(p, sel) => { if (p) setPage(p); setSelection(sel); setShowDisabled(false); }} />
        </section>
      )}

      <div className="cz-builder">
        <div className="cz-preview-sticky">
        {/* Center: phone simulation */}
        <section className={`cz-stage${selection ? ' cz-stage--editing' : ''}`}>
          <div className="cz-pageswitch" role="tablist" aria-label="Simulation page">
            {PAGE_IDS.map(p => (
              <button key={p} type="button" role="tab" aria-selected={page === p}
                className={page === p ? 'cz-pageswitch--active' : ''}
                onClick={() => { setPage(p); setSelection(null); }}>
                {PAGE_LABELS[p]} simulation
              </button>
            ))}
          </div>
          <PhoneSimulation
            draft={draft} preview={preview} page={page} showHidden={showHidden} selection={selection}
            missingFunctional={missingFunctional}
            onSelectBlock={id => setSelection({ kind: 'block', page, id })}
            onSelectTab={id => { setPage(id as PageId); setSelection({ kind: 'tab', id }); }}
            onSelectSocial={id => setSelection({ kind: 'social', id })}
            onSelectElement={id => setSelection({ kind: 'element', id })}
            onClearSelection={() => setSelection(null)}
            onDragStart={id => {
              dragRef.current = { page, id };
              setPast(p => [...p.slice(-99), JSON.stringify(draft)]); setFuture([]);
            }}
            onDragOver={id => { if (dragRef.current) reorderBlock(dragRef.current.id, id, false); }}
            onDragEnd={() => { dragRef.current = null; }}
            {...simActions}
          />
          {/* Editor sheet sits BELOW the phone in normal flow, never over
              it: the edited block stays visible in the preview above
              while sliders/inputs change it live. */}
          <InlineToolbar draft={draft} page={page} selection={selection} actions={simActions}
            onClose={() => setSelection(null)} />
          <p className="cz-hint cz-stage__hint" style={{ textAlign: 'center' }}>
{preview.live
              ? `Live preview as ${preview.name} — your own bot account data. Edit directly inside the phone, Publish saves for this reseller.`
              : 'Sample preview (your bot account data loads inside Telegram). Edit directly inside the phone, Publish saves for this reseller.'}
          </p>
        </section>

        </div>
        <div className="cz-controls">
          <div className="cz-builder-tabs" role="tablist" aria-label="Customization builder">
            {([['theme', 'Theme'], ['shape', 'Shape template'], ['history', 'History']] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={builderTab === id}
                className={builderTab === id ? 'cz-builder-tab cz-builder-tab--active' : 'cz-builder-tab'}
                onClick={() => { setBuilderTab(id); if (id === 'shape') setPage('order'); if (id === 'history') { setPage('history'); setSelection(null); } }}>
                {label}
              </button>
            ))}
          </div>
          {builderTab === 'theme' && (<>
      <section className="cz-templates" aria-label="Dark and light themes">
        <div className="cz-templates__head">
          <h3>Black / Light night mode</h3>
          <p>One shared design for both. Preview either mode here; layout, shapes, socials and ticker stay the same, only surface contrast changes.
            Default Auto follows Telegram: black Telegram uses Black, white Telegram uses Light. Customers can override in More.</p>
        </div>
        <div className="cz-actions" role="tablist" aria-label="Editing theme">
          {(['dark', 'light'] as ThemeMode[]).map(mode => (
            <button key={mode} type="button" role="tab" aria-selected={draft.editingMode === mode}
              className={`btn btn--sm ${draft.editingMode === mode ? 'btn--primary' : 'btn--secondary'}`}
              onClick={() => switchMode(mode)}>
              {mode === 'dark' ? '🌙 Black preview' : '☀️ Light preview'}{draft.editingMode === mode ? ' · editing' : ''}
            </button>
          ))}
          <label className="cz-field cz-field--grow">
            <span>Default for customers</span>
            <select className="form-input" value={draft.defaultMode}
              onChange={e => apply(d => { d.defaultMode = e.target.value as ThemePreference; }, '', false)}>
              <option value="system">Auto · Telegram theme (default)</option>
              <option value="dark">Always black</option>
              <option value="light">Always light</option>
            </select>
          </label>
        </div>
      </section>

      {/* Templates */}
      <section className="cz-templates" aria-label="Customization templates">
        <div className="cz-templates__head">
          <h3>Templates for {RESELLER_NAME} · shared Light + Black base</h3>
          <p>
            Pick a starting style. Applying a template changes only this unsaved draft
            (Undo works, links and your text are kept). It never changes profit %,
            discount % or balance. Publish saves the result for reseller {RESELLER_ID} only.
            {appliedTemplate ? ` Last applied: ${appliedTemplate}.` : ''}
          </p>
        </div>
        <div className="cz-templates__grid">
          {CUSTOMIZATION_TEMPLATES.map(template => (
            <article key={template.id} className="cz-template"
              style={{ background: template.pageBg, color: template.pageText, borderColor: template.border }}>
              <div className="cz-template__swatches" aria-hidden="true">
                <span style={{ background: template.primary }} />
                <span style={{ background: template.secondary }} />
                <span style={{ background: template.cardBg, border: `1px solid ${template.border}` }} />
                <span style={{ background: template.tab.bg, border: `1px solid ${template.border}` }} />
              </div>
              <h4>{template.name}</h4>
              <p>{template.description}</p>
              <small>
                NEWS {template.news.mode} · shape {template.shapes?.social || 'circle'} · History {template.historyTemplate || 'table'} · radius {template.radius}px
                {' '}· profile {template.profileButton.visible ? template.profileButton.label : 'hidden'}
              </small>
              <button type="button" className="btn btn--primary btn--sm"
                onClick={() => applyTemplate(template)}>
                Apply shared base
              </button>
            </article>
          ))}
        </div>
      </section>


          </>)}
          {builderTab === 'shape' && (
      <section className="cz-templates" aria-label="Shape templates">
        <div className="cz-templates__head">
          <h3>◆ Shape templates · both modes</h3>
          <p>Choose circle, hexagon, square, rounded, pill, diamond, squircle, blob or arch for social icons, header icons, active tab, buttons and cards. Draft only until Done / Confirm Publish.</p>
        </div>
        <div className="cz-templates__grid">
          {SHAPE_TEMPLATES.map(t => (
            <article key={t.id} className="cz-template cz-shape-template">
              <div className="cz-shape-preview" style={shapeCssVars(t.shapes) as any} aria-hidden="true">
                <span className="cz-shape-preview__social">★</span><span className="cz-shape-preview__header">●</span>
                <span className="cz-shape-preview__tab">▦</span><span className="cz-shape-preview__button">Button</span>
              </div>
              <h4>{t.name}</h4><p>{t.description}</p>
              <small>{t.shapes.social} social · {t.shapes.header} header · {t.shapes.tab} tab · {t.shapes.button} button · {t.shapes.card} card</small>
              <button type="button" className="btn btn--primary btn--sm" onClick={() => {
                apply(d => { d.c.shapes = structuredClone(t.shapes); }); setPage('order');
                showToast('info', `${t.name} shapes applied to both Light and Black.`);
              }}>Apply shapes</button>
            </article>
          ))}
        </div>
        <div className="cz-shape-selectors">
          {([['social','Social icons'],['header','Header icons'],['tab','Active tab'],['button','Buttons'],['card','Cards']] as const).map(([key,label]) => (
            <label key={key} className="cz-field"><span>{label} shape</span>
              <select className="form-input" value={c.shapes[key]}
                onChange={e => apply(d => { d.c.shapes[key] = e.target.value as ShapeKind; })}>
                {SHAPE_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
              </select></label>
          ))}
        </div>
      </section>

          )}
          {builderTab === 'history' && (<>
      <section className="cz-templates" aria-label="History templates">
        <div className="cz-templates__head">
          <h3>◷ History templates · both modes</h3>
          <p>Many History styles. Pick one and the phone opens History with your own orders. Filters and search stay. Draft only until Done / Confirm Publish.</p>
        </div>
        <div className="cz-templates__grid">
          {HISTORY_TEMPLATE_GALLERY.map(t => (
            <article key={t.id} className={`cz-template cz-history-template ${c.historyTemplate === t.id ? 'cz-template--active' : ''}`}>
              <div className={`cz-history-mini history-variant--${t.id}`} aria-hidden="true">
                <span><b>#79640041</b><em>Completed</em></span><span><b>#77132347</b><em>Processing</em></span>
              </div>
              <h4>{t.name}</h4><p>{t.description}</p>
              <button type="button" className="btn btn--primary btn--sm" onClick={() => {
                apply(d => { d.c.historyTemplate = t.id; }); setPage('history'); setSelection(null);
                showToast('info', `${t.name} History applied to both Light and Black.`);
              }}>{c.historyTemplate === t.id ? 'Selected' : 'Apply History'}</button>
            </article>
          ))}
        </div>
      </section>
      <section className="cz-templates" aria-label="History colors">
        <div className="cz-templates__head">
          <h3>🎨 History colors · both modes</h3>
          <p>Empty uses calm natural History colors, not dominant brand red. Set a color to override it in every History template. Light/Black changes only surface contrast.</p>
        </div>
        <HistoryColorsEditor colors={c.historyColors} primary={draft.primary} secondary={draft.secondary} mode={draft.editingMode}
          patch={(key, v) => apply(d => { d.c.historyColors[key] = v; }, `history-color-${key}`)}
          reset={() => apply(d => { d.c.historyColors = { ...DEFAULT_HISTORY_COLORS }; })} />
      </section>
          </>)}
          {builderTab === 'theme' && (
      <div className="cz-grid">
        {/* Left: layers + library */}
        <aside className="cz-panel cz-panel--left">
          <h3 className="cz-panel__title">{PAGE_LABELS[page]} blocks</h3>
          <p className="cz-hint">Drag to reorder, or use ↑ ↓. Click a block to edit it.</p>
          <div>
            {blocks.map((b, i) => (
              <div
                key={b.id}
                className={`cz-layer ${selection?.kind === 'block' && selection.id === b.id ? 'cz-layer--active' : ''} ${b.visible ? '' : 'cz-layer--hidden'}`}
                draggable
                onDragStart={() => {
                  dragRef.current = { page, id: b.id };
                  setPast(p => [...p.slice(-99), JSON.stringify(draft)]); setFuture([]);
                }}
                onDragOver={e => { e.preventDefault(); if (dragRef.current) reorderBlock(dragRef.current.id, b.id, false); }}
                onDragEnd={() => { dragRef.current = null; }}
                onClick={() => setSelection({ kind: 'block', page, id: b.id })}
              >
                <span className="cz-layer__grip">⠿</span>
                <span className="cz-layer__label">{b.label}<small>{b.type}{b.type === 'theme' ? ' · always on' : b.visible ? '' : ' · disabled'}</small></span>
                {b.type !== 'theme' && <button type="button" className={b.visible ? 'cz-disable-btn' : 'cz-enable-btn'} title={b.visible ? 'Disable (moves to Disabled list)' : 'Enable'} onClick={e => { e.stopPropagation(); patchBlock(b.id, x => { x.visible = !x.visible; }); }}>{b.visible ? 'Disable' : 'Enable'}</button>}
                <button type="button" title="Move up" onClick={e => { e.stopPropagation(); apply(d => { d.c.layout.pages[page] = move(d.c.layout.pages[page], i, -1); if (page === 'order') d.c.layout.orderCustomized = true; }); }}>↑</button>
                <button type="button" title="Move down" onClick={e => { e.stopPropagation(); apply(d => { d.c.layout.pages[page] = move(d.c.layout.pages[page], i, 1); if (page === 'order') d.c.layout.orderCustomized = true; }); }}>↓</button>
              </div>
            ))}
            {!blocks.length && <p className="cz-hint">No blocks on this page. Add one below.</p>}
          </div>

          <h3 className="cz-panel__title" style={{ marginTop: 18 }}>Add block</h3>
          <div className="cz-library">
            {CUSTOM_BLOCK_TYPES.map(t => (
              <button key={t.type} type="button" className="btn btn--secondary btn--sm"
                onClick={() => {
                  const b = makeBlock(page, t.type);
                  apply(d => { d.c.layout.pages[page].push(b); });
                  setSelection({ kind: 'block', page, id: b.id });
                }}>+ {t.label}</button>
            ))}
            {missingFunctional.map(f => (
              <button key={f.type} type="button" className="btn btn--secondary btn--sm"
                onClick={() => {
                  apply(d => { d.c.layout.pages[page].push(makeBlock(page, f.type, f.label)); });
                  setSelection({ kind: 'block', page, id: f.type });
                }}>+ {f.label}</button>
            ))}
          </div>
          <p className="cz-hint">Disabled anything? Open <strong>🚫 Disabled</strong> in the top toolbar to enable it again.</p>
          <label className="cz-check">
            <input type="checkbox" checked={showHidden} onChange={e => setShowHidden(e.target.checked)} />
            Show disabled blocks as ghosts in simulation (off = disabled stays only in Disabled list)
          </label>
        </aside>

        {/* Right: inspector */}
        <aside className="cz-panel cz-panel--right">
          {selectedBlock && (
            <BlockInspector
              block={selectedBlock} page={page}
              historyColors={c.historyColors} primary={draft.primary} secondary={draft.secondary} mode={draft.editingMode}
              patchHistoryColor={(key, v) => apply(d => { d.c.historyColors[key] = v; }, `history-color-${key}`)}
              resetHistoryColors={() => apply(d => { d.c.historyColors = { ...DEFAULT_HISTORY_COLORS }; })}
              patch={(fn, key) => patchBlock(selectedBlock.id, fn, key)}
              onDuplicate={() => {
                const copy = structuredClone(selectedBlock);
                copy.id = `${selectedBlock.type}-${Math.random().toString(36).slice(2, 9)}`;
                copy.label = `${selectedBlock.label} copy`;
                apply(d => {
                  const list = d.c.layout.pages[page];
                  list.splice(list.findIndex(b => b.id === selectedBlock.id) + 1, 0, copy);
                });
                setSelection({ kind: 'block', page, id: copy.id });
              }}
              onRemove={() => {
                apply(d => {
                  const b = d.c.layout.pages[page].find(x => x.id === selectedBlock.id);
                  if (!b) return;
                  if (b.type === 'theme') b.visible = true;
                  else if (isCustomBlock(b.type)) d.c.layout.pages[page] = d.c.layout.pages[page].filter(x => x.id !== b.id);
                  else b.visible = false;
                });
                setSelection(null);
              }}
              onMove={dir => apply(d => {
                const list = d.c.layout.pages[page];
                d.c.layout.pages[page] = move(list, list.findIndex(b => b.id === selectedBlock.id), dir);
                if (page === 'order') d.c.layout.orderCustomized = true;
              })}
            />
          )}
          {selectedTab && (
            <TabInspector tab={selectedTab} patch={(fn, key) => apply(d => {
              const t = d.c.tabs.find(x => x.id === selectedTab.id); if (t) fn(t);
            }, key)} />
          )}
          {selectedSocial && (
            <SocialInspector social={selectedSocial} patch={(fn, key) => apply(d => {
              const s = d.c.socials.find(x => x.id === selectedSocial.id); if (s) fn(s);
            }, key)} />
          )}
          {!selectedBlock && !selectedTab && !selectedSocial && (
            <p className="cz-hint">Select a block in the phone or block list, a bottom tab, or a social button to edit its text, size and colors here.</p>
          )}

          <details className="cz-details" open>
            <summary>🎨 Brand colors (app + this admin)</summary>
            <p className="cz-hint">Primary and secondary color the customer app and this admin panel. Draft colors preview here immediately; Publish saves them.</p>
            <ColorField label="Brand primary" value={draft.primary} allowClear={false}
              onChange={v => apply(d => { d.primary = v; }, 'brand-primary')} />
            <ColorField label="Brand secondary" value={draft.secondary} allowClear={false}
              onChange={v => apply(d => { d.secondary = v; }, 'brand-secondary')} />
            <div className="cz-library">
              {BRAND_PRESETS.map(p => (
                <button key={p.name} type="button" className="btn btn--secondary btn--sm"
                  onClick={() => apply(d => { d.primary = p.primary; d.secondary = p.secondary; })}>
                  <span className="cz-swatch" style={{ background: p.primary }} />
                  <span className="cz-swatch" style={{ background: p.secondary }} /> {p.name}
                </button>
              ))}
            </div>
          </details>

          <details className="cz-details" open>
            <summary>📄 {PAGE_LABELS[page]} page style</summary>
            <ColorField label="Page background" value={pageStyle.bg}
              onChange={v => apply(d => { d.c.layout.pageStyles[page].bg = v; }, 'page-bg')} />
            <ColorField label="Page text color" value={pageStyle.text}
              onChange={v => apply(d => { d.c.layout.pageStyles[page].text = v; }, 'page-text')} />
            <SliderField label="Page padding" value={pageStyle.padding} min={0} max={40} unit="px"
              onChange={v => apply(d => { d.c.layout.pageStyles[page].padding = v; }, 'page-padding')} />
            <SliderField label="Gap between blocks" value={pageStyle.gap} min={0} max={40} unit="px"
              onChange={v => apply(d => { d.c.layout.pageStyles[page].gap = v; }, 'page-gap')} />
          </details>

          <details className="cz-details">
            <summary>▦ Bottom tabs</summary>
            {c.tabs.map((t, i) => (
              <div key={t.id} className={`cz-layer ${selection?.kind === 'tab' && selection.id === t.id ? 'cz-layer--active' : ''}`}
                onClick={() => { setSelection({ kind: 'tab', id: t.id }); setPage(t.id as PageId); }}>
                <span className="cz-layer__icon">{CUSTOMER_TABS.find(x => x.id === t.id)?.icon || CUSTOMER_TAB_ICONS[t.icon] || '•'}</span><span className="cz-layer__label">{t.label}<small>{t.id}{t.id === 'order' ? ' · always on' : t.visible ? '' : ' · disabled'}</small></span>
                {t.id !== 'order' && <button type="button" className={t.visible ? 'cz-disable-btn' : 'cz-enable-btn'} title={t.visible ? 'Disable tab (moves to Disabled list)' : 'Enable tab'} onClick={e => { e.stopPropagation(); apply(d => { const x = d.c.tabs[i]; x.visible = !x.visible; }); }}>{t.visible ? 'Disable' : 'Enable'}</button>}
                <button type="button" title="Move up" onClick={e => { e.stopPropagation(); apply(d => { d.c.tabs = move(d.c.tabs, i, -1); }); }}>↑</button>
                <button type="button" title="Move down" onClick={e => { e.stopPropagation(); apply(d => { d.c.tabs = move(d.c.tabs, i, 1); }); }}>↓</button>
              </div>
            ))}
          </details>

          <details className="cz-details">
            <summary>◎ Social buttons</summary>
            {c.socials.map((s, i) => (
              <div key={s.id} className={`cz-layer ${selection?.kind === 'social' && selection.id === s.id ? 'cz-layer--active' : ''}`}
                onClick={() => setSelection({ kind: 'social', id: s.id })}>
                <span className="cz-layer__icon cz-layer__icon--social">{PLATFORM_ICONS[s.icon] || PLATFORM_ICONS[s.id] || PLATFORM_ICONS.other}</span><span className="cz-layer__label">{s.label}<small>{s.id}{s.visible ? '' : ' · disabled'}</small></span>
                <button type="button" className={s.visible ? 'cz-disable-btn' : 'cz-enable-btn'} title={s.visible ? 'Disable social (moves to Disabled list)' : 'Enable social'} onClick={e => { e.stopPropagation(); apply(d => { d.c.socials[i].visible = !d.c.socials[i].visible; }); }}>{s.visible ? 'Disable' : 'Enable'}</button>
                <button type="button" title="Move up" onClick={e => { e.stopPropagation(); apply(d => { d.c.socials = move(d.c.socials, i, -1); }); }}>↑</button>
                <button type="button" title="Move down" onClick={e => { e.stopPropagation(); apply(d => { d.c.socials = move(d.c.socials, i, 1); }); }}>↓</button>
              </div>
            ))}
          </details>

          <details className="cz-details" open>
            <summary>🔘 Every button · edit / disable</summary>
            <p className="cz-hint">Tap a button to edit its label, icon/photo, colours, shape and size in the editor sheet. Disable hides it for customers and moves it to the Disabled list. Add Funds and amount presets are here too.</p>
            <div className="cz-layer" onClick={() => { setPage('order'); setSelection({ kind: 'element', id: 'profileButton' }); }}>
              <span className="cz-layer__label">{c.profileButton.label || 'Add Funds'}<small>Add Funds button · Header{c.profileButton.visible ? '' : ' · disabled'}</small></span>
              <button type="button" className={c.profileButton.visible ? 'cz-disable-btn' : 'cz-enable-btn'}
                onClick={e => { e.stopPropagation(); apply(d => { d.c.profileButton.visible = !d.c.profileButton.visible; }); }}>
                {c.profileButton.visible ? 'Disable' : 'Enable'}</button>
            </div>
            <div className="cz-layer" onClick={() => { setPage('deposit'); }}>
              <span className="cz-layer__label">Amount presets<small>{(c.depositPresets || []).filter(x => x.visible).map(x => x.label || x.amount).join(' · ') || 'all disabled'} · tap Deposit Amount block in phone to edit</small></span>
            </div>
            {CONTROL_DEFS.map(def => {
              const ctl = c.controls?.[def.id];
              const visible = !ctl || ctl.visible !== false;
              return (
                <div key={def.id} className={`cz-layer ${selection?.kind === 'element' && selection.id === `control:${def.id}` ? 'cz-layer--active' : ''}`}
                  onClick={() => { setPage(def.page); setSelection({ kind: 'element', id: `control:${def.id}` }); }}>
                  <span className="cz-layer__label">{ctl?.label || def.label}<small>{PAGE_LABELS[def.page]}{visible ? '' : ' · disabled'}</small></span>
                  <button type="button" className={visible ? 'cz-disable-btn' : 'cz-enable-btn'}
                    onClick={e => { e.stopPropagation(); apply(d => { if (d.c.controls[def.id]) d.c.controls[def.id].visible = !visible; }); }}>
                    {visible ? 'Disable' : 'Enable'}</button>
                </div>
              );
            })}
            <p className="cz-hint">Bell, search, socials and bottom tabs: tap them in the phone or use their lists above. Theme in More always stays on so customers can switch Light/Black.</p>
          </details>

          <LegacyPanels draft={draft} apply={apply} />
        </aside>
      </div>

          )}
        </div>
      </div>

      {/* Always-visible action bar: Done / Discard / Confirm Publish.
          Fixed above the bottom of the screen on mobile and desktop so
          admin never has to hunt for a confirm button after a change. */}
      <div className={`cz-actionbar ${unsaved ? 'cz-actionbar--unsaved' : ''}`} role="region" aria-label="Customization actions">
        <div className="cz-actionbar__status" aria-live="polite">
          <strong>{publishing ? 'Publishing…' : readyToPublish && unsaved ? '✓ Ready to Publish' : unsaved ? `● ${changeCount} unsaved change${changeCount === 1 ? '' : 's'}` : '✓ Live — no changes'}</strong>
          <small>{unsaved ? `${RESELLER_NAME} · Black + Light · not live yet` : `${RESELLER_NAME} · customers see this now`}</small>
        </div>
        <div className="cz-actionbar__buttons">
          <button type="button" className="btn btn--secondary btn--sm" disabled={!past.length || publishing} onClick={undo} title="Undo">↩</button>
          <button type="button" className="btn btn--secondary btn--sm" disabled={!future.length || publishing} onClick={redo} title="Redo">↪</button>
          <button type="button" className="btn btn--secondary" disabled={!unsaved || publishing} onClick={() => setConfirmAction('discard')}>Discard</button>
          <button type="button" className="btn btn--secondary cz-actionbar__done" disabled={publishing} onClick={done}>✓ Done</button>
          <button type="button" className="btn btn--primary cz-actionbar__publish" disabled={!unsaved || publishing} onClick={() => setConfirmAction('publish')}>
            {publishing ? 'Publishing…' : 'Confirm Publish'}
          </button>
        </div>
      </div>

      {confirmAction && (
        <div className="cz-confirm-overlay" role="dialog" aria-modal="true"
          aria-label={confirmAction === 'publish' ? 'Confirm publish' : confirmAction === 'reset' ? 'Confirm reset' : 'Confirm discard'}
          onClick={() => !publishing && setConfirmAction(null)}>
          <div className="cz-confirm" onClick={e => e.stopPropagation()}>
            <h3>{confirmAction === 'publish' ? 'Confirm Publish?' : confirmAction === 'reset' ? 'Reset to standard design?' : 'Discard unsaved changes?'}</h3>
            {confirmAction === 'publish' ? (
              <>
                <p>Publish {changeCount} changed section{changeCount === 1 ? '' : 's'} for <strong>{RESELLER_NAME}</strong> ({RESELLER_ID})?
                  One shared design saves for Black and Light together. Default for customers: <strong>{draft.defaultMode === 'system' ? 'Auto · Telegram theme' : draft.defaultMode === 'dark' ? 'Always black' : 'Always light'}</strong>.
                  Profit %, discount % and balance do not change.</p>
                {changedSections.length > 0 && (
                  <ul className="cz-confirm__list">
                    {changedSections.map(x => <li key={x}>{x}</li>)}
                  </ul>
                )}
              </>
            ) : confirmAction === 'reset' ? (
              <p>Go back to the standard users design in the builder? Blue and
                white/black, all 8 socials, NEWS and Add Funds on, Original
                Panel history. This replaces your current design in the draft only. Customers keep seeing
                the live design until you Confirm Publish, and Discard or Undo brings the
                live design back before you publish.</p>
            ) : (
              <p>Throw away {changeCount} unsaved changed section{changeCount === 1 ? '' : 's'} and go back to the live {RESELLER_NAME} customization? This cannot be undone.</p>
            )}
            {error && <div className="cz-error">{error}</div>}
            <div className="cz-confirm__buttons">
              <button type="button" className="btn btn--secondary" disabled={publishing} onClick={() => setConfirmAction(null)}>Cancel</button>
              {confirmAction === 'publish' ? (
                <button type="button" className="btn btn--primary" disabled={publishing} onClick={confirmPublish}>
                  {publishing ? 'Publishing…' : '✓ Yes, Publish live'}
                </button>
              ) : confirmAction === 'reset' ? (
                <button type="button" className="btn btn--primary" onClick={resetDefaults}>↺ Yes, Reset to standard design</button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={discard}>Yes, Discard</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Disabled list: everything disabled, enable any time ────────
// Disabled = visible:false (or feature/news/invite off). It disappears
// from the customer app and the simulation main layout, stays here in
// the draft, and Publish saves it per reseller + theme variant.
// Backend/client normalization keeps visible:false, so nothing here
// resurrects on reload. Only custom blocks/icons can be removed for good.
type DisabledKind = 'block' | 'social' | 'tab' | 'header' | 'feature' | 'button';
interface DisabledItem {
  key: string; kind: DisabledKind; name: string; meta: string;
  icon?: React.ReactNode; page?: PageId; selection?: Selection;
  enable: (d: Draft) => void; remove?: (d: Draft) => void;
}
function collectDisabledItems(c: Draft['c']): DisabledItem[] {
  const items: DisabledItem[] = [];

  for (const p of PAGE_IDS) {
    for (const b of c.layout.pages[p]) {
      if (b.visible || b.type === 'theme') continue; // Theme always on, never in Disabled list
      items.push({
        key: `block:${p}:${b.id}`, kind: 'block', name: b.label,
        meta: `${PAGE_LABELS[p]} block · ${b.type}`, page: p,
        selection: { kind: 'block', page: p, id: b.id },
        enable: d => { const x = d.c.layout.pages[p].find(y => y.id === b.id); if (x) x.visible = true; },
        remove: isCustomBlock(b.type)
          ? d => { d.c.layout.pages[p] = d.c.layout.pages[p].filter(y => y.id !== b.id); }
          : undefined,
      });
    }
  }
  for (const s of c.socials) {
    if (s.visible) continue;
    items.push({
      key: `social:${s.id}`, kind: 'social', name: s.label, meta: `Social platform · ${s.id}`,
      icon: PLATFORM_ICONS[s.icon] || PLATFORM_ICONS[s.id] || PLATFORM_ICONS.other,
      page: 'order', selection: { kind: 'social', id: s.id },
      enable: d => { const x = d.c.socials.find(y => y.id === s.id); if (x) x.visible = true; },
    });
  }
  for (const t of c.tabs) {
    if (t.visible || t.id === 'order') continue;
    items.push({
      key: `tab:${t.id}`, kind: 'tab', name: `${t.label} tab`, meta: `Bottom tab · ${t.id}`,
      icon: CUSTOMER_TABS.find(x => x.id === t.id)?.icon || CUSTOMER_TAB_ICONS[t.icon],
      page: t.id as PageId, selection: { kind: 'tab', id: t.id },
      enable: d => { const x = d.c.tabs.find(y => y.id === t.id); if (x) x.visible = true; },
    });
  }
  const headerItems: { id: string; name: string; off: boolean; enable: (d: Draft) => void }[] = [
    { id: 'avatar', name: 'Profile picture', off: !c.header.avatar.visible, enable: d => { d.c.header.avatar.visible = true; } },
    { id: 'identity', name: 'Name + balance group', off: !c.header.identityVisible, enable: d => { d.c.header.identityVisible = true; } },
    { id: 'name', name: 'Name', off: !c.header.name.visible, enable: d => { d.c.header.name.visible = true; } },
    { id: 'verified', name: 'Verified sign', off: !c.header.verified.visible, enable: d => { d.c.header.verified.visible = true; } },
    { id: 'balance', name: 'Balance', off: !c.header.balance.visible, enable: d => { d.c.header.balance.visible = true; } },
    { id: 'profileButton', name: c.profileButton.label || 'Add Funds button', off: !c.profileButton.visible, enable: d => { d.c.profileButton.visible = true; } },
  ];
  for (const h of headerItems) {
    if (!h.off) continue;
    items.push({
      key: `header:${h.id}`, kind: 'header', name: h.name, meta: 'Header element',
      page: 'order', selection: { kind: 'element', id: h.id }, enable: h.enable,
    });
  }
  for (const i of c.header.customItems) {
    if (i.visible) continue;
    items.push({
      key: `header:custom:${i.id}`, kind: 'header', name: `Header icon ${i.label || i.icon}`,
      meta: 'Custom header icon', icon: <HeaderIcon icon={i.icon} size={20} />,
      page: 'order', selection: { kind: 'element', id: `custom:${i.id}` },
      enable: d => { const x = d.c.header.customItems.find(y => y.id === i.id); if (x) x.visible = true; },
      remove: d => {
        d.c.header.customItems = d.c.header.customItems.filter(y => y.id !== i.id);
        d.c.header.order = d.c.header.order.filter(o => o !== `custom:${i.id}`);
      },
    });
  }
  // Feature switches that are not already represented by a disabled block.
  const featureItems: { key: string; name: string; off: boolean; enable: (d: Draft) => void }[] = [
    { key: 'notifications', name: 'Notification bell', off: !c.features.notifications, enable: d => { d.c.features.notifications = true; } },
    { key: 'search', name: 'Search icon', off: !c.features.search, enable: d => { d.c.features.search = true; } },
    { key: 'deposit', name: 'Deposit feature', off: !c.features.deposit, enable: d => { d.c.features.deposit = true; } },
    { key: 'holidayPromo', name: 'Holiday / promo discount', off: !c.features.holidayPromo, enable: d => { d.c.features.holidayPromo = true; } },
  ];
  for (const f of featureItems) {
    if (!f.off) continue;
    items.push({ key: `feature:${f.key}`, kind: 'feature', name: f.name, meta: 'Feature switch', enable: f.enable });
  }
  // Every inner button + amount preset disabled by admin.
  for (const def of CONTROL_DEFS) {
    if (c.controls?.[def.id] && c.controls[def.id].visible === false) {
      items.push({ key: `control:${def.id}`, kind: 'button', name: def.label,
        meta: `Button · ${PAGE_LABELS[def.page]}`, page: def.page,
        selection: { kind: 'element', id: `control:${def.id}` },
        enable: d => { if (d.c.controls[def.id]) d.c.controls[def.id].visible = true; } });
    }
  }
  for (const preset of c.depositPresets || []) {
    if (!preset.visible) items.push({ key: `preset:${preset.id}`, kind: 'button',
      name: `Amount preset ${preset.label || preset.amount + ' ETB'}`, meta: 'Button · Deposit',
      page: 'deposit',
      enable: d => { const x = d.c.depositPresets.find(y => y.id === preset.id); if (x) x.visible = true; } });
  }

  return items;
}
function DisabledPanel({ draft, apply, onOpen }: {
  draft: Draft;
  apply: (fn: (d: Draft) => void, key?: string, canonicalSync?: boolean) => void;
  onOpen: (page: PageId | null, selection: Selection) => void;
}) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | DisabledKind>('all');
  const items = collectDisabledItems(draft.c);
  const q = query.trim().toLowerCase();
  const shown = items.filter(i =>
    (kind === 'all' || i.kind === kind)
    && (!q || `${i.name} ${i.meta}`.toLowerCase().includes(q)));

  return (
    <section id="cz-disabled-list" aria-label="Disabled list">
      <p className="cz-hint">
        Disabled elements are removed from the customer app and simulation in both
        Light and Black. Enable any of them here whenever you want, then Publish
        to save for {RESELLER_NAME}.
      </p>
      <div className="cz-disabled-tools">
        <input className="form-input" type="search" value={query} placeholder="Search disabled…"
          aria-label="Search disabled list" onChange={e => setQuery(e.target.value)} />
        <select className="form-input" value={kind} aria-label="Filter disabled list"
          onChange={e => setKind(e.target.value as 'all' | DisabledKind)}>
          <option value="all">All types</option>
          <option value="block">Blocks</option>
          <option value="social">Social</option>
          <option value="tab">Tabs</option>
          <option value="header">Header</option>
          <option value="feature">Features</option>
          <option value="button">Buttons</option>
        </select>
      </div>
      {shown.map(i => (
        <div key={i.key} className="cz-layer cz-layer--hidden">
          {i.icon && <span className="cz-layer__icon cz-layer__icon--social">{i.icon}</span>}
          <span className="cz-layer__label">{i.name}<small>{i.meta} · disabled</small></span>
          {i.selection && (
            <button type="button" title="Open in simulation"
              onClick={() => onOpen(i.page || null, i.selection || null)}>Open</button>
          )}
          <button type="button" className="cz-enable-btn" title={`Enable ${i.name}`}
            onClick={() => apply(i.enable)}>Enable</button>
          {i.remove && (
            <button type="button" className="cz-disable-btn" title={`Remove ${i.name} permanently`}
              onClick={() => { if (window.confirm(`Remove ${i.name} permanently? This cannot be enabled later.`)) apply(i.remove!); }}>
              Remove
            </button>
          )}
        </div>
      ))}
      {!items.length && <p className="cz-hint">Nothing disabled. Use Disable on any block, social, tab or header element and it will wait here.</p>}
      {!!items.length && !shown.length && <p className="cz-hint">No disabled element matches your search/filter.</p>}
    </section>
  );
}

// ─── Small controls ─────────────────────────────────────────────
function ColorField({ label, value, onChange, allowClear = true }: {
  label: string; value: string; onChange: (v: string) => void; allowClear?: boolean;
}) {
  return (
    <div className="cz-field">
      <span>{label}</span>
      <div className="cz-colorrow">
        <input type="color" aria-label={label} value={normalizeHex(value, '#ffd700')}
          onChange={e => onChange(e.target.value)} />
        <input className="form-input cz-hex" aria-label={`${label} hex`} value={value}
          placeholder={allowClear ? 'inherit' : '#ffd700'} maxLength={7}
          onChange={e => onChange(e.target.value.toLowerCase())} />
        {allowClear && value && (
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => onChange('')}>Inherit</button>
        )}
      </div>
    </div>
  );
}

function SliderField({ label, value, min, max, unit, onChange }: {
  label: string; value: number; min: number; max: number; unit: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="cz-slider">
      <span>{label}<b>{value}{unit}</b></span>
      <input type="range" min={min} max={max} value={value} aria-label={label}
        onChange={e => onChange(Number(e.target.value))} />
    </label>
  );
}

function Toggle({ checked, onChange, label }: {
  checked: boolean; onChange: (v: boolean) => void; label: string;
}) {
  return (
    <label className="toggle" aria-label={label}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="toggle__slider" />
    </label>
  );
}

type Patch<T> = (fn: (x: T) => void, key?: string) => void;


const HISTORY_COLOR_FIELDS: { key: keyof HistoryColors; label: string }[] = [
  { key: 'cardBg', label: 'Card background' }, { key: 'headerBg', label: 'Header background' },
  { key: 'headerText', label: 'Header text' }, { key: 'rowText', label: 'Row text' },
  { key: 'mutedText', label: 'Muted text' }, { key: 'orderId', label: 'Order ID' },
  { key: 'service', label: 'Service' }, { key: 'qty', label: 'Qty' },
  { key: 'charge', label: 'Charge' }, { key: 'statusCancelled', label: 'Status cancelled' },
  { key: 'statusProcessing', label: 'Status processing' }, { key: 'statusCompleted', label: 'Status completed' },
  { key: 'statusPartial', label: 'Status partial' }, { key: 'statusPending', label: 'Status pending' },
  { key: 'border', label: 'Border' }, { key: 'searchBg', label: 'Search background' },
  { key: 'searchText', label: 'Search text' }, { key: 'searchBorder', label: 'Search border' },
  { key: 'searchFocus', label: 'Search focus' }, { key: 'filterActiveBg', label: 'Filter active background' },
  { key: 'filterActiveText', label: 'Filter active text' },
];
function HistoryColorsEditor({ colors, primary, secondary, mode, patch, reset, compact = false }: {
  colors: HistoryColors; primary: string; secondary: string; mode: ThemeMode;
  patch: (key: keyof HistoryColors, v: string) => void; reset: () => void; compact?: boolean;
}) {
  const vars = historyColorCssVars(colors, primary, secondary, mode);
  const preview: Record<string, string> = {
    cardBg: vars['--history-card-bg'], headerBg: vars['--history-header-bg'],
    headerText: vars['--history-header-text'], rowText: vars['--history-row-text'],
    mutedText: vars['--history-muted-text'], orderId: vars['--history-order-id'],
    service: vars['--history-service'], qty: vars['--history-qty'], charge: vars['--history-charge'],
    statusCancelled: vars['--history-status-cancelled'], statusProcessing: vars['--history-status-processing'],
    statusCompleted: vars['--history-status-completed'], statusPartial: vars['--history-status-partial'],
    statusPending: vars['--history-status-pending'], border: vars['--history-border'],
    searchBg: vars['--history-search-bg'], searchText: vars['--history-search-text'],
    searchBorder: vars['--history-search-border'], searchFocus: vars['--history-search-focus'],
    filterActiveBg: vars['--history-filter-active-bg'], filterActiveText: vars['--history-filter-active-text'],
  };
  return (
    <div>
      <div className={compact ? 'cz-inline__colors' : undefined}>
        {HISTORY_COLOR_FIELDS.map(f => compact
          ? <MiniColor key={f.key} label={f.label} value={colors[f.key]} onChange={v => patch(f.key, v)} />
          : <ColorField key={f.key} label={`${f.label}${colors[f.key] ? '' : ` (natural: ${preview[f.key]})`}`}
              value={colors[f.key]} onChange={v => patch(f.key, v)} />)}
      </div>
      <button type="button" className="btn btn--secondary btn--sm" onClick={reset}>
        Reset History colors to natural
      </button>
    </div>
  );
}

function BlockInspector({ block, page, patch, onDuplicate, onRemove, onMove, historyColors, primary, secondary, mode, patchHistoryColor, resetHistoryColors }: {
  block: LayoutBlock; page: PageId; patch: Patch<LayoutBlock>;
  onDuplicate: () => void; onRemove: () => void; onMove: (dir: -1 | 1) => void;
  historyColors: HistoryColors; primary: string; secondary: string; mode: ThemeMode;
  patchHistoryColor: (key: keyof HistoryColors, v: string) => void; resetHistoryColors: () => void;
}) {
  const custom = isCustomBlock(block.type);
  return (
    <div className="cz-inspector">
      <h3 className="cz-panel__title">Block: {block.label}</h3>
      <p className="cz-hint">{PAGE_LABELS[page]} · {block.type}{custom ? ' · custom (can repeat)' : ''}</p>
      {custom && (
        <ImageField label={block.type === 'photo' ? 'Photo' : 'Button/block photo'} value={block.imageUrl || ''}
          onChange={v => patch(b => { b.imageUrl = v; }, `img-${block.id}`)} />
      )}
      {block.type === 'theme' && (
        <div className="cz-warning">Theme is always visible to customers in Black and Light, so they can choose Auto Telegram / Light / Black. It cannot be disabled.</div>
      )}
      <div className="cz-actions">
        {block.type !== 'theme' && (
          <button type="button" className={`btn btn--sm ${block.visible ? 'btn--danger' : 'btn--primary'}`} onClick={() => patch(b => { b.visible = !b.visible; })}>
            {block.visible ? 'Disable (to Disabled list)' : 'Enable'}
          </button>
        )}
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => onMove(-1)}>↑ Up</button>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => onMove(1)}>↓ Down</button>
        {custom && <button type="button" className="btn btn--secondary btn--sm" onClick={onDuplicate}>⧉ Duplicate</button>}
        {block.type !== 'theme' && <button type="button" className="btn btn--danger btn--sm" onClick={onRemove}>Delete</button>}
      </div>
      <label className="cz-field"><span>Block name / label</span>
        <input className="form-input" value={block.label} maxLength={60}
          onChange={e => patch(b => { b.label = e.target.value; }, `label-${block.id}`)} />
      </label>
      {(custom || ['news', 'invite', 'verify', 'promote', 'contact', 'terms'].includes(block.type)) && (
        <label className="cz-field"><span>{block.type === 'button' ? 'Button text' : 'Text'}</span>
          <textarea className="form-input" rows={2} value={block.text} maxLength={500}
            placeholder={block.type === 'news' ? 'Empty uses NEWS text below' : 'Text shown to customers'}
            onChange={e => patch(b => { b.text = e.target.value; }, `text-${block.id}`)} />
        </label>
      )}
      {(custom || block.type === 'promote' || block.type === 'contact') && (
        <label className="cz-field"><span>Link (https, optional)</span>
          <input className="form-input" value={block.url} placeholder="https://…"
            onChange={e => patch(b => { b.url = e.target.value; }, `url-${block.id}`)} />
        </label>
      )}
      <div className="cz-field"><span>Align</span>
        <div className="cz-actions">
          {(['left', 'center', 'right'] as const).map(a => (
            <button key={a} type="button"
              className={`btn btn--sm ${block.align === a ? 'btn--primary' : 'btn--secondary'}`}
              onClick={() => patch(b => { b.align = a; })}>{a}</button>
          ))}
        </div>
      </div>
      <SliderField label="Width" value={block.width} min={40} max={100} unit="%"
        onChange={v => patch(b => { b.width = v; }, `w-${block.id}`)} />
      <SliderField label="Height (0 = auto)" value={block.height} min={0} max={400} unit="px"
        onChange={v => patch(b => { b.height = v; }, `h-${block.id}`)} />
      <SliderField label="Font size" value={block.font} min={9} max={36} unit="px"
        onChange={v => patch(b => { b.font = v; }, `f-${block.id}`)} />
      <SliderField label="Padding" value={block.padding} min={0} max={40} unit="px"
        onChange={v => patch(b => { b.padding = v; }, `p-${block.id}`)} />
      <SliderField label="Margin" value={block.margin} min={0} max={40} unit="px"
        onChange={v => patch(b => { b.margin = v; }, `m-${block.id}`)} />
      <SliderField label="Corner radius" value={block.radius} min={0} max={40} unit="px"
        onChange={v => patch(b => { b.radius = v; }, `r-${block.id}`)} />
      {custom && (
        <ImageField label={block.type === 'photo' ? 'Photo' : 'Button/block photo'} value={block.imageUrl || ''}
          onChange={v => patch(b => { b.imageUrl = v; }, `img-${block.id}`)} />
      )}
      {page === 'history' && ['orders', 'search', 'filters'].includes(block.type) && (
        <>
          <h4 className="cz-subhead">History colors (empty = natural)</h4>
          <HistoryColorsEditor colors={historyColors} primary={primary} secondary={secondary} mode={mode}
            patch={patchHistoryColor} reset={resetHistoryColors} />
        </>
      )}
      <h4 className="cz-subhead">Colors (empty = inherit brand/page)</h4>
      <ColorField label="Text / word color" value={block.colors.text}
        onChange={v => patch(b => { b.colors.text = v; }, `ct-${block.id}`)} />
      <ColorField label="Background color" value={block.colors.bg}
        onChange={v => patch(b => { b.colors.bg = v; }, `cb-${block.id}`)} />
      <ColorField label="Border color" value={block.colors.border}
        onChange={v => patch(b => { b.colors.border = v; }, `cbo-${block.id}`)} />
      <ColorField label="Accent / highlighted word color" value={block.colors.accent}
        onChange={v => patch(b => { b.colors.accent = v; }, `ca-${block.id}`)} />
      <ColorField label="Icon color" value={block.colors.icon}
        onChange={v => patch(b => { b.colors.icon = v; }, `ci-${block.id}`)} />
    </div>
  );
}

function TabInspector({ tab, patch }: { tab: Draft['c']['tabs'][number]; patch: Patch<Draft['c']['tabs'][number]> }) {
  return (
    <div className="cz-inspector">
      <h3 className="cz-panel__title">Bottom tab: {tab.label}</h3>
      <div className="cz-row-between">
        <span>{tab.visible ? 'Enabled' : 'Disabled'}{tab.id === 'order' ? ' (always on)' : ''}</span>
        {tab.id !== 'order' && (
          <button type="button" className={`btn btn--sm ${tab.visible ? 'btn--danger' : 'btn--primary'}`}
            onClick={() => patch(t => { t.visible = !t.visible; })}>
            {tab.visible ? 'Disable tab' : 'Enable tab'}
          </button>
        )}
      </div>
      <label className="cz-field"><span>Tab label</span>
        <input className="form-input" value={tab.label} maxLength={20}
          onChange={e => patch(t => { t.label = e.target.value; }, `tab-label-${tab.id}`)} />
      </label>
      <label className="cz-field"><span>Tab icon</span>
        <select className="form-input" value={tab.icon} onChange={e => patch(t => { t.icon = e.target.value; })}>
          {TAB_ICONS.map(i => <option key={i} value={i}>{GLYPHS[i]} {i}</option>)}
        </select>
      </label>
      <SliderField label="Tab font size" value={tab.font} min={9} max={20} unit="px"
        onChange={v => patch(t => { t.font = v; }, `tab-font-${tab.id}`)} />
      <SliderField label="Tab height" value={tab.height} min={44} max={96} unit="px"
        onChange={v => patch(t => { t.height = v; }, `tab-height-${tab.id}`)} />
      <ColorField label="Tab text color" value={tab.textColor}
        onChange={v => patch(t => { t.textColor = v; }, `tab-ct-${tab.id}`)} />
      <ColorField label="Tab background color" value={tab.bgColor}
        onChange={v => patch(t => { t.bgColor = v; }, `tab-cb-${tab.id}`)} />
      <ColorField label="Active tab color" value={tab.activeColor}
        onChange={v => patch(t => { t.activeColor = v; }, `tab-ca-${tab.id}`)} />
      <ColorField label="Tab icon color" value={tab.iconColor}
        onChange={v => patch(t => { t.iconColor = v; }, `tab-ci-${tab.id}`)} />
    </div>
  );
}

function SocialInspector({ social, patch }: { social: Draft['c']['socials'][number]; patch: Patch<Draft['c']['socials'][number]> }) {
  return (
    <div className="cz-inspector">
      <h3 className="cz-panel__title">Social button: {social.label}</h3>
      <div className="cz-row-between">
        <span>{social.visible ? 'Enabled' : 'Disabled · in Disabled list'}</span>
        <button type="button" className={`btn btn--sm ${social.visible ? 'btn--danger' : 'btn--primary'}`}
          onClick={() => patch(s => { s.visible = !s.visible; })}>
          {social.visible ? `Disable ${social.label}` : `Enable ${social.label}`}
        </button>
      </div>
      <p className="cz-hint">Disabling removes it from the customer app and simulation. Enable it any time from the Disabled list. Publish saves it.</p>
      <label className="cz-field"><span>Label</span>
        <input className="form-input" value={social.label} maxLength={24}
          onChange={e => patch(s => { s.label = e.target.value; }, `soc-label-${social.id}`)} />
      </label>
      <label className="cz-field"><span>Icon</span>
        <select className="form-input" value={social.icon} onChange={e => patch(s => { s.icon = e.target.value; })}>
          {SOCIAL_ICONS.map(i => <option key={i} value={i}>{GLYPHS[i]} {i}</option>)}
        </select>
      </label>
      <label className="cz-field"><span>Link instead of category (https, optional)</span>
        <input className="form-input" value={social.target} placeholder="https://…"
          onChange={e => patch(s => { s.target = e.target.value; }, `soc-link-${social.id}`)} />
      </label>
      <ColorField label="Text color" value={social.textColor}
        onChange={v => patch(s => { s.textColor = v; }, `soc-ct-${social.id}`)} />
      <ColorField label="Icon color" value={social.iconColor}
        onChange={v => patch(s => { s.iconColor = v; }, `soc-ci-${social.id}`)} />
      <ColorField label="Background color" value={social.bgColor}
        onChange={v => patch(s => { s.bgColor = v; }, `soc-cb-${social.id}`)} />
    </div>
  );
}

function LegacyPanels({ draft, apply }: {
  draft: Draft; apply: (fn: (d: Draft) => void, key?: string, canonicalSync?: boolean) => void;
}) {
  const c = draft.c;
  return (
    <>
      <details className="cz-details">
        <summary>📰 NEWS ticker</summary>
        <div className="cz-field"><span>Display type</span>
          <NewsTypeChooser value={c.news.mode} onChange={m => apply(d => { d.c.news.mode = m; })} />
        </div>
        <label className="cz-field"><span>Label</span>
          <input className="form-input" value={c.news.label} maxLength={16}
            onChange={e => apply(d => { d.c.news.label = e.target.value; }, 'news-label')} />
        </label>
        <label className="cz-field"><span>Ticker text (empty uses Marquee Text)</span>
          <textarea className="form-input" rows={2} value={c.news.text} maxLength={300}
            onChange={e => apply(d => { d.c.news.text = e.target.value; }, 'news-text')} />
        </label>
        <SliderField label="Speed (seconds, scrolling/fade/typewriter)" value={c.news.speed} min={5} max={60} unit="s"
          onChange={v => apply(d => { d.c.news.speed = v; }, 'news-speed')} />
      </details>

      <details className="cz-details">
        <summary>＋ Profile button</summary>
        <div className="cz-row-between"><span>Visible</span>
          <Toggle checked={c.profileButton.visible} label="Show profile button"
            onChange={v => apply(d => { d.c.profileButton.visible = v; })} />
        </div>
        <label className="cz-field"><span>Label</span>
          <input className="form-input" value={c.profileButton.label} maxLength={24}
            onChange={e => apply(d => { d.c.profileButton.label = e.target.value; }, 'pb-label')} />
        </label>
        <label className="cz-field"><span>Action</span>
          <select className="form-input" value={c.profileButton.action}
            onChange={e => apply(d => { d.c.profileButton.action = e.target.value; })}>
            <option value="deposit">Add funds / Deposit</option>
            <option value="invite">Invite friend</option>
            <option value="url">Custom link</option>
            <option value="order">Order tab</option>
            <option value="history">History tab</option>
            <option value="more">More tab</option>
          </select>
        </label>
        <label className="cz-field"><span>Icon</span>
          <select className="form-input" value={c.profileButton.icon}
            onChange={e => apply(d => { d.c.profileButton.icon = e.target.value; })}>
            {['plus', 'wallet', 'gift', 'star', 'none'].map(i => <option key={i} value={i}>{i}</option>)}
          </select>
        </label>
        {c.profileButton.action === 'url' && (
          <label className="cz-field"><span>Link</span>
            <input className="form-input" value={c.profileButton.url} placeholder="https://…"
              onChange={e => apply(d => { d.c.profileButton.url = e.target.value; }, 'pb-url')} />
          </label>
        )}
      </details>

      <details className="cz-details">
        <summary>🎁 Invite friend</summary>
        <div className="cz-row-between"><span>Enabled</span>
          <Toggle checked={c.invite.enabled} label="Invite friend on or off"
            onChange={v => apply(d => { d.c.invite.enabled = v; })} />
        </div>
        <label className="cz-field"><span>Label</span>
          <input className="form-input" value={c.invite.label} maxLength={40}
            onChange={e => apply(d => { d.c.invite.label = e.target.value; }, 'invite-label')} />
        </label>
        <label className="cz-field"><span>Reward text</span>
          <textarea className="form-input" rows={2} value={c.invite.rewardText} maxLength={200}
            onChange={e => apply(d => { d.c.invite.rewardText = e.target.value; }, 'invite-reward')} />
        </label>
      </details>

      <details className="cz-details">
        <summary>🎛 Features on / off</summary>
        {Object.keys(FEATURE_LABELS).map(key => (
          <div key={key} className="cz-row-between">
            <span>{FEATURE_LABELS[key]}</span>
            <Toggle checked={!!c.features[key]} label={FEATURE_LABELS[key]}
              onChange={v => apply(d => { d.c.features[key] = v; })} />
          </div>
        ))}
        <p className="cz-hint">Maintenance Mode and Users Can Order stay in Settings. Pricing is not changed here.</p>
      </details>
    </>
  );
}

// ─── Inline WYSIWYG editing inside the phone ────────────────────
interface InlineActions {
  apply: (fn: (d: Draft) => void, key?: string, canonicalSync?: boolean) => void;
  patchBlock: (id: string, fn: (b: LayoutBlock) => void, key?: string) => void;
  patchTab: (id: string, fn: (t: Draft['c']['tabs'][number]) => void, key?: string) => void;
  patchSocial: (id: string, fn: (s: Draft['c']['socials'][number]) => void, key?: string) => void;
  onMoveBlock: (id: string, dir: -1 | 1) => void;
  onDuplicateBlock: (id: string) => void;
  onRemoveBlock: (id: string) => void;
  onAddBlock: (type: string, label?: string) => void;
  onSelectElement?: (id: string) => void;
}

function EditableText({ value, onCommit, className, style, multiline }: {
  value: string; onCommit: (v: string) => void; className?: string;
  style?: React.CSSProperties; multiline?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current && ref.current.innerText !== value) {
      ref.current.innerText = value;
    }
  }, [value]);
  return (
    <span
      ref={ref}
      className={`cz-editable ${className || ''}`}
      style={style}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label="Edit text in place"
      title="Tap to type here"
      draggable={false}
      onClick={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      onDragStart={e => e.preventDefault()}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Enter' && !multiline) { e.preventDefault(); (e.target as HTMLElement).blur(); }
      }}
      onBlur={e => {
        const v = e.currentTarget.innerText.replace(/\u00a0/g, ' ').trim();
        if (v !== value) onCommit(v);
        else e.currentTarget.innerText = value;
      }}
    >{value}</span>
  );
}

function MiniColor({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="cz-mini-color" title={label}>
      <input type="color" aria-label={label} value={normalizeHex(value, '#ffd700')}
        onChange={e => onChange(e.target.value)} />
      <span>{label}</span>
      {value && <button type="button" title={`Clear ${label}`} onClick={() => onChange('')}>×</button>}
    </label>
  );
}


// ─── Photo upload (https URL or compressed file -> data URL) ────
function ImageField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [err, setErr] = useState('');
  const upload = (file: File) => {
    setErr('');
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      for (const [max, q] of [[1000, 0.82], [720, 0.75], [480, 0.68]] as const) {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/jpeg', q);
        if (data.length <= 450000) { onChange(data); return; }
      }
      setErr('Photo too large after compression. Use a smaller photo or an https image link.');
    };
    img.onerror = () => { URL.revokeObjectURL(url); setErr('Could not read that photo file.'); };
    img.src = url;
  };
  return (
    <div className="cz-image-field">
      <b>{label}</b>
      {value ? <img src={value} alt="" style={{ width: '100%', maxHeight: 140, objectFit: 'cover', borderRadius: 10, display: 'block', margin: '6px 0' }} /> : null}
      <input className="form-input" aria-label={`${label} https link`} placeholder="https:// image link (optional)"
        value={value.startsWith('data:') ? '' : value} onChange={e => onChange(e.target.value)} />
      <div className="cz-inline__row" style={{ marginTop: 6 }}>
        <label className="btn btn--secondary btn--sm" style={{ cursor: 'pointer' }}>
          📷 Upload photo
          <input type="file" accept="image/*" hidden aria-label={`Upload ${label}`}
            onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
        </label>
        {value && <button type="button" className="btn btn--secondary btn--sm" onClick={() => onChange('')}>Remove photo</button>}
      </div>
      {err && <p className="cz-hint" style={{ color: '#ef4444' }}>{err}</p>}
    </div>
  );
}

const CONTROL_ICONS = ['', 'star', 'wallet', 'gift', 'plus', 'check', 'heart', 'bolt', 'chat', 'phone', 'globe', 'home', 'user', 'card', 'clock', 'menu', 'grid', 'settings', 'help', 'share', 'copy', 'refresh', 'search', 'bell', 'none'];

function ControlEditor({ draft, id, actions, onClose }: {
  draft: Draft; id: string; actions: InlineActions; onClose: () => void;
}) {
  const def = CONTROL_DEFS.find(d => d.id === id);
  const ctl = draft.c.controls?.[id];
  if (!def || !ctl) return null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const patch = (fn: (x: typeof ctl) => void, key?: string) =>
    actions.apply(d => { if (d.c.controls[id]) fn(d.c.controls[id]); }, key);
  return (
    <div className="cz-inline cz-inline--sheet" onClick={stop} onPointerDown={stop}>
      <div className="cz-inline__head"><b>{def.label} · {PAGE_LABELS[def.page]}</b>
        <span><button type="button" title="Close editor" onClick={onClose}>✕</button></span>
      </div>
      <button type="button" className={`btn ${ctl.visible ? 'btn--danger' : 'btn--primary'}`}
        onClick={() => patch(x => { x.visible = !x.visible; })}>
        {ctl.visible ? `🚫 Disable ${def.label} (to Disabled list)` : `✅ Enable ${def.label}`}
      </button>
      <input className="form-input" aria-label="Button label" value={ctl.label} maxLength={60}
        placeholder={`Label (empty = ${def.label})`}
        onChange={e => patch(x => { x.label = e.target.value; }, `ctl-label-${id}`)} />
      <div className="cz-inline__row">
        <select className="form-input" aria-label="Button icon" value={ctl.icon}
          onChange={e => patch(x => { x.icon = e.target.value; })}>
          {CONTROL_ICONS.map(x => <option key={x || 'default'} value={x}>{x || 'default icon'}</option>)}
        </select>
      </div>
      <ImageField label="Button photo" value={ctl.imageUrl}
        onChange={v => patch(x => { x.imageUrl = v; }, `ctl-img-${id}`)} />
      <SliderField label="Font (0 default)" value={ctl.font} min={0} max={28} unit="px"
        onChange={v => patch(x => { x.font = v; }, `ctl-font-${id}`)} />
      <SliderField label="Padding (0 default)" value={ctl.padding} min={0} max={32} unit="px"
        onChange={v => patch(x => { x.padding = v; }, `ctl-pad-${id}`)} />
      <SliderField label="Shape radius (0 default)" value={ctl.radius} min={0} max={40} unit="px"
        onChange={v => patch(x => { x.radius = v; }, `ctl-r-${id}`)} />
      <div className="cz-inline__colors">
        <MiniColor label="Text" value={ctl.textColor} onChange={v => patch(x => { x.textColor = v; }, `ctl-ct-${id}`)} />
        <MiniColor label="Background" value={ctl.bgColor} onChange={v => patch(x => { x.bgColor = v; }, `ctl-cb-${id}`)} />
        <MiniColor label="Border" value={ctl.borderColor} onChange={v => patch(x => { x.borderColor = v; }, `ctl-cbo-${id}`)} />
      </div>
      <p className="cz-hint">Preview in the phone updates now. Done saves the draft, Confirm Publish makes it live for customers in Light and Black.</p>
    </div>
  );
}

function PresetsEditor({ draft, actions }: { draft: Draft; actions: InlineActions }) {
  const presets = draft.c.depositPresets || [];
  const style = draft.c.depositPresetStyle;
  const patchList = (fn: (list: typeof presets) => void, key?: string) =>
    actions.apply(d => fn(d.c.depositPresets), key);
  return (
    <div className="cz-inline__special">
      <b>Amount preset buttons</b>
      <p className="cz-hint">Customers tap a preset to add that amount. Change amount/label, reorder, disable each one, or add your own (example 100, 250, 500, 1000).</p>
      {presets.map((preset, i) => (
        <div key={preset.id} className="cz-inline__row" style={{ alignItems: 'center', opacity: preset.visible ? 1 : 0.55 }}>
          <input className="form-input" type="number" min={1} max={100000} aria-label="Preset amount ETB"
            value={preset.amount} style={{ maxWidth: 110 }}
            onChange={e => patchList(list => { list[i].amount = Math.max(1, Math.min(100000, Number(e.target.value) || 1)); }, `preset-amt-${preset.id}`)} />
          <input className="form-input" aria-label="Preset label" value={preset.label} maxLength={24}
            placeholder={`+${preset.amount}`}
            onChange={e => patchList(list => { list[i].label = e.target.value; }, `preset-label-${preset.id}`)} />
          <button type="button" title="Move left" onClick={() => patchList(list => { const [x] = list.splice(i, 1); list.splice(Math.max(0, i - 1), 0, x); })}>←</button>
          <button type="button" title="Move right" onClick={() => patchList(list => { const [x] = list.splice(i, 1); list.splice(Math.min(list.length, i + 1), 0, x); })}>→</button>
          <button type="button" className={preset.visible ? 'cz-disable-btn' : 'cz-enable-btn'}
            onClick={() => patchList(list => { list[i].visible = !list[i].visible; })}>
            {preset.visible ? 'Disable' : 'Enable'}</button>
          <button type="button" title="Remove preset" onClick={() => patchList(list => { list.splice(i, 1); })}>🗑</button>
        </div>
      ))}
      {presets.length < 12 && (
        <button type="button" className="btn btn--secondary btn--sm"
          onClick={() => patchList(list => list.push({ id: `preset-${Math.random().toString(36).slice(2, 9)}`, amount: 250, label: '', visible: true }))}>
          + Add amount preset</button>
      )}
      <b style={{ display: 'block', marginTop: 10 }}>Preset colours</b>
      <div className="cz-inline__colors">
        <MiniColor label="Text" value={style.textColor} onChange={v => actions.apply(d => { d.c.depositPresetStyle.textColor = v; }, 'preset-ct')} />
        <MiniColor label="Background" value={style.bgColor} onChange={v => actions.apply(d => { d.c.depositPresetStyle.bgColor = v; }, 'preset-cb')} />
        <MiniColor label="Border" value={style.borderColor} onChange={v => actions.apply(d => { d.c.depositPresetStyle.borderColor = v; }, 'preset-cbo')} />
        <MiniColor label="Selected text" value={style.activeTextColor} onChange={v => actions.apply(d => { d.c.depositPresetStyle.activeTextColor = v; }, 'preset-act')} />
        <MiniColor label="Selected bg" value={style.activeBgColor} onChange={v => actions.apply(d => { d.c.depositPresetStyle.activeBgColor = v; }, 'preset-acb')} />
        <MiniColor label="Selected border" value={style.activeBorderColor} onChange={v => actions.apply(d => { d.c.depositPresetStyle.activeBorderColor = v; }, 'preset-acbo')} />
      </div>
      <SliderField label="Preset font (0 default)" value={style.font} min={0} max={24} unit="px"
        onChange={v => actions.apply(d => { d.c.depositPresetStyle.font = v; }, 'preset-font')} />
      <SliderField label="Preset padding (0 default)" value={style.padding} min={0} max={28} unit="px"
        onChange={v => actions.apply(d => { d.c.depositPresetStyle.padding = v; }, 'preset-pad')} />
      <SliderField label="Preset shape radius (0 default)" value={style.radius} min={0} max={40} unit="px"
        onChange={v => actions.apply(d => { d.c.depositPresetStyle.radius = v; }, 'preset-r')} />
    </div>
  );
}

function InlineToolbar({ draft, page, selection, actions, onClose }: {
  draft: Draft; page: PageId; selection: Selection; actions: InlineActions; onClose: () => void;
}) {
  const c = draft.c;
  if (!selection) return null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (selection.kind === 'element' && selection.id.startsWith('control:')) {
    return <ControlEditor draft={draft} id={selection.id.slice('control:'.length)} actions={actions} onClose={onClose} />;
  }
  if (selection.kind === 'element') {
    const h = c.header;
    const id = selection.id;
    const isCustom = id.startsWith('custom:');
    const item = isCustom ? h.customItems.find(i => `custom:${i.id}` === id) : undefined;
    if (isCustom && !item) return null;
    const titles: Record<string, string> = {
      avatar: 'Profile picture', identity: 'Name + balance group', name: 'Name',
      verified: 'Verified sign', balance: 'Balance', profileButton: 'Add Funds button',
      notifications: 'Notification bell', search: 'Search icon',
    };
    const title = item ? `Header icon: ${item.label || item.icon}` : (titles[id] || id);
    const visible = item ? item.visible
      : id === 'avatar' ? h.avatar.visible
      : id === 'identity' ? h.identityVisible
      : id === 'name' ? h.name.visible
      : id === 'verified' ? h.verified.visible
      : id === 'balance' ? h.balance.visible
      : id === 'profileButton' ? c.profileButton.visible
      : id === 'notifications' ? c.features.notifications : c.features.search;
    const patchH = (fn: (x: Draft['c']['header']) => void, key?: string) =>
      actions.apply(d => fn(d.c.header), key);
    const setVisible = (v: boolean) => actions.apply(d => {
      const x = d.c.header;
      if (item) { const it = x.customItems.find(i => i.id === item.id); if (it) it.visible = v; }
      else if (id === 'avatar') x.avatar.visible = v;
      else if (id === 'identity') x.identityVisible = v;
      else if (id === 'name') x.name.visible = v;
      else if (id === 'verified') x.verified.visible = v;
      else if (id === 'balance') x.balance.visible = v;
      else if (id === 'profileButton') d.c.profileButton.visible = v;
      else if (id === 'notifications') d.c.features.notifications = v;
      else if (id === 'search') d.c.features.search = v;
    });
    const identityEl = ['name', 'verified', 'balance'].includes(id);
    const moveEl = (dir: -1 | 1) => patchH(x => {
      if (identityEl) {
        const i = x.identityOrder.indexOf(id);
        x.identityOrder = move(x.identityOrder, i, dir);
      } else {
        const i = x.order.indexOf(id);
        x.order = move(x.order, i, dir);
      }
    });
    const addHeaderIcon = (side: 'left' | 'right') => {
      const nid = `icon-${Math.random().toString(36).slice(2, 9)}`;
      actions.apply(d => {
        d.c.header.customItems.push({ id: nid, visible: true, label: '', icon: 'star',
          action: 'none', url: '', color: '', bgColor: '', size: 22, side });
        if (side === 'left') d.c.header.order.unshift(`custom:${nid}`);
        else d.c.header.order.push(`custom:${nid}`);
      });
      actions.onSelectElement?.(`custom:${nid}`);
    };
    const actionOptions = (<>
      <option value="none">No action</option><option value="deposit">Add funds</option>
      <option value="invite">Invite friend</option><option value="url">Custom link</option>
      <option value="order">Order</option><option value="history">History</option>
      <option value="more">More</option><option value="notifications">Notifications</option>
      <option value="search">Search</option>
    </>);
    return (
      <div className="cz-inline cz-inline--sheet" onClick={stop} onPointerDown={stop} onFocus={e => { const t = e.target as HTMLElement; window.setTimeout(() => t.scrollIntoView({ block: 'nearest' }), 60); }}>
        <div className="cz-inline__head"><b>{title}</b>
          <span>
            <button type="button" title={identityEl ? 'Move up in name/balance group' : 'Move left in header'}
              onClick={() => moveEl(-1)}>{identityEl ? '↑' : '←'}</button>
            <button type="button" title={identityEl ? 'Move down in name/balance group' : 'Move right in header'}
              onClick={() => moveEl(1)}>{identityEl ? '↓' : '→'}</button>
            <button type="button" title={visible ? `Disable ${title} (moves to Disabled list)` : `Enable ${title}`}
              onClick={() => setVisible(!visible)}>{visible ? '🚫' : '✅'}</button>
            <button type="button" title="Close editor" onClick={onClose}>✕</button>
          </span>
        </div>

        {id === 'avatar' && (<>
          <div className="cz-inline__row">
            <select className="form-input" aria-label="Profile picture shape" value={h.avatar.shape}
              onChange={e => patchH(x => { x.avatar.shape = e.target.value as any; })}>
              <option value="circle">Circle</option><option value="rounded">Rounded</option><option value="square">Square</option>
            </select>
          </div>
          <SliderField label="Picture size" value={h.avatar.size} min={28} max={80} unit="px"
            onChange={v => patchH(x => { x.avatar.size = v; }, 'hdr-avatar-size')} />
          <SliderField label="Border width" value={h.avatar.borderWidth} min={0} max={6} unit="px"
            onChange={v => patchH(x => { x.avatar.borderWidth = v; }, 'hdr-avatar-border')} />
          <div className="cz-inline__colors">
            <MiniColor label="Border" value={h.avatar.borderColor} onChange={v => patchH(x => { x.avatar.borderColor = v; }, 'hdr-avatar-bc')} />
            <MiniColor label="Background" value={h.avatar.bgColor} onChange={v => patchH(x => { x.avatar.bgColor = v; }, 'hdr-avatar-bg')} />
          </div>
        </>)}

        {id === 'identity' && (
          <p className="cz-hint">Tap name, verified sign or balance inside the phone to edit each one.
            Move this whole group left/right in the header, or delete/restore it.</p>
        )}

        {id === 'name' && (<>
          <SliderField label="Name font" value={h.name.font} min={10} max={28} unit="px"
            onChange={v => patchH(x => { x.name.font = v; }, 'hdr-name-font')} />
          <div className="cz-inline__colors">
            <MiniColor label="Name color" value={h.name.color} onChange={v => patchH(x => { x.name.color = v; }, 'hdr-name-color')} />
          </div>
        </>)}

        {id === 'verified' && (<>
          <div className="cz-inline__row">
            <select className="form-input" aria-label="Verified icon" value={h.verified.icon}
              onChange={e => patchH(x => { x.verified.icon = e.target.value; })}>
              {['check', 'star', 'shield', 'crown', 'heart', 'bolt'].map(x => <option key={x} value={x}>{x}</option>)}
            </select>
            <select className="form-input" aria-label="Verified position" value={h.verified.position}
              onChange={e => patchH(x => { x.verified.position = e.target.value as any; })}>
              <option value="afterName">Right of name</option>
              <option value="beforeName">Left of name</option>
              <option value="avatarCorner">Profile pic corner</option>
              <option value="ownRow">Own row</option>
            </select>
            <select className="form-input" aria-label="Verified shown when" value={h.verified.showWhen}
              onChange={e => patchH(x => { x.verified.showWhen = e.target.value as any; })}>
              <option value="verified">Phone verified only</option>
              <option value="always">Always show</option>
            </select>
          </div>
          <SliderField label="Sign size" value={h.verified.size} min={10} max={36} unit="px"
            onChange={v => patchH(x => { x.verified.size = v; }, 'hdr-verified-size')} />
          <div className="cz-inline__colors">
            <MiniColor label="Icon" value={h.verified.color} onChange={v => patchH(x => { x.verified.color = v; }, 'hdr-verified-color')} />
            <MiniColor label="Background" value={h.verified.bgColor} onChange={v => patchH(x => { x.verified.bgColor = v; }, 'hdr-verified-bg')} />
          </div>
        </>)}

        {id === 'balance' && (<>
          <div className="cz-inline__row">
            <input className="form-input" aria-label="Balance label" value={h.balance.label} maxLength={24}
              placeholder="Label before amount (optional)"
              onChange={e => patchH(x => { x.balance.label = e.target.value; }, 'hdr-balance-label')} />
            <input className="form-input" aria-label="Balance currency" value={h.balance.currency} maxLength={8}
              placeholder="ETB"
              onChange={e => patchH(x => { x.balance.currency = e.target.value; }, 'hdr-balance-currency')} />
          </div>
          <div className="cz-inline__row">
            <select className="form-input" aria-label="Balance format" value={h.balance.format}
              onChange={e => patchH(x => { x.balance.format = e.target.value as any; })}>
              <option value="2dec">973.63</option><option value="0dec">974</option><option value="compact">Compact</option>
            </select>
            <select className="form-input" aria-label="Balance position" value={h.balance.position}
              onChange={e => patchH(x => { x.balance.position = e.target.value as any; })}>
              <option value="underName">Under name</option>
              <option value="right">Right of name group</option>
              <option value="belowHeader">Below header</option>
            </select>
          </div>
          <SliderField label="Balance font" value={h.balance.font} min={9} max={26} unit="px"
            onChange={v => patchH(x => { x.balance.font = v; }, 'hdr-balance-font')} />
          <div className="cz-inline__colors">
            <MiniColor label="Balance color" value={h.balance.color} onChange={v => patchH(x => { x.balance.color = v; }, 'hdr-balance-color')} />
          </div>
        </>)}

        {id === 'profileButton' && (<>
          <button type="button" className={`btn ${c.profileButton.visible ? 'btn--danger' : 'btn--primary'}`}
            onClick={() => setVisible(!c.profileButton.visible)}>
            {c.profileButton.visible ? '🚫 Disable Add Funds (hide for customers, to Disabled list)' : '✅ Enable Add Funds'}
          </button>
          <div className="cz-inline__row">
            <input className="form-input" aria-label="Profile button label" value={c.profileButton.label} maxLength={24}
              onChange={e => actions.apply(d => { d.c.profileButton.label = e.target.value; }, 'pb-label')} />
            <select className="form-input" aria-label="Profile button action" value={c.profileButton.action}
              onChange={e => actions.apply(d => { d.c.profileButton.action = e.target.value; })}>{actionOptions}</select>
            <select className="form-input" aria-label="Profile button icon" value={c.profileButton.icon}
              onChange={e => actions.apply(d => { d.c.profileButton.icon = e.target.value; })}>
              {['plus', 'wallet', 'gift', 'star', 'none'].map(x => <option key={x} value={x}>{x}</option>)}
            </select>
          </div>
          {c.profileButton.action === 'url' && (
            <input className="form-input" aria-label="Profile button link" value={c.profileButton.url}
              placeholder="https://…" onChange={e => actions.apply(d => { d.c.profileButton.url = e.target.value; }, 'pb-url')} />
          )}
          <ImageField label="Add Funds photo" value={c.profileButton.imageUrl || ''}
            onChange={v => actions.apply(d => { d.c.profileButton.imageUrl = v; }, 'pb-img')} />
          <SliderField label="Button font" value={h.profileButtonStyle.font} min={9} max={22} unit="px"
            onChange={v => patchH(x => { x.profileButtonStyle.font = v; }, 'hdr-pb-font')} />
          <SliderField label="Button radius" value={h.profileButtonStyle.radius} min={0} max={32} unit="px"
            onChange={v => patchH(x => { x.profileButtonStyle.radius = v; }, 'hdr-pb-radius')} />
          <div className="cz-inline__colors">
            <MiniColor label="Text" value={h.profileButtonStyle.color} onChange={v => patchH(x => { x.profileButtonStyle.color = v; }, 'hdr-pb-color')} />
            <MiniColor label="Background" value={h.profileButtonStyle.bgColor} onChange={v => patchH(x => { x.profileButtonStyle.bgColor = v; }, 'hdr-pb-bg')} />
            <MiniColor label="Border" value={h.profileButtonStyle.borderColor} onChange={v => patchH(x => { x.profileButtonStyle.borderColor = v; }, 'hdr-pb-border')} />
          </div>
        </>)}

        {(id === 'notifications' || id === 'search') && (<>
          <button type="button" className={`btn ${visible ? 'btn--danger' : 'btn--primary'}`}
            onClick={() => setVisible(!visible)}>
            {visible ? `🚫 Disable ${title} (to Disabled list)` : `✅ Enable ${title}`}
          </button>
          <SliderField label="Icon size" value={h[id].size} min={14} max={40} unit="px"
            onChange={v => patchH(x => { x[id].size = v; }, `hdr-${id}-size`)} />
          <div className="cz-inline__colors">
            <MiniColor label="Icon" value={h[id].color} onChange={v => patchH(x => { x[id].color = v; }, `hdr-${id}-color`)} />
            <MiniColor label="Background" value={h[id].bgColor} onChange={v => patchH(x => { x[id].bgColor = v; }, `hdr-${id}-bg`)} />
          </div>
        </>)}

        {item && (<>
          <div className="cz-inline__row">
            <input className="form-input" aria-label="Header icon label" value={item.label} maxLength={24}
              placeholder="Label (optional)"
              onChange={e => patchH(x => { const it = x.customItems.find(i => i.id === item.id); if (it) it.label = e.target.value; }, `hdr-item-label-${item.id}`)} />
            <select className="form-input" aria-label="Header icon" value={item.icon}
              onChange={e => patchH(x => { const it = x.customItems.find(i => i.id === item.id); if (it) it.icon = e.target.value; })}>
              {HEADER_ICONS.map(x => <option key={x} value={x}>{x}</option>)}
            </select>
          </div>
          <div className="cz-inline__row">
            <select className="form-input" aria-label="Header icon action" value={item.action}
              onChange={e => patchH(x => { const it = x.customItems.find(i => i.id === item.id); if (it) it.action = e.target.value; })}>{actionOptions}</select>
            <select className="form-input" aria-label="Header icon side" value={item.side}
              onChange={e => patchH(x => {
                const it = x.customItems.find(i => i.id === item.id); if (!it) return;
                it.side = e.target.value as 'left' | 'right';
                x.order = x.order.filter(o => o !== `custom:${item.id}`);
                if (it.side === 'left') x.order.unshift(`custom:${item.id}`); else x.order.push(`custom:${item.id}`);
              })}>
              <option value="left">Left side</option><option value="right">Right side</option>
            </select>
          </div>
          {item.action === 'url' && (
            <input className="form-input" aria-label="Header icon link" value={item.url} placeholder="https://…"
              onChange={e => patchH(x => { const it = x.customItems.find(i => i.id === item.id); if (it) it.url = e.target.value; }, `hdr-item-url-${item.id}`)} />
          )}
          <SliderField label="Icon size" value={item.size} min={14} max={40} unit="px"
            onChange={v => patchH(x => { const it = x.customItems.find(i => i.id === item.id); if (it) it.size = v; }, `hdr-item-size-${item.id}`)} />
          <div className="cz-inline__colors">
            <MiniColor label="Icon" value={item.color} onChange={v => patchH(x => { const it = x.customItems.find(i => i.id === item.id); if (it) it.color = v; }, `hdr-item-color-${item.id}`)} />
            <MiniColor label="Background" value={item.bgColor} onChange={v => patchH(x => { const it = x.customItems.find(i => i.id === item.id); if (it) it.bgColor = v; }, `hdr-item-bg-${item.id}`)} />
          </div>
          <button type="button" className="btn btn--danger btn--sm"
            onClick={() => { patchH(x => {
              x.customItems = x.customItems.filter(i => i.id !== item.id);
              x.order = x.order.filter(o => o !== `custom:${item.id}`);
            }); onClose(); }}>
            Remove this icon permanently
          </button>
        </>)}

        <div className="cz-inline__row">
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => addHeaderIcon('left')}>
            + New icon left
          </button>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => addHeaderIcon('right')}>
            + New icon right
          </button>
        </div>
        <button type="button" className={visible ? 'btn btn--danger btn--sm' : 'btn btn--primary btn--sm'}
          onClick={() => setVisible(!visible)}>
          {visible ? `🚫 Disable ${title} (to Disabled list)` : `✅ Enable ${title}`}
        </button>
      </div>
    );
  }


  if (selection.kind === 'tab') {
    const tab = c.tabs.find(t => t.id === selection.id);
    if (!tab) return null;
    const i = c.tabs.findIndex(t => t.id === tab.id);
    const patch = (fn: (t: typeof tab) => void, key?: string) => actions.patchTab(tab.id, fn, key);
    return (
      <div className="cz-inline cz-inline--sheet" onClick={stop} onPointerDown={stop} onFocus={e => { const t = e.target as HTMLElement; window.setTimeout(() => t.scrollIntoView({ block: 'nearest' }), 60); }}>
        <div className="cz-inline__head"><b>Tab: {tab.label}</b>
          <span>
            <button type="button" title="Move tab left" onClick={() => actions.apply(d => { d.c.tabs = move(d.c.tabs, i, -1); })}>←</button>
            <button type="button" title="Move tab right" onClick={() => actions.apply(d => { d.c.tabs = move(d.c.tabs, i, 1); })}>→</button>
            {tab.id !== 'order' && <button type="button" title={tab.visible ? 'Disable tab (moves to Disabled list)' : 'Enable tab'}
              onClick={() => patch(t => { t.visible = !t.visible; })}>{tab.visible ? '🚫' : '✅'}</button>}
            <button type="button" title="Close editor" onClick={onClose}>✕</button>
          </span>
        </div>
        <div className="cz-inline__row">
          <input className="form-input" aria-label="Tab label" value={tab.label} maxLength={20}
            onChange={e => patch(t => { t.label = e.target.value; }, `tab-label-${tab.id}`)} />
          <select className="form-input" aria-label="Tab icon" value={tab.icon}
            onChange={e => patch(t => { t.icon = e.target.value; })}>
            {TAB_ICONS.map(x => <option key={x} value={x}>{GLYPHS[x]} {x}</option>)}
          </select>
        </div>
        <SliderField label="Font" value={tab.font} min={9} max={20} unit="px"
          onChange={v => patch(t => { t.font = v; }, `tab-font-${tab.id}`)} />
        <SliderField label="Height" value={tab.height} min={44} max={96} unit="px"
          onChange={v => patch(t => { t.height = v; }, `tab-height-${tab.id}`)} />
        <div className="cz-inline__colors">
          <MiniColor label="Text" value={tab.textColor} onChange={v => patch(t => { t.textColor = v; }, `tab-ct-${tab.id}`)} />
          <MiniColor label="Background" value={tab.bgColor} onChange={v => patch(t => { t.bgColor = v; }, `tab-cb-${tab.id}`)} />
          <MiniColor label="Active" value={tab.activeColor} onChange={v => patch(t => { t.activeColor = v; }, `tab-ca-${tab.id}`)} />
          <MiniColor label="Icon" value={tab.iconColor} onChange={v => patch(t => { t.iconColor = v; }, `tab-ci-${tab.id}`)} />
        </div>
        {tab.id !== 'order' && (
          <button type="button" className={`btn btn--sm ${tab.visible ? 'btn--danger' : 'btn--primary'}`}
            onClick={() => patch(t => { t.visible = !t.visible; })}>
            {tab.visible ? `🚫 Disable ${tab.label} tab` : `✅ Enable ${tab.label} tab`}
          </button>
        )}
      </div>
    );
  }

  if (selection.kind === 'social') {
    const social = c.socials.find(s => s.id === selection.id);
    if (!social) return null;
    const i = c.socials.findIndex(s => s.id === social.id);
    const patch = (fn: (s: typeof social) => void, key?: string) => actions.patchSocial(social.id, fn, key);
    return (
      <div className="cz-inline cz-inline--sheet" onClick={stop} onPointerDown={stop} onFocus={e => { const t = e.target as HTMLElement; window.setTimeout(() => t.scrollIntoView({ block: 'nearest' }), 60); }}>
        <div className="cz-inline__head"><b>Social: {social.label}</b>
          <span>
            <button type="button" title="Move left" onClick={() => actions.apply(d => { d.c.socials = move(d.c.socials, i, -1); })}>←</button>
            <button type="button" title="Move right" onClick={() => actions.apply(d => { d.c.socials = move(d.c.socials, i, 1); })}>→</button>
            <button type="button" title={social.visible ? 'Disable social (moves to Disabled list)' : 'Enable social'}
              onClick={() => patch(s => { s.visible = !s.visible; })}>{social.visible ? '🚫' : '✅'}</button>
            <button type="button" title="Close editor" onClick={onClose}>✕</button>
          </span>
        </div>
        <div className="cz-inline__row">
          <input className="form-input" aria-label="Social label" value={social.label} maxLength={24}
            onChange={e => patch(s => { s.label = e.target.value; }, `soc-label-${social.id}`)} />
          <select className="form-input" aria-label="Social icon" value={social.icon}
            onChange={e => patch(s => { s.icon = e.target.value; })}>
            {SOCIAL_ICONS.map(x => <option key={x} value={x}>{GLYPHS[x]} {x}</option>)}
          </select>
        </div>
        <input className="form-input" aria-label="Social link" value={social.target}
          placeholder="https link instead of category (optional)"
          onChange={e => patch(s => { s.target = e.target.value; }, `soc-link-${social.id}`)} />
        <div className="cz-inline__colors">
          <MiniColor label="Text" value={social.textColor} onChange={v => patch(s => { s.textColor = v; }, `soc-ct-${social.id}`)} />
          <MiniColor label="Icon" value={social.iconColor} onChange={v => patch(s => { s.iconColor = v; }, `soc-ci-${social.id}`)} />
          <MiniColor label="Background" value={social.bgColor} onChange={v => patch(s => { s.bgColor = v; }, `soc-cb-${social.id}`)} />
        </div>
        <button type="button" className={`btn btn--sm ${social.visible ? 'btn--danger' : 'btn--primary'}`}
          onClick={() => patch(s => { s.visible = !s.visible; })}>
          {social.visible ? `🚫 Disable ${social.label} (to Disabled list)` : `✅ Enable ${social.label}`}
        </button>
      </div>
    );
  }

  const block = c.layout.pages[page].find(b => b.id === selection.id);
  if (!block) return null;
  const patch = (fn: (b: LayoutBlock) => void, key?: string) => actions.patchBlock(block.id, fn, key);
  const custom = isCustomBlock(block.type);
  const hasText = custom || ['news', 'invite', 'verify', 'promote', 'contact', 'terms'].includes(block.type);
  return (
    <div className="cz-inline cz-inline--sheet" onClick={stop} onPointerDown={stop} onFocus={e => { const t = e.target as HTMLElement; window.setTimeout(() => t.scrollIntoView({ block: 'nearest' }), 60); }}>
      <div className="cz-inline__head"><b>{block.label}</b>
        <span>
          <button type="button" title="Move up" onClick={() => actions.onMoveBlock(block.id, -1)}>↑</button>
          <button type="button" title="Move down" onClick={() => actions.onMoveBlock(block.id, 1)}>↓</button>
          {block.type !== 'theme' && <button type="button" title={block.visible ? 'Disable block (moves to Disabled list)' : 'Enable block'}
            onClick={() => patch(b => { b.visible = !b.visible; })}>{block.visible ? '🚫' : '✅'}</button>}
          {custom && <button type="button" title="Duplicate block" onClick={() => actions.onDuplicateBlock(block.id)}>⧉</button>}
          {block.type !== 'theme' && <button type="button" title="Delete block from customer app (restore from + library)" onClick={() => actions.onRemoveBlock(block.id)}>🗑</button>}
          <button type="button" title="Close editor" onClick={onClose}>✕</button>
        </span>
      </div>
      <input className="form-input" aria-label="Block label" value={block.label} maxLength={60}
        onChange={e => patch(b => { b.label = e.target.value; }, `label-${block.id}`)} />
      {hasText && (
        <textarea className="form-input" aria-label="Block text" rows={2} value={block.text} maxLength={500}
          placeholder={block.type === 'news' ? 'NEWS text (empty uses ticker text)' : 'Text shown to customers'}
          onChange={e => patch(b => { b.text = e.target.value; }, `text-${block.id}`)} />
      )}
      {(custom || block.type === 'promote' || block.type === 'contact') && (
        <input className="form-input" aria-label="Block link" value={block.url} placeholder="https link (optional)"
          onChange={e => patch(b => { b.url = e.target.value; }, `url-${block.id}`)} />
      )}
      {block.type === 'header' && (
        <div className="cz-inline__special">
          <b>Profile button</b>
          <div className="cz-inline__row">
            <input className="form-input" aria-label="Profile button label" value={c.profileButton.label} maxLength={24}
              onChange={e => actions.apply(d => { d.c.profileButton.label = e.target.value; }, 'pb-label')} />
            <select className="form-input" aria-label="Profile button action" value={c.profileButton.action}
              onChange={e => actions.apply(d => { d.c.profileButton.action = e.target.value; })}>
              <option value="deposit">Add funds</option><option value="invite">Invite friend</option>
              <option value="url">Custom link</option><option value="order">Order</option>
              <option value="history">History</option><option value="more">More</option>
            </select>
            <select className="form-input" aria-label="Profile button icon" value={c.profileButton.icon}
              onChange={e => actions.apply(d => { d.c.profileButton.icon = e.target.value; })}>
              {['plus', 'wallet', 'gift', 'star', 'none'].map(x => <option key={x} value={x}>{x}</option>)}
            </select>
            <button type="button" className={`btn btn--sm ${c.profileButton.visible ? 'btn--danger' : 'btn--primary'}`}
              onClick={() => actions.apply(d => { d.c.profileButton.visible = !d.c.profileButton.visible; })}>
              {c.profileButton.visible ? '🚫 Disable Add Funds (to Disabled list)' : '✅ Enable Add Funds'}
            </button>
          </div>
          {c.profileButton.action === 'url' && (
            <input className="form-input" aria-label="Profile button link" value={c.profileButton.url} placeholder="https://…"
              onChange={e => actions.apply(d => { d.c.profileButton.url = e.target.value; }, 'pb-url')} />
          )}
          <ImageField label="Add Funds photo" value={c.profileButton.imageUrl || ''}
            onChange={v => actions.apply(d => { d.c.profileButton.imageUrl = v; }, 'pb-img')} />
          <p className="cz-hint">Tap profile pic, name, verified sign, balance, Add Funds, bell or search
            inside the phone to edit/move/resize/delete each one.</p>
          <div className="cz-inline__row">
            <button type="button" className="btn btn--secondary btn--sm"
              onClick={() => actions.apply(d => { d.c.features.notifications = !d.c.features.notifications; })}>
              Bell {c.features.notifications ? 'on' : 'off'}
            </button>
            <button type="button" className="btn btn--secondary btn--sm"
              onClick={() => actions.apply(d => { d.c.features.search = !d.c.features.search; })}>
              Search {c.features.search ? 'on' : 'off'}
            </button>
          </div>
        </div>
      )}
      {block.type === 'amount' && <PresetsEditor draft={draft} actions={actions} />}
      {custom && (
        <ImageField label={block.type === 'photo' ? 'Photo' : 'Button/block photo'} value={block.imageUrl || ''}
          onChange={v => patch(b => { b.imageUrl = v; }, `img-${block.id}`)} />
      )}
      {page === 'history' && ['orders', 'search', 'filters'].includes(block.type) && (
        <div className="cz-inline__special">
          <b>History colors · empty uses natural colors</b>
          <HistoryColorsEditor compact colors={c.historyColors} primary={draft.primary} secondary={draft.secondary} mode={draft.editingMode}
            patch={(key, v) => actions.apply(d => { d.c.historyColors[key] = v; }, `history-color-${key}`)}
            reset={() => actions.apply(d => { d.c.historyColors = { ...DEFAULT_HISTORY_COLORS }; })} />
        </div>
      )}
      {block.type === 'news' && (
        <div className="cz-inline__special">
          <b>NEWS display type</b>
          <NewsTypeChooser value={c.news.mode} onChange={m => actions.apply(d => { d.c.news.mode = m; })} />
          <div className="cz-inline__row">
            <input className="form-input" aria-label="NEWS label" value={c.news.label} maxLength={16}
              onChange={e => actions.apply(d => { d.c.news.label = e.target.value; }, 'news-label')} />
          </div>
          <textarea className="form-input" aria-label="NEWS text" rows={2} value={c.news.text} maxLength={300}
            placeholder="Message text (empty uses Marquee Text)"
            onChange={e => actions.apply(d => { d.c.news.text = e.target.value; }, 'news-text')} />
          {['scrolling','fade','typewriter'].includes(c.news.mode) && (
            <SliderField label="Speed (seconds)" value={c.news.speed} min={5} max={60} unit="s"
              onChange={v => actions.apply(d => { d.c.news.speed = v; }, 'news-speed')} />
          )}
        </div>
      )}
      {block.type === 'theme' && (
        <div className="cz-inline__special">
          <b>Theme · always on</b>
          <p className="cz-hint">Customers always see Auto Telegram / Light / Black in More, in both Black and Light variants. This block cannot be disabled or deleted.</p>
        </div>
      )}
      {block.type === 'invite' && (
        <div className="cz-inline__special">
          <b>Invite friend</b>
          <div className="cz-inline__row">
            <button type="button" className="btn btn--secondary btn--sm"
              onClick={() => actions.apply(d => { d.c.invite.enabled = !d.c.invite.enabled; })}>
              Invite {c.invite.enabled ? 'on' : 'off'}
            </button>
            <input className="form-input" aria-label="Invite reward text" value={c.invite.rewardText} maxLength={200}
              placeholder="Reward text"
              onChange={e => actions.apply(d => { d.c.invite.rewardText = e.target.value; }, 'invite-reward')} />
          </div>
        </div>
      )}
      <div className="cz-inline__align" role="group" aria-label="Align block">
        {(['left', 'center', 'right'] as const).map(a => (
          <button key={a} type="button" className={block.align === a ? 'cz-inline__align--active' : ''}
            onClick={() => patch(b => { b.align = a; })}>{a}</button>
        ))}
      </div>
      <SliderField label="Font" value={block.font} min={9} max={36} unit="px"
        onChange={v => patch(b => { b.font = v; }, `f-${block.id}`)} />
      <SliderField label="Width" value={block.width} min={40} max={100} unit="%"
        onChange={v => patch(b => { b.width = v; }, `w-${block.id}`)} />
      <SliderField label="Height (0 auto)" value={block.height} min={0} max={400} unit="px"
        onChange={v => patch(b => { b.height = v; }, `h-${block.id}`)} />
      <SliderField label="Padding" value={block.padding} min={0} max={40} unit="px"
        onChange={v => patch(b => { b.padding = v; }, `p-${block.id}`)} />
      <SliderField label="Radius" value={block.radius} min={0} max={40} unit="px"
        onChange={v => patch(b => { b.radius = v; }, `r-${block.id}`)} />
      <div className="cz-inline__colors">
        <MiniColor label="Text" value={block.colors.text} onChange={v => patch(b => { b.colors.text = v; }, `ct-${block.id}`)} />
        <MiniColor label="Background" value={block.colors.bg} onChange={v => patch(b => { b.colors.bg = v; }, `cb-${block.id}`)} />
        <MiniColor label="Border" value={block.colors.border} onChange={v => patch(b => { b.colors.border = v; }, `cbo-${block.id}`)} />
        <MiniColor label="Accent" value={block.colors.accent} onChange={v => patch(b => { b.colors.accent = v; }, `ca-${block.id}`)} />
        <MiniColor label="Icon" value={block.colors.icon} onChange={v => patch(b => { b.colors.icon = v; }, `ci-${block.id}`)} />
      </div>
    </div>
  );
}

// ─── Phone simulation ───────────────────────────────────────────
function PhoneSimulation({ draft, preview, page, showHidden, selection, missingFunctional,
  onSelectBlock, onSelectTab, onSelectSocial, onClearSelection, onDragStart, onDragOver, onDragEnd, ...actions }: {
  draft: Draft; preview: PreviewData; page: PageId; showHidden: boolean; selection: Selection;
  missingFunctional: { type: string; label: string }[];
  onSelectBlock: (id: string) => void; onSelectTab: (id: string) => void; onSelectSocial: (id: string) => void; onClearSelection: () => void;
  onDragStart: (id: string) => void; onDragOver: (id: string) => void; onDragEnd: () => void;
} & InlineActions) {
  const c = draft.c;
  const style = c.layout.pageStyles[page];
  const visibleTabs = c.tabs.filter(t => t.visible && (t.id !== 'deposit' || c.features.deposit));
  const [addOpen, setAddOpen] = useState(false);
  const [simSheet, setSimSheet] = useState<null | 'category' | 'service' | 'search' | 'notifications' | 'verify' | 'withdraw'>(null);
  const screenRef = useRef<HTMLDivElement>(null);

  // Keep the edited block visible: when selection changes (or the editor
  // sheet shrinks the preview), scroll it to the centre of the phone
  // screen instead of leaving it under the editor / footer.
  useEffect(() => {
    if (!selection) return;
    const timer = window.setTimeout(() => {
      const screen = screenRef.current;
      if (!screen) return;
      const selector = selection.kind === 'block' ? `[data-cz-block="${selection.id}"]`
        : selection.kind === 'social' ? `[data-cz-social="${selection.id}"]`
        : selection.kind === 'element' ? `[data-cz-element="${selection.id}"]`
        : null;
      const el = selector ? screen.querySelector(selector) as HTMLElement | null : null;
      if (!el) return;
      const screenRect = screen.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const top = screen.scrollTop + (elRect.top - screenRect.top)
        - Math.max(0, (screen.clientHeight - elRect.height) / 2);
      screen.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [selection, page]);

  const startResize = (e: React.PointerEvent, block: LayoutBlock, mode: 'width' | 'height' | 'both') => {
    e.preventDefault(); e.stopPropagation();
    onSelectBlock(block.id);
    const startX = e.clientX; const startY = e.clientY;
    const startW = block.width; const startH = block.height;
    const startFont = block.font;
    const screenW = screenRef.current?.clientWidth || 340;
    const moveFn = (ev: PointerEvent) => {
      actions.patchBlock(block.id, b => {
        if (mode !== 'height') {
          b.width = Math.max(40, Math.min(100, Math.round(startW + ((ev.clientX - startX) / screenW) * 100)));
        }
        if (mode !== 'width') {
          b.height = Math.max(0, Math.min(400, Math.round(startH + (ev.clientY - startY))));
        }
        if (mode === 'both' && ev.shiftKey) {
          b.font = Math.max(9, Math.min(36, Math.round(startFont + (ev.clientY - startY) / 8)));
        }
      }, `resize-${block.id}`);
    };
    const upFn = () => {
      window.removeEventListener('pointermove', moveFn);
      window.removeEventListener('pointerup', upFn);
    };
    window.addEventListener('pointermove', moveFn);
    window.addEventListener('pointerup', upFn);
  };

  const startTouchDrag = (e: React.PointerEvent, id: string) => {
    e.preventDefault(); e.stopPropagation();
    onSelectBlock(id); onDragStart(id);
    const moveFn = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)
        ?.closest?.('[data-cz-block]') as HTMLElement | null;
      const overId = el?.dataset.czBlock;
      if (overId && overId !== id) onDragOver(overId);
    };
    const upFn = () => {
      window.removeEventListener('pointermove', moveFn);
      window.removeEventListener('pointerup', upFn);
      onDragEnd();
    };
    window.addEventListener('pointermove', moveFn);
    window.addEventListener('pointerup', upFn);
  };

  return (
    <div className="cz-phone">
      <div className="cz-phone__notch" />
      <div className="cz-phone__status"><span>9:41</span><span>{RESELLER_NAME}</span><span>▂▄▆</span></div>
      <div ref={screenRef} data-theme={draft.editingMode} className="cz-phone__screen cz-customer" style={{
        background: style.bg || (draft.editingMode === 'light' ? '#fff7ed' : '#080d19'),
        color: ensureContrast(style.text, style.bg || (draft.editingMode === 'light' ? '#fff7ed' : '#080d19'), 4.5, readableTextOn(style.bg || '#080d19')),
        padding: style.padding ? `${Math.min(style.padding, 12)}px 0` : 0, gap: style.gap || 0,
        ['--sim-bg' as any]: style.bg || '#080d19',
        ['--sim-text' as any]: ensureContrast(style.text, style.bg || '#080d19', 4.5, readableTextOn(style.bg || '#080d19')),
        ['--sim-muted' as any]: mutedOn(style.bg || '#080d19'),
        ['--sim-card' as any]: isLightColor(style.bg || '#080d19') ? '#ffffff' : 'rgba(18,26,43,.72)',
        ['--sim-border' as any]: isLightColor(style.bg || '#080d19') ? 'rgba(120,53,15,.20)' : 'rgba(255,255,255,.12)',
        ['--brand-primary' as any]: draft.primary,
        ['--brand-secondary' as any]: draft.secondary,
        ...historyColorCssVars(c.historyColors, draft.primary, draft.secondary, draft.editingMode),
        ...shapeCssVars(c.shapes),
        ['--brand-primary-text' as any]: readableTextOn(draft.primary),
        ['--brand-secondary-text' as any]: readableTextOn(draft.secondary),
        ['--page-bg' as any]: style.bg || '#080d19',
        ['--page-text' as any]: ensureContrast(style.text, style.bg || '#080d19', 4.5, readableTextOn(style.bg || '#080d19')),
        ['--page-muted' as any]: mutedOn(style.bg || '#080d19'),
        ['--page-card' as any]: isLightColor(style.bg || '#080d19') ? '#ffffff' : 'rgba(18,26,43,.72)',
        ['--page-card-text' as any]: ensureContrast(style.text, isLightColor(style.bg || '#080d19') ? '#ffffff' : '#101827', 4.5, readableTextOn(isLightColor(style.bg || '#080d19') ? '#ffffff' : '#101827')),
        ['--page-card-muted' as any]: mutedOn(isLightColor(style.bg || '#080d19') ? '#ffffff' : '#101827'),
        ['--page-border' as any]: isLightColor(style.bg || '#080d19') ? 'rgba(120,53,15,.18)' : 'rgba(255,255,255,.10)',
        ['--page-icon-bg' as any]: isLightColor(style.bg || '#080d19') ? '#ffffff' : 'rgba(18,26,43,.72)',
        ['--text-main' as any]: ensureContrast(style.text, style.bg || '#080d19', 4.5, readableTextOn(style.bg || '#080d19')),
        ['--text-muted' as any]: mutedOn(style.bg || '#080d19'),
        ['--surface-glass' as any]: isLightColor(style.bg || '#080d19') ? '#ffffff' : 'rgba(18,26,43,.72)',
        ['--surface-elevated' as any]: isLightColor(style.bg || '#080d19') ? '#fff7ed' : 'rgba(26,37,60,.85)',
        ['--surface-glass-border' as any]: isLightColor(style.bg || '#080d19') ? 'rgba(120,53,15,.18)' : 'rgba(255,255,255,.10)',
        ['--tg-theme-bg-color' as any]: isLightColor(style.bg || '#080d19') ? '#ffffff' : '#101827',
        ['--tg-theme-text-color' as any]: ensureContrast(style.text, isLightColor(style.bg || '#080d19') ? '#ffffff' : '#101827', 4.5, readableTextOn(isLightColor(style.bg || '#080d19') ? '#ffffff' : '#101827')),
        ['--tg-theme-hint-color' as any]: mutedOn(isLightColor(style.bg || '#080d19') ? '#ffffff' : '#101827'),
        ['--tg-theme-secondary-bg-color' as any]: style.bg || '#080d19',
      }}>
        {c.layout.pages[page]
          .filter(b => b.visible || b.type === 'theme' || showHidden)
          .map(b => {
            const selected = selection?.kind === 'block' && selection.id === b.id;
            return (
            <div
              key={b.id}
              data-cz-block={b.id} data-cz-type={b.type}
              draggable={!selected}
              onDragStart={e => { e.stopPropagation(); onDragStart(b.id); }}
              onDragOver={e => { e.preventDefault(); onDragOver(b.id); }}
              onDragEnd={onDragEnd}
              onClick={e => { e.stopPropagation(); onSelectBlock(b.id); }}
              className={`cz-block ${selected ? 'cz-block--selected' : ''} ${b.visible ? '' : 'cz-block--ghost'}`}
              style={{
                width: `${b.width}%`, maxWidth: '100%', boxSizing: 'border-box', marginInline: 'auto',
                marginTop: b.margin, marginBottom: b.margin,
                height: b.type === 'socials' ? undefined : b.height || undefined, minHeight: b.type === 'socials' ? undefined : b.height || undefined,
                // Functional mock already is the one customer card; wrapper
                // stays flat so simulation has no double border/padding.
                padding: isCustomBlock(b.type) ? b.padding || undefined : 0,
                borderRadius: isCustomBlock(b.type) ? b.radius || undefined : undefined, lineHeight: 1.3,
                zoom: b.type !== 'socials' && b.font && b.font !== 14 ? b.font / 14 : undefined,
                textAlign: b.align, overflowWrap: 'anywhere',
                color: b.colors.text ? ensureContrast(b.colors.text, b.colors.bg || style.bg || '#080d19', 4.5, readableTextOn(b.colors.bg || style.bg || '#080d19')) : undefined,
                background: isCustomBlock(b.type) ? b.colors.bg || undefined : 'transparent',
                border: isCustomBlock(b.type) && b.colors.border ? `1px solid ${b.colors.border}` : undefined,
                overflow: isCustomBlock(b.type) && (b.height || b.radius || b.colors.bg || b.colors.border) ? 'hidden' : undefined,
                ['--block-text' as any]: b.colors.text || undefined,
                ['--block-bg' as any]: b.colors.bg || undefined,
                ['--block-border' as any]: b.colors.border || undefined,
                ['--block-accent' as any]: b.colors.accent || undefined,
                ['--block-icon' as any]: b.colors.icon || undefined,
                ['--block-padding' as any]: b.padding ? `${b.padding}px` : undefined,
                ['--block-radius' as any]: b.radius ? `${b.radius}px` : undefined,
                ['--blk-accent' as any]: ensureContrast(b.colors.accent || draft.secondary, b.colors.bg || style.bg || '#080d19', 3.5, draft.secondary),
                ['--blk-icon' as any]: ensureContrast(b.colors.icon || b.colors.accent || draft.secondary, b.colors.bg || style.bg || '#080d19', 3.5, draft.secondary),
              }}
              title={`${b.label} — tap to edit inside the phone`}
            >
              {selected && (
                <>
                  <button type="button" className="cz-handle cz-handle--drag" title="Drag to move block"
                    aria-label={`Drag ${b.label} to move`}
                    onPointerDown={e => startTouchDrag(e, b.id)}
                    onClick={e => e.stopPropagation()}>⠿</button>
                  <span className="cz-handle cz-handle--right" title="Drag to resize width"
                    onPointerDown={e => startResize(e, b, 'width')} />
                  <span className="cz-handle cz-handle--bottom" title="Drag to resize height"
                    onPointerDown={e => startResize(e, b, 'height')} />
                  <span className="cz-handle cz-handle--corner" title="Drag to resize width and height (Shift = font)"
                    onPointerDown={e => startResize(e, b, 'both')} />
                  <span className="cz-block__tag">{b.label}</span>
                </>
              )}
              {!b.visible && b.type !== 'theme' && <div className="cz-block__ghostlabel">hidden · {b.label}</div>}
              <BlockMock block={b} draft={draft} preview={preview} selection={selection}
                onSelectSocial={onSelectSocial} actions={actions} />
            </div>
            );
          })}
        {!c.layout.pages[page].some(b => b.visible || showHidden) && (
          <div className="cz-phone__empty">Empty page — tap + to add a block.</div>
        )}
      </div>

      <button type="button" className="cz-add-fab" title="Add block inside this page"
        aria-label="Add block" onClick={() => setAddOpen(v => !v)}>+</button>
      {addOpen && (
        <div className="cz-add-menu" onClick={e => e.stopPropagation()}>
          <b>Add to {PAGE_LABELS[page]}</b>
          <b>Preview sheet (exact customer modal)</b>
          {(['category','service','search','notifications','verify','withdraw'] as const).map(k => (
            <button key={k} type="button" onClick={() => { setSimSheet(k); setAddOpen(false); }}>👁 {k} sheet</button>
          ))}
          {CUSTOM_BLOCK_TYPES.map(t => (
            <button key={t.type} type="button"
              onClick={() => { actions.onAddBlock(t.type); setAddOpen(false); }}>+ {t.label}</button>
          ))}
          {missingFunctional.map(f => (
            <button key={f.type} type="button"
              onClick={() => { actions.onAddBlock(f.type, f.label); setAddOpen(false); }}>+ {f.label}</button>
          ))}
          <b>Disabled list · enable</b>
          {c.layout.pages[page].filter(b => !b.visible && b.type !== 'theme').map(b => (
            <button key={b.id} type="button" onClick={() => { actions.patchBlock(b.id, x => { x.visible = true; }); setAddOpen(false); }}>
              ↩ {b.label}
            </button>
          ))}
          <b>Header profile</b>
          <button type="button" onClick={() => {
            const nid = `icon-${Math.random().toString(36).slice(2, 9)}`;
            actions.apply(d => {
              d.c.header.customItems.push({ id: nid, visible: true, label: '', icon: 'star', action: 'none', url: '', color: '', bgColor: '', size: 22, side: 'right' });
              d.c.header.order.push(`custom:${nid}`);
            });
            actions.onSelectElement?.(`custom:${nid}`); setAddOpen(false);
          }}>+ New header icon (right)</button>
          <button type="button" onClick={() => {
            const nid = `icon-${Math.random().toString(36).slice(2, 9)}`;
            actions.apply(d => {
              d.c.header.customItems.push({ id: nid, visible: true, label: '', icon: 'star', action: 'none', url: '', color: '', bgColor: '', size: 22, side: 'left' });
              d.c.header.order.unshift(`custom:${nid}`);
            });
            actions.onSelectElement?.(`custom:${nid}`); setAddOpen(false);
          }}>+ New header icon (left)</button>
          {!c.header.avatar.visible && <button type="button" onClick={() => { actions.apply(d => { d.c.header.avatar.visible = true; }); setAddOpen(false); }}>↩ Profile picture</button>}
          {!c.header.identityVisible && <button type="button" onClick={() => { actions.apply(d => { d.c.header.identityVisible = true; }); setAddOpen(false); }}>↩ Name + balance group</button>}
          {!c.header.name.visible && <button type="button" onClick={() => { actions.apply(d => { d.c.header.name.visible = true; }); setAddOpen(false); }}>↩ Name</button>}
          {!c.header.verified.visible && <button type="button" onClick={() => { actions.apply(d => { d.c.header.verified.visible = true; }); setAddOpen(false); }}>↩ Verified sign</button>}
          {!c.header.balance.visible && <button type="button" onClick={() => { actions.apply(d => { d.c.header.balance.visible = true; }); setAddOpen(false); }}>↩ Balance</button>}
          {c.header.customItems.filter(i => !i.visible).map(i => (
            <button key={i.id} type="button" onClick={() => { actions.apply(d => { const it = d.c.header.customItems.find(x => x.id === i.id); if (it) it.visible = true; }); setAddOpen(false); }}>↩ Header icon {i.label || i.icon}</button>
          ))}
          {!c.profileButton.visible && <button type="button" onClick={() => { actions.apply(d => { d.c.profileButton.visible = true; }); setAddOpen(false); }}>↩ Add Funds button</button>}
          {!c.features.notifications && <button type="button" onClick={() => { actions.apply(d => { d.c.features.notifications = true; }); setAddOpen(false); }}>↩ Notification bell</button>}
          {!c.features.search && <button type="button" onClick={() => { actions.apply(d => { d.c.features.search = true; }); setAddOpen(false); }}>↩ Search icon</button>}
          {c.socials.filter(x => !x.visible).map(x => (
            <button key={x.id} type="button" onClick={() => { actions.patchSocial(x.id, y => { y.visible = true; }); setAddOpen(false); }}>↩ {x.label} social</button>
          ))}
          {c.tabs.filter(x => !x.visible).map(x => (
            <button key={x.id} type="button" onClick={() => { actions.patchTab(x.id, y => { y.visible = true; }); setAddOpen(false); }}>↩ {x.label} tab</button>
          ))}
        </div>
      )}

      {simSheet && (() => {
        const bg = style.bg || '#080d19'; const light = isLightColor(bg);
        const card = light ? '#ffffff' : '#101827';
        const text = ensureContrast(style.text, card, 4.5, readableTextOn(card));
        const muted = mutedOn(card); const border = light ? 'rgba(120,53,15,.18)' : 'rgba(255,255,255,.12)';
        const titles: Record<string,string> = { category:'🏷️ Select Category', service:'Select Service', search:'Search services', notifications:'Notifications', verify:'Verify phone', withdraw:'Withdraw Commission' };
        const rows = simSheet === 'category' ? [preview.category,'TikTok Followers [ Best Prices ]','TikTok Likes [ Non Drop ]','TikTok Comments']
          : simSheet === 'service' ? [preview.service,'#6766 TikTok Followers','TikTok Likes — 1,000']
          : simSheet === 'notifications' ? ['No notifications'] : simSheet === 'verify' ? ['Enter phone number','Send code']
          : simSheet === 'withdraw' ? ['Full Name','Telebirr','Account / Phone Number','Amount (ETB)'] : [preview.service, preview.category];
        return (
          <div role="dialog" aria-label={`${simSheet} sheet preview`} style={{ position:'absolute', inset:0, zIndex:40, background:bg, color:ensureContrast(style.text,bg,4.5,readableTextOn(bg)), display:'flex', flexDirection:'column', borderRadius:24, overflow:'hidden' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:16, borderBottom:`1px solid ${border}`, background:card, color:text }}>
              <b>{titles[simSheet]}</b>
              <button type="button" aria-label="Close sheet preview" onClick={() => setSimSheet(null)} style={{ background:'transparent', border:'none', color:text, fontSize:20, cursor:'pointer' }}>×</button>
            </div>
            <div style={{ padding:16 }}>
              {(simSheet==='category'||simSheet==='service'||simSheet==='search') && <input readOnly placeholder={`Search ${simSheet==='category'?'categories':'services'}...`} style={{ width:'100%', boxSizing:'border-box', padding:'10px 14px', borderRadius:10, border:`1px solid ${border}`, background:light?'#ffffff':'rgba(255,255,255,.06)', color:text }} />}
              <div style={{ color:muted, fontSize:12, fontWeight:700, textTransform:'uppercase', margin:'16px 0 8px' }}>{simSheet==='category'?'TikTok Categories':simSheet}</div>
              {rows.map((r,i)=>(<div key={i} style={{ padding:'14px 4px', borderBottom:`1px solid ${border}`, color:text, fontWeight:500 }}>{r}</div>))}
              <p style={{ color:muted, fontSize:12 }}>Draft {light?'light':'dark'} sheet preview. Publish applies these colors to the customer modal.</p>
            </div>
          </div>
        );
      })()}

      <nav className="cz-tabbar cz-customer" aria-label="Customer bottom tabs" style={{
        background: visibleTabs.find(t => t.bgColor)?.bgColor || (isLightColor(style.bg || '#080d19') ? '#ffffff' : 'rgba(9,13,22,.92)'),
        borderTop: `1px solid ${isLightColor(style.bg || '#080d19') ? 'rgba(120,53,15,.18)' : 'rgba(255,255,255,.08)'}`, backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)', paddingTop: 4,
        minHeight: Math.max(0, ...visibleTabs.map(t => t.height || 0)) || undefined,
        ['--brand-primary' as any]: draft.primary, ['--brand-secondary' as any]: draft.secondary,
        ...shapeCssVars(c.shapes),
      }}>
        {visibleTabs.map(t => {
          const active = t.id === page;
          const selected = selection?.kind === 'tab' && selection.id === t.id;
          const tabBg = t.bgColor || (isLightColor(style.bg || '#080d19') ? '#ffffff' : '#0d1526');
          const color = ensureContrast(active ? (t.activeColor || draft.secondary) : (t.textColor || '#94a3b8'), tabBg, 4.5, '#94a3b8');
          const base = CUSTOMER_TABS.find(x => x.id === t.id) || CUSTOMER_TABS[0];
          const icon = CUSTOMER_TAB_ICONS[t.icon] || CUSTOMER_TABS.find(x => x.iconName === t.icon)?.icon || base.icon;
          return (
            <div key={t.id} role="button" tabIndex={0} onClick={() => onSelectTab(t.id)}
              onKeyDown={e => { if (e.key === 'Enter') onSelectTab(t.id); }}
              className={`cz-tab ${selected ? 'cz-tab--selected' : ''}`}
              style={{ background: t.bgColor || undefined, color, position: 'relative',
                fontSize: t.font && t.font !== 12 ? Math.round(11 * t.font / 12) : 11,
                minHeight: t.height || undefined }}
              title={`${t.label} tab — tap to open and edit here`}>
              {active && <span style={{ position: 'absolute', top: -5, left: '50%', transform: 'translateX(-50%)',
                width: 28, height: 3, borderRadius: 2, background: color, boxShadow: `0 0 8px ${color}` }} />}
              <span className={`bottom-nav__icon ${active ? 'bottom-nav__item--active bottom-nav__icon--shape' : ''}`}
                style={active ? { color, transform: 'scale(1.1)', filter: `drop-shadow(0 0 6px ${color})`, display: 'inline-flex' }
                  : { color: ensureContrast(t.iconColor || '#64748b', tabBg, 3.5, '#64748b'), display: 'inline-flex' }}>{icon}</span>
              {selected
                ? <EditableText value={t.label}
                    onCommit={v => actions.patchTab(t.id, x => { x.label = v.slice(0, 20) || x.label; })} />
                : <span className="cz-tab__label">{t.label}</span>}
            </div>
          );
        })}
      </nav>
    </div>
  );
}

function CustomerSection({ header, children, className }: {
  header?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={`cz-customer-section ${className || ''}`}>
      {header != null && header !== '' && <div className="cz-customer-section__header">{header}</div>}
      <div className="cz-customer-section__body">{children}</div>
    </div>
  );
}
function CustomerCell({ title, subtitle, after, onTitle, onSubtitle }: {
  title: React.ReactNode; subtitle?: React.ReactNode; after?: React.ReactNode;
  onTitle?: (v: string) => void; onSubtitle?: (v: string) => void;
}) {
  return (
    <div className="cz-customer-cell">
      <span className="cz-customer-cell__main">
        <span className="cz-customer-cell__title">
          {onTitle && typeof title === 'string'
            ? <EditableText value={title} onCommit={onTitle} /> : title}
        </span>
        {subtitle != null && subtitle !== '' && (
          <span className="cz-customer-cell__subtitle">
            {onSubtitle && typeof subtitle === 'string'
              ? <EditableText value={subtitle} onCommit={onSubtitle} /> : subtitle}
          </span>
        )}
      </span>
      {after}
    </div>
  );
}
function Field({ label, value, onLabel }: {
  label: string; value: string; accent?: boolean; onLabel?: (v: string) => void;
}) {
  return (
    <div className="order-input-group">
      <label>{onLabel ? <EditableText value={label} onCommit={onLabel} /> : label}</label>
      <div className="order-custom-input cz-customer-input">{value}</div>
    </div>
  );
}
function Row({ title, sub, right, onTitle, onSub }: {
  icon?: string; title: string; sub?: string; right?: string;
  onTitle?: (v: string) => void; onSub?: (v: string) => void;
}) {
  return (
    <CustomerSection header={onTitle ? <EditableText value={title} onCommit={onTitle} /> : title}>
      <CustomerCell title={title} subtitle={sub} onSubtitle={onSub}
        after={right ? <span style={{ color: 'var(--page-card-muted)', fontWeight: 700 }}>{right}</span> : undefined} />
    </CustomerSection>
  );
}

function BlockMock({ block: b, draft, preview, selection, onSelectSocial, actions }: {
  block: LayoutBlock; draft: Draft; preview: PreviewData; selection: Selection;
  onSelectSocial: (id: string) => void; actions: InlineActions;
}) {
  const patch = (fn: (x: LayoutBlock) => void, key?: string) => actions.patchBlock(b.id, fn, key);
  const editLabel = (v: string) => patch(x => { x.label = v.slice(0, 60) || x.label; });
  const editText = (v: string) => patch(x => { x.text = v.slice(0, 500); });
  const c = draft.c;
  const primary = draft.primary;
  const secondary = draft.secondary;
  const selectElement = (id: string) =>
    (e: React.SyntheticEvent) => { e.stopPropagation(); actions.onSelectElement?.(id); };
  switch (b.type) {
    case 'header': {
      const h = c.header;
      const sel = (eid: string) => selection?.kind === 'element' && selection.id === eid;
      const elProps = (eid: string, title: string) => ({
        'data-cz-element': eid,
        className: `cz-header-el${sel(eid) ? ' cz-header-el--selected' : ''}`,
        title: `${title} — tap to edit, move, resize or delete`,
        onClick: selectElement(eid),
        draggable: true,
        onDragStart: (e: React.DragEvent) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', `header:${eid}`); },
        onDragOver: (e: React.DragEvent) => e.preventDefault(),
        onDrop: (e: React.DragEvent) => {
          e.preventDefault(); e.stopPropagation();
          const data = e.dataTransfer.getData('text/plain');
          if (!data.startsWith('header:')) return;
          const from = data.slice(7);
          actions.apply(d => {
            const order = d.c.header.order;
            const fi = order.indexOf(from); const ti = order.indexOf(eid);
            if (fi < 0 || ti < 0 || fi === ti) return;
            order.splice(fi, 1); order.splice(ti, 0, from);
          });
        },
      });
      const verifiedBadge = h.verified.visible ? (
        <span {...elProps('verified', 'Verified sign')} className={`global-header__verified-badge cz-header-el${sel('verified') ? ' cz-header-el--selected' : ''}`}
          style={{ width: h.verified.size, height: h.verified.size,
            ...(h.verified.bgColor ? { background: h.verified.bgColor } : {}),
            ...(h.verified.color ? { color: h.verified.color } : {}) }}>
          <HeaderIcon icon={h.verified.icon} size={Math.max(8, Math.round(h.verified.size * 0.62))} />
        </span>
      ) : null;
      const balanceText = h.balance.format === 'compact'
        ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(preview.balance)
        : preview.balance.toLocaleString('en-US', {
            minimumFractionDigits: h.balance.format === '0dec' ? 0 : 2,
            maximumFractionDigits: h.balance.format === '0dec' ? 0 : 2 });
      const balanceEl = h.balance.visible ? (
        <div {...elProps('balance', 'Balance')} className={`global-header__balance cz-header-el${sel('balance') ? ' cz-header-el--selected' : ''}`}
          style={{ fontSize: h.balance.font, ...(h.balance.color ? { color: h.balance.color } : {}) }}>
          {h.balance.label ? `${h.balance.label} ` : ''}{balanceText}{h.balance.currency ? ` ${h.balance.currency}` : ''}
        </div>
      ) : null;
      const nameRow = (h.name.visible || (h.verified.visible && h.verified.position !== 'avatarCorner' && h.verified.position !== 'ownRow')) ? (
        <div className="global-header__name-row">
          {h.verified.position === 'beforeName' && verifiedBadge}
          {h.name.visible && (
            <span {...elProps('name', 'Name')} className={`global-header__name cz-header-el${sel('name') ? ' cz-header-el--selected' : ''}`}
              style={{ fontSize: h.name.font, ...(h.name.color ? { color: h.name.color } : {}) }}>
              {preview.name}
            </span>
          )}
          {h.verified.position === 'afterName' && verifiedBadge}
        </div>
      ) : null;
      const identity = h.identityVisible ? (
        <div {...elProps('identity', 'Name + balance group')} className={`global-header__info cz-header-el${sel('identity') ? ' cz-header-el--selected' : ''}`}>
          {h.identityOrder.map(id => {
            if (id === 'name') return <span key="name" style={{ display: 'contents' }}>{nameRow}</span>;
            if (id === 'verified') return h.verified.position === 'ownRow' && h.verified.visible
              ? <div key="verified" className="global-header__name-row">{verifiedBadge}</div> : null;
            if (id === 'balance') return h.balance.position === 'underName'
              ? <span key="balance" style={{ display: 'contents' }}>{balanceEl}</span> : null;
            return null;
          })}
        </div>
      ) : null;
      const radius = h.avatar.shape === 'circle' ? '50%' : h.avatar.shape === 'rounded' ? '28%' : '4px';
      const avatar = h.avatar.visible ? (
        <div {...elProps('avatar', 'Profile picture')} className={`global-header__avatar-wrapper cz-header-el${sel('avatar') ? ' cz-header-el--selected' : ''}`}>
          <div className="global-header__avatar-shield"
            style={{ borderRadius: radius, ...(h.avatar.borderColor ? { borderColor: h.avatar.borderColor } : {}) }} />
          {preview.photoUrl
            ? <img src={preview.photoUrl} alt="" width={h.avatar.size} height={h.avatar.size}
                style={{ borderRadius: radius, objectFit: 'cover', display: 'block',
                  border: `${h.avatar.borderWidth}px solid ${h.avatar.borderColor || primary}`,
                  background: h.avatar.bgColor || undefined }} />
            : <span style={{ width: h.avatar.size, height: h.avatar.size, borderRadius: radius,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800,
                fontSize: Math.round(h.avatar.size * 0.42),
                background: h.avatar.bgColor || 'var(--page-card)', color: 'var(--page-card-text)',
                border: `${h.avatar.borderWidth}px solid ${h.avatar.borderColor || primary}`,
                boxSizing: 'border-box' }}>
                {(preview.name || RESELLER_INITIAL).slice(0, 1)}
              </span>}
          {h.verified.position === 'avatarCorner' && h.verified.visible && (
            <span className="global-header__verified-corner">{verifiedBadge}</span>
          )}
        </div>
      ) : null;
      const ps = h.profileButtonStyle;
      const profileBtn = c.profileButton.visible ? (
        <button type="button" {...elProps('profileButton', 'Add Funds button')}
          className={`global-header__add-funds-btn cz-header-el${sel('profileButton') ? ' cz-header-el--selected' : ''}`}
          style={{ fontSize: ps.font, borderRadius: ps.radius,
            ...(ps.color ? { color: ps.color } : {}),
            ...(ps.borderColor ? { borderColor: ps.borderColor } : {}),
            ...(ps.bgColor ? { background: ps.bgColor } : {}) }}>
          {c.profileButton.imageUrl
            ? <img src={c.profileButton.imageUrl} alt="" style={{ width: 16, height: 16, borderRadius: 4, objectFit: 'cover', verticalAlign: -3, marginRight: 4 }} />
            : ({ wallet: '💳 ', gift: '🎁 ', star: '★ ' }[c.profileButton.icon as string] || '')}
          <EditableText value={c.profileButton.label}
            onCommit={v => actions.apply(d => { d.c.profileButton.label = v.slice(0, 24) || d.c.profileButton.label; })} />
        </button>
      ) : null;
      const actionBtn = (kind: 'notifications' | 'search') => {
        const cfg = h[kind];
        if (kind === 'notifications' ? !c.features.notifications : !c.features.search) return null;
        return (
          <button type="button" {...elProps(kind, kind === 'notifications' ? 'Notification bell' : 'Search icon')}
            className={`global-header__action-btn${kind === 'search' ? ' global-header__action-btn--search' : ''} cz-header-el${sel(kind) ? ' cz-header-el--selected' : ''}`}
            aria-label={kind === 'notifications' ? 'Notifications' : 'Search'}
            style={{ width: Math.max(32, cfg.size + 18), height: Math.max(32, cfg.size + 18),
              ...(cfg.color ? { color: cfg.color } : {}),
              ...(cfg.bgColor ? { background: cfg.bgColor } : {}) }}>
            <HeaderIcon icon={kind === 'notifications' ? 'bell' : 'search'} size={cfg.size} />
          </button>
        );
      };
      const renderTop = (eid: string) => {
        if (eid === 'avatar') return avatar;
        if (eid === 'identity') return (<>{identity}{h.balance.position === 'right' && balanceEl}</>);
        if (eid === 'profileButton') return profileBtn;
        if (eid === 'notifications') return actionBtn('notifications');
        if (eid === 'search') return actionBtn('search');
        if (eid.startsWith('custom:')) {
          const item = h.customItems.find(i => `custom:${i.id}` === eid);
          if (!item || !item.visible) return null;
          return (
            <button type="button" {...elProps(eid, `Header icon ${item.label || item.icon}`)}
              className={`global-header__custom-btn cz-header-el${sel(eid) ? ' cz-header-el--selected' : ''}`}
              aria-label={item.label || item.icon}
              style={{ ...(item.color ? { color: item.color, borderColor: item.color } : {}),
                ...(item.bgColor ? { background: item.bgColor } : {}),
                minWidth: Math.max(32, item.size + 18), height: Math.max(32, item.size + 18) }}>
              <HeaderIcon icon={item.icon} size={item.size} />
              {item.label && <span className="global-header__custom-label">{item.label}</span>}
            </button>
          );
        }
        return null;
      };
      return (
        <div className="global-header global-header--custom">
          <div className="global-header__row">
            {h.order.map(eid => {
              const el = renderTop(eid);
              return el ? <span key={eid} style={{ display: 'contents' }}>{el}</span> : null;
            })}
          </div>
          {h.balance.position === 'belowHeader' && balanceEl && (
            <div className="global-header__below">{balanceEl}</div>
          )}
        </div>
      );
    }
    case 'news': {
      const newsText = b.text || c.news.text || `Welcome to ${RESELLER_NAME}`;
      const mode = c.news.mode;
      const editable = (
        <EditableText multiline value={newsText}
          onCommit={v => actions.apply(d => { d.c.news.text = v.slice(0, 300); })} />
      );
      if (mode === 'minimal') return (
        <div className="news-ticker news-ticker--minimal">
          <span className="news-ticker__text news-ticker__text--static">{editable}</span>
        </div>
      );
      if (mode === 'card') return (
        <div className="news-ticker news-ticker--card">
          <span className="news-ticker__badge">
            <EditableText value={c.news.label || b.label}
              onCommit={v => actions.apply(d => { d.c.news.label = v.slice(0, 16) || 'NEWS'; })} />
          </span>
          <span className="news-ticker__text news-ticker__text--static">{editable}</span>
        </div>
      );
      const wrap = ['static','fade','typewriter','pulse','disabled'].includes(mode);
      return (
        <div className={`news-ticker news-ticker--${mode}`}>
          <span className="news-ticker__badge">
            <EditableText value={c.news.label || b.label}
              onCommit={v => actions.apply(d => { d.c.news.label = v.slice(0, 16) || 'NEWS'; })} />
          </span>
          <div className="news-ticker__text-wrapper">
            {wrap ? (
              <span className={`news-ticker__text news-ticker__text--static news-ticker__text--${mode}`}
                style={mode === 'fade' ? { animationDuration: `${Math.max(3, Math.min(12, c.news.speed / 2))}s` } : undefined}>
                {mode === 'disabled' ? 'Disabled: customers will not see this message' : editable}
                {mode === 'typewriter' && <span aria-hidden="true">|</span>}
              </span>
            ) : (
              <span className="news-ticker__track" style={{ animationDuration: `${Math.max(8, c.news.speed)}s` }}>
                <span className="news-ticker__text">{editable}</span>
                <span className="news-ticker__text" aria-hidden="true">{newsText}</span>
              </span>
            )}
          </div>
        </div>
      );
    }
    case 'verify':
      return (
        <div style={{ background: 'var(--page-card)', border: '1px solid var(--page-border)',
          borderRadius: b.radius || 18, padding: '16px', margin: '0 16px', display: 'flex',
          flexDirection: 'column', gap: 14, alignItems: 'center', textAlign: 'center' }}>
          <span style={{ fontSize: 13, color: 'var(--page-card-muted)', lineHeight: 1.4 }}>
            <EditableText multiline value={b.text || 'Verify your phone number to unlock additional benefits and improve account security'} onCommit={editText} />
          </span>
          <button type="button" style={{ background: secondary, color: readableTextOn(secondary), border: 'none',
            borderRadius: 24, padding: '10px 28px', fontWeight: 700, fontSize: 13, cursor: 'pointer',
            boxShadow: `0 0 18px ${secondary}` }}>
            <EditableText value={b.label || 'Verify Now'} onCommit={editLabel} />
          </button>
        </div>
      );
    case 'socials':
      return (
        <div className="platform-grid">
          {c.socials.filter(x => x.visible).map(x => {
            const selected = selection?.kind === 'social' && selection.id === x.id;
            const bg = x.bgColor || (isLightColor(c.layout.pageStyles.order.bg || '#080d19') ? '#ffffff' : '#101827');
            return (
              <button type="button" key={x.id} data-cz-social={x.id} draggable
                title={`${x.label} — drag to move, tap to edit or delete`}
                onDragStart={e => { e.stopPropagation(); e.dataTransfer.setData('text/plain', `social:${x.id}`); }}
                onDragOver={e => { e.preventDefault(); e.stopPropagation();
                  const from = e.dataTransfer.getData('text/plain').replace(/^social:/, '');
                  if (from && from !== x.id) actions.apply(d => {
                    const list = d.c.socials; const a = list.findIndex(y => y.id === from);
                    const b = list.findIndex(y => y.id === x.id);
                    if (a >= 0 && b >= 0) { const [item] = list.splice(a, 1); list.splice(b, 0, item); }
                  }); }}
                onPointerDown={e => { if (!selected) return; e.stopPropagation();
                  const moveFn = (ev: PointerEvent) => {
                    const over = document.elementFromPoint(ev.clientX, ev.clientY)
                      ?.closest?.('[data-cz-social]') as HTMLElement | null;
                    const overId = over?.dataset.czSocial;
                    if (overId && overId !== x.id) actions.apply(d => {
                      const list = d.c.socials; const a = list.findIndex(y => y.id === x.id);
                      const b = list.findIndex(y => y.id === overId);
                      if (a >= 0 && b >= 0) { const [item] = list.splice(a, 1); list.splice(b, 0, item); }
                    });
                  };
                  const upFn = () => { window.removeEventListener('pointermove', moveFn); window.removeEventListener('pointerup', upFn); };
                  window.addEventListener('pointermove', moveFn); window.addEventListener('pointerup', upFn);
                }}
                onClick={e => { e.stopPropagation(); onSelectSocial(x.id); }}
                className={`platform-card${x.bgColor ? ' platform-card--custom-bg' : ''}${x.iconColor ? ' platform-card--custom-icon' : ''}${selected ? ' cz-social--selected' : ''}`}
                style={{ ['--social-bg' as any]: x.bgColor || undefined,
                  ['--social-text' as any]: x.textColor ? ensureContrast(x.textColor, bg, 4.5) : undefined,
                  ['--social-icon' as any]: x.iconColor ? ensureContrast(x.iconColor, bg, 3.5) : undefined }}>
                <div className={`platform-card__icon-wrapper${x.bgColor ? ' platform-card__icon-wrapper--custom-bg' : ''}`}
                  style={x.iconColor ? { color: ensureContrast(x.iconColor, bg, 3.5) } : undefined}>
                  {PLATFORM_ICONS[x.icon] || PLATFORM_ICONS[x.id] || PLATFORM_ICONS.other}
                </div>
                {selected
                  ? <EditableText value={x.label} className="platform-card__label"
                      onCommit={v => actions.patchSocial(x.id, y => { y.label = v.slice(0, 24) || y.label; })} />
                  : <span className={`platform-card__label${x.textColor ? ' platform-card__label--custom' : ''}`}>{x.label}</span>}
              </button>
            );
          })}
          {!c.socials.some(x => x.visible) && <span style={{ color: 'var(--page-muted)' }}>No social buttons visible</span>}
        </div>
      );
    case 'category':
    case 'service':
      return (
        <CustomerSection className="selection-section">
          <CustomerCell
            title={<span style={{ color: 'var(--block-text, var(--page-card-text))' }}>
              <EditableText value={b.label || (b.type === 'category' ? 'Category' : 'Service')} onCommit={editLabel} />
            </span>}
            subtitle={<span className="selection-subtitle">
              {b.type === 'category' ? preview.category : preview.service}
            </span>}
            after={<span style={{ color: primary, fontSize: 16, fontWeight: 'bold' }}>∨</span>} />
        </CustomerSection>
      );
    case 'orderForm':
      return (
        <div className="inline-order-container">
          <div className="order-details-card">
            <div className="order-details-card__title">
              <span className="order-details-card__id">#6766</span>{preview.service.replace(/^#\d+\s*/, '')}
            </div>
            <div className="order-details-card__row"><span>Min Order</span><span className="bold">100</span></div>
            <div className="order-details-card__row"><span>Max Order</span><span className="bold">100,000</span></div>
            <div className="order-details-card__row"><span>Rate per 1000</span><span className="bold highlight">440.00 ETB</span></div>
            <div className="order-details-card__row"><span>Average Time</span><span className="bold" style={{ color: 'var(--brand-secondary)' }}>Not specified</span></div>
          </div>
          <Field label="Link" value="https://instagram.com/username" />
          <Field label="Quantity" value="1000" />
          <div className="order-total-card">
            <span>Total Charge</span><span className="order-total-card__amount">440.00 ETB</span>
          </div>
          <button type="button" className="deposit-submit cz-place-order" style={{ background: b.colors.bg || primary, color: b.colors.text || readableTextOn(b.colors.bg || primary) }}>
            <EditableText value={b.label && b.label !== 'Order form' ? b.label : 'Place Order'} onCommit={editLabel} />
          </button>
        </div>
      );
    case 'topServices':
      return (
        <div className="top-services-block" style={{ margin: '0 16px' }}>
          <button type="button" style={{ width: '100%', padding: '14px 16px', borderRadius: b.radius || 16,
            border: `1px solid ${b.colors.border || 'var(--page-border)'}`, background: b.colors.bg || 'var(--page-card)',
            color: b.colors.text || 'var(--page-card-text)', fontSize: 15, fontWeight: 700, cursor: 'pointer', textAlign: 'center' }}>
            <EditableText value={b.label || 'Top Services'} onCommit={editLabel} />
          </button>
          {b.text ? <div style={{ marginTop: 8, fontSize: 13, opacity: 0.8 }}><EditableText value={b.text} onCommit={editText} /></div> : null}
        </div>
      );
    case 'filters':
      return (
        <div className="history-filter-row">
          <div className="filter-row">
            {(c.historyTemplate === 'original-panel'
              ? [['historyFilterAll','All'],['historyFilterPending','Pending'],['historyFilterProcessing','Processing'],['historyFilterCompleted','Completed']]
              : [['historyFilterAll','All'],['historyFilterPending','Pending'],['historyFilterProcessing','In progress'],['historyFilterCompleted','Completed'],['historyFilterPartial','Partial'],['historyFilterCancelled','Cancelled']]
            ).filter(([id]) => c.controls?.[id]?.visible !== false).map(([id, f], i) => {
              const ctl = c.controls?.[id];
              return (
              <button type="button" key={id} title="Tap to edit this filter button"
                className={`filter-pill${i === 0 ? ' filter-pill--active' : ''}`}
                style={{ color: ctl?.textColor || undefined, background: ctl?.bgColor || undefined,
                  borderColor: ctl?.borderColor || undefined, borderRadius: ctl?.radius || undefined,
                  fontSize: ctl?.font || undefined, padding: ctl?.padding ? `${ctl.padding}px` : undefined }}
                onClick={e => { e.stopPropagation(); actions.onSelectElement?.(`control:${id}`); }}>
                {ctl?.imageUrl ? <img src={ctl.imageUrl} alt="" style={{ width: 14, height: 14, borderRadius: 3, objectFit: 'cover', verticalAlign: -2, marginRight: 3 }} /> : null}
                {ctl?.label || f}</button>
              );
            })}
          </div>
        </div>
      );
    case 'search':
      return <div className="history-search cz-customer-input">Search by order ID or link…</div>;
    case 'orders': {
      const tpl = c.historyTemplate || 'table';
      const card = (o: PreviewData['orders'][number]) => (
        <article className="history-card" key={o.id}>
          <div className="history-card__top"><span className="history-card__id">{o.id} ⧉</span>
            <span className={`status-badge status-${o.status.toLowerCase()}`}>{o.status.toUpperCase()}</span></div>
          <div className="history-card__service">{o.name}</div>
          <div className="history-card__meta"><span className="history-qty">Qty 100</span><span>Start 0</span><span>Remains 0</span>
            <span>{o.date || 'Today'}</span><span className="history-card__charge">{o.charge || '44.0000'} ETB</span></div>
        </article>
      );
      if (tpl === 'original-panel') return (
        <div className="history-table-wrapper history-variant--original-panel">
          <table className="history-table-new history-table-original">
            <thead><tr><th>ORDER ID</th><th>SERVICE / LINK</th><th className="col-center">QTY</th><th className="col-center">START</th><th className="col-center">REMAINS</th><th className="col-center">CHARGE</th><th>DATE / TIME</th><th>ACTION</th></tr></thead>
            <tbody>{preview.orders.map(o => {
              const status = o.status.toLowerCase() === 'in_progress' ? 'processing'
                : o.status.toLowerCase() === 'canceled' ? 'cancelled' : o.status.toLowerCase();
              const cancellable = status === 'pending' || status === 'processing';
              const charge = Number.parseFloat(o.charge);
              return (<tr key={o.id}>
                <td className="col-id history-original-id"><span className="order-id-text"><span aria-hidden="true" style={{ fontSize: 12, opacity: .6 }}>⧉</span> {o.id}</span>
                  <span className={`status-badge status-${status}`}>{status.toUpperCase()}</span></td>
                <td className="col-service"><div className="service-name-text">{o.service || o.name}</div>
                  {o.link ? <div className="service-link-text">{o.link.length > 25 ? `${o.link.slice(0, 25)}...` : o.link}</div> : null}</td>
                <td className="col-center col-qty">{o.quantity ?? 100}</td><td className="col-center">{o.start ?? 0}</td>
                <td className="col-center">{o.remains ?? 0}</td>
                <td className="col-charge"><div className="charge-amount">{Number.isFinite(charge) ? charge.toFixed(2) : '44.00'}</div><div className="charge-currency">ETB</div></td>
                <td className="col-date">{o.dateTime || o.date || '-'}</td>
                <td className="col-action">{cancellable ? <button type="button" className="cancel-btn">Cancel</button>
                  : <span style={{ color: 'var(--history-muted-text)', fontSize: 12 }}>—</span>}</td>
              </tr>);
            })}</tbody>
          </table>
        </div>
      );
      if (tpl === 'table') return (
        <div className="history-table-wrapper history-variant--table">
          <table className="history-table-new">
            <thead><tr><th>ID</th><th>SERVICE</th><th className="col-center">QTY</th><th className="col-center">CHARGE</th></tr></thead>
            <tbody>{preview.orders.map(o => (
              <tr key={o.id}><td className="col-id"><span className="order-id-text">{o.id}</span>
                <span className={`status-badge status-${o.status.toLowerCase()}`}>{o.status.toUpperCase()}</span></td>
                <td className="col-service"><div className="service-name-text">{o.name}</div></td>
                <td className="col-center col-qty">100</td>
                <td className="col-charge"><div className="charge-amount">{o.charge || '44.0000'}</div><div className="charge-currency">ETB</div></td></tr>
            ))}</tbody>
          </table>
        </div>
      );
      if (tpl === 'grouped') return (
        <div className="history-table-wrapper history-variant--grouped">
          <h3 className="history-group-title">{preview.orders[0]?.date || 'Today'}</h3>
          <div className="history-list">{preview.orders.map(card)}</div>
        </div>
      );
      return <div className={`history-table-wrapper history-variant--${tpl}`}><div className="history-list">{preview.orders.map(card)}</div></div>;
    }
    case 'balance':
      return (
        <div className="deposit-hero deposit-hero--dark">
          <div className="deposit-hero__label"><EditableText value={b.label || 'Current Balance'} onCommit={editLabel} /></div>
          <div className="deposit-hero__amount">{preview.balance.toFixed(2)}<span className="deposit-hero__currency">ETB</span></div>
        </div>
      );
    case 'amount':
      return (
        <>
          <div className="primora-section-header"><EditableText value={b.label || 'AMOUNT TO ADD'} onCommit={editLabel} /></div>
          {c.controls?.depositAmountInput?.visible !== false && (
          <div className="deposit-input-group" title="Tap to edit amount input"
            onClick={e => { e.stopPropagation(); actions.onSelectElement?.('control:depositAmountInput'); }}>
            <span className="deposit-input-group__prefix">ETB</span>
            <div className="deposit-input-group__input">{c.controls?.depositAmountInput?.label || '500'}</div>
          </div>)}
          <div className="preset-grid">
            {(c.depositPresets || []).filter(x => x.visible).map(preset => {
              const ps = c.depositPresetStyle;
              const active = preset.amount === 500;
              return (
                <button type="button" key={preset.id} title="Tap to edit amount presets"
                  className={`preset-btn${active ? ' preset-btn--active' : ''}`}
                  style={{
                    color: active ? ps.activeTextColor || undefined : ps.textColor || undefined,
                    background: active ? ps.activeBgColor || undefined : ps.bgColor || undefined,
                    borderColor: active ? ps.activeBorderColor || undefined : ps.borderColor || undefined,
                    borderRadius: ps.radius || undefined, fontSize: ps.font || undefined,
                    padding: ps.padding ? `${ps.padding}px` : undefined,
                  }}
                  onClick={e => { e.stopPropagation(); actions.onSelectElement?.('control:depositAmountInput'); }}>
                  {preset.label || (preset.amount >= 1000 && preset.amount % 1000 === 0 ? `+${preset.amount / 1000}k` : `+${preset.amount}`)}
                </button>
              );
            })}
          </div>
          {!(c.depositPresets || []).some(x => x.visible) && <p className="cz-hint">All amount presets disabled. Enable in Disabled list or Amount block editor.</p>}
        </>
      );
    case 'methods':
      return (
        <>
          <div className="primora-section-header"><EditableText value={b.label || 'Payment Methods'} onCommit={editLabel} /></div>
          <div className="deposit-limits" role="note">Minimum 10 ETB · Maximum 100,000 ETB</div>
          <div className="deposit-secured"><span className="deposit-secured__lock">🔒</span> Secured by Chapa</div>
        </>
      );
    case 'depositButton': {
      const ctl = c.controls?.depositPayButton;
      if (ctl?.visible === false) return <p className="cz-hint" style={{ margin: '0 16px' }}>Deposit/Pay button disabled. Enable in Disabled list.</p>;
      return (
        <button type="button" className="deposit-submit" title="Tap to edit Deposit/Pay button"
          style={{ background: ctl?.bgColor || b.colors.bg || secondary,
            color: ctl?.textColor || b.colors.text || readableTextOn(ctl?.bgColor || b.colors.bg || secondary),
            borderColor: ctl?.borderColor || undefined, borderRadius: ctl?.radius || undefined,
            fontSize: ctl?.font || undefined, padding: ctl?.padding ? `${ctl.padding}px` : undefined }}
          onClick={e => { e.stopPropagation(); actions.onSelectElement?.('control:depositPayButton'); }}>
          {ctl?.imageUrl && <img src={ctl.imageUrl} alt="" style={{ width: 18, height: 18, borderRadius: 4, objectFit: 'cover', verticalAlign: -4, marginRight: 6 }} />}
          {ctl?.label || b.text || (b.label === 'Deposit button' ? 'Deposit 500 ETB' : b.label)}
        </button>
      );
    }
    case 'depositStatus':
      return <Row title={b.label} sub="Last deposit completed · 500.00 ETB" right="✓" onTitle={editLabel} />;
    case 'depositHistory':
      return (
        <>
          <div className="primora-section-header"><EditableText value={b.label || 'Recent Deposits'} onCommit={editLabel} /></div>
          {preview.deposits.map((d, i) => (
            <div className="deposit-list-item" key={i}>
              <div className="deposit-list-item__left">
                <span className={`deposit-list-item__amount deposit-list-item__amount--${d.status.toLowerCase()}`}>{d.amount}</span>
              </div>
              <div className="deposit-list-item__right">
                <span className="deposit-list-item__date">{d.date}</span>
                <span className={`deposit-list-item__status deposit-list-item__status--${d.status.toLowerCase()}`}>{d.status}</span>
              </div>
            </div>
          ))}
        </>
      );
    case 'userId': {
      const compact = (b.height > 0 && b.height <= 72) || b.font < 14 || b.padding <= 4 && b.height > 0;
      return compact ? (
        <div className="cz-userid-compact" style={{ margin: '0 16px', display: 'flex', alignItems: 'center',
          justifyContent: 'space-between', gap: 8, height: '100%', minHeight: 0, boxSizing: 'border-box',
          padding: `${Math.min(b.padding || 6, 8)}px 12px`, background: 'var(--page-card)',
          border: '1px solid var(--page-border)', borderRadius: b.radius || 12, color: 'var(--page-card-text)' }}>
          <span><EditableText value={b.label || 'User ID'} onCommit={editLabel} /></span>
          <b style={{ color: 'var(--page-card-muted)' }}>#{preview.tgId} ⧉</b>
        </div>
      ) : (
        <CustomerSection header={<EditableText value={b.label || 'User ID'} onCommit={editLabel} />}>
          <CustomerCell title="Your User ID"
            after={<span style={{ color: 'var(--page-card-muted)', fontWeight: 'bold' }}>#{preview.tgId} ⧉</span>} />
        </CustomerSection>
      );
    }
    case 'invite':
      return (
        <CustomerSection header="Affiliate Program">
          <div style={{ padding: '24px 16px', textAlign: 'center', background: 'var(--page-card)' }}>
            <div style={{ fontSize: 16, fontWeight: 'bold', color: 'var(--page-card-text)', marginBottom: 8 }}>
              <EditableText value={c.invite.label || b.label}
                onCommit={v => actions.apply(d => { d.c.invite.label = v.slice(0, 40) || d.c.invite.label; })} />
            </div>
            <div style={{ fontSize: 13, color: 'var(--page-card-muted)', lineHeight: 1.5 }}>
              <EditableText multiline value={b.text || c.invite.rewardText || `Your code: ${preview.inviteCode} · Share with friends and earn commission`}
                onCommit={v => actions.apply(d => { d.c.invite.rewardText = v.slice(0, 200); })} />
            </div>
          </div>
        </CustomerSection>
      );
    case 'referralEarnings':
      return <Row title={b.label} sub="From invited friends" right="1,240 ETB" onTitle={editLabel} />;
    case 'promote':
      return <Row title={b.label} sub={b.text || 'Join our channel for updates'} onTitle={editLabel} onSub={editText} />;
    case 'contact':
      return <Row title={b.label} sub={b.text || 'Support on Telegram'} onTitle={editLabel} onSub={editText} />;
    case 'terms':
      return <Row title={b.label} sub={b.text || 'Read the rules'} onTitle={editLabel} onSub={editText} />;
    case 'withdraw':
      return <Row title={b.label} sub="Withdrawable commission: 1,240.00 ETB" onTitle={editLabel} />;
    case 'settings':
      return <Row title={b.label} sub="Telegram theme colors" onTitle={editLabel} />;
    case 'theme':
      return (
        <section className="theme-mode-card" aria-label={b.label || 'Theme'}>
          <div className="theme-mode-card__head">
            <span><EditableText value={b.label || 'Theme'} onCommit={editLabel} /></span>
            <small>{draft.editingMode === 'dark' ? 'Black now' : 'Light now'}</small>
          </div>
          <div className="theme-mode-segmented" role="radiogroup" aria-label="Theme mode">
            {([
              ['system', 'Auto Telegram'],
              ['light', 'Light'],
              ['dark', 'Black'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={draft.defaultMode === value}
                className={draft.defaultMode === value ? 'theme-mode-segmented__btn theme-mode-segmented__btn--active' : 'theme-mode-segmented__btn'}
                onClick={e => {
                  e.stopPropagation();
                  actions.apply(d => {
                    d.defaultMode = value;
                    if (value !== 'system' && d.editingMode !== value) {
                      syncDraftVariant(d);
                      d.editingMode = value;
                      const v = d.variants[value];
                      d.c = structuredClone(v.c); d.primary = v.primary; d.secondary = v.secondary;
                    }
                  }, '', false);
                }}
              >
                {draft.defaultMode === value ? '✓ ' : ''}{label}
              </button>
            ))}
          </div>
          <p className="theme-mode-card__hint">
            {draft.defaultMode === 'system'
              ? 'Follows your Telegram theme.'
              : `Always ${draft.defaultMode === 'dark' ? 'Black' : 'Light'}, saved on this device.`}
          </p>
        </section>
      );
    case 'language':
      return <Row title={b.label} sub="English" onTitle={editLabel} />;
    case 'logout':
      return <Row title={b.label} sub="Close the app" onTitle={editLabel} />;
    case 'text':
      return (
        <div style={{ margin: '0 16px', color: 'var(--page-text)' }}>
          {b.label && <div style={{ fontSize: 16, fontWeight: 700, marginBottom: b.text ? 6 : 0 }}>
            <EditableText value={b.label} onCommit={editLabel} /></div>}
          <div style={{ fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
            <EditableText multiline value={b.text || ''} onCommit={editText} /></div>
        </div>
      );
    case 'photo':
      return (
        <figure style={{ margin: '0 16px', textAlign: b.align }}>
          {b.imageUrl
            ? <img src={b.imageUrl} alt={b.label || 'Photo'} style={{ width: '100%', display: 'block',
                height: b.height || undefined, maxHeight: b.height || 420, objectFit: 'cover',
                borderRadius: b.radius || 16, border: b.colors.border ? `1px solid ${b.colors.border}` : undefined,
                background: b.colors.bg || undefined }} />
            : <div style={{ padding: 36, borderRadius: b.radius || 16, background: 'var(--page-card)',
                color: 'var(--page-card-muted)', textAlign: 'center' }}>🖼 Photo<br /><small>Tap block, then Upload photo or paste https link</small></div>}
          {(b.label || b.text) && <figcaption style={{ marginTop: 8, fontSize: 13, color: b.colors.text || 'var(--page-text)' }}>
            <EditableText multiline value={b.text || b.label} onCommit={editText} /></figcaption>}
        </figure>
      );
    case 'button':
      return (
        <button type="button" style={{ margin: '0 16px', width: 'calc(100% - 32px)', display: 'block',
          padding: '14px 16px', borderRadius: b.radius || 12, border: 'none',
          background: b.colors.bg || b.colors.accent || secondary,
          color: b.colors.text || readableTextOn(b.colors.bg || b.colors.accent || secondary),
          fontSize: 15, fontWeight: 700 }}>
          {b.imageUrl && <img src={b.imageUrl} alt="" style={{ width: 18, height: 18, borderRadius: 4, objectFit: 'cover', verticalAlign: -4, marginRight: 6 }} />}
          <EditableText value={b.text || b.label} onCommit={editText} />
        </button>
      );
    case 'banner':
      return (
        <div style={{ margin: '0 16px', padding: '16px', borderRadius: b.radius || 16,
          background: b.colors.bg || `linear-gradient(135deg, ${primary}, ${secondary})`,
          color: b.colors.text || readableTextOn(primary), fontWeight: 900, textAlign: 'center' }}>
          {b.imageUrl && <img src={b.imageUrl} alt="" style={{ width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 10, display: 'block', marginBottom: 8 }} />}
          <EditableText multiline value={b.text || b.label} onCommit={editText} />
        </div>
      );
    case 'spacer':
      return <div style={{ height: b.height || 24 }} aria-label="Spacer" />;
    case 'divider':
      return <hr style={{ margin: '0 16px', border: 'none',
        borderTop: `1px solid ${b.colors.border || b.colors.accent || 'var(--page-border)'}` }} />;
    default:
      return <div style={{ margin: '0 16px' }}><EditableText multiline value={b.text || b.label} onCommit={editText} /></div>;
  }
}
