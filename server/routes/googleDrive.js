import express from 'express';
import { supabaseAdmin } from '../supabaseClient.js';
import { authenticateUser } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/roles.js';
import { encryptSecret, generateSecureToken } from '../utils/crypto.js';
import {
  buildGoogleAuthUrl,
  exchangeCodeForTokens,
  getGoogleOAuthConfig,
  refreshAccessTokenFromEncrypted,
  revokeEncryptedRefreshToken,
  verifyFullDriveConnection
} from '../services/googleDriveService.js';
import {
  getActiveDriveConnection,
  runPendingDriveTransfers,
  transferProposalDocumentsToDrive,
  transferSettlementDocumentsToDrive
} from '../services/documentTransferService.js';

const router = express.Router();

const ALLOWED_FRONTEND_ORIGINS = new Set([
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174'
]);

function resolveSafeReturnOrigin(rawOrigin) {
  const configured = String(process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    ALLOWED_FRONTEND_ORIGINS.add(configured);
  }
  const candidate = String(rawOrigin || '').trim().replace(/\/+$/, '');
  if (candidate && ALLOWED_FRONTEND_ORIGINS.has(candidate)) {
    return candidate;
  }
  return configured || 'http://localhost:5173';
}

function sanitizeConnection(conn) {
  if (!conn) return null;
  return {
    id: conn.id,
    gmailAddress: conn.gmail_address,
    storageProvider: conn.storage_provider || 'google_drive',
    rootFolderId: conn.root_folder_id,
    rootFolderName: conn.root_folder_name || 'KEC CSE Budget Management',
    rootFolderStatus: conn.root_folder_status || 'verified',
    storageQuotaLimit: conn.storage_quota_limit !== null && conn.storage_quota_limit !== undefined ? Number(conn.storage_quota_limit) : null,
    storageQuotaUsage: conn.storage_quota_usage !== null && conn.storage_quota_usage !== undefined ? Number(conn.storage_quota_usage) : null,
    status: conn.status,
    isActive: Boolean(conn.is_active),
    connectedAt: conn.connected_at,
    lastVerifiedAt: conn.last_verified_at,
    disconnectedAt: conn.disconnected_at,
    notes: conn.notes || null
  };
}

// GET /api/google-drive/status - Admin retrieves central Google Drive status & transfer summary
router.get('/status', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const cfg = getGoogleOAuthConfig();

    const { data: activeConn, error: activeErr } = await supabaseAdmin
      .from('google_drive_connections')
      .select('id, gmail_address, storage_provider, root_folder_id, root_folder_name, root_folder_status, storage_quota_limit, storage_quota_usage, status, is_active, connected_at, last_verified_at, disconnected_at, notes')
      .eq('is_active', true)
      .eq('status', 'active')
      .maybeSingle();

    if (activeErr) {
      if (activeErr.code === '42P01' || /does not exist/i.test(activeErr.message || '')) {
        return res.json({
          success: true,
          migrationRequired: true,
          oauthConfigured: cfg.isConfigured,
          connected: false,
          connection: null,
          history: [],
          transferSummary: { pending: 0, queued: 0, failed: 0, completed: 0 }
        });
      }
      return res.status(400).json({ success: false, error: activeErr.message });
    }

    const { data: historyRows } = await supabaseAdmin
      .from('google_drive_connections')
      .select('id, gmail_address, storage_provider, root_folder_name, root_folder_status, status, is_active, connected_at, last_verified_at, disconnected_at')
      .order('connected_at', { ascending: false })
      .limit(10);

    const [{ data: propDocs }, { data: setDocs }] = await Promise.all([
      supabaseAdmin.from('proposal_documents').select('transfer_status'),
      supabaseAdmin.from('settlement_documents').select('transfer_status')
    ]);

    const allTransferRows = [...(propDocs || []), ...(setDocs || [])];
    const transferSummary = allTransferRows.reduce(
      (acc, row) => {
        const st = row.transfer_status || 'pending_approval';
        if (st === 'completed') acc.completed += 1;
        else if (st === 'failed') acc.failed += 1;
        else if (st === 'queued' || st === 'uploading' || st === 'verifying') acc.queued += 1;
        else acc.pending += 1;
        return acc;
      },
      { pending: 0, queued: 0, failed: 0, completed: 0 }
    );

    return res.json({
      success: true,
      migrationRequired: false,
      oauthConfigured: cfg.isConfigured,
      connected: Boolean(activeConn),
      connection: sanitizeConnection(activeConn),
      history: (historyRows || []).map(sanitizeConnection),
      transferSummary
    });
  } catch (err) {
    console.error('Error loading Google Drive status:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve Google Drive integration status.' });
  }
});

