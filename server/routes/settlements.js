import express from 'express';
import { supabaseAdmin } from '../supabaseClient.js';
import { authenticateUser } from '../middleware/auth.js';
import { requireAdmin, requireAdminOrHod, requireFaculty, isAdminOrHodProfile } from '../middleware/roles.js';
import {
  fetchDocumentBinaryContent,
  transferSettlementDocumentsToDrive
} from '../services/documentTransferService.js';

const router = express.Router();

const SETTLEMENT_DOC_SELECT_BASE =
  'id, settlement_id, storage_path, original_filename, mime_type, file_size, uploaded_at, uploaded_by';
const SETTLEMENT_DOC_SELECT_FULL =
  `${SETTLEMENT_DOC_SELECT_BASE}, transfer_status, transfer_attempts, last_attempt_at, transferred_at, verified_at, supabase_deleted_at, last_error, drive_file_id, drive_filename, drive_account_email, drive_reference_folder_id`;

const STORAGE_BUCKET = 'settlement-evidence';
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file
const MAX_FILES_PER_SETTLEMENT = 10;

const ALLOWED_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'xls', 'xlsx', 'csv']);
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'text/plain' // Allowed only when paired with .csv extension
]);

function sanitizeFolderSegment(rawCategory) {
  const cleaned = String(rawCategory || '')
    .replace(/[/\\]+/g, '-')
    .replace(/[^a-zA-Z0-9 ._-]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 80);
  return cleaned || 'Other';
}

function sanitizeReferenceId(rawRef, fallbackId) {
  const source = String(rawRef || fallbackId || 'REF').trim();
  const cleaned = source
    .replace(/[/\\]+/g, '-')
    .replace(/[^a-zA-Z0-9 ._-]/g, '_')
    .replace(/-+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 120);
  return cleaned || 'REF';
}

function getFileExtension(filename) {
  const parts = String(filename || '').toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

async function listExistingFolderFiles(categoryFolder, refStem) {
  try {
    const { data, error } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .list(categoryFolder, { limit: 1000, search: refStem });
    if (error || !Array.isArray(data)) {
      return new Set();
    }
    return new Set(data.map((item) => item?.name).filter(Boolean));
  } catch {
    return new Set();
  }
}

function buildEvidenceFilename(refStem, ext, suffixIndex) {
  const safeExt = ext ? `.${ext}` : '';
  return suffixIndex === 0
    ? `${refStem}${safeExt}`
    : `${refStem} (${suffixIndex})${safeExt}`;
}

function normalizeMimeType(mimeType, ext) {
  const clean = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (clean === 'image/jpg') return 'image/jpeg';
  if (clean === 'application/csv' || (clean === 'text/plain' && ext === 'csv') || (!clean && ext === 'csv')) {
    return 'text/csv';
  }
  if (!clean) {
    const extMap = {
      pdf: 'application/pdf',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv'
    };
    return extMap[ext] || '';
  }
  return clean;
}

function parseAndValidateDocuments(rawFiles) {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    return { error: 'At least one supporting evidence document is mandatory.' };
  }
  if (rawFiles.length > MAX_FILES_PER_SETTLEMENT) {
    return { error: `You can upload at most ${MAX_FILES_PER_SETTLEMENT} evidence documents per settlement.` };
  }

  const parsedFiles = [];
  for (let i = 0; i < rawFiles.length; i++) {
    const file = rawFiles[i];
    if (!file || typeof file !== 'object') {
      return { error: `Invalid file entry at position ${i + 1}.` };
    }

    const originalName = String(file.filename || file.originalFilename || file.name || '').trim();
    if (!originalName) {
      return { error: `Missing filename for evidence document #${i + 1}.` };
    }

    const ext = getFileExtension(originalName);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return {
        error: `Unsupported file type for "${originalName}". Allowed formats: PDF, JPG, JPEG, PNG, WebP, XLS, XLSX, CSV.`
      };
    }

    const rawMime = String(file.mimeType || file.type || '').toLowerCase().split(';')[0].trim();
    if (rawMime && !ALLOWED_MIME_TYPES.has(rawMime)) {
      return {
        error: `Unsupported MIME type "${rawMime}" for "${originalName}".`
      };
    }
    if (rawMime === 'text/plain' && ext !== 'csv') {
      return {
        error: `File "${originalName}" has invalid MIME type "${rawMime}" for extension ".${ext}".`
      };
    }

    const normalizedMime = normalizeMimeType(rawMime, ext);
    if (!normalizedMime) {
      return { error: `Could not verify MIME type for "${originalName}".` };
    }

    const base64Input = String(file.base64 || file.content || '');
    const strippedBase64 = base64Input.includes(',') ? base64Input.split(',')[1] : base64Input;
    if (!strippedBase64) {
      return { error: `File "${originalName}" is empty.` };
    }

    const buffer = Buffer.from(strippedBase64, 'base64');
    if (!buffer || buffer.length === 0) {
      return { error: `File "${originalName}" could not be decoded or is empty.` };
    }
    if (buffer.length > MAX_FILE_SIZE_BYTES) {
      return { error: `File "${originalName}" exceeds the 10 MB size limit.` };
    }

    parsedFiles.push({
      originalFilename: originalName,
      ext,
      mimeType: normalizedMime,
      fileSize: buffer.length,
      buffer
    });
  }

  return { files: parsedFiles };
}

