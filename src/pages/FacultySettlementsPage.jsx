import React, { useState, useMemo, useRef } from 'react';
import { FacultyLayout } from '../components/layout/FacultyLayout';
import { useAuth } from '../context/AuthContext';
import { useBudget } from '../context/BudgetContext';
import { Badge } from '../components/common/Badge';
import { TableSkeleton } from '../components/common/Skeleton';
import {
  Receipt,
  Upload,
  FileText,
  Eye,
  Download,
  CheckCircle2,
  Clock,
  AlertTriangle,
  X,
  Trash2,
  Loader2,
  ShieldCheck
} from 'lucide-react';

const ALLOWED_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'xls', 'xlsx', 'csv']);
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 10;

const formatDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatFileSize = (bytes) => {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
};

const readFileAsBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}".`));
    reader.readAsDataURL(file);
  });

export const FacultySettlementsPage = () => {
  const { user } = useAuth();
  const {
    proposals,
    settlements,
    eligibleSettlementProposals,
    activeAcademicYear,
    submitSettlement,
    getSettlementDocumentUrl,
    loading
  } = useBudget();

  // Submission Modal State
  const fileInputRef = useRef(null);
  const [selectedEligible, setSelectedEligible] = useState(null);
  const [actualAmount, setActualAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [fileError, setFileError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState('');

  // Detail / Evidence View Modal State
  const [viewingSettlement, setViewingSettlement] = useState(null);
  const [docLoadingId, setDocLoadingId] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);

  // Only use local derivation when the /api/settlements/eligible response has not loaded (null),
  // never overriding a genuine empty array ([]), and filter strictly to the logged-in faculty + active AY.
  const eligibleList = useMemo(() => {
    if (Array.isArray(eligibleSettlementProposals)) {
      return eligibleSettlementProposals;
    }
    const activePropIds = new Set((settlements || []).filter((s) => s.isActive).map((s) => s.proposalId));
    return (proposals || [])
      .filter((p) => {
        if (user?.id && p.facultyId !== user.id) return false;
        if (activeAcademicYear?.id && p.academicYearId && p.academicYearId !== activeAcademicYear.id) return false;
        const isApproved = String(p.status || '').toLowerCase() === 'approved';
        const isNotSettled = String(p.settlementStatus || 'pending').toLowerCase() !== 'settled';
        const hasActive = activePropIds.has(p.dbId || p.id);
        return isApproved && isNotSettled && !hasActive;
      })
      .map((p) => ({
        id: p.dbId || p.id,
        proposalNumber: p.proposalNumber || p.id,
        title: p.title,
        academicYearId: p.academicYearId,
        academicYear: p.academicYear,
        categoryId: p.categoryId,
        category: p.category,
        subCategory: p.subCategory || '',
        facultyId: p.facultyId,
        facultyName: p.facultyName || user?.name || 'Faculty Member',
        approvedAmount: Number(p.amount || 0),
        proposalStatus: p.status,
        settlementStatus: p.settlementStatus || 'pending',
        acceptedAt: p.acceptedAt || null
      }));
  }, [eligibleSettlementProposals, settlements, proposals, user, activeAcademicYear]);

  const pendingCount = useMemo(
    () => (settlements || []).filter((s) => s.status === 'Pending Admin Review').length,
    [settlements]
  );
  const acceptedCount = useMemo(
    () => (settlements || []).filter((s) => s.status === 'Accepted').length,
    [settlements]
  );

  const openSubmitModal = (prop) => {
    setSelectedEligible(prop);
    setActualAmount(String(prop.approvedAmount || ''));
    setRemarks('');
    setSelectedFiles([]);
    setIsDraggingFiles(false);
    setFileError('');
    setSubmitError('');
    setUploadStatusText('');
  };

  const closeSubmitModal = () => {
    if (submitting) return;
    setSelectedEligible(null);
    setIsDraggingFiles(false);
    setFileError('');
    setSubmitError('');
    setUploadStatusText('');
  };

  const processIncomingFiles = (fileList) => {
    setFileError('');
    setSubmitError('');
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const errors = [];
    const combined = [...selectedFiles];
    for (const file of incoming) {
      if (combined.length >= MAX_FILES) {
        errors.push(`Maximum ${MAX_FILES} evidence documents allowed per settlement.`);
        break;
      }
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        errors.push(`"${file.name}" is not supported. Allowed: PDF, JPG, JPEG, PNG, WebP, XLS, XLSX, CSV.`);
        continue;
      }
      if (file.size <= 0) {
        errors.push(`"${file.name}" is empty.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        errors.push(`"${file.name}" exceeds the 10 MB limit.`);
        continue;
      }
      const dup = combined.some((existing) => existing.name === file.name && existing.size === file.size);
      if (!dup) {
        combined.push(file);
      }
    }
    if (errors.length > 0) {
      setFileError(errors[0]);
    }
    setSelectedFiles(combined);
  };

  const handleFileSelection = (e) => {
    const incoming = Array.from(e.target.files || []);
    e.target.value = '';
    processIncomingFiles(incoming);
  };

  const handleDropFiles = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFiles(false);
    if (submitting) return;
    processIncomingFiles(e.dataTransfer?.files);
  };

  const removeSelectedFile = (index) => {
    setSelectedFiles((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !selectedEligible) return;
    setSubmitError('');

    const parsedAmount = Number(actualAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setSubmitError('Please enter a valid actual expenditure amount greater than ₹0.');
      return;
    }

    if (selectedFiles.length === 0) {
      setSubmitError('Please attach at least one mandatory supporting evidence document.');
      return;
    }

    setSubmitting(true);
    try {
      setUploadStatusText(`Preparing ${selectedFiles.length} evidence file(s)...`);
      const encodedDocs = [];
      for (let i = 0; i < selectedFiles.length; i++) {
        const f = selectedFiles[i];
        setUploadStatusText(`Encoding file ${i + 1} of ${selectedFiles.length}: ${f.name}`);
        const base64 = await readFileAsBase64(f);
        encodedDocs.push({
          filename: f.name,
          mimeType: f.type,
          size: f.size,
          base64
        });
      }

      setUploadStatusText('Submitting settlement and uploading evidence securely...');
      const res = await submitSettlement({
        proposalId: selectedEligible.id,
        actualAmount: parsedAmount,
        remarks: remarks.trim(),
        documents: encodedDocs
      });

      if (res?.success) {
        setSelectedEligible(null);
        setSelectedFiles([]);
      } else {
        setSubmitError(res?.error || 'Failed to submit settlement.');
      }
    } catch (err) {
      setSubmitError(err.message || 'Unexpected error submitting settlement.');
    } finally {
      setSubmitting(false);
      setUploadStatusText('');
    }
  };

  const handleOpenEvidence = async (settlementId, doc, download = false) => {
    setDocLoadingId(`${doc.id}:${download ? 'dl' : 'view'}`);
    try {
      const res = await getSettlementDocumentUrl(settlementId, doc.id, { download });
      if (res?.success && res.url) {
        if (download) {
          const a = document.createElement('a');
          a.href = res.url;
          a.download = doc.originalFilename || 'evidence';
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } else {
          setPreviewDoc({
            url: res.url,
            filename: doc.originalFilename,
            mimeType: doc.mimeType
          });
        }
      }
    } finally {
      setDocLoadingId(null);
    }
  };

  const parsedInputAmount = Number(actualAmount);
  const approvedRef = Number(selectedEligible?.approvedAmount || 0);
  const previewDiff = Number.isFinite(parsedInputAmount) ? parsedInputAmount - approvedRef : 0;

  return (
    <FacultyLayout pageTitle="Settlements">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Page Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
              Activity Settlements &amp; Evidence Submission
            </h1>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
              Submit actual expenditure and mandatory bills/receipts for your approved CSE department proposals.
            </p>
          </div>
        </div>

        {/* Summary Metric Strip */}
        <section className="cbm-section">
          <div className="cbm-metric-strip">
            <div className="cbm-metric-item cbm-metric-item-highlight">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Eligible Proposals</span>
                <div className="cbm-metric-icon cbm-metric-icon-gold">
                  <Receipt size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">{eligibleList.length}</div>
                <div className="cbm-metric-supporting">Approved proposals awaiting settlement</div>
              </div>
            </div>

            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Pending Admin Review</span>
                <div className="cbm-metric-icon">
                  <Clock size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">{pendingCount}</div>
                <div className="cbm-metric-supporting">Submitted with evidence for review</div>
              </div>
            </div>

            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Accepted Settlements</span>
                <div className="cbm-metric-icon">
                  <CheckCircle2 size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">{acceptedCount}</div>
                <div className="cbm-metric-supporting">Reconciled and finalized by Admin</div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 1: Eligible Approved Proposals */}
        <section className="cbm-section">
          <div className="cbm-section-header">
            <div>
              <h2 className="cbm-section-title">Approved Proposals Eligible for Settlement</h2>
              <p className="cbm-section-subtitle">
                Approved proposals under your account that do not yet have an active settlement submission
              </p>
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted)' }}>
              {eligibleList.length} Eligible
            </span>
          </div>

          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th>Reference No.</th>
                  <th>Academic Year</th>
                  <th>Event Name</th>
                  <th>Category / Subcategory</th>
                  <th>Faculty</th>
                  <th style={{ textAlign: 'right' }}>Approved Amount</th>
                  <th>Proposal Status</th>
                  <th>Settlement Status</th>
                  <th style={{ textAlign: 'center' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton rows={3} columns={9} />
                ) : eligibleList.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: '20px 14px', color: 'var(--text-muted)' }}>
                      All of your approved proposals already have a settlement submitted or finalized.
                    </td>
                  </tr>
                ) : (
                  eligibleList.map((prop) => (
                    <tr key={prop.id}>
                      <td style={{ fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace', fontSize: 12 }}>
                        {prop.proposalNumber}
                      </td>
                      <td style={{ color: 'var(--text-body)', fontSize: 12.5 }}>
                        {prop.academicYear || '—'}
                      </td>
                      <td style={{ fontWeight: 600, color: 'var(--text-heading)' }}>
                        {prop.title}
                      </td>
                      <td style={{ color: 'var(--text-body)', fontSize: 12.5 }}>
                        <div style={{ fontWeight: 500 }}>{prop.category || '—'}</div>
                        {prop.subCategory && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{prop.subCategory}</div>
                        )}
                      </td>
                      <td style={{ color: 'var(--text-body)', fontSize: 12.5 }}>
                        {prop.facultyName || user?.name}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text-heading)' }}>
                        ₹{Number(prop.approvedAmount || 0).toLocaleString('en-IN')}
                      </td>
                      <td>
                        <Badge status={prop.proposalStatus || 'Approved'} />
                      </td>
                      <td>
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>
                          Not Submitted
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={() => openSubmitModal(prop)}
                          className="cbm-btn cbm-btn-primary cbm-btn-sm"
                          style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                        >
                          <Receipt size={13} />
                          <span>Submit Settlement</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 2: Submitted Settlement History */}
        <section className="cbm-section">
          <div className="cbm-section-header">
            <div>
              <h2 className="cbm-section-title">Submitted Settlements History</h2>
              <p className="cbm-section-subtitle">
                Track submitted expenditure amounts, admin review status, and uploaded evidence documents
              </p>
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted)' }}>
              {(settlements || []).length} Record{(settlements || []).length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th>Reference No.</th>
                  <th>Academic Year</th>
                  <th>Event Name</th>
                  <th>Category / Subcategory</th>
                  <th style={{ textAlign: 'right' }}>Approved Amount</th>
                  <th style={{ textAlign: 'right' }}>Actual Expenditure</th>
                  <th>Submitted Date</th>
                  <th>Settlement Status</th>
                  <th style={{ textAlign: 'center' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton rows={3} columns={9} />
                ) : (settlements || []).length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: '20px 14px', color: 'var(--text-muted)' }}>
                      No settlements submitted yet.
                    </td>
                  </tr>
                ) : (
                  (settlements || []).map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace', fontSize: 12 }}>
                        {s.proposalNumber}
                      </td>
                      <td style={{ fontSize: 12.5, color: 'var(--text-body)' }}>
                        {s.academicYear || '—'}
                      </td>
                      <td style={{ fontWeight: 600, color: 'var(--text-heading)' }}>
                        {s.eventName}
                      </td>
                      <td style={{ fontSize: 12.5, color: 'var(--text-body)' }}>
                        <div>{s.categoryName}</div>
                        {s.subCategory && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.subCategory}</div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--text-heading)' }}>
                        ₹{Number(s.approvedAmount || 0).toLocaleString('en-IN')}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 700, color: s.isOverBudget ? 'var(--danger-text)' : '#0369A1' }}>
                          ₹{Number(s.actualAmount || 0).toLocaleString('en-IN')}
                        </div>
                        {s.isOverBudget && (
                          <div style={{ fontSize: 10.5, color: 'var(--danger-text)', fontWeight: 600 }}>
                            +₹{Math.abs(s.differenceAmount).toLocaleString('en-IN')} over
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                        {formatDateTime(s.submittedAt)}
                      </td>
                      <td>
                        <Badge status={s.status} />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={() => setViewingSettlement(s)}
                          className="cbm-btn cbm-btn-outline cbm-btn-sm"
                          style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                        >
                          <Eye size={12} />
                          <span>View ({s.documents?.length || 0} files)</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* SUBMIT SETTLEMENT MODAL */}
        {selectedEligible && (
          <div onClick={closeSubmitModal} className="cbm-modal-backdrop" role="dialog" aria-modal="true">
            <div
              onClick={(e) => e.stopPropagation()}
              className="cbm-modal-content"
              style={{ maxWidth: 600, padding: '20px 24px', maxHeight: '90vh', overflowY: 'auto' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Receipt size={18} color="var(--primary)" />
                  <div>
                    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--text-heading)' }}>
                      Submit Activity Settlement
                    </h2>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Enter actual expenditure and attach mandatory bills/receipts
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeSubmitModal}
                  disabled={submitting}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>

              {submitError && (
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
                  <span>{submitError}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Read-only Proposal Reference Details */}
                <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--slate-50)', border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: 8 }}>
                    Approved Proposal Details (Read-Only)
                  </span>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Proposal Reference No.</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 12.5, fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace' }}>
                        {selectedEligible.proposalNumber}
                      </p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Category</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)' }}>
                        {selectedEligible.category}
                        {selectedEligible.subCategory ? ` • ${selectedEligible.subCategory}` : ''}
                      </p>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Event Name</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 13, fontWeight: 600, color: 'var(--text-heading)' }}>
                        {selectedEligible.title}
                      </p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Academic Year</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 12.5, fontWeight: 500, color: 'var(--text-body)' }}>
                        {selectedEligible.academicYear || '—'}
                      </p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Approved Proposal Amount</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 15, fontWeight: 800, color: 'var(--text-heading)' }}>
                        ₹{Number(selectedEligible.approvedAmount || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Actual Expenditure Input */}
                <div className="cbm-input-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="faculty-actual-amount" className="cbm-label" style={{ fontSize: 12.5 }}>
                    Actual Expenditure Amount (₹) <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <input
                    id="faculty-actual-amount"
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    disabled={submitting}
                    value={actualAmount}
                    onChange={(e) => setActualAmount(e.target.value)}
                    placeholder="Enter actual spent amount"
                    className="cbm-input"
                    style={{ height: 40, fontSize: 14, fontWeight: 700 }}
                  />
                  {actualAmount && Number.isFinite(parsedInputAmount) && parsedInputAmount > 0 && (
                    <div style={{ marginTop: 5, fontSize: 11.5 }}>
                      {previewDiff > 0 ? (
                        <span style={{ color: '#B45309', fontWeight: 600 }}>
                          ⚠ Actual expenditure exceeds approved amount by ₹{previewDiff.toLocaleString('en-IN')} (allowed for admin review).
                        </span>
                      ) : previewDiff < 0 ? (
                        <span style={{ color: 'var(--success-text)', fontWeight: 600 }}>
                          ✓ Under budget by ₹{Math.abs(previewDiff).toLocaleString('en-IN')} (returned to category upon admin acceptance).
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>
                          Exact match with approved amount.
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Mandatory Evidence Documents */}
                <div className="cbm-input-group" style={{ marginBottom: 0 }}>
                  <label className="cbm-label" style={{ fontSize: 12.5 }}>
                    Supporting Evidence Documents <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <div
                    role="button"
                    tabIndex={submitting ? -1 : 0}
                    onClick={() => {
                      if (!submitting) fileInputRef.current?.click();
                    }}
                    onKeyDown={(e) => {
                      if (!submitting && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!submitting) setIsDraggingFiles(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!submitting) setIsDraggingFiles(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingFiles(false);
                    }}
                    onDrop={handleDropFiles}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      padding: '16px 12px',
                      border: `1.5px dashed ${isDraggingFiles ? 'var(--gold)' : 'var(--border-strong)'}`,
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: isDraggingFiles ? 'var(--gold-subtle)' : 'var(--bg-page)',
                      cursor: submitting ? 'not-allowed' : 'pointer',
                      textAlign: 'center',
                      position: 'relative',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <Upload size={18} color="var(--primary)" />
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)' }}>
                      Click or drag &amp; drop bills, vouchers, or receipts (Multiple files supported)
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      PDF, JPG, JPEG, PNG, WebP, XLS, XLSX, CSV • Max 10 MB per file (up to 10 files)
                    </span>
                    <input
                      ref={fileInputRef}
                      id="settlement-evidence-files"
                      type="file"
                      multiple
                      disabled={submitting}
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.xls,.xlsx,.csv"
                      onChange={handleFileSelection}
                      style={{
                        position: 'absolute',
                        width: 1,
                        height: 1,
                        opacity: 0,
                        overflow: 'hidden',
                        pointerEvents: 'none'
                      }}
                      tabIndex={-1}
                    />
                  </div>

                  {fileError && (
                    <div
                      role="alert"
                      style={{
                        marginTop: 8,
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: 'var(--danger-bg)',
                        border: '1px solid var(--danger-border)',
                        color: 'var(--danger-text)',
                        fontSize: 12,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6
                      }}
                    >
                      <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                      <span>{fileError}</span>
                    </div>
                  )}

                  {selectedFiles.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                      {selectedFiles.map((file, idx) => (
                        <div
                          key={`${file.name}-${file.size}-${idx}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '7px 10px',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border)',
                            backgroundColor: '#FFFFFF'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <FileText size={14} color="var(--primary)" style={{ flexShrink: 0 }} />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-heading)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {file.name}
                              </div>
                              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                                {formatFileSize(file.size)}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => removeSelectedFile(idx)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: 4 }}
                            title="Remove file"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Optional Remarks */}
                <div className="cbm-input-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="faculty-settlement-remarks" className="cbm-label" style={{ fontSize: 12.5 }}>
                    Settlement Remarks <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>(Optional)</span>
                  </label>
                  <textarea
                    id="faculty-settlement-remarks"
                    rows={2}
                    disabled={submitting}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Bill numbers, vendor notes, or justification for variance..."
                    className="cbm-input"
                    style={{ height: 'auto', padding: '8px 10px', fontSize: 12.5 }}
                  />
                </div>

                {/* Review Information Summary */}
                <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--warning-bg)', border: '1px solid var(--warning-border)', fontSize: 11.5, color: 'var(--text-body)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--gold-text)', marginBottom: 3 }}>
                    <ShieldCheck size={14} />
                    <span>Review Before Submitting</span>
                  </div>
                  Once submitted, status becomes <strong>Pending Admin Review</strong>. Amount and uploaded evidence cannot be edited by faculty after submission, and category budget is updated only upon Admin acceptance.
                </div>

                {uploadStatusText && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--primary)', fontWeight: 600 }}>
                    <Loader2 size={14} className="animate-spin" />
                    <span>{uploadStatusText}</span>
                  </div>
                )}

                {submitError && (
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
                    <span>{submitError}</span>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                  <button
                    type="button"
                    onClick={closeSubmitModal}
                    disabled={submitting}
                    className="cbm-btn cbm-btn-outline"
                    style={{ height: 36, fontSize: 13 }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="cbm-btn cbm-btn-primary"
                    style={{ height: 36, fontSize: 13 }}
                  >
                    {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    <span>{submitting ? 'Submitting...' : 'Submit Settlement'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* VIEW SUBMITTED SETTLEMENT & EVIDENCE MODAL */}
        {viewingSettlement && (
          <div onClick={() => { setViewingSettlement(null); setPreviewDoc(null); }} className="cbm-modal-backdrop" role="dialog" aria-modal="true">
            <div
              onClick={(e) => e.stopPropagation()}
              className="cbm-modal-content"
              style={{ maxWidth: 620, padding: '20px 24px', maxHeight: '90vh', overflowY: 'auto' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                <div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase' }}>
                    Settlement Submission Details
                  </span>
                  <h2 style={{ fontSize: 16, fontWeight: 700, margin: '2px 0 0 0', color: 'var(--text-heading)' }}>
                    {viewingSettlement.proposalNumber}
                  </h2>
                </div>
                <Badge status={viewingSettlement.status} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: 12, backgroundColor: 'var(--bg-page)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Event Name</span>
                    <p style={{ margin: '2px 0 0 0', fontSize: 13, fontWeight: 600 }}>{viewingSettlement.eventName}</p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Category / Subcategory</span>
                    <p style={{ margin: '2px 0 0 0', fontSize: 12.5, fontWeight: 600 }}>
                      {viewingSettlement.categoryName}{viewingSettlement.subCategory ? ` • ${viewingSettlement.subCategory}` : ''}
                    </p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Approved Amount</span>
                    <p style={{ margin: '2px 0 0 0', fontSize: 14, fontWeight: 700 }}>
                      ₹{Number(viewingSettlement.approvedAmount || 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Actual Expenditure</span>
                    <p style={{ margin: '2px 0 0 0', fontSize: 14, fontWeight: 800, color: viewingSettlement.isOverBudget ? 'var(--danger-text)' : '#0369A1' }}>
                      ₹{Number(viewingSettlement.actualAmount || 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Submitted Date</span>
                    <p style={{ margin: '2px 0 0 0', fontSize: 12.5 }}>{formatDateTime(viewingSettlement.submittedAt)}</p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Accepted Date</span>
                    <p style={{ margin: '2px 0 0 0', fontSize: 12.5 }}>{formatDateTime(viewingSettlement.acceptedAt)}</p>
                  </div>
                </div>

                {viewingSettlement.facultyRemarks && (
                  <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', backgroundColor: '#FFFFFF' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Your Remarks</span>
                    <p style={{ margin: '4px 0 0 0', fontSize: 12.5 }}>{viewingSettlement.facultyRemarks}</p>
                  </div>
                )}

                {viewingSettlement.adminRemarks && (
                  <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', border: '1px solid var(--gold-border)', backgroundColor: 'var(--gold-subtle)' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', textTransform: 'uppercase' }}>Admin Remarks</span>
                    <p style={{ margin: '4px 0 0 0', fontSize: 12.5 }}>{viewingSettlement.adminRemarks}</p>
                  </div>
                )}

                {/* Uploaded Evidence List */}
                <div>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-heading)', display: 'block', marginBottom: 6 }}>
                    Uploaded Evidence Documents ({viewingSettlement.documents?.length || 0})
                  </span>
                  {(!viewingSettlement.documents || viewingSettlement.documents.length === 0) ? (
                    <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>No documents recorded.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {viewingSettlement.documents.map((doc) => (
                        <div
                          key={doc.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 10px',
                            border: '1px solid var(--border)',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: '#FFFFFF',
                            gap: 10
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <FileText size={15} color="var(--primary)" style={{ flexShrink: 0 }} />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {doc.originalFilename}
                              </div>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                {formatFileSize(doc.fileSize)} • {formatDateTime(doc.uploadedAt)}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                            <button
                              type="button"
                              disabled={docLoadingId === `${doc.id}:view`}
                              onClick={() => handleOpenEvidence(viewingSettlement.id, doc, false)}
                              className="cbm-btn cbm-btn-outline cbm-btn-sm"
                              style={{ height: 28, fontSize: 11.5 }}
                            >
                              <Eye size={12} />
                              <span>Preview</span>
                            </button>
                            <button
                              type="button"
                              disabled={docLoadingId === `${doc.id}:dl`}
                              onClick={() => handleOpenEvidence(viewingSettlement.id, doc, true)}
                              className="cbm-btn cbm-btn-outline cbm-btn-sm"
                              style={{ height: 28, fontSize: 11.5 }}
                            >
                              <Download size={12} />
                              <span>Download</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {previewDoc && (
                  <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 10, backgroundColor: 'var(--bg-page)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 700 }}>{previewDoc.filename}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {previewDoc.mimeType === 'application/pdf' && (
                          <a
                            href={previewDoc.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ fontSize: 11.5, color: 'var(--primary)', fontWeight: 600, textDecoration: 'underline' }}
                          >
                            Open in new tab
                          </a>
                        )}
                        <button type="button" onClick={() => setPreviewDoc(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11.5, color: 'var(--text-muted)' }}>
                          Close Preview
                        </button>
                      </div>
                    </div>
                    {previewDoc.mimeType?.startsWith('image/') ? (
                      <img src={previewDoc.url} alt={previewDoc.filename} style={{ maxWidth: '100%', maxHeight: 340, display: 'block', margin: '0 auto', borderRadius: 4 }} />
                    ) : previewDoc.mimeType === 'application/pdf' ? (
                      <iframe src={previewDoc.url} title={previewDoc.filename} style={{ width: '100%', height: 380, border: 'none', borderRadius: 4 }} />
                    ) : (
                      <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Inline preview is not supported for this file type. Use Download or{' '}
                        <a href={previewDoc.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)', textDecoration: 'underline' }}>
                          open in new tab
                        </a>.
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => { setViewingSettlement(null); setPreviewDoc(null); }}
                  className="cbm-btn cbm-btn-outline"
                  style={{ width: '100%', height: 36, marginTop: 4 }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </FacultyLayout>
  );
};
