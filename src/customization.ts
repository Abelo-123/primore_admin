// Admin-controlled customer Mini App customization (schema version 2).
// Version 1 fields (socials/tabs/news/profileButton/invite/features) are kept
// for compatibility; version 2 adds a per-page block layout + page styles and
// extra colors on tabs/socials. Defaults reproduce the original app.
// Empty color string = inherit (brand color / page color).
export interface SocialCustom {
  id: string; label: string; icon: string; visible: boolean; target: string;
  textColor: string; iconColor: string; bgColor: string;
}
export interface TabCustom {
  id: string; label: string; icon: string; visible: boolean;
  textColor: string; bgColor: string; activeColor: string; iconColor: string;
  font: number; height: number;
}
export type PageId = 'order' | 'history' | 'deposit' | 'more';
export const PAGE_IDS: PageId[] = ['order', 'history', 'deposit', 'more'];
export const PAGE_LABELS: Record<PageId, string> = {
  order: 'Order', history: 'History', deposit: 'Deposit', more: 'More',
};

export interface BlockColors { text: string; bg: string; border: string; accent: string; icon: string }
export interface LayoutBlock {
  id: string;
  type: string;
  label: string;
  text: string;
  url: string;
  visible: boolean;
  width: number;   // percent 40-100
  height: number;  // px, 0 = auto
  font: number;    // px
  padding: number; // px
  margin: number;  // px vertical
  radius: number;  // px
  align: 'left' | 'center' | 'right';
  colors: BlockColors;
}
export interface PageStyle { bg: string; text: string; padding: number; gap: number }
export interface AppLayout {
  version: 2;
  pages: Record<PageId, LayoutBlock[]>;
  pageStyles: Record<PageId, PageStyle>;
}
export type ThemeMode = 'dark' | 'light';
export type ThemePreference = 'system' | ThemeMode;
export interface ThemeVariant extends Omit<AppCustomization, 'appearance'> {
  brandPrimaryColor: string; brandSecondaryColor: string;
}
export interface AppCustomization {
  appearance?: { mode: ThemePreference; dark: ThemeVariant; light: ThemeVariant };
  socials: SocialCustom[];
  tabs: TabCustom[];
  news: { mode: 'scrolling' | 'static' | 'hidden'; label: string; text: string; speed: number };
  profileButton: { visible: boolean; label: string; action: string; url: string; icon: string };
  invite: { enabled: boolean; label: string; rewardText: string };
  features: Record<string, boolean>;
  layout: AppLayout;
}

// Functional block types available per page (custom types can repeat anywhere).
export const FUNCTIONAL_BLOCKS: Record<PageId, { type: string; label: string }[]> = {
  order: [
    { type: 'header', label: 'Profile header' },
    { type: 'news', label: 'NEWS ticker' },
    { type: 'verify', label: 'Verify phone' },
    { type: 'socials', label: 'Social buttons' },
    { type: 'category', label: 'Category picker' },
    { type: 'service', label: 'Service picker' },
    { type: 'orderForm', label: 'Order form' },
    { type: 'topServices', label: 'Top services' },
  ],
  history: [
    { type: 'header', label: 'Profile header' },
    { type: 'filters', label: 'Order filters' },
    { type: 'search', label: 'Search orders' },
    { type: 'orders', label: 'Order list' },
  ],
  deposit: [
    { type: 'header', label: 'Profile header' },
    { type: 'balance', label: 'Balance card' },
    { type: 'amount', label: 'Amount picker' },
    { type: 'methods', label: 'Payment methods' },
    { type: 'depositButton', label: 'Deposit button' },
    { type: 'depositStatus', label: 'Deposit status' },
    { type: 'depositHistory', label: 'Deposit history' },
  ],
  more: [
    { type: 'header', label: 'Profile header' },
    { type: 'userId', label: 'User ID' },
    { type: 'invite', label: 'Invite friends' },
    { type: 'referralEarnings', label: 'Referral earnings' },
    { type: 'promote', label: 'Promote / earn' },
    { type: 'contact', label: 'Contact us' },
    { type: 'terms', label: 'Terms' },
    { type: 'withdraw', label: 'Withdraw commission' },
    { type: 'settings', label: 'Settings' },
    { type: 'theme', label: 'Theme' },
    { type: 'language', label: 'Language' },
    { type: 'logout', label: 'Log out' },
  ],
};
export const CUSTOM_BLOCK_TYPES = [
  { type: 'text', label: 'Custom text' },
  { type: 'button', label: 'Custom button' },
  { type: 'banner', label: 'Custom banner' },
  { type: 'spacer', label: 'Spacer' },
  { type: 'divider', label: 'Divider' },
];
export const isCustomBlock = (type: string) => CUSTOM_BLOCK_TYPES.some(c => c.type === type);