// POST /api/google-drive/oauth/init - Admin initiates OAuth 2.0 flow (connect or switch)
router.post('/oauth/init', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const cfg = getGoogleOAuthConfig();
    if (!cfg.isConfigured) {
      return res.status(400).json({
        success: false,
        error: 'Google OAuth credentials are not configured on the backend server. Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI.'
      });
    }

    const mode = req.body?.mode === 'switch' ? 'switch' : 'connect';
    const returnOrigin = resolveSafeReturnOrigin(req.body?.returnOrigin || req.headers.origin);
    const activeConn = await getActiveDriveConnection();

    if (mode === 'connect' && activeConn) {
      return res.status(409).json({
        success: false,
        error: `A Google Drive account (${activeConn.gmail_address}) is already connected. Use Change Google Account to switch accounts.`
      });
    }

    const stateToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const { error: insertErr } = await supabaseAdmin
      .from('google_drive_oauth_states')
      .insert({
        state_token: stateToken,
        admin_id: req.profile.id,
        mode,
        return_origin: returnOrigin,
        previous_connection_id: activeConn?.id || null,
        previous_gmail_address: activeConn?.gmail_address || null,
        status: 'initiated',
        expires_at: expiresAt
      });

    if (insertErr) {
      console.error('[Google Drive OAuth] Failed to persist OAuth state:', insertErr.message);
      return res.status(400).json({ success: false, error: `Failed to initialize OAuth state: ${insertErr.message}` });
    }

    const authUrl = buildGoogleAuthUrl({
      state: stateToken,
      prompt: 'consent select_account'
    });

    console.log(`[Google Drive OAuth] OAuth initialization successful (mode=${mode}, adminId=${req.profile.id}, returnOrigin=${returnOrigin}).`);

    return res.json({
      success: true,
      authUrl
    });
  } catch (err) {
    console.error('[Google Drive OAuth] OAuth initialization failed:', err.message);
    return res.status(500).json({ success: false, error: err.message || 'Failed to initiate Google OAuth.' });
  }
});

