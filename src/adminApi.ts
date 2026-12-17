// ─── Admin API Client ──────────────────────────────────────────
import {
  ADMIN_TOKEN_KEY, RESELLER_ID, scopedLocalGet, scopedLocalRemove, scopedLocalSet,
} from './reseller';

const API_URL = import.meta.env.VITE_NODE_API_URL || '/api';

export function getAdminToken(): string {
  return scopedLocalGet(ADMIN_TOKEN_KEY) || '';
}
export function setAdminToken(token: string): void {
  scopedLocalSet(ADMIN_TOKEN_KEY, token);
}

export async function loginAdmin(password: string): Promise<{ success: boolean; token: string }> {
  const res = await fetch(`${API_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    try { msg = JSON.parse(text)?.error || text; } catch {}
    throw new Error(msg || `HTTP ${res.status}`);
  }
  const data = await res.json();
  setAdminToken(data.token);
  return data;
}

export function logoutAdmin() {
  scopedLocalRemove(ADMIN_TOKEN_KEY);
}

export function isLoggedIn(): boolean {
  return !!getAdminToken();
}

async function adminFetch<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const token = getAdminToken();
  const isFormData = typeof FormData !== 'undefined' && options?.body instanceof FormData;
  const headers: Record<string, string> = {
    // Multipart uploads must let the browser set the boundary itself.
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    'Authorization': `Bearer ${token}`,
    ...(options?.headers as Record<string, string> || {}),
  };

  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    logoutAdmin();
    window.location.reload();
    throw new Error('Unauthorized');
  }

  const text = await res.text();

  if (!res.ok) {
    let errMsg = text;
    try {
      const parsed = JSON.parse(text);
      if (parsed.error || parsed.message) errMsg = parsed.error || parsed.message;
    } catch {}
    throw new Error(errMsg || `HTTP ${res.status}`);
  }

  if (!text || !text.trim()) {
    return {} as T;
  }

  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error('Backend endpoint returned invalid response. Ensure backend server is deployed.');
  }
}

export async function changeAdminPassword(
  currentPassword: string, newPassword: string, confirmPassword: string,
): Promise<{ success: boolean; message?: string }> {
  const result = await adminFetch<{ success: boolean; message?: string }>('/admin/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
  });
  // Update the stored token so this session keeps working with the
  // new password. The old password/token stops working on the server.
  setAdminToken(newPassword);
  return result;
}



// ─── Dashboard Stats ────────────────────────────────────────────

export interface DashboardStats {
  totalUsers: number;
  totalOrders: number;
  totalDeposits: number;
  totalRevenue: number;
  recentOrders: AdminOrder[];
  recentDeposits: AdminDeposit[];
}

export async function getDashboardStats(): Promise<DashboardStats> {
  return adminFetch<DashboardStats>('/admin/dashboard');
}

// ─── Users ──────────────────────────────────────────────────────

export interface AdminUser {
  id: number;
  tg_id: string;
  username: string;
  first_name: string;
  last_name: string;
  photo_url: string;
  balance: number;
  role: string;
  last_login: string;
  created_at: string;
  last_deposit: string | null;
  last_order: string | null;
  total_spent: number | null;
  phone_number?: string | null;
  phone_verified?: number | boolean;
}

export type SortBy = 'recent_registration' | 'big_balance' | 'total_spent' | 'recent_active' | 'last_deposit' | 'last_order';
export type SortOrder = 'asc' | 'desc';

export async function getUsers(page = 1, search = '', username = '', sortBy: SortBy = 'recent_active', sortOrder: SortOrder = 'desc'): Promise<{ users: AdminUser[]; total: number }> {
  const params = new URLSearchParams({ page: String(page), limit: '20' });
  if (search) params.append('search', search);
  if (username) params.append('username', username);
  if (sortBy) params.append('sortBy', sortBy);
  if (sortOrder) params.append('sortOrder', sortOrder);
  return adminFetch(`/admin/users?${params}`);
}

export async function updateUserBalance(tgId: string, amount: number): Promise<{ success: boolean; newBalance: number }> {
  return adminFetch('/admin/users/balance', {
    method: 'POST',
    body: JSON.stringify({ tg_id: tgId, amount }),
  });
}

export async function updateUserRole(tgId: string, role: string): Promise<{ success: boolean }> {
  return adminFetch('/admin/users/role', {
    method: 'POST',
    body: JSON.stringify({ tg_id: tgId, role }),
  });
}

export async function sendAlert(target: string, title: string, message: string, type: string = 'info'): Promise<{ success: boolean }> {
  return adminFetch('/admin/alerts', {
    method: 'POST',
    body: JSON.stringify({ target, title, message, type }),
  });
}

// ─── Orders ─────────────────────────────────────────────────────

export interface AdminOrder {
  id: number;
  user_id: string;
  service_id: number;
  target_link: string;
  quantity: number;
  provider_order_id: string;
  cost?: number;
  charge?: number;
  status: string;
  start_count: number;
  remains: number;
  created_at: string;
  username?: string;
  first_name?: string;
}

export async function getOrders(page = 1, search = '', status = ''): Promise<{ orders: AdminOrder[]; total: number }> {
  const params = new URLSearchParams({ page: String(page), limit: '20' });
  if (search) params.append('search', search);
  if (status) params.append('status', status);
  return adminFetch(`/admin/orders?${params}`);
}

// ─── Deposits ───────────────────────────────────────────────────

export interface AdminDeposit {
  id: number;
  user_id: string;
  amount: number;
  tx_ref: string;
  status: string;
  created_at: string;
  completed_at: string | null;
  username?: string;
  first_name?: string;
}

export async function getDeposits(page = 1, search = '', status = ''): Promise<{ deposits: AdminDeposit[]; total: number }> {
  const params = new URLSearchParams({ page: String(page), limit: '20' });
  if (search) params.append('search', search);
  if (status) params.append('status', status);
  return adminFetch(`/admin/deposits?${params}`);
}

export async function updateDepositStatus(
  depositId: number,
  status: string,
  updateBalance = false
): Promise<{ success: boolean; old_status?: string; new_status?: string; new_balance?: number | null; message?: string }> {
  return adminFetch('/admin/deposits/status', {
    method: 'POST',
    body: JSON.stringify({ deposit_id: depositId, status, update_balance: updateBalance }),
  });
}

export async function resolveDeposit(
  depositId: number,
  action: 'completed' | 'failed'
): Promise<{ success: boolean; status?: string; new_balance?: number | null; message?: string }> {
  const status = action === 'completed' ? 'completed' : 'failed';
  const updateBalance = action === 'completed';
  return updateDepositStatus(depositId, status, updateBalance);
}

// ─── Settings ───────────────────────────────────────────────────

export interface AdminSettings {
  profit_percent?: string;
  // Legacy internal compatibility only; never show these values in the UI.
  rate_multiplier: string;
  min_rate_multiplier?: string;
  reseller_balance?: string;
  total_deposit?: string;
  discount_percent: string;
  manual_discount_percent?: string | number;
  discount_source?: string;
  holiday_active?: boolean;
  active_holiday?: any;
  effective_discount_percent?: string | number;
  max_discount_percent?: string | number;
  discount_capped?: boolean;
  discount_label?: string;
  holiday_name: string;
  maintenance_mode: string;
  user_can_order: string;
  marquee_text: string;
  top_services_ids: string;
  brand_primary_color?: string;
  brand_secondary_color?: string;
  customization?: any;
  /** Backend-reported reseller scope, when the API provides it. */
  reseller_id?: string;
  reseller_name?: string;
  sms_ethiopia_api_key?: string;
  low_balance_alert_enabled?: string;
  low_balance_alert_threshold?: string;
  low_balance_alert_telegram_id?: string;
  low_balance_alert_bot_configured?: boolean;
}

// Settings are scoped by the BACKEND this build points at: its database and
// RESELLER_ID env decide which reseller is read/written, and the client
// cannot switch that scope. We send the build-time reseller_id as an
// advisory query/body field for backends that check it. No custom
// X-Reseller-Id header: the backend CORS allowlist does not include it and
// preflight would fail.
export async function getSettings(): Promise<AdminSettings> {
  return adminFetch<AdminSettings>(`/admin/settings?reseller_id=${encodeURIComponent(RESELLER_ID)}`);
}

export async function sendLowBalanceAlertTest(): Promise<{ success: boolean; message?: string }> {
  return adminFetch('/admin/reseller/low-balance-alert/test', { method: 'POST', body: JSON.stringify({}) });
}

export async function updateSetting(key: string, value: string): Promise<{ success: boolean; profit_percent?: number; manual_discount_percent?: number; discount_percent?: number; effective_discount_percent?: number; max_discount_percent?: number; discount_capped?: boolean; discount_source?: string }> {
  return adminFetch(`/admin/settings?reseller_id=${encodeURIComponent(RESELLER_ID)}`, {
    method: 'POST',
    body: JSON.stringify({ key, value, reseller_id: RESELLER_ID }),
  });
}

// ─── Reseller Operations ────────────────────────────────────────

export interface ResellerStatus {
  success: boolean;
  reseller_id?: string;
  reseller_balance: number;
  total_deposit: number;
  profit_percent?: number;
  manual_discount_percent?: number;
  discount_percent?: number;
  effective_discount_percent?: number;
  max_discount_percent?: number;
  discount_capped?: boolean;
  discount_source?: string;
  discount_label?: string;
  // Legacy internal compatibility only; never show these values in the UI.
  min_rate_multiplier: number;
  rate_multiplier: number;
}

export async function getResellerStatus(): Promise<ResellerStatus> {
  return adminFetch<ResellerStatus>('/admin/reseller/status');
}

export async function addResellerBalance(amount: number): Promise<{ success: boolean; new_balance: number }> {
  return adminFetch('/admin/reseller/add-balance', {
    method: 'POST',
    body: JSON.stringify({ amount }),
  });
}

export async function withdrawTotalDeposit(
  amount: number,
  bank_name: string,
  account_number: string,
  account_name?: string
): Promise<{ success: boolean; new_total_deposit: number }> {
  return adminFetch('/admin/reseller/withdraw-deposit', {
    method: 'POST',
    body: JSON.stringify({ amount, bank_name, account_number, account_name }),
  });
}

// ─── Services ───────────────────────────────────────────────────

export interface AdminService {
  service: number;
  name: string;
  category: string;
  type: string;
  rate: string;
  min: number;
  max: number;
  refill: boolean;
  cancel: boolean;
  is_enabled?: boolean;
  profit_margin?: number;
  has_custom?: boolean;
  custom_description?: string | null;
}

export async function getAdminServices(): Promise<AdminService[]> {
  return adminFetch<AdminService[]>('/services?include_disabled=1');
}

export interface ServiceCustomPricing {
  service_id: number;
  custom_rate: number | null;
  profit_margin: number;
  is_enabled: boolean;
  custom_description: string | null;
}

export async function getCustomPricing(): Promise<ServiceCustomPricing[]> {
  return adminFetch<ServiceCustomPricing[]>('/admin/services/custom');
}

export async function setCustomPricing(
  serviceId: number,
  customRate: number | null,
  profitMargin: number | null,
  isEnabled: boolean | null,
  customDescription: string | null
): Promise<{ success: boolean }> {
  return adminFetch('/admin/services/custom', {
    method: 'POST',
    body: JSON.stringify({
      service_id: serviceId,
      custom_rate: customRate,
      profit_margin: profitMargin,
      is_enabled: isEnabled,
      custom_description: customDescription
    }),
  });
}

export async function deleteCustomPricing(serviceId: number): Promise<{ success: boolean }> {
  return adminFetch(`/admin/services/custom/${serviceId}`, {
    method: 'DELETE',
  });
}

export interface ServiceActivity {
  service_id: number;
  custom_rate: number | null;
  profit_margin: number;
  is_enabled: boolean;
  custom_description: string | null;
  updated_at: string;
}

export async function getServiceActivity(): Promise<ServiceActivity[]> {
  return adminFetch<ServiceActivity[]>('/admin/services/activity');
}

export async function getDisabledServices(): Promise<ServiceActivity[]> {
  return adminFetch<ServiceActivity[]>('/admin/services/disabled');
}


// ─── Withdrawals ──────────────────────────────────────────────────

export interface AdminWithdrawal {
  id: number;
  user_id: string;
  amount: number;
  full_name: string;
  bank_name: string;
  account_number: string;
  status: 'pending' | 'done';
  created_at: string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export async function getWithdrawals(): Promise<{ success: boolean; withdrawals: AdminWithdrawal[] }> {
  return adminFetch<{ success: boolean; withdrawals: AdminWithdrawal[] }>('/admin/withdrawals');
}

export async function approveWithdrawal(id: number): Promise<{ success: boolean }> {
  return adminFetch<{ success: boolean }>('/admin/withdrawals/approve', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
}

// ─── Finance Stats ──────────────────────────────────────────────

export interface FinanceStats {
  success: boolean;
  totalRevenue: number;
  todayRevenue: number;
  weeklyRevenue: number;
  monthlyRevenue: number;
  totalWithdrawn: number;
  todayWithdrawals: number;
  weeklyWithdrawals: number;
  monthlyWithdrawals: number;
  withdrawableBalance: number;
  pendingWithdrawals: number;
  totalWithdrawals: number;
  totalWithdrawalsCount: number;
  totalPayingUsers: number;
  providerCosts: number;
  revenueGrowth: number;
}

export async function getFinanceStats(): Promise<FinanceStats> {
  return adminFetch<FinanceStats>('/admin/finance-stats');
}

export async function sendTelegramMessage(target: string, message: string, imageUrl?: string): Promise<{ success: boolean; message?: string; results?: Array<{ tg_id: string; name: string; status: string; error?: string }> }> {
  return adminFetch('/admin/send-telegram', {
    method: 'POST',
    body: JSON.stringify({ target, message, imageUrl }),
  });
}

// ─── Broadcasts ─────────────────────────────────────────────────

export type BroadcastAudience = 'all' | 'paying' | 'new' | 'single';

export interface AdminBroadcast {
  id: number;
  message: string;
  image_url: string | null;
  btn_text: string;
  btn_url: string;
  created_at: string;
  sent_count: number;
  failed_count: number;
  // Extended px-style fields (assumed backend contract; all optional so
  // older rows without them still render).
  audience?: BroadcastAudience | string | null;
  recipient_tg_id?: string | number | null;
  photo_url?: string | null;
  button_text?: string | null;
  button_url?: string | null;
  scheduled_at?: string | null;
  status?: 'scheduled' | 'sending' | 'sent' | 'failed' | 'cancelled' | string | null;
  delivered_count?: number | null;
  reseller_id?: string | null;
}

export interface BroadcastPayload {
  audience: BroadcastAudience;
  recipient_tg_id?: string;
  recipient_username?: string;
  message: string;
  photo_url?: string;
  button_text?: string;
  button_url?: string;
  scheduled_at?: string;
}

export interface BroadcastPreviewSample {
  tg_id?: string | number | null;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  balance?: number | null;
  rendered_message?: string;
  rendered_btn_text?: string;
}

export interface BroadcastPreview {
  success?: boolean;
  audience?: string;
  count?: number;
  total?: number;
  recipient_count?: number;
  sample?: BroadcastPreviewSample[];
  sample_recipients?: BroadcastPreviewSample[];
  sample_preview?: BroadcastPreviewSample | null;
  recipients?: BroadcastPreviewSample[];
}

export interface BroadcastMessageDetail {
  id: number;
  broadcast_id: number;
  tg_id: string;
  telegram_message_id: number;
  status: 'sent' | 'failed';
  error_message: string | null;
  custom_message: string | null;
  rendered_message?: string | null;
  rendered_btn_text?: string | null;
  balance_snapshot?: number | string | null;
  created_at: string;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
}

export async function getBroadcasts(): Promise<AdminBroadcast[]> {
  return adminFetch<AdminBroadcast[]>('/admin/broadcasts');
}

export async function createBroadcast(message: string, imageUrl?: string, btnText?: string, btnUrl?: string): Promise<{ success: boolean; broadcast_id: number; sent_count: number; failed_count: number }> {
  return adminFetch('/admin/broadcasts', {
    method: 'POST',
    body: JSON.stringify({ message, imageUrl, btnText, btnUrl }),
  });
}

/**
 * Dry-run audience preview: recipient count + a small sample.
 * POST /admin/broadcasts/preview { audience, recipient_tg_id }
 * Never sends anything.
 */
export async function previewBroadcast(
  audience: BroadcastAudience,
  recipientTgId?: string,
  recipientUsername?: string,
  message?: string,
  buttonText?: string,
): Promise<BroadcastPreview> {
  const tgId = String(recipientTgId || '').trim();
  const username = String(recipientUsername || '').trim().replace(/^@+/, '');
  return adminFetch<BroadcastPreview>('/admin/broadcasts/preview', {
    method: 'POST',
    body: JSON.stringify({
      audience,
      // Full numeric ID internally; the UI only displays it masked.
      target_tg_id: /^\d+$/.test(tgId) ? tgId : undefined,
      recipient_tg_id: /^\d+$/.test(tgId) ? tgId : undefined,
      target_username: username || undefined,
      recipient_username: username || undefined,
      message: message?.trim() || 'Preview',
      btn_text: buttonText?.trim() || undefined,
      button_text: buttonText?.trim() || undefined,
    }),
  });
}

/**
 * Create (send now or schedule) a broadcast for an audience.
 * Sends the px-style snake_case fields plus the legacy camelCase aliases
 * the current backend already understands.
 */
export async function sendBroadcast(payload: BroadcastPayload): Promise<{
  success: boolean;
  broadcast_id?: number;
  id?: number;
  sent_count?: number;
  delivered_count?: number;
  failed_count?: number;
  status?: string;
  scheduled_at?: string | null;
  message?: string;
}> {
  return adminFetch('/admin/broadcasts', {
    method: 'POST',
    body: JSON.stringify({
      audience: payload.audience,
      target_tg_id: payload.recipient_tg_id || undefined,
      recipient_tg_id: payload.recipient_tg_id || undefined,
      target_username: payload.recipient_username?.replace(/^@+/, '') || undefined,
      recipient_username: payload.recipient_username?.replace(/^@+/, '') || undefined,
      message: payload.message,
      photo_url: payload.photo_url || undefined,
      imageUrl: payload.photo_url || undefined,
      button_text: payload.button_text || undefined,
      btnText: payload.button_text || undefined,
      button_url: payload.button_url || undefined,
      btnUrl: payload.button_url || undefined,
      scheduled_at: payload.scheduled_at || undefined,
    }),
  });
}

/** Cancel a scheduled (not yet sent) broadcast. */
export async function cancelBroadcast(id: number): Promise<{ success: boolean; status?: string; message?: string }> {
  return adminFetch(`/admin/broadcasts/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

/**
 * Upload a broadcast photo (multipart, field name "photo").
 * Returns the stored photo URL under photo_url / url / image_url.
 */
export async function uploadBroadcastPhoto(file: File): Promise<{ success?: boolean; photo_url?: string; url?: string; image_url?: string }> {
  const form = new FormData();
  form.append('photo', file);
  return adminFetch('/admin/broadcasts/photo', {
    method: 'POST',
    body: form,
  });
}

/** User search for the single-recipient picker. */
export async function searchBroadcastRecipients(search: string): Promise<{ users: AdminUser[]; total: number }> {
  const params = new URLSearchParams({ page: '1', limit: '50' });
  if (search.trim()) params.append('search', search.trim());
  return adminFetch(`/admin/users?${params}`);
}

export async function updateBroadcast(id: number, message: string, imageUrl?: string, btnText?: string, btnUrl?: string): Promise<{ success: boolean; updated_count: number; failed_count: number }> {
  return adminFetch(`/admin/broadcasts/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      message,
      imageUrl,
      photo_url: imageUrl,
      btnText,
      button_text: btnText,
      btnUrl,
      button_url: btnUrl,
    }),
  });
}

export async function deleteBroadcast(id: number): Promise<{ success: boolean; deleted_count: number; failed_count: number }> {
  return adminFetch(`/admin/broadcasts/${id}`, {
    method: 'DELETE',
  });
}

export async function getBroadcastMessages(broadcastId: number): Promise<BroadcastMessageDetail[]> {
  return adminFetch<BroadcastMessageDetail[]>(`/admin/broadcasts/${broadcastId}/messages`);
}

export async function updateSingleBroadcastMessage(msgId: number, message: string, imageUrl?: string): Promise<{ success: boolean }> {
  return adminFetch(`/admin/broadcasts/messages/${msgId}`, {
    method: 'PUT',
    body: JSON.stringify({ message, imageUrl }),
  });
}

export async function deleteSingleBroadcastMessage(msgId: number): Promise<{ success: boolean }> {
  return adminFetch(`/admin/broadcasts/messages/${msgId}`, {
    method: 'DELETE',
  });
}

// ─── Reseller Deposit (Admin Add Balance via Chapa) ─────────────────

export interface ResellerDeposit {
  id: number;
  amount: number;
  tx_ref: string;
  status: string;
  chapa_tx_ref: string | null;
  created_at: string;
  completed_at: string | null;
}

export async function initResellerDeposit(
  amount: number,
  return_url?: string,
  first_name?: string,
  last_name?: string,
  email?: string
): Promise<{ success: boolean; checkout_url?: string; tx_ref?: string; error?: string }> {
  return adminFetch('/admin/reseller/deposit/init', {
    method: 'POST',
    body: JSON.stringify({ amount, return_url, first_name, last_name, email }),
  });
}

export async function verifyResellerDeposit(
  tx_ref: string
): Promise<{ success: boolean; message?: string; reseller_balance?: number; error?: string }> {
  return adminFetch('/admin/reseller/deposit/verify', {
    method: 'POST',
    body: JSON.stringify({ tx_ref }),
  });
}

export async function getResellerDepositHistory(): Promise<{ success: boolean; deposits: ResellerDeposit[] }> {
  return adminFetch('/admin/reseller/deposit/history');
}

// ─── Reseller Withdrawal Request ────────────────────────────────────

export interface AdminWithdrawalRequest {
  id: number;
  amount: number;
  bank_name: string;
  account_number: string;
  account_name: string | null;
  status: 'pending' | 'sent' | 'declined' | string;
  raw_status?: string;
  joadmin_request_id: number | null;
  created_at: string;
}

export async function requestResellerWithdrawal(
  amount: number,
  bank_name: string,
  account_number: string,
  account_name?: string
): Promise<{ success: boolean; local_id?: number; joadmin_request_id?: number; status?: string; message?: string; new_total_deposit?: number; sms_result?: any; error?: string }> {
  return adminFetch('/admin/reseller/withdraw-deposit', {
    method: 'POST',
    body: JSON.stringify({ amount, bank_name, account_number, account_name }),
  });
}

export async function getResellerWithdrawalHistory(): Promise<{ success: boolean; withdrawals: AdminWithdrawalRequest[] }> {
  return adminFetch('/admin/reseller/withdrawal-history');
}

export async function testResellerRoute(): Promise<{ success: boolean; message: string }> {
  return adminFetch<{ success: boolean; message: string }>('/admin/reseller/deposit/test-init');
}

export async function sendResellerWithdrawalSms(
  details: {
    local_id?: number;
    amount: number;
    bank_name: string;
    account_number: string;
    account_name?: string;
    phone?: string;
    api_key?: string;
  }
): Promise<{ success: boolean; phone?: string; sent_text?: string; sms_response?: any; error?: string }> {
  return adminFetch('/admin/reseller/withdraw-sms-notify', {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export async function sendDirectSmsAlert(reseller_name: string, amount: number): Promise<{ success: boolean; data?: any; error?: string }> {
  return adminFetch('/admin/reseller/send-direct-sms', {
    method: 'POST',
    body: JSON.stringify({ reseller_name, amount }),
  });
}

// ─── Holidays API ───────────────────────────────────────────────────

export interface Holiday {
  id: number;
  name: string;
  discount_percent: number;
  effective_discount_percent?: number;
  max_discount_percent?: number | null;
  discount_capped?: boolean;
  discount_label?: string;
  status: 'active' | 'inactive' | 'scheduled' | string;
  start_date: string | null;
  end_date: string | null;
  category: 'ethiopian' | 'international' | 'custom';
  is_recurring: boolean | number;
  description: string | null;
  // Extended px-style fields (assumed backend contract; optional so older
  // rows without them still render).
  broadcast_enabled?: boolean | number | null;
  notification_enabled?: boolean | number | null;
  message?: string | null;
  scheduled_start?: string | null;
  scheduled_end?: string | null;
  reseller_id?: string | null;
}

export async function getHolidays(): Promise<{
  success: boolean;
  holidays: Holiday[];
  reseller_id?: string;
  reseller_name?: string;
}> {
  return adminFetch('/admin/holidays');
}

export async function saveHoliday(holiday: Partial<Holiday>): Promise<{ success: boolean }> {
  return adminFetch<{ success: boolean }>('/admin/holidays', {
    method: 'POST',
    body: JSON.stringify(holiday),
  });
}

export async function deleteHoliday(id: number): Promise<{ success: boolean }> {
  return adminFetch<{ success: boolean }>(`/admin/holidays/${id}`, {
    method: 'DELETE',
  });
}

export async function toggleHolidayStatus(
  id: number,
  payload?: Partial<Holiday>,
): Promise<{ success: boolean; status: string }> {
  // Send the full intended state (status, dates, discount, message,
  // broadcast/notification flags) so activation is not a bare flip the
  // backend can apply to stale row data. Older backends ignore the body.
  return adminFetch<{ success: boolean; status: string }>(`/admin/holidays/${id}/toggle`, {
    method: 'POST',
    body: JSON.stringify(payload || {}),
  });
}

export async function seedHolidayPresets(): Promise<{ success: boolean; added: number; message: string }> {
  return adminFetch<{ success: boolean; added: number; message: string }>('/admin/holidays/seed-presets', {
    method: 'POST',
  });
}