const emptyColors = (): BlockColors => ({ text: '', bg: '', border: '', accent: '', icon: '' });

export function makeBlock(page: PageId, type: string, label?: string): LayoutBlock {
  const defLabel = label
    || FUNCTIONAL_BLOCKS[page].find(b => b.type === type)?.label
    || CUSTOM_BLOCK_TYPES.find(b => b.type === type)?.label
    || type;
  const custom = isCustomBlock(type);
  return {
    id: custom ? `${type}-${Math.random().toString(36).slice(2, 9)}` : type,
    type,
    label: defLabel,
    text: type === 'text' ? 'Your text here'
      : type === 'button' ? 'Tap here'
      : type === 'banner' ? 'Special offer' : '',
    url: '',
    visible: true,
    width: 100,
    height: type === 'spacer' ? 24 : 0,
    font: 14,
    padding: type === 'divider' || type === 'spacer' ? 0 : 12,
    margin: 0,
    radius: 14,
    align: type === 'text' || type === 'button' || type === 'banner' ? 'center' : 'left',
    colors: emptyColors(),
  };
}

function defaultBlocks(page: PageId, hidden: string[] = []): LayoutBlock[] {
  return FUNCTIONAL_BLOCKS[page].map(({ type, label }) => {
    const b = makeBlock(page, type, label);
    if (hidden.includes(type)) b.visible = false;
    return b;
  });
}

const defaultPageStyle = (): PageStyle => ({ bg: '', text: '', padding: 0, gap: 0 });

export const DEFAULT_LAYOUT: AppLayout = {
  version: 2,
  pages: {
    order: defaultBlocks('order', ['topServices']),
    history: defaultBlocks('history'),
    deposit: defaultBlocks('deposit'),
    more: defaultBlocks('more', ['withdraw', 'settings', 'language', 'logout']),
  },
  pageStyles: {
    order: defaultPageStyle(), history: defaultPageStyle(),
    deposit: defaultPageStyle(), more: defaultPageStyle(),
  },
};

export const DEFAULT_CUSTOMIZATION: AppCustomization = {
  socials: [
    ['top', 'Top'], ['youtube', 'YouTube'], ['tiktok', 'TikTok'], ['telegram', 'Telegram'],
    ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['twitter', 'Twitter/X'], ['other', 'Other'],
  ].map(([id, label]) => ({
    id, label, icon: id, visible: true, target: '', textColor: '', iconColor: '', bgColor: '',
  })),
  tabs: [
    { id: 'order', label: 'Order', icon: 'grid' },
    { id: 'history', label: 'History', icon: 'clock' },
    { id: 'deposit', label: 'Deposit', icon: 'card' },
    { id: 'more', label: 'More', icon: 'menu' },
  ].map(t => ({
    ...t, visible: true, textColor: '', bgColor: '', activeColor: '', iconColor: '',
    font: 12, height: 64,
  })),
  news: { mode: 'scrolling', label: 'NEWS', text: '', speed: 18 },
  profileButton: { visible: true, label: '+ ADD FUNDS', action: 'deposit', url: '', icon: 'plus' },
  invite: { enabled: true, label: 'Invite Friends', rewardText: '' },
  features: {
    verifyPhone: true, search: true, notifications: true, categories: true,
    topServices: true, historyFilters: true, deposit: true, withdraw: true,
    support: true, holidayPromo: true,
  },
  layout: structuredClone(DEFAULT_LAYOUT),
};

const clamp = (v: any, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};
const hexOrEmpty = (v: any): string =>
  (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : '');

// Stored font is percent (100 = normal 14px). Legacy published configs were
// clamped to exactly 70 when admin px values hit the backend percent floor;
// that exact value is the corrupted default, not an intentional 70%.
export function fontPercentToPx(v: any, basePx = 14): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return basePx;
  if (n === 70) return basePx;
  if (n > 36) return Math.max(9, Math.min(36, Math.round((n / 100) * basePx)));
  return Math.max(9, Math.min(36, Math.round(n)));
}