function formatSettlementRecord(s, { approvedTxnProposalIds = new Set(), categoryMap = new Map(), includeDriveMetadata = false } = {}) {
  const prop = s.proposals || {};
  const ay = s.academic_years || prop.academic_years || {};
  const cat = s.budget_categories || prop.budget_categories || categoryMap.get(s.category_id || prop.category_id) || {};
  const faculty = s.faculty_profile || prop.profiles || {};
  const reviewer = s.reviewer_profile || {};

  const approvedAmount = Number(s.approved_amount ?? prop.amount ?? 0);
  const actualAmount = Number(s.actual_amount ?? 0);
  const differenceAmount = s.difference_amount !== null && s.difference_amount !== undefined
    ? Number(s.difference_amount)
    : Number((actualAmount - approvedAmount).toFixed(2));

  const hasApprovedTransaction = approvedTxnProposalIds.has(s.proposal_id);
  const reservationStatus = prop.reservation_status || null;

  const docs = Array.isArray(s.settlement_documents) ? s.settlement_documents : [];

  return {
    id: s.id,
    proposalId: s.proposal_id,
    proposalNumber: prop.proposal_number || s.proposal_id,
    eventName: prop.title || 'Department Activity',
    programDate: prop.program_date || null,
    facultyId: s.faculty_id,
    facultyName: faculty.name || 'Faculty Member',
    facultyEmail: faculty.email || '',
    facultyEmployeeId: faculty.employee_id || '',
    academicYearId: s.academic_year_id || prop.academic_year_id || null,
    academicYear: ay.academic_year || ay.name || '',
    categoryId: s.category_id || prop.category_id || null,
    categoryName: cat.name || prop.category || 'Category',
    categoryAllocatedAmount: cat.allocated_amount !== undefined ? Number(cat.allocated_amount) : null,
    categorySpentAmount: cat.spent_amount !== undefined ? Number(cat.spent_amount) : null,
    subCategory: prop.sub_category || '',
    approvedAmount,
    actualAmount,
    differenceAmount,
    isOverBudget: actualAmount > approvedAmount,
    status: s.status,
    facultyRemarks: s.faculty_remarks || '',
    submittedAt: s.submitted_at || null,
    reviewedBy: s.reviewed_by || null,
    reviewerName: reviewer.name || null,
    acceptedAt: s.accepted_at || null,
    adminRemarks: s.admin_remarks || '',
    reservationReleased: s.reservation_released ?? null,
    isActive: Boolean(s.is_active),
    isHistoricalBackfill: Boolean(s.is_historical_backfill),
    proposalStatus: prop.status || 'Approved',
    proposalAcceptedAt: prop.accepted_at || null,
    proposalSettlementStatus: prop.settlement_status || 'pending',
    reservationStatus,
    reservationReconciledAt: prop.reservation_reconciled_at || null,
    reservationReconciliationNote: prop.reservation_reconciliation_note || '',
    hasApprovedTransaction,
    documents: docs.map((d) => {
      const baseDoc = {
        id: d.id,
        settlementId: d.settlement_id,
        storagePath: d.storage_path || null,
        originalFilename: d.original_filename,
        mimeType: d.mime_type,
        fileSize: Number(d.file_size || 0),
        uploadedAt: d.uploaded_at,
        uploadedBy: d.uploaded_by,
        transferStatus: d.transfer_status || 'pending_approval'
      };
      if (includeDriveMetadata) {
        return {
          ...baseDoc,
          driveFileId: d.drive_file_id || null,
          driveFilename: d.drive_filename || null,
          driveAccountEmail: d.drive_account_email || null,
          driveReferenceFolderId: d.drive_reference_folder_id || null,
          transferredAt: d.transferred_at || null,
          verifiedAt: d.verified_at || null,
          supabaseDeletedAt: d.supabase_deleted_at || null,
          lastError: d.last_error || null
        };
      }
      return baseDoc;
    }),
    createdAt: s.created_at,
    updatedAt: s.updated_at
  };
}

