import { useState, useEffect } from 'react';
import { getSettings, updateSetting, type AdminSettings } from '../../adminApi';
import { useAdmin } from '../../AdminApp';
import { CustomizationCard } from './CustomizationCard';

const DEFAULT_BRAND_PRIMARY = '#ffd700';
const DEFAULT_BRAND_SECONDARY = '#00f5d4';
const BRAND_PRESETS = [
  { name: 'Primora Gold', primary: '#ffd700', secondary: '#00f5d4' },
  { name: 'Royal Purple', primary: '#a855f7', secondary: '#22d3ee' },
  { name: 'Ocean', primary: '#38bdf8', secondary: '#2dd4bf' },
  { name: 'Emerald', primary: '#22c55e', secondary: '#facc15' },
  { name: 'Sunset', primary: '#fb7185', secondary: '#f59e0b' },
  { name: 'Mono Silver', primary: '#e5e7eb', secondary: '#94a3b8' },
];
function normalizeHex(value: string | undefined, fallback: string): string {
  const v = (value || '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(v) ? v : fallback;
}
function readableText(hex: string): string {
  const c = normalizeHex(hex, '#000000');
  const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.55 ? '#080d19' : '#ffffff';
}
function formatPercent(value: string | number | undefined): string {
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toFixed(2)}%` : '—';
}

export function SettingsPage() {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const { showToast } = useAdmin();

  useEffect(() => { loadSettings(); }, []);

  async function loadSettings() {
    try {
      setLoading(true);
      const data = await getSettings();
      setSettings(data);
    } catch (err: any) {
      showToast('error', 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }

  async function save(key: string, value: string) {
    setSaving(key);
    try {
      await updateSetting(key, value);
      showToast('success', `Setting "${key}" updated`);
      // Update local state
      setSettings(prev => prev ? { ...prev, [key]: value } : prev);
      if (key === 'admin_password') {
        const oldToken = localStorage.getItem('admin_token') || '';
        const parts = oldToken.split(':');
        const username = parts[0] || 'admin';
        localStorage.setItem('admin_token', `${username}:${value}`);
      }
    } catch (err: any) {
      showToast('error', err.message);
    } finally {
      setSaving(null);
    }
  }

  if (loading) return <div className="loading-center"><div className="spinner" /></div>;
  if (!settings) return <div className="loading-center">Failed to load settings</div>;

  return (
    <div className="settings-grid">
      {/* Pricing Settings */}
      <div className="settings-card">
        <h3 className="settings-card__title">💱 Pricing Configuration</h3>

        <SettingRow
          label="Profit %"
          description="Profit added to your cost on every order. Example: cost 1 ETB with 100% profit charges the customer 2 ETB."
          type="number"
          value={settings.profit_percent ?? ''}
          displayValue={formatPercent(settings.profit_percent)}
          min={0}
          max={1000}
          step="any"
          saving={saving === 'profit_percent'}
          onSave={(val) => {
            const n = Number(val);
            if (!Number.isFinite(n) || n < 0 || n > 1000) {
              showToast('error', 'Please enter Profit % between 0 and 1000.');
              return false;
            }
            save('profit_percent', val);
          }}
        />

        <SettingRow
          label="Discount % (of profit only)"
          description="Discount taken only from your profit, never from your cost. Customer price cannot go below cost."
          type="number"
          value={settings.discount_percent ?? '0'}
          displayValue={formatPercent(settings.discount_percent ?? '0')}
          min={0}
          max={100}
          step="any"
          saving={saving === 'discount_percent'}
          onSave={(val) => {
            const n = Number(val);
            if (!Number.isFinite(n) || n < 0 || n > 100) {
              showToast('error', 'Please enter Discount % between 0 and 100.');
              return false;
            }
            save('discount_percent', val);
          }}
        />


        <SettingRow
          label="Holiday / Promo Name"
          description="Display name for the current discount event. Shown in the app marquee."
          type="text"
          value={settings.holiday_name}
          saving={saving === 'holiday_name'}
          onSave={(val) => save('holiday_name', val)}
        />
      </div>

      <BrandColorsCard
        primary={normalizeHex(settings.brand_primary_color, DEFAULT_BRAND_PRIMARY)}
        secondary={normalizeHex(settings.brand_secondary_color, DEFAULT_BRAND_SECONDARY)}
        saving={saving}
        onSave={async (primary, secondary) => {
          await save('brand_primary_color', primary);
          await save('brand_secondary_color', secondary);
        }}
      />

      <CustomizationCard
        customization={settings.customization}
        primary={normalizeHex(settings.brand_primary_color, DEFAULT_BRAND_PRIMARY)}
        secondary={normalizeHex(settings.brand_secondary_color, DEFAULT_BRAND_SECONDARY)}
        saving={saving === 'app_customization'}
        onSave={(value) => save('app_customization', value)}
      />

      {/* App Control */}
      <div className="settings-card">
        <h3 className="settings-card__title">🎛️ App Control</h3>

        <SettingToggle
          label="Maintenance Mode"
          description="When enabled, users will see a maintenance message and cannot access the app."
          checked={settings.maintenance_mode === '1' || settings.maintenance_mode === 'true'}
          saving={saving === 'maintenance_mode'}
          onToggle={(val) => save('maintenance_mode', val ? '1' : '0')}
        />

        <SettingToggle
          label="Users Can Order"
          description="When disabled, all order placement is blocked."
          checked={settings.user_can_order === '1' || settings.user_can_order === 'true'}
          saving={saving === 'user_can_order'}
          onToggle={(val) => save('user_can_order', val ? '1' : '0')}
        />

        <SettingRow
          label="Marquee Text"
          description="Scrolling text shown at the top of the app. Use this for announcements."
          type="text"
          value={settings.marquee_text}
          saving={saving === 'marquee_text'}
          onSave={(val) => save('marquee_text', val)}
        />

        <SettingRow
          label="Top Services IDs"
          description="Comma-separated service IDs for the 'Top Services' section (e.g., 102, 10, 50, 45). These will be shown in the exact order specified."
          type="text"
          value={settings.top_services_ids}
          saving={saving === 'top_services_ids'}
          onSave={(val) => save('top_services_ids', val)}
        />
      </div>

      {/* Security Settings */}
      <div className="settings-card">
        <h3 className="settings-card__title">🔒 Security & Integrations</h3>

        <SettingRow
          label="Change Admin Password"
          description="Change the password used to log in for this Bot Token. Ensure you remember the new password."
          type="text"
          value="••••••••"
          saving={saving === 'admin_password'}
          onSave={(val) => {
            if (val.trim() && val !== '••••••••') {
              save('admin_password', val.trim());
            }
          }}
        />
      </div>
    </div>
  );
}


function BrandColorsCard({ primary, secondary, saving, onSave }: {
  primary: string; secondary: string; saving: string | null;
  onSave: (primary: string, secondary: string) => Promise<void>;
}) {
  const [draftPrimary, setDraftPrimary] = useState(primary);
  const [draftSecondary, setDraftSecondary] = useState(secondary);
  useEffect(() => { setDraftPrimary(primary); setDraftSecondary(secondary); }, [primary, secondary]);
  const valid = /^#[0-9a-f]{6}$/i.test(draftPrimary) && /^#[0-9a-f]{6}$/i.test(draftSecondary);
  const busy = saving === 'brand_primary_color' || saving === 'brand_secondary_color';
  const colorField = (label: string, description: string, value: string, setValue: (v: string) => void) => (
    <div style={{ flex: '1 1 220px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>{description}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input type="color" aria-label={label} value={normalizeHex(value, '#000000')} onChange={e => setValue(e.target.value)} style={{ width: 52, height: 40, padding: 2, border: '1px solid var(--border-color)', borderRadius: 10, background: 'transparent', cursor: 'pointer' }} />
        <input className="form-input" aria-label={`${label} hex`} value={value} maxLength={7} onChange={e => setValue(e.target.value.toLowerCase())} style={{ width: 110, padding: '8px 10px', fontSize: 13, textTransform: 'lowercase' }} />
        <span style={{ width: 28, height: 28, borderRadius: '50%', background: normalizeHex(value, '#000000'), border: '2px solid rgba(255,255,255,.25)' }} />
      </div>
    </div>
  );
  return (
    <div className="settings-card">
      <h3 className="settings-card__title">🎨 Brand Colors</h3>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>Choose the two colors customers see in the Mini App. Primary is used for Add Funds and avatar ring. Secondary/tech color is used for NEWS, active tabs and highlights.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
        {colorField('Primary color', 'Yellow/gold by default. Buttons, Add Funds, avatar ring.', draftPrimary, setDraftPrimary)}
        {colorField('Secondary / tech color', 'NEWS mint/teal by default. NEWS badge, active tab, highlights.', draftSecondary, setDraftSecondary)}
      </div>
      <div style={{ marginTop: 18, padding: 14, borderRadius: 14, background: '#080d19', border: '1px solid var(--border-color)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ width: 42, height: 42, borderRadius: '50%', border: `3px solid ${normalizeHex(draftPrimary, DEFAULT_BRAND_PRIMARY)}`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 800 }}>P</span>
          <button type="button" style={{ border: `1px solid ${normalizeHex(draftPrimary, DEFAULT_BRAND_PRIMARY)}`, color: normalizeHex(draftPrimary, DEFAULT_BRAND_PRIMARY), background: 'transparent', borderRadius: 999, padding: '7px 14px', fontWeight: 800 }}>+ ADD FUNDS</button>
          <span style={{ color: normalizeHex(draftSecondary, DEFAULT_BRAND_SECONDARY), fontWeight: 900, letterSpacing: '.08em' }}>NEWS</span>
          <button type="button" style={{ border: 0, borderRadius: 999, padding: '8px 16px', fontWeight: 800, background: normalizeHex(draftSecondary, DEFAULT_BRAND_SECONDARY), color: readableText(draftSecondary) }}>Active tab</button>
          <button type="button" style={{ border: 0, borderRadius: 999, padding: '8px 16px', fontWeight: 800, background: normalizeHex(draftPrimary, DEFAULT_BRAND_PRIMARY), color: readableText(draftPrimary) }}>Primary button</button>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
        {BRAND_PRESETS.map(preset => (
          <button key={preset.name} type="button" className="btn btn--secondary btn--sm" onClick={() => { setDraftPrimary(preset.primary); setDraftSecondary(preset.secondary); }}>
            <span style={{ display: 'inline-flex', gap: 4, marginRight: 6, verticalAlign: 'middle' }}><i style={{ width: 12, height: 12, borderRadius: '50%', background: preset.primary, display: 'inline-block' }} /><i style={{ width: 12, height: 12, borderRadius: '50%', background: preset.secondary, display: 'inline-block' }} /></span>{preset.name}
          </button>
        ))}
      </div>
      {!valid && <div style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>Enter hex colors like #ffd700 and #00f5d4.</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        <button type="button" className="btn btn--primary" disabled={!valid || busy} onClick={() => onSave(draftPrimary.toLowerCase(), draftSecondary.toLowerCase())}>{busy ? 'Saving...' : 'Save brand colors'}</button>
        <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => { setDraftPrimary(DEFAULT_BRAND_PRIMARY); setDraftSecondary(DEFAULT_BRAND_SECONDARY); }}>Reset default</button>
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>Reset only changes the preview. Press Save brand colors to apply defaults to customers.</div>
    </div>
  );
}

// ─── Setting Row with inline edit ───────────────────────────────
function SettingRow({ label, description, type, value, displayValue, min, max, step, saving, onSave }: {
  label: string;
  description: string;
  type: 'text' | 'number';
  value: string;
  displayValue?: string;
  min?: number;
  max?: number;
  step?: string;
  saving: boolean;
  onSave: (val: string) => boolean | void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => { setDraft(value); }, [value]);

  return (
    <div style={{ padding: '16px 0', borderBottom: '1px solid var(--border-color)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{label}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', maxWidth: 300 }}>{description}</div>
        </div>
        {!editing ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--accent)' }}>{displayValue || value || '—'}</span>
            <button className="btn btn--secondary btn--sm" onClick={() => setEditing(true)}>Edit</button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              className="form-input"
              type={type}
              value={draft}
              min={min}
              max={max}
              step={step}
              onChange={e => setDraft(e.target.value)}
              style={{ width: 150, padding: '6px 10px', fontSize: 13 }}
              autoFocus
              onKeyDown={e => { if (e.key === 'Enter') { if (onSave(draft) !== false) setEditing(false); } if (e.key === 'Escape') setEditing(false); }}
            />
            <button className="btn btn--primary btn--sm" disabled={saving} onClick={() => { if (onSave(draft) !== false) setEditing(false); }}>
              {saving ? '...' : 'Save'}
            </button>
            <button className="btn btn--secondary btn--sm" onClick={() => { setEditing(false); setDraft(value); }}>✕</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Toggle Setting ─────────────────────────────────────────────
function SettingToggle({ label, description, checked, saving, onToggle }: {
  label: string;
  description: string;
  checked: boolean;
  saving: boolean;
  onToggle: (val: boolean) => void;
}) {
  return (
    <div style={{ padding: '16px 0', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{label}</div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', maxWidth: 300 }}>{description}</div>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={checked} onChange={e => onToggle(e.target.checked)} disabled={saving} />
        <span className="toggle__slider" />
      </label>
    </div>
  );
}
