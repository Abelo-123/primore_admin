import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getBroadcasts,
  previewBroadcast,
  sendBroadcast,
  cancelBroadcast,
  uploadBroadcastPhoto,
  searchBroadcastRecipients,
  updateBroadcast,
  deleteBroadcast,
  getBroadcastMessages,
  updateSingleBroadcastMessage,
  deleteSingleBroadcastMessage,
  type AdminBroadcast,
  type AdminUser,
  type BroadcastAudience,
  type BroadcastMessageDetail,
  type BroadcastPreview,
} from '../../adminApi';
import { useAdmin } from '../../AdminApp';
import {
  BackendUnavailable,
  ConfirmModal,
  ResellerHeader,
  errorText,
  isBackendUnavailable,
  maskTgId,
  maskUsername,
  sanitizeBroadcastHtml,
} from './pxShared';

const AUDIENCES: Array<{ id: BroadcastAudience; label: string; hint: string; icon: string }> = [
  { id: 'all', label: 'All users', hint: 'Everyone registered', icon: '👥' },
  { id: 'paying', label: 'Paying users', hint: 'Users who have paid/deposited', icon: '💳' },
  { id: 'new', label: 'New users', hint: 'Recently registered users', icon: '✨' },
  { id: 'single', label: 'Single person', hint: 'Pick one recipient', icon: '👤' },
];

function audienceLabel(b: AdminBroadcast): string {
  const a = String(b.audience || '').toLowerCase();
  if (a === 'all') return 'All users';
  if (a === 'paying') return 'Paying users';
  if (a === 'new') return 'New users';
  if (a === 'single') return b.recipient_tg_id ? `Single · ${maskTgId(b.recipient_tg_id)}` : 'Single person';
  return 'All users';
}

function broadcastStatus(b: AdminBroadcast): string {
  const s = String(b.status || '').toLowerCase();
  if (s) return s;
  if (b.scheduled_at && new Date(b.scheduled_at).getTime() > Date.now()) return 'scheduled';
  return 'sent';
}

function isScheduled(b: AdminBroadcast): boolean {
  return broadcastStatus(b) === 'scheduled';
}

function photoOf(b: AdminBroadcast): string {
  return b.photo_url || b.image_url || '';
}
function btnTextOf(b: AdminBroadcast): string {
  return b.button_text || b.btn_text || '';
}
function btnUrlOf(b: AdminBroadcast): string {
  return b.button_url || b.btn_url || '';
}
function deliveredOf(b: AdminBroadcast): number {
  return Number(b.delivered_count ?? b.sent_count ?? 0);
}

function validHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Button is optional, but text and URL must be both set or both empty. */
function buttonError(text: string, url: string): string {
  const t = text.trim();
  const u = url.trim();
  if (!t && !u) return '';
  if (t && !u) return 'Button URL is required when button text is set. Fill both, or clear both.';
  if (!t && u) return 'Button text is required when a button URL is set. Fill both, or clear both.';
  if (!validHttpUrl(u)) return 'Button URL must start with http:// or https://';
  return '';
}


const BROADCAST_VARIABLES = [
  { token: '{name}', label: 'Name' },
  { token: '{first_name}', label: 'First name' },
  { token: '{username}', label: 'Username' },
  { token: '{balance}', label: 'Balance' },
] as const;

function renderBroadcastVariables(
  text: string,
  person: { first_name?: string | null; last_name?: string | null; username?: string | null; balance?: number | null },
): string {
  const first = String(person.first_name || '').trim();
  const last = String(person.last_name || '').trim();
  const username = String(person.username || '').trim().replace(/^@+/, '');
  const full = `${first} ${last}`.trim() || username || 'friend';
  const values: Record<string, string> = {
    name: full,
    first_name: first || full,
    last_name: last,
    username: username ? `@${username}` : '',
    balance: `${Number(person.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`,
  };
  return String(text || '').replace(/\{(name|first_name|last_name|username|balance)\}/g,
    (_match, key: string) => values[key] ?? _match);
}

