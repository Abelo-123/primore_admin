// Builder templates / presets for the Customization page.
//
// A template is a starting STYLE only. Applying one changes the unsaved
// draft in the builder; nothing reaches customers until Publish, and
// Publish saves only app_customization + brand colors for this reseller.
// Templates never touch profit %, discount %, reseller balance, prices,
// links, or customer text: social targets, tab/social labels, NEWS text,
// invite label/reward, custom blocks and their text/links are preserved.
//
// No pink / violet anywhere in these presets.
import {
  DEFAULT_CUSTOMIZATION, FUNCTIONAL_BLOCKS, PAGE_IDS, isCustomBlock, makeBlock,
  type AppCustomization, type LayoutBlock, type NewsMode, type PageId, type ShapeCustom, type HistoryTemplate,
} from './customization';
import { readableTextOn } from './brandTheme';

export interface CustomizationTemplate {
  mode: 'dark' | 'light';
  id: string;
  name: string;
  description: string;
  primary: string;
  secondary: string;
  pageBg: string;
  pageText: string;
  cardBg: string;
  cardText: string;
  border: string;
  radius: number;
  font: number;
  padding: number;
  margin: number;
  pagePadding: number;
  gap: number;
  tab: { bg: string; text: string; active: string; icon: string; font: number; height: number };
  tabOrder: string[];
  social: { bg: string; text: string; icon: string };
  socialOrder: string[];
  /** Social ids left visible; omit = all visible. */
  socialVisible?: string[];
  news: { mode: NewsMode; label: string; speed: number };
  profileButton: { visible: boolean; label: string; action: string; icon: string };
  inviteEnabled: boolean;
  features: Record<string, boolean>;
  /** Functional block order per page; omitted pages keep the default order. */
  pageOrders: Partial<Record<PageId, string[]>>;
  /** Functional block types hidden per page; everything else is shown. */
  hidden: Partial<Record<PageId, string[]>>;
  shapes?: ShapeCustom;
  historyTemplate?: HistoryTemplate;
}

const ALL_SOCIALS = ['top', 'youtube', 'tiktok', 'telegram', 'facebook', 'instagram', 'twitter', 'other'];
const MORE_DEFAULT_HIDDEN = ['withdraw', 'settings', 'language', 'logout'];