// GET /api/google-drive/oauth/callback - Google redirects here with code & state
router.get('/oauth/callback', async (req, res) => {
  const { code, state, error: oauthError, error_description: oauthErrorDesc } = req.query;
  let returnOrigin = resolveSafeReturnOrigin('');

  console.log(
    `[Google Drive OAuth] Google callback received (hasCode=${Boolean(code)}, hasState=${Boolean(state)}, hasError=${Boolean(oauthError)}).`
  );

  const redirectWithError = (msg) => {
    const params = new URLSearchParams({
      drive_oauth: 'error',
      message: String(msg || 'Google authorization failed. Your previous connection remains active.')
    });
    return res.redirect(`${returnOrigin}/settings?${params.toString()}`);
  };

  try {
    if (!state || typeof state !== 'string') {
      console.warn('[Google Drive OAuth] OAuth state validation failed: missing state parameter.');
      return redirectWithError('Missing OAuth state token. Please try connecting again.');
    }

    const { data: stateRow, error: stateErr } = await supabaseAdmin
      .from('google_drive_oauth_states')
      .select('*')
      .eq('state_token', state)
      .maybeSingle();

    if (stateErr || !stateRow) {
      console.warn('[Google Drive OAuth] OAuth state validation failed: unrecognized state token.');
      return redirectWithError('Invalid or unrecognized OAuth state token.');
    }

    if (stateRow.return_origin) {
      returnOrigin = resolveSafeReturnOrigin(stateRow.return_origin);
    }

    if (stateRow.status !== 'initiated') {
      console.warn(`[Google Drive OAuth] OAuth state validation failed: session ${stateRow.id} has status "${stateRow.status}".`);
      return redirectWithError('This OAuth session has already been used or cancelled.');
    }

    if (new Date(stateRow.expires_at).getTime() < Date.now()) {
      console.warn(`[Google Drive OAuth] OAuth state validation failed: session ${stateRow.id} expired.`);
      await supabaseAdmin
        .from('google_drive_oauth_states')
        .update({ status: 'expired', error_message: 'OAuth session expired.' })
        .eq('id', stateRow.id);
      return redirectWithError('Google OAuth session expired. Please try again.');
    }

    console.log(`[Google Drive OAuth] OAuth state validation successful (oauthId=${stateRow.id}, mode=${stateRow.mode}).`);

    if (oauthError) {
      const msg = oauthErrorDesc || oauthError || 'Authorization cancelled by user.';
      console.warn(`[Google Drive OAuth] Google authorization returned error (oauthId=${stateRow.id}): ${msg}`);
      await supabaseAdmin
        .from('google_drive_oauth_states')
        .update({ status: 'failed', error_message: String(msg) })
        .eq('id', stateRow.id);
      return redirectWithError(`Google authorization was not completed: ${msg}`);
    }

    if (!code || typeof code !== 'string') {
      console.warn(`[Google Drive OAuth] Missing authorization code in callback (oauthId=${stateRow.id}).`);
      await supabaseAdmin
        .from('google_drive_oauth_states')
        .update({ status: 'failed', error_message: 'Missing authorization code.' })
        .eq('id', stateRow.id);
      return redirectWithError('Missing authorization code from Google.');
    }

    // Exchange authorization code for tokens
    const tokens = await exchangeCodeForTokens(code);
    if (!tokens.refresh_token) {
      console.error(`[Google Drive OAuth] Token exchange succeeded without offline refresh token (oauthId=${stateRow.id}).`);
      await supabaseAdmin
        .from('google_drive_oauth_states')
        .update({
          status: 'failed',
          error_message: 'Google did not issue a refresh token for offline access.'
        })
        .eq('id', stateRow.id);
      return redirectWithError(
        'Google did not return an offline refresh token. Please remove prior app access in Google Account permissions and reconnect with Consent enabled.'
      );
    }

    console.log(`[Google Drive OAuth] Token exchange successful (oauthId=${stateRow.id}).`);

    // Verify account email, storage quota, root folder creation, and live write access
    const verification = await verifyFullDriveConnection(tokens.access_token);
    console.log(
      `[Google Drive OAuth] Google account and Drive root folder verification successful (oauthId=${stateRow.id}, email=${verification.email}, rootFolderId=${verification.rootFolderId}).`
    );

    const encryptedRefreshToken = encryptSecret(tokens.refresh_token);
    const confirmationExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Stage verified connection details without deactivating the previous account
    const { error: stageErr } = await supabaseAdmin
      .from('google_drive_oauth_states')
      .update({
        status: 'verified_pending_confirm',
        new_gmail_address: verification.email,
        encrypted_refresh_token: encryptedRefreshToken,
        verified_root_folder_id: verification.rootFolderId,
        storage_quota_limit: verification.storageQuotaLimit,
        storage_quota_usage: verification.storageQuotaUsage,
        scopes: tokens.scope || null,
        expires_at: confirmationExpiresAt
      })
      .eq('id', stateRow.id);

    if (stageErr) {
      console.error(`[Google Drive OAuth] Failed saving pending connection (oauthId=${stateRow.id}): ${stageErr.message}`);
      return redirectWithError(`Failed staging verified Google Drive connection: ${stageErr.message}`);
    }

    console.log(
      `[Google Drive OAuth] Pending connection saved successfully (oauthId=${stateRow.id}, status=verified_pending_confirm). Redirecting to ${returnOrigin}/settings.`
    );

    const params = new URLSearchParams({
      drive_oauth: 'verified',
      oauth_id: stateRow.id,
      mode: stateRow.mode
    });
    return res.redirect(`${returnOrigin}/settings?${params.toString()}`);
  } catch (err) {
    console.error('[Google Drive OAuth] Callback processing failed:', err.message);
    if (state && typeof state === 'string') {
      await supabaseAdmin
        .from('google_drive_oauth_states')
        .update({ status: 'failed', error_message: err.message })
        .eq('state_token', state)
        .eq('status', 'initiated');
    }
    return redirectWithError(err.message || 'Failed verifying Google Drive connection.');
  }
});