function normalizeBlock(raw: any, page: PageId): LayoutBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '');
  const functional = FUNCTIONAL_BLOCKS[page].some(b => b.type === type);
  if (!functional && !isCustomBlock(type)) return null;
  const base = makeBlock(page, type);
  const id = functional ? type
    : (typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 60) : base.id);
  return {
    id,
    type,
    label: String(raw.label || base.label).slice(0, 60),
    text: String(raw.text ?? base.text).slice(0, 500),
    url: String(raw.url || '').slice(0, 500),
    visible: raw.visible !== false,
    width: clamp(raw.width, 40, 100, 100),
    height: clamp(raw.height, 0, 400, base.height),
    font: fontPercentToPx(raw.font, 14),
    padding: clamp(raw.padding, 0, 40, base.padding),
    margin: clamp(raw.margin, 0, 40, 0),
    radius: clamp(raw.radius, 0, 40, 14),
    align: ['left', 'center', 'right'].includes(raw.align) ? raw.align : base.align,
    colors: {
      text: hexOrEmpty(raw.colors?.text),
      bg: hexOrEmpty(raw.colors?.bg),
      border: hexOrEmpty(raw.colors?.border),
      accent: hexOrEmpty(raw.colors?.accent),
      icon: hexOrEmpty(raw.colors?.icon),
    },
  };
}

function normalizeLayout(input: any, legacy: Omit<AppCustomization, 'layout'>): AppLayout {
  const layout = structuredClone(DEFAULT_LAYOUT);
  const hasLayout = input && typeof input === 'object' && input.pages && typeof input.pages === 'object';
  if (!hasLayout) {
    // Migrating a version 1 customization: keep what customers see today by
    // deriving block visibility from the legacy switches.
    const setVisible = (page: PageId, type: string, visible: boolean) => {
      const b = layout.pages[page].find(x => x.type === type);
      if (b) b.visible = visible;
    };
    setVisible('order', 'news', legacy.news.mode !== 'hidden');
    setVisible('order', 'verify', legacy.features.verifyPhone !== false);
    setVisible('order', 'socials', legacy.features.categories !== false);
    setVisible('order', 'topServices', legacy.features.topServices !== false);
    setVisible('history', 'filters', legacy.features.historyFilters !== false);
    setVisible('more', 'invite', legacy.invite.enabled !== false);
    setVisible('more', 'withdraw', legacy.features.withdraw !== false);
    setVisible('more', 'contact', legacy.features.support !== false);
    return layout;
  }
  for (const page of PAGE_IDS) {
    const list = input.pages[page];
    if (Array.isArray(list)) {
      const seen = new Set<string>();
      const out: LayoutBlock[] = [];
      for (const raw of list) {
        const block = normalizeBlock(raw, page);
        if (!block || seen.has(block.id)) continue;
        seen.add(block.id);
        out.push(block);
      }
      layout.pages[page] = out;
    }
    const style = input.pageStyles?.[page];
    if (style && typeof style === 'object') {
      layout.pageStyles[page] = {
        bg: hexOrEmpty(style.bg),
        text: hexOrEmpty(style.text),
        padding: clamp(style.padding, 0, 40, 0),
        gap: clamp(style.gap, 0, 40, 0),
      };
    }
  }
  return layout;
}