export const CUSTOMIZATION_TEMPLATES: CustomizationTemplate[] = [
  {
    mode: 'dark',
    id: 'primora-gold-classic',
    name: 'Primora Gold Classic',
    description: 'Gold and mint on deep navy. The original Primora look, standard spacing.',
    primary: '#ffd700', secondary: '#00f5d4',
    pageBg: '#080d19', pageText: '#ffffff', cardBg: '#101827', cardText: '#ffffff', border: '#2a3650',
    radius: 14, font: 14, padding: 12, margin: 0, pagePadding: 0, gap: 8,
    tab: { bg: '#0d1526', text: '#94a3b8', active: '#00f5d4', icon: '#00f5d4', font: 12, height: 64 },
    tabOrder: ['order', 'history', 'deposit', 'more'],
    social: { bg: '#101827', text: '#ffffff', icon: '#00f5d4' },
    socialOrder: ALL_SOCIALS,
    news: { mode: 'scrolling', label: 'NEWS', speed: 18 },
    profileButton: { visible: true, label: '+ ADD FUNDS', action: 'deposit', icon: 'plus' },
    inviteEnabled: true,
    features: { verifyPhone: true, search: true, notifications: true, categories: true, topServices: false, historyFilters: true, withdraw: false, support: true, holidayPromo: true },
    pageOrders: {
      order: ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'],
      more: ['header', 'userId', 'invite', 'referralEarnings', 'promote', 'contact', 'terms', 'withdraw', 'settings', 'theme', 'language', 'logout'],
    },
    hidden: { order: ['topServices'], more: MORE_DEFAULT_HIDDEN },
  },
  {
    mode: 'dark',
    id: 'ocean-depth',
    name: 'Ocean Depth',
    description: 'Sky blue and teal, roomy rounded cards, socials and top services up front.',
    primary: '#38bdf8', secondary: '#2dd4bf',
    pageBg: '#04121f', pageText: '#e0f2fe', cardBg: '#0a2438', cardText: '#e0f2fe', border: '#164e63',
    radius: 18, font: 14, padding: 14, margin: 4, pagePadding: 0, gap: 8,
    tab: { bg: '#062033', text: '#7dd3fc', active: '#2dd4bf', icon: '#38bdf8', font: 12, height: 68 },
    tabOrder: ['order', 'deposit', 'history', 'more'],
    social: { bg: '#0a2438', text: '#e0f2fe', icon: '#2dd4bf' },
    socialOrder: ['telegram', 'tiktok', 'instagram', 'youtube', 'facebook', 'twitter', 'top', 'other'],
    news: { mode: 'scrolling', label: 'UPDATES', speed: 22 },
    profileButton: { visible: true, label: '+ Add Balance', action: 'deposit', icon: 'wallet' },
    inviteEnabled: true,
    features: { verifyPhone: false, search: true, notifications: true, categories: true, topServices: true, historyFilters: true, withdraw: true, support: true, holidayPromo: true },
    pageOrders: {
      order: ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'],
      deposit: ['header', 'balance', 'amount', 'methods', 'depositButton', 'depositStatus', 'depositHistory'],
      more: ['header', 'invite', 'userId', 'referralEarnings', 'promote', 'contact', 'withdraw', 'terms', 'settings', 'theme', 'language', 'logout'],
    },
    hidden: { order: ['verify'], more: ['settings', 'language', 'logout'] },
  },
  {
    mode: 'dark',
    id: 'emerald-market',
    name: 'Emerald Market',
    description: 'Green and yellow on dark green, larger text, order form first after header.',
    primary: '#22c55e', secondary: '#facc15',
    pageBg: '#06150c', pageText: '#ecfdf5', cardBg: '#0c2417', cardText: '#ecfdf5', border: '#14532d',
    radius: 12, font: 15, padding: 13, margin: 3, pagePadding: 0, gap: 8,
    tab: { bg: '#0a2013', text: '#86efac', active: '#facc15', icon: '#22c55e', font: 13, height: 66 },
    tabOrder: ['order', 'history', 'deposit', 'more'],
    social: { bg: '#0c2417', text: '#ecfdf5', icon: '#facc15' },
    socialOrder: ['tiktok', 'telegram', 'youtube', 'instagram', 'facebook', 'top', 'twitter', 'other'],
    news: { mode: 'static', label: 'OFFER', speed: 18 },
    profileButton: { visible: true, label: 'Top Up', action: 'deposit', icon: 'plus' },
    inviteEnabled: true,
    features: { verifyPhone: true, search: false, notifications: false, categories: true, topServices: true, historyFilters: false, withdraw: false, support: true, holidayPromo: true },
    pageOrders: {
      order: ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'],
      history: ['header', 'orders', 'search', 'filters'],
    },
    hidden: { history: ['filters'], more: MORE_DEFAULT_HIDDEN },
  },
  {
    mode: 'dark',
    id: 'sunset-amber',
    name: 'Sunset Amber',
    description: 'Warm orange and amber, extra-round cards, static NEWS, deposit tab second.',
    primary: '#f97316', secondary: '#facc15',
    pageBg: '#180d04', pageText: '#fff7ed', cardBg: '#2a1708', cardText: '#fff7ed', border: '#7c2d12',
    radius: 20, font: 14, padding: 15, margin: 5, pagePadding: 0, gap: 8,
    tab: { bg: '#241106', text: '#fdba74', active: '#facc15', icon: '#f97316', font: 12, height: 70 },
    tabOrder: ['order', 'deposit', 'history', 'more'],
    social: { bg: '#2a1708', text: '#fff7ed', icon: '#facc15' },
    socialOrder: ['instagram', 'tiktok', 'telegram', 'youtube', 'facebook', 'twitter', 'top', 'other'],
    news: { mode: 'static', label: 'NEWS', speed: 18 },
    profileButton: { visible: true, label: 'Deposit', action: 'deposit', icon: 'wallet' },
    inviteEnabled: false,
    features: { verifyPhone: true, search: true, notifications: true, categories: true, topServices: false, historyFilters: true, withdraw: false, support: true, holidayPromo: false },
    pageOrders: {
      order: ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'],
      more: ['header', 'userId', 'promote', 'contact', 'referralEarnings', 'invite', 'terms', 'withdraw', 'settings', 'theme', 'language', 'logout'],
    },
    hidden: { order: ['topServices'], more: ['invite', ...MORE_DEFAULT_HIDDEN] },
  },
  {
    mode: 'dark',
    id: 'crimson-counter',
    name: 'Crimson Counter',
    description: 'Red and amber, compact square cards, verify banner first, fast ticker.',
    primary: '#ef4444', secondary: '#f59e0b',
    pageBg: '#170707', pageText: '#fef2f2', cardBg: '#2a0f0f', cardText: '#fef2f2', border: '#7f1d1d',
    radius: 8, font: 13, padding: 9, margin: 2, pagePadding: 0, gap: 8,
    tab: { bg: '#200a0a', text: '#fca5a5', active: '#f59e0b', icon: '#ef4444', font: 11, height: 56 },
    tabOrder: ['order', 'history', 'more', 'deposit'],
    social: { bg: '#2a0f0f', text: '#fef2f2', icon: '#f59e0b' },
    socialOrder: ['youtube', 'tiktok', 'facebook', 'telegram', 'instagram', 'twitter', 'top', 'other'],
    socialVisible: ['youtube', 'tiktok', 'facebook', 'telegram', 'instagram', 'twitter'],
    news: { mode: 'scrolling', label: 'ALERT', speed: 12 },
    profileButton: { visible: true, label: '+ FUNDS', action: 'deposit', icon: 'plus' },
    inviteEnabled: true,
    features: { verifyPhone: true, search: true, notifications: false, categories: true, topServices: true, historyFilters: true, withdraw: true, support: false, holidayPromo: true },
    pageOrders: {
      order: ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'],
      history: ['header', 'search', 'filters', 'orders'],
      more: ['header', 'userId', 'invite', 'withdraw', 'referralEarnings', 'promote', 'terms', 'contact', 'settings', 'theme', 'language', 'logout'],
    },
    hidden: { more: ['contact', 'settings', 'language', 'logout'] },
  },
  {
    mode: 'dark',
    id: 'mono-silver-minimal',
    name: 'Mono Silver Minimal',
    description: 'Silver and slate, no NEWS, no profile button, only four socials. Quiet and clean.',
    primary: '#e5e7eb', secondary: '#94a3b8',
    pageBg: '#0b0f14', pageText: '#f8fafc', cardBg: '#151c24', cardText: '#f8fafc', border: '#334155',
    radius: 10, font: 13, padding: 11, margin: 2, pagePadding: 0, gap: 8,
    tab: { bg: '#111820', text: '#94a3b8', active: '#e5e7eb', icon: '#cbd5e1', font: 11, height: 58 },
    tabOrder: ['order', 'history', 'deposit', 'more'],
    social: { bg: '#151c24', text: '#f8fafc', icon: '#cbd5e1' },
    socialOrder: ['telegram', 'tiktok', 'youtube', 'instagram', 'facebook', 'twitter', 'top', 'other'],
    socialVisible: ['telegram', 'tiktok', 'youtube', 'instagram'],
    news: { mode: 'disabled', label: 'NEWS', speed: 18 },
    profileButton: { visible: false, label: '+ ADD FUNDS', action: 'deposit', icon: 'plus' },
    inviteEnabled: false,
    features: { verifyPhone: false, search: false, notifications: false, categories: true, topServices: false, historyFilters: false, withdraw: false, support: true, holidayPromo: false },
    pageOrders: {
      order: ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'],
      history: ['header', 'orders', 'filters', 'search'],
      more: ['header', 'userId', 'contact', 'terms', 'invite', 'referralEarnings', 'promote', 'withdraw', 'settings', 'theme', 'language', 'logout'],
    },
    hidden: {
      order: ['news', 'verify', 'topServices'],
      history: ['filters', 'search'],
      more: ['invite', 'referralEarnings', 'promote', ...MORE_DEFAULT_HIDDEN],
    },
  },
  {
    mode: 'dark',
    id: 'royal-teal-bold',
    name: 'Royal Teal Bold',
    description: 'Teal and gold, big text and pill cards, invite button in the header.',
    primary: '#14b8a6', secondary: '#fbbf24',
    pageBg: '#04201d', pageText: '#f0fdfa', cardBg: '#0a332e', cardText: '#f0fdfa', border: '#115e59',
    radius: 24, font: 16, padding: 16, margin: 6, pagePadding: 0, gap: 8,
    tab: { bg: '#07302b', text: '#5eead4', active: '#fbbf24', icon: '#14b8a6', font: 13, height: 72 },
    tabOrder: ['order', 'deposit', 'more', 'history'],
    social: { bg: '#0a332e', text: '#f0fdfa', icon: '#fbbf24' },
    socialOrder: ['telegram', 'instagram', 'tiktok', 'youtube', 'top', 'facebook', 'twitter', 'other'],
    news: { mode: 'scrolling', label: 'ROYAL NEWS', speed: 26 },
    profileButton: { visible: true, label: 'Invite & Earn', action: 'invite', icon: 'gift' },
    inviteEnabled: true,
    features: { verifyPhone: true, search: true, notifications: true, categories: true, topServices: true, historyFilters: true, withdraw: true, support: true, holidayPromo: true },
    pageOrders: {
      order: ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'],
      deposit: ['header', 'balance', 'depositButton', 'amount', 'methods', 'depositHistory', 'depositStatus'],
      more: ['header', 'invite', 'referralEarnings', 'withdraw', 'userId', 'promote', 'contact', 'settings', 'theme', 'language', 'terms', 'logout'],
    },
    hidden: { more: ['logout'] },
  },
  {
    mode: 'light',
    id: 'sandstone-light',
    name: 'Sandstone Light',
    description: 'Light sand pages with brown and teal accents. The only light template.',
    primary: '#b45309', secondary: '#0f766e',
    pageBg: '#fff7ed', pageText: '#1c1917', cardBg: '#ffffff', cardText: '#1c1917', border: '#fdba74',
    radius: 16, font: 14, padding: 13, margin: 4, pagePadding: 0, gap: 8,
    tab: { bg: '#ffedd5', text: '#57534e', active: '#9a3412', icon: '#0f766e', font: 12, height: 64 },
    tabOrder: ['order', 'history', 'deposit', 'more'],
    social: { bg: '#ffffff', text: '#1c1917', icon: '#0f766e' },
    socialOrder: ALL_SOCIALS,
    news: { mode: 'static', label: 'WELCOME', speed: 18 },
    profileButton: { visible: true, label: '+ Add Funds', action: 'deposit', icon: 'star' },
    inviteEnabled: true,
    features: { verifyPhone: true, search: true, notifications: true, categories: true, topServices: false, historyFilters: true, withdraw: false, support: true, holidayPromo: true },
    pageOrders: {
      order: ['header', 'news', 'verify', 'socials', 'category', 'service', 'orderForm', 'topServices'],
      more: ['header', 'userId', 'invite', 'contact', 'terms', 'referralEarnings', 'promote', 'withdraw', 'settings', 'theme', 'language', 'logout'],
    },
    hidden: { order: ['topServices'], more: ['referralEarnings', 'promote', ...MORE_DEFAULT_HIDDEN] },
  },
];