function mapFriendlyDatabaseError(err) {
  const msg = String(err?.message || err || 'Database operation failed.');
  if (msg.includes('Duplicate acceptance prevented') || msg.includes('Duplicate settlement prevented') || msg.includes('already been accepted') || msg.includes('already marked settled')) {
    return { status: 409, code: 'DUPLICATE_ACCEPTANCE', error: msg };
  }
  if (msg.includes('uq_settlements_one_active_per_proposal') || msg.includes('duplicate key')) {
    return { status: 409, code: 'DUPLICATE_SUBMISSION', error: 'An active settlement already exists for this proposal.' };
  }
  if (msg.includes('Authorization failure')) {
    return { status: 403, code: 'FORBIDDEN', error: msg };
  }
  if (msg.includes('not found')) {
    return { status: 404, code: 'NOT_FOUND', error: msg };
  }
  if (msg.includes('mandatory evidence') || msg.includes('Evidence') || msg.includes('Invalid') || msg.includes('cannot') || msg.includes('Cannot')) {
    return { status: 400, code: 'VALIDATION_ERROR', error: msg };
  }
  return { status: 400, code: 'SETTLEMENT_ERROR', error: msg };
}

// ==============================================================================
// FACULTY ENDPOINTS
// ==============================================================================

// GET /api/settlements/eligible - Faculty fetches their Approved proposals eligible for settlement
router.get('/eligible', authenticateUser, requireFaculty, async (req, res) => {
  try {
    if (req.profile.role !== 'faculty') {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only faculty users can access eligible faculty settlements.'
      });
    }
    const db = req.supabase;

    const { data: approvedProposals, error: propErr } = await db
      .from('proposals')
      .select('*, profiles:faculty_id(id, name, email), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name, allocated_amount, spent_amount)')
      .eq('faculty_id', req.profile.id)
      .eq('status', 'Approved')
      .order('accepted_at', { ascending: false, nullsFirst: false });

    if (propErr) {
      return res.status(400).json({ success: false, error: propErr.message });
    }

    const { data: activeSettlements, error: setErr } = await db
      .from('settlements')
      .select('id, proposal_id, status')
      .eq('faculty_id', req.profile.id)
      .eq('is_active', true);

    if (setErr && !setErr.message?.includes('does not exist')) {
      return res.status(400).json({ success: false, error: setErr.message });
    }

    const activeProposalIds = new Set((activeSettlements || []).map((s) => s.proposal_id));

    const eligible = (approvedProposals || [])
      .filter((p) => (p.settlement_status || 'pending').toLowerCase() !== 'settled' && !activeProposalIds.has(p.id))
      .map((p) => ({
        id: p.id,
        proposalNumber: p.proposal_number || p.id,
        title: p.title,
        academicYearId: p.academic_year_id,
        academicYear: p.academic_years?.academic_year || '',
        categoryId: p.category_id,
        category: p.category || p.budget_categories?.name || 'Department Activity',
        subCategory: p.sub_category || '',
        facultyId: p.faculty_id,
        facultyName: p.profiles?.name || req.profile.name,
        approvedAmount: Number(p.amount || 0),
        proposalStatus: p.status,
        settlementStatus: p.settlement_status || 'pending',
        programDate: p.program_date || null,
        acceptedAt: p.accepted_at || null
      }));

    return res.json({ success: true, proposals: eligible });
  } catch (err) {
    console.error('Error fetching eligible settlement proposals:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve eligible proposals for settlement.' });
  }
});

