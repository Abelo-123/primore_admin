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
export const NEWS_MODES = ['scrolling','static','fade','typewriter','pulse','card','minimal','disabled'] as const;
export type NewsMode = typeof NEWS_MODES[number];
export const normalizeNewsMode = (v:any, fb:NewsMode='scrolling'):NewsMode => v==='hidden' ? 'disabled' : (NEWS_MODES.includes(v) ? v : fb);

export const SHAPE_KINDS = ['circle','hexagon','square','rounded','pill','diamond','squircle','blob','arch'] as const;
export type ShapeKind = typeof SHAPE_KINDS[number];
export interface ShapeCustom { social: ShapeKind; header: ShapeKind; tab: ShapeKind; button: ShapeKind; card: ShapeKind }
export const DEFAULT_SHAPES: ShapeCustom = { social:'circle', header:'circle', tab:'pill', button:'pill', card:'rounded' };
export const HISTORY_TEMPLATES = ['table','classic','cards','compact','timeline','chips','grouped','grid','minimal','detailed'] as const;
export type HistoryTemplate = typeof HISTORY_TEMPLATES[number];
export function normalizeShapes(raw:any, base:ShapeCustom=DEFAULT_SHAPES):ShapeCustom {
  const pick=(v:any,fb:ShapeKind)=>SHAPE_KINDS.includes(v)?v:fb;
  const r=raw&&typeof raw==='object'?raw:{};
  return {social:pick(r.social,base.social),header:pick(r.header,base.header),tab:pick(r.tab,base.tab),button:pick(r.button,base.button),card:pick(r.card,base.card)};
}
export function normalizeHistoryTemplate(raw:any,base:HistoryTemplate='table'):HistoryTemplate {
  return HISTORY_TEMPLATES.includes(raw)?raw:base;
}
const SHAPE_CSS:Record<ShapeKind,{radius:string;clip:string}> = {
  circle:{radius:'50%',clip:'none'}, hexagon:{radius:'0',clip:'polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)'},
  square:{radius:'0',clip:'none'}, rounded:{radius:'14px',clip:'none'}, pill:{radius:'999px',clip:'none'},
  diamond:{radius:'0',clip:'polygon(50% 0,100% 50%,50% 100%,0 50%)'}, squircle:{radius:'38%',clip:'none'},
  blob:{radius:'58% 42% 55% 45% / 55% 48% 52% 45%',clip:'none'}, arch:{radius:'999px 999px 14px 14px',clip:'none'},
};
export function shapeCssVars(shapes:ShapeCustom):Record<string,string> {
  const out:Record<string,string>={};
  (Object.keys(DEFAULT_SHAPES) as (keyof ShapeCustom)[]).forEach(k=>{
    out[`--shape-${k}-radius`]=SHAPE_CSS[shapes[k]].radius;
    out[`--shape-${k}-clip`]=SHAPE_CSS[shapes[k]].clip;
  });
  return out;
}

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
  /** True only after admin explicitly reorders Order blocks. */
  orderCustomized: boolean;
}
export type ThemeMode = 'dark' | 'light';
export type ThemePreference = 'system' | ThemeMode;
export interface ThemeVariant extends Omit<AppCustomization, 'appearance'> {
  brandPrimaryColor: string; brandSecondaryColor: string;
}
export const HEADER_ICONS = ['star','wallet','gift','plus','bell','search','check','shield','crown','heart','bolt','chat','phone','globe','home','user','card','clock','menu','grid','telegram','youtube','tiktok','facebook','instagram','twitter','settings','help','share','qr'];
export interface HeaderCustomItem {
  id: string; visible: boolean; label: string; icon: string; action: string; url: string;
  color: string; bgColor: string; size: number; side: 'left' | 'right';
}
export interface HeaderCustom {
  order: string[]; identityOrder: string[]; identityVisible: boolean;
  avatar: { visible: boolean; size: number; shape: 'circle' | 'rounded' | 'square'; borderWidth: number; borderColor: string; bgColor: string };
  name: { visible: boolean; font: number; color: string };
  verified: { visible: boolean; icon: string; color: string; bgColor: string; size: number;
    position: 'afterName' | 'beforeName' | 'avatarCorner' | 'ownRow'; showWhen: 'verified' | 'always' };
  balance: { visible: boolean; label: string; format: '2dec' | '0dec' | 'compact'; currency: string;
    position: 'underName' | 'right' | 'belowHeader'; font: number; color: string };
  notifications: { size: number; color: string; bgColor: string };
  search: { size: number; color: string; bgColor: string };
  profileButtonStyle: { font: number; color: string; bgColor: string; borderColor: string; radius: number };
  customItems: HeaderCustomItem[];
}
export interface AppCustomization {
  appearance?: { mode: ThemePreference; dark: ThemeVariant; light: ThemeVariant };
  socials: SocialCustom[];
  tabs: TabCustom[];
  news: { mode: NewsMode; label: string; text: string; speed: number };
  profileButton: { visible: boolean; label: string; action: string; url: string; icon: string };
  header: HeaderCustom;
  invite: { enabled: boolean; label: string; rewardText: string };
  shapes: ShapeCustom;
  historyTemplate: HistoryTemplate;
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
    padding: 0, // exact customer default; admin can add padding explicitly
    margin: 0,
    radius: 14,
    align: type === 'text' || type === 'button' || type === 'banner' ? 'center' : 'left',
    colors: emptyColors(),
  };
}

