// Admin-controlled customer Mini App customization.
// Defaults reproduce the original app; backend validates the stored JSON.
export interface SocialCustom { id: string; label: string; icon: string; visible: boolean; target: string }
export interface TabCustom { id: string; label: string; icon: string; visible: boolean }
export interface AppCustomization {
  socials: SocialCustom[];
  tabs: TabCustom[];
  news: { mode: 'scrolling' | 'static' | 'hidden'; label: string; text: string; speed: number };
  profileButton: { visible: boolean; label: string; action: string; url: string; icon: string };
  invite: { enabled: boolean; label: string; rewardText: string };
  features: Record<string, boolean>;
}

export const DEFAULT_CUSTOMIZATION: AppCustomization = {
  socials: [
    ['top', 'Top'], ['youtube', 'YouTube'], ['tiktok', 'TikTok'], ['telegram', 'Telegram'],
    ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['twitter', 'Twitter/X'], ['other', 'Other'],
  ].map(([id, label]) => ({ id, label, icon: id, visible: true, target: '' })),
  tabs: [
    { id: 'order', label: 'Order', icon: 'grid', visible: true },
    { id: 'history', label: 'History', icon: 'clock', visible: true },
    { id: 'deposit', label: 'Deposit', icon: 'card', visible: true },
    { id: 'more', label: 'More', icon: 'menu', visible: true },
  ],
  news: { mode: 'scrolling', label: 'NEWS', text: '', speed: 18 },
  profileButton: { visible: true, label: '+ ADD FUNDS', action: 'deposit', url: '', icon: 'plus' },
  invite: { enabled: true, label: 'Invite Friends', rewardText: '' },
  features: {
    verifyPhone: true, search: true, notifications: true, categories: true,
    topServices: true, historyFilters: true, deposit: true, withdraw: true,
    support: true, holidayPromo: true,
  },
};

export function normalizeCustomization(input: any): AppCustomization {
  const d = DEFAULT_CUSTOMIZATION;
  if (!input || typeof input !== 'object') return d;
  const mergeList = (list: any, defaults: any[], forceVisibleId?: string) => {
    if (!Array.isArray(list) || !list.length) return defaults;
    const known = new Map(defaults.map((x: any) => [x.id, x]));
    const seen = new Set<string>();
    const out: any[] = [];
    for (const item of list) {
      if (!item || !known.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({
        ...known.get(item.id), ...item,
        label: String(item.label || known.get(item.id).label).slice(0, 40),
        visible: item.id === forceVisibleId ? true : item.visible !== false,
      });
    }
    for (const def of defaults) if (!seen.has(def.id)) out.push(def);
    return out;
  };
  return {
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
}