// GET /api/settlements/my - Faculty fetches their own settlement history & documents
router.get('/my', authenticateUser, requireFaculty, async (req, res) => {
  try {
    if (req.profile.role !== 'faculty') {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only faculty users can view personal faculty settlements.'
      });
    }
    const db = req.supabase;

    const buildMyQuery = (docCols) =>
      db
        .from('settlements')
        .select(`
          *,
          proposals:proposal_id(id, proposal_number, title, amount, status, settlement_status, accepted_at, program_date, sub_category, category, reservation_status, reservation_reconciled_at, reservation_reconciliation_note),
          academic_years:academic_year_id(id, academic_year),
          budget_categories:category_id(id, name, allocated_amount, spent_amount),
          faculty_profile:faculty_id(id, name, email, employee_id),
          reviewer_profile:reviewed_by(id, name, email),
          settlement_documents(${docCols})
        `)
        .eq('faculty_id', req.profile.id)
        .order('created_at', { ascending: false });

    let { data: rows, error } = await buildMyQuery(SETTLEMENT_DOC_SELECT_FULL);
    if (error && /column|does not exist/i.test(error.message || '')) {
      const fallback = await buildMyQuery(SETTLEMENT_DOC_SELECT_BASE);
      rows = fallback.data;
      error = fallback.error;
    }

    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }

    const settlements = (rows || []).map((s) => formatSettlementRecord(s));
    return res.json({ success: true, settlements });
  } catch (err) {
    console.error('Error fetching faculty settlements:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve your settlement submissions.' });
  }
});