function defaultBlocks(page: PageId, hidden: string[] = []): LayoutBlock[] {
  return FUNCTIONAL_BLOCKS[page].map(({ type, label }) => {
    const b = makeBlock(page, type, label);
    if (hidden.includes(type) && type !== 'theme') b.visible = false;
    return b;
  });
}

const defaultPageStyle = (): PageStyle => ({ bg: '', text: '', padding: 0, gap: 0 });

export const DEFAULT_LAYOUT: AppLayout = {
  version: 2,
  orderCustomized: false,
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
  header: {
    order: ['avatar', 'identity', 'profileButton', 'notifications', 'search'],
    identityOrder: ['name', 'verified', 'balance'], identityVisible: true,
    avatar: { visible: true, size: 48, shape: 'circle', borderWidth: 2, borderColor: '', bgColor: '' },
    name: { visible: true, font: 16, color: '' },
    verified: { visible: true, icon: 'check', color: '', bgColor: '', size: 16, position: 'afterName', showWhen: 'verified' },
    balance: { visible: true, label: '', format: '2dec', currency: 'ETB', position: 'underName', font: 13, color: '' },
    notifications: { size: 22, color: '', bgColor: '' },
    search: { size: 22, color: '', bgColor: '' },
    profileButtonStyle: { font: 11, color: '', bgColor: '', borderColor: '', radius: 20 },
    customItems: [],
  },
  invite: { enabled: true, label: 'Invite Friends', rewardText: '' },
  shapes: { ...DEFAULT_SHAPES },
  historyTemplate: 'table',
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
    // Theme always stays visible so customers can switch Light/Black.
    visible: type === 'theme' ? true : raw.visible !== false,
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

const DEFAULT_ORDER_TYPES = ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'];
/** Template/default layouts always put socials before Category/Service.
 *  Only an explicit admin reorder (orderCustomized) may change that. */
export function canonicalOrderBlocks(blocks: LayoutBlock[]): LayoutBlock[] {
  const functional = DEFAULT_ORDER_TYPES
    .map(type => blocks.find(b => b.type === type))
    .filter(Boolean) as LayoutBlock[];
  let i = 0;
  return blocks.map(b => DEFAULT_ORDER_TYPES.includes(b.type) ? functional[i++] : b);
}

function normalizeLayout(input: any, legacy: Omit<AppCustomization, 'layout' | 'appearance'>): AppLayout {
  const layout = structuredClone(DEFAULT_LAYOUT);
  const hasLayout = input && typeof input === 'object' && input.pages && typeof input.pages === 'object';
  if (!hasLayout) {
    // Migrating a version 1 customization: keep what customers see today by
    // deriving block visibility from the legacy switches.
    const setVisible = (page: PageId, type: string, visible: boolean) => {
      const b = layout.pages[page].find(x => x.type === type);
      if (b) b.visible = visible;
    };
    setVisible('order', 'news', legacy.news.mode !== 'disabled');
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
      // Restore Theme if an old draft/template omitted it entirely.
      if (page === 'more' && !out.some(b => b.type === 'theme')) {
        const theme = makeBlock('more', 'theme', 'Theme');
        const languageAt = out.findIndex(b => b.type === 'language');
        if (languageAt >= 0) out.splice(languageAt, 0, theme); else out.push(theme);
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
  layout.orderCustomized = input.orderCustomized === true;
  if (!layout.orderCustomized) layout.pages.order = canonicalOrderBlocks(layout.pages.order);
  return layout;
}

function normalizeHeader(raw: any): HeaderCustom {
  const d = structuredClone(DEFAULT_CUSTOMIZATION.header);
  if (!raw || typeof raw !== 'object') return d;
  const pick = (v: any, list: string[], fb: string) => list.includes(v) ? v : fb;
  const items: HeaderCustomItem[] = []; const seenItem = new Set<string>();
  for (const it of (Array.isArray(raw.customItems) ? raw.customItems : [])) {
    if (!it || typeof it !== 'object' || items.length >= 8) continue;
    const id = String(it.id || '').slice(0, 48);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || seenItem.has(id)) continue;
    seenItem.add(id);
    items.push({ id, visible: it.visible !== false, label: String(it.label || '').slice(0, 24),
      icon: pick(it.icon, HEADER_ICONS, 'star'),
      action: pick(it.action, ['deposit','invite','url','order','history','more','notifications','search','none'], 'none'),
      url: /^https:\/\/[^\s"'<>]+$/i.test(String(it.url || '')) ? String(it.url).slice(0, 500) : '',
      color: hexOrEmpty(it.color), bgColor: hexOrEmpty(it.bgColor),
      size: clamp(it.size, 14, 40, 22), side: it.side === 'left' ? 'left' : 'right' });
  }
  const knownTop = ['avatar','identity','profileButton','notifications','search', ...items.map(i => 'custom:' + i.id)];
  const order: string[] = [];
  for (const id of (Array.isArray(raw.order) ? raw.order : [])) if (knownTop.includes(id) && !order.includes(id)) order.push(id);
  for (const id of knownTop) if (!order.includes(id)) order.push(id);
  const identityOrder: string[] = [];
  for (const id of (Array.isArray(raw.identityOrder) ? raw.identityOrder : []))
    if (['name','verified','balance'].includes(id) && !identityOrder.includes(id)) identityOrder.push(id);
  for (const id of ['name','verified','balance']) if (!identityOrder.includes(id)) identityOrder.push(id);
  const a = raw.avatar || {}, n = raw.name || {}, v = raw.verified || {}, b = raw.balance || {};
  const act = (x: any, fb: any) => ({ size: clamp(x?.size, 14, 40, fb.size), color: hexOrEmpty(x?.color), bgColor: hexOrEmpty(x?.bgColor) });
  return { order, identityOrder,
    identityVisible: raw.identityVisible == null ? d.identityVisible : raw.identityVisible !== false,
    avatar: { visible: a.visible == null ? d.avatar.visible : a.visible !== false,
      size: clamp(a.size, 28, 80, d.avatar.size), shape: pick(a.shape, ['circle','rounded','square'], d.avatar.shape) as any,
      borderWidth: clamp(a.borderWidth, 0, 6, d.avatar.borderWidth),
      borderColor: hexOrEmpty(a.borderColor), bgColor: hexOrEmpty(a.bgColor) },
    name: { visible: n.visible == null ? d.name.visible : n.visible !== false,
      font: clamp(n.font, 10, 28, d.name.font), color: hexOrEmpty(n.color) },
    verified: { visible: v.visible == null ? d.verified.visible : v.visible !== false,
      icon: pick(v.icon, ['check','star','shield','crown','heart','bolt'], d.verified.icon),
      color: hexOrEmpty(v.color), bgColor: hexOrEmpty(v.bgColor), size: clamp(v.size, 10, 36, d.verified.size),
      position: pick(v.position, ['afterName','beforeName','avatarCorner','ownRow'], d.verified.position) as any,
      showWhen: pick(v.showWhen, ['verified','always'], d.verified.showWhen) as any },
    balance: { visible: b.visible == null ? d.balance.visible : b.visible !== false,
      label: String(b.label ?? d.balance.label).slice(0, 24),
      format: pick(b.format, ['2dec','0dec','compact'], d.balance.format) as any,
      currency: String(b.currency ?? d.balance.currency).slice(0, 8),
      position: pick(b.position, ['underName','right','belowHeader'], d.balance.position) as any,
      font: clamp(b.font, 9, 26, d.balance.font), color: hexOrEmpty(b.color) },
    notifications: act(raw.notifications, d.notifications), search: act(raw.search, d.search),
    profileButtonStyle: { font: clamp(raw.profileButtonStyle?.font, 9, 22, d.profileButtonStyle.font),
      color: hexOrEmpty(raw.profileButtonStyle?.color), bgColor: hexOrEmpty(raw.profileButtonStyle?.bgColor),
      borderColor: hexOrEmpty(raw.profileButtonStyle?.borderColor),
      radius: clamp(raw.profileButtonStyle?.radius, 0, 32, d.profileButtonStyle.radius) },
    customItems: items };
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
  const legacy: Omit<AppCustomization, 'layout' | 'appearance'> = {
    socials: mergeList(input.socials, d.socials),
    tabs: mergeList(input.tabs, d.tabs, 'order'),
    news: {
      mode: normalizeNewsMode(input.news?.mode),
      label: String(input.news?.label || 'NEWS').slice(0, 16),
      text: String(input.news?.text || '').slice(0, 300),
      speed: Math.max(5, Math.min(60, Number(input.news?.speed) || 18)),
    },
    profileButton: { ...d.profileButton, ...(input.profileButton || {}) },
    header: normalizeHeader(input.header),
    shapes: normalizeShapes(input.shapes),
    historyTemplate: normalizeHistoryTemplate(input.historyTemplate),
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

// Published Light variant may contain empty colors/dimensions (defaults,
// not an explicit admin design). Fill only empty colors with a true light
// palette and inherit Black proportions when Light still has default
// dimensions, so Light changes colors only and never looks squeezed.
// Explicit admin colors/dimensions in either variant are preserved.
function fillVariantDefaults(v: ThemeVariant, mode: ThemeMode): ThemeVariant {
  const light = mode === 'light';
  const pageBg = light ? '#fff7ed' : '#080d19';
  const pageText = light ? '#1c1917' : '#ffffff';
  const cardBg = light ? '#ffffff' : '#101827';
  const border = light ? '#fed7aa' : '#2a3650';
  const accent = light ? '#b45309' : '#ffd700';
  const icon = light ? '#0f766e' : '#00f5d4';
  for (const page of ['order','history','deposit','more'] as PageId[]) {
    const st = v.layout.pageStyles[page];
    if (!st.bg) st.bg = pageBg;
    if (!st.text) st.text = pageText;
    for (const b of v.layout.pages[page]) {
      if (!b.colors.text) b.colors.text = isLightHex(b.colors.bg || cardBg) ? '#1c1917' : '#ffffff';
      if (!b.colors.bg && !['header','text','spacer','divider'].includes(b.type)) b.colors.bg = cardBg;
      if (!b.colors.border && !['header','text','spacer','divider'].includes(b.type)) b.colors.border = border;
      if (!b.colors.accent) b.colors.accent = accent;
      if (!b.colors.icon) b.colors.icon = icon;
    }
  }
  v.socials = v.socials.map(x => ({ ...x,
    bgColor: x.bgColor || (light ? '#fff7ed' : '#101827'),
    textColor: x.textColor || (isLightHex(x.bgColor || (light ? '#fff7ed' : '#101827')) ? '#1c1917' : '#ffffff') }));
  v.tabs = v.tabs.map(t => ({ ...t,
    bgColor: t.bgColor || (light ? '#ffffff' : '#0d1526'),
    textColor: t.textColor || (isLightHex(t.bgColor || (light ? '#ffffff' : '#0d1526')) ? '#57534e' : '#94a3b8'),
    activeColor: t.activeColor || (light ? '#9a3412' : '#00f5d4'),
    iconColor: t.iconColor || (light ? '#0f766e' : '#00f5d4') }));
  if (!v.header.name.color) v.header.name.color = pageText;
  if (!v.header.balance.color) v.header.balance.color = light ? '#78716c' : '#94a3b8';
  if (!v.header.notifications.color) v.header.notifications.color = pageText;
  if (!v.header.notifications.bgColor) v.header.notifications.bgColor = cardBg;
  if (!v.header.search.color) v.header.search.color = icon;
  if (!v.header.search.bgColor) v.header.search.bgColor = cardBg;
  return v;
}
function syncDefaultLightDimensions(light: ThemeVariant, dark: ThemeVariant) {
  for (const page of ['order','history','deposit','more'] as PageId[]) {
    const ls = light.layout.pageStyles[page]; const ds = dark.layout.pageStyles[page];
    if (!ls.padding && ds.padding) ls.padding = ds.padding;
    if (!ls.gap && ds.gap) ls.gap = ds.gap;
    const used = new Set<number>();
    for (const b of light.layout.pages[page]) {
      const idx = dark.layout.pages[page].findIndex((d,i) => !used.has(i) && d.type === b.type);
      if (idx < 0) continue; used.add(idx);
      const d = dark.layout.pages[page][idx];
      const isDefault = b.font === 14 && !b.padding && !b.margin && !b.radius && !b.height;
      if (isDefault) { b.font=d.font; b.padding=d.padding; b.margin=d.margin; b.radius=d.radius; b.height=d.height; b.width=d.width; }
    }
  }
  for (const t of light.tabs) {
    const d = dark.tabs.find(x => x.id === t.id);
    if (!d) continue;
    if (t.font === 12 && d.font !== 12) t.font = d.font;
    if ((!t.height || t.height <= 56) && d.height > t.height) t.height = d.height;
  }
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
  const dark = fillVariantDefaults(normalizeVariant(appearanceIn.dark, legacyLight ? recolorVariant(core, 'dark') : variantFromCore(core, '#ffd700', '#00f5d4')), 'dark');
  const light = fillVariantDefaults(normalizeVariant(appearanceIn.light, legacyLight ? variantFromCore(core, '#b45309', '#0f766e') : recolorVariant(core, 'light')), 'light');
  syncDefaultLightDimensions(light, dark);
  core.appearance = { mode, dark, light };
  return core;
}
