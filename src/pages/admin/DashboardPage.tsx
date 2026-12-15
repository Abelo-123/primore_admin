import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getDashboardStats, getFinanceStats, getResellerStatus, getSettings, getWithdrawals, getResellerWithdrawalHistory,
  type AdminWithdrawal, type AdminWithdrawalRequest, type DashboardStats, type FinanceStats, type ResellerStatus,
} from '../../adminApi';
import { useAdmin } from '../../AdminApp';
import { ExpandableLink } from './OrdersPage';
import { applyBrandTheme } from '../../brandTheme';
import { RESELLER_ID, RESELLER_NAME, serverResellerMismatch } from '../../reseller';

const fmtNum = (v: number | undefined | null) =>
  v === undefined || v === null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString();
const fmtETB = (v: number | undefined | null) =>
  v === undefined || v === null || !Number.isFinite(Number(v))
    ? '—'
    : `${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
const fmtPct = (v: string | number | undefined | null) =>
  v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? '—' : `${Number(v).toFixed(2)}%`;
const fmtDate = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

interface DashData {
  stats: DashboardStats | null;
  finance: FinanceStats | null;
  reseller: ResellerStatus | null;
  withdrawals: AdminWithdrawal[] | null;
  resellerWithdrawals: AdminWithdrawalRequest[] | null;
  profitPercent: string | undefined;
  discountPercent: string | undefined;
  effectiveDiscountPercent: string | number | undefined;
  manualDiscountPercent: string | number | undefined;
  serverResellerId: string | undefined;
}

export function DashboardPage() {
  const [data, setData] = useState<DashData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const { navigate } = useAdmin();

  const load = useCallback(async () => {
    setLoading(true);
    const [stats, finance, reseller, withdrawals, settings, resellerWithdrawals] = await Promise.allSettled([
      getDashboardStats(), getFinanceStats(), getResellerStatus(), getWithdrawals(), getSettings(), getResellerWithdrawalHistory(),
    ]);
    const failed: string[] = [];
    const pick = <T,>(r: PromiseSettledResult<T>, label: string): T | null => {
      if (r.status === 'fulfilled') return r.value;
      failed.push(label);
      return null;
    };
    const s = pick(settings, 'settings');
    // Dashboard accent/theme follows this reseller's saved brand colors.
    if (s) applyBrandTheme(s.brand_primary_color, s.brand_secondary_color);
    setData({
      stats: pick(stats, 'dashboard totals'),
      finance: pick(finance, 'finance stats'),
      reseller: pick(reseller, 'reseller balance'),
      withdrawals: pick(withdrawals, 'withdrawals')?.withdrawals ?? null,
      resellerWithdrawals: pick(resellerWithdrawals, 'reseller withdrawals')?.withdrawals ?? null,
      profitPercent: s?.profit_percent,
      discountPercent: s?.discount_percent,
      effectiveDiscountPercent: s?.effective_discount_percent,
      manualDiscountPercent: s?.manual_discount_percent,
      serverResellerId: s?.reseller_id,
    });
    setErrors(failed);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const normalizeStatus = (status: unknown) => {
    const v = String(status || '').trim().toLowerCase().replace(/[ -]/g, '_');
    if (['pending', 'requested', 'waiting', 'processing', 'in_progress', 'new'].includes(v)) return 'pending';
    if (['sent', 'paid', 'done', 'completed', 'complete', 'success', 'successful', 'approved'].includes(v)) return 'sent';
    if (['declined', 'rejected', 'failed', 'cancelled', 'canceled', 'refunded'].includes(v)) return 'declined';
    return v;
  };
  const pendingCustomerWithdrawals = useMemo(
    () => data?.withdrawals?.filter(w => normalizeStatus(w.status) === 'pending') ?? null,
    [data],
  );
  const pendingResellerWithdrawals = useMemo(
    () => data?.resellerWithdrawals?.filter(w => normalizeStatus(w.status) === 'pending') ?? null,
    [data],
  );
  const pendingWithdrawals = pendingCustomerWithdrawals || pendingResellerWithdrawals
    ? [...(pendingCustomerWithdrawals || []), ...(pendingResellerWithdrawals || [])]
    : null;
  const pendingTotal = pendingWithdrawals?.reduce((sum, w) => sum + Number(w.amount || 0), 0);

  // Order status mix from the recent orders the API returned (labelled as such).
  const statusMix = useMemo(() => {
    const orders = data?.stats?.recentOrders ?? [];
    const counts = new Map<string, number>();
    for (const o of orders) counts.set(o.status, (counts.get(o.status) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);

  if (loading && !data) {
    return (
      <div className="db">
        <div className="db-hero db-skeleton" />
        <div className="db-stats">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="db-card db-skeleton" />)}</div>
        <div className="loading-center"><div className="spinner" /></div>
      </div>
    );
  }
  if (!data || (!data.stats && !data.finance && !data.reseller)) {
    return (
      <div className="settings-card" style={{ maxWidth: 520 }}>
        <h3 className="settings-card__title">Dashboard</h3>
        <p style={{ color: '#f87171', fontSize: 13, marginBottom: 14 }}>
          Failed to load dashboard data{errors.length ? ` (${errors.join(', ')})` : ''}.
        </p>
        <button type="button" className="btn btn--primary" onClick={load}>Retry</button>
      </div>
    );
  }

  const { stats, finance, reseller } = data;
  const balance = reseller?.reseller_balance;
  const revenue = finance?.totalRevenue ?? stats?.totalRevenue;
  const profit = data.profitPercent ?? reseller?.profit_percent;
  const discount = data.discountPercent ?? reseller?.discount_percent;
  const effectiveDiscount = data.effectiveDiscountPercent ?? reseller?.effective_discount_percent ?? discount;

  const cards: { label: string; value: string; sub: string; icon: string; page?: string }[] = [
    { label: 'Total users', value: fmtNum(stats?.totalUsers), sub: 'Registered accounts', icon: '👥', page: 'users' },
    { label: 'Total orders', value: fmtNum(stats?.totalOrders), sub: 'All time orders', icon: '📦', page: 'orders' },
    { label: 'Total deposits', value: fmtNum(stats?.totalDeposits), sub: 'Completed deposits', icon: '💰', page: 'deposits' },
    { label: 'Revenue', value: fmtETB(revenue), sub: 'Total deposited amount', icon: '📈', page: 'finance' },
    { label: 'Reseller balance', value: fmtETB(balance), sub: `Balance with ${RESELLER_NAME}`, icon: '🏦', page: 'finance' },
    { label: 'Profit %', value: fmtPct(profit), sub: 'Added to your cost', icon: '％', page: 'settings' },
    { label: 'Discount %', value: fmtPct(effectiveDiscount), sub: Number(discount) !== Number(effectiveDiscount) ? `Requested ${fmtPct(discount)}, capped at cost` : 'Real off customer price, capped at cost', icon: '🏷️', page: 'settings' },
    {
      label: 'Pending withdrawals',
      value: pendingWithdrawals ? fmtNum(pendingWithdrawals.length) : fmtETB(finance?.pendingWithdrawals),
      sub: pendingWithdrawals ? `${fmtETB(pendingTotal)} waiting to pay` : 'Amount waiting to pay',
      icon: '💸', page: 'withdrawals',
    },
  ];

  const periods = finance ? [
    { label: 'Today', revenue: finance.todayRevenue, withdrawals: finance.todayWithdrawals },
    { label: 'This week', revenue: finance.weeklyRevenue, withdrawals: finance.weeklyWithdrawals },
    { label: 'This month', revenue: finance.monthlyRevenue, withdrawals: finance.monthlyWithdrawals },
  ] : [];
  const periodMax = Math.max(1, ...periods.flatMap(p => [Number(p.revenue) || 0, Number(p.withdrawals) || 0]));
  const statusTotal = statusMix.reduce((s, [, n]) => s + n, 0);

  const mismatch = serverResellerMismatch(data.serverResellerId);
  return (
    <div className="db">
      {mismatch && (
        <div className="cz-warning">
          Backend reports reseller scope “{mismatch}” but this admin build is “{RESELLER_ID}”.
          The backend scope is authoritative for writes; align VITE_RESELLER_ID with the
          backend RESELLER_ID before publishing customization or changing settings.
        </div>
      )}
      {errors.length > 0 && (
        <div className="cz-warning">
          Some data could not load ({errors.join(', ')}). Those cards show — instead of a guessed number.
          <button type="button" className="btn btn--secondary btn--sm" style={{ marginLeft: 10 }} onClick={load}>Retry</button>
        </div>
      )}

      {/* Hero: money only, like px. No action buttons here;
          Customization / Broadcast / Withdrawals live in Quick actions below and the sidebar. */}
      <section className="db-hero">
        <div className="db-hero__main">
          <div className="db-hero__eyebrow">{RESELLER_NAME} · reseller {RESELLER_ID} · Money</div>
          <h2 className="db-hero__title">Revenue {fmtETB(revenue)}</h2>
          <p className="db-hero__sub">
            Today {fmtETB(finance?.todayRevenue)} · This week {fmtETB(finance?.weeklyRevenue)} ·{' '}
            This month {fmtETB(finance?.monthlyRevenue)}
            {finance && Number.isFinite(Number(finance.revenueGrowth))
              ? ` · growth ${fmtPct(finance.revenueGrowth)}` : ''}
          </p>
          <p className="db-hero__sub">
            {fmtNum(finance?.totalPayingUsers)} paying users · {fmtNum(stats?.totalDeposits)} deposits ·{' '}
            Provider costs {fmtETB(finance?.providerCosts)} · Total withdrawn {fmtETB(finance?.totalWithdrawn)}
          </p>
        </div>
        <div className="db-hero__money">
          <div className="db-hero__balance">
            <span>Reseller balance</span>
            <b>{fmtETB(balance)}</b>
            <small>Withdrawable {fmtETB(finance?.withdrawableBalance)}</small>
          </div>
          <div className="db-hero__balance">
            <span>Total deposit</span>
            <b>{fmtETB(reseller?.total_deposit)}</b>
            <small>Customer deposits received</small>
          </div>
          <div className="db-hero__balance">
            <span>Pending withdrawals</span>
            <b>{pendingWithdrawals ? fmtETB(pendingTotal) : fmtETB(finance?.pendingWithdrawals)}</b>
            <small>{pendingWithdrawals ? `${fmtNum(pendingWithdrawals.length)} waiting to pay` : 'Waiting to pay'}</small>
          </div>
          <div className="db-hero__balance">
            <span>Profit / Discount</span>
            <b>{fmtPct(profit)} / {fmtPct(effectiveDiscount)}</b>
            <small>Real off customer price, capped at cost</small>
          </div>
        </div>
      </section>

      {/* Stat cards */}
      <section className="db-stats">
        {cards.map(card => (
          <button key={card.label} type="button" className="db-card"
            onClick={() => card.page && navigate(card.page)}>
            <span className="db-card__top">
              <span className="db-card__label">{card.label}</span>
              <span className="db-card__icon">{card.icon}</span>
            </span>
            <span className="db-card__value">{card.value}</span>
            <span className="db-card__sub">{card.sub}</span>
          </button>
        ))}
      </section>

      {/* Charts + quick actions */}
      <section className="db-row">
        <div className="db-panel">
          <div className="db-panel__head">
            <h3>Revenue vs withdrawals</h3>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => navigate('finance')}>Finance</button>
          </div>
          {periods.length ? (
            <>
              <div className="db-legend">
                <span><i className="db-dot db-dot--primary" /> Revenue</span>
                <span><i className="db-dot db-dot--secondary" /> Withdrawals</span>
              </div>
              {periods.map(p => (
                <div key={p.label} className="db-bars">
                  <div className="db-bars__label">{p.label}</div>
                  <div className="db-bars__track">
                    <div className="db-bar db-bar--primary" style={{ width: `${Math.max(1.5, (Number(p.revenue) || 0) / periodMax * 100)}%` }} />
                    <span>{fmtETB(p.revenue)}</span>
                  </div>
                  <div className="db-bars__track">
                    <div className="db-bar db-bar--secondary" style={{ width: `${Math.max(1.5, (Number(p.withdrawals) || 0) / periodMax * 100)}%` }} />
                    <span>{fmtETB(p.withdrawals)}</span>
                  </div>
                </div>
              ))}
              <p className="db-note">
                Provider costs {fmtETB(finance?.providerCosts)} · Total withdrawn {fmtETB(finance?.totalWithdrawn)}
                {' '}({fmtNum(finance?.totalWithdrawalsCount)} withdrawals)
              </p>
            </>
          ) : <p className="db-note">Finance stats unavailable.</p>}
        </div>

        <div className="db-panel">
          <div className="db-panel__head">
            <h3>Recent order status</h3>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => navigate('orders')}>Orders</button>
          </div>
          {statusTotal ? (
            <>
              <div className="db-stackbar" role="img" aria-label="Recent order status mix">
                {statusMix.map(([status, n], i) => (
                  <span key={status} className={`db-stackbar__seg db-stackbar__seg--${i % 4}`}
                    style={{ width: `${n / statusTotal * 100}%` }} title={`${status}: ${n}`} />
                ))}
              </div>
              {statusMix.map(([status, n], i) => (
                <div key={status} className="db-statusrow">
                  <span><i className={`db-dot db-stackbar__seg--${i % 4}`} /> <StatusBadge status={status} /></span>
                  <b>{n} <small>({Math.round(n / statusTotal * 100)}%)</small></b>
                </div>
              ))}
              <p className="db-note">Based on the {statusTotal} recent orders returned by the API.</p>
            </>
          ) : <p className="db-note">No recent orders yet.</p>}
        </div>

        <div className="db-panel">
          <div className="db-panel__head"><h3>Quick actions</h3></div>
          <div className="db-actions">
            {[
              ['🎨', 'Customization', 'customization'],
              ['👥', 'Users', 'users'],
              ['📦', 'Orders', 'orders'],
              ['💰', 'Deposits', 'deposits'],
              ['💸', 'Withdrawals', 'withdrawals'],
              ['📢', 'Broadcasting', 'broadcast'],
              ['🎉', 'Holidays', 'holidays'],
              ['⚡', 'Services', 'services'],
              ['⚙️', 'Settings', 'settings'],
            ].map(([icon, label, page]) => (
              <button key={page} type="button" className="db-action" onClick={() => navigate(page)}>
                <span>{icon}</span>{label}
              </button>
            ))}
          </div>
          {pendingWithdrawals && pendingWithdrawals.length > 0 && (
            <>
              <h4 className="db-subhead">Pending withdrawals to pay</h4>
              {pendingWithdrawals.slice(0, 4).map((w: any) => (
                <button key={`${w.user_id ? 'customer' : 'reseller'}-${w.id}`} type="button" className="db-pending" onClick={() => navigate('withdrawals')}>
                  <span>{w.full_name || w.account_name || w.first_name || w.user_id || 'Reseller withdrawal'}<small>{w.bank_name} · {fmtDate(w.created_at)}</small></span>
                  <b>{fmtETB(w.amount)}</b>
                </button>
              ))}
            </>
          )}
        </div>
      </section>

      {/* Recent tables */}
      <section className="db-row db-row--tables">
        <div className="db-panel db-panel--table">
          <div className="db-panel__head">
            <h3>Recent orders</h3>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => navigate('orders')}>View all</button>
          </div>
          <div className="db-tablewrap">
            <table className="data-table db-table">
              <thead><tr><th>ID</th><th>User</th><th>Service</th><th>Link</th><th>Qty</th><th>Cost</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {!stats?.recentOrders.length ? (
                  <tr><td colSpan={8} className="data-table-empty">No orders yet</td></tr>
                ) : stats.recentOrders.map(o => (
                  <tr key={o.id}>
                    <td title={`Local DB ID: #${o.id}`} style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                      #{o.provider_order_id || (o as any).api_order_id || o.id}
                    </td>
                    <td>
                      <button type="button" className="db-user"
                        onClick={() => navigate('users', { search: o.user_id, highlightUserId: o.user_id })}>
                        <span className="user-avatar">{(o.first_name || o.user_id)?.[0]?.toUpperCase() || '?'}</span>
                        <span>{o.first_name || o.user_id}{o.username && <small>@{o.username}</small>}</span>
                      </button>
                    </td>
                    <td>{o.service_id}</td>
                    <td><ExpandableLink url={o.target_link || (o as any).link || ''} /></td>
                    <td>{fmtNum(o.quantity)}</td>
                    <td>{fmtETB(Number(o.cost ?? (o as any).charge ?? 0))}</td>
                    <td><StatusBadge status={o.status} /></td>
                    <td className="db-muted">{fmtDate(o.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="db-panel db-panel--table">
          <div className="db-panel__head">
            <h3>Recent deposits</h3>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => navigate('deposits')}>View all</button>
          </div>
          <div className="db-tablewrap">
            <table className="data-table db-table">
              <thead><tr><th>ID</th><th>User</th><th>Amount</th><th>Reference</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {!stats?.recentDeposits.length ? (
                  <tr><td colSpan={6} className="data-table-empty">No deposits yet</td></tr>
                ) : stats.recentDeposits.map(d => (
                  <tr key={d.id}>
                    <td>#{d.id}</td>
                    <td>
                      <button type="button" className="db-user"
                        onClick={() => navigate('users', { search: d.user_id, highlightUserId: d.user_id })}>
                        <span className="user-avatar">{(d.first_name || d.user_id)?.[0]?.toUpperCase() || '?'}</span>
                        <span>{d.first_name || d.user_id}{d.username && <small>@{d.username}</small>}</span>
                      </button>
                    </td>
                    <td style={{ fontWeight: 700 }}>{fmtETB(d.amount)}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: 11 }}>{d.tx_ref}</td>
                    <td><StatusBadge status={d.status} /></td>
                    <td className="db-muted">{fmtDate(d.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    ['completed', 'success'].includes(status) ? 'badge--success' :
    ['pending', 'processing'].includes(status) ? 'badge--warning' :
    ['cancelled', 'failed', 'expired'].includes(status) ? 'badge--error' :
    status === 'in_progress' ? 'badge--info' :
    'badge--default';
  return <span className={`badge ${cls}`}>{status}</span>;
}

export { StatusBadge };
