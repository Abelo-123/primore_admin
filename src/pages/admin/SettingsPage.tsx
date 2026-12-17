import { useState, useEffect } from 'react';
import { changeAdminPassword, getSettings, sendLowBalanceAlertTest, updateSetting, type AdminSettings } from '../../adminApi';
import { RESELLER_ID, RESELLER_NAME, serverResellerMismatch } from '../../reseller';
import { useAdmin } from '../../AdminApp';
import { effectiveCustomerDiscountPercent, formatDiscountPercent, maxCustomerDiscountPercent } from '../../pricing';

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
  const profitPercent = Number(settings?.profit_percent ?? 0);
  const discountPercent = Number(settings?.discount_percent ?? 0);
  // Always derive from current profit/discount state. Backend effective/max
  // fields can lag one save behind in local state after editing.
  const maxDiscount = maxCustomerDiscountPercent(profitPercent);
  const effectiveDiscount = effectiveCustomerDiscountPercent(profitPercent, discountPercent);
  const exampleGross = 5 * (1 + profitPercent / 100);
  const exampleFinal = Math.max(5, exampleGross * (1 - discountPercent / 100));

  async function save(key: string, value: string) {
    if (mismatch) {
      showToast('error', `Backend reseller scope is "${mismatch}" but this admin build is "${RESELLER_ID}". Settings saves are blocked until they match.`);
      return;
    }
    setSaving(key);
    try {
      const saved = await updateSetting(key, value);
      showToast('success', `Setting "${key}" updated`);
      // Update local state
      setSettings(prev => prev ? {
        ...prev,
        [key]: value,
        ...(saved.profit_percent !== undefined ? { profit_percent: String(saved.profit_percent) } : {}),
        ...(saved.discount_percent !== undefined ? { discount_percent: String(saved.discount_percent) } : {}),
        ...(saved.manual_discount_percent !== undefined ? { manual_discount_percent: saved.manual_discount_percent } : {}),
        ...(saved.effective_discount_percent !== undefined ? { effective_discount_percent: saved.effective_discount_percent } : {}),
        ...(saved.max_discount_percent !== undefined ? { max_discount_percent: saved.max_discount_percent } : {}),
        ...(saved.discount_capped !== undefined ? { discount_capped: saved.discount_capped } : {}),
        ...(saved.discount_source !== undefined ? { discount_source: saved.discount_source } : {}),
      } : prev);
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
          label="Discount % off customer price"
          description={`Real percent off the customer price, capped at your profit so price never goes below cost. At Profit ${formatDiscountPercent(profitPercent)}, max real discount is ${formatDiscountPercent(maxDiscount)}; current effective discount is ${formatDiscountPercent(effectiveDiscount)}. Example: cost 5 ETB, customer price ${exampleGross.toFixed(2)} ETB, discount ${formatDiscountPercent(discountPercent)} makes customer pay ${exampleFinal.toFixed(2)} ETB.`}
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


      {/* Low balance Telegram alert */}
      <div className="settings-card">
        <h3 className="settings-card__title">🔔 Low Balance Telegram Alert</h3>
        <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 8, lineHeight: 1.55 }}>
          When your reseller balance is used and falls below your minimum, the system sends
          one Telegram message to you. It will not repeat until your balance goes back above
          the minimum and falls below it again.
          {settings.low_balance_alert_bot_configured === false
            ? ' Telegram sending is currently blocked: BOT_TOKEN is not set on the backend yet.'
            : ''}
        </p>
        <SettingToggle
          label="Alert me on Telegram"
          description="Send a Telegram message when the reseller balance falls below the minimum."
          checked={settings.low_balance_alert_enabled !== '0'}
          saving={saving === 'low_balance_alert_enabled'}
          onToggle={(val) => save('low_balance_alert_enabled', val ? '1' : '0')}
        />
        <SettingRow
          label="Alert minimum (ETB)"
          description="Example: 100 means you are alerted when the balance goes below 100 ETB."
          type="number"
          value={settings.low_balance_alert_threshold ?? '100'}
          displayValue={`${Number(settings.low_balance_alert_threshold ?? 100).toFixed(2)} ETB`}
          min={0}
          step="any"
          saving={saving === 'low_balance_alert_threshold'}
          onSave={(val) => {
            const n = Number(val);
            if (!Number.isFinite(n) || n < 0) {
              showToast('error', 'Please enter an alert minimum of 0 ETB or more.');
              return false;
            }
            save('low_balance_alert_threshold', val);
          }}
        />
        <SettingRow
          label="Your Telegram ID"
          description="Your own Telegram user ID (numbers only). Open the Primora bot and press Start first, so the bot can message you. Ask @userinfobot on Telegram if you do not know your ID."
          type="text"
          value={settings.low_balance_alert_telegram_id ?? ''}
          saving={saving === 'low_balance_alert_telegram_id'}
          onSave={(val) => {
            const v = val.trim();
            if (v !== '' && !/^-?\d{5,20}$/.test(v)) {
              showToast('error', 'Telegram ID must be numbers only.');
              return false;
            }
            save('low_balance_alert_telegram_id', v);
          }}
        />
        <button
          type="button"
          className="btn btn--primary"
          disabled={saving === 'low_balance_test'}
          onClick={async () => {
            setSaving('low_balance_test');
            try {
              const r = await sendLowBalanceAlertTest();
              showToast('success', r.message || 'Test alert sent to your Telegram');
            } catch (err: any) {
              showToast('error', err.message || 'Test alert failed');
            } finally {
              setSaving(null);
            }
          }}
        >
          {saving === 'low_balance_test' ? 'Sending…' : 'Send test alert'}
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
        <h3 className="settings-card__title">🔒 Security</h3>
        <ChangeAdminPasswordForm showToast={showToast} />
      </div>
    </div>
  );
}



