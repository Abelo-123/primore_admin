import { useEffect, useState } from 'react';
import {
  DEFAULT_CUSTOMIZATION, normalizeCustomization, type AppCustomization,
} from '../../customization';

const SOCIAL_ICONS = ['top', 'youtube', 'tiktok', 'telegram', 'facebook', 'instagram', 'twitter', 'other'];
const TAB_ICONS = ['grid', 'clock', 'card', 'menu', 'star', 'wallet', 'gift', 'user'];
const FEATURE_LABELS: Record<string, string> = {
  verifyPhone: 'Verify phone banner', search: 'Search button', notifications: 'Notifications bell',
  categories: 'Social categories', topServices: 'Top services', historyFilters: 'History filters',
  deposit: 'Deposit feature', withdraw: 'Withdraw commission', support: 'Support / Contact Us',
  holidayPromo: 'Holiday / promo discount',
};

const inputStyle: React.CSSProperties = { padding: '6px 8px', fontSize: 12, minWidth: 0 };
const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
  padding: '8px 0', borderBottom: '1px solid var(--border-color)',
};
const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 600, minWidth: 92 };

function move<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const next = [...list];
  const target = index + dir;
  if (target < 0 || target >= next.length) return list;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function CustomizationCard({ customization, primary, secondary, saving, onSave }: {
  customization: any; primary: string; secondary: string; saving: boolean;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState<AppCustomization>(() => normalizeCustomization(customization));
  const [error, setError] = useState('');
  useEffect(() => { setDraft(normalizeCustomization(customization)); }, [customization]);

  const patch = (fn: (d: AppCustomization) => AppCustomization) => setDraft(prev => fn(structuredClone(prev)));
  const depositTab = draft.tabs.find(t => t.id === 'deposit');
  const depositWarning = (!draft.features.deposit || depositTab?.visible === false)
    && !(draft.profileButton.visible && draft.profileButton.action === 'deposit');

  const save = () => {
    const urls = [
      ...draft.socials.map(s => s.target),
      draft.profileButton.action === 'url' ? draft.profileButton.url : '',
    ].filter(Boolean);
    if (urls.some(u => !/^https:\/\/[^\s<>"']+$/i.test(u))) {
      setError('Links must start with https://');
      return;
    }
    if (draft.profileButton.action === 'url' && !draft.profileButton.url) {
      setError('Enter the custom button link, or choose another button action.');
      return;
    }
    setError('');
    onSave(JSON.stringify(draft));
  };

  const toggle = (checked: boolean, onChange: (v: boolean) => void, label: string) => (
    <label className="toggle" aria-label={label}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="toggle__slider" />
    </label>
  );

  return (
    <div className="settings-card">
      <h3 className="settings-card__title">🧩 App Customization</h3>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 14 }}>
        Customize what customers see: social buttons, bottom tabs, NEWS ticker, profile button,
        invite friend and features. Changes apply after Save customization.
      </p>

      {/* Live phone preview */}
      <div style={{
        maxWidth: 340, margin: '0 auto 18px', padding: 14, borderRadius: 24,
        background: '#080d19', border: '1px solid var(--border-color)', color: '#fff',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ width: 42, height: 42, borderRadius: '50%', border: `3px solid ${primary}`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>P</span>
          <span style={{ fontWeight: 700 }}>Customer<br /><small>973.63 ETB</small></span>
          {draft.profileButton.visible && (
            <button type="button" style={{ marginLeft: 'auto', border: `1px solid ${primary}`, color: primary, background: 'transparent', borderRadius: 999, padding: '6px 10px', fontWeight: 800, fontSize: 11 }}>
              {draft.profileButton.label}
            </button>
          )}
          {draft.features.notifications && <span>🔔</span>}
          {draft.features.search && <span style={{ color: secondary }}>🔍</span>}
        </div>
        {draft.news.mode !== 'hidden' && (
          <div style={{ marginTop: 12, fontSize: 12 }}>
            <b style={{ color: secondary, letterSpacing: '.08em' }}>{draft.news.label}</b>{' '}
            <span>{draft.news.text || 'Welcome to primora 444'}{draft.news.mode === 'static' ? ' (static)' : ''}</span>
          </div>
        )}
        {draft.features.verifyPhone && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 12, background: 'rgba(255,255,255,.06)', fontSize: 11, textAlign: 'center' }}>
            Verify your phone number<br />
            <b style={{ color: secondary }}>Verify Now</b>
          </div>
        )}
        {draft.features.categories && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, marginTop: 12, textAlign: 'center', fontSize: 11 }}>
            {draft.socials.filter(s => s.visible).map(s => (
              <span key={s.id}><span style={{ display: 'block', fontSize: 18 }}>●</span>{s.label}</span>
            ))}
          </div>
        )}
        {draft.invite.enabled && (
          <div style={{ marginTop: 12, fontSize: 12 }}>🎁 {draft.invite.label}{draft.invite.rewardText ? ` — ${draft.invite.rewardText}` : ''}</div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: 14, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,.12)', fontSize: 11 }}>
          {draft.tabs.filter(t => t.visible && (t.id !== 'deposit' || draft.features.deposit)).map((t, i) => (
            <span key={t.id} style={{ color: i === 0 ? secondary : '#94a3b8', fontWeight: i === 0 ? 800 : 400 }}>{t.label}</span>
          ))}
        </div>
      </div>

      <h4 style={{ fontSize: 13, margin: '14px 0 4px' }}>Social media buttons</h4>
      {draft.socials.map((s, i) => (
        <div key={s.id} style={rowStyle}>
          <span style={labelStyle}>{s.id}</span>
          {toggle(s.visible, v => patch(d => { d.socials[i].visible = v; return d; }), `Show ${s.id}`)}
          <input className="form-input" style={{ ...inputStyle, width: 110 }} value={s.label} maxLength={24}
            onChange={e => patch(d => { d.socials[i].label = e.target.value; return d; })} aria-label={`${s.id} label`} />
          <select className="form-input" style={inputStyle} value={s.icon}
            onChange={e => patch(d => { d.socials[i].icon = e.target.value; return d; })} aria-label={`${s.id} icon`}>
            {SOCIAL_ICONS.map(icon => <option key={icon} value={icon}>{icon}</option>)}
          </select>
          <input className="form-input" style={{ ...inputStyle, flex: '1 1 150px' }} value={s.target}
            placeholder="Optional https link instead of category"
            onChange={e => patch(d => { d.socials[i].target = e.target.value; return d; })} aria-label={`${s.id} link`} />
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => patch(d => { d.socials = move(d.socials, i, -1); return d; })}>↑</button>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => patch(d => { d.socials = move(d.socials, i, 1); return d; })}>↓</button>
        </div>
      ))}

      <h4 style={{ fontSize: 13, margin: '16px 0 4px' }}>Bottom tabs</h4>
      {draft.tabs.map((t, i) => (
        <div key={t.id} style={rowStyle}>
          <span style={labelStyle}>{t.id}{t.id === 'order' ? ' (always on)' : ''}</span>
          {toggle(t.visible, v => patch(d => { d.tabs[i].visible = t.id === 'order' ? true : v; return d; }), `Show ${t.id} tab`)}
          <input className="form-input" style={{ ...inputStyle, width: 110 }} value={t.label} maxLength={20}
            onChange={e => patch(d => { d.tabs[i].label = e.target.value; return d; })} aria-label={`${t.id} tab label`} />
          <select className="form-input" style={inputStyle} value={t.icon}
            onChange={e => patch(d => { d.tabs[i].icon = e.target.value; return d; })} aria-label={`${t.id} tab icon`}>
            {TAB_ICONS.map(icon => <option key={icon} value={icon}>{icon}</option>)}
          </select>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => patch(d => { d.tabs = move(d.tabs, i, -1); return d; })}>↑</button>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => patch(d => { d.tabs = move(d.tabs, i, 1); return d; })}>↓</button>
        </div>
      ))}
      {depositWarning && (
        <div style={{ color: '#fbbf24', fontSize: 12, marginTop: 8 }}>
          Warning: Deposit is hidden and the profile button does not open Deposit, so customers may have no way to add funds.
        </div>
      )}

      <h4 style={{ fontSize: 13, margin: '16px 0 4px' }}>NEWS ticker</h4>
      <div style={rowStyle}>
        <select className="form-input" style={inputStyle} value={draft.news.mode}
          onChange={e => patch(d => { d.news.mode = e.target.value as any; return d; })} aria-label="NEWS mode">
          <option value="scrolling">Scrolling</option>
          <option value="static">Static</option>
          <option value="hidden">Hidden / remove</option>
        </select>
        <input className="form-input" style={{ ...inputStyle, width: 90 }} value={draft.news.label} maxLength={16}
          onChange={e => patch(d => { d.news.label = e.target.value; return d; })} aria-label="NEWS label" />
        <input className="form-input" style={{ ...inputStyle, flex: '1 1 180px' }} value={draft.news.text} maxLength={300}
          placeholder="Ticker text (empty uses Marquee Text)"
          onChange={e => patch(d => { d.news.text = e.target.value; return d; })} aria-label="NEWS text" />
        <label style={{ fontSize: 12 }}>Speed
          <input className="form-input" type="number" min={5} max={60} style={{ ...inputStyle, width: 64, marginLeft: 6 }}
            value={draft.news.speed}
            onChange={e => patch(d => { d.news.speed = Number(e.target.value) || 18; return d; })} aria-label="NEWS speed seconds" />
        </label>
      </div>

      <h4 style={{ fontSize: 13, margin: '16px 0 4px' }}>Profile button</h4>
      <div style={rowStyle}>
        {toggle(draft.profileButton.visible, v => patch(d => { d.profileButton.visible = v; return d; }), 'Show profile button')}
        <input className="form-input" style={{ ...inputStyle, width: 140 }} value={draft.profileButton.label} maxLength={24}
          onChange={e => patch(d => { d.profileButton.label = e.target.value; return d; })} aria-label="Profile button label" />
        <select className="form-input" style={inputStyle} value={draft.profileButton.action}
          onChange={e => patch(d => { d.profileButton.action = e.target.value; return d; })} aria-label="Profile button action">
          <option value="deposit">Add funds / Deposit</option>
          <option value="invite">Invite friend</option>
          <option value="url">Custom link</option>
          <option value="order">Order tab</option>
          <option value="history">History tab</option>
          <option value="more">More tab</option>
        </select>
        <select className="form-input" style={inputStyle} value={draft.profileButton.icon}
          onChange={e => patch(d => { d.profileButton.icon = e.target.value; return d; })} aria-label="Profile button icon">
          {['plus', 'wallet', 'gift', 'star', 'none'].map(icon => <option key={icon} value={icon}>{icon}</option>)}
        </select>
        {draft.profileButton.action === 'url' && (
          <input className="form-input" style={{ ...inputStyle, flex: '1 1 180px' }} value={draft.profileButton.url}
            placeholder="https:// link"
            onChange={e => patch(d => { d.profileButton.url = e.target.value; return d; })} aria-label="Profile button link" />
        )}
      </div>

      <h4 style={{ fontSize: 13, margin: '16px 0 4px' }}>Invite friend</h4>
      <div style={rowStyle}>
        {toggle(draft.invite.enabled, v => patch(d => { d.invite.enabled = v; return d; }), 'Invite friend on or off')}
        <input className="form-input" style={{ ...inputStyle, width: 150 }} value={draft.invite.label} maxLength={40}
          onChange={e => patch(d => { d.invite.label = e.target.value; return d; })} aria-label="Invite label" />
        <input className="form-input" style={{ ...inputStyle, flex: '1 1 200px' }} value={draft.invite.rewardText} maxLength={200}
          placeholder="Reward text shown to customers"
          onChange={e => patch(d => { d.invite.rewardText = e.target.value; return d; })} aria-label="Invite reward text" />
      </div>

      <h4 style={{ fontSize: 13, margin: '16px 0 4px' }}>Features on / off</h4>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: '4px 18px' }}>
        {Object.keys(FEATURE_LABELS).map(key => (
          <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: '1px solid var(--border-color)' }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>{FEATURE_LABELS[key]}</span>
            {toggle(!!draft.features[key], v => patch(d => { d.features[key] = v; return d; }), FEATURE_LABELS[key])}
          </div>
        ))}
      </div>
      <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
        Maintenance Mode and Users Can Order stay in App Control below. Brand colors stay in Brand Colors above and are used in this preview.
      </p>

      {error && <div style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn--primary" disabled={saving} onClick={save}>
          {saving ? 'Saving...' : 'Save customization'}
        </button>
        <button type="button" className="btn btn--secondary" disabled={saving}
          onClick={() => setDraft(structuredClone(DEFAULT_CUSTOMIZATION))}>
          Reset defaults
        </button>
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
        Reset only changes this preview. Press Save customization to apply defaults to customers.
      </div>
    </div>
  );
}
