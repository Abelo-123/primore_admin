import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAdminServices, getDeposits, getOrders, getSettings, getUsers, updateSetting } from '../../adminApi';
import { useAdmin } from '../../AdminApp';
import {
  CUSTOM_BLOCK_TYPES, DEFAULT_CUSTOMIZATION, FUNCTIONAL_BLOCKS, PAGE_IDS, PAGE_LABELS,
  isCustomBlock, makeBlock, normalizeCustomization,
  type AppCustomization, type LayoutBlock, type PageId,
} from '../../customization';
import {
  DEFAULT_BRAND_PRIMARY, DEFAULT_BRAND_SECONDARY, applyBrandTheme, normalizeHex, readableTextOn,
} from '../../brandTheme';
import {
  CUSTOMIZATION_TEMPLATES, applyCustomizationTemplate, type CustomizationTemplate,
} from '../../customizationTemplates';
import {
  CUSTOMIZATION_DRAFT_KEY, RESELLER_ID, RESELLER_INITIAL, RESELLER_NAME,
  scopedLocalGet, scopedLocalRemove, scopedLocalSet, serverResellerMismatch,
} from '../../reseller';

interface Draft { c: AppCustomization; primary: string; secondary: string }
type Selection =
  | { kind: 'block'; page: PageId; id: string }
  | { kind: 'tab'; id: string }
  | { kind: 'social'; id: string }
  | null;