export function BroadcastPage() {
  const { showToast } = useAdmin();
  const [broadcasts, setBroadcasts] = useState<AdminBroadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [backendDown, setBackendDown] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // Compose state (no hardcoded button text/URL defaults)
  const [audience, setAudience] = useState<BroadcastAudience>('all');
  const [message, setMessage] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoFileName, setPhotoFileName] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoUploadError, setPhotoUploadError] = useState('');
  const [btnText, setBtnText] = useState('');
  const [btnUrl, setBtnUrl] = useState('');
  const [scheduleLater, setScheduleLater] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');

  // Single recipient picker
  const [recipientQuery, setRecipientQuery] = useState('');
  const [recipientResults, setRecipientResults] = useState<AdminUser[]>([]);
  const [recipientSearching, setRecipientSearching] = useState(false);
  const [recipientError, setRecipientError] = useState('');
  const [recipient, setRecipient] = useState<AdminUser | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);
  const btnTextRef = useRef<HTMLInputElement | null>(null);
  const [variableTarget, setVariableTarget] = useState<'message' | 'button'>('message');

  // Dry-run preview
  const [preview, setPreview] = useState<BroadcastPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');

  // Confirm / edit / delete / cancel / details
  const [showSendConfirm, setShowSendConfirm] = useState(false);
  const [editingBroadcast, setEditingBroadcast] = useState<AdminBroadcast | null>(null);
  const [editMessage, setEditMessage] = useState('');
  const [editPhotoUrl, setEditPhotoUrl] = useState('');
  const [editBtnText, setEditBtnText] = useState('');
  const [editBtnUrl, setEditBtnUrl] = useState('');
  const [deletingBroadcast, setDeletingBroadcast] = useState<AdminBroadcast | null>(null);
  const [cancellingBroadcast, setCancellingBroadcast] = useState<AdminBroadcast | null>(null);
  const [viewingDetails, setViewingDetails] = useState<AdminBroadcast | null>(null);
  const [recipientMessages, setRecipientMessages] = useState<BroadcastMessageDetail[]>([]);
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [editingRecipientMessage, setEditingRecipientMessage] = useState<BroadcastMessageDetail | null>(null);
  const [recipientCustomText, setRecipientCustomText] = useState('');
  const [recipientCustomImage, setRecipientCustomImage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getBroadcasts();
      const rows = Array.isArray(data)
        ? data
        : Array.isArray((data as any)?.broadcasts)
          ? (data as any).broadcasts
          : [];
      setBroadcasts(rows);
      setBackendDown(false);
      setLoadError('');
    } catch (err) {
      setBackendDown(isBackendUnavailable(err));
      setLoadError(errorText(err, 'Failed to load broadcast history'));
      setBroadcasts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Any audience/recipient change invalidates the previous dry-run.
  useEffect(() => {
    setPreview(null);
    setPreviewError('');
  }, [audience, recipient?.tg_id]);

  const searchRecipients = useCallback((query: string) => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(async () => {
      setRecipientSearching(true);
      setRecipientError('');
      try {
        const data = await searchBroadcastRecipients(query);
        setRecipientResults(Array.isArray(data?.users) ? data.users : []);
      } catch (err) {
        setRecipientResults([]);
        setRecipientError(
          isBackendUnavailable(err)
            ? 'User search unavailable: the backend did not respond.'
            : errorText(err, 'User search failed'),
        );
      } finally {
        setRecipientSearching(false);
      }
    }, 350);
  }, []);

  useEffect(() => {
    if (audience === 'single' && !recipient) searchRecipients(recipientQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audience]);

  const composeBtnError = buttonError(btnText, btnUrl);
  const editBtnError = buttonError(editBtnText, editBtnUrl);
  const scheduleError = scheduleLater
    ? !scheduledAt
      ? 'Pick a date and time, or turn scheduling off.'
      : new Date(scheduledAt).getTime() <= Date.now()
        ? 'Scheduled time must be in the future.'
        : ''
    : '';
  const composeError =
    !message.trim() && !photoUrl.trim()
      ? 'Enter a message or a photo.'
      : audience === 'single' && !recipient
        ? 'Pick the single recipient first.'
        : composeBtnError || scheduleError;

  const previewCount = preview
    ? Number(preview.count ?? preview.recipient_count ?? preview.total ?? NaN)
    : NaN;
  const previewSample = preview?.sample_recipients || preview?.sample || preview?.recipients || [];

  const previewPerson = audience === 'single' && recipient
    ? recipient
    : previewSample[0]
      ? previewSample[0]
      : { first_name: 'Abel', last_name: '', username: 'Paxyo', balance: 973.63 };
  const previewPersonLabel = audience === 'single' && recipient
    ? `${recipient.first_name || 'User'}${recipient.username ? ` (@${String(recipient.username).replace(/^@+/, '')})` : ''}`
    : previewSample[0]
      ? `${previewSample[0].first_name || 'User'} (first recipient example)`
      : 'Abel @Paxyo (example)';
  const renderedPreviewMessage = renderBroadcastVariables(message, previewPerson);
  const renderedPreviewButton = renderBroadcastVariables(btnText, previewPerson);

  function insertVariable(token: string) {
    const isButton = variableTarget === 'button';
    const el = isButton ? btnTextRef.current : messageRef.current;
    const current = isButton ? btnText : message;
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
    if (isButton) setBtnText(next); else setMessage(next);
    requestAnimationFrame(() => {
      el?.focus();
      const cursor = start + token.length;
      el?.setSelectionRange(cursor, cursor);
    });
  }

  async function handlePhotoFile(file: File | null) {
    if (!file) return;
    setPhotoFileName(file.name);
    setPhotoUploadError('');
    setUploadingPhoto(true);
    try {
      const res = await uploadBroadcastPhoto(file);
      const url = res.photo_url || res.url || res.image_url || '';
      if (!url) throw new Error('Upload finished but the backend returned no photo URL');
      setPhotoUrl(url);
      showToast('success', 'Photo uploaded');
    } catch (err) {
      setPhotoUploadError(
        isBackendUnavailable(err)
          ? 'Photo upload endpoint unavailable on the backend yet. Paste a photo URL instead.'
          : errorText(err, 'Photo upload failed'),
      );
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handlePreview() {
    if (audience === 'single' && !recipient) {
      showToast('error', 'Pick the single recipient first');
      return;
    }
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const res = await previewBroadcast(audience, recipient?.tg_id ? String(recipient.tg_id) : undefined, recipient?.username, message, btnText);
      setPreview(res);
    } catch (err) {
      setPreview(null);
      setPreviewError(
        isBackendUnavailable(err)
          ? 'Dry-run preview endpoint unavailable on the backend yet. Recipient count is unknown; nothing was sent.'
          : errorText(err, 'Dry-run preview failed'),
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleSend() {
    if (composeError) {
      showToast('error', composeError);
      return;
    }
    setActionLoading(true);
    try {
      const res = await sendBroadcast({
        audience,
        recipient_tg_id: audience === 'single' && recipient ? String(recipient.tg_id) : undefined,
        recipient_username: audience === 'single' && recipient ? String(recipient.username || '').replace(/^@+/, '') : undefined,
        message: message.trim(),
        photo_url: photoUrl.trim() || undefined,
        button_text: btnText.trim() || undefined,
        button_url: btnUrl.trim() || undefined,
        scheduled_at: scheduleLater && scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
      });
      if (scheduleLater) {
        setShowSendConfirm(false);
        showToast('success', `Broadcast scheduled for ${new Date(scheduledAt).toLocaleString()}`);
      } else {
        const delivered = Number(res.delivered_count ?? res.sent_count ?? 0);
        const failed = Number(res.failed_count ?? 0);
        if (delivered <= 0) {
          showToast('error', String((res as any).error || `Broadcast not delivered. Delivered: 0, Failed: ${failed}. Check Send History for the reason.`));
          await load();
          return;
        }
        setShowSendConfirm(false);
        showToast(failed > 0 ? 'error' : 'success',
          failed > 0
            ? `Broadcast partly delivered. Delivered: ${delivered}, Failed: ${failed}. Check Send History.`
            : `Broadcast delivered by @${String((res as any).bot_username || 'Primora444_bot')}. Delivered: ${delivered}, Failed: 0`);
      }
      setMessage('');
      setPhotoUrl('');
      setPhotoFileName('');
      setBtnText('');
      setBtnUrl('');
      setScheduleLater(false);
      setScheduledAt('');
      setPreview(null);
      await load();
    } catch (err) {
      if (isBackendUnavailable(err)) setBackendDown(true);
      showToast('error', errorText(err, 'Failed to send broadcast'));
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCancelScheduled() {
    if (!cancellingBroadcast) return;
    setActionLoading(true);
    try {
      await cancelBroadcast(cancellingBroadcast.id);
      showToast('success', 'Scheduled broadcast cancelled');
      setCancellingBroadcast(null);
      await load();
    } catch (err) {
      showToast(
        'error',
        isBackendUnavailable(err)
          ? 'Cancel endpoint unavailable on the backend yet. The broadcast is still scheduled.'
          : errorText(err, 'Failed to cancel broadcast'),
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBroadcast) return;
    if (!editMessage.trim() && !editPhotoUrl.trim()) {
      showToast('error', 'Enter a message or photo URL');
      return;
    }
    if (editBtnError) {
      showToast('error', editBtnError);
      return;
    }
    setActionLoading(true);
    try {
      const res = await updateBroadcast(
        editingBroadcast.id,
        editMessage.trim(),
        editPhotoUrl.trim() || undefined,
        editBtnText.trim() || undefined,
        editBtnUrl.trim() || undefined,
      );
      showToast('success', `Broadcast updated. Edited ${res.updated_count} messages in active chats.`);
      setEditingBroadcast(null);
      await load();
    } catch (err) {
      showToast('error', errorText(err, 'Failed to update broadcast'));
    } finally {
      setActionLoading(false);
    }
  }

  async function handleDelete() {
    if (!deletingBroadcast) return;
    setActionLoading(true);
    try {
      const res = await deleteBroadcast(deletingBroadcast.id);
      showToast('success', `Broadcast deleted. Removed ${res.deleted_count} messages from chats.`);
      setDeletingBroadcast(null);
      await load();
    } catch (err) {
      showToast('error', errorText(err, 'Failed to delete broadcast'));
    } finally {
      setActionLoading(false);
    }
  }

  async function loadRecipients(broadcastId: number) {
    setLoadingRecipients(true);
    try {
      const data = await getBroadcastMessages(broadcastId);
      setRecipientMessages(Array.isArray(data) ? data : []);
    } catch (err) {
      setRecipientMessages([]);
      showToast('error', errorText(err, 'Failed to load recipient details'));
    } finally {
      setLoadingRecipients(false);
    }
  }

  async function handleEditRecipientMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRecipientMessage) return;
    setActionLoading(true);
    try {
      await updateSingleBroadcastMessage(
        editingRecipientMessage.id,
        recipientCustomText.trim(),
        recipientCustomImage.trim() || undefined,
      );
      showToast('success', 'Message updated for that user on Telegram');
      setEditingRecipientMessage(null);
      if (viewingDetails) loadRecipients(viewingDetails.id);
    } catch (err) {
      showToast('error', errorText(err, 'Failed to update message'));
    } finally {
      setActionLoading(false);
    }
  }

  async function handleDeleteRecipientMessage(msg: BroadcastMessageDetail) {
    if (!confirm(`Delete this message for ${msg.first_name || 'this user'}? It will be removed from their Telegram chat.`)) return;
    setActionLoading(true);
    try {
      await deleteSingleBroadcastMessage(msg.id);
      showToast('success', 'Message deleted from that Telegram chat');
      if (viewingDetails) loadRecipients(viewingDetails.id);
    } catch (err) {
      showToast('error', errorText(err, 'Failed to delete message'));
    } finally {
      setActionLoading(false);
    }
  }

  const audienceSummary = audience === 'single'
    ? recipient
      ? `Single person: ${recipient.first_name || 'User'}${recipient.username ? ` (@${String(recipient.username).replace(/^@+/, '')})` : ''} · TG ${maskTgId(recipient.tg_id)}`
      : 'Single person: nobody picked yet'
    : AUDIENCES.find(a => a.id === audience)?.label || audience;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingBottom: 40 }}>
      <style>{`
        .bc-layout{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:24px;align-items:start}
        .bc-audiences{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
        .bc-two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
        .bc-table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
        .bc-table{width:100%;border-collapse:collapse;font-size:13px;min-width:760px}
        .bc-table th,.bc-table td{padding:10px 12px;text-align:left;vertical-align:top}
        .bc-table thead tr{background:rgba(255,255,255,.05);border-bottom:1px solid var(--border-color)}
        .bc-table tbody tr{border-bottom:1px solid rgba(255,255,255,.04)}
        @media (max-width:1020px){.bc-layout{grid-template-columns:1fr}.bc-preview{position:static!important}}
        @media (max-width:640px){.bc-audiences{grid-template-columns:1fr 1fr}.bc-two{grid-template-columns:1fr}}
      `}</style>

      <ResellerHeader title="Broadcasting" subtitle="Telegram broadcast to your users" />

      {backendDown && (
        <BackendUnavailable
          title="Broadcast backend unavailable"
          detail={`Could not load broadcast history (${loadError || 'no response'}). Composing is possible, but preview, sending and scheduling need the backend.`}
          onRetry={load}
          retrying={loading}
        />
      )}
      {!backendDown && loadError && (
        <BackendUnavailable title="Could not load broadcasts" detail={loadError} onRetry={load} retrying={loading} />
      )}

      <div className="bc-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          {/* Compose */}
          <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: 24 }}>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 16px' }}>📢 Create Broadcast</h2>

            <div className="form-group" style={{ marginBottom: 16 }}>
              <label className="form-label">Audience</label>
              <div className="bc-audiences" role="radiogroup" aria-label="Broadcast audience">
                {AUDIENCES.map(a => {
                  const selected = audience === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setAudience(a.id)}
                      style={{
                        textAlign: 'left', cursor: 'pointer', borderRadius: 12, padding: '12px 14px',
                        background: selected ? 'var(--accent-glow)' : 'rgba(255,255,255,0.03)',
                        border: `1px solid ${selected ? 'var(--brand-primary)' : 'rgba(255,255,255,0.1)'}`,
                        color: 'var(--text-primary)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{a.icon} {a.label}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>{a.hint}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {audience === 'single' && (
              <div className="form-group" style={{ marginBottom: 16 }}>
                <label className="form-label">Recipient</label>
                {recipient ? (
                  <div style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                    background: 'var(--accent-glow-soft)', border: '1px solid var(--border-active)',
                    borderRadius: 10, padding: '10px 14px',
                  }}>
                    <span style={{ fontSize: 14 }}>
                      <strong>{recipient.first_name || 'User'}</strong>
                      {recipient.username ? ` @${recipient.username}` : ''}
                      <span style={{ color: 'var(--text-muted)' }}> · TG {String(recipient.tg_id)}</span>
                    </span>
                    <button type="button" className="btn btn--secondary btn--sm" onClick={() => setRecipient(null)}>
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      type="search"
                      className="form-input"
                      placeholder="Search by name, @username or Telegram ID…"
                      value={recipientQuery}
                      onChange={e => { setRecipientQuery(e.target.value); searchRecipients(e.target.value); }}
                      style={{ width: '100%', boxSizing: 'border-box' }}
                      aria-label="Search recipient"
                    />
                    {recipientSearching && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>Searching users…</div>
                    )}
                    {recipientError && (
                      <div style={{ fontSize: 12, color: '#f87171', marginTop: 8 }}>{recipientError}</div>
                    )}
                    {!recipientSearching && recipientResults.length > 0 && (
                      <div style={{
                        marginTop: 8, border: '1px solid var(--border-color)', borderRadius: 10,
                        maxHeight: 240, overflowY: 'auto', background: 'rgba(0,0,0,0.25)',
                      }}>
                        {recipientResults.map(u => (
                          <button
                            key={String(u.tg_id)}
                            type="button"
                            onClick={() => setRecipient(u)}
                            style={{
                              display: 'flex', justifyContent: 'space-between', gap: 10, width: '100%',
                              textAlign: 'left', background: 'transparent', border: 'none', cursor: 'pointer',
                              padding: '10px 14px', color: 'var(--text-primary)', fontSize: 13,
                              borderBottom: '1px solid rgba(255,255,255,0.04)',
                            }}
                          >
                            <span>
                              <strong>{u.first_name || 'User'}</strong>
                              {u.username ? <span style={{ color: 'var(--text-muted)' }}> @{u.username}</span> : null}
                            </span>
                            <span style={{ fontFamily: 'monospace', color: 'var(--text-muted)' }}>{String(u.tg_id)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {!recipientSearching && !recipientError && recipientResults.length === 0 && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
                        No users found for this search.
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="form-group" style={{ marginBottom: 16 }}>
              <label className="form-label">Message</label>
              <textarea
                ref={messageRef}
                className="form-input"
                rows={4}
                placeholder="Type the message… HTML like <b>bold</b> and <i>italic</i> is supported. Tap a variable below to mention each person by name."
                value={message}
                onFocus={() => setVariableTarget('message')}
                onChange={e => setMessage(e.target.value)}
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>
                  Mention each person:
                </span>
                {BROADCAST_VARIABLES.map(v => (
                  <button
                    key={v.token}
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => insertVariable(v.token)}
                    title={`Insert ${v.token} into the ${variableTarget === 'button' ? 'button text' : 'message'}`}
                  >
                    {v.label} {v.token}
                  </button>
                ))}
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Inserts into {variableTarget === 'button' ? 'button text' : 'message'} at the cursor. Each recipient gets their own value.
                </span>
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 16 }}>
              <label className="form-label">Photo (optional) — upload or paste URL</label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <label className="btn btn--secondary btn--sm" style={{ cursor: uploadingPhoto ? 'wait' : 'pointer' }}>
                  {uploadingPhoto ? 'Uploading…' : '⬆ Upload photo'}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    disabled={uploadingPhoto}
                    onChange={e => { handlePhotoFile(e.target.files?.[0] || null); e.target.value = ''; }}
                  />
                </label>
                {photoFileName && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{photoFileName}</span>}
                {photoUrl && (
                  <button
                    type="button" className="btn btn--secondary btn--sm"
                    onClick={() => { setPhotoUrl(''); setPhotoFileName(''); }}
                  >
                    Remove photo
                  </button>
                )}
              </div>
              <input
                type="url"
                className="form-input"
                placeholder="https://example.com/image.jpg"
                value={photoUrl}
                onChange={e => setPhotoUrl(e.target.value)}
                style={{ width: '100%', boxSizing: 'border-box', marginTop: 10 }}
                aria-label="Photo URL"
              />
              {photoUploadError && (
                <div style={{ fontSize: 12, color: '#f87171', marginTop: 8 }}>{photoUploadError}</div>
              )}
              {photoUrl.trim() && (
                <img
                  src={photoUrl.trim()}
                  alt="Broadcast photo preview"
                  style={{ marginTop: 10, maxWidth: 220, maxHeight: 160, objectFit: 'cover', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)' }}
                  onError={e => { (e.target as HTMLElement).style.display = 'none'; }}
                />
              )}
            </div>

            <div className="bc-two" style={{ marginBottom: 6 }}>
              <div className="form-group">
                <label className="form-label">Button text (optional)</label>
                <input
                  ref={btnTextRef}
                  type="text" className="form-input" placeholder="e.g. Open App, {first_name}"
                  value={btnText} onFocus={() => setVariableTarget('button')}
                  onChange={e => setBtnText(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Button URL (optional)</label>
                <input
                  type="url" className="form-input" placeholder="https://…"
                  value={btnUrl} onChange={e => setBtnUrl(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
            </div>
            <div style={{ fontSize: 12, color: composeBtnError ? '#f87171' : 'var(--text-muted)', marginBottom: 16 }}>
              {composeBtnError || 'Button is shown only when both text and URL are filled.'}
            </div>

            <div className="form-group" style={{ marginBottom: 16 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                <span className="toggle">
                  <input type="checkbox" checked={scheduleLater} onChange={e => setScheduleLater(e.target.checked)} />
                  <span className="toggle__slider" />
                </span>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Schedule for later</span>
              </label>
              {scheduleLater && (
                <>
                  <input
                    type="datetime-local"
                    className="form-input"
                    value={scheduledAt}
                    onChange={e => setScheduledAt(e.target.value)}
                    style={{ marginTop: 10, maxWidth: 320, width: '100%', boxSizing: 'border-box' }}
                    aria-label="Scheduled date and time"
                  />
                  {scheduleError && <div style={{ fontSize: 12, color: '#f87171', marginTop: 6 }}>{scheduleError}</div>}
                </>
              )}
            </div>

            {/* Dry-run */}
            <div style={{
              background: 'rgba(0,0,0,0.25)', border: '1px solid var(--border-color)',
              borderRadius: 12, padding: 16, marginBottom: 18,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Dry-run preview</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Counts recipients and shows a masked sample. Sends nothing.
                  </div>
                </div>
                <button
                  type="button" className="btn btn--secondary btn--sm"
                  disabled={previewLoading || (audience === 'single' && !recipient)}
                  onClick={handlePreview}
                >
                  {previewLoading ? 'Counting…' : 'Run dry-run'}
                </button>
              </div>
              {previewError && <div style={{ fontSize: 13, color: '#f87171', marginTop: 10 }}>{previewError}</div>}
              {preview && (
                <div style={{ marginTop: 12, fontSize: 13 }}>
                  <div>
                    Audience <strong>{audienceSummary}</strong>
                    {!Number.isNaN(previewCount)
                      ? <> · <strong style={{ color: 'var(--brand-secondary)' }}>{previewCount}</strong> recipient(s)</>
                      : ' · recipient count not returned by backend'}
                  </div>
                  {previewSample.length > 0 && (
                    <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--text-muted)' }}>
                      {previewSample.slice(0, 5).map((s, i) => (
                        <li key={i}>
                          {s.first_name || 'User'}
                          {s.username ? ` ${maskUsername(s.username)}` : ''}
                          {' · TG '}{maskTgId(s.tg_id)}
                          {s.rendered_message ? (
                            <div style={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', marginTop: 3 }}>
                              “{s.rendered_message}”
                              {s.rendered_btn_text ? ` · Button: ${s.rendered_btn_text}` : ''}
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn--primary"
                disabled={actionLoading || !!composeError}
                onClick={() => setShowSendConfirm(true)}
                title={composeError || undefined}
              >
                {scheduleLater ? '◷ Schedule Broadcast' : '🚀 Send Broadcast'}
              </button>
            </div>
            {composeError && (message.trim() || photoUrl.trim() || audience === 'single') && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'right', marginTop: 8 }}>{composeError}</div>
            )}
          </div>

          {/* History table */}
          <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, padding: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>📜 Broadcast History</h2>
              <button className="btn btn--secondary btn--sm" onClick={load} disabled={loading}>
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
            {loading ? (
              <div style={{ padding: 40, display: 'flex', justifyContent: 'center' }}><div className="spinner" /></div>
            ) : broadcasts.length === 0 ? (
              <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
                {backendDown ? 'History unavailable while the backend is down.' : 'No broadcasts yet. Compose your first one above.'}
              </div>
            ) : (
              <div className="bc-table-wrap">
                <table className="bc-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Message</th>
                      <th>Audience</th>
                      <th>Status</th>
                      <th>Delivered</th>
                      <th>Failed</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {broadcasts.map(b => {
                      const status = broadcastStatus(b);
                      const photo = photoOf(b);
                      return (
                        <tr key={b.id}>
                          <td style={{ whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>
                            {b.created_at ? new Date(b.created_at).toLocaleString() : '—'}
                            {b.scheduled_at && (
                              <div style={{ fontSize: 11 }}>◷ {new Date(b.scheduled_at).toLocaleString()}</div>
                            )}
                          </td>
                          <td style={{ maxWidth: 280 }}>
                            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                              {photo && (
                                <img
                                  src={photo} alt=""
                                  style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, flex: '0 0 auto' }}
                                  onError={e => { (e.target as HTMLElement).style.display = 'none'; }}
                                />
                              )}
                              <div style={{ minWidth: 0 }}>
                                <div
                                  style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                                  dangerouslySetInnerHTML={{
                                    __html: sanitizeBroadcastHtml(b.message || '<i>No text content</i>'),
                                  }}
                                />
                                {btnTextOf(b) && btnUrlOf(b) && (
                                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, wordBreak: 'break-all' }}>
                                    🔘 {btnTextOf(b)} → {btnUrlOf(b)}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>{audienceLabel(b)}</td>
                          <td>
                            <span style={{
                              fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999,
                              textTransform: 'capitalize',
                              background: status === 'scheduled' ? 'var(--accent-glow)' : status === 'cancelled' || status === 'failed' ? 'rgba(239,68,68,0.15)' : 'var(--secondary-glow)',
                              color: status === 'scheduled' ? 'var(--accent)' : status === 'cancelled' || status === 'failed' ? '#f87171' : 'var(--brand-secondary)',
                            }}>
                              {status}
                            </span>
                          </td>
                          <td style={{ color: 'var(--brand-secondary)', fontWeight: 700 }}>{deliveredOf(b)}</td>
                          <td style={{ color: Number(b.failed_count || 0) > 0 ? '#f87171' : 'var(--text-muted)', fontWeight: 700 }}>
                            {Number(b.failed_count || 0)}
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                              <button
                                className="btn btn--secondary btn--sm"
                                onClick={() => { setViewingDetails(b); loadRecipients(b.id); }}
                              >
                                📊 Delivery
                              </button>
                              {isScheduled(b) && (
                                <button
                                  className="btn btn--secondary btn--sm"
                                  style={{ color: '#f87171' }}
                                  onClick={() => setCancellingBroadcast(b)}
                                >
                                  Cancel schedule
                                </button>
                              )}
                              <button
                                className="btn btn--secondary btn--sm"
                                onClick={() => {
                                  setEditingBroadcast(b);
                                  setEditMessage(b.message || '');
                                  setEditPhotoUrl(photoOf(b));
                                  setEditBtnText(btnTextOf(b));
                                  setEditBtnUrl(btnUrlOf(b));
                                }}
                              >
                                ✏️ Edit
                              </button>
                              <button
                                className="btn btn--secondary btn--sm"
                                style={{ color: '#ef4444' }}
                                onClick={() => setDeletingBroadcast(b)}
                              >
                                🗑️
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Telegram preview */}
        <div className="bc-preview" style={{ display: 'flex', flexDirection: 'column', gap: 20, position: 'sticky', top: 24 }}>
          <div style={{ background: '#182533', borderRadius: 12, border: '1px solid rgba(255,255,255,0.05)', overflow: 'hidden' }}>
            <div style={{
              background: '#24303f', padding: '12px 16px', fontSize: 13, fontWeight: 600,
              borderBottom: '1px solid #101921', color: '#fff', display: 'flex', alignItems: 'center', gap: 8,
            }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--brand-secondary)' }} />
              Telegram Preview · {audienceSummary} · as {previewPersonLabel}
            </div>
            <div style={{ padding: 16, minHeight: 220, background: '#0e1621', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
              <div style={{
                background: '#182533', borderRadius: '8px 8px 8px 0', padding: 10, maxWidth: '88%',
                alignSelf: 'flex-start', border: '1px solid #233140', color: '#f5f5f5',
                display: 'flex', flexDirection: 'column', gap: 8,
              }}>
                {photoUrl.trim() && (
                  <img
                    src={photoUrl.trim()} alt="Preview"
                    style={{ width: '100%', borderRadius: 4, maxHeight: 160, objectFit: 'cover' }}
                    onError={e => { (e.target as HTMLElement).style.display = 'none'; }}
                  />
                )}
                <div
                  style={{ fontSize: 13, whiteSpace: 'pre-wrap', lineHeight: '18px', wordBreak: 'break-word' }}
                  dangerouslySetInnerHTML={{
                    __html: sanitizeBroadcastHtml(
                      (renderedPreviewMessage || '<i>Compose a message to preview…</i>').replace(/\n/g, '<br/>'),
                    ),
                  }}
                />
                <div style={{ alignSelf: 'flex-end', fontSize: 10, color: '#7e909f' }}>
                  {scheduleLater && scheduledAt ? `◷ ${new Date(scheduledAt).toLocaleString()}` : '12:00'}
                </div>
              </div>
              {btnText.trim() && btnUrl.trim() && !composeBtnError && (
                <div style={{
                  alignSelf: 'flex-start', width: '88%', marginTop: 6, background: '#2b5278',
                  borderRadius: 4, padding: '8px 12px', textAlign: 'center', color: '#fff',
                  fontSize: 12, fontWeight: 600, boxSizing: 'border-box',
                }}>
                  {renderedPreviewButton.trim()}
                </div>
              )}
            </div>
          </div>
          <div style={{
            background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 12, padding: 18, fontSize: 13, lineHeight: 1.6, color: 'var(--text-muted)',
          }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 8px' }}>
              Before you send
            </h3>
            <ul style={{ paddingLeft: 16, margin: 0 }}>
              <li>Run the dry-run to see the recipient count first. It sends nothing.</li>
              <li>Scheduled broadcasts can be cancelled from History before they go out.</li>
              <li>Delivery shows each recipient (name, @username, Telegram ID) with sent/failed status.</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Send confirm */}
      {showSendConfirm && (
        <ConfirmModal
          title={scheduleLater ? 'Schedule this broadcast?' : 'Send this broadcast?'}
          confirmLabel={scheduleLater ? 'Schedule broadcast' : 'Send now'}
          busy={actionLoading}
          onCancel={() => setShowSendConfirm(false)}
          onConfirm={handleSend}
        >
          <p style={{ marginTop: 0 }}>
            Audience: <strong>{audienceSummary}</strong>
            {preview && !Number.isNaN(previewCount)
              ? <> · <strong>{previewCount}</strong> recipient(s) from dry-run</>
              : ' · no dry-run count (run the dry-run first if you want the exact count)'}
          </p>
          {scheduleLater && scheduledAt && (
            <p>Scheduled for <strong>{new Date(scheduledAt).toLocaleString()}</strong>. It can be cancelled from History before then.</p>
          )}
          <div style={{
            background: 'rgba(0,0,0,0.25)', border: '1px solid var(--border-color)', borderRadius: 10,
            padding: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13,
          }}>
            {renderedPreviewMessage.trim() || '(photo only)'}
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>Sample as {previewPersonLabel}. Every recipient gets their own name/username/balance.</div>
          </div>
          {photoUrl.trim() && <p style={{ fontSize: 12, color: 'var(--text-muted)', wordBreak: 'break-all' }}>Photo: {photoUrl.trim()}</p>}
          {btnText.trim() && btnUrl.trim() && (
            <p style={{ fontSize: 12, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
              Button sample: {renderedPreviewButton.trim()} → {btnUrl.trim()}
            </p>
          )}
        </ConfirmModal>
      )}

      {cancellingBroadcast && (
        <ConfirmModal
          title="Cancel scheduled broadcast?"
          confirmLabel="Cancel broadcast"
          danger
          busy={actionLoading}
          onCancel={() => setCancellingBroadcast(null)}
          onConfirm={handleCancelScheduled}
        >
          The broadcast scheduled for{' '}
          <strong>{cancellingBroadcast.scheduled_at ? new Date(cancellingBroadcast.scheduled_at).toLocaleString() : 'later'}</strong>{' '}
          to <strong>{audienceLabel(cancellingBroadcast)}</strong> will not be sent.
        </ConfirmModal>
      )}

      {deletingBroadcast && (
        <ConfirmModal
          title="Delete broadcast?"
          confirmLabel="Delete completely"
          danger
          busy={actionLoading}
          onCancel={() => setDeletingBroadcast(null)}
          onConfirm={handleDelete}
        >
          This removes the message from the Telegram chats of everyone who received it and wipes it from history.
        </ConfirmModal>
      )}

      {/* Edit broadcast */}
      {editingBroadcast && (
        <div className="modal-overlay" onClick={() => setEditingBroadcast(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ width: 'min(560px, 94vw)', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal__header">
              <h2 className="modal__title">✏️ Edit Broadcast</h2>
              <button className="modal__close" onClick={() => setEditingBroadcast(null)}>✕</button>
            </div>
            <form onSubmit={handleUpdate}>
              <div className="form-group" style={{ marginBottom: 14 }}>
                <label className="form-label">Message</label>
                <textarea
                  className="form-input" rows={5} value={editMessage}
                  onChange={e => setEditMessage(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 14 }}>
                <label className="form-label">Photo URL</label>
                <input
                  type="url" className="form-input" value={editPhotoUrl}
                  onChange={e => setEditPhotoUrl(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
              <div className="bc-two" style={{ marginBottom: 6 }}>
                <div className="form-group">
                  <label className="form-label">Button text</label>
                  <input
                    type="text" className="form-input" value={editBtnText}
                    onChange={e => setEditBtnText(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Button URL</label>
                  <input
                    type="url" className="form-input" value={editBtnUrl}
                    onChange={e => setEditBtnUrl(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
              </div>
              {editBtnError && <div style={{ fontSize: 12, color: '#f87171', marginBottom: 10 }}>{editBtnError}</div>}
              <div className="modal__footer">
                <button type="button" className="btn btn--secondary" onClick={() => setEditingBroadcast(null)}>Cancel</button>
                <button type="submit" className="btn btn--primary" disabled={actionLoading || !!editBtnError}>
                  {actionLoading ? 'Updating Telegram…' : 'Save & update Telegram'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delivery details */}
      {viewingDetails && (
        <div className="modal-overlay" onClick={() => setViewingDetails(null)}>
          <div
            className="modal" onClick={e => e.stopPropagation()}
            style={{ width: 'min(820px, 95vw)', maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}
          >
            <div className="modal__header" style={{ flexShrink: 0 }}>
              <h2 className="modal__title">📊 Delivery &amp; Controls</h2>
              <button className="modal__close" onClick={() => setViewingDetails(null)}>✕</button>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: '4px 0 14px' }}>
              Broadcast <strong>#{viewingDetails.id}</strong> · {audienceLabel(viewingDetails)} ·{' '}
              {broadcastStatus(viewingDetails)} · delivered {deliveredOf(viewingDetails)}, failed{' '}
              {Number(viewingDetails.failed_count || 0)}
            </p>
            <div style={{ flexGrow: 1, overflow: 'auto', border: '1px solid var(--border-color)', borderRadius: 10, background: 'rgba(0,0,0,0.2)' }}>
              {loadingRecipients ? (
                <div style={{ padding: 40, display: 'flex', justifyContent: 'center' }}><div className="spinner" /></div>
              ) : recipientMessages.length === 0 ? (
                <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>No recipient records found.</div>
              ) : (
                <table className="bc-table" style={{ minWidth: 640 }}>
                  <thead>
                    <tr>
                      <th>Recipient</th>
                      <th>Telegram ID</th>
                      <th>Message</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recipientMessages.map(rm => (
                      <tr key={rm.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{rm.first_name || 'User'}</div>
                          {rm.username && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>@{rm.username}</div>}
                        </td>
                        <td style={{ fontFamily: 'monospace', color: 'var(--text-muted)' }}>{rm.tg_id}</td>
                        <td style={{ whiteSpace: 'pre-wrap', maxWidth: 240 }}>
                          {rm.rendered_message
                            ? <span>{rm.custom_message ? '⚠️ Customized: ' : ''}{rm.rendered_message}{rm.rendered_btn_text ? <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Button: {rm.rendered_btn_text}</div> : null}</span>
                            : rm.custom_message
                              ? <span style={{ color: 'var(--accent)' }}>⚠️ Customized:<br />{rm.custom_message}</span>
                              : <span style={{ color: 'var(--text-muted)' }}>Default broadcast</span>}
                        </td>
                        <td>
                          {rm.status === 'sent' && Number(rm.telegram_message_id || 0) > 0 ? (
                            <span style={{ color: 'var(--brand-secondary)' }}>✓ Delivered<div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Telegram message {rm.telegram_message_id}</div></span>
                          ) : (
                            <span style={{ color: '#f87171' }}>
                              ✗ Failed
                              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{rm.error_message || 'Telegram did not confirm delivery with a message_id'}</div>
                            </span>
                          )}
                        </td>
                        <td>
                          {rm.status === 'sent' && Number(rm.telegram_message_id || 0) > 0 && (
                            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                              <button
                                className="btn btn--secondary btn--sm"
                                onClick={() => {
                                  setEditingRecipientMessage(rm);
                                  setRecipientCustomText(rm.custom_message || rm.rendered_message || viewingDetails.message || '');
                                  setRecipientCustomImage(photoOf(viewingDetails));
                                }}
                              >
                                ✏️ Edit custom
                              </button>
                              <button
                                className="btn btn--secondary btn--sm"
                                style={{ color: '#ef4444' }}
                                onClick={() => handleDeleteRecipientMessage(rm)}
                              >
                                🗑️ Delete
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="modal__footer" style={{ marginTop: 16 }}>
              <button className="btn btn--primary" onClick={() => setViewingDetails(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit one recipient's message */}
      {editingRecipientMessage && viewingDetails && (
        <div className="modal-overlay" style={{ zIndex: 1000 }} onClick={() => setEditingRecipientMessage(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ width: 'min(520px, 94vw)' }}>
            <div className="modal__header">
              <h2 className="modal__title">✏️ Edit Message for User</h2>
              <button className="modal__close" onClick={() => setEditingRecipientMessage(null)}>✕</button>
            </div>
            <form onSubmit={handleEditRecipientMessage}>
              <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 14 }}>
                Customizing the Telegram message for{' '}
                <strong>{editingRecipientMessage.first_name || 'User'}</strong>
                {editingRecipientMessage.username ? ` (@${editingRecipientMessage.username})` : ''}{' '}
                · TG {editingRecipientMessage.tg_id}
              </p>
              <div className="form-group" style={{ marginBottom: 14 }}>
                <label className="form-label">Custom message</label>
                <textarea
                  className="form-input" rows={5} value={recipientCustomText}
                  onChange={e => setRecipientCustomText(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 16 }}>
                <label className="form-label">Photo URL (optional)</label>
                <input
                  type="url" className="form-input" value={recipientCustomImage}
                  onChange={e => setRecipientCustomImage(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                />
              </div>
              <div className="modal__footer">
                <button type="button" className="btn btn--secondary" onClick={() => setEditingRecipientMessage(null)}>Cancel</button>
                <button type="submit" className="btn btn--primary" disabled={actionLoading}>
                  {actionLoading ? 'Updating Telegram…' : 'Save & update Telegram'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
