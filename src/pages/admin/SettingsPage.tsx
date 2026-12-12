import { useState, useEffect } from 'react';
import { getAdminToken, getSettings, setAdminToken, updateSetting, type AdminSettings } from '../../adminApi';
import { RESELLER_ID, RESELLER_NAME, serverResellerMismatch } from '../../reseller';
import { useAdmin } from '../../AdminApp';

function formatPercent(value: string | number | undefined): string {
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toFixed(2)}%` : '—';
}

export function SettingsPage() {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const { showToast, navigate } = useAdmin();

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

  const mismatch = serverResellerMismatch(settings?.reseller_id);

  async function save(key: string, value: string) {
    if (mismatch) {
      showToast('error', `Backend reseller scope is "${mismatch}" but this admin build is "${RESELLER_ID}". Settings saves are blocked until they match.`);
      return;
    }
    setSaving(key);
    try {
      await updateSetting(key, value);
      showToast('success', `Setting "${key}" updated`);
      // Update local state
      setSettings(prev => prev ? { ...prev, [key]: value } : prev);
      if (key === 'admin_password') {
        const oldToken = getAdminToken();
        const parts = oldToken.split(':');
        const username = parts[0] || 'admin';
        setAdminToken(`${username}:${value}`);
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
      <div className="settings-card">
        <h3 className="settings-card__title">Reseller scope</h3>
        <p style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
          {RESELLER_NAME} · reseller {RESELLER_ID}. Profit, discount and every setting on
          this page load from and save to this reseller backend scope only.
          {mismatch
            ? ` Backend reports scope "${mismatch}", so saves are blocked until VITE_RESELLER_ID and the backend RESELLER_ID match.`
            : ''}
        </p>
      </div>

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
          onSave={(val) => { save('holiday_name', val); }}
        />
      </div>

      <div className="settings-card">
        <h3 className="settings-card__title">🎨 App Customization &amp; Brand Colors</h3>
        <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 16, lineHeight: 1.55 }}>
          Social buttons, bottom tabs, NEWS ticker, page blocks, text, sizes and colors,
          plus the brand primary/secondary colors for the customer app and this admin panel,
          are now designed in the Customization builder with a live phone simulation.
        </p>
        <button type="button" className="btn btn--primary" onClick={() => navigate('customization')}>
          Open Customization builder →
        </button>
      </div>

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
          onSave={(val) => { save('marquee_text', val); }}
        />

        <SettingRow
          label="Top Services IDs"
          description="Comma-separated service IDs for the 'Top Services' section (e.g., 102, 10, 50, 45). These will be shown in the exact order specified."
          type="text"
          value={settings.top_services_ids}
          saving={saving === 'top_services_ids'}
          onSave={(val) => { save('top_services_ids', val); }}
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
