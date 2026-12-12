// Shared helpers for the px-style Holiday Calendar and Broadcasting pages.
//
// Reseller identity comes from the per-reseller scope module: one admin
// build serves ONE reseller (build-time VITE_RESELLER_ID /
// VITE_RESELLER_NAME, defaults "primore" / "primora444"). Display and
// labelling only; the backend this build points at decides the data scope.
import { RESELLER_ID, RESELLER_NAME, RESELLER_INITIAL } from '../../reseller';

export { RESELLER_ID, RESELLER_NAME, RESELLER_INITIAL };

/** True when an error looks like the backend/endpoint is not reachable yet,
 *  as opposed to a validation error the admin can fix in the form. */
export function isBackendUnavailable(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('invalid response') ||
    msg.includes('http 404') ||
    msg.includes('http 501') ||
    msg.includes('http 502') ||
    msg.includes('http 503') ||
    msg.includes('http 504') ||
    msg.includes('not found') ||
    msg.includes('cannot post') ||
    msg.includes('cannot get')
  );
}

export function errorText(err: unknown, fallback: string): string {
  const msg = String((err as any)?.message || '').trim();
  return msg || fallback;
}

/** Mask a Telegram id for dry-run samples: 7790***335 style. */
export function maskTgId(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '—';
  if (s.length <= 5) return `${s.slice(0, 1)}***`;
  return `${s.slice(0, 4)}***${s.slice(-3)}`;
}

export function maskUsername(value: unknown): string {
  const s = String(value ?? '').trim().replace(/^@/, '');
  if (!s) return '';
  if (s.length <= 3) return `@${s.slice(0, 1)}***`;
  return `@${s.slice(0, 2)}***${s.slice(-1)}`;
}

export function truthyFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/** Page header with per-reseller identity (brand primary/secondary only). */
export function ResellerHeader(props: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <div
          aria-hidden
          style={{
            width: 44,
            height: 44,
            flex: '0 0 auto',
            borderRadius: 12,
            background: 'var(--accent-gradient)',
            color: 'var(--on-brand-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 20,
            fontWeight: 800,
            boxShadow: 'var(--shadow-glow)',
          }}
        >
          {RESELLER_INITIAL}
        </div>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
            {props.title}
          </h2>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
            {RESELLER_NAME} · reseller <span style={{ fontFamily: 'monospace' }}>{RESELLER_ID}</span>
            {props.subtitle ? <> · {props.subtitle}</> : null}
          </div>
        </div>
      </div>
      {props.right}
    </div>
  );
}

/** Graceful state when the backend or a new endpoint is not available yet. */
export function BackendUnavailable(props: {
  title?: string;
  detail?: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div
      role="alert"
      style={{
        background: 'var(--accent-glow-soft)',
        border: '1px dashed var(--border-active)',
        borderRadius: 14,
        padding: '16px 20px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 12,
      }}
    >
      <div style={{ minWidth: 220, flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>
          {props.title || 'Backend unavailable'}
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4, lineHeight: 1.5 }}>
          {props.detail ||
            'The admin backend did not respond. Nothing was sent or changed. Check the backend deployment, then retry.'}
        </div>
      </div>
      {props.onRetry && (
        <button className="btn btn--secondary btn--sm" onClick={props.onRetry} disabled={props.retrying}>
          {props.retrying ? 'Retrying…' : 'Retry'}
        </button>
      )}
    </div>
  );
}

export function ToggleRow(props: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <label className="toggle">
        <input
          type="checkbox"
          checked={props.checked}
          disabled={props.disabled}
          onChange={e => props.onChange(e.target.checked)}
        />
        <span className="toggle__slider" />
      </label>
      <div>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{props.label}</div>
        {props.hint && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{props.hint}</div>}
      </div>
    </div>
  );
}

/** px-style confirm popup. Confirm button uses the brand gradient unless danger. */
export function ConfirmModal(props: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-overlay" onClick={props.busy ? undefined : props.onCancel}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        onClick={e => e.stopPropagation()}
        style={{ width: 'min(480px, 94vw)' }}
      >
        <div className="modal__header">
          <h2 className="modal__title">{props.title}</h2>
          <button className="modal__close" onClick={props.onCancel} disabled={props.busy}>✕</button>
        </div>
        <div style={{ fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.6 }}>{props.children}</div>
        <div className="modal__footer">
          <button className="btn btn--secondary" onClick={props.onCancel} disabled={props.busy}>
            {props.cancelLabel || 'Cancel'}
          </button>
          <button
            className={props.danger ? 'btn btn--danger' : 'btn btn--primary'}
            onClick={props.onConfirm}
            disabled={props.busy || props.confirmDisabled}
          >
            {props.busy ? 'Working…' : props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Strip obviously dangerous markup from broadcast HTML before preview/history. */
export function sanitizeBroadcastHtml(html: string): string {
  return html
    .replace(/<\s*(script|iframe|object|embed|link|meta|form)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|link|meta|form)[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/href\s*=\s*("|')\s*javascript:[^"']*\1/gi, 'href="#"');
}