// Additional light templates so light mode has real choices, not one preset.
const sandstone = CUSTOMIZATION_TEMPLATES.find(t => t.id === 'sandstone-light')!;
CUSTOMIZATION_TEMPLATES.push(
  { ...structuredClone(sandstone), id: 'ocean-light', name: 'Ocean Light',
    description: 'White and sky blue, teal accents, calm light cards.',
    primary: '#0369a1', secondary: '#0f766e', pageBg: '#f0f9ff', pageText: '#0c2d3a',
    cardBg: '#ffffff', cardText: '#0c2d3a', border: '#bae6fd',
    tab: { bg: '#e0f2fe', text: '#475569', active: '#0369a1', icon: '#0f766e', font: 12, height: 64 },
    social: { bg: '#ffffff', text: '#0c2d3a', icon: '#0369a1' } },
  { ...structuredClone(sandstone), id: 'emerald-light', name: 'Emerald Light',
    description: 'Mint white pages, green and amber accents.',
    primary: '#15803d', secondary: '#b45309', pageBg: '#f0fdf4', pageText: '#14532d',
    cardBg: '#ffffff', cardText: '#14532d', border: '#bbf7d0',
    tab: { bg: '#dcfce7', text: '#475569', active: '#15803d', icon: '#b45309', font: 12, height: 64 },
    social: { bg: '#ffffff', text: '#14532d', icon: '#15803d' } },
  { ...structuredClone(sandstone), id: 'rose-light', name: 'Rose Light',
    description: 'Soft rose white pages, red and teal accents.',
    primary: '#be123c', secondary: '#0f766e', pageBg: '#fff1f2', pageText: '#4c0519',
    cardBg: '#ffffff', cardText: '#4c0519', border: '#fecdd3',
    tab: { bg: '#ffe4e6', text: '#57534e', active: '#be123c', icon: '#0f766e', font: 12, height: 64 },
    social: { bg: '#ffffff', text: '#4c0519', icon: '#be123c' } },
  { ...structuredClone(sandstone), id: 'mono-light', name: 'Mono Light Minimal',
    description: 'Clean white and slate, quiet minimal light theme.',
    primary: '#111827', secondary: '#475569', pageBg: '#f8fafc', pageText: '#111827',
    cardBg: '#ffffff', cardText: '#111827', border: '#cbd5e1',
    tab: { bg: '#e2e8f0', text: '#475569', active: '#111827', icon: '#475569', font: 12, height: 60 },
    social: { bg: '#ffffff', text: '#111827', icon: '#475569' } },
);


