import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import {
  Save,
  ShieldCheck,
  HardDrive,
  Mail,
  FolderCheck,
  CalendarClock,
  RefreshCw,
  Unplug,
  Link2,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Loader2,
  Info
} from 'lucide-react';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { LegalModal } from '../components/common/LegalModal';
import { ChangePasswordSection } from '../components/common/ChangePasswordSection';
import { useAuth } from '../context/AuthContext';
import { useBudget } from '../context/BudgetContext';
import { api } from '../lib/api';

const formatDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const formatBytes = (bytes) => {
  if (bytes === null || bytes === undefined || isNaN(Number(bytes))) return 'Unlimited';
  const num = Number(bytes);
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

export const SettingsPage = () => {
  const { user, isAdmin } = useAuth();
  const { showToast, refreshProposals, refreshSettlements } = useBudget();
  const location = useLocation();
  const navigate = useNavigate();

  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState('privacy');

  // Google Drive Integration state (Admin only)
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveStatus, setDriveStatus] = useState(null);
  const [driveError, setDriveError] = useState('');
  const [oauthRedirecting, setOauthRedirecting] = useState(false);
  const [verifyingAccess, setVerifyingAccess] = useState(false);
  const [retryingTransfers, setRetryingTransfers] = useState(false);

  // Modals
  const [showChangeInstructionsModal, setShowChangeInstructionsModal] = useState(false);
  const [showDisconnectModal, setShowDisconnectModal] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  // Verified OAuth confirmation state (after Google OAuth callback)
  const [pendingOAuth, setPendingOAuth] = useState(null);
  const [loadingPendingOAuth, setLoadingPendingOAuth] = useState(false);
  const [confirmingSwitch, setConfirmingSwitch] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  const navigateRef = useRef(navigate);
  const showToastRef = useRef(showToast);
  const mountedRef = useRef(true);
  const syncRefreshTimerRef = useRef(null);

  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (syncRefreshTimerRef.current) {
        clearTimeout(syncRefreshTimerRef.current);
      }
    };
  }, []);

  const loadDriveStatus = useCallback(async () => {
    if (!isAdmin) return null;
    setDriveLoading(true);
    setDriveError('');
    try {
      const res = await api.get('/api/google-drive/status');
      if (res?.success && mountedRef.current) {
        setDriveStatus(res);
      }
      return res || null;
    } catch (err) {
      if (mountedRef.current) {
        setDriveError(err.message || 'Unable to load Google Drive integration status.');
      }
      return null;
    } finally {
      if (mountedRef.current) {
        setDriveLoading(false);
      }
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    (async () => {
      try {
        const res = await api.get('/api/google-drive/status');
        if (active && res?.success) {
          setDriveStatus(res);
        }
      } catch (err) {
        if (active) {
          setDriveError((prev) => prev || err.message || 'Unable to load Google Drive integration status.');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [isAdmin]);

  // Handle Google OAuth redirect return (?drive_oauth=verified&oauth_id=... or ?drive_oauth=error&message=...)
  useEffect(() => {
    if (!isAdmin) return;
    const params = new URLSearchParams(location.search);
    const oauthState = params.get('drive_oauth');
    if (!oauthState) return;

    const oauthId = params.get('oauth_id');
    const errMsg = params.get('message');

    let active = true;
    (async () => {
      // Yield one microtask before touching URL or issuing requests so React Strict Mode's
      // initial mount -> cleanup -> remount cycle cleanly cancels the first invocation.
      await Promise.resolve();
      if (!active) return;

      if (oauthState === 'error') {
        const msg = errMsg || 'Google Drive authorization failed. Any previously connected account remains active.';
        setDriveError(msg);
        showToastRef.current?.(msg, 'error');
        navigateRef.current('/settings', { replace: true });
        return;
      }

      if (oauthState === 'verified') {
        if (!oauthId) {
          const msg = 'Google OAuth callback did not include a verification session ID. Please try connecting again.';
          setDriveError(msg);
          showToastRef.current?.(msg, 'error');
          navigateRef.current('/settings', { replace: true });
          return;
        }

        setLoadingPendingOAuth(true);
        setDriveError('');
        try {
          const res = await api.get(`/api/google-drive/oauth/pending/${encodeURIComponent(oauthId)}`);
          if (!active) return;

          if (res?.success && res.pending) {
            setConfirmError('');
            setPendingOAuth(res.pending);
          } else {
            const msg = res?.error || 'Could not load verified Google account details.';
            setDriveError(msg);
            showToastRef.current?.(msg, 'error');
          }
        } catch (err) {
          if (!active) return;
          const msg = err.message || 'OAuth verification session expired or could not be loaded.';
          setDriveError(msg);
          showToastRef.current?.(msg, 'error');
        } finally {
          if (active) {
            setLoadingPendingOAuth(false);
            // Clean URL params only after callback parameters have been processed
            navigateRef.current('/settings', { replace: true });
          }
        }
        return;
      }

      navigateRef.current('/settings', { replace: true });
    })();

    return () => {
      active = false;
    };
  }, [isAdmin, location.search]);

  const handleSave = (e) => {
    e.preventDefault();
    showToast?.('Administrative system preferences saved successfully.', 'success');
  };

  const openLegal = (tab) => {
    setLegalTab(tab);
    setLegalModalOpen(true);
  };

  const handleStartOAuth = async (mode) => {
    if (!isAdmin || oauthRedirecting) return;
    setOauthRedirecting(true);
    setDriveError('');
    try {
      const res = await api.post('/api/google-drive/oauth/init', {
        mode,
        returnOrigin: window.location.origin
      });
      if (res?.success && res.authUrl) {
        window.location.href = res.authUrl;
      } else {
        setDriveError(res?.error || 'Failed to initiate Google OAuth.');
        setOauthRedirecting(false);
      }
    } catch (err) {
      setDriveError(err.message || 'Unable to start Google OAuth flow.');
      showToast?.(err.message || 'Unable to start Google OAuth flow.', 'error');
      setOauthRedirecting(false);
    }
  };

  const handleConfirmPendingOAuth = async () => {
    if (!pendingOAuth?.oauthId || confirmingSwitch) return;
    setConfirmingSwitch(true);
    setConfirmError('');
    setDriveError('');
    try {
      const res = await api.post('/api/google-drive/oauth/confirm', {
        oauthId: pendingOAuth.oauthId
      });
      if (res?.success) {
        showToast?.(res.message || 'Google Drive account connected successfully.', 'success');
        setPendingOAuth(null);
        setConfirmError('');
        const updatedStatus = await loadDriveStatus();
        await Promise.allSettled([refreshProposals?.(), refreshSettlements?.()]);

        if (updatedStatus?.transferSummary?.queued > 0) {
          if (syncRefreshTimerRef.current) {
            clearTimeout(syncRefreshTimerRef.current);
          }
          syncRefreshTimerRef.current = setTimeout(() => {
            if (!mountedRef.current) return;
            loadDriveStatus().catch(() => {});
            refreshProposals?.().catch?.(() => {});
            refreshSettlements?.().catch?.(() => {});
          }, 3000);
        }
      } else {
        const msg = res?.error || 'Failed to activate Google Drive connection.';
        setConfirmError(msg);
        setDriveError(msg);
      }
    } catch (err) {
      const msg = err.message || 'Failed to activate Google Drive connection.';
      setConfirmError(msg);
      setDriveError(msg);
      showToast?.(msg, 'error');
    } finally {
      setConfirmingSwitch(false);
    }
  };

  const handleCancelPendingOAuth = async () => {
    if (!pendingOAuth?.oauthId || confirmingSwitch) return;
    const cancelledMode = pendingOAuth.mode;
    try {
      await api.post(`/api/google-drive/oauth/cancel/${encodeURIComponent(pendingOAuth.oauthId)}`, {});
    } catch {
      // ignore cancel cleanup warnings
    } finally {
      setConfirmError('');
      setPendingOAuth(null);
      showToast?.(
        cancelledMode === 'switch'
          ? 'Google account switch cancelled. Existing connection remains active.'
          : 'Google Drive connection cancelled.',
        'info'
      );
    }
  };

  const handleVerifyConnection = async () => {
    if (!isAdmin || verifyingAccess) return;
    setVerifyingAccess(true);
    setDriveError('');
    try {
      const res = await api.post('/api/google-drive/verify', {});
      if (res?.success) {
        showToast?.(res.message || 'Google Drive connection verified.', 'success');
        await loadDriveStatus();
      }
    } catch (err) {
      setDriveError(err.message || 'Verification failed.');
      showToast?.(err.message || 'Google Drive verification failed.', 'error');
    } finally {
      setVerifyingAccess(false);
    }
  };

  const handleDisconnect = async () => {
    if (!isAdmin || disconnecting) return;
    setDisconnecting(true);
    setDriveError('');
    try {
      const res = await api.post('/api/google-drive/disconnect', {});
      if (res?.success) {
        showToast?.(res.message || 'Google Drive disconnected.', 'info');
        setShowDisconnectModal(false);
        await loadDriveStatus();
      }
    } catch (err) {
      setDriveError(err.message || 'Failed to disconnect Google Drive.');
      showToast?.(err.message || 'Failed to disconnect Google Drive.', 'error');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleRetryTransfers = async () => {
    if (!isAdmin || retryingTransfers) return;
    setRetryingTransfers(true);
    try {
      const res = await api.post('/api/google-drive/transfers/retry', {});
      if (res?.success) {
        showToast?.('Pending and failed Google Drive document transfers processed.', 'success');
        await Promise.allSettled([loadDriveStatus(), refreshProposals?.(), refreshSettlements?.()]);
      }
    } catch (err) {
      showToast?.(err.message || 'Failed retrying Google Drive transfers.', 'error');
    } finally {
      setRetryingTransfers(false);
    }
  };

  const conn = driveStatus?.connection || null;
  const isConnected = Boolean(driveStatus?.connected && conn);
  const transferSummary = driveStatus?.transferSummary || { pending: 0, queued: 0, failed: 0, completed: 0 };

  return (
    <DashboardLayout pageTitle="System Settings">
      <div style={{ maxWidth: 840, margin: '0 auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', letterSpacing: '0.05em' }}>
              ADMINISTRATIVE PREFERENCES
            </span>
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>System Settings &amp; Profile</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
            Manage administrative account parameters, central document storage, and institutional compliance guidelines.
          </p>
        </div>

        {/* Existing Administrator Profile Section (Preserved) */}
        <form onSubmit={handleSave} className="cbm-card" style={{ width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            <div style={{ width: 36, height: 36, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, border: '1px solid var(--gold-border)' }}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>Administrator Profile</h3>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0 0' }}>Kongu Engineering College CSE Budget Officer credentials</p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 16 }}>
              <Input
                label="Administrator Full Name"
                defaultValue={user?.name || 'Administrator'}
              />
              <Input
                label="Institutional Email"
                defaultValue={user?.email || ''}
                disabled
                helperText="Email address is governed by Kongu domain policy."
              />
              <Input
                label="Academic Department"
                defaultValue="Computer Science and Engineering (CSE)"
                disabled
              />
              <Input
                label="Institution Name"
                defaultValue="Kongu Engineering College"
                disabled
              />
            </div>

            <div style={{ paddingTop: 16, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', gap: 12, fontSize: 12.5 }}>
                <button
                  type="button"
                  onClick={() => openLegal('privacy')}
                  style={{ background: 'none', border: 'none', color: 'var(--primary)', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontWeight: 500 }}
                >
                  Privacy Policy
                </button>
                <span style={{ color: 'var(--border)' }}>|</span>
                <button
                  type="button"
                  onClick={() => openLegal('terms')}
                  style={{ background: 'none', border: 'none', color: 'var(--primary)', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontWeight: 500 }}
                >
                  Terms of Governance
                </button>
              </div>

              <Button type="submit" variant="primary" icon={Save} style={{ height: 38, padding: '0 18px', fontSize: 13 }}>
                Save Preferences
              </Button>
            </div>
          </div>
        </form>

        {/* Change Password Section */}
        <ChangePasswordSection
          subtitle="Update your administrator portal authentication password"
          idPrefix="admin"
        />

        {/* Google Drive Integration Section (Admin Only) */}
        {isAdmin && (
          <section className="cbm-card" style={{ width: '100%' }} aria-labelledby="google-drive-integration-heading">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, border: '1px solid var(--gold-border)' }}>
                  <HardDrive size={18} />
                </div>
                <div>
                  <h3 id="google-drive-integration-heading" style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
                    Google Drive Integration
                  </h3>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
                    Central Gmail storage for approved proposal and settlement documents
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {driveLoading ? (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Loader2 size={14} className="animate-spin" /> Checking status...
                  </span>
                ) : (
                  <Badge
                    status={isConnected ? 'Active' : 'Inactive'}
                    text={isConnected ? 'Connected' : 'Not Connected'}
                  />
                )}
              </div>
            </div>

            {driveStatus?.migrationRequired && (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--warning-bg)',
                  border: '1px solid var(--warning-border)',
                  color: 'var(--warning-text)',
                  fontSize: 12.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 14
                }}
              >
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>
                  Supabase database migration required: Run <code>supabase/migrations/20261211000000_google_drive_integration.sql</code> in the Supabase SQL Editor before connecting Google Drive.
                </span>
              </div>
            )}

            {driveStatus && !driveStatus.oauthConfigured && (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--warning-bg)',
                  border: '1px solid var(--warning-border)',
                  color: 'var(--warning-text)',
                  fontSize: 12.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 14
                }}
              >
                <Info size={16} style={{ flexShrink: 0 }} />
                <span>
                  Google OAuth credentials are not yet configured on the backend server (<code>GOOGLE_OAUTH_CLIENT_ID</code>, <code>GOOGLE_OAUTH_CLIENT_SECRET</code>, <code>GOOGLE_TOKEN_ENCRYPTION_KEY</code>).
                </span>
              </div>
            )}

            {loadingPendingOAuth && (
              <div
                role="status"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--slate-50)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-body)',
                  fontSize: 12.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 14
                }}
              >
                <Loader2 size={15} className="animate-spin" style={{ flexShrink: 0 }} />
                <span>Loading verified Google Drive account details...</span>
              </div>
            )}

            {driveError && (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--danger-bg)',
                  border: '1px solid var(--danger-border)',
                  color: 'var(--danger-text)',
                  fontSize: 12.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 14
                }}
              >
                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                <span>{driveError}</span>
              </div>
            )}

            {/* Status Details Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
                gap: 12,
                padding: 14,
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--bg-page)',
                border: '1px solid var(--border)',
                marginBottom: 16
              }}
            >
              <div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <CheckCircle2 size={12} /> Connection Status
                </span>
                <p style={{ margin: '4px 0 0 0', fontSize: 13.5, fontWeight: 700, color: isConnected ? 'var(--success-text)' : 'var(--text-muted)' }}>
                  {isConnected ? 'Connected & Active' : 'Not Connected'}
                </p>
              </div>

              <div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Mail size={12} /> Connected Gmail Address
                </span>
                <p style={{ margin: '4px 0 0 0', fontSize: 13.5, fontWeight: 700, color: 'var(--text-heading)', wordBreak: 'break-all' }}>
                  {conn?.gmailAddress || 'Not connected'}
                </p>
              </div>

              <div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <HardDrive size={12} /> Storage Provider
                </span>
                <p style={{ margin: '4px 0 0 0', fontSize: 13, fontWeight: 600, color: 'var(--text-body)' }}>
                  Google Drive (Central OAuth 2.0)
                </p>
              </div>

              <div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <FolderCheck size={12} /> Main Google Drive Folder Status
                </span>
                <p style={{ margin: '4px 0 0 0', fontSize: 13, fontWeight: 600, color: conn?.rootFolderStatus === 'verified' ? 'var(--success-text)' : 'var(--text-body)' }}>
                  {isConnected
                    ? `${conn.rootFolderName || 'KEC CSE Budget Management'} (${conn.rootFolderStatus === 'verified' ? 'Verified' : conn.rootFolderStatus})`
                    : 'Not created yet'}
                </p>
              </div>

              <div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <CalendarClock size={12} /> Last Connected Date
                </span>
                <p style={{ margin: '4px 0 0 0', fontSize: 13, fontWeight: 600, color: 'var(--text-body)' }}>
                  {formatDateTime(conn?.connectedAt)}
                </p>
              </div>

              <div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Drive Storage Usage
                </span>
                <p style={{ margin: '4px 0 0 0', fontSize: 13, fontWeight: 600, color: 'var(--text-body)' }}>
                  {isConnected && conn.storageQuotaUsage !== null
                    ? `${formatBytes(conn.storageQuotaUsage)} / ${formatBytes(conn.storageQuotaLimit)}`
                    : '—'}
                </p>
              </div>
            </div>

            {/* Document Transfer Reliability Summary */}
            {(transferSummary.completed > 0 || transferSummary.queued > 0 || transferSummary.failed > 0) && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: transferSummary.failed > 0 ? 'var(--danger-bg)' : 'var(--slate-50)',
                  border: `1px solid ${transferSummary.failed > 0 ? 'var(--danger-border)' : 'var(--border)'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                  marginBottom: 16,
                  fontSize: 12.5
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-heading)' }}>Document Sync Status:</span>
                  <span style={{ color: 'var(--success-text)', fontWeight: 600 }}>{transferSummary.completed} Synced</span>
                  {transferSummary.queued > 0 && (
                    <span style={{ color: 'var(--gold-text)', fontWeight: 600 }}>{transferSummary.queued} Queued</span>
                  )}
                  {transferSummary.failed > 0 && (
                    <span style={{ color: 'var(--danger-text)', fontWeight: 700 }}>{transferSummary.failed} Failed</span>
                  )}
                </div>

                {(transferSummary.queued > 0 || transferSummary.failed > 0) && isConnected && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon={RefreshCw}
                    isLoading={retryingTransfers}
                    onClick={handleRetryTransfers}
                  >
                    Retry Pending / Failed Uploads
                  </Button>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Faculty members upload documents through the portal without needing personal Google accounts.
              </span>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {!isConnected ? (
                  <Button
                    type="button"
                    variant="primary"
                    icon={Link2}
                    isLoading={oauthRedirecting}
                    disabled={Boolean(driveStatus?.migrationRequired) || !driveStatus?.oauthConfigured}
                    onClick={() => handleStartOAuth('connect')}
                    style={{ height: 38, padding: '0 16px', fontSize: 13 }}
                  >
                    Connect Google Account
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      icon={RefreshCw}
                      isLoading={verifyingAccess}
                      onClick={handleVerifyConnection}
                      style={{ height: 36, fontSize: 12.5 }}
                    >
                      Verify Access
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      icon={Link2}
                      disabled={oauthRedirecting}
                      onClick={() => setShowChangeInstructionsModal(true)}
                      style={{ height: 36, padding: '0 14px', fontSize: 12.5 }}
                    >
                      Change Google Account
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      icon={Unplug}
                      onClick={() => setShowDisconnectModal(true)}
                      style={{ height: 36, padding: '0 14px', fontSize: 12.5 }}
                    >
                      Disconnect
                    </Button>
                  </>
                )}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Modal 1: Change Google Account Instructions (Mandatory Pre-OAuth Screen) */}
        <Modal
          isOpen={showChangeInstructionsModal}
          onClose={() => !oauthRedirecting && setShowChangeInstructionsModal(false)}
          title="Before Connecting a New Google Account"
          maxWidth="580px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: 'var(--text-body)', lineHeight: 1.5 }}>
              <li>Sign in to the new Gmail account that should be used for document storage.</li>
              <li>Ensure that Google Drive has sufficient available storage.</li>
              <li>Select the new Gmail account during Google authorization.</li>
              <li>Grant the requested Google Drive permissions.</li>
              <li>Allow the application to verify the account and its Drive access.</li>
              <li>The application will automatically create the required main folder in the new Drive.</li>
            </ol>

            <div
              role="alert"
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--warning-bg)',
                border: '1.5px solid var(--warning-border)',
                color: 'var(--warning-text)',
                fontSize: 12.5,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                lineHeight: 1.5
              }}
            >
              <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Changing the Google Drive account will redirect future document uploads to the newly connected account. Previously uploaded documents will remain in the previous Google Drive account.
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <Button
                type="button"
                variant="outline"
                disabled={oauthRedirecting}
                onClick={() => setShowChangeInstructionsModal(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                icon={ArrowRight}
                isLoading={oauthRedirecting}
                onClick={() => handleStartOAuth('switch')}
              >
                Continue to Google Account Connection
              </Button>
            </div>
          </div>
        </Modal>

        {/* Modal 2: Explicit Confirmation Screen After OAuth Verification */}
        <Modal
          isOpen={Boolean(pendingOAuth)}
          onClose={handleCancelPendingOAuth}
          title={pendingOAuth?.mode === 'switch' ? 'Confirm Google Drive Account Switch' : 'Confirm Google Drive Connection'}
          maxWidth="560px"
        >
          {pendingOAuth && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--success-bg)',
                  border: '1px solid var(--success-border)',
                  color: 'var(--success-text)',
                  fontSize: 12.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontWeight: 600
                }}
              >
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span>Google account, Drive permissions, and main folder "{pendingOAuth.rootFolderName}" verified successfully.</span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: pendingOAuth.previousGmailAddress ? 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))' : '1fr',
                  gap: 12,
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-page)',
                  border: '1px solid var(--border)'
                }}
              >
                {pendingOAuth.previousGmailAddress && (
                  <div>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Previous Gmail Account
                    </span>
                    <p style={{ margin: '3px 0 0 0', fontSize: 13, fontWeight: 700, color: 'var(--text-body)', wordBreak: 'break-all' }}>
                      {pendingOAuth.previousGmailAddress}
                    </p>
                  </div>
                )}

                <div>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--gold-text)', textTransform: 'uppercase' }}>
                    New Gmail Account
                  </span>
                  <p style={{ margin: '3px 0 0 0', fontSize: 13, fontWeight: 700, color: 'var(--text-heading)', wordBreak: 'break-all' }}>
                    {pendingOAuth.newGmailAddress}
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5, color: 'var(--text-body)' }}>
                {pendingOAuth.previousGmailAddress && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <CheckCircle2 size={15} color="var(--success)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>Existing uploaded documents will remain safely stored in <strong>{pendingOAuth.previousGmailAddress}</strong>.</span>
                  </div>
                )}
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <CheckCircle2 size={15} color="var(--success)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>All future approved proposal and settlement documents will be stored in <strong>{pendingOAuth.newGmailAddress}</strong>.</span>
                </div>
              </div>

              {confirmError && (
                <div
                  role="alert"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--danger-bg)',
                    border: '1px solid var(--danger-border)',
                    color: 'var(--danger-text)',
                    fontSize: 12.5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8
                  }}
                >
                  <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                  <span>{confirmError}</span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <Button
                  type="button"
                  variant="outline"
                  disabled={confirmingSwitch}
                  onClick={handleCancelPendingOAuth}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  icon={CheckCircle2}
                  isLoading={confirmingSwitch}
                  onClick={handleConfirmPendingOAuth}
                >
                  {pendingOAuth.mode === 'switch' ? 'Confirm Account Switch' : 'Confirm & Activate Connection'}
                </Button>
              </div>
            </div>
          )}
        </Modal>

        {/* Modal 3: Disconnect Confirmation */}
        <Modal
          isOpen={showDisconnectModal}
          onClose={() => !disconnecting && setShowDisconnectModal(false)}
          title="Disconnect Google Drive Account"
          maxWidth="460px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ fontSize: 13, color: 'var(--text-body)', margin: 0, lineHeight: 1.55 }}>
              Disconnect <strong>{conn?.gmailAddress}</strong> from the CSE Budget Management portal?
              Previously uploaded files will remain intact in that Google Drive, and new approved documents will be queued until a Google account is reconnected.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <Button
                type="button"
                variant="outline"
                disabled={disconnecting}
                onClick={() => setShowDisconnectModal(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                icon={Unplug}
                isLoading={disconnecting}
                onClick={handleDisconnect}
              >
                Disconnect Account
              </Button>
            </div>
          </div>
        </Modal>

      <LegalModal
        isOpen={legalModalOpen}
        onClose={() => setLegalModalOpen(false)}
        defaultTab={legalTab}
      />
    </DashboardLayout>
  );
};