// POST /api/settlements - Faculty submits a settlement with mandatory evidence documents
router.post('/', authenticateUser, requireFaculty, async (req, res) => {
  let createdSettlementId = null;
  const uploadedPaths = [];

  try {
    if (req.profile.role !== 'faculty') {
      return res.status(403).json({
        success: false,
        error: 'Only the faculty member who owns the proposal can submit its settlement.'
      });
    }

    const { proposalId, actualAmount, remarks, documents } = req.body;

    if (!proposalId) {
      return res.status(400).json({ success: false, error: 'Proposal ID is required.' });
    }

    const parsedAmount = Number(actualAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Actual expenditure amount must be greater than zero.' });
    }

    const fileValidation = parseAndValidateDocuments(documents);
    if (fileValidation.error) {
      return res.status(400).json({ success: false, error: fileValidation.error });
    }

    const db = req.supabase;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(proposalId));

    // Authoritative lookup from database (never trust client-supplied amounts/categories/owners)
    const { data: prop, error: propErr } = await db
      .from('proposals')
      .select('id, proposal_number, title, faculty_id, academic_year_id, category_id, category, amount, status, settlement_status, budget_categories:category_id(id, name)')
      .eq(isUuid ? 'id' : 'proposal_number', proposalId)
      .maybeSingle();

    if (propErr) {
      return res.status(400).json({ success: false, error: propErr.message });
    }
    if (!prop) {
      return res.status(404).json({ success: false, error: 'Proposal not found.' });
    }
    if (prop.faculty_id !== req.profile.id) {
      return res.status(403).json({ success: false, error: 'Unauthorized: You can only submit settlements for your own proposals.' });
    }
    if (prop.status !== 'Approved') {
      return res.status(400).json({ success: false, error: `Only Approved proposals are eligible for settlement (current status: ${prop.status}).` });
    }
    if ((prop.settlement_status || 'pending').toLowerCase() === 'settled') {
      return res.status(409).json({ success: false, error: 'This proposal has already been settled.' });
    }

    // Check for duplicate active settlement
    const { data: existingActive } = await db
      .from('settlements')
      .select('id, status')
      .eq('proposal_id', prop.id)
      .eq('is_active', true)
      .maybeSingle();

    if (existingActive) {
      return res.status(409).json({
        success: false,
        error: `A settlement submission (${existingActive.status}) already exists for this proposal.`
      });
    }

    const approvedAmount = Number(prop.amount || 0);
    if (approvedAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Proposal approved amount is invalid.' });
    }

    // 1. Insert settlement row (status = 'Pending Admin Review', does NOT modify budget/proposals/transactions)
    const { data: insertedSettlement, error: insertErr } = await db
      .from('settlements')
      .insert({
        proposal_id: prop.id,
        academic_year_id: prop.academic_year_id || null,
        category_id: prop.category_id || null,
        faculty_id: req.profile.id,
        approved_amount: approvedAmount,
        actual_amount: parsedAmount,
        status: 'Pending Admin Review',
        faculty_remarks: remarks ? String(remarks).trim() : null,
        is_active: true,
        is_historical_backfill: false
      })
      .select('*')
      .single();

    if (insertErr || !insertedSettlement) {
      const mapped = mapFriendlyDatabaseError(insertErr);
      return res.status(mapped.status).json({ success: false, error: mapped.error });
    }

    createdSettlementId = insertedSettlement.id;

    // 2. Upload evidence files to private Storage bucket under {Category}/{Reference_ID}[ (n)].{ext}
    const categoryFolder = sanitizeFolderSegment(prop.budget_categories?.name || prop.category || 'Other');
    const refStem = sanitizeReferenceId(prop.proposal_number, prop.id);
    const existingNames = await listExistingFolderFiles(categoryFolder, refStem);
    const reservedNames = new Set(existingNames);

    const metadataPayloads = [];
    let suffixIndex = 0;
    for (let idx = 0; idx < fileValidation.files.length; idx++) {
      const f = fileValidation.files[idx];
      let storagePath = null;
      let lastUploadErr = null;

      for (let attempt = 0; attempt < 25; attempt++) {
        let candidateName = buildEvidenceFilename(refStem, f.ext, suffixIndex);
        while (reservedNames.has(candidateName)) {
          suffixIndex += 1;
          candidateName = buildEvidenceFilename(refStem, f.ext, suffixIndex);
        }

        const candidatePath = `${categoryFolder}/${candidateName}`;
        const { error: uploadErr } = await db.storage
          .from(STORAGE_BUCKET)
          .upload(candidatePath, f.buffer, {
            contentType: f.mimeType,
            upsert: false
          });

        if (!uploadErr) {
          reservedNames.add(candidateName);
          storagePath = candidatePath;
          suffixIndex += 1;
          break;
        }

        const errMsg = String(uploadErr.message || '').toLowerCase();
        if (errMsg.includes('already exists') || errMsg.includes('duplicate')) {
          reservedNames.add(candidateName);
          suffixIndex += 1;
          lastUploadErr = uploadErr;
          continue;
        }

        throw new Error(`Evidence upload failed for "${f.originalFilename}": ${uploadErr.message}`);
      }

      if (!storagePath) {
        throw new Error(`Evidence upload failed for "${f.originalFilename}": ${lastUploadErr?.message || 'Unable to allocate unique filename.'}`);
      }

      uploadedPaths.push(storagePath);
      metadataPayloads.push({
        settlement_id: createdSettlementId,
        storage_bucket: STORAGE_BUCKET,
        storage_path: storagePath,
        original_filename: f.originalFilename,
        mime_type: f.mimeType,
        file_size: f.fileSize,
        uploaded_by: req.profile.id
      });
    }

    // 3. Register metadata rows in settlement_documents (use supabaseAdmin after RLS-verified
    //    settlement creation and storage upload to avoid circular RLS between settlement_documents and storage.objects)
    const { data: insertedDocs, error: docInsertErr } = await supabaseAdmin
      .from('settlement_documents')
      .insert(metadataPayloads)
      .select('*');

    if (docInsertErr || !insertedDocs || insertedDocs.length !== metadataPayloads.length) {
      throw new Error(docInsertErr?.message || 'Failed to record settlement evidence metadata.');
    }

    return res.status(201).json({
      success: true,
      message: `Settlement of ₹${parsedAmount.toLocaleString('en-IN')} submitted with ${insertedDocs.length} evidence document(s). Status: Pending Admin Review.`,
      settlement: formatSettlementRecord({
        ...insertedSettlement,
        proposals: prop,
        faculty_profile: req.profile,
        settlement_documents: insertedDocs
      })
    });
  } catch (err) {
    console.error('Error creating settlement submission:', err);

    // Clean up any partial Storage objects and incomplete Pending settlement row
    if (uploadedPaths.length > 0) {
      try {
        await supabaseAdmin.storage.from(STORAGE_BUCKET).remove(uploadedPaths);
      } catch (cleanupStorageErr) {
        console.error('Rollback storage cleanup warning:', cleanupStorageErr.message);
      }
    }
    if (createdSettlementId) {
      try {
        await supabaseAdmin
          .from('settlements')
          .delete()
          .eq('id', createdSettlementId)
          .eq('status', 'Pending Admin Review');
      } catch (cleanupDbErr) {
        console.error('Rollback settlement cleanup warning:', cleanupDbErr.message);
      }
    }

    const mapped = mapFriendlyDatabaseError(err);
    return res.status(mapped.status).json({ success: false, error: mapped.error });
  }
});