export interface ShapeTemplate { id:string; name:string; description:string; shapes:ShapeCustom }
export const SHAPE_TEMPLATES: ShapeTemplate[] = [
  {id:'classic-circles',name:'Classic Circles',description:'Circle social/header, pill tabs/buttons, rounded cards.',shapes:{social:'circle',header:'circle',tab:'pill',button:'pill',card:'rounded'}},
  {id:'hex-tech',name:'Hex Tech',description:'Hexagon social/header/tab, squircle buttons/cards.',shapes:{social:'hexagon',header:'hexagon',tab:'hexagon',button:'squircle',card:'squircle'}},
  {id:'square-grid',name:'Square Grid',description:'Sharp square icons, tabs, buttons and cards.',shapes:{social:'square',header:'square',tab:'square',button:'square',card:'square'}},
  {id:'soft-rounded',name:'Soft Rounded',description:'Rounded square everywhere, friendly cards.',shapes:{social:'rounded',header:'rounded',tab:'rounded',button:'rounded',card:'rounded'}},
  {id:'pill-flow',name:'Pill Flow',description:'Pill social/header/tab/buttons, arch cards.',shapes:{social:'pill',header:'pill',tab:'pill',button:'pill',card:'arch'}},
  {id:'diamond-royal',name:'Diamond Royal',description:'Diamond social/header/tab, pill buttons, arch cards.',shapes:{social:'diamond',header:'diamond',tab:'diamond',button:'pill',card:'arch'}},
  {id:'squircle-modern',name:'Squircle Modern',description:'Modern squircle icons, tabs, buttons and cards.',shapes:{social:'squircle',header:'squircle',tab:'squircle',button:'squircle',card:'squircle'}},
  {id:'blob-playful',name:'Blob Playful',description:'Organic blob icons/buttons, rounded cards.',shapes:{social:'blob',header:'blob',tab:'blob',button:'blob',card:'rounded'}},
  {id:'arch-elegant',name:'Arch Elegant',description:'Arch social/header/cards, pill tabs/buttons.',shapes:{social:'arch',header:'arch',tab:'pill',button:'pill',card:'arch'}},
  {id:'mixed-market',name:'Mixed Market',description:'Hex social, circle header, pill tab/button, squircle cards.',shapes:{social:'hexagon',header:'circle',tab:'pill',button:'pill',card:'squircle'}},
];
export interface HistoryTemplateMeta { id:HistoryTemplate; name:string; description:string }
export const HISTORY_TEMPLATE_GALLERY: HistoryTemplateMeta[] = [
  {id:'table',name:'Classic Table',description:'Full order table with qty, start, remains, charge, date.'},
  {id:'original-panel',name:'Original Panel',description:'Old panel table: copyable ID and status, service/link, qty, start, remains, charge, date/time, action.'},
  {id:'classic',name:'Classic List',description:'Clean full-width order rows.'},
  {id:'cards',name:'Order Cards',description:'Separate card for every order.'},
  {id:'compact',name:'Compact Rows',description:'Dense rows, many orders on one screen.'},
  {id:'timeline',name:'Timeline',description:'Orders on a vertical timeline.'},
  {id:'chips',name:'Status Chips',description:'Cards with big status chips.'},
  {id:'grouped',name:'Grouped by Date',description:'Orders grouped under each date.'},
  {id:'grid',name:'Two-column Grid',description:'Order cards in a grid.'},
  {id:'minimal',name:'Minimal',description:'No card boxes, simple divider rows.'},
  {id:'detailed',name:'Detailed',description:'Large cards with all order details.'},
];
const TEMPLATE_STYLE_MAP: Record<string,{shapes:ShapeCustom;historyTemplate:HistoryTemplate}> = {
  'primora-gold-classic':{shapes:SHAPE_TEMPLATES[0].shapes,historyTemplate:'table'},
  'ocean-depth':{shapes:SHAPE_TEMPLATES[6].shapes,historyTemplate:'cards'},
  'emerald-market':{shapes:SHAPE_TEMPLATES[9].shapes,historyTemplate:'grouped'},
  'sunset-amber':{shapes:SHAPE_TEMPLATES[4].shapes,historyTemplate:'timeline'},
  'crimson-counter':{shapes:SHAPE_TEMPLATES[2].shapes,historyTemplate:'compact'},
  'mono-silver-minimal':{shapes:SHAPE_TEMPLATES[3].shapes,historyTemplate:'minimal'},
  'royal-teal-bold':{shapes:SHAPE_TEMPLATES[5].shapes,historyTemplate:'detailed'},
  'sandstone-light':{shapes:SHAPE_TEMPLATES[8].shapes,historyTemplate:'classic'},
  'ocean-light':{shapes:SHAPE_TEMPLATES[1].shapes,historyTemplate:'chips'},
  'emerald-light':{shapes:SHAPE_TEMPLATES[7].shapes,historyTemplate:'grid'},
  'rose-light':{shapes:SHAPE_TEMPLATES[8].shapes,historyTemplate:'cards'},
  'mono-light':{shapes:SHAPE_TEMPLATES[3].shapes,historyTemplate:'minimal'},
};

