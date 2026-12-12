// Per-reseller admin scope.
//
// One admin build serves ONE reseller. The identity is fixed at build time
// (Render env / .env.production):
//   VITE_RESELLER_ID    default "primore"
//   VITE_RESELLER_NAME  default "primora444" for primore, else the id
//
// The client identity is display + local-cache scoping ONLY. It can never
// switch the data scope: settings load/save go to this build's backend
// (VITE_NODE_API_URL), and that backend's own database / RESELLER_ID env is
// the authoritative write scope. The reseller_id we send on settings
// requests is advisory (the current backend ignores it); a custom
// X-Reseller-Id header must NOT be sent because the backend CORS allowlist
// (Content-Type, Authorization, X-Requested-With) would reject preflight.

function sanitizeResellerId(raw: string | undefined): string {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'primore';
}

export const RESELLER_ID: string = sanitizeResellerId(
  import.meta.env.VITE_RESELLER_ID as string | undefined,
);

const configuredName = ((import.meta.env.VITE_RESELLER_NAME as string | undefined) || '').trim();
export const RESELLER_NAME: string =
  configuredName.slice(0, 60) || (RESELLER_ID === 'primore' ? 'primora444' : RESELLER_ID);

export const RESELLER_INITIAL: string = (RESELLER_NAME[0] || 'P').toUpperCase();

/** True for the original Primora build, which may read pre-scope legacy keys. */
export const IS_DEFAULT_RESELLER = RESELLER_ID === 'primore';

/** Every local draft/cache key for this reseller goes through here. */
export function resellerStorageKey(suffix: string): string {
  return `primora_admin:${RESELLER_ID}:${suffix}`;
}

export const ADMIN_TOKEN_KEY = resellerStorageKey('admin_token');
export const BRAND_COLORS_KEY = resellerStorageKey('brand_colors');
export const CUSTOMIZATION_DRAFT_KEY = resellerStorageKey('customization_draft');
export const PENDING_DEPOSIT_TX_KEY = resellerStorageKey('pending_deposit_tx_ref');
export const PENDING_DEPOSIT_AMOUNT_KEY = resellerStorageKey('pending_deposit_amount');

// Legacy (pre-scope) keys. Only the primore build may read/migrate them, so
// another reseller's build on the same origin can never inherit Primora's
// token, brand colors, or pending deposit.
export const LEGACY_ADMIN_TOKEN_KEY = 'admin_token';
export const LEGACY_BRAND_COLORS_KEY = 'primora_brand_colors';
const LEGACY_PENDING_DEPOSIT_TX_KEY = 'pending_deposit_tx_ref';
const LEGACY_PENDING_DEPOSIT_AMOUNT_KEY = 'pending_deposit_amount';

function legacyFallbackKey(scopedKey: string): string | null {
  if (!IS_DEFAULT_RESELLER) return null;
  if (scopedKey === ADMIN_TOKEN_KEY) return LEGACY_ADMIN_TOKEN_KEY;
  if (scopedKey === BRAND_COLORS_KEY) return LEGACY_BRAND_COLORS_KEY;
  if (scopedKey === PENDING_DEPOSIT_TX_KEY) return LEGACY_PENDING_DEPOSIT_TX_KEY;
  if (scopedKey === PENDING_DEPOSIT_AMOUNT_KEY) return LEGACY_PENDING_DEPOSIT_AMOUNT_KEY;
  return null;
}

/** Read a scoped localStorage value, migrating the primore legacy key once. */
export function scopedLocalGet(scopedKey: string): string | null {
  try {
    const value = localStorage.getItem(scopedKey);
    if (value !== null) return value;
    const legacyKey = legacyFallbackKey(scopedKey);
    if (legacyKey) {
      const legacy = localStorage.getItem(legacyKey);
      if (legacy !== null) {
        try { localStorage.setItem(scopedKey, legacy); } catch { /* ignore */ }
        return legacy;
      }
    }
  } catch { /* storage unavailable */ }
  return null;
}

/** Write a scoped localStorage value (primore also mirrors the legacy key
 *  so rolling back to the previous build keeps the session/brand). */
export function scopedLocalSet(scopedKey: string, value: string): void {
  try {
    localStorage.setItem(scopedKey, value);
    const legacyKey = legacyFallbackKey(scopedKey);
    if (legacyKey) localStorage.setItem(legacyKey, value);
  } catch { /* ignore */ }
}

export function scopedLocalRemove(scopedKey: string): void {
  try {
    localStorage.removeItem(scopedKey);
    const legacyKey = legacyFallbackKey(scopedKey);
    if (legacyKey) localStorage.removeItem(legacyKey);
  } catch { /* ignore */ }
}

export function scopedSessionGet(scopedKey: string): string | null {
  try {
    const value = sessionStorage.getItem(scopedKey);
    if (value !== null) return value;
    const legacyKey = legacyFallbackKey(scopedKey);
    if (legacyKey) return sessionStorage.getItem(legacyKey);
  } catch { /* ignore */ }
  return null;
}

export function scopedSessionSet(scopedKey: string, value: string): void {
  try { sessionStorage.setItem(scopedKey, value); } catch { /* ignore */ }
}

export function scopedSessionRemove(scopedKey: string): void {
  try {
    sessionStorage.removeItem(scopedKey);
    const legacyKey = legacyFallbackKey(scopedKey);
    if (legacyKey) sessionStorage.removeItem(legacyKey);
  } catch { /* ignore */ }
}

/**
 * Compare the build-time identity with a reseller_id reported by the backend
 * (when the API provides one). Returns the mismatching server id, or null
 * when the backend does not report one / it matches. On mismatch the backend
 * scope wins for writes, so the UI warns and blocks publish/settings saves
 * until VITE_RESELLER_ID and the backend RESELLER_ID are aligned.
 */
export function serverResellerMismatch(serverResellerId: unknown): string | null {
  if (typeof serverResellerId !== 'string' || !serverResellerId.trim()) return null;
  const serverId = sanitizeResellerId(serverResellerId);
  return serverId === RESELLER_ID ? null : serverId;
}