// GET /api/google-drive/oauth/pending/:oauthId - Admin retrieves verified pending switch details (no tokens)
router.get('/oauth/pending/:oauthId', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const { oauthId } = req.params;
    const { data: stateRow, error } = await supabaseAdmin
      .from('google_drive_oauth_states')
      .select('id, admin_id, mode, previous_connection_id, previous_gmail_address, new_gmail_address, verified_root_folder_id, storage_quota_limit, storage_quota_usage, status, expires_at')
      .eq('id', oauthId)
      .maybeSingle();

    if (error || !stateRow) {
      return res.status(404).json({ success: false, error: 'Pending OAuth verification session not found.' });
    }

    if (stateRow.admin_id !== req.profile.id) {
      return res.status(403).json({ success: false, error: 'Forbidden: OAuth verification session belongs to another administrator.' });
    }

    if (stateRow.status !== 'verified_pending_confirm') {
      return res.status(400).json({ success: false, error: `OAuth verification session is no longer pending confirmation (status: ${stateRow.status}).` });
    }

    if (new Date(stateRow.expires_at).getTime() < Date.now()) {
      await supabaseAdmin
        .from('google_drive_oauth_states')
        .update({ status: 'expired', error_message: 'OAuth verification session expired.' })
        .eq('id', stateRow.id);
      return res.status(410).json({ success: false, error: 'OAuth verification session expired. Please restart the connection flow.' });
    }

    const cfg = getGoogleOAuthConfig();
    console.log(`[Google Drive OAuth] Pending connection details fetched (oauthId=${stateRow.id}, email=${stateRow.new_gmail_address}).`);

    return res.json({
      success: true,
      pending: {
        oauthId: stateRow.id,
        mode: stateRow.mode,
        previousGmailAddress: stateRow.previous_gmail_address || null,
        newGmailAddress: stateRow.new_gmail_address,
        rootFolderName: cfg.rootFolderName,
        rootFolderId: stateRow.verified_root_folder_id,
        storageQuotaLimit: stateRow.storage_quota_limit !== null ? Number(stateRow.storage_quota_limit) : null,
        storageQuotaUsage: stateRow.storage_quota_usage !== null ? Number(stateRow.storage_quota_usage) : null
      }
    });
  } catch (err) {
    console.error('Error loading pending OAuth session:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve pending OAuth verification details.' });
  }
});

