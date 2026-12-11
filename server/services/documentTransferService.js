import { supabaseAdmin } from '../supabaseClient.js';
import {
  allocateUniqueDriveFilename,
  downloadDriveFileResponse,
  ensureProposalReferenceFolder,
  listDriveFolderFiles,
  refreshAccessTokenFromEncrypted,
  uploadFileToDrive,
  verifyUploadedDriveFile
} from './googleDriveService.js';

function getExtension(filename) {
  const parts = String(filename || '').split('.');
  return parts.length > 1 ? parts.pop().toLowerCase() : 'pdf';
}

export async function getActiveDriveConnection() {
  const { data, error } = await supabaseAdmin
    .from('google_drive_connections')
    .select('*')
    .eq('is_active', true)
    .eq('status', 'active')
    .maybeSingle();

  if (error) {
    // Table may not exist yet before SQL migration is executed
    if (error.code === '42P01' || /does not exist/i.test(error.message || '')) {
      return null;
    }
    throw new Error(`Database error loading Google Drive connection: ${error.message}`);
  }

  return data || null;
}

async function downloadFromSupabaseStorage(bucket, storagePath) {
  const { data, error } = await supabaseAdmin.storage
    .from(bucket)
    .download(storagePath);

  if (error || !data) {
    throw new Error(`Failed reading temporary file from Supabase Storage (${bucket}/${storagePath}): ${error?.message || 'Empty response'}`);
  }

  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Transfers all pending/failed proposal documents for an Approved proposal to Google Drive.
 * Never throws or rolls back the completed financial approval.
 */
export async function transferProposalDocumentsToDrive(proposalId) {
  const summary = {
    proposalId,
    status: 'completed',
    transferredCount: 0,
    failedCount: 0,
    skippedCount: 0,
    errors: []
  };

  try {
    const { data: proposal, error: propErr } = await supabaseAdmin
      .from('proposals')
      .select('id, proposal_number, status, category, event_details, academic_years:academic_year_id(id, academic_year), budget_categories:category_id(id, name)')
      .eq('id', proposalId)
      .maybeSingle();

    if (propErr || !proposal) {
      return { ...summary, status: 'not_found' };
    }

    const normStatus = String(proposal.status || '').toLowerCase();
    if (normStatus !== 'approved' && normStatus !== 'accepted') {
      return { ...summary, status: 'skipped_not_approved' };
    }

    const { data: docs, error: docsErr } = await supabaseAdmin
      .from('proposal_documents')
      .select('*')
      .eq('proposal_id', proposalId)
      .in('transfer_status', ['pending_approval', 'queued', 'failed'])
      .is('drive_file_id', null)
      .order('uploaded_at', { ascending: true });

    if (docsErr) {
      if (docsErr.code === '42P01' || /does not exist/i.test(docsErr.message || '')) {
        return { ...summary, status: 'skipped_migration_pending' };
      }
      throw new Error(docsErr.message);
    }

    if (!docs || docs.length === 0) {
      return { ...summary, status: 'nothing_to_transfer' };
    }

    const activeConn = await getActiveDriveConnection();
    if (!activeConn) {
      await supabaseAdmin
        .from('proposal_documents')
        .update({
          transfer_status: 'queued',
          last_error: 'No active Google Drive account connected. Connect a Google account in Admin Settings to sync.'
        })
        .in('id', docs.map((d) => d.id));

      return {
        ...summary,
        status: 'queued_no_connection',
        skippedCount: docs.length,
        errors: ['No active Google Drive account connected.']
      };
    }

    let accessToken;
    try {
      accessToken = await refreshAccessTokenFromEncrypted(activeConn.encrypted_refresh_token);
    } catch (tokenErr) {
      await supabaseAdmin
        .from('proposal_documents')
        .update({
          transfer_status: 'failed',
          last_attempt_at: new Date().toISOString(),
          last_error: tokenErr.message
        })
        .in('id', docs.map((d) => d.id));

      if (/invalid_grant/i.test(tokenErr.message || '')) {
        await supabaseAdmin
          .from('google_drive_connections')
          .update({ status: 'revoked', root_folder_status: 'error', notes: tokenErr.message })
          .eq('id', activeConn.id);
      }

      return {
        ...summary,
        status: 'failed',
        failedCount: docs.length,
        errors: [tokenErr.message]
      };
    }

    const ayLabel = proposal.academic_years?.academic_year || 'General';
    const catName = proposal.budget_categories?.name || proposal.category || 'Other';
    const folderInfo = await ensureProposalReferenceFolder({
      accessToken,
      connectionId: activeConn.id,
      rootFolderId: activeConn.root_folder_id,
      academicYearLabel: ayLabel,
      categoryName: catName,
      referenceId: proposal.proposal_number || proposal.id,
      proposalId: proposal.id
    });

    const existingDriveFiles = await listDriveFolderFiles(accessToken, folderInfo.referenceFolderId);
    const reservedNames = new Set(existingDriveFiles.map((f) => f.name).filter(Boolean));

    for (const doc of docs) {
      // Atomically claim document so concurrent requests cannot upload duplicates
      const { data: claimed } = await supabaseAdmin
        .from('proposal_documents')
        .update({
          transfer_status: 'uploading',
          last_attempt_at: new Date().toISOString(),
          transfer_attempts: Number(doc.transfer_attempts || 0) + 1
        })
        .eq('id', doc.id)
        .in('transfer_status', ['pending_approval', 'queued', 'failed'])
        .is('drive_file_id', null)
        .select('*')
        .maybeSingle();

      if (!claimed) {
        summary.skippedCount += 1;
        continue;
      }

      try {
        const buffer = await downloadFromSupabaseStorage(claimed.storage_bucket, claimed.storage_path);
        const ext = getExtension(claimed.original_filename);
        const targetFilename = allocateUniqueDriveFilename({
          existingNames: reservedNames,
          refStem: folderInfo.refFolderName,
          docKind: 'proposal',
          ext
        });

        const uploaded = await uploadFileToDrive({
          accessToken,
          parentFolderId: folderInfo.referenceFolderId,
          filename: targetFilename,
          mimeType: claimed.mime_type,
          buffer
        });

        reservedNames.add(targetFilename);

        await supabaseAdmin
          .from('proposal_documents')
          .update({ transfer_status: 'verifying' })
          .eq('id', claimed.id);

        const verified = await verifyUploadedDriveFile({
          accessToken,
          fileId: uploaded.id,
          expectedParentId: folderInfo.referenceFolderId,
          expectedSize: buffer.length
        });

        const nowIso = new Date().toISOString();

        const { error: updateErr } = await supabaseAdmin
          .from('proposal_documents')
          .update({
            drive_connection_id: activeConn.id,
            drive_account_email: activeConn.gmail_address,
            drive_root_folder_id: folderInfo.rootFolderId,
            drive_year_folder_id: folderInfo.yearFolderId,
            drive_category_folder_id: folderInfo.categoryFolderId,
            drive_reference_folder_id: folderInfo.referenceFolderId,
            drive_file_id: verified.id,
            drive_filename: verified.name || targetFilename,
            drive_mime_type: verified.mimeType || claimed.mime_type,
            drive_file_size: verified.size ? Number(verified.size) : buffer.length,
            drive_md5_checksum: verified.md5Checksum || null,
            transfer_status: 'completed',
            transferred_at: nowIso,
            verified_at: nowIso,
            last_error: null
          })
          .eq('id', claimed.id);

        if (updateErr) {
          throw new Error(`Failed recording Google Drive metadata in Supabase: ${updateErr.message}`);
        }

        // Delete temporary Supabase Storage file ONLY after Google Drive upload + metadata save succeed
        const { error: removeErr } = await supabaseAdmin.storage
          .from(claimed.storage_bucket)
          .remove([claimed.storage_path]);

        if (!removeErr) {
          await supabaseAdmin
            .from('proposal_documents')
            .update({ supabase_deleted_at: new Date().toISOString() })
            .eq('id', claimed.id);
        } else {
          console.warn(`Supabase temp cleanup warning (${claimed.storage_path}):`, removeErr.message);
        }

        // Sync proposal event_details.documentDetails status (never expose public Drive URL)
        if (claimed.document_type === 'approval_letter') {
          const existingEvt = (proposal.event_details && typeof proposal.event_details === 'object') ? proposal.event_details : {};
          const existingDocDetails = (existingEvt.documentDetails && typeof existingEvt.documentDetails === 'object') ? existingEvt.documentDetails : {};
          await supabaseAdmin
            .from('proposals')
            .update({
              event_details: {
                ...existingEvt,
                documentDetails: {
                  ...existingDocDetails,
                  storageStatus: 'google_drive_verified',
                  driveFilename: verified.name || targetFilename,
                  syncedAt: nowIso
                }
              }
            })
            .eq('id', proposal.id);
        }

        summary.transferredCount += 1;
      } catch (docErr) {
        console.error(`Proposal document Drive transfer error (${claimed.id}):`, docErr.message);
        await supabaseAdmin
          .from('proposal_documents')
          .update({
            transfer_status: 'failed',
            last_error: docErr.message
          })
          .eq('id', claimed.id);
        summary.failedCount += 1;
        summary.errors.push(`${claimed.original_filename}: ${docErr.message}`);
      }
    }

    summary.status = summary.failedCount > 0 ? (summary.transferredCount > 0 ? 'partial' : 'failed') : 'completed';
    return summary;
  } catch (err) {
    console.error('transferProposalDocumentsToDrive unexpected error:', err.message);
    return {
      ...summary,
      status: 'failed',
      errors: [...summary.errors, err.message]
    };
  }
}

/**
 * Transfers all pending/failed settlement documents for an Accepted settlement to Google Drive.
 * Never throws or reverses an already completed financial settlement transaction.
 */
export async function transferSettlementDocumentsToDrive(settlementId) {
  const summary = {
    settlementId,
    status: 'completed',
    transferredCount: 0,
    failedCount: 0,
    skippedCount: 0,
    errors: []
  };

  try {
    const { data: settlement, error: setErr } = await supabaseAdmin
      .from('settlements')
      .select(`
        id, status, proposal_id, academic_year_id, category_id,
        proposals:proposal_id(id, proposal_number, category, academic_year_id, category_id),
        academic_years:academic_year_id(id, academic_year),
        budget_categories:category_id(id, name)
      `)
      .eq('id', settlementId)
      .maybeSingle();

    if (setErr || !settlement) {
      return { ...summary, status: 'not_found' };
    }

    if (settlement.status !== 'Accepted') {
      return { ...summary, status: 'skipped_not_accepted' };
    }

    const { data: docs, error: docsErr } = await supabaseAdmin
      .from('settlement_documents')
      .select('*')
      .eq('settlement_id', settlementId)
      .in('transfer_status', ['pending_approval', 'queued', 'failed'])
      .is('drive_file_id', null)
      .order('uploaded_at', { ascending: true });

    if (docsErr) {
      throw new Error(docsErr.message);
    }

    if (!docs || docs.length === 0) {
      return { ...summary, status: 'nothing_to_transfer' };
    }

    const activeConn = await getActiveDriveConnection();
    if (!activeConn) {
      await supabaseAdmin
        .from('settlement_documents')
        .update({
          transfer_status: 'queued',
          last_error: 'No active Google Drive account connected. Connect a Google account in Admin Settings to sync.'
        })
        .in('id', docs.map((d) => d.id));

      return {
        ...summary,
        status: 'queued_no_connection',
        skippedCount: docs.length,
        errors: ['No active Google Drive account connected.']
      };
    }

    let accessToken;
    try {
      accessToken = await refreshAccessTokenFromEncrypted(activeConn.encrypted_refresh_token);
    } catch (tokenErr) {
      await supabaseAdmin
        .from('settlement_documents')
        .update({
          transfer_status: 'failed',
          last_attempt_at: new Date().toISOString(),
          last_error: tokenErr.message
        })
        .in('id', docs.map((d) => d.id));

      if (/invalid_grant/i.test(tokenErr.message || '')) {
        await supabaseAdmin
          .from('google_drive_connections')
          .update({ status: 'revoked', root_folder_status: 'error', notes: tokenErr.message })
          .eq('id', activeConn.id);
      }

      return {
        ...summary,
        status: 'failed',
        failedCount: docs.length,
        errors: [tokenErr.message]
      };
    }

    let ayLabel = settlement.academic_years?.academic_year || '';
    if (!ayLabel && settlement.proposals?.academic_year_id) {
      const { data: ayRow } = await supabaseAdmin
        .from('academic_years')
        .select('academic_year')
        .eq('id', settlement.proposals.academic_year_id)
        .maybeSingle();
      ayLabel = ayRow?.academic_year || '';
    }

    let catName = settlement.budget_categories?.name || settlement.proposals?.category || '';
    if (!catName && settlement.proposals?.category_id) {
      const { data: catRow } = await supabaseAdmin
        .from('budget_categories')
        .select('name')
        .eq('id', settlement.proposals.category_id)
        .maybeSingle();
      catName = catRow?.name || '';
    }

    const prop = settlement.proposals || {};
    const folderInfo = await ensureProposalReferenceFolder({
      accessToken,
      connectionId: activeConn.id,
      rootFolderId: activeConn.root_folder_id,
      academicYearLabel: ayLabel || 'General',
      categoryName: catName || 'Other',
      referenceId: prop.proposal_number || prop.id || settlement.proposal_id,
      proposalId: prop.id || settlement.proposal_id
    });

    const existingDriveFiles = await listDriveFolderFiles(accessToken, folderInfo.referenceFolderId);
    const reservedNames = new Set(existingDriveFiles.map((f) => f.name).filter(Boolean));

    for (const doc of docs) {
      const { data: claimed } = await supabaseAdmin
        .from('settlement_documents')
        .update({
          transfer_status: 'uploading',
          last_attempt_at: new Date().toISOString(),
          transfer_attempts: Number(doc.transfer_attempts || 0) + 1
        })
        .eq('id', doc.id)
        .in('transfer_status', ['pending_approval', 'queued', 'failed'])
        .is('drive_file_id', null)
        .select('*')
        .maybeSingle();

      if (!claimed) {
        summary.skippedCount += 1;
        continue;
      }

      try {
        const buffer = await downloadFromSupabaseStorage(claimed.storage_bucket, claimed.storage_path);
        const ext = getExtension(claimed.original_filename);
        const targetFilename = allocateUniqueDriveFilename({
          existingNames: reservedNames,
          refStem: folderInfo.refFolderName,
          docKind: 'settlement',
          ext
        });

        const uploaded = await uploadFileToDrive({
          accessToken,
          parentFolderId: folderInfo.referenceFolderId,
          filename: targetFilename,
          mimeType: claimed.mime_type,
          buffer
        });

        reservedNames.add(targetFilename);

        await supabaseAdmin
          .from('settlement_documents')
          .update({ transfer_status: 'verifying' })
          .eq('id', claimed.id);

        const verified = await verifyUploadedDriveFile({
          accessToken,
          fileId: uploaded.id,
          expectedParentId: folderInfo.referenceFolderId,
          expectedSize: buffer.length
        });

        const nowIso = new Date().toISOString();

        const { error: updateErr } = await supabaseAdmin
          .from('settlement_documents')
          .update({
            drive_connection_id: activeConn.id,
            drive_account_email: activeConn.gmail_address,
            drive_root_folder_id: folderInfo.rootFolderId,
            drive_year_folder_id: folderInfo.yearFolderId,
            drive_category_folder_id: folderInfo.categoryFolderId,
            drive_reference_folder_id: folderInfo.referenceFolderId,
            drive_file_id: verified.id,
            drive_filename: verified.name || targetFilename,
            drive_mime_type: verified.mimeType || claimed.mime_type,
            drive_file_size: verified.size ? Number(verified.size) : buffer.length,
            drive_md5_checksum: verified.md5Checksum || null,
            transfer_status: 'completed',
            transferred_at: nowIso,
            verified_at: nowIso,
            last_error: null
          })
          .eq('id', claimed.id);

        if (updateErr) {
          throw new Error(`Failed recording Google Drive metadata in Supabase: ${updateErr.message}`);
        }

        // Remove temporary Supabase file ONLY after verified Drive upload & metadata update
        const { error: removeErr } = await supabaseAdmin.storage
          .from(claimed.storage_bucket)
          .remove([claimed.storage_path]);

        if (!removeErr) {
          await supabaseAdmin
            .from('settlement_documents')
            .update({ supabase_deleted_at: new Date().toISOString() })
            .eq('id', claimed.id);
        } else {
          console.warn(`Supabase temp cleanup warning (${claimed.storage_path}):`, removeErr.message);
        }

        summary.transferredCount += 1;
      } catch (docErr) {
        console.error(`Settlement document Drive transfer error (${claimed.id}):`, docErr.message);
        await supabaseAdmin
          .from('settlement_documents')
          .update({
            transfer_status: 'failed',
            last_error: docErr.message
          })
          .eq('id', claimed.id);
        summary.failedCount += 1;
        summary.errors.push(`${claimed.original_filename}: ${docErr.message}`);
      }
    }

    summary.status = summary.failedCount > 0 ? (summary.transferredCount > 0 ? 'partial' : 'failed') : 'completed';
    return summary;
  } catch (err) {
    console.error('transferSettlementDocumentsToDrive unexpected error:', err.message);
    return {
      ...summary,
      status: 'failed',
      errors: [...summary.errors, err.message]
    };
  }
}

/**
 * Background / manual retry runner for all queued or failed documents belonging to
 * already-approved proposals or already-accepted settlements.
 */
export async function runPendingDriveTransfers({ manual = false } = {}) {
  try {
    const activeConn = await getActiveDriveConnection();
    if (!activeConn) {
      return { skipped: true, reason: 'No active Google Drive connection.' };
    }

    // Also recover stale 'uploading'/'verifying' rows stuck for > 10 minutes after a crash
    const staleCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    await Promise.allSettled([
      supabaseAdmin
        .from('proposal_documents')
        .update({ transfer_status: 'failed', last_error: 'Recovered after interrupted transfer.' })
        .in('transfer_status', ['uploading', 'verifying'])
        .is('drive_file_id', null)
        .lt('last_attempt_at', staleCutoff),
      supabaseAdmin
        .from('settlement_documents')
        .update({ transfer_status: 'failed', last_error: 'Recovered after interrupted transfer.' })
        .in('transfer_status', ['uploading', 'verifying'])
        .is('drive_file_id', null)
        .lt('last_attempt_at', staleCutoff)
    ]);

    const maxAttempts = manual ? 50 : 8;

    const [{ data: pendingPropDocs }, { data: pendingSetDocs }] = await Promise.all([
      supabaseAdmin
        .from('proposal_documents')
        .select('proposal_id, proposals!inner(status)')
        .in('transfer_status', ['pending_approval', 'queued', 'failed'])
        .is('drive_file_id', null)
        .lt('transfer_attempts', maxAttempts)
        .in('proposals.status', ['Approved', 'Accepted']),
      supabaseAdmin
        .from('settlement_documents')
        .select('settlement_id, settlements!inner(status)')
        .in('transfer_status', ['pending_approval', 'queued', 'failed'])
        .is('drive_file_id', null)
        .lt('transfer_attempts', maxAttempts)
        .eq('settlements.status', 'Accepted')
    ]);

    const propIds = [...new Set((pendingPropDocs || []).map((r) => r.proposal_id).filter(Boolean))];
    const setIds = [...new Set((pendingSetDocs || []).map((r) => r.settlement_id).filter(Boolean))];

    const results = { proposals: [], settlements: [] };

    for (const pid of propIds) {
      results.proposals.push(await transferProposalDocumentsToDrive(pid));
    }
    for (const sid of setIds) {
      results.settlements.push(await transferSettlementDocumentsToDrive(sid));
    }

    return { skipped: false, results };
  } catch (err) {
    console.warn('Pending Drive transfer sync notice:', err.message);
    return { skipped: true, error: err.message };
  }
}

/**
 * Helper to fetch an active access token for a specific Drive connection ID
 * (used when streaming documents from historical/current Drive connections).
 */
export async function getAccessTokenForConnection(connectionId) {
  const { data: conn, error } = await supabaseAdmin
    .from('google_drive_connections')
    .select('id, encrypted_refresh_token, gmail_address, status')
    .eq('id', connectionId)
    .maybeSingle();

  if (error || !conn) {
    throw new Error('Google Drive connection record for this document was not found.');
  }

  return refreshAccessTokenFromEncrypted(conn.encrypted_refresh_token);
}

/**
 * Fetches binary content for an authorized document from Google Drive (if archived)
 * or temporary Supabase Storage. Never exposes Drive credentials or URLs.
 */
export async function fetchDocumentBinaryContent(doc) {
  if (!doc) {
    throw new Error('Document record is required.');
  }

  if (doc.drive_file_id && doc.drive_connection_id) {
    try {
      const accessToken = await getAccessTokenForConnection(doc.drive_connection_id);
      const driveRes = await downloadDriveFileResponse(accessToken, doc.drive_file_id);
      const arr = await driveRes.arrayBuffer();
      return Buffer.from(arr);
    } catch (driveErr) {
      if (doc.storage_path && !doc.supabase_deleted_at) {
        return downloadFromSupabaseStorage(doc.storage_bucket, doc.storage_path);
      }
      throw driveErr;
    }
  }

  if (!doc.storage_path) {
    throw new Error('Document file is not available in temporary storage or Google Drive.');
  }

  return downloadFromSupabaseStorage(doc.storage_bucket, doc.storage_path);
}