// ==============================================================================
// ADMIN ENDPOINTS
// ==============================================================================

// GET /api/settlements - Admin retrieves all settlement submissions with filters
router.get('/', authenticateUser, requireAdminOrHod, async (req, res) => {
  try {
    const db = isAdminOrHodProfile(req.profile) ? supabaseAdmin : req.supabase;
    const { status, academicYearId, categoryId, facultySearch } = req.query;

    const buildAdminQuery = (docCols) => {
      let q = db
        .from('settlements')
        .select(`
          *,
          proposals:proposal_id(id, proposal_number, title, amount, status, settlement_status, accepted_at, program_date, sub_category, category, reservation_status, reservation_reconciled_at, reservation_reconciliation_note),
          academic_years:academic_year_id(id, academic_year),
          budget_categories:category_id(id, name, allocated_amount, spent_amount),
          faculty_profile:faculty_id(id, name, email, employee_id),
          reviewer_profile:reviewed_by(id, name, email),
          settlement_documents(${docCols})
        `)
        .eq('is_active', true)
        .order('submitted_at', { ascending: false, nullsFirst: false });

      if (status && status !== 'All') {
        q = q.eq('status', status);
      }
      if (academicYearId && academicYearId !== 'All') {
        q = q.eq('academic_year_id', academicYearId);
      }
      if (categoryId && categoryId !== 'All') {
        q = q.eq('category_id', categoryId);
      }
      return q;
    };

    let { data: rows, error } = await buildAdminQuery(SETTLEMENT_DOC_SELECT_FULL);
    if (error && /column|does not exist/i.test(error.message || '')) {
      const fallback = await buildAdminQuery(SETTLEMENT_DOC_SELECT_BASE);
      rows = fallback.data;
      error = fallback.error;
    }
    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }

    // Fetch linked Approved transactions so Admin can inspect reservation adjustment preview
    const proposalIds = [...new Set((rows || []).map((r) => r.proposal_id).filter(Boolean))];
    const approvedTxnProposalIds = new Set();
    if (proposalIds.length > 0) {
      const { data: txns } = await db
        .from('transactions')
        .select('proposal_id, status')
        .in('proposal_id', proposalIds)
        .eq('status', 'Approved');
      (txns || []).forEach((t) => {
        if (t.proposal_id) approvedTxnProposalIds.add(t.proposal_id);
      });
    }

    let formatted = (rows || []).map((s) =>
      formatSettlementRecord(s, { approvedTxnProposalIds, includeDriveMetadata: true })
    );

    if (facultySearch && String(facultySearch).trim()) {
      const needle = String(facultySearch).trim().toLowerCase();
      formatted = formatted.filter((s) =>
        s.facultyName.toLowerCase().includes(needle) ||
        s.facultyEmail.toLowerCase().includes(needle) ||
        s.proposalNumber.toLowerCase().includes(needle) ||
        s.eventName.toLowerCase().includes(needle)
      );
    }

    return res.json({ success: true, settlements: formatted });
  } catch (err) {
    console.error('Error listing settlements for admin:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve settlement submissions.' });
  }
});

// POST /api/settlements/:id/accept - Admin accepts pending settlement atomically via RPC
router.post('/:id/accept', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { remarks } = req.body || {};

    if (!id) {
      return res.status(400).json({ success: false, error: 'Settlement ID is required.' });
    }

    const db = req.supabase;

    const { data: rpcData, error: rpcErr } = await db.rpc('accept_settlement', {
      p_settlement_id: id,
      p_admin_remarks: remarks ? String(remarks).trim() : null
    });

    if (rpcErr) {
      const mapped = mapFriendlyDatabaseError(rpcErr);
      return res.status(mapped.status).json({
        success: false,
        error: mapped.error,
        code: mapped.code
      });
    }

    // Transfer temporary Supabase Storage settlement evidence to Google Drive
    // Isolated from the already-committed atomic financial settlement transaction
    let driveTransfer = null;
    try {
      driveTransfer = await transferSettlementDocumentsToDrive(id);
    } catch (driveErr) {
      console.error('Post-settlement Drive transfer warning:', driveErr.message);
      driveTransfer = { status: 'failed', errors: [driveErr.message] };
    }

    return res.json({
      success: true,
      message: `Settlement accepted successfully. Actual expenditure ₹${Number(rpcData?.actualAmount || 0).toLocaleString('en-IN')} recorded.`,
      result: rpcData,
      driveTransfer
    });
  } catch (err) {
    console.error('Error accepting settlement:', err);
    const mapped = mapFriendlyDatabaseError(err);
    return res.status(mapped.status).json({ success: false, error: mapped.error });
  }
});