// POST /api/google-drive/oauth/confirm - Admin explicitly confirms activating/switching to verified Google account
router.post('/oauth/confirm', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const oauthId = req.body?.oauthId;
    if (!oauthId) {
      return res.status(400).json({ success: false, error: 'oauthId is required.' });
    }

    console.log(`[Google Drive OAuth] Confirmation request received (oauthId=${oauthId}, adminId=${req.profile.id}).`);

    const { data: stateRow, error: stateErr } = await supabaseAdmin
      .from('google_drive_oauth_states')
      .select('*')
      .eq('id', oauthId)
      .maybeSingle();

    if (stateErr || !stateRow) {
      console.warn(`[Google Drive OAuth] Confirmation failed: session not found (oauthId=${oauthId}).`);
      return res.status(404).json({ success: false, error: 'Verified OAuth session not found.' });
    }

    if (stateRow.admin_id !== req.profile.id) {
      console.warn(`[Google Drive OAuth] Confirmation forbidden: admin mismatch (oauthId=${oauthId}).`);
      return res.status(403).json({ success: false, error: 'Forbidden: Only the administrator who authorized the connection can confirm it.' });
    }

    if (stateRow.status !== 'verified_pending_confirm') {
      console.warn(`[Google Drive OAuth] Confirmation rejected: invalid status "${stateRow.status}" (oauthId=${oauthId}).`);
      return res.status(400).json({ success: false, error: `Cannot confirm OAuth session in status "${stateRow.status}".` });
    }

    if (new Date(stateRow.expires_at).getTime() < Date.now()) {
      console.warn(`[Google Drive OAuth] Confirmation failed: session expired (oauthId=${oauthId}).`);
      await supabaseAdmin
        .from('google_drive_oauth_states')
        .update({ status: 'expired' })
        .eq('id', stateRow.id);
      return res.status(410).json({ success: false, error: 'OAuth confirmation window expired. Previous account remains active.' });
    }

    // Re-test refresh token & Drive root folder BEFORE deactivating the previous connection
    const accessToken = await refreshAccessTokenFromEncrypted(stateRow.encrypted_refresh_token);
    const reVerified = await verifyFullDriveConnection(accessToken);
    console.log(`[Google Drive OAuth] Token refresh & Drive verification succeeded on confirmation (oauthId=${oauthId}, email=${reVerified.email}).`);

    const nowIso = new Date().toISOString();
    const cfg = getGoogleOAuthConfig();

    // Fetch current active connection (if any) so we deactivate it only now that the new connection is verified
    const currentActive = await getActiveDriveConnection();

    if (currentActive) {
      const { error: deactErr } = await supabaseAdmin
        .from('google_drive_connections')
        .update({
          is_active: false,
          status: 'inactive',
          disconnected_by: req.profile.id,
          disconnected_at: nowIso,
          notes: `Switched to ${reVerified.email}`
        })
        .eq('id', currentActive.id);

      if (deactErr) {
        throw new Error(`Failed deactivating previous connection: ${deactErr.message}`);
      }
    }

    const { data: newConn, error: insertConnErr } = await supabaseAdmin
      .from('google_drive_connections')
      .insert({
        gmail_address: reVerified.email,
        encrypted_refresh_token: stateRow.encrypted_refresh_token,
        root_folder_id: reVerified.rootFolderId,
        root_folder_name: reVerified.rootFolderName || cfg.rootFolderName,
        root_folder_status: 'verified',
        storage_provider: 'google_drive',
        storage_quota_limit: reVerified.storageQuotaLimit,
        storage_quota_usage: reVerified.storageQuotaUsage,
        scopes: stateRow.scopes,
        status: 'active',
        is_active: true,
        connected_by: req.profile.id,
        connected_at: nowIso,
        last_verified_at: nowIso,
        switched_from_connection_id: currentActive?.id || stateRow.previous_connection_id || null
      })
      .select('id, gmail_address, storage_provider, root_folder_id, root_folder_name, root_folder_status, storage_quota_limit, storage_quota_usage, status, is_active, connected_at, last_verified_at')
      .single();

    if (insertConnErr || !newConn) {
      // Attempt to restore previous connection if inserting the new one failed
      if (currentActive) {
        await supabaseAdmin
          .from('google_drive_connections')
          .update({ is_active: true, status: 'active', disconnected_by: null, disconnected_at: null })
          .eq('id', currentActive.id);
      }
      throw new Error(insertConnErr?.message || 'Failed activating new Google Drive connection.');
    }

    await supabaseAdmin
      .from('google_drive_oauth_states')
      .update({
        status: 'confirmed',
        confirmed_at: nowIso,
        encrypted_refresh_token: null
      })
      .eq('id', stateRow.id);

    console.log(
      `[Google Drive OAuth] Google Drive connection activated successfully (connectionId=${newConn.id}, email=${newConn.gmail_address}, rootFolderId=${newConn.root_folder_id}).`
    );

    // Trigger any queued Drive transfers in the background
    setTimeout(() => {
      runPendingDriveTransfers()
        .then((syncRes) => {
          if (!syncRes?.skipped) {
            console.log('[Google Drive] Post-connection queued document sync finished.');
          }
        })
        .catch((syncErr) => {
          console.error('[Google Drive] Post-connection queued document sync error:', syncErr.message);
        });
    }, 100);

    return res.json({
      success: true,
      message: currentActive
        ? `Google Drive storage switched from ${currentActive.gmail_address} to ${newConn.gmail_address}.`
        : `Google Drive connected successfully to ${newConn.gmail_address}.`,
      connection: sanitizeConnection(newConn)
    });
  } catch (err) {
    console.error('[Google Drive OAuth] Confirmation failed:', err.message);
    return res.status(400).json({
      success: false,
      error: err.message || 'Failed to activate new Google Drive connection. Any previous connection remains active.'
    });
  }
});

