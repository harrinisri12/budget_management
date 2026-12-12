import express from 'express';
import { supabaseAdmin } from '../supabaseClient.js';
import { authenticateUser } from '../middleware/auth.js';
import { requireAdmin, isAdminOrHodProfile } from '../middleware/roles.js';
import {
  parseAndValidateEncodedDocuments,
  sanitizeStorageFilename
} from '../utils/documentUpload.js';
import {
  fetchDocumentBinaryContent,
  transferProposalDocumentsToDrive
} from '../services/documentTransferService.js';

const router = express.Router();
const PROPOSAL_STORAGE_BUCKET = 'proposal-documents';
const PROPOSAL_DOC_SELECT =
  'id, proposal_id, document_type, storage_bucket, storage_path, original_filename, mime_type, file_size, letter_id, uploaded_by, uploaded_at, transfer_status, transfer_attempts, last_attempt_at, transferred_at, verified_at, supabase_deleted_at, last_error, drive_file_id, drive_filename, drive_account_email, drive_reference_folder_id';

// Helper to format proposal record from Supabase
const formatProposalRecord = (p, { includeDriveMetadata = false } = {}) => {
  const ayLabel = p.academic_years?.academic_year || p.academic_years?.name || 'Academic Year';
  const catLabel = p.category || p.budget_categories?.name || 'Department Activity';
  const isApproved = ['Accepted', 'accepted', 'Approved', 'approved'].includes(p.status);
  const rawDocs = Array.isArray(p.proposal_documents) ? p.proposal_documents : [];

  const documents = rawDocs.map((d) => {
    const baseDoc = {
      id: d.id,
      proposalId: d.proposal_id,
      documentType: d.document_type || 'approval_letter',
      originalFilename: d.original_filename,
      mimeType: d.mime_type,
      fileSize: Number(d.file_size || 0),
      letterId: d.letter_id || null,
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
  });

  // Never expose direct Drive URLs or internal Drive IDs to non-admin users in eventDetails
  let safeEventDetails = (p.event_details && typeof p.event_details === 'object') ? { ...p.event_details } : {};
  if (!includeDriveMetadata && safeEventDetails.documentDetails && typeof safeEventDetails.documentDetails === 'object') {
    const { driveUrl: _du, googleDriveLink: _gl, driveFileId: _dfi, driveAccountEmail: _dae, ...restDoc } = safeEventDetails.documentDetails;
    safeEventDetails = { ...safeEventDetails, documentDetails: restDoc };
  }

  return {
    id: p.id,
    dbId: p.id,
    proposalNumber: p.proposal_number || p.id,
    proposalId: p.proposal_number || p.id,
    academicYearId: p.academic_year_id,
    academicYear: ayLabel,
    proposalDate: p.proposal_date ? new Date(p.proposal_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '',
    facultyName: p.profiles?.name || 'Faculty Member',
    facultyEmail: p.profiles?.email || '',
    facultyId: p.faculty_id,
    category: catLabel,
    categoryId: p.category_id,
    subCategory: p.sub_category || '',
    subcategoryId: p.subcategory_id || null,
    title: p.title,
    programDate: p.program_date ? new Date(p.program_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '',
    guestDetails: p.guest_details || '',
    eventDetails: safeEventDetails,
    documents,
    amount: Number(p.amount || 0),
    status: p.status,
    adminRemarks: p.admin_remarks || '',
    acceptedAt: p.accepted_at || null,
    acceptedBy: p.accepted_by || null,
    rejectedAt: p.rejected_at || p.rejection_timestamp || null,
    rejectedBy: p.rejected_by || null,
    approvedAmount: isApproved ? Number(p.amount || 0) : null,
    settlementAmount: p.settlement_amount !== null && p.settlement_amount !== undefined ? Number(p.settlement_amount) : null,
    settlementStatus: p.settlement_status || (p.settlement_amount !== null && p.settlement_amount !== undefined ? 'settled' : 'pending'),
    settledAt: p.settled_at || null,
    reservationStatus: p.reservation_status || null,
    reservationReconciledAt: p.reservation_reconciled_at || null,
    reservationReconciliationNote: p.reservation_reconciliation_note || '',
    cancellationStatus: p.cancellation_status || 'None',
    cancellationReason: p.cancellation_reason || '',
    cancellationRequestedAt: p.cancellation_requested_at || null,
    cancellationRequestedBy: p.cancellation_requested_by || null,
    cancellationReviewedBy: p.cancellation_reviewed_by || null,
    cancellationReviewedAt: p.cancellation_reviewed_at || null,
    cancellationAdminRemarks: p.cancellation_admin_remarks || '',
    cancelledAt: p.cancelled_at || null,
    createdAt: p.created_at,
    updatedAt: p.updated_at
  };
};

// GET /api/proposals - Get real database proposals (Admin/HOD sees all, Faculty sees own)
// Automatically enforces 24-hour retention: rejected proposals older than 24 hours are excluded
router.get('/', authenticateUser, async (req, res) => {
  try {
    const isPrivileged = isAdminOrHodProfile(req.profile);
    const db = isPrivileged ? supabaseAdmin : (req.supabase || supabaseAdmin);
    const buildQuery = (withDocs) => {
      const selectClause = withDocs
        ? `*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name), proposal_documents(${PROPOSAL_DOC_SELECT})`
        : '*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)';

      let q = db
        .from('proposals')
        .select(selectClause)
        .order('created_at', { ascending: false });

      if (!isAdminOrHodProfile(req.profile)) {
        q = q.eq('faculty_id', req.profile.id);
      }
      return q;
    };

    let { data: proposals, error } = await buildQuery(true);
    if (error && /proposal_documents|relationship/i.test(error.message || '')) {
      const fallback = await buildQuery(false);
      proposals = fallback.data;
      error = fallback.error;
    }

    if (error) {
      console.error('Error querying proposals from database:', error.message);
      return res.status(400).json({ success: false, error: error.message });
    }

    // Filter out rejected proposals that have exceeded the 24-hour retention period
    const cutoffTime = Date.now() - 24 * 60 * 60 * 1000;
    const activeProposals = (proposals || []).filter(p => {
      const isRejected = (p.status || '').toLowerCase() === 'rejected';
      if (isRejected && p.rejected_at) {
        const rejectedTime = new Date(p.rejected_at).getTime();
        if (!isNaN(rejectedTime) && rejectedTime <= cutoffTime) {
          return false; // Expired 24-hour retention: do not display
        }
      }
      return true;
    });

    const formatted = activeProposals.map((p) => formatProposalRecord(p, { includeDriveMetadata: isPrivileged }));
    return res.json({ success: true, proposals: formatted });
  } catch (err) {
    console.error('Error fetching proposals:', err);
    return res.status(500).json({ success: false, error: 'Server error retrieving proposals.' });
  }
});

// POST /api/proposals - Faculty submits a new proposal
router.post('/', authenticateUser, async (req, res) => {
  try {
    const db = req.supabase || supabaseAdmin;
    const {
      academicYearId,
      academicYear,
      category,
      categoryId,
      subCategory,
      subcategoryId,
      title,
      programDate,
      proposalDate,
      guestDetails,
      eventDetails,
      event_details,
      amount,
      documents
    } = req.body;

    // Validate attached proposal documents (if supplied) before inserting database record
    const docValidation = parseAndValidateEncodedDocuments(documents, {
      required: false,
      maxFiles: 10
    });
    if (docValidation.error) {
      return res.status(400).json({ success: false, error: docValidation.error });
    }

    // Helper for institutional proposal slugification
    const slugifyText = (text) => {
      if (!text || typeof text !== 'string') return '';
      return text
        .trim()
        .replace(/[^a-zA-Z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    };

    // 1. Resolve Active Academic Year
    let resolvedAyId = academicYearId;
    let resolvedAyText = academicYear;

    if (!resolvedAyId) {
      const { data: activeAy, error: ayErr } = await db
        .from('academic_years')
        .select('id, academic_year, status, is_active')
        .or('status.eq.ACTIVE,is_active.eq.true')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (ayErr) {
        console.warn('Academic year lookup notice:', ayErr.message);
      }

      if (activeAy) {
        resolvedAyId = activeAy.id;
        resolvedAyText = activeAy.academic_year;
      }
    }

    if (!resolvedAyId && !resolvedAyText) {
      return res.status(400).json({
        success: false,
        error: 'No active academic year found in database. Proposals can only be submitted against an active academic year.'
      });
    }

    // 1b. Verify Academic Year permits submissions (Active)
    if (resolvedAyId) {
      const { data: targetAy } = await db
        .from('academic_years')
        .select('id, academic_year, status, is_active')
        .eq('id', resolvedAyId)
        .maybeSingle();

      if (targetAy) {
        const isActiveAy = (targetAy.status && targetAy.status.toUpperCase() === 'ACTIVE') || Boolean(targetAy.is_active);
        if (!isActiveAy) {
          return res.status(400).json({
            success: false,
            error: `Academic year "${targetAy.academic_year}" is closed/inactive. Proposals can only be submitted against active academic years.`
          });
        }
      }
    }

    // 2. Validate Category
    if (!category || !category.trim()) {
      return res.status(400).json({ success: false, error: 'Category is required. Please select a Category.' });
    }

    const trimmedCat = category.trim();

  // 3. Validate Title & Program Date & Amount
    const activeEventDetails = eventDetails || event_details || {};
    const schemaType = String(activeEventDetails?.schemaType || '').toLowerCase();
    const catLower = trimmedCat.toLowerCase();
    const subCatLower = String(subCategory || '').toLowerCase();
    const isProcurementOrImpresed =
      catLower.includes('recurring') ||
      subCatLower.includes('recurring') ||
      catLower.includes('impres') ||
      subCatLower.includes('impres') ||
      ['impresed', 'imprest', 'equipment', 'furniture', 'software', 'consumables', 'services', 'recurring', 'non_recurring'].includes(schemaType);

    const catDetails = (activeEventDetails && typeof activeEventDetails === 'object') ? activeEventDetails.categoryDetails : null;
    const effectiveTitle = (title && title.trim())
      ? title.trim()
      : (isProcurementOrImpresed
          ? String(
              catDetails?.equipmentName ||
              catDetails?.furnitureType ||
              catDetails?.softwareName ||
              catDetails?.itemName ||
              catDetails?.serviceDescription ||
              subCategory ||
              trimmedCat
            ).trim()
          : '');

    if (!effectiveTitle) {
      return res.status(400).json({ success: false, error: 'Program / Proposal title is required.' });
    }

    if (!isProcurementOrImpresed && !programDate) {
      return res.status(400).json({ success: false, error: 'Date of program is required.' });
    }

    const parsedAmount = Number(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Valid proposed amount greater than 0 is required.' });
    }

    // Schedule sequence validation (only for standard date-based event proposals)
    const progDetails = (activeEventDetails && typeof activeEventDetails === 'object') ? activeEventDetails.programmeDetails : null;
    if (progDetails && !isProcurementOrImpresed && programDate) {
      if (progDetails.endDate && progDetails.endDate < programDate) {
        return res.status(400).json({ success: false, error: 'End date cannot precede the start date.' });
      }
      if (progDetails.startTime && progDetails.endTime) {
        const effectiveEnd = progDetails.endDate || programDate;
        if (effectiveEnd === programDate && progDetails.endTime <= progDetails.startTime) {
          return res.status(400).json({ success: false, error: 'Session end time must follow start time on the same day.' });
        }
      }
    }

    // 4. Validate and resolve Category
    let catRecord = null;
    if (categoryId) {
      const { data: catById } = await db
        .from('budget_categories')
        .select('id, academic_year_id, budget_id, name')
        .eq('id', categoryId)
        .maybeSingle();
      catRecord = catById;
    } else {
      const { data: catByName } = await db
        .from('budget_categories')
        .select('id, academic_year_id, budget_id, name')
        .ilike('name', trimmedCat)
        .eq('academic_year_id', resolvedAyId)
        .maybeSingle();
      catRecord = catByName;
    }

    if (!catRecord) {
      return res.status(400).json({
        success: false,
        error: `Category "${trimmedCat}" was not found in the database for the selected academic year.`
      });
    }

    // Verify category belongs to the selected academic year
    let categoryMatchesYear = catRecord.academic_year_id === resolvedAyId;
    if (!categoryMatchesYear && catRecord.budget_id) {
      const { data: bRow } = await db
        .from('budgets')
        .select('financial_year')
        .eq('id', catRecord.budget_id)
        .maybeSingle();

      const { data: ayRow } = await db
        .from('academic_years')
        .select('academic_year')
        .eq('id', resolvedAyId)
        .maybeSingle();

      if (bRow?.financial_year && ayRow?.academic_year) {
        const cleanB = bRow.financial_year.replace(/\s+/g, '').replace(/[–—/]/g, '-');
        const cleanAy = ayRow.academic_year.replace(/\s+/g, '').replace(/[–—/]/g, '-');
        categoryMatchesYear = cleanB === cleanAy;
      }
    }

    if (!categoryMatchesYear) {
      return res.status(400).json({
        success: false,
        error: 'The selected category does not belong to the selected academic year.'
      });
    }

    const resolvedCategoryId = catRecord.id;

    // 5. Validate and resolve Subcategory
    const { data: validSubs, error: subsErr } = await db
      .from('subcategories')
      .select('id, name')
      .eq('category_id', resolvedCategoryId);

    if (subsErr) {
      console.error('Error fetching valid subcategories:', subsErr.message);
      return res.status(500).json({ success: false, error: 'Database error validating subcategories.' });
    }

    let resolvedSubcategoryId = null;
    let resolvedSubCategoryText = '';

    if (validSubs && validSubs.length > 0) {
      // This category HAS subcategories configured: subcategory selection is mandatory
      if (!subcategoryId && (!subCategory || !subCategory.trim())) {
        return res.status(400).json({
          success: false,
          error: `Please select a valid subcategory for category "${catRecord.name}".`
        });
      }

      let subMatch = null;
      if (subcategoryId) {
        subMatch = validSubs.find(s => s.id === subcategoryId);
        if (!subMatch) {
          return res.status(400).json({
            success: false,
            error: 'The selected subcategory does not belong to the selected category or academic year.'
          });
        }
      } else if (subCategory && subCategory.trim()) {
        const cleanSubName = subCategory.trim().toLowerCase();
        subMatch = validSubs.find(s => s.name.trim().toLowerCase() === cleanSubName);
        if (!subMatch) {
          return res.status(400).json({
            success: false,
            error: 'The selected subcategory does not belong to the selected category or academic year.'
          });
        }
      }

      resolvedSubcategoryId = subMatch.id;
      resolvedSubCategoryText = subMatch.name;
    } else {
      // Direct category (no subcategories configured in DB)
      if (subcategoryId) {
        return res.status(400).json({
          success: false,
          error: 'The selected subcategory does not belong to this category (this category has no subcategories).'
        });
      }
      resolvedSubcategoryId = null;
      resolvedSubCategoryText = subCategory ? subCategory.trim() : '';
    }

    // 5. Generate secure, unique proposal number matching institutional convention
    let generatedProposalNumber = req.body.proposalId;
    const isPlaceholderId = !generatedProposalNumber ||
      generatedProposalNumber.includes('(assigned on submit)') ||
      generatedProposalNumber.includes('pending') ||
      generatedProposalNumber.includes('placeholder') ||
      generatedProposalNumber.includes('PROP-');

    if (isPlaceholderId) {
      const ayClean = (resolvedAyText || '2026-2027').replace(/\s+/g, '');
      const catSlug = slugifyText(trimmedCat || 'GENERAL');
      const subCatSlug = subCategory ? slugifyText(subCategory) : '';
      const basePrefix = subCatSlug
        ? `KEC/${ayClean}/${catSlug}/${subCatSlug}`
        : `KEC/${ayClean}/${catSlug}`;

      const { count } = await db
        .from('proposals')
        .select('id', { count: 'exact', head: true });

      let nextSeq = (count || 0) + 1;
      let candidateId = `${basePrefix}/${String(nextSeq).padStart(3, '0')}`;

      // Guarantee collision-proof uniqueness
      let isUnique = false;
      let attempts = 0;
      while (!isUnique && attempts < 15) {
        attempts++;
        const { data: existing } = await db
          .from('proposals')
          .select('id')
          .eq('proposal_number', candidateId)
          .maybeSingle();

        if (!existing) {
          isUnique = true;
        } else {
          nextSeq++;
          candidateId = `${basePrefix}/${String(nextSeq).padStart(3, '0')}`;
        }
      }
      generatedProposalNumber = candidateId;
    }

    const insertPayload = {
      proposal_number: generatedProposalNumber,
      faculty_id: req.profile.id,
      academic_year_id: resolvedAyId || null,
      category_id: resolvedCategoryId || null,
      subcategory_id: resolvedSubcategoryId || null,
      category: catRecord.name,
      sub_category: resolvedSubCategoryText || (subCategory || '').trim() || null,
      title: effectiveTitle,
      proposal_date: proposalDate || new Date().toISOString().split('T')[0],
      program_date: programDate || null,
      guest_details: (guestDetails || '').trim() || null,
      event_details: activeEventDetails,
      amount: parsedAmount,
      status: 'Pending'
    };

    let { data: newProposal, error } = await db
      .from('proposals')
      .insert(insertPayload)
      .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
      .single();

    if (error && db !== supabaseAdmin) {
      const fallbackResult = await supabaseAdmin
        .from('proposals')
        .insert(insertPayload)
        .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
        .single();
      if (!fallbackResult.error) {
        newProposal = fallbackResult.data;
        error = null;
      }
    }

    if (error) {
      console.error('Error inserting proposal in database:', error.message);
      if (error.message && (error.message.includes('event_details') || error.code === '42703')) {
        return res.status(400).json({
          success: false,
          error: 'Database schema migration required: The "event_details" column is missing from the "proposals" table. Please apply the migration in Supabase SQL Editor: ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS event_details JSONB NOT NULL DEFAULT \'{}\'::jsonb;'
        });
      }
      return res.status(400).json({ success: false, error: error.message });
    }

    // Upload temporary proposal supporting documents to private Supabase Storage bucket
    const uploadedPaths = [];
    let insertedDocs = [];
    if (docValidation.files && docValidation.files.length > 0) {
      try {
        const docPayloads = [];
        for (let idx = 0; idx < docValidation.files.length; idx++) {
          const f = docValidation.files[idx];
          const safeName = sanitizeStorageFilename(f.originalFilename);
          const storagePath = `${newProposal.id}/${Date.now()}_${idx}_${safeName}`;

          const { error: uploadErr } = await supabaseAdmin.storage
            .from(PROPOSAL_STORAGE_BUCKET)
            .upload(storagePath, f.buffer, {
              contentType: f.mimeType,
              upsert: false
            });

          if (uploadErr) {
            throw new Error(`Proposal document upload failed for "${f.originalFilename}": ${uploadErr.message}`);
          }

          uploadedPaths.push(storagePath);
          docPayloads.push({
            proposal_id: newProposal.id,
            document_type: f.documentType === 'approval_letter' ? 'approval_letter' : 'supporting',
            storage_bucket: PROPOSAL_STORAGE_BUCKET,
            storage_path: storagePath,
            original_filename: f.originalFilename,
            mime_type: f.mimeType,
            file_size: f.fileSize,
            letter_id: f.letterId || activeEventDetails?.letterId || null,
            uploaded_by: req.profile.id,
            transfer_status: 'pending_approval'
          });
        }

        const { data: docRows, error: docInsErr } = await supabaseAdmin
          .from('proposal_documents')
          .insert(docPayloads)
          .select(PROPOSAL_DOC_SELECT);

        if (docInsErr) {
          throw new Error(`Failed recording proposal document metadata: ${docInsErr.message}`);
        }
        insertedDocs = docRows || [];

        const existingDocDetails = (activeEventDetails?.documentDetails && typeof activeEventDetails.documentDetails === 'object')
          ? activeEventDetails.documentDetails
          : {};

        await supabaseAdmin
          .from('proposals')
          .update({
            event_details: {
              ...activeEventDetails,
              documentDetails: {
                ...existingDocDetails,
                hasDocument: true,
                storageBucket: PROPOSAL_STORAGE_BUCKET,
                storagePath: uploadedPaths[0],
                documentCount: insertedDocs.length,
                storageStatus: 'supabase_temp_pending_approval'
              }
            }
          })
          .eq('id', newProposal.id);
      } catch (uploadStageErr) {
        if (uploadedPaths.length > 0) {
          await supabaseAdmin.storage.from(PROPOSAL_STORAGE_BUCKET).remove(uploadedPaths).catch(() => {});
        }
        await supabaseAdmin.from('proposals').delete().eq('id', newProposal.id).catch(() => {});
        return res.status(400).json({ success: false, error: uploadStageErr.message });
      }
    }

    const formatted = formatProposalRecord(
      { ...newProposal, proposal_documents: insertedDocs },
      { includeDriveMetadata: req.profile.role === 'admin' }
    );
    return res.status(201).json({
      success: true,
      message: `Proposal submitted successfully. Proposal ID: ${formatted.proposalNumber}`,
      proposal: formatted
    });
  } catch (err) {
    console.error('Error submitting proposal:', err);
    return res.status(500).json({ success: false, error: 'Server error submitting proposal.' });
  }
});

/**
 * Atomic helper: Accept proposal, deduct proposed amount from budget, create transaction, record admin & timestamp
 */
export const executeProposalAcceptance = async ({ proposalId, adminProfile, remarks, dbClient = supabaseAdmin }) => {
  if (!adminProfile || adminProfile.role !== 'admin') {
    throw new Error('Forbidden: Only authenticated administrators can accept proposals.');
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(proposalId);
  let prop = null;

  // 1. Fetch proposal by UUID if formatted as UUID
  if (isUuid) {
    const { data: propById } = await dbClient
      .from('proposals')
      .select('*, budget_categories:category_id(*), academic_years:academic_year_id(*)')
      .eq('id', proposalId)
      .maybeSingle();
    if (propById) prop = propById;
  }

  // 1b. Fetch proposal by proposal_number
  if (!prop) {
    const { data: propByNum } = await dbClient
      .from('proposals')
      .select('*, budget_categories:category_id(*), academic_years:academic_year_id(*)')
      .eq('proposal_number', proposalId)
      .maybeSingle();
    if (propByNum) prop = propByNum;
  }

  // 1c. Fallback fetch by id if not standard UUID format
  if (!prop && !isUuid) {
    const { data: propByIdFallback } = await dbClient
      .from('proposals')
      .select('*, budget_categories:category_id(*), academic_years:academic_year_id(*)')
      .eq('id', proposalId)
      .maybeSingle();
    if (propByIdFallback) prop = propByIdFallback;
  }

  if (!prop) {
    const notFoundErr = new Error(`Proposal not found with identifier '${proposalId}'.`);
    notFoundErr.status = 404;
    throw notFoundErr;
  }

  // Prevent acceptance if already processed / approved / accepted
  const normStatus = (prop.status || '').toLowerCase();
  if (normStatus === 'accepted' || normStatus === 'approved') {
    throw new Error(`Proposal ${prop.proposal_number || prop.id} has already been accepted/approved. Repeated deductions are prevented.`);
  }

  if (normStatus === 'rejected') {
    throw new Error(`Cannot accept proposal ${prop.proposal_number || prop.id} because it was marked as rejected.`);
  }

  // 2. Try PostgreSQL atomic RPC function first
  try {
    const { data: rpcData, error: rpcErr } = await dbClient.rpc('accept_proposal', {
      p_proposal_id: prop.id,
      p_remarks: remarks || null
    });

    if (!rpcErr && rpcData?.success) {
      const { data: updatedProp } = await dbClient
        .from('proposals')
        .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
        .eq('id', prop.id)
        .single();

      return formatProposalRecord(updatedProp || prop);
    }

    const isMissingFn = rpcErr && (
      rpcErr.code === 'PGRST202' ||
      rpcErr.code === '42883' ||
      /could not find the function|does not exist/i.test(rpcErr.message || '')
    );

    if (rpcErr && !isMissingFn) {
      throw new Error(rpcErr.message);
    }
  } catch (rpcCallErr) {
    const isMissingFnErr =
      rpcCallErr?.code === 'PGRST202' ||
      rpcCallErr?.code === '42883' ||
      /could not find the function|does not exist|404/i.test(rpcCallErr?.message || '');
    if (!isMissingFnErr) {
      throw rpcCallErr;
    }
    // Fall back to Express sequence below if RPC is not yet installed
  }

  // 3. Fallback: Validate category, budget sufficiency, and guard against duplicate approval
  const proposedAmount = Number(prop.amount || 0);

  if (!prop.category_id) {
    throw new Error('Cannot approve proposal: Associated budget category is required.');
  }

  const { data: cat, error: catErr } = await dbClient
    .from('budget_categories')
    .select('*')
    .eq('id', prop.category_id)
    .maybeSingle();

  if (catErr) {
    throw new Error(`Database error checking category budget: ${catErr.message}`);
  }
  if (!cat) {
    throw new Error(`Associated budget category ${prop.category_id} not found.`);
  }

  const allocated = Number(cat.allocated_amount || 0);
  const spent = Number(cat.spent_amount || 0);
  const available = allocated - spent;

  if (proposedAmount > available) {
    throw new Error(
      `Insufficient budget in category "${cat.name}". Available budget: ₹${available.toLocaleString('en-IN')}, Proposed amount: ₹${proposedAmount.toLocaleString('en-IN')}. Acceptance prevented to avoid budget deficit.`
    );
  }

  // 4. Claim proposal status transition first (prevents concurrent duplicate approval deductions)
  const fullUpdates = {
    status: 'Approved',
    accepted_at: new Date().toISOString(),
    accepted_by: adminProfile.id,
    settlement_status: 'pending',
    reservation_status: 'reserved',
    updated_at: new Date().toISOString()
  };

  if (remarks !== undefined && remarks !== null) {
    fullUpdates.admin_remarks = remarks;
  }

  let { data: updated, error: updateError } = await dbClient
    .from('proposals')
    .update(fullUpdates)
    .eq('id', prop.id)
    .in('status', ['Pending', 'Under Review'])
    .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
    .maybeSingle();

  if (updateError && (updateError.message?.includes('column') || updateError.code === 'PGRST204')) {
    const coreUpdates = {
      status: 'Approved',
      accepted_at: new Date().toISOString(),
      accepted_by: adminProfile.id,
      settlement_status: 'pending',
      updated_at: new Date().toISOString()
    };
    if (remarks !== undefined && remarks !== null) {
      coreUpdates.admin_remarks = remarks;
    }

    const fallbackResult = await dbClient
      .from('proposals')
      .update(coreUpdates)
      .eq('id', prop.id)
      .in('status', ['Pending', 'Under Review'])
      .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
      .maybeSingle();

    if (fallbackResult.error) {
      throw new Error(`Failed to update proposal status: ${fallbackResult.error.message}`);
    }
    updated = fallbackResult.data;
    updateError = null;
  } else if (updateError) {
    throw new Error(`Failed to update proposal status: ${updateError.message}`);
  }

  if (!updated) {
    throw new Error(`Proposal ${prop.proposal_number || prop.id} has already been processed. Repeated deductions are prevented.`);
  }

  const newSpent = spent + proposedAmount;
  const { error: catUpdateErr } = await dbClient
    .from('budget_categories')
    .update({ spent_amount: newSpent })
    .eq('id', cat.id);

  if (catUpdateErr) {
    await dbClient
      .from('proposals')
      .update({ status: prop.status, accepted_at: null, accepted_by: null, reservation_status: prop.reservation_status || null })
      .eq('id', prop.id);
    throw new Error(`Failed to reserve proposed amount in category budget: ${catUpdateErr.message}`);
  }

  // 5. Create linked 'Approved' reservation transaction if one does not already exist
  try {
    const { data: existingApprovedTxn } = await dbClient
      .from('transactions')
      .select('id')
      .eq('proposal_id', prop.id)
      .eq('status', 'Approved')
      .maybeSingle();

    if (!existingApprovedTxn) {
      const nextTxnNum = `TXN-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

      const { data: dept } = await dbClient
        .from('departments')
        .select('id')
        .eq('code', 'CSE')
        .maybeSingle();

      await dbClient
        .from('transactions')
        .insert({
          transaction_number: nextTxnNum,
          department_id: dept?.id || null,
          category_id: updated.category_id || null,
          proposal_id: prop.id,
          amount: proposedAmount,
          transaction_date: new Date().toISOString().split('T')[0],
          status: 'Approved',
          description: updated.title ? `${updated.title} (Approved Budget Reservation)` : 'Approved Budget Reservation',
          requested_by: updated.faculty_id || null,
          vendor: updated.guest_details || 'Kongu Procurement'
        });
    }
  } catch (txnErr) {
    console.warn('Transaction sync notice on acceptance:', txnErr.message);
  }

  return formatProposalRecord(updated);
};

/**
 * Atomic helper: Reject proposal, record rejection timestamp & admin, rollback previous deductions if any
 */
export const executeProposalRejection = async ({ proposalId, adminProfile, remarks, dbClient = supabaseAdmin }) => {
  if (!adminProfile || adminProfile.role !== 'admin') {
    throw new Error('Forbidden: Only authenticated administrators can reject proposals.');
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(proposalId);
  let prop = null;

  // 1. Fetch proposal by UUID if formatted as UUID
  if (isUuid) {
    const { data: propById } = await dbClient
      .from('proposals')
      .select('*')
      .eq('id', proposalId)
      .maybeSingle();
    if (propById) prop = propById;
  }

  // 1b. Fetch proposal by proposal_number
  if (!prop) {
    const { data: propByNum } = await dbClient
      .from('proposals')
      .select('*')
      .eq('proposal_number', proposalId)
      .maybeSingle();
    if (propByNum) prop = propByNum;
  }

  // 1c. Fallback fetch by id if not standard UUID format
  if (!prop && !isUuid) {
    const { data: propByIdFallback } = await dbClient
      .from('proposals')
      .select('*')
      .eq('id', proposalId)
      .maybeSingle();
    if (propByIdFallback) prop = propByIdFallback;
  }

  if (!prop) {
    const notFoundErr = new Error(`Proposal not found with identifier '${proposalId}'.`);
    notFoundErr.status = 404;
    throw notFoundErr;
  }

  // Prevent rejection if the proposal has entered or completed the settlement workflow
  if ((prop.settlement_status || '').toLowerCase() === 'settled') {
    const conflictErr = new Error(
      `Conflict: Proposal ${prop.proposal_number || prop.id} cannot be rejected because its settlement has already been accepted.`
    );
    conflictErr.status = 409;
    throw conflictErr;
  }

  const { data: existingSettlement, error: setCheckErr } = await dbClient
    .from('settlements')
    .select('id, status, is_active')
    .eq('proposal_id', prop.id)
    .or('is_active.eq.true,status.eq.Accepted')
    .limit(1)
    .maybeSingle();

  if (setCheckErr && !setCheckErr.message?.includes('does not exist')) {
    throw new Error(`Database error checking settlement status: ${setCheckErr.message}`);
  }

  if (existingSettlement) {
    const conflictErr = new Error(
      existingSettlement.status === 'Accepted'
        ? `Conflict: Proposal ${prop.proposal_number || prop.id} cannot be rejected because an Accepted settlement exists.`
        : `Conflict: Proposal ${prop.proposal_number || prop.id} cannot be rejected because it already has an active settlement (${existingSettlement.status}).`
    );
    conflictErr.status = 409;
    throw conflictErr;
  }

  // 2. Try PostgreSQL atomic RPC function first
  try {
    const { data: rpcData, error: rpcErr } = await dbClient.rpc('reject_proposal', {
      p_proposal_id: prop.id,
      p_admin_id: adminProfile.id,
      p_remarks: remarks || null
    });

    if (!rpcErr && rpcData?.success) {
      const { data: updatedProp } = await dbClient
        .from('proposals')
        .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
        .eq('id', prop.id)
        .single();

      return formatProposalRecord(updatedProp || prop);
    }

    if (rpcErr && !rpcErr.message.includes('function') && !rpcErr.message.includes('does not exist')) {
      throw new Error(rpcErr.message);
    }
  } catch (rpcCallErr) {
    if (!rpcCallErr.message.includes('function') && !rpcCallErr.message.includes('does not exist') && !rpcCallErr.message.includes('404')) {
      throw rpcCallErr;
    }
    // Fall back to direct query below
  }

  // 3. If proposal was previously accepted/approved, credit back any deducted amount from category
  const prevStatus = (prop.status || '').toLowerCase();
  if (['accepted', 'approved'].includes(prevStatus) && prop.category_id) {
    const prevDeduction = prop.settlement_status === 'settled' && prop.settlement_amount !== null
      ? Number(prop.settlement_amount)
      : Number(prop.amount || 0);

    const { data: cat } = await dbClient
      .from('budget_categories')
      .select('id, spent_amount')
      .eq('id', prop.category_id)
      .maybeSingle();

    if (cat) {
      const newSpent = Number(cat.spent_amount || 0) - prevDeduction;
      await dbClient
        .from('budget_categories')
        .update({ spent_amount: newSpent })
        .eq('id', cat.id);
    }

    // Remove linked transactions
    await dbClient
      .from('transactions')
      .delete()
      .eq('proposal_id', prop.id);
  }

  // 4. Update proposal status to 'Rejected' and record rejection timestamp
  const rejectionTimestamp = new Date().toISOString();
  const fullUpdates = {
    status: 'Rejected',
    rejection_timestamp: rejectionTimestamp,
    rejected_by: adminProfile.id,
    updated_at: rejectionTimestamp
  };

  if (remarks !== undefined && remarks !== null) {
    fullUpdates.admin_remarks = remarks;
  }

  let { data: updated, error: updateError } = await dbClient
    .from('proposals')
    .update(fullUpdates)
    .eq('id', prop.id)
    .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
    .single();

  if (updateError && (updateError.message?.includes('column') || updateError.code === 'PGRST204')) {
    const coreUpdates = {
      status: 'Rejected',
      updated_at: rejectionTimestamp
    };
    if (remarks !== undefined && remarks !== null) {
      coreUpdates.admin_remarks = remarks;
    }

    const fallbackResult = await dbClient
      .from('proposals')
      .update(coreUpdates)
      .eq('id', prop.id)
      .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
      .single();

    if (fallbackResult.error) {
      throw new Error(`Failed to update proposal rejection status: ${fallbackResult.error.message}`);
    }
    updated = fallbackResult.data;
    updateError = null;
  } else if (updateError) {
    throw new Error(`Failed to update proposal rejection status: ${updateError.message}`);
  }

  return formatProposalRecord(updated);
};

// Helper to reload a proposal including its documents after Drive transfer
async function fetchFormattedProposalWithDocs(proposalId, { includeDriveMetadata = false } = {}) {
  const { data: propRow } = await supabaseAdmin
    .from('proposals')
    .select(`*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name), proposal_documents(${PROPOSAL_DOC_SELECT})`)
    .eq('id', proposalId)
    .maybeSingle();

  if (!propRow) return null;
  return formatProposalRecord(propRow, { includeDriveMetadata });
}

// Handler for accepting proposal
const handleAcceptProposal = async (req, res) => {
  try {
    const rawId = req.params.id || req.params[0] || req.body.proposalId || req.body.id;
    if (!rawId) {
      return res.status(400).json({ success: false, error: 'Proposal ID is required.' });
    }

    const id = decodeURIComponent(String(rawId)).replace(/^\/+|\/+$/g, '');
    const { remarks } = req.body;

    const formatted = await executeProposalAcceptance({
      proposalId: id,
      adminProfile: req.profile,
      remarks,
      dbClient: req.supabase || supabaseAdmin
    });

    // Transfer temporary Supabase Storage proposal documents to Google Drive (isolated from financial approval)
    let driveTransfer = null;
    try {
      driveTransfer = await transferProposalDocumentsToDrive(formatted.dbId || formatted.id);
    } catch (driveErr) {
      console.error('Post-approval Drive transfer warning:', driveErr.message);
      driveTransfer = { status: 'failed', errors: [driveErr.message] };
    }

    const enrichedProposal =
      (await fetchFormattedProposalWithDocs(formatted.dbId || formatted.id, {
        includeDriveMetadata: req.profile.role === 'admin'
      })) || formatted;

    return res.json({
      success: true,
      message: `Proposal ${enrichedProposal.proposalNumber} has been successfully accepted. ₹${enrichedProposal.amount.toLocaleString('en-IN')} deducted from category budget.`,
      proposal: enrichedProposal,
      driveTransfer
    });
  } catch (err) {
    console.error('Error accepting proposal:', err);
    return res.status(400).json({ success: false, error: err.message || 'Error accepting proposal.' });
  }
};

// Handler for rejecting proposal
const handleRejectProposal = async (req, res) => {
  try {
    const rawId = req.params.id || req.params[0] || req.body.proposalId || req.body.id;
    if (!rawId) {
      return res.status(400).json({ success: false, error: 'Proposal ID is required.' });
    }

    const id = decodeURIComponent(String(rawId)).replace(/^\/+|\/+$/g, '');
    const { remarks } = req.body;

    const formatted = await executeProposalRejection({
      proposalId: id,
      adminProfile: req.profile,
      remarks,
      dbClient: req.supabase || supabaseAdmin
    });

    return res.json({
      success: true,
      message: `Proposal ${formatted.proposalNumber} has been rejected. It will be automatically deleted after 24 hours per retention policy.`,
      proposal: formatted
    });
  } catch (err) {
    console.error('Error rejecting proposal:', err);
    return res.status(err.status || 400).json({ success: false, error: err.message || 'Error rejecting proposal.' });
  }
};

// Register routes for Accept and Reject
// Supports:
// 1. POST /api/proposals/:id/accept
// 2. POST /api/proposals/accept (with proposalId in body)
// 3. POST /api/proposals/<complex/slash/id>/accept
router.post('/accept', authenticateUser, requireAdmin, handleAcceptProposal);
router.post('/:id/accept', authenticateUser, requireAdmin, handleAcceptProposal);
router.post(/^\/(.+)\/accept$/, authenticateUser, requireAdmin, handleAcceptProposal);

router.post('/approve', authenticateUser, requireAdmin, handleAcceptProposal);
router.post('/:id/approve', authenticateUser, requireAdmin, handleAcceptProposal);
router.post(/^\/(.+)\/approve$/, authenticateUser, requireAdmin, handleAcceptProposal);

router.post('/reject', authenticateUser, requireAdmin, handleRejectProposal);
router.post('/:id/reject', authenticateUser, requireAdmin, handleRejectProposal);
router.post(/^\/(.+)\/reject$/, authenticateUser, requireAdmin, handleRejectProposal);

// PATCH /api/proposals/:id/status - Status update with strict role-based authorization
const handlePatchStatus = async (req, res) => {
  try {
    const rawId = req.params.id || req.params[0] || req.body?.proposalId || req.body?.id;
    if (!rawId) {
      return res.status(400).json({ success: false, error: 'Proposal ID is required.' });
    }

    const id = decodeURIComponent(String(rawId)).replace(/^\/+|\/+$/g, '');
    const { status, remarks } = req.body;

    const canonicalStatusMap = {
      'pending': 'Pending',
      'under review': 'Under Review',
      'approved': 'Approved',
      'accepted': 'Approved',
      'rejected': 'Rejected'
    };

    const norm = (status || '').trim().toLowerCase();
    const canonicalStatus = canonicalStatusMap[norm];

    if (!canonicalStatus) {
      return res.status(400).json({
        success: false,
        error: `Invalid status '${status}'. Must be one of: Pending, Under Review, Approved, Rejected.`
      });
    }

    // Enforce role-based authorization: Only authenticated Admin users can accept or reject
    if (['accepted', 'approved', 'rejected'].includes(norm)) {
      if (!req.profile || req.profile.role !== 'admin') {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Only authenticated administrators can approve or reject proposals.'
        });
      }

      if (norm === 'accepted' || norm === 'approved') {
        const formatted = await executeProposalAcceptance({
          proposalId: id,
          adminProfile: req.profile,
          remarks,
          dbClient: req.supabase || supabaseAdmin
        });

        let driveTransfer = null;
        try {
          driveTransfer = await transferProposalDocumentsToDrive(formatted.dbId || formatted.id);
        } catch (driveErr) {
          console.error('Post-approval Drive transfer warning:', driveErr.message);
          driveTransfer = { status: 'failed', errors: [driveErr.message] };
        }

        const enrichedProposal =
          (await fetchFormattedProposalWithDocs(formatted.dbId || formatted.id, {
            includeDriveMetadata: req.profile.role === 'admin'
          })) || formatted;

        return res.json({
          success: true,
          message: `Proposal ${enrichedProposal.proposalNumber} has been approved.`,
          proposal: enrichedProposal,
          driveTransfer
        });
      }

      if (norm === 'rejected') {
        const formatted = await executeProposalRejection({
          proposalId: id,
          adminProfile: req.profile,
          remarks,
          dbClient: req.supabase || supabaseAdmin
        });
        return res.json({
          success: true,
          message: `Proposal ${formatted.proposalNumber} has been rejected. Scheduled for deletion after 24 hours.`,
          proposal: formatted
        });
      }
    }

    // For non-approval status transitions (e.g., 'Under Review', 'Pending'), allow Admin or HOD
    if (req.profile.role !== 'admin' && req.profile.role !== 'hod') {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Administrator or HOD access required.'
      });
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const filterCol = isUuid ? 'id' : 'proposal_number';

    const updates = {
      status: canonicalStatus,
      updated_at: new Date().toISOString()
    };
    if (remarks !== undefined && remarks !== null) {
      updates.admin_remarks = remarks;
    }

    const { data: updated, error: updateError } = await (req.supabase || supabaseAdmin)
      .from('proposals')
      .update(updates)
      .eq(filterCol, id)
      .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
      .single();

    if (updateError) {
      return res.status(400).json({ success: false, error: updateError.message });
    }

    const formatted = formatProposalRecord(updated);
    return res.json({
      success: true,
      message: `Proposal ${formatted.proposalNumber} status updated to ${canonicalStatus}.`,
      proposal: formatted
    });
  } catch (err) {
    console.error('Error updating proposal status:', err);
    return res.status(err.status || 400).json({ success: false, error: err.message || 'Server error updating proposal status.' });
  }
};

router.patch('/:id/status', authenticateUser, handlePatchStatus);
router.patch(/^\/(.+)\/status$/, authenticateUser, handlePatchStatus);

// POST /api/proposals/:id/cancel-request - Faculty requests cancellation of their own proposal
router.post('/:id/cancel-request', authenticateUser, async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    const db = req.supabase;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    let targetId = id;

    if (!isUuid) {
      const { data: lookup, error: lookupErr } = await db
        .from('proposals')
        .select('id')
        .eq('proposal_number', id)
        .maybeSingle();
      if (lookupErr) return res.status(400).json({ success: false, error: lookupErr.message });
      if (!lookup) return res.status(404).json({ success: false, error: 'Proposal not found.' });
      targetId = lookup.id;
    }

    const { data: rpcData, error: rpcErr } = await db.rpc('request_proposal_cancellation', {
      p_proposal_id: targetId,
      p_reason: reason ? String(reason).trim() : null
    });

    if (rpcErr) {
      const msg = rpcErr.message || 'Unable to request cancellation.';
      const status = msg.includes('Authorization failure') ? 403 : msg.includes('not found') ? 404 : 400;
      return res.status(status).json({ success: false, error: msg });
    }

    const { data: updated } = await db
      .from('proposals')
      .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
      .eq('id', targetId)
      .single();

    const formatted = updated ? formatProposalRecord(updated) : null;
    return res.json({
      success: true,
      message: 'Cancellation request sent to Admin for review.',
      proposal: formatted,
      result: rpcData
    });
  } catch (err) {
    console.error('Error requesting proposal cancellation:', err);
    return res.status(500).json({ success: false, error: 'Failed to submit cancellation request.' });
  }
});

// POST /api/proposals/:id/cancel-review - Admin accepts or declines a faculty cancellation request
router.post('/:id/cancel-review', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { decision, remarks } = req.body || {};
    const db = req.supabase;

    if (!decision || !['accept', 'accepted', 'reject', 'rejected'].includes(String(decision).trim().toLowerCase())) {
      return res.status(400).json({ success: false, error: 'Decision must be "Accept" or "Reject".' });
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    let targetId = id;

    if (!isUuid) {
      const { data: lookup, error: lookupErr } = await db
        .from('proposals')
        .select('id')
        .eq('proposal_number', id)
        .maybeSingle();
      if (lookupErr) return res.status(400).json({ success: false, error: lookupErr.message });
      if (!lookup) return res.status(404).json({ success: false, error: 'Proposal not found.' });
      targetId = lookup.id;
    }

    const { data: rpcData, error: rpcErr } = await db.rpc('review_proposal_cancellation', {
      p_proposal_id: targetId,
      p_decision: String(decision).trim(),
      p_admin_remarks: remarks ? String(remarks).trim() : null
    });

    if (rpcErr) {
      const msg = rpcErr.message || 'Unable to review cancellation request.';
      const status = msg.includes('Authorization failure') ? 403 : msg.includes('not found') ? 404 : 400;
      return res.status(status).json({ success: false, error: msg });
    }

    const { data: updated } = await db
      .from('proposals')
      .select('*, profiles:faculty_id(id, name, email, employee_id), academic_years:academic_year_id(id, academic_year, budget), budget_categories:category_id(id, name)')
      .eq('id', targetId)
      .single();

    const formatted = updated ? formatProposalRecord(updated) : null;
    const wasAccepted = String(decision).trim().toLowerCase().startsWith('accept');

    return res.json({
      success: true,
      message: wasAccepted
        ? `Cancellation accepted for ${formatted?.proposalNumber || 'proposal'}.`
        : `Cancellation declined for ${formatted?.proposalNumber || 'proposal'}. Proposal remains active.`,
      proposal: formatted,
      result: rpcData
    });
  } catch (err) {
    console.error('Error reviewing proposal cancellation:', err);
    return res.status(500).json({ success: false, error: 'Failed to review cancellation request.' });
  }
});

// GET /api/proposals/:id/documents/:docId/content - Securely stream proposal document (Supabase Storage or Google Drive)
router.get('/:id/documents/:docId/content', authenticateUser, async (req, res) => {
  try {
    const { id, docId } = req.params;
    const isDownload = req.query.download === 'true';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    const { data: proposal, error: propErr } = await supabaseAdmin
      .from('proposals')
      .select('id, faculty_id')
      .eq(isUuid ? 'id' : 'proposal_number', id)
      .maybeSingle();

    if (propErr) {
      return res.status(400).json({ success: false, error: propErr.message });
    }
    if (!proposal) {
      return res.status(404).json({ success: false, error: 'Proposal not found.' });
    }

    const isPrivileged = isAdminOrHodProfile(req.profile);
    if (!isPrivileged && proposal.faculty_id !== req.profile.id) {
      return res.status(403).json({ success: false, error: 'Forbidden: You cannot access another faculty member\'s proposal documents.' });
    }

    const { data: doc, error: docErr } = await supabaseAdmin
      .from('proposal_documents')
      .select('*')
      .eq('id', docId)
      .eq('proposal_id', proposal.id)
      .maybeSingle();

    if (docErr) {
      return res.status(400).json({ success: false, error: docErr.message });
    }
    if (!doc) {
      return res.status(404).json({ success: false, error: 'Proposal document not found.' });
    }

    const buffer = await fetchDocumentBinaryContent(doc);
    const safeFilename = String(doc.drive_filename || doc.original_filename || 'proposal-document.pdf').replace(/"/g, '');
    res.setHeader('Content-Type', doc.mime_type || 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${safeFilename}"`
    );
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(buffer);
  } catch (err) {
    console.error('Error streaming proposal document content:', err.message);
    return res.status(500).json({ success: false, error: err.message || 'Failed to retrieve proposal document.' });
  }
});

// POST /api/proposals/:id/documents/retry-drive - Admin manually retries Drive transfer for an Approved proposal
router.post('/:id/documents/retry-drive', authenticateUser, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const { data: proposal } = await supabaseAdmin
      .from('proposals')
      .select('id, status')
      .eq(isUuid ? 'id' : 'proposal_number', id)
      .maybeSingle();

    if (!proposal) {
      return res.status(404).json({ success: false, error: 'Proposal not found.' });
    }
    if (!['approved', 'accepted'].includes(String(proposal.status || '').toLowerCase())) {
      return res.status(400).json({ success: false, error: 'Only Approved proposals can be uploaded to Google Drive.' });
    }

    const result = await transferProposalDocumentsToDrive(proposal.id);
    const updatedProposal = await fetchFormattedProposalWithDocs(proposal.id, { includeDriveMetadata: true });

    return res.json({
      success: true,
      result,
      proposal: updatedProposal
    });
  } catch (err) {
    console.error('Error retrying proposal Drive upload:', err.message);
    return res.status(500).json({ success: false, error: err.message || 'Failed retrying Google Drive upload.' });
  }
});

export default router;