// ==============================================================================
// SHARED AUTHORIZED DETAIL & SIGNED EVIDENCE URL ENDPOINTS
// ==============================================================================

// GET /api/settlements/:id - Get single settlement details (Admin or owning Faculty)
router.get('/:id', authenticateUser, async (req, res) => {
  try {
    const { id } = req.params;
    const db = isAdminOrHodProfile(req.profile) ? supabaseAdmin : req.supabase;

    const buildSingleQuery = (docCols) =>
      db
        .from('settlements')
        .select(`
          *,
          proposals:proposal_id(id, proposal_number, title, amount, status, settlement_status, accepted_at, program_date, sub_category, category, reservation_status, reservation_reconciled_at, reservation_reconciliation_note),
          academic_years:academic_year_id(id, academic_year),
          budget_categories:category_id(id, name, allocated_amount, spent_amount),
          faculty_profile:faculty_id(id, name, email, employee_id),
          reviewer_profile:reviewed_by(id, name, email),
          settlement_documents(${docCols})
        `)
        .eq('id', id)
        .maybeSingle();

    let { data: row, error } = await buildSingleQuery(SETTLEMENT_DOC_SELECT_FULL);
    if (error && /column|does not exist/i.test(error.message || '')) {
      const fallback = await buildSingleQuery(SETTLEMENT_DOC_SELECT_BASE);
      row = fallback.data;
      error = fallback.error;
    }

    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }
    if (!row) {
      return res.status(404).json({ success: false, error: 'Settlement not found.' });
    }

    if (!isAdminOrHodProfile(req.profile) && row.faculty_id !== req.profile.id) {
      return res.status(403).json({ success: false, error: 'Unauthorized: You cannot view another faculty member\'s settlement.' });
    }

    const approvedTxnProposalIds = new Set();
    const { data: txns } = await db
      .from('transactions')
      .select('id')
      .eq('proposal_id', row.proposal_id)
      .eq('status', 'Approved')
      .limit(1);
    if (txns && txns.length > 0) {
      approvedTxnProposalIds.add(row.proposal_id);
    }

    return res.json({
      success: true,
      settlement: formatSettlementRecord(row, {
        approvedTxnProposalIds,
        includeDriveMetadata: req.profile.role === 'admin'
      })
    });
  } catch (err) {
    console.error('Error retrieving settlement details:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve settlement details.' });
  }
});