CUSTOMIZATION_TEMPLATES.forEach(t => { const m=TEMPLATE_STYLE_MAP[t.id]; if(m){t.shapes=structuredClone(m.shapes);t.historyTemplate=m.historyTemplate;} });
const CARD_TYPES = new Set([
  'verify', 'category', 'service', 'orderForm', 'topServices', 'filters', 'search', 'orders',
  'balance', 'amount', 'methods', 'depositStatus', 'depositHistory', 'userId', 'invite',
  'referralEarnings', 'promote', 'contact', 'terms', 'withdraw', 'settings', 'theme',
  'language', 'logout',
]);
const PLAIN_TYPES = new Set(['header', 'news', 'socials', 'text', 'spacer', 'divider']);

function styleBlock(block: LayoutBlock, t: CustomizationTemplate): LayoutBlock {
  const b = structuredClone(block);
  const custom = isCustomBlock(b.type);
  if (!custom) { b.width = 100; b.height = b.type === 'spacer' ? b.height : 0; }
  b.radius = b.type === 'spacer' || b.type === 'divider' ? 0 : t.radius;
  b.font = t.font + (b.type === 'header' ? 1 : b.type === 'banner' || b.type === 'text' ? 2 : 0);
  b.padding = b.type === 'spacer' || b.type === 'divider' ? 0 : Math.min(t.padding, 14);
  b.margin = Math.min(t.margin, 3);
  if (b.type === 'button' || b.type === 'banner' || b.type === 'depositButton') {
    b.colors = {
      text: readableTextOn(t.primary), bg: t.primary, border: t.primary,
      accent: readableTextOn(t.primary), icon: readableTextOn(t.primary),
    };
    b.align = 'center';
  } else if (CARD_TYPES.has(b.type)) {
    b.colors = { text: t.cardText, bg: t.cardBg, border: t.border, accent: t.secondary, icon: t.secondary };
  } else {
    b.colors = { text: t.pageText, bg: '', border: '', accent: t.secondary, icon: t.secondary };
  }
  return b;
}