// POST /api/google-drive/oauth/cancel/:oauthId - Cancel pending account switch without affecting active connection
router.post('/oauth/cancel/:oauthId', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const { oauthId } = req.params;
    const { data: stateRow } = await supabaseAdmin
      .from('google_drive_oauth_states')
      .select('*')
      .eq('id', oauthId)
      .eq('admin_id', req.profile.id)
      .maybeSingle();

    if (stateRow && stateRow.status === 'verified_pending_confirm') {
      const activeConn = await getActiveDriveConnection();
      // Only revoke if it's a different account than the active one so we don't revoke active grants
      if (stateRow.encrypted_refresh_token && activeConn?.gmail_address !== stateRow.new_gmail_address) {
        await revokeEncryptedRefreshToken(stateRow.encrypted_refresh_token);
      }
      await supabaseAdmin
        .from('google_drive_oauth_states')
        .update({ status: 'cancelled', encrypted_refresh_token: null })
        .eq('id', stateRow.id);
      console.log(`[Google Drive OAuth] Pending OAuth connection cancelled (oauthId=${oauthId}).`);
    }

    return res.json({
      success: true,
      message: stateRow?.mode === 'switch'
        ? 'Account switch cancelled. Your existing Google Drive connection remains active.'
        : 'Google Drive connection cancelled.'
    });
  } catch (err) {
    console.error('Error cancelling pending OAuth session:', err);
    return res.status(500).json({ success: false, error: 'Failed to cancel pending OAuth session.' });
  }
});

// POST /api/google-drive/verify - Admin tests & refreshes current active Google Drive connection
router.post('/verify', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const activeConn = await getActiveDriveConnection();
    if (!activeConn) {
      return res.status(404).json({ success: false, error: 'No active Google Drive account is connected.' });
    }

    const accessToken = await refreshAccessTokenFromEncrypted(activeConn.encrypted_refresh_token);
    const verified = await verifyFullDriveConnection(accessToken);
    const nowIso = new Date().toISOString();

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('google_drive_connections')
      .update({
        gmail_address: verified.email,
        root_folder_id: verified.rootFolderId,
        root_folder_name: verified.rootFolderName,
        root_folder_status: 'verified',
        storage_quota_limit: verified.storageQuotaLimit,
        storage_quota_usage: verified.storageQuotaUsage,
        last_verified_at: nowIso
      })
      .eq('id', activeConn.id)
      .select('id, gmail_address, storage_provider, root_folder_id, root_folder_name, root_folder_status, storage_quota_limit, storage_quota_usage, status, is_active, connected_at, last_verified_at')
      .single();

    if (updateErr) {
      throw new Error(updateErr.message);
    }

    console.log(`[Google Drive] Active connection verified (connectionId=${activeConn.id}, email=${verified.email}).`);

    return res.json({
      success: true,
      message: `Verified Google Drive connection for ${verified.email} and root folder "${verified.rootFolderName}".`,
      connection: sanitizeConnection(updated)
    });
  } catch (err) {
    console.error('Error verifying Google Drive connection:', err.message);
    return res.status(400).json({
      success: false,
      error: `Google Drive verification failed: ${err.message}`
    });
  }
});