function normalizeCustomizationCore(input: any): AppCustomization {
  const d = DEFAULT_CUSTOMIZATION;
  if (!input || typeof input !== 'object') return structuredClone(d);
  const mergeList = (list: any, defaults: any[], forceVisibleId?: string) => {
    if (!Array.isArray(list) || !list.length) return structuredClone(defaults);
    const known = new Map(defaults.map((x: any) => [x.id, x]));
    const seen = new Set<string>();
    const out: any[] = [];
    for (const item of list) {
      if (!item || !known.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      const def = known.get(item.id);
      const merged: any = {
        ...def, ...item,
        label: String(item.label || def.label).slice(0, 40),
        visible: item.id === forceVisibleId ? true : item.visible !== false,
      };
      for (const key of ['textColor', 'iconColor', 'bgColor', 'activeColor']) {
        if (key in def) merged[key] = hexOrEmpty(item[key]);
      }
      if ('font' in def) merged.font = Math.min(20, fontPercentToPx(item.font, 12));
      if ('height' in def) merged.height = clamp(item.height, 44, 96, def.height);
      out.push(merged);
    }
    for (const def of defaults) if (!seen.has(def.id)) out.push(structuredClone(def));
    return out;
  };
  const legacy: Omit<AppCustomization, 'layout'> = {
    socials: mergeList(input.socials, d.socials),
    tabs: mergeList(input.tabs, d.tabs, 'order'),
    news: {
      mode: ['scrolling', 'static', 'hidden'].includes(input.news?.mode) ? input.news.mode : 'scrolling',
      label: String(input.news?.label || 'NEWS').slice(0, 16),
      text: String(input.news?.text || '').slice(0, 300),
      speed: Math.max(5, Math.min(60, Number(input.news?.speed) || 18)),
    },
    profileButton: { ...d.profileButton, ...(input.profileButton || {}) },
    invite: { ...d.invite, ...(input.invite || {}) },
    features: { ...d.features, ...(input.features || {}) },
  };
  return { ...legacy, layout: normalizeLayout(input.layout, legacy) };
}


// Separate dark/light variants. Legacy single theme becomes the variant
// matching its page background; the other is the same content recolored.
function isLightHex(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return false;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.55;
}
export function recolorVariant(source: AppCustomization, mode: ThemeMode): ThemeVariant {
  const c = structuredClone(source); delete c.appearance;
  const light = mode === 'light';
  const pageBg = light ? '#fff7ed' : '#080d19';
  const pageText = light ? '#1c1917' : '#ffffff';
  const cardBg = light ? '#ffffff' : '#101827';
  const border = light ? '#fdba74' : '#2a3650';
  const primary = light ? '#b45309' : '#ffd700';
  const secondary = light ? '#0f766e' : '#00f5d4';
  for (const page of PAGE_IDS) {
    c.layout.pageStyles[page] = { ...c.layout.pageStyles[page], bg: pageBg, text: pageText,
      padding: c.layout.pageStyles[page].padding || 12, gap: c.layout.pageStyles[page].gap || 10 };
    c.layout.pages[page] = c.layout.pages[page].map(b => ({ ...b,
      colors: ['header', 'news', 'socials', 'text', 'spacer', 'divider'].includes(b.type)
        ? { text: pageText, bg: b.type === 'news' ? cardBg : '', border: b.type === 'news' ? border : '', accent: secondary, icon: secondary }
        : { text: pageText, bg: cardBg, border, accent: secondary, icon: secondary } }));
  }
  c.tabs = c.tabs.map(t => ({ ...t, bgColor: light ? '#ffedd5' : '#0d1526',
    textColor: light ? '#57534e' : '#94a3b8', activeColor: light ? '#9a3412' : secondary, iconColor: secondary }));
  c.socials = c.socials.map(x => ({ ...x, bgColor: cardBg, textColor: pageText, iconColor: secondary }));
  return { ...c, brandPrimaryColor: primary, brandSecondaryColor: secondary };
}
export function variantFromCore(c: AppCustomization, primary: string, secondary: string): ThemeVariant {
  const core = structuredClone(c); delete core.appearance;
  return { ...core, brandPrimaryColor: primary, brandSecondaryColor: secondary };
}
export function normalizeCustomization(input: any): AppCustomization {
  const core = normalizeCustomizationCore(input);
  const appearanceIn = (input && typeof input === 'object' && input.appearance) || {};
  const mode: ThemePreference = ['system', 'dark', 'light'].includes(appearanceIn.mode) ? appearanceIn.mode : 'system';
  const legacyLight = isLightHex(core.layout.pageStyles.order.bg);
  const normalizeVariant = (raw: any, fallback: ThemeVariant): ThemeVariant => {
    if (!raw || typeof raw !== 'object' || !Object.keys(raw).length) return fallback;
    const vc = normalizeCustomizationCore(raw);
    return variantFromCore(vc, hexOrEmpty(raw.brandPrimaryColor ?? raw.brand_primary_color) || fallback.brandPrimaryColor,
      hexOrEmpty(raw.brandSecondaryColor ?? raw.brand_secondary_color) || fallback.brandSecondaryColor);
  };
  core.appearance = {
    mode,
    dark: normalizeVariant(appearanceIn.dark, legacyLight ? recolorVariant(core, 'dark') : variantFromCore(core, '#ffd700', '#00f5d4')),
    light: normalizeVariant(appearanceIn.light, legacyLight ? variantFromCore(core, '#b45309', '#0f766e') : recolorVariant(core, 'light')),
  };
  return core;
}