interface PreviewData {
  live: boolean; name: string; username: string; tgId: string; photoUrl: string;
  balance: number; inviteCode: string;
  orders: { id: string; name: string; status: string; charge: string; date: string }[];
  deposits: { amount: string; method: string; status: string; date: string }[];
  category: string; service: string;
}
const SAMPLE_PREVIEW: PreviewData = {
  live: false, name: 'Paxyo', username: 'Paxyo', tgId: '779060335', photoUrl: '',
  balance: 973.63, inviteCode: 'REF7BA874335',
  orders: [
    { id: '#79640041', name: '#6766 TikTok Video Views ×100', status: 'Cancelled', charge: '', date: '' },
    { id: '#77132347', name: '#5060 TikTok Likes ×100', status: 'Processing', charge: '', date: '' },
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
    { page: 'order', type: 'news', get: c => c.news.mode !== 'hidden', set: (c, v) => { c.news.mode = v ? (c.news.mode === 'hidden' ? 'scrolling' : c.news.mode) : 'hidden'; } },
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
  const [selection, setSelection] = useState<Selection>(null);
  const [showHidden, setShowHidden] = useState(true);
  const [past, setPast] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);
  const [mismatch, setMismatch] = useState<string | null>(null);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [appliedTemplate, setAppliedTemplate] = useState('');
  const [preview, setPreview] = useState<PreviewData>(SAMPLE_PREVIEW);
  const liveRef = useRef<Draft | null>(null);
  const dragRef = useRef<{ page: PageId; id: string } | null>(null);
  const lastPush = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  const load = useCallback(async () => {
    setLoading(true); setLoadError('');
    try {
      const s = await getSettings();
      const initial: Draft = {
        c: normalizeCustomization(s.customization),
        primary: normalizeHex(s.brand_primary_color, DEFAULT_BRAND_PRIMARY),
        secondary: normalizeHex(s.brand_secondary_color, DEFAULT_BRAND_SECONDARY),
      };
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
            const candidate: Draft = {
              c: normalizeCustomization(parsed.draft.c),
              primary: normalizeHex(parsed.draft.primary, initial.primary),
              secondary: normalizeHex(parsed.draft.secondary, initial.secondary),
            };
            if (JSON.stringify(candidate) !== JSON.stringify(initial)) restored = candidate;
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

  // Autosave the unsaved draft under this reseller's scoped key only.
  // Publishing or discarding makes draft == live, which clears the key.
  useEffect(() => {
    if (!draft || !live) return;
    if (JSON.stringify(draft) === JSON.stringify(live)) {
      scopedLocalRemove(CUSTOMIZATION_DRAFT_KEY);
    } else {
      scopedLocalSet(CUSTOMIZATION_DRAFT_KEY, JSON.stringify({
        resellerId: RESELLER_ID, draft, savedAt: new Date().toISOString(),
      }));
    }
  }, [draft, live]);

  const unsaved = useMemo(
    () => !!draft && !!live && JSON.stringify(draft) !== JSON.stringify(live),
    [draft, live],
  );

  const apply = useCallback((mutate: (d: Draft) => void, coalesceKey = '') => {
    setDraft(prev => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      mutate(next);
      syncLegacy(prev.c, next.c);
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
    setFuture(f => [JSON.stringify(draft), ...f]);
    setDraft(JSON.parse(past[past.length - 1]));
    setPast(past.slice(0, -1));
  };
  const redo = () => {
    if (!draft || !future.length) return;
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
    };
    if (recordHistory) apply(mutate);
    else setDraft(prev => { if (!prev) return prev; const n = structuredClone(prev); mutate(n); return n; });
  };

  const publish = async () => {
    if (mismatch) {
      setError(`Backend reseller scope is "${mismatch}" but this admin build is "${RESELLER_ID}". `
        + 'Publish is blocked until VITE_RESELLER_ID and the backend RESELLER_ID match, '
        + 'so one reseller cannot publish into another reseller scope.');
      return;
    }
    const urls = [
      ...c.socials.map(s => s.target),
      c.profileButton.action === 'url' ? c.profileButton.url : '',
      ...PAGE_IDS.flatMap(p => c.layout.pages[p].map(b => b.url)),
    ].filter(Boolean);
    if (urls.some(u => !/^https:\/\/[^\s<>"']+$/i.test(u))) {
      setError('Links must start with https://'); return;
    }
    if (c.profileButton.action === 'url' && !c.profileButton.url) {
      setError('Enter the custom profile button link, or choose another button action.'); return;
    }
    const allColors = [
      draft.primary, draft.secondary,
      ...c.tabs.flatMap(t => [t.textColor, t.bgColor, t.activeColor, t.iconColor]),
      ...c.socials.flatMap(x => [x.textColor, x.iconColor, x.bgColor]),
      ...PAGE_IDS.flatMap(p => [
        c.layout.pageStyles[p].bg, c.layout.pageStyles[p].text,
        ...c.layout.pages[p].flatMap(b => Object.values(b.colors)),
      ]),
    ].filter(Boolean);
    if (allColors.some(v => !/^#[0-9a-f]{6}$/i.test(v))) {
      setError('Colors must be hex colors like #ffd700, or empty to inherit.'); return;
    }
    setError(''); setPublishing(true);
    const snapshot = structuredClone(draft);
    try {
      await updateSetting('app_customization', JSON.stringify(snapshot.c));
      setLive(prev => { const n = prev ? { ...prev, c: snapshot.c } : prev; liveRef.current = n; return n; });
      await updateSetting('brand_primary_color', snapshot.primary.toLowerCase());
      setLive(prev => { const n = prev ? { ...prev, primary: snapshot.primary } : prev; liveRef.current = n; return n; });
      await updateSetting('brand_secondary_color', snapshot.secondary.toLowerCase());
      liveRef.current = snapshot; setLive(snapshot);
      scopedLocalRemove(CUSTOMIZATION_DRAFT_KEY);
      setRestoredDraft(false);
      applyBrandTheme(snapshot.primary, snapshot.secondary);
      showToast('success', `Customization published for ${RESELLER_NAME} (${RESELLER_ID})`);
    } catch (err: any) {
      setError(err?.message || 'Publish failed. Unsaved changes are still in the builder.');
      showToast('error', 'Publish failed');
    } finally { setPublishing(false); }
  };

  const discard = () => {
    setDraft(structuredClone(live)); setPast([]); setFuture([]); setError('');
    setRestoredDraft(false); setAppliedTemplate('');
    scopedLocalRemove(CUSTOMIZATION_DRAFT_KEY);
    applyBrandTheme(live.primary, live.secondary, false);
  };
  const resetDefaults = () => {
    setAppliedTemplate('');
    apply(d => {
      d.c = structuredClone(DEFAULT_CUSTOMIZATION);
      d.primary = DEFAULT_BRAND_PRIMARY; d.secondary = DEFAULT_BRAND_SECONDARY;
    });
  };
  // Templates change the draft only (undoable, autosaved locally per
  // reseller). They carry no profit/discount/balance fields at all.
  const applyTemplate = (template: CustomizationTemplate) => {
    apply(d => {
      const result = applyCustomizationTemplate(d.c, template);
      d.c = result.c; d.primary = result.primary; d.secondary = result.secondary;
    });
    setAppliedTemplate(template.name);
    setSelection(null);
    showToast('info', `${template.name} applied to the ${RESELLER_NAME} draft. Publish to save it.`);
  };

  return (
    <div className="cz">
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
            {unsaved ? '● Unsaved draft' : '✓ Live'}
          </span>
          <button type="button" className="btn btn--secondary btn--sm" disabled={!past.length} onClick={undo} title="Undo">↩ Undo</button>
          <button type="button" className="btn btn--secondary btn--sm" disabled={!future.length} onClick={redo} title="Redo">↪ Redo</button>
          <button type="button" className="btn btn--secondary btn--sm" onClick={resetDefaults}>Reset to default</button>
          <button type="button" className="btn btn--secondary btn--sm" disabled={!unsaved || publishing} onClick={discard}>Reset to live</button>
          <button type="button" className="btn btn--primary" disabled={!unsaved || publishing} onClick={publish}>
            {publishing ? 'Publishing…' : `Publish for ${RESELLER_NAME}`}
          </button>
        </div>
      </div>
      {error && <div className="cz-error">{error}</div>}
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
          Publish to save it for reseller {RESELLER_ID}, or Reset to live to throw it away.
        </div>
      )}

      {/* Templates */}
      <section className="cz-templates" aria-label="Customization templates">
        <div className="cz-templates__head">
          <h3>Templates for {RESELLER_NAME}</h3>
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
                NEWS {template.news.mode} · radius {template.radius}px · font {template.font}px
                {' '}· profile {template.profileButton.visible ? template.profileButton.label : 'hidden'}
              </small>
              <button type="button" className="btn btn--primary btn--sm"
                onClick={() => applyTemplate(template)}>
                Apply to draft
              </button>
            </article>
          ))}
        </div>
      </section>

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
                <span className="cz-layer__label">{b.label}<small>{b.type}{b.visible ? '' : ' · hidden'}</small></span>
                <button type="button" title={b.visible ? 'Hide' : 'Show'} onClick={e => { e.stopPropagation(); patchBlock(b.id, x => { x.visible = !x.visible; }); }}>{b.visible ? '👁' : '🙈'}</button>
                <button type="button" title="Move up" onClick={e => { e.stopPropagation(); apply(d => { d.c.layout.pages[page] = move(d.c.layout.pages[page], i, -1); }); }}>↑</button>
                <button type="button" title="Move down" onClick={e => { e.stopPropagation(); apply(d => { d.c.layout.pages[page] = move(d.c.layout.pages[page], i, 1); }); }}>↓</button>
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
          {!missingFunctional.length && <p className="cz-hint">All {PAGE_LABELS[page]} features are already on the page.</p>}
          <label className="cz-check">
            <input type="checkbox" checked={showHidden} onChange={e => setShowHidden(e.target.checked)} />
            Show hidden blocks as ghosts in simulation
          </label>
        </aside>

        {/* Center: phone simulation */}
        <section className="cz-stage">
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
            onClearSelection={() => setSelection(null)}
            onDragStart={id => {
              dragRef.current = { page, id };
              setPast(p => [...p.slice(-99), JSON.stringify(draft)]); setFuture([]);
            }}
            onDragOver={id => { if (dragRef.current) reorderBlock(dragRef.current.id, id, false); }}
            onDragEnd={() => { dragRef.current = null; }}
            apply={apply}
            patchBlock={(id, fn, key) => patchBlock(id, fn, key)}
            patchTab={(id, fn, key) => apply(d => { const t = d.c.tabs.find(x => x.id === id); if (t) fn(t); }, key)}
            patchSocial={(id, fn, key) => apply(d => { const x = d.c.socials.find(y => y.id === id); if (x) fn(x); }, key)}
            onMoveBlock={(id, dir) => apply(d => {
              const list = d.c.layout.pages[page];
              d.c.layout.pages[page] = move(list, list.findIndex(b => b.id === id), dir);
            })}
            onDuplicateBlock={id => {
              const src = blocks.find(b => b.id === id); if (!src) return;
              const copy = structuredClone(src);
              copy.id = `${src.type}-${Math.random().toString(36).slice(2, 9)}`;
              copy.label = `${src.label} copy`;
              apply(d => {
                const list = d.c.layout.pages[page];
                list.splice(list.findIndex(b => b.id === id) + 1, 0, copy);
              });
              setSelection({ kind: 'block', page, id: copy.id });
            }}
            onRemoveBlock={id => {
              apply(d => { d.c.layout.pages[page] = d.c.layout.pages[page].filter(b => b.id !== id); });
              setSelection(null);
            }}
            onAddBlock={(type, label) => {
              const b = makeBlock(page, type, label);
              apply(d => { d.c.layout.pages[page].push(b); });
              setSelection({ kind: 'block', page, id: b.id });
            }}
          />
          <p className="cz-hint" style={{ textAlign: 'center' }}>
{preview.live
              ? `Live preview as ${preview.name} — your own bot account data. Edit directly inside the phone, Publish saves for this reseller.`
              : 'Sample preview (your bot account data loads inside Telegram). Edit directly inside the phone, Publish saves for this reseller.'}
          </p>
        </section>

        {/* Right: inspector */}
        <aside className="cz-panel cz-panel--right">
          {selectedBlock && (
            <BlockInspector
              block={selectedBlock} page={page}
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
                apply(d => { d.c.layout.pages[page] = d.c.layout.pages[page].filter(b => b.id !== selectedBlock.id); });
                setSelection(null);
              }}
              onMove={dir => apply(d => {
                const list = d.c.layout.pages[page];
                d.c.layout.pages[page] = move(list, list.findIndex(b => b.id === selectedBlock.id), dir);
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
                <span className="cz-layer__label">{GLYPHS[t.icon] || '•'} {t.label}<small>{t.id}{t.id === 'order' ? ' · always on' : t.visible ? '' : ' · hidden'}</small></span>
                <button type="button" title={t.visible ? 'Hide' : 'Show'} onClick={e => { e.stopPropagation(); apply(d => { const x = d.c.tabs[i]; x.visible = x.id === 'order' ? true : !x.visible; }); }}>{t.visible ? '👁' : '🙈'}</button>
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
                <span className="cz-layer__label">{GLYPHS[s.icon] || '•'} {s.label}<small>{s.id}{s.visible ? '' : ' · hidden'}</small></span>
                <button type="button" title={s.visible ? 'Hide' : 'Show'} onClick={e => { e.stopPropagation(); apply(d => { d.c.socials[i].visible = !d.c.socials[i].visible; }); }}>{s.visible ? '👁' : '🙈'}</button>
                <button type="button" title="Move up" onClick={e => { e.stopPropagation(); apply(d => { d.c.socials = move(d.c.socials, i, -1); }); }}>↑</button>
                <button type="button" title="Move down" onClick={e => { e.stopPropagation(); apply(d => { d.c.socials = move(d.c.socials, i, 1); }); }}>↓</button>
              </div>
            ))}
          </details>

          <LegacyPanels draft={draft} apply={apply} />
        </aside>
      </div>
    </div>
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

function BlockInspector({ block, page, patch, onDuplicate, onRemove, onMove }: {
  block: LayoutBlock; page: PageId; patch: Patch<LayoutBlock>;
  onDuplicate: () => void; onRemove: () => void; onMove: (dir: -1 | 1) => void;
}) {
  const custom = isCustomBlock(block.type);
  return (
    <div className="cz-inspector">
      <h3 className="cz-panel__title">Block: {block.label}</h3>
      <p className="cz-hint">{PAGE_LABELS[page]} · {block.type}{custom ? ' · custom (can repeat)' : ''}</p>
      <div className="cz-actions">
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => patch(b => { b.visible = !b.visible; })}>
          {block.visible ? '🙈 Hide' : '👁 Show'}
        </button>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => onMove(-1)}>↑ Up</button>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => onMove(1)}>↓ Down</button>
        {custom && <button type="button" className="btn btn--secondary btn--sm" onClick={onDuplicate}>⧉ Duplicate</button>}
        <button type="button" className="btn btn--danger btn--sm" onClick={onRemove}>Remove</button>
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
        <span>Visible{tab.id === 'order' ? ' (always on)' : ''}</span>
        <Toggle checked={tab.visible} label={`Show ${tab.id} tab`}
          onChange={v => patch(t => { t.visible = t.id === 'order' ? true : v; })} />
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
        <span>Visible</span>
        <Toggle checked={social.visible} label={`Show ${social.id}`}
          onChange={v => patch(s => { s.visible = v; })} />
      </div>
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
  draft: Draft; apply: (fn: (d: Draft) => void, key?: string) => void;
}) {
  const c = draft.c;
  return (
    <>
      <details className="cz-details">
        <summary>📰 NEWS ticker</summary>
        <label className="cz-field"><span>Mode</span>
          <select className="form-input" value={c.news.mode}
            onChange={e => apply(d => { d.c.news.mode = e.target.value as Draft['c']['news']['mode']; })}>
            <option value="scrolling">Scrolling</option>
            <option value="static">Static</option>
            <option value="hidden">Hidden / remove</option>
          </select>
        </label>
        <label className="cz-field"><span>Label</span>
          <input className="form-input" value={c.news.label} maxLength={16}
            onChange={e => apply(d => { d.c.news.label = e.target.value; }, 'news-label')} />
        </label>
        <label className="cz-field"><span>Ticker text (empty uses Marquee Text)</span>
          <textarea className="form-input" rows={2} value={c.news.text} maxLength={300}
            onChange={e => apply(d => { d.c.news.text = e.target.value; }, 'news-text')} />
        </label>
        <SliderField label="Scroll speed (seconds)" value={c.news.speed} min={5} max={60} unit="s"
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
  apply: (fn: (d: Draft) => void, key?: string) => void;
  patchBlock: (id: string, fn: (b: LayoutBlock) => void, key?: string) => void;
  patchTab: (id: string, fn: (t: Draft['c']['tabs'][number]) => void, key?: string) => void;
  patchSocial: (id: string, fn: (s: Draft['c']['socials'][number]) => void, key?: string) => void;
  onMoveBlock: (id: string, dir: -1 | 1) => void;
  onDuplicateBlock: (id: string) => void;
  onRemoveBlock: (id: string) => void;
  onAddBlock: (type: string, label?: string) => void;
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

function InlineToolbar({ draft, page, selection, actions, onClose }: {
  draft: Draft; page: PageId; selection: Selection; actions: InlineActions; onClose: () => void;
}) {
  const c = draft.c;
  if (!selection) return null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (selection.kind === 'tab') {
    const tab = c.tabs.find(t => t.id === selection.id);
    if (!tab) return null;
    const i = c.tabs.findIndex(t => t.id === tab.id);
    const patch = (fn: (t: typeof tab) => void, key?: string) => actions.patchTab(tab.id, fn, key);
    return (
      <div className="cz-inline" onClick={stop} onPointerDown={stop}>
        <div className="cz-inline__head"><b>Tab: {tab.label}</b>
          <span>
            <button type="button" title="Move tab left" onClick={() => actions.apply(d => { d.c.tabs = move(d.c.tabs, i, -1); })}>←</button>
            <button type="button" title="Move tab right" onClick={() => actions.apply(d => { d.c.tabs = move(d.c.tabs, i, 1); })}>→</button>
            <button type="button" title={tab.visible ? 'Hide tab' : 'Show tab'}
              onClick={() => patch(t => { t.visible = t.id === 'order' ? true : !t.visible; })}>{tab.visible ? '🙈' : '👁'}</button>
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
      </div>
    );
  }

  if (selection.kind === 'social') {
    const social = c.socials.find(s => s.id === selection.id);
    if (!social) return null;
    const i = c.socials.findIndex(s => s.id === social.id);
    const patch = (fn: (s: typeof social) => void, key?: string) => actions.patchSocial(social.id, fn, key);
    return (
      <div className="cz-inline" onClick={stop} onPointerDown={stop}>
        <div className="cz-inline__head"><b>Social: {social.label}</b>
          <span>
            <button type="button" title="Move left" onClick={() => actions.apply(d => { d.c.socials = move(d.c.socials, i, -1); })}>←</button>
            <button type="button" title="Move right" onClick={() => actions.apply(d => { d.c.socials = move(d.c.socials, i, 1); })}>→</button>
            <button type="button" title={social.visible ? 'Hide' : 'Show'}
              onClick={() => patch(s => { s.visible = !s.visible; })}>{social.visible ? '🙈' : '👁'}</button>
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
      </div>
    );
  }

  const block = c.layout.pages[page].find(b => b.id === selection.id);
  if (!block) return null;
  const patch = (fn: (b: LayoutBlock) => void, key?: string) => actions.patchBlock(block.id, fn, key);
  const custom = isCustomBlock(block.type);
  const hasText = custom || ['news', 'invite', 'verify', 'promote', 'contact', 'terms'].includes(block.type);
  return (
    <div className="cz-inline" onClick={stop} onPointerDown={stop}>
      <div className="cz-inline__head"><b>{block.label}</b>
        <span>
          <button type="button" title="Move up" onClick={() => actions.onMoveBlock(block.id, -1)}>↑</button>
          <button type="button" title="Move down" onClick={() => actions.onMoveBlock(block.id, 1)}>↓</button>
          <button type="button" title={block.visible ? 'Hide block' : 'Show block'}
            onClick={() => patch(b => { b.visible = !b.visible; })}>{block.visible ? '🙈' : '👁'}</button>
          {custom && <button type="button" title="Duplicate block" onClick={() => actions.onDuplicateBlock(block.id)}>⧉</button>}
          <button type="button" title="Remove block" onClick={() => actions.onRemoveBlock(block.id)}>🗑</button>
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
            <button type="button" className="btn btn--secondary btn--sm"
              onClick={() => actions.apply(d => { d.c.profileButton.visible = !d.c.profileButton.visible; })}>
              {c.profileButton.visible ? 'Hide button' : 'Show button'}
            </button>
          </div>
          {c.profileButton.action === 'url' && (
            <input className="form-input" aria-label="Profile button link" value={c.profileButton.url} placeholder="https://…"
              onChange={e => actions.apply(d => { d.c.profileButton.url = e.target.value; }, 'pb-url')} />
          )}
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
      {block.type === 'news' && (
        <div className="cz-inline__special">
          <b>NEWS ticker</b>
          <div className="cz-inline__row">
            <select className="form-input" aria-label="NEWS mode" value={c.news.mode}
              onChange={e => actions.apply(d => { d.c.news.mode = e.target.value as Draft['c']['news']['mode']; })}>
              <option value="scrolling">Scrolling</option><option value="static">Static</option>
              <option value="hidden">Hidden</option>
            </select>
            <input className="form-input" aria-label="NEWS label" value={c.news.label} maxLength={16}
              onChange={e => actions.apply(d => { d.c.news.label = e.target.value; }, 'news-label')} />
          </div>
          <SliderField label="Scroll seconds" value={c.news.speed} min={5} max={60} unit="s"
            onChange={v => actions.apply(d => { d.c.news.speed = v; }, 'news-speed')} />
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
  const screenRef = useRef<HTMLDivElement>(null);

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
      <div ref={screenRef} className="cz-phone__screen" style={{
        background: style.bg || '#080d19', color: style.text || '#ffffff',
        padding: Math.max(10, style.padding), gap: Math.max(8, style.gap),
      }}>
        {c.layout.pages[page]
          .filter(b => b.visible || showHidden)
          .map(b => {
            const selected = selection?.kind === 'block' && selection.id === b.id;
            return (
            <div
              key={b.id}
              data-cz-block={b.id}
              draggable={!selected}
              onDragStart={e => { e.stopPropagation(); onDragStart(b.id); }}
              onDragOver={e => { e.preventDefault(); onDragOver(b.id); }}
              onDragEnd={onDragEnd}
              onClick={e => { e.stopPropagation(); onSelectBlock(b.id); }}
              className={`cz-block ${selected ? 'cz-block--selected' : ''} ${b.visible ? '' : 'cz-block--ghost'}`}
              style={{
                width: `${b.width}%`, maxWidth: '100%', boxSizing: 'border-box', marginInline: 'auto',
                marginTop: b.margin, marginBottom: b.margin,
                minHeight: b.height || undefined, padding: b.padding,
                borderRadius: b.radius, fontSize: Math.min(b.font, 24), lineHeight: 1.3,
                textAlign: b.align, overflowWrap: 'anywhere',
                color: b.colors.text || undefined,
                background: b.colors.bg || (CARD_TYPES.has(b.type) ? 'rgba(127,127,127,.10)' : 'transparent'),
                border: `1px solid ${b.colors.border || (CARD_TYPES.has(b.type) ? 'rgba(127,127,127,.22)' : 'transparent')}`,
                ['--blk-accent' as any]: b.colors.accent || draft.secondary,
                ['--blk-icon' as any]: b.colors.icon || b.colors.accent || draft.secondary,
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
              {!b.visible && <div className="cz-block__ghostlabel">hidden · {b.label}</div>}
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
          {CUSTOM_BLOCK_TYPES.map(t => (
            <button key={t.type} type="button"
              onClick={() => { actions.onAddBlock(t.type); setAddOpen(false); }}>+ {t.label}</button>
          ))}
          {missingFunctional.map(f => (
            <button key={f.type} type="button"
              onClick={() => { actions.onAddBlock(f.type, f.label); setAddOpen(false); }}>+ {f.label}</button>
          ))}
        </div>
      )}

      <InlineToolbar draft={draft} page={page} selection={selection} actions={actions}
        onClose={onClearSelection} />

      <nav className="cz-tabbar" aria-label="Customer bottom tabs">
        {visibleTabs.map(t => {
          const active = t.id === page;
          const selected = selection?.kind === 'tab' && selection.id === t.id;
          const color = active ? (t.activeColor || draft.secondary) : (t.textColor || '#94a3b8');
          return (
            <div key={t.id} role="button" tabIndex={0} onClick={() => onSelectTab(t.id)}
              onKeyDown={e => { if (e.key === 'Enter') onSelectTab(t.id); }}
              className={`cz-tab ${selected ? 'cz-tab--selected' : ''}`}
              style={{
                background: t.bgColor || '#0d1526', color,
                fontSize: Math.min(t.font, 16), minHeight: Math.min(t.height, 80),
                fontWeight: active ? 800 : 500,
              }}
              title={`${t.label} tab — tap to open and edit here`}>
              <span style={{ color: t.iconColor || color, fontSize: Math.min(t.font + 6, 22), lineHeight: 1 }}>{GLYPHS[t.icon] || '•'}</span>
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

function Field({ label, value, accent, onLabel }: {
  label: string; value: string; accent?: boolean; onLabel?: (v: string) => void;
}) {
  return (
    <div style={{ textAlign: 'left', minWidth: 0 }}>
      <div style={{ fontSize: '.82em', opacity: .7, marginBottom: 4, fontWeight: 700 }}>
        {onLabel ? <EditableText value={label} onCommit={onLabel} /> : label}
      </div>
      <div style={{
        padding: '10px 12px', borderRadius: 10, background: 'rgba(255,255,255,.06)',
        border: '1px solid rgba(255,255,255,.1)', color: accent ? 'var(--blk-accent)' : undefined,
      }}>{value}</div>
    </div>
  );
}
function Row({ icon, title, sub, right, onTitle, onSub }: {
  icon: string; title: string; sub?: string; right?: string;
  onTitle?: (v: string) => void; onSub?: (v: string) => void;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left' }}>
      <span style={{ color: 'var(--blk-icon)', fontSize: '1.25em', width: 26, textAlign: 'center' }}>{icon}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <b style={{ display: 'block', overflowWrap: 'anywhere' }}>
          {onTitle ? <EditableText value={title} onCommit={onTitle} /> : title}
        </b>
        {(sub || onSub) && (
          <small style={{ opacity: .7, display: 'block', overflowWrap: 'anywhere' }}>
            {onSub ? <EditableText value={sub || ''} onCommit={onSub} /> : sub}
          </small>
        )}
      </span>
      {right && <b style={{ color: 'var(--blk-accent)' }}>{right}</b>}
      <span style={{ opacity: .45 }}>›</span>
    </div>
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
  const alignFlex = b.align === 'center' ? 'center' : b.align === 'right' ? 'flex-end' : 'flex-start';
  switch (b.type) {
    case 'header':
      return (
        <div className="cz-mock-header">
          {preview.photoUrl
            ? <img className="cz-mock-avatar" style={{ borderColor: primary, objectFit: 'cover' }} src={preview.photoUrl} alt="" />
            : <span className="cz-mock-avatar" style={{ borderColor: primary }}>{(preview.name || RESELLER_INITIAL).slice(0, 1)}</span>}
          <span className="cz-mock-header__info">
            <b>{preview.name} <span style={{ color: primary }}>✓</span></b>
            <small>{preview.balance.toFixed(2)} ETB</small>
          </span>
          {c.profileButton.visible && (
            <span className="cz-mock-profile-btn" style={{ borderColor: primary, color: primary }}
              title="Tap text to rename profile button">
              {GLYPHS[c.profileButton.icon] ? `${GLYPHS[c.profileButton.icon]} ` : ''}
              <EditableText value={c.profileButton.label}
                onCommit={v => actions.apply(d => { d.c.profileButton.label = v.slice(0, 24) || d.c.profileButton.label; })} />
            </span>
          )}
          {c.features.notifications && <span className="cz-mock-icon" style={{ color: 'var(--blk-icon)' }}>🔔</span>}
          {c.features.search && <span className="cz-mock-icon" style={{ color: secondary }}>🔍</span>}
        </div>
      );
    case 'news':
      return (
        <div className="cz-mock-news" style={{ justifyContent: alignFlex }}>
          <b style={{ color: b.colors.accent || secondary }}>
            <EditableText value={c.news.label || b.label}
              onCommit={v => actions.apply(d => { d.c.news.label = v.slice(0, 16) || 'NEWS'; })} />
          </b>
          <span className="cz-mock-news__text">
            <EditableText value={b.text || c.news.text || `Welcome to ${RESELLER_NAME}`}
              onCommit={v => actions.apply(d => { d.c.news.text = v.slice(0, 300); })} />
            {c.news.mode === 'static' ? '' : ' ···'}
          </span>
        </div>
      );
    case 'verify':
      return (
        <div>
          <div><EditableText multiline value={b.text || 'Verify your phone number to secure your account'} onCommit={editText} /></div>
          <b style={{ color: 'var(--blk-accent)', display: 'inline-block', marginTop: 6 }}>Verify Now ›</b>
        </div>
      );
    case 'socials':
      return (
        <div className="cz-mock-socials">
          {c.socials.filter(x => x.visible).map(x => {
            const selected = selection?.kind === 'social' && selection.id === x.id;
            return (
            <span key={x.id} title={`${x.label} — tap to edit here`}
              onClick={e => { e.stopPropagation(); onSelectSocial(x.id); }}
              className={selected ? 'cz-mock-social cz-mock-social--selected' : 'cz-mock-social'}
              style={{ color: x.textColor || undefined, background: x.bgColor || 'transparent' }}>
              <span className="cz-mock-social__icon" style={{ color: x.iconColor || 'var(--blk-icon)' }}>
                {GLYPHS[x.icon] || '•'}
              </span>
              {selected
                ? <EditableText value={x.label}
                    onCommit={v => actions.patchSocial(x.id, y => { y.label = v.slice(0, 24) || y.label; })} />
                : <span className="cz-mock-social__label">{x.label}</span>}
            </span>
            );
          })}
          {!c.socials.some(x => x.visible) && <span style={{ opacity: .6 }}>No social buttons visible</span>}
        </div>
      );
    case 'category':
      return <Field label={b.label} value={`${preview.category}  ▾`} onLabel={editLabel} />;
    case 'service':
      return (
        <div style={{ display: 'grid', gap: 8 }}>
          <Field label={b.label} value={`${preview.service}  ▾`} onLabel={editLabel} />
          <small style={{ opacity: .65, textAlign: 'left' }}>Min 100 · Max 100,000 · Start: 0-1 hour</small>
        </div>
      );
    case 'orderForm':
      return (
        <div style={{ display: 'grid', gap: 10 }}>
          <Field label="Link" value="https://instagram.com/username" />
          <Field label="Quantity" value="1000" />
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ opacity: .7 }}>Charge</span>
            <b style={{ color: 'var(--blk-accent)' }}>440.00 ETB</b>
          </div>
          <span style={{
            display: 'block', textAlign: 'center', padding: '12px', borderRadius: 12,
            background: primary, color: readableTextOn(primary), fontWeight: 900,
          }}><EditableText value={b.label === 'Order form' ? 'Place Order' : b.label} onCommit={editLabel} /></span>
        </div>
      );
    case 'topServices':
      return (
        <div style={{ display: 'grid', gap: 8, textAlign: 'left' }}>
          <b><EditableText value={b.label} onCommit={editLabel} /></b>
          <Row icon="◎" title="Instagram Followers" sub="Real accounts" right="440 ETB" />
          <Row icon="♪" title="TikTok Views" sub="Fast start" right="120 ETB" />
        </div>
      );
    case 'filters':
      return (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: alignFlex }}>
          {['All', 'Pending', 'In progress', 'Completed', 'Cancelled'].map((f, i) => (
            <span key={f} style={{
              padding: '6px 11px', borderRadius: 999, fontSize: '.85em', fontWeight: i === 0 ? 800 : 500,
              background: i === 0 ? (b.colors.accent || secondary) : 'rgba(255,255,255,.07)',
              color: i === 0 ? readableTextOn(b.colors.accent || secondary) : undefined,
            }}>{f}</span>
          ))}
        </div>
      );
    case 'search':
      return <Field label={b.label} value="🔍 Search by order ID or link…" onLabel={editLabel} />;
    case 'orders':
      return (
        <div style={{ display: 'grid', gap: 10, textAlign: 'left' }}>
          {preview.orders.map(o => ({ ...o, color: /complete/i.test(o.status) ? '#22c55e' : /cancel/i.test(o.status) ? '#ef4444' : secondary })).map(o => (
            <div key={o.id} style={{ padding: 10, borderRadius: 12, background: 'rgba(255,255,255,.045)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <b>{o.id}</b><span style={{ color: o.color, fontWeight: 700, fontSize: '.85em' }}>{o.status}</span>
              </div>
              <div style={{ opacity: .85, marginTop: 2 }}>{o.name}</div>
              <small style={{ opacity: .65 }}>{o.charge && <>Charge <b style={{ color: 'var(--blk-accent)' }}>{o.charge}</b> · </>}{o.date}</small>
            </div>
          ))}
        </div>
      );
    case 'balance':
      return (
        <div style={{ textAlign: b.align }}>
          <small style={{ opacity: .7, letterSpacing: '.06em' }}><EditableText value={b.label} onCommit={editLabel} /></small>
          <div style={{ fontSize: '1.55em', fontWeight: 900, color: b.colors.accent || primary }}>{preview.balance.toFixed(2)} ETB</div>
          <small style={{ opacity: .65 }}>Available for orders</small>
        </div>
      );
    case 'amount':
      return (
        <div style={{ display: 'grid', gap: 10 }}>
          <Field label={b.label} value="500 ETB" accent onLabel={editLabel} />
          <div style={{ display: 'flex', gap: 6, justifyContent: alignFlex }}>
            {['100', '250', '500', '1000'].map((a, i) => (
              <span key={a} style={{
                padding: '6px 12px', borderRadius: 999, fontWeight: 700,
                background: i === 2 ? primary : 'rgba(255,255,255,.07)',
                color: i === 2 ? readableTextOn(primary) : undefined,
              }}>{a}</span>
            ))}
          </div>
        </div>
      );
    case 'methods':
      return (
        <div style={{ display: 'grid', gap: 8, textAlign: 'left' }}>
          <b><EditableText value={b.label} onCommit={editLabel} /></b>
          {['Chapa', 'Telebirr', 'CBE Birr'].map((m, i) => (
            <div key={m} style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10,
              background: 'rgba(255,255,255,.05)',
              border: `1px solid ${i === 0 ? (b.colors.accent || secondary) : 'rgba(255,255,255,.08)'}`,
            }}>
              <span style={{ color: 'var(--blk-icon)' }}>{i === 0 ? '◉' : '○'}</span><b>{m}</b>
            </div>
          ))}
        </div>
      );
    case 'depositButton':
      return (
        <span style={{
          display: 'block', textAlign: 'center', padding: '13px', borderRadius: Math.max(8, b.radius),
          background: b.colors.bg || primary, color: b.colors.text || readableTextOn(b.colors.bg || primary),
          fontWeight: 900,
        }}><EditableText value={b.text || (b.label === 'Deposit button' ? 'Deposit 500 ETB' : b.label)} onCommit={editText} /></span>
      );
    case 'depositStatus':
      return <Row icon="◷" title={b.label} sub="Last deposit completed · 500.00 ETB" right="✓" onTitle={editLabel} />;
    case 'depositHistory':
      return (
        <div style={{ display: 'grid', gap: 8, textAlign: 'left' }}>
          <b><EditableText value={b.label} onCommit={editLabel} /></b>
          {preview.deposits.map((d, i) => (
            <Row key={i} icon="▭" title={`${d.amount} · ${d.method}`} sub={d.date} right={d.status} />
          ))}
        </div>
      );
    case 'userId':
      return <Row icon="👤" title={b.label} sub={`#${preview.tgId}`} right="Copy" onTitle={editLabel} />;
    case 'invite':
      return (
        <Row icon="🎁" title={c.invite.label || b.label}
          sub={b.text || c.invite.rewardText || `Your code: ${preview.inviteCode} · Share with friends`}
          onTitle={v => actions.apply(d => { d.c.invite.label = v.slice(0, 40) || d.c.invite.label; })}
          onSub={v => actions.apply(d => { d.c.invite.rewardText = v.slice(0, 200); })} />
      );
    case 'referralEarnings':
      return <Row icon="💵" title={b.label} sub="From invited friends" right="1,240 ETB" onTitle={editLabel} />;
    case 'promote':
      return <Row icon="📢" title={b.label} sub={b.text || 'Share your link and earn'} onTitle={editLabel} onSub={editText} />;
    case 'contact':
      return <Row icon="💬" title={b.label} sub={b.text || 'Support on Telegram'} onTitle={editLabel} onSub={editText} />;
    case 'terms':
      return <Row icon="📄" title={b.label} sub={b.text || 'Read the rules'} onTitle={editLabel} onSub={editText} />;
    case 'withdraw':
      return <Row icon="💸" title={b.label} sub="Commission to Telebirr / CBE / M-Pesa" onTitle={editLabel} />;
    case 'settings':
      return <Row icon="⚙️" title={b.label} onTitle={editLabel} />;
    case 'theme':
      return <Row icon="🌙" title={b.label} sub="Dark" onTitle={editLabel} />;
    case 'language':
      return <Row icon="🌐" title={b.label} sub="English" onTitle={editLabel} />;
    case 'logout':
      return <Row icon="🚪" title={b.label} onTitle={editLabel} />;
    case 'text':
      return <div style={{ whiteSpace: 'pre-wrap' }}><EditableText multiline value={b.text || b.label} onCommit={editText} /></div>;
    case 'button':
      return (
        <span style={{
          display: 'inline-block', padding: '11px 22px', borderRadius: 999, fontWeight: 900,
          background: b.colors.bg || primary, color: b.colors.text || readableTextOn(b.colors.bg || primary),
        }}><EditableText value={b.text || b.label} onCommit={editText} /></span>
      );
    case 'banner':
      return (
        <div style={{
          padding: '6px 4px', borderRadius: Math.max(0, b.radius - 4),
          background: b.colors.bg ? 'transparent' : `linear-gradient(135deg, ${primary}, ${secondary})`,
          color: b.colors.text || readableTextOn(primary), fontWeight: 900,
        }}><EditableText multiline value={b.text || b.label} onCommit={editText} /></div>
      );
    case 'spacer':
      return <div style={{ minHeight: Math.max(8, b.height || 24) }} aria-label="Spacer" />;
    case 'divider':
      return <div style={{ borderTop: `2px solid ${b.colors.border || b.colors.accent || 'rgba(255,255,255,.18)'}` }} />;
    default:
      return <div><EditableText multiline value={b.text || b.label} onCommit={editText} /></div>;
  }
}