// Change admin password: current + new + confirm. Server checks the
// current password and saves only a hash. Nothing is shown in plain text.
function ChangeAdminPasswordForm({ showToast }: {
  showToast: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setError('');
    if (!current || !next || !confirm) {
      setError('Enter current password, new password, and confirm new password.');
      return;
    }
    if (next.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (next !== confirm) {
      setError('New password and confirm password do not match.');
      return;
    }
    if (next === current) {
      setError('New password must be different from current password.');
      return;
    }
    setBusy(true);
    try {
      const r = await changeAdminPassword(current, next, confirm);
      setCurrent(''); setNext(''); setConfirm('');
      showToast('success', r.message || 'Admin password changed. Use the new password next time you log in.');
    } catch (err: any) {
      setError(err?.message || 'Failed to change password. Password was not changed.');
    } finally {
      setBusy(false);
    }
  }

  const field = (
    label: string, value: string, setValue: (v: string) => void,
    autoComplete: string, placeholder: string,
  ) => (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <span style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{label}</span>
      <input
        className="form-input"
        type="password"
        value={value}
        autoComplete={autoComplete}
        placeholder={placeholder}
        onChange={e => setValue(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') submit(); }}
        style={{ width: '100%', padding: '10px 12px', fontSize: 14 }}
      />
    </label>
  );

  return (
    <div>
      <p style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.55, marginBottom: 14 }}>
        Change the password for this admin panel. Enter your current password first.
        After you change it, the old password will not work. Remember the new password.
      </p>
      {field('Current password', current, setCurrent, 'current-password', 'Current password')}
      {field('New password', next, setNext, 'new-password', 'At least 8 characters')}
      {field('Confirm new password', confirm, setConfirm, 'new-password', 'Type new password again')}
      {error && <p style={{ color: '#f87171', fontSize: 13, marginBottom: 12 }}>{error}</p>}
      <button type="button" className="btn btn--primary" disabled={busy} onClick={submit}>
        {busy ? 'Changing…' : 'Change admin password'}
      </button>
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
