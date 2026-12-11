import React, { useState, useMemo } from 'react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { useAuth } from '../context/AuthContext';
import { useBudget } from '../context/BudgetContext';
import { Badge } from '../components/common/Badge';
import { TableSkeleton } from '../components/common/Skeleton';
import {
  Receipt,
  Eye,
  Download,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileText,
  Filter,
  Search,
  X,
  Loader2,
  IndianRupee,
  RefreshCw
} from 'lucide-react';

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

const formatCurrency = (val) => {
  const num = Number(val || 0);
  return num < 0
    ? `-₹${Math.abs(num).toLocaleString('en-IN')}`
    : `₹${num.toLocaleString('en-IN')}`;
};

export const AdminSettlementsPage = () => {
  const { isAdmin } = useAuth();
  const {
    settlements,
    academicYears,
    categories,
    acceptSettlement,
    getSettlementDocumentUrl,
    retrySettlementDriveUpload,
    loading
  } = useBudget();

  // Filter State
  const [statusFilter, setStatusFilter] = useState('All');
  const [facultySearch, setFacultySearch] = useState('');
  const [academicYearFilter, setAcademicYearFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');

  // Review Modal State
  const [reviewing, setReviewing] = useState(null);
  const [adminRemarks, setAdminRemarks] = useState('');
  const [confirmAcceptStep, setConfirmAcceptStep] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [reviewError, setReviewError] = useState('');

  // Evidence Preview State
  const [docLoadingId, setDocLoadingId] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [evidenceReviewedIds, setEvidenceReviewedIds] = useState(() => new Set());
  const [retryingDrive, setRetryingDrive] = useState(false);

  const clearPreviewDoc = () => {
    if (previewDoc?.isObjectUrl && previewDoc?.url) {
      try { URL.revokeObjectURL(previewDoc.url); } catch { /* ignore */ }
    }
    setPreviewDoc(null);
  };

  const filteredSettlements = useMemo(() => {
    return (settlements || []).filter((s) => {
      if (statusFilter !== 'All' && s.status !== statusFilter) return false;
      if (academicYearFilter !== 'All' && s.academicYearId !== academicYearFilter) return false;
      if (categoryFilter !== 'All' && s.categoryId !== categoryFilter && s.categoryName !== categoryFilter) {
        return false;
      }
      if (facultySearch.trim()) {
        const needle = facultySearch.trim().toLowerCase();
        const hit =
          (s.facultyName || '').toLowerCase().includes(needle) ||
          (s.facultyEmail || '').toLowerCase().includes(needle) ||
          (s.proposalNumber || '').toLowerCase().includes(needle) ||
          (s.eventName || '').toLowerCase().includes(needle);
        if (!hit) return false;
      }
      return true;
    });
  }, [settlements, statusFilter, academicYearFilter, categoryFilter, facultySearch]);

  const metrics = useMemo(() => {
    const all = settlements || [];
    const pending = all.filter((s) => s.status === 'Pending Admin Review');
    const accepted = all.filter((s) => s.status === 'Accepted');
    return {
      pendingCount: pending.length,
      acceptedCount: accepted.length,
      totalActual: accepted.reduce((sum, s) => sum + Number(s.actualAmount || 0), 0),
      overBudgetCount: accepted.filter((s) => Number(s.actualAmount || 0) > Number(s.approvedAmount || 0)).length
    };
  }, [settlements]);

  // Keep reviewing modal synced with latest context data
  const activeReviewSettlement = useMemo(() => {
    if (!reviewing) return null;
    return (settlements || []).find((s) => s.id === reviewing.id) || reviewing;
  }, [reviewing, settlements]);

  const openReviewModal = (s) => {
    setReviewing(s);
    setAdminRemarks(s.adminRemarks || '');
    setConfirmAcceptStep(false);
    setReviewError('');
    clearPreviewDoc();
  };

  const closeReviewModal = () => {
    if (accepting) return;
    setReviewing(null);
    setConfirmAcceptStep(false);
    setReviewError('');
    clearPreviewDoc();
  };

  const handleEvidenceAction = async (settlementId, doc, download = false) => {
    setDocLoadingId(`${doc.id}:${download ? 'dl' : 'view'}`);
    try {
      const res = await getSettlementDocumentUrl(settlementId, doc.id, { download });
      if (res?.success && res.url) {
        setEvidenceReviewedIds((prev) => {
          const next = new Set(prev);
          next.add(settlementId);
          return next;
        });

        if (download) {
          const a = document.createElement('a');
          a.href = res.url;
          a.download = doc.driveFilename || doc.originalFilename || 'evidence';
          if (!res.isObjectUrl) {
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
          }
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          if (res.isObjectUrl) {
            setTimeout(() => { try { URL.revokeObjectURL(res.url); } catch { /* ignore */ } }, 10000);
          }
        } else {
          clearPreviewDoc();
          setPreviewDoc({
            url: res.url,
            isObjectUrl: res.isObjectUrl,
            filename: doc.driveFilename || doc.originalFilename,
            mimeType: doc.mimeType || res.mimeType
          });
        }
      }
    } finally {
      setDocLoadingId(null);
    }
  };

  const handleRetryDriveSync = async (settlementId) => {
    if (!isAdmin || retryingDrive) return;
    setRetryingDrive(true);
    try {
      await retrySettlementDriveUpload(settlementId);
    } finally {
      setRetryingDrive(false);
    }
  };

  const handleAcceptConfirmed = async () => {
    if (!isAdmin || !activeReviewSettlement || accepting) return;
    setReviewError('');

    if (activeReviewSettlement.status !== 'Pending Admin Review') {
      setReviewError('This settlement has already been accepted.');
      return;
    }

    if (!activeReviewSettlement.documents || activeReviewSettlement.documents.length === 0) {
      setReviewError('Cannot accept settlement: no evidence documents are attached.');
      return;
    }

    setAccepting(true);
    try {
      const res = await acceptSettlement(activeReviewSettlement.id, {
        remarks: adminRemarks.trim()
      });
      if (res?.success) {
        setReviewing(null);
        setConfirmAcceptStep(false);
      } else {
        setReviewError(res?.error || 'Failed to accept settlement.');
        setConfirmAcceptStep(false);
      }
    } finally {
      setAccepting(false);
    }
  };

  // Projected category remaining balance preview for activeReviewSettlement
  const projectedCategoryBalance = useMemo(() => {
    if (!activeReviewSettlement) return null;
    const cat = (categories || []).find((c) => c.id === activeReviewSettlement.categoryId);
    const allocated = Number(activeReviewSettlement.categoryAllocatedAmount ?? cat?.allocated_amount ?? 0);
    const currentSpent = Number(activeReviewSettlement.categorySpentAmount ?? cat?.spent_amount ?? 0);
    const approved = Number(activeReviewSettlement.approvedAmount || 0);
    const actual = Number(activeReviewSettlement.actualAmount || 0);

    const willReleaseReservation =
      activeReviewSettlement.hasApprovedTransaction || activeReviewSettlement.reservationStatus === 'reserved';
    const isVerifiedNotReserved = activeReviewSettlement.reservationStatus === 'not_reserved';

    let projectedSpent = currentSpent;
    let adjustmentMode = 'legacy_preserved';
    if (willReleaseReservation) {
      projectedSpent = currentSpent - approved + actual;
      adjustmentMode = 'automatic_adjustment';
    } else if (isVerifiedNotReserved) {
      projectedSpent = currentSpent + actual;
      adjustmentMode = 'not_reserved';
    }

    return {
      allocated,
      currentSpent,
      projectedSpent,
      projectedRemaining: allocated - projectedSpent,
      willReleaseReservation,
      adjustmentMode
    };
  }, [activeReviewSettlement, categories]);

  const distinctCategoryOptions = useMemo(() => {
    const map = new Map();
    (categories || []).forEach((c) => {
      if (c?.id && c?.name && !map.has(c.id)) map.set(c.id, c.name);
    });
    (settlements || []).forEach((s) => {
      if (s?.categoryId && s?.categoryName && !map.has(s.categoryId)) {
        map.set(s.categoryId, s.categoryName);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [categories, settlements]);

  const hasReviewedEvidence = activeReviewSettlement
    ? (evidenceReviewedIds.has(activeReviewSettlement.id) || (activeReviewSettlement.documents?.length || 0) === 0)
    : false;

  return (
    <DashboardLayout pageTitle="Settlements">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
              Department Settlement Management
            </h1>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
              Review faculty expenditure submissions, inspect uploaded bills/receipts, and finalize budget settlements.
            </p>
          </div>
        </div>

        {/* Summary Metric Strip */}
        <section className="cbm-section">
          <div className="cbm-metric-strip">
            <div className="cbm-metric-item cbm-metric-item-highlight">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Pending Admin Review</span>
                <div className="cbm-metric-icon cbm-metric-icon-gold">
                  <Clock size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">{metrics.pendingCount}</div>
                <div className="cbm-metric-supporting">Awaiting evidence verification</div>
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
                <div className="cbm-metric-value">{metrics.acceptedCount}</div>
                <div className="cbm-metric-supporting">Finalized in budget &amp; ledger</div>
              </div>
            </div>

            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Total Actual Expenditure</span>
                <div className="cbm-metric-icon">
                  <IndianRupee size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">₹{metrics.totalActual.toLocaleString('en-IN')}</div>
                <div className="cbm-metric-supporting">Sum of accepted settlements</div>
              </div>
            </div>
          </div>
        </section>

        {/* Settlements Register & Filters */}
        <section className="cbm-section">
          <div className="cbm-section-header">
            <div>
              <h2 className="cbm-section-title">Faculty Settlement Submissions</h2>
              <p className="cbm-section-subtitle">
                Centralized register of pending reviews and accepted settlements
              </p>
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted)' }}>
              Showing {filteredSettlements.length} of {(settlements || []).length}
            </span>
          </div>

          {/* Filter Toolbar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Filter size={14} color="var(--slate-500)" /> Status:
              </span>
              {['All', 'Pending Admin Review', 'Accepted'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12.5,
                    fontWeight: statusFilter === st ? 600 : 500,
                    backgroundColor: statusFilter === st ? 'var(--primary)' : 'var(--bg-surface)',
                    color: statusFilter === st ? '#FFFFFF' : 'var(--text-body)',
                    border: statusFilter === st ? '1px solid var(--primary)' : '1px solid var(--border)',
                    cursor: 'pointer'
                  }}
                >
                  {st}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 10 }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
                <input
                  type="text"
                  placeholder="Search faculty name, ref no, event..."
                  value={facultySearch}
                  onChange={(e) => setFacultySearch(e.target.value)}
                  className="cbm-input"
                  style={{ height: 38, paddingLeft: 32, fontSize: 13 }}
                />
              </div>

              <select
                value={academicYearFilter}
                onChange={(e) => setAcademicYearFilter(e.target.value)}
                className="cbm-select"
                style={{ height: 38, fontSize: 13 }}
              >
                <option value="All">All Academic Years</option>
                {(academicYears || []).map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    {ay.name || ay.academicYear}
                  </option>
                ))}
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="cbm-select"
                style={{ height: 38, fontSize: 13 }}
              >
                <option value="All">All Categories</option>
                {distinctCategoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th>Proposal &amp; Event</th>
                  <th>Faculty Name</th>
                  <th>Category / Subcategory</th>
                  <th style={{ textAlign: 'right' }}>Approved / Actual</th>
                  <th>Status &amp; Date</th>
                  <th style={{ textAlign: 'center' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton rows={4} columns={6} />
                ) : filteredSettlements.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '20px 14px', color: 'var(--text-muted)' }}>
                      No settlement records match your selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredSettlements.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-heading)' }}>{s.eventName}</div>
                        <div style={{ fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace', fontSize: 11.5, marginTop: 2 }}>
                          {s.proposalNumber}
                        </div>
                        {s.academicYear && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.academicYear}</div>
                        )}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-heading)' }}>{s.facultyName}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.facultyEmail}</div>
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        <div style={{ fontWeight: 500, color: 'var(--text-body)' }}>{s.categoryName}</div>
                        {s.subCategory && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.subCategory}</div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          Approved: ₹{Number(s.approvedAmount || 0).toLocaleString('en-IN')}
                        </div>
                        <div style={{ fontWeight: 700, color: s.isOverBudget ? 'var(--danger-text)' : '#0369A1', marginTop: 2 }}>
                          Actual: ₹{Number(s.actualAmount || 0).toLocaleString('en-IN')}
                        </div>
                        {s.differenceAmount !== 0 && (
                          <div style={{ fontSize: 10.5, fontWeight: 600, color: s.differenceAmount > 0 ? 'var(--danger-text)' : 'var(--success-text)' }}>
                            {s.differenceAmount > 0
                              ? `+₹${s.differenceAmount.toLocaleString('en-IN')} over`
                              : `-₹${Math.abs(s.differenceAmount).toLocaleString('en-IN')} saved`}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <Badge status={s.status} />
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {formatDateTime(s.submittedAt)}
                          </span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={() => openReviewModal(s)}
                          className={`cbm-btn cbm-btn-sm ${s.status === 'Pending Admin Review' ? 'cbm-btn-primary' : 'cbm-btn-outline'}`}
                          style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                        >
                          <Receipt size={13} />
                          <span>{s.status === 'Pending Admin Review' ? 'Review' : 'View'}</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* ADMIN REVIEW & ACCEPTANCE MODAL */}
        {activeReviewSettlement && (
          <div onClick={closeReviewModal} className="cbm-modal-backdrop" role="dialog" aria-modal="true">
            <div
              onClick={(e) => e.stopPropagation()}
              className="cbm-modal-content"
              style={{ maxWidth: 680, padding: '20px 24px', maxHeight: '92vh', overflowY: 'auto' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                <div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Admin Settlement Review
                  </span>
                  <h2 style={{ fontSize: 16, fontWeight: 700, margin: '2px 0 0 0', color: 'var(--text-heading)' }}>
                    {activeReviewSettlement.proposalNumber}
                  </h2>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Badge status={activeReviewSettlement.status} />
                  <button
                    type="button"
                    onClick={closeReviewModal}
                    disabled={accepting}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {reviewError && (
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
                    marginBottom: 12
                  }}
                >
                  <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                  <span>{reviewError}</span>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Proposal Details */}
                <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: 8 }}>
                    Proposal Details
                  </span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Faculty Name</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 13, fontWeight: 600 }}>{activeReviewSettlement.facultyName}</p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Academic Year</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 13, fontWeight: 600 }}>{activeReviewSettlement.academicYear || '—'}</p>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Event Name</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 13.5, fontWeight: 600 }}>{activeReviewSettlement.eventName}</p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Category / Subcategory</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 12.5, fontWeight: 600 }}>
                        {activeReviewSettlement.categoryName}
                        {activeReviewSettlement.subCategory ? ` • ${activeReviewSettlement.subCategory}` : ''}
                      </p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Proposal Approval Date</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 12.5 }}>{formatDateTime(activeReviewSettlement.proposalAcceptedAt)}</p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Original / Approved Amount</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 15, fontWeight: 800 }}>
                        ₹{Number(activeReviewSettlement.approvedAmount || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Settlement Financial Comparison */}
                <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: 8 }}>
                    Settlement Details
                  </span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Actual Expenditure</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 18, fontWeight: 800, color: activeReviewSettlement.isOverBudget ? 'var(--danger-text)' : '#0369A1' }}>
                        ₹{Number(activeReviewSettlement.actualAmount || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Difference (Actual - Approved)</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 15, fontWeight: 700, color: activeReviewSettlement.differenceAmount > 0 ? 'var(--danger-text)' : activeReviewSettlement.differenceAmount < 0 ? 'var(--success-text)' : 'var(--text-heading)' }}>
                        {activeReviewSettlement.differenceAmount > 0
                          ? `+₹${activeReviewSettlement.differenceAmount.toLocaleString('en-IN')} (Over Budget)`
                          : activeReviewSettlement.differenceAmount < 0
                            ? `-₹${Math.abs(activeReviewSettlement.differenceAmount).toLocaleString('en-IN')} (Savings)`
                            : '₹0 (Exact Match)'}
                      </p>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Submission Date</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 12.5 }}>{formatDateTime(activeReviewSettlement.submittedAt)}</p>
                    </div>
                    {activeReviewSettlement.acceptedAt && (
                      <div>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Accepted Date</span>
                        <p style={{ margin: '2px 0 0 0', fontSize: 12.5 }}>
                          {formatDateTime(activeReviewSettlement.acceptedAt)}
                          {activeReviewSettlement.reviewerName ? ` by ${activeReviewSettlement.reviewerName}` : ''}
                        </p>
                      </div>
                    )}
                  </div>

                  {activeReviewSettlement.facultyRemarks && (
                    <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>Faculty Remarks:</span>
                      <p style={{ margin: '2px 0 0 0', fontSize: 12.5 }}>{activeReviewSettlement.facultyRemarks}</p>
                    </div>
                  )}
                </div>

                {/* Over-budget warning */}
                {activeReviewSettlement.isOverBudget && (
                  <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: '#FFFBEB', border: '1.5px solid #FDE68A', color: '#92400E', fontSize: 12.5 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                      <AlertTriangle size={15} />
                      <span>Over-Budget Expenditure Warning</span>
                    </div>
                    <p style={{ margin: '4px 0 0 0', lineHeight: 1.45 }}>
                      Actual expenditure (<strong>₹{Number(activeReviewSettlement.actualAmount).toLocaleString('en-IN')}</strong>) exceeds the approved amount (<strong>₹{Number(activeReviewSettlement.approvedAmount).toLocaleString('en-IN')}</strong>) by <strong>₹{activeReviewSettlement.differenceAmount.toLocaleString('en-IN')}</strong>. Accepting this settlement will record the full actual expenditure without capping, even if category remaining balance becomes negative.
                    </p>
                  </div>
                )}

                {/* Projected Category Budget Impact (for Pending Admin Review) */}
                {activeReviewSettlement.status === 'Pending Admin Review' && projectedCategoryBalance && (
                  <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border)', fontSize: 12 }}>
                    <span style={{ fontWeight: 700, color: 'var(--text-heading)', display: 'block', marginBottom: 4 }}>
                      Projected Category Impact ({activeReviewSettlement.categoryName})
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                      <div>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>Allocated</span>
                        <div style={{ fontWeight: 700 }}>₹{projectedCategoryBalance.allocated.toLocaleString('en-IN')}</div>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>Projected Spent</span>
                        <div style={{ fontWeight: 700 }}>₹{projectedCategoryBalance.projectedSpent.toLocaleString('en-IN')}</div>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>Projected Remaining</span>
                        <div style={{ fontWeight: 800, color: projectedCategoryBalance.projectedRemaining < 0 ? 'var(--danger-text)' : 'var(--success-text)' }}>
                          {formatCurrency(projectedCategoryBalance.projectedRemaining)}
                        </div>
                      </div>
                    </div>
                    {projectedCategoryBalance.adjustmentMode === 'legacy_preserved' && (
                      <p style={{ margin: '6px 0 0 0', fontSize: 11, color: 'var(--text-muted)' }}>
                        Legacy proposal without a linked reservation transaction: stored category balance is preserved automatically upon acceptance.
                      </p>
                    )}
                  </div>
                )}

                {/* Evidence Documents List */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-heading)' }}>
                      Uploaded Evidence Documents ({activeReviewSettlement.documents?.length || 0})
                    </span>
                    {isAdmin &&
                      activeReviewSettlement.status === 'Accepted' &&
                      (activeReviewSettlement.documents || []).some((d) => d.transferStatus === 'failed' || d.transferStatus === 'queued') && (
                        <button
                          type="button"
                          disabled={retryingDrive}
                          onClick={() => handleRetryDriveSync(activeReviewSettlement.id)}
                          className="cbm-btn cbm-btn-outline cbm-btn-sm"
                          style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                        >
                          <RefreshCw size={11} />
                          <span>{retryingDrive ? 'Syncing...' : 'Retry Google Drive Sync'}</span>
                        </button>
                      )}
                  </div>
                  {(!activeReviewSettlement.documents || activeReviewSettlement.documents.length === 0) ? (
                    <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', fontSize: 12 }}>
                      No evidence documents attached. Acceptance is blocked until evidence exists.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {activeReviewSettlement.documents.map((doc) => {
                        const st = doc.transferStatus || 'pending_approval';
                        const statusLabel =
                          st === 'completed'
                            ? 'Stored in Google Drive'
                            : st === 'failed'
                              ? 'Drive Sync Failed'
                              : st === 'queued' || st === 'uploading' || st === 'verifying'
                                ? 'Queued for Drive'
                                : 'Pending Approval (Temp Storage)';
                        const statusColor =
                          st === 'completed'
                            ? 'var(--success-text)'
                            : st === 'failed'
                              ? 'var(--danger-text)'
                              : 'var(--gold-text)';
                        return (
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
                                <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {doc.driveFilename || doc.originalFilename}
                                </div>
                                <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                  <span>{formatFileSize(doc.fileSize)} • {formatDateTime(doc.uploadedAt)}</span>
                                  <span>•</span>
                                  <span style={{ fontWeight: 700, color: statusColor }}>{statusLabel}</span>
                                </div>
                                {doc.lastError && st === 'failed' && (
                                  <div style={{ fontSize: 10.5, color: 'var(--danger-text)' }}>{doc.lastError}</div>
                                )}
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                              <button
                                type="button"
                                disabled={docLoadingId === `${doc.id}:view`}
                                onClick={() => handleEvidenceAction(activeReviewSettlement.id, doc, false)}
                                className="cbm-btn cbm-btn-outline cbm-btn-sm"
                                style={{ height: 28, fontSize: 11.5 }}
                              >
                                <Eye size={12} />
                                <span>Preview</span>
                              </button>
                              <button
                                type="button"
                                disabled={docLoadingId === `${doc.id}:dl`}
                                onClick={() => handleEvidenceAction(activeReviewSettlement.id, doc, true)}
                                className="cbm-btn cbm-btn-outline cbm-btn-sm"
                                style={{ height: 28, fontSize: 11.5 }}
                              >
                                <Download size={12} />
                                <span>Download</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Inline Preview Box */}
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
                        <button type="button" onClick={clearPreviewDoc} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11.5, color: 'var(--text-muted)' }}>
                          Close Preview
                        </button>
                      </div>
                    </div>
                    {previewDoc.mimeType?.startsWith('image/') ? (
                      <img src={previewDoc.url} alt={previewDoc.filename} style={{ maxWidth: '100%', maxHeight: 360, display: 'block', margin: '0 auto', borderRadius: 4 }} />
                    ) : previewDoc.mimeType === 'application/pdf' ? (
                      <iframe src={previewDoc.url} title={previewDoc.filename} style={{ width: '100%', height: 400, border: 'none', borderRadius: 4 }} />
                    ) : (
                      <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Inline preview unavailable for this format. Use Download or{' '}
                        <a href={previewDoc.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)', textDecoration: 'underline' }}>
                          open in new tab
                        </a>.
                      </p>
                    )}
                  </div>
                )}

                {/* Admin Remarks + Final Acceptance Controls */}
                {activeReviewSettlement.status === 'Pending Admin Review' && isAdmin ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <div>
                      <label className="cbm-label" htmlFor="admin-settlement-remarks">
                        Admin Remarks <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>(Optional)</span>
                      </label>
                      <textarea
                        id="admin-settlement-remarks"
                        rows={2}
                        disabled={accepting}
                        value={adminRemarks}
                        onChange={(e) => setAdminRemarks(e.target.value)}
                        placeholder="Verification notes, voucher references, or audit remarks..."
                        className="cbm-input"
                        style={{ height: 'auto', padding: '8px 10px', fontSize: 12.5 }}
                      />
                    </div>

                    {!hasReviewedEvidence && (
                      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--gold-text)', fontWeight: 600 }}>
                        Please preview or download at least one evidence document before accepting this settlement.
                      </p>
                    )}

                    {confirmAcceptStep ? (
                      <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--gold-subtle)', border: '1.5px solid var(--gold-border)' }}>
                        <p style={{ margin: '0 0 10px 0', fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)' }}>
                          Confirm final acceptance of ₹{Number(activeReviewSettlement.actualAmount || 0).toLocaleString('en-IN')}? This action atomically updates category budget and transaction records and cannot be undone.
                        </p>
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            disabled={accepting}
                            onClick={() => setConfirmAcceptStep(false)}
                            className="cbm-btn cbm-btn-outline cbm-btn-sm"
                          >
                            Back
                          </button>
                          <button
                            type="button"
                            disabled={accepting}
                            onClick={handleAcceptConfirmed}
                            className="cbm-btn cbm-btn-primary cbm-btn-sm"
                          >
                            {accepting ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                            <span>{accepting ? 'Accepting...' : 'Confirm & Accept Settlement'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                        <button
                          type="button"
                          onClick={closeReviewModal}
                          className="cbm-btn cbm-btn-outline"
                          style={{ height: 36, fontSize: 13 }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={
                            accepting ||
                            !hasReviewedEvidence ||
                            (activeReviewSettlement.documents?.length || 0) === 0
                          }
                          onClick={() => setConfirmAcceptStep(true)}
                          className="cbm-btn cbm-btn-primary"
                          style={{ height: 36, fontSize: 13 }}
                        >
                          <CheckCircle2 size={14} />
                          <span>Accept Settlement</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {activeReviewSettlement.adminRemarks && (
                      <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--gold-subtle)', border: '1px solid var(--gold-border)' }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', textTransform: 'uppercase' }}>Admin Remarks</span>
                        <p style={{ margin: '4px 0 0 0', fontSize: 12.5 }}>{activeReviewSettlement.adminRemarks}</p>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={closeReviewModal}
                      className="cbm-btn cbm-btn-outline"
                      style={{ width: '100%', height: 36 }}
                    >
                      Close
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};