// GET /api/settlements/:id/documents/:docId/url - Generate short-lived signed URL for authorized preview/download
router.get('/:id/documents/:docId/url', authenticateUser, async (req, res) => {
  try {
    const { id, docId } = req.params;
    const isDownload = req.query.download === 'true';
    const db = isAdminOrHodProfile(req.profile) ? supabaseAdmin : req.supabase;

    const { data: settlement, error: setErr } = await db
      .from('settlements')
      .select('id, faculty_id')
      .eq('id', id)
      .maybeSingle();

    if (setErr) {
      return res.status(400).json({ success: false, error: setErr.message });
    }
    if (!settlement) {
      return res.status(404).json({ success: false, error: 'Settlement not found.' });
    }

    if (!isAdminOrHodProfile(req.profile) && settlement.faculty_id !== req.profile.id) {
      return res.status(403).json({ success: false, error: 'Unauthorized: You cannot access evidence for another faculty member\'s settlement.' });
    }

    const { data: doc, error: docErr } = await supabaseAdmin
      .from('settlement_documents')
      .select('id, settlement_id, storage_bucket, storage_path, original_filename, mime_type, drive_file_id, supabase_deleted_at')
      .eq('id', docId)
      .eq('settlement_id', id)
      .maybeSingle();

    if (docErr) {
      return res.status(400).json({ success: false, error: docErr.message });
    }
    if (!doc) {
      return res.status(404).json({ success: false, error: 'Evidence document not found.' });
    }

    // If document has already been archived to Google Drive and removed from Supabase Storage,
    // instruct client to stream securely via the authenticated backend proxy endpoint.
    if (doc.drive_file_id && doc.supabase_deleted_at) {
      return res.json({
        success: true,
        mode: 'proxy',
        contentPath: `/api/settlements/${encodeURIComponent(id)}/documents/${encodeURIComponent(docId)}/content${isDownload ? '?download=true' : ''}`,
        filename: doc.original_filename,
        mimeType: doc.mime_type
      });
    }

    // Generate short-lived (5-minute) signed URL using user-authenticated client (Storage SELECT RLS applies)
    const { data: signedData, error: signErr } = await db.storage
      .from(doc.storage_bucket || STORAGE_BUCKET)
      .createSignedUrl(doc.storage_path, 300, isDownload ? { download: doc.original_filename } : undefined);

    if (signErr || !signedData?.signedUrl) {
      return res.status(400).json({
        success: false,
        error: signErr?.message || 'Unable to generate secure evidence URL.'
      });
    }

    return res.json({
      success: true,
      mode: 'signed_url',
      url: signedData.signedUrl,
      expiresIn: 300,
      filename: doc.original_filename,
      mimeType: doc.mime_type
    });
  } catch (err) {
    console.error('Error generating signed evidence URL:', err);
    return res.status(500).json({ success: false, error: 'Failed to generate secure evidence URL.' });
  }
});

// GET /api/settlements/:id/documents/:docId/content - Securely stream settlement evidence (Google Drive or Supabase Storage)
router.get('/:id/documents/:docId/content', authenticateUser, async (req, res) => {
  try {
    const { id, docId } = req.params;
    const isDownload = req.query.download === 'true';

    const { data: settlement, error: setErr } = await supabaseAdmin
      .from('settlements')
      .select('id, faculty_id')
      .eq('id', id)
      .maybeSingle();

    if (setErr) {
      return res.status(400).json({ success: false, error: setErr.message });
    }
    if (!settlement) {
      return res.status(404).json({ success: false, error: 'Settlement not found.' });
    }

    if (!isAdminOrHodProfile(req.profile) && settlement.faculty_id !== req.profile.id) {
      return res.status(403).json({ success: false, error: 'Unauthorized: You cannot access evidence for another faculty member\'s settlement.' });
    }

    const { data: doc, error: docErr } = await supabaseAdmin
      .from('settlement_documents')
      .select('*')
      .eq('id', docId)
      .eq('settlement_id', id)
      .maybeSingle();

    if (docErr) {
      return res.status(400).json({ success: false, error: docErr.message });
    }
    if (!doc) {
      return res.status(404).json({ success: false, error: 'Evidence document not found.' });
    }

    const buffer = await fetchDocumentBinaryContent(doc);
    const safeFilename = String(doc.drive_filename || doc.original_filename || 'settlement-evidence').replace(/"/g, '');
    res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${safeFilename}"`
    );
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(buffer);
  } catch (err) {
    console.error('Error streaming settlement evidence content:', err.message);
    return res.status(500).json({ success: false, error: err.message || 'Failed to retrieve settlement document.' });
  }
});

// POST /api/settlements/:id/documents/retry-drive - Admin manually retries Drive transfer for an Accepted settlement
router.post('/:id/documents/retry-drive', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { data: settlement } = await supabaseAdmin
      .from('settlements')
      .select('id, status')
      .eq('id', id)
      .maybeSingle();

    if (!settlement) {
      return res.status(404).json({ success: false, error: 'Settlement not found.' });
    }
    if (settlement.status !== 'Accepted') {
      return res.status(400).json({ success: false, error: 'Only Accepted settlements can be transferred to Google Drive.' });
    }

    const result = await transferSettlementDocumentsToDrive(id);
    return res.json({ success: true, result });
  } catch (err) {
    console.error('Error retrying settlement Drive transfer:', err.message);
    return res.status(500).json({ success: false, error: err.message || 'Failed retrying Google Drive transfer.' });
  }
});

export default router;