function orderBy<T extends { id: string }>(items: T[], order: string[]): T[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...items].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999));
}

/**
 * Apply a template to a draft customization. Pure: returns a new object,
 * preserves customer content/links/custom blocks, and cannot change any
 * pricing or balance field (none exist in AppCustomization).
 */
export function applyCustomizationTemplate(
  current: AppCustomization,
  template: CustomizationTemplate,
): { c: AppCustomization; primary: string; secondary: string } {
  const c = structuredClone(current);
  const t = template;

  for (const page of PAGE_IDS) {
    c.layout.pageStyles[page] = {
      bg: t.pageBg, text: t.pageText, padding: t.pagePadding, gap: t.gap,
    };
    const existing = c.layout.pages[page];
    const hidden = new Set(t.hidden[page] || []);
    const functionalOrder = t.pageOrders[page] || FUNCTIONAL_BLOCKS[page].map(b => b.type);
    const functional: LayoutBlock[] = functionalOrder.map(type => {
      const found = existing.find(b => b.type === type && !isCustomBlock(b.type));
      const base = found ? structuredClone(found) : makeBlock(page, type);
      base.visible = type === 'theme' ? true : !hidden.has(type);
      return styleBlock(base, t);
    });
    // Functional blocks the template order forgot still belong on the page.
    for (const { type } of FUNCTIONAL_BLOCKS[page]) {
      if (!functional.some(b => b.type === type)) {
        const found = existing.find(b => b.type === type && !isCustomBlock(b.type));
        const base = found ? structuredClone(found) : makeBlock(page, type);
        base.visible = type === 'theme' ? true : !hidden.has(type);
        functional.push(styleBlock(base, t));
      }
    }
    const customs = existing.filter(b => isCustomBlock(b.type)).map(b => styleBlock(b, t));
    c.layout.pages[page] = [...functional, ...customs];
  }
  // A template is a starting style, not an explicit admin reorder: the
  // default social-before-Category/Service order applies until admin moves
  // Order blocks themselves.
  c.layout.orderCustomized = false;

  c.tabs = orderBy(c.tabs, t.tabOrder).map(tab => ({
    ...tab,
    visible: true, // Deposit tab always stays reachable.
    textColor: t.tab.text, bgColor: t.tab.bg, activeColor: t.tab.active,
    iconColor: t.tab.icon, font: t.tab.font, height: t.tab.height,
  }));

  const socialVisible = t.socialVisible ? new Set(t.socialVisible) : null;
  c.socials = orderBy(c.socials, t.socialOrder).map(social => ({
    ...social,
    visible: socialVisible ? socialVisible.has(social.id) : true,
    textColor: t.social.text, iconColor: t.social.icon, bgColor: t.social.bg,
  }));

  c.news = { ...c.news, mode: t.news.mode, label: t.news.label, speed: t.news.speed };
  c.profileButton = {
    ...c.profileButton,
    visible: t.profileButton.visible,
    label: t.profileButton.label,
    action: t.profileButton.action,
    icon: t.profileButton.icon,
  };
  c.invite = { ...c.invite, enabled: t.inviteEnabled };
  const styleMap = TEMPLATE_STYLE_MAP[t.id];
  c.shapes = structuredClone(t.shapes || styleMap?.shapes || c.shapes);
  c.historyTemplate = t.historyTemplate || styleMap?.historyTemplate || c.historyTemplate;
  c.features = { ...DEFAULT_CUSTOMIZATION.features, ...t.features, deposit: true };

  return { c, primary: t.primary, secondary: t.secondary };
}