// POST /api/google-drive/disconnect - Admin disconnects central Google Drive account
router.post('/disconnect', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const activeConn = await getActiveDriveConnection();
    if (!activeConn) {
      return res.status(404).json({ success: false, error: 'No active Google Drive account is connected.' });
    }

    const nowIso = new Date().toISOString();
    const { error: updErr } = await supabaseAdmin
      .from('google_drive_connections')
      .update({
        is_active: false,
        status: 'disconnected',
        disconnected_by: req.profile.id,
        disconnected_at: nowIso,
        notes: 'Disconnected by administrator'
      })
      .eq('id', activeConn.id);

    if (updErr) {
      throw new Error(updErr.message);
    }

    // Best-effort token revocation
    await revokeEncryptedRefreshToken(activeConn.encrypted_refresh_token);

    console.log(`[Google Drive] Account disconnected (connectionId=${activeConn.id}, email=${activeConn.gmail_address}).`);

    return res.json({
      success: true,
      message: `Disconnected Google Drive account ${activeConn.gmail_address}. Existing documents remain safely stored in that Drive.`
    });
  } catch (err) {
    console.error('Error disconnecting Google Drive:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to disconnect Google Drive account.' });
  }
});

// GET /api/google-drive/transfers - Admin inspects document transfer queue & failures
router.get('/transfers', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const [{ data: propDocs }, { data: setDocs }] = await Promise.all([
      supabaseAdmin
        .from('proposal_documents')
        .select('id, proposal_id, original_filename, transfer_status, transfer_attempts, last_attempt_at, transferred_at, verified_at, last_error, drive_filename, drive_account_email, proposals:proposal_id(id, proposal_number, title, status)')
        .order('updated_at', { ascending: false })
        .limit(50),
      supabaseAdmin
        .from('settlement_documents')
        .select('id, settlement_id, original_filename, transfer_status, transfer_attempts, last_attempt_at, transferred_at, verified_at, last_error, drive_filename, drive_account_email, settlements:settlement_id(id, status, proposals:proposal_id(id, proposal_number, title))')
        .order('updated_at', { ascending: false })
        .limit(50)
    ]);

    const items = [
      ...(propDocs || []).map((d) => ({
        kind: 'proposal',
        documentId: d.id,
        parentId: d.proposal_id,
        proposalNumber: d.proposals?.proposal_number || d.proposal_id,
        title: d.proposals?.title || 'Proposal',
        parentStatus: d.proposals?.status || '',
        originalFilename: d.original_filename,
        driveFilename: d.drive_filename || null,
        driveAccountEmail: d.drive_account_email || null,
        transferStatus: d.transfer_status,
        transferAttempts: Number(d.transfer_attempts || 0),
        lastAttemptAt: d.last_attempt_at,
        transferredAt: d.transferred_at,
        lastError: d.last_error || null
      })),
      ...(setDocs || []).map((d) => ({
        kind: 'settlement',
        documentId: d.id,
        parentId: d.settlement_id,
        proposalNumber: d.settlements?.proposals?.proposal_number || d.settlement_id,
        title: d.settlements?.proposals?.title || 'Settlement',
        parentStatus: d.settlements?.status || '',
        originalFilename: d.original_filename,
        driveFilename: d.drive_filename || null,
        driveAccountEmail: d.drive_account_email || null,
        transferStatus: d.transfer_status,
        transferAttempts: Number(d.transfer_attempts || 0),
        lastAttemptAt: d.last_attempt_at,
        transferredAt: d.transferred_at,
        lastError: d.last_error || null
      }))
    ];

    return res.json({ success: true, transfers: items });
  } catch (err) {
    console.error('Error listing Google Drive transfers:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve Google Drive transfer logs.' });
  }
});

// POST /api/google-drive/transfers/retry - Admin retries failed/queued Google Drive transfers
router.post('/transfers/retry', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const activeConn = await getActiveDriveConnection();
    if (!activeConn) {
      return res.status(400).json({
        success: false,
        error: 'Cannot retry transfer: No active Google Drive account is connected.'
      });
    }

    const { kind, parentId } = req.body || {};

    if (kind === 'proposal' && parentId) {
      const result = await transferProposalDocumentsToDrive(parentId);
      return res.json({ success: true, result });
    }

    if (kind === 'settlement' && parentId) {
      const result = await transferSettlementDocumentsToDrive(parentId);
      return res.json({ success: true, result });
    }

    const batchResult = await runPendingDriveTransfers({ manual: true });
    return res.json({ success: true, ...batchResult });
  } catch (err) {
    console.error('Error retrying Google Drive transfers:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed retrying Google Drive transfers.' });
  }
});

export default router;
