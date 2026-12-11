import React, { useState, useMemo } from 'react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { Badge } from '../components/common/Badge';
import { TableSkeleton } from '../components/common/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useBudget } from '../context/BudgetContext';
import { exportProposalsToExcel } from '../utils/excelExport';
import {
  CheckCircle2,
  XCircle,
  AlertCircle,
  Eye,
  Download,
  FileText,
  Filter,
  Clock,
  Check,
  Receipt,
  AlertTriangle,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Search
} from 'lucide-react';

export const AdminProposalsPage = () => {
  const { isAdmin } = useAuth();
  const {
    proposals,
    categories,
    academicYears,
    transactions,
    activeAcademicYear,
    acceptProposal,
    rejectProposal,
    reviewProposalCancellation,
    getProposalDocumentUrl,
    retryProposalDriveUpload,
    facultyList,
    showToast,
    loading
  } = useBudget();

  const [isExporting, setIsExporting] = useState(false);
  const [filterStatus, setFilterStatus] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [academicYearFilter, setAcademicYearFilter] = useState('All');
  const [selectedProposal, setSelectedProposal] = useState(null);
  const [adminRemarks, setAdminRemarks] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [docLoadingId, setDocLoadingId] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [retryingDriveId, setRetryingDriveId] = useState(null);

  // Active academic year label
  const ayLabel = activeAcademicYear
    ? (activeAcademicYear.name || activeAcademicYear.academicYear || `${activeAcademicYear.startYear} - ${activeAcademicYear.endYear}`)
    : 'Active Academic Session';

  const closePreviewDoc = () => {
    if (previewDoc?.isObjectUrl && previewDoc?.url) {
      try { URL.revokeObjectURL(previewDoc.url); } catch { /* ignore */ }
    }
    setPreviewDoc(null);
  };

  const closeReviewModal = () => {
    closePreviewDoc();
    setSelectedProposal(null);
  };

  const handleOpenReview = (prop) => {
    closePreviewDoc();
    setSelectedProposal(prop);
    setAdminRemarks(prop.adminRemarks || '');
  };

  const activeProposal = useMemo(() => {
    if (!selectedProposal) return null;
    const key = selectedProposal.dbId || selectedProposal.id;
    return (proposals || []).find((p) => (p.dbId || p.id) === key) || selectedProposal;
  }, [selectedProposal, proposals]);

  const handleProposalDocAction = async (proposalId, doc, download = false) => {
    setDocLoadingId(`${doc.id}:${download ? 'dl' : 'view'}`);
    try {
      const res = await getProposalDocumentUrl(proposalId, doc.id, { download });
      if (res?.success && res.url) {
        if (download) {
          const a = document.createElement('a');
          a.href = res.url;
          a.download = doc.driveFilename || doc.originalFilename || 'proposal-document.pdf';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          if (res.isObjectUrl) {
            setTimeout(() => { try { URL.revokeObjectURL(res.url); } catch { /* ignore */ } }, 10000);
          }
        } else {
          closePreviewDoc();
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

  const handleRetryDrive = async (proposalId) => {
    if (!isAdmin || retryingDriveId) return;
    setRetryingDriveId(proposalId);
    try {
      await retryProposalDriveUpload(proposalId);
    } finally {
      setRetryingDriveId(null);
    }
  };

  const handleAccept = async (prop) => {
    if (!isAdmin) return;
    const propId = prop.dbId || prop.id;
    setActionLoadingId(propId);
    try {
      await acceptProposal(propId, adminRemarks);
      if (selectedProposal && (selectedProposal.dbId === propId || selectedProposal.id === propId)) {
        setSelectedProposal(null);
      }
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReject = async (prop) => {
    if (!isAdmin) return;
    const propId = prop.dbId || prop.id;
    setActionLoadingId(propId);
    try {
      await rejectProposal(propId, adminRemarks);
      if (selectedProposal && (selectedProposal.dbId === propId || selectedProposal.id === propId)) {
        setSelectedProposal(null);
      }
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCancellationDecision = async (prop, decision) => {
    if (!isAdmin) return;
    const propId = prop.dbId || prop.id;
    setActionLoadingId(propId);
    try {
      const res = await reviewProposalCancellation(propId, decision, adminRemarks);
      if (res?.success && selectedProposal && (selectedProposal.dbId === propId || selectedProposal.id === propId)) {
        setSelectedProposal(null);
      }
    } finally {
      setActionLoadingId(null);
    }
  };

  const distinctCategories = useMemo(() => {
    const names = new Set();
    (categories || []).forEach((c) => { if (c?.name) names.add(c.name); });
    (proposals || []).forEach((p) => { if (p?.category) names.add(p.category); });
    return Array.from(names).sort();
  }, [categories, proposals]);

  // Filter proposals
  const filteredProposals = proposals.filter((p) => {
    if (academicYearFilter !== 'All' && p.academicYearId !== academicYearFilter) return false;
    if (categoryFilter !== 'All' && String(p.category || '').toLowerCase() !== categoryFilter.toLowerCase()) return false;

    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      const hit =
        String(p.proposalNumber || p.proposalId || p.id || '').toLowerCase().includes(q) ||
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.facultyName || '').toLowerCase().includes(q) ||
        String(p.facultyEmail || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.subCategory || '').toLowerCase().includes(q);
      if (!hit) return false;
    }

    if (filterStatus === 'All') return true;

    const normStatus = (p.status || '').toLowerCase();
    const normSettlement = (p.settlementStatus || p.settlement_status || '').toLowerCase();
    const workflowStatus = p.settlementWorkflowStatus;
    const isSettled = workflowStatus === 'Accepted' || normSettlement === 'settled';
    const isPendingSettlement =
      workflowStatus === 'Pending Admin Review' || normSettlement === 'pending_settlement';

    if (filterStatus === 'Pending') {
      return normStatus === 'pending' || normStatus === 'under review';
    }
    if (filterStatus === 'Accepted') {
      return (normStatus === 'accepted' || normStatus === 'approved') && !isSettled;
    }
    if (filterStatus === 'Pending Admin Review' || filterStatus === 'Settlement Review') {
      return isPendingSettlement;
    }
    if (filterStatus === 'Settled') {
      return isSettled;
    }
    if (filterStatus === 'Rejected') {
      return normStatus === 'rejected';
    }
    if (filterStatus === 'Cancellation Requested') {
      return p.cancellationStatus === 'Requested';
    }
    if (filterStatus === 'Cancelled') {
      return normStatus === 'cancelled';
    }
    return p.status === filterStatus;
  });


  // ---------------------------------------------------------------------------
  // Category Budget Calculation for Proposal Details Modal
  // ---------------------------------------------------------------------------
  const modalCategoryBudget = useMemo(() => {
    if (!selectedProposal) return null;

    const targetAyId = selectedProposal.academicYearId || activeAcademicYear?.id;
    const catSource =
      categories && categories.length > 0
        ? categories
        : (activeAcademicYear?.categories || []);

    const catObj = catSource.find((c) => {
      const catMatchesAy = !targetAyId || !c.academic_year_id || c.academic_year_id === targetAyId;
      if (!catMatchesAy) return false;
      return (
        c.id === selectedProposal.categoryId ||
        (c.name && selectedProposal.category && c.name.trim().toLowerCase() === selectedProposal.category.trim().toLowerCase())
      );
    });

    const totalAllocated = Number(catObj?.allocated_amount || catObj?.allocatedAmount || catObj?.budget || 0);

    // Filter proposals belonging to the same academic year and category (prevents cross-year contamination)
    const catProposals = proposals.filter((p) => {
      const matchesAy = !targetAyId || !p.academicYearId || p.academicYearId === targetAyId;
      if (!matchesAy) return false;
      return (
        (catObj?.id && p.categoryId === catObj.id) ||
        (p.category && selectedProposal.category && p.category.trim().toLowerCase() === selectedProposal.category.trim().toLowerCase())
      );
    });

    const isProposalSettled = (p) =>
      p.settlementWorkflowStatus === 'Accepted' || (p.settlementStatus || '').toLowerCase() === 'settled';

    const isThisProposalAccepted = ['accepted', 'approved'].includes((selectedProposal.status || '').toLowerCase());
    const isThisProposalSettled = isProposalSettled(selectedProposal);

    // Amount reserved for OTHER accepted proposals awaiting settlement (excluding this proposal)
    const otherAcceptedAwaitingSettlement = catProposals.filter((p) => {
      const isThis = (p.id === selectedProposal.id || p.dbId === selectedProposal.dbId || p.proposalNumber === selectedProposal.proposalNumber);
      if (isThis) return false;
      const norm = (p.status || '').toLowerCase();
      const isAcc = norm === 'accepted' || norm === 'approved';
      return isAcc && !isProposalSettled(p);
    });

    const reservedAmount = otherAcceptedAwaitingSettlement.reduce(
      (sum, p) => sum + Number(p.approvedAmount ?? p.amount ?? 0),
      0
    );

    // Actual expenditure from accepted settlements + standalone category transactions (proposal_id IS NULL)
    const finalizedSettlements = catProposals.filter((p) => {
      const isThis = (p.id === selectedProposal.id || p.dbId === selectedProposal.dbId || p.proposalNumber === selectedProposal.proposalNumber);
      if (isThis && !isThisProposalSettled) return false;
      return isProposalSettled(p);
    });

    const proposalActualExpenditure = finalizedSettlements.reduce(
      (sum, p) => sum + Number(p.settlementActualAmount ?? p.settlementAmount ?? p.amount ?? 0),
      0
    );

    const resolvedCategoryId = catObj?.id || selectedProposal.categoryId;
    const standaloneExpenditure = resolvedCategoryId
      ? (transactions || []).reduce((sum, t) => {
          const st = String(t.status || '').toLowerCase();
          if (!t.proposalId && t.categoryId === resolvedCategoryId && (st === 'approved' || st === 'settled')) {
            return sum + Number(t.amount || 0);
          }
          return sum;
        }, 0)
      : 0;

    const actualExpenditure = proposalActualExpenditure + standaloneExpenditure;

    // Remaining available budget before accepting this proposal (allow negative when overspent)
    // Remaining Budget = Total Category Budget - Reserved Amount - Actual Expenditure
    const availableBeforeThis = totalAllocated - reservedAmount - actualExpenditure;

    // Remaining budget taking into account this proposal if accepted
    const remainingBudget =
      totalAllocated -
      reservedAmount -
      actualExpenditure -
      (isThisProposalAccepted && !isThisProposalSettled ? Number(selectedProposal.amount || 0) : 0);

    const proposedAmt = Number(selectedProposal.amount || 0);
    const isInsufficient = !isThisProposalAccepted && proposedAmt > availableBeforeThis;

    return {
      categoryName: catObj?.name || selectedProposal.category || 'Category',
      totalAllocated,
      reservedAmount,
      otherReservedCount: otherAcceptedAwaitingSettlement.length,
      actualExpenditure,
      settledCount: finalizedSettlements.length,
      availableBeforeThis,
      remainingBudget,
      isInsufficient,
      isThisProposalAccepted
    };
  }, [selectedProposal, categories, activeAcademicYear, proposals, transactions]);

  const handleDownloadExcel = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const recordsToExport = filteredProposals;
      if (!recordsToExport || recordsToExport.length === 0) {
        showToast?.('No proposals match the current filter criteria to export.', 'warning');
        setIsExporting(false);
        return;
      }
      const res = exportProposalsToExcel(recordsToExport, ayLabel, { facultyList });
      if (res?.success) {
        showToast?.(`Exported ${res.count} proposal records to ${res.filename}.`, 'success');
      }
    } catch (err) {
      console.error('Error generating Excel export:', err);
      showToast?.(err.message || 'Failed to generate Excel report.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <DashboardLayout pageTitle="Proposals">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Page Top Header with Download Excel Button */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
              Faculty Budget Proposals &amp; Management
            </h1>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
              {isAdmin
                ? 'Review, accept, and reject department proposals and evaluate category allocations. Post-activity settlements are handled in Settlements.'
                : 'Review department funding proposals submitted by faculty members.'}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {isAdmin && (
              <button
                onClick={handleDownloadExcel}
                disabled={isExporting}
                className="cbm-btn cbm-btn-primary"
                style={{
                  height: 38,
                  padding: '0 16px',
                  fontSize: 13,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: isExporting ? 'not-allowed' : 'pointer',
                  opacity: isExporting ? 0.7 : 1
                }}
                title="Download complete proposals and settlements report in Excel format"
              >
                {isExporting ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />}
                <span>{isExporting ? 'Exporting...' : 'Download Excel'}</span>
              </button>
            )}

            {!isAdmin && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--slate-100)', border: '1px solid var(--border)', fontSize: 12, color: 'var(--slate-700)', fontWeight: 600 }}>
                <AlertCircle size={14} />
                <span>Read-only evaluation mode</span>
              </div>
            )}
          </div>
        </div>

        {/* ---------------------------------------------------------------------- */}
        {/* PROPOSALS REGISTER SECTION */}
        {/* ---------------------------------------------------------------------- */}
        <section className="cbm-section">
          <div className="cbm-section-header">
            <div>
              <h2 className="cbm-section-title">Department Budget Proposals Register</h2>
              <p className="cbm-section-subtitle">
                Official register of departmental funding proposals submitted by faculty members
              </p>
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted)' }}>
              Showing {filteredProposals.length} of {proposals.length} records
            </div>
          </div>

          {/* Status & Search Filter Toolbar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Filter size={14} style={{ color: 'var(--slate-500)' }} /> Filter:
              </span>
              {['All', 'Pending', 'Accepted', 'Pending Admin Review', 'Settled', 'Cancellation Requested', 'Cancelled', 'Rejected'].map((st) => (
                <button
                  key={st}
                  onClick={() => setFilterStatus(st)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12.5,
                    fontWeight: filterStatus === st ? 600 : 500,
                    backgroundColor: filterStatus === st ? 'var(--primary)' : 'var(--bg-surface)',
                    color: filterStatus === st ? '#FFFFFF' : 'var(--text-body)',
                    border: filterStatus === st ? '1px solid var(--primary)' : '1px solid var(--border)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  {st}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 10 }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
                <input
                  type="text"
                  placeholder="Search ref no, faculty, event..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="cbm-input"
                  style={{ height: 36, paddingLeft: 32, fontSize: 12.5 }}
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="cbm-select"
                style={{ height: 36, fontSize: 12.5 }}
              >
                <option value="All">All Categories</option>
                {distinctCategories.map((catName) => (
                  <option key={catName} value={catName}>{catName}</option>
                ))}
              </select>

              <select
                value={academicYearFilter}
                onChange={(e) => setAcademicYearFilter(e.target.value)}
                className="cbm-select"
                style={{ height: 36, fontSize: 12.5 }}
              >
                <option value="All">All Academic Years</option>
                {(academicYears || []).map((ay) => (
                  <option key={ay.id} value={ay.id}>{ay.name || ay.academicYear}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Proposals Table */}
          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th>Proposal / Event</th>
                  <th>Faculty Member</th>
                  <th>Category / Subcategory</th>
                  <th style={{ textAlign: 'right' }}>Proposed / Settled</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'center' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton rows={5} columns={6} />
                ) : filteredProposals.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '16px 14px', color: 'var(--text-muted)' }}>
                      No proposals found matching status filter &quot;{filterStatus}&quot;.
                    </td>
                  </tr>
                ) : (
                  filteredProposals.map((prop) => {
                    const normStatus = (prop.status || '').toLowerCase();
                    const isAwaitingApproval = normStatus === 'pending' || normStatus === 'under review';
                    const isRejected = normStatus === 'rejected';

                    const workflowStatus = prop.settlementWorkflowStatus;
                    const normSettlement = String(prop.settlementStatus || prop.settlement_status || '').toLowerCase();
                    const isSettled = workflowStatus === 'Accepted' || normSettlement === 'settled';
                    const isPendingSettlement =
                      workflowStatus === 'Pending Admin Review' || normSettlement === 'pending_settlement';
                    const displaySettlementAmt = prop.settlementActualAmount ?? prop.settlementAmount;

                    const propId = prop.dbId || prop.id;
                    const isRowBusy = actionLoadingId === propId;

                    return (
                      <tr key={propId}>
                        <td>
                          <div style={{ color: 'var(--text-heading)', fontWeight: 600 }}>{prop.title}</div>
                          <div style={{ fontWeight: 600, color: 'var(--primary)', fontFamily: 'monospace', fontSize: 11.5, marginTop: 2 }}>
                            {prop.proposalNumber || prop.proposalId || prop.id}
                          </div>
                        </td>
                        <td style={{ fontWeight: 600, color: 'var(--text-heading)' }}>
                          {prop.facultyName || 'Faculty Member'}
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>{prop.facultyEmail}</div>
                        </td>
                        <td style={{ color: 'var(--text-body)', fontSize: 12.5 }}>
                          <div style={{ fontWeight: 600 }}>{prop.category || '—'}</div>
                          {prop.subCategory && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                              {prop.subCategory}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-heading)' }}>
                            ₹{Number(prop.amount).toLocaleString('en-IN')}
                          </div>
                          {isSettled && displaySettlementAmt != null ? (
                            <div style={{ marginTop: 2 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0369A1' }}>
                                Settled: ₹{Number(displaySettlementAmt).toLocaleString('en-IN')}
                              </span>
                              {Number(displaySettlementAmt) !== Number(prop.amount) && (
                                <div style={{ fontSize: 10.5, color: Number(displaySettlementAmt) < Number(prop.amount) ? 'var(--success-text)' : 'var(--danger-text)', fontWeight: 600 }}>
                                  {Number(displaySettlementAmt) < Number(prop.amount)
                                    ? `-₹${(Number(prop.amount) - Number(displaySettlementAmt)).toLocaleString('en-IN')}`
                                    : `+₹${(Number(displaySettlementAmt) - Number(prop.amount)).toLocaleString('en-IN')}`}
                                </div>
                              )}
                            </div>
                          ) : isPendingSettlement && displaySettlementAmt != null ? (
                            <div style={{ marginTop: 2 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#92400E' }}>
                                Claim: ₹{Number(displaySettlementAmt).toLocaleString('en-IN')}
                              </span>
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <Badge status={prop.status} />
                            {prop.cancellationStatus === 'Requested' && (
                              <Badge status="Cancellation Requested" />
                            )}
                            {isRejected && prop.rejectedAt && (
                              <span style={{ fontSize: 10, color: 'var(--danger-text)', display: 'inline-flex', alignItems: 'center', gap: 2 }} title={`Rejected on ${new Date(prop.rejectedAt).toLocaleString('en-IN')}. Automatically purged after 24h.`}>
                                <Clock size={10} /> 24h retention
                              </span>
                            )}
                            {isSettled ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5, fontWeight: 700, color: '#0369A1', backgroundColor: '#E0F2FE', padding: '2px 6px', borderRadius: 3, width: 'fit-content' }}>
                                <Check size={10} /> Accepted
                              </span>
                            ) : isPendingSettlement ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5, fontWeight: 700, color: '#92400E', backgroundColor: '#FEF3C7', padding: '2px 6px', borderRadius: 3, width: 'fit-content' }}>
                                <Receipt size={10} /> Pending Admin Review
                              </span>
                            ) : (
                              <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 500 }}>
                                Unsettled
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                            {/* Accept and Reject action buttons for proposals awaiting approval */}
                            {isAwaitingApproval && isAdmin && (
                              <>
                                <button
                                  onClick={() => handleAccept(prop)}
                                  disabled={isRowBusy}
                                  title="Accept proposal and reserve proposed amount from category budget"
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: 'var(--radius-sm)',
                                    backgroundColor: 'var(--success-bg)',
                                    color: 'var(--success-text)',
                                    border: '1px solid var(--success-border)',
                                    fontWeight: 700,
                                    fontSize: 11.5,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    cursor: isRowBusy ? 'not-allowed' : 'pointer',
                                    opacity: isRowBusy ? 0.6 : 1
                                  }}
                                >
                                  <CheckCircle2 size={12} />
                                  <span>Accept</span>
                                </button>
                                <button
                                  onClick={() => handleReject(prop)}
                                  disabled={isRowBusy}
                                  title="Reject proposal (purged automatically after 24h)"
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: 'var(--radius-sm)',
                                    backgroundColor: 'var(--danger-bg)',
                                    color: 'var(--danger-text)',
                                    border: '1px solid var(--danger-border)',
                                    fontWeight: 700,
                                    fontSize: 11.5,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    cursor: isRowBusy ? 'not-allowed' : 'pointer',
                                    opacity: isRowBusy ? 0.6 : 1
                                  }}
                                >
                                  <XCircle size={12} />
                                  <span>Reject</span>
                                </button>
                              </>
                            )}
                            {prop.cancellationStatus === 'Requested' && isAdmin && (
                              <>
                                <button
                                  onClick={() => handleCancellationDecision(prop, 'Accept')}
                                  disabled={isRowBusy}
                                  title="Accept cancellation request and release any reserved budget"
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: 'var(--radius-sm)',
                                    backgroundColor: 'var(--danger-bg)',
                                    color: 'var(--danger-text)',
                                    border: '1px solid var(--danger-border)',
                                    fontWeight: 700,
                                    fontSize: 11.5,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    cursor: isRowBusy ? 'not-allowed' : 'pointer',
                                    opacity: isRowBusy ? 0.6 : 1
                                  }}
                                >
                                  <CheckCircle2 size={12} />
                                  <span>Approve Cancel</span>
                                </button>
                                <button
                                  onClick={() => handleCancellationDecision(prop, 'Reject')}
                                  disabled={isRowBusy}
                                  title="Decline cancellation request and keep proposal active"
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: 'var(--radius-sm)',
                                    backgroundColor: 'var(--bg-surface)',
                                    color: 'var(--text-body)',
                                    border: '1px solid var(--border)',
                                    fontWeight: 600,
                                    fontSize: 11.5,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    cursor: isRowBusy ? 'not-allowed' : 'pointer',
                                    opacity: isRowBusy ? 0.6 : 1
                                  }}
                                >
                                  <XCircle size={12} />
                                  <span>Keep Active</span>
                                </button>
                              </>
                            )}

                            {/* View Details Button (settlement review/acceptance is exclusively in Settlements page) */}
                            <button
                              onClick={() => handleOpenReview(prop)}
                              style={{
                                padding: '4px 8px',
                                borderRadius: 'var(--radius-sm)',
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-body)',
                                border: '1px solid var(--border)',
                                fontWeight: 600,
                                fontSize: 11.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                cursor: 'pointer'
                              }}
                            >
                              <Eye size={12} />
                              <span>Details</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* ---------------------------------------------------------------------- */}
        {/* 3. PROPOSAL DETAILS & REVIEW MODAL */}
        {/* ---------------------------------------------------------------------- */}
        {selectedProposal && (
          <div
            onClick={closeReviewModal}
            className="cbm-modal-backdrop"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="cbm-modal-content"
              style={{ maxWidth: 620 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>
                <div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Proposal Details &amp; Evaluation
                  </span>
                  <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-heading)', marginTop: 2, margin: 0 }}>
                    {selectedProposal.proposalNumber || selectedProposal.proposalId || selectedProposal.id}
                  </h2>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Badge status={selectedProposal.status} />
                  {selectedProposal.settlementStatus === 'settled' && (
                    <Badge status="Settled" text="Settled" />
                  )}
                  {selectedProposal.settlementStatus === 'pending_settlement' && (
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#92400E', backgroundColor: '#FEF3C7', padding: '2px 8px', borderRadius: 4 }}>
                      Settlement Pending Review
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {/* Proposal Overview Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 10, backgroundColor: 'var(--bg-page)', padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
                  <div>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Reference Number</span>
                    <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--primary)', marginTop: 1, fontFamily: 'monospace' }}>
                      {selectedProposal.proposalNumber || selectedProposal.id}
                    </p>
                  </div>

                  <div>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Faculty Name</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', marginTop: 1 }}>
                      {selectedProposal.facultyName}
                    </p>
                  </div>

                  <div style={{ gridColumn: 'span 2' }}>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Event / Programme Name</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', marginTop: 1 }}>
                      {selectedProposal.title}
                    </p>
                  </div>

                  <div>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Category</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', marginTop: 1 }}>
                      {selectedProposal.category || '—'}
                    </p>
                  </div>

                  <div>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Subcategory</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-body)', marginTop: 1 }}>
                      {selectedProposal.subCategory || 'Direct Category / General'}
                    </p>
                  </div>

                  <div>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Proposal Status</span>
                    <div style={{ marginTop: 2 }}>
                      <Badge status={selectedProposal.status} />
                    </div>
                  </div>

                  <div>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Settlement Status</span>
                    <p style={{ fontSize: 13, fontWeight: 700, color: selectedProposal.settlementStatus === 'settled' ? '#0369A1' : selectedProposal.settlementStatus === 'pending_settlement' ? '#92400E' : 'var(--text-muted)', marginTop: 1 }}>
                      {selectedProposal.settlementStatus === 'settled' ? 'Settled' : selectedProposal.settlementStatus === 'pending_settlement' ? 'Submitted (Review Pending)' : 'Unsettled'}
                    </p>
                  </div>

                  <div style={{ gridColumn: 'span 2', borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                      <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                        Proposal Supporting Documents ({activeProposal?.documents?.length || 0})
                      </span>
                      {isAdmin &&
                        ['approved', 'accepted'].includes(String(activeProposal?.status || '').toLowerCase()) &&
                        (activeProposal?.documents || []).some((d) => d.transferStatus === 'failed' || d.transferStatus === 'queued') && (
                          <button
                            type="button"
                            disabled={retryingDriveId === (activeProposal.dbId || activeProposal.id)}
                            onClick={() => handleRetryDrive(activeProposal.dbId || activeProposal.id)}
                            className="cbm-btn cbm-btn-outline cbm-btn-sm"
                            style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                          >
                            <RefreshCw size={11} />
                            <span>
                              {retryingDriveId === (activeProposal.dbId || activeProposal.id) ? 'Syncing...' : 'Retry Google Drive Upload'}
                            </span>
                          </button>
                        )}
                    </div>

                    {Array.isArray(activeProposal?.documents) && activeProposal.documents.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {activeProposal.documents.map((doc) => {
                          const propUuid = activeProposal.dbId || activeProposal.id;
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
                                padding: '7px 10px',
                                border: '1px solid var(--border)',
                                borderRadius: 'var(--radius-sm)',
                                backgroundColor: '#FFFFFF',
                                gap: 8,
                                flexWrap: 'wrap'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                <FileText size={14} color="var(--primary)" style={{ flexShrink: 0 }} />
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-heading)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {doc.driveFilename || doc.originalFilename}
                                  </div>
                                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                    <span>{doc.letterId ? `Letter: ${doc.letterId}` : doc.documentType}</span>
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
                                  onClick={() => handleProposalDocAction(propUuid, doc, false)}
                                  className="cbm-btn cbm-btn-outline cbm-btn-sm"
                                  style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                                >
                                  <Eye size={11} />
                                  <span>Preview</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={docLoadingId === `${doc.id}:dl`}
                                  onClick={() => handleProposalDocAction(propUuid, doc, true)}
                                  className="cbm-btn cbm-btn-outline cbm-btn-sm"
                                  style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                                >
                                  <Download size={11} />
                                  <span>Download</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : selectedProposal.eventDetails?.documentDetails?.fileName ? (
                      <div style={{ fontSize: 12, color: 'var(--text-body)' }}>
                        📄 {selectedProposal.eventDetails.documentDetails.fileName}
                        {selectedProposal.eventDetails?.letterId ? ` (Letter ID: ${selectedProposal.eventDetails.letterId})` : ''}
                      </div>
                    ) : (
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No document uploaded</span>
                    )}

                    {previewDoc && (
                      <div style={{ marginTop: 10, border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 10, backgroundColor: '#FFFFFF' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                          <span style={{ fontSize: 12, fontWeight: 700 }}>{previewDoc.filename}</span>
                          <button type="button" onClick={closePreviewDoc} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11.5, color: 'var(--text-muted)' }}>
                            Close Preview
                          </button>
                        </div>
                        {previewDoc.mimeType?.startsWith('image/') ? (
                          <img src={previewDoc.url} alt={previewDoc.filename} style={{ maxWidth: '100%', maxHeight: 340, display: 'block', margin: '0 auto', borderRadius: 4 }} />
                        ) : previewDoc.mimeType === 'application/pdf' ? (
                          <iframe src={previewDoc.url} title={previewDoc.filename} style={{ width: '100%', height: 380, border: 'none', borderRadius: 4 }} />
                        ) : (
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>
                            Inline preview unavailable for this format. Use Download to open the file.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Proposed vs Settlement Amount Comparison */}
                <div style={{ display: 'grid', gridTemplateColumns: selectedProposal.settlementStatus === 'settled' || selectedProposal.settlementStatus === 'pending_settlement' ? '1fr 1fr' : '1fr', gap: 12, backgroundColor: 'var(--slate-50)', padding: 12, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                      Original Proposed Amount
                    </span>
                    <p style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-heading)', marginTop: 2 }}>
                      ₹{Number(selectedProposal.amount).toLocaleString('en-IN')}
                    </p>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      Preserved for fiscal audit trail
                    </span>
                  </div>

                  {(selectedProposal.settlementWorkflowStatus ||
                    selectedProposal.settlementStatus === 'settled' ||
                    selectedProposal.settlementStatus === 'pending_settlement') && (
                    <div>
                      <span
                        style={{
                          fontSize: 11,
                          color:
                            selectedProposal.settlementWorkflowStatus === 'Accepted' || selectedProposal.settlementStatus === 'settled'
                              ? '#0369A1'
                              : '#92400E',
                          textTransform: 'uppercase',
                          fontWeight: 700
                        }}
                      >
                        {selectedProposal.settlementWorkflowStatus === 'Accepted' || selectedProposal.settlementStatus === 'settled'
                          ? 'Accepted Settlement'
                          : 'Submitted Settlement (Pending Review)'}
                      </span>
                      <p
                        style={{
                          fontSize: 18,
                          fontWeight: 800,
                          color:
                            selectedProposal.settlementWorkflowStatus === 'Accepted' || selectedProposal.settlementStatus === 'settled'
                              ? '#0369A1'
                              : '#92400E',
                          marginTop: 2
                        }}
                      >
                        ₹{Number(selectedProposal.settlementActualAmount ?? selectedProposal.settlementAmount ?? 0).toLocaleString('en-IN')}
                      </p>
                      {(() => {
                        const actualAmt = Number(selectedProposal.settlementActualAmount ?? selectedProposal.settlementAmount ?? 0);
                        const origAmt = Number(selectedProposal.amount || 0);
                        const accepted = selectedProposal.settlementWorkflowStatus === 'Accepted' || selectedProposal.settlementStatus === 'settled';
                        return (
                          <span style={{ fontSize: 10.5, color: accepted ? 'var(--success-text)' : '#92400E', fontWeight: 600 }}>
                            {accepted
                              ? actualAmt < origAmt
                                ? `₹${(origAmt - actualAmt).toLocaleString('en-IN')} credited back to category`
                                : actualAmt > origAmt
                                  ? `₹${(actualAmt - origAmt).toLocaleString('en-IN')} additional deducted`
                                  : 'Exact match with proposed amount'
                              : 'Review & accept in Admin Settlements'}
                          </span>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* ------------------------------------------------------------------ */}
                {/* MANDATORY CATEGORY BUDGET BREAKDOWN FOR THIS PROPOSAL'S CATEGORY */}
                {/* ------------------------------------------------------------------ */}
                {modalCategoryBudget && (
                  <div style={{ backgroundColor: '#F8FAFC', padding: 14, borderRadius: 'var(--radius-sm)', border: '1.5px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Category Budget Breakdown: "{modalCategoryBudget.categoryName}"
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Calculated from official records
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                      <div style={{ padding: '8px 10px', backgroundColor: '#FFFFFF', borderRadius: 4, border: '1px solid var(--border)' }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                          Total Category Allocated Budget
                        </span>
                        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-heading)', marginTop: 2 }}>
                          ₹{modalCategoryBudget.totalAllocated.toLocaleString('en-IN')}
                        </div>
                      </div>

                      <div style={{ padding: '8px 10px', backgroundColor: '#FFFFFF', borderRadius: 4, border: '1px solid var(--border)' }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                          Reserved (Other Accepted Proposals)
                        </span>
                        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--gold-text)', marginTop: 2 }}>
                          ₹{modalCategoryBudget.reservedAmount.toLocaleString('en-IN')}
                        </div>
                        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                          {modalCategoryBudget.otherReservedCount} accepted proposal{modalCategoryBudget.otherReservedCount === 1 ? '' : 's'} awaiting settlement
                        </span>
                      </div>

                      <div style={{ padding: '8px 10px', backgroundColor: '#FFFFFF', borderRadius: 4, border: '1px solid var(--border)' }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                          Actual Expenditure (Finalized)
                        </span>
                        <div style={{ fontSize: 14, fontWeight: 700, color: '#0369A1', marginTop: 2 }}>
                          ₹{modalCategoryBudget.actualExpenditure.toLocaleString('en-IN')}
                        </div>
                        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                          {modalCategoryBudget.settledCount} finalized settlement{modalCategoryBudget.settledCount === 1 ? '' : 's'}
                        </span>
                      </div>

                      <div style={{ padding: '8px 10px', backgroundColor: '#FFFFFF', borderRadius: 4, border: '1px solid var(--border)' }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                          Remaining Available Category Budget
                        </span>
                        <div style={{ fontSize: 14, fontWeight: 800, color: modalCategoryBudget.remainingBudget >= 0 ? 'var(--success-text)' : 'var(--danger-text)', marginTop: 2 }}>
                          {modalCategoryBudget.remainingBudget < 0
                            ? `-₹${Math.abs(modalCategoryBudget.remainingBudget).toLocaleString('en-IN')}`
                            : `₹${modalCategoryBudget.remainingBudget.toLocaleString('en-IN')}`}
                        </div>
                        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                          Total - Reserved - Actual
                        </span>
                      </div>
                    </div>

                    {/* INSUFFICIENT BUDGET WARNING */}
                    {modalCategoryBudget.isInsufficient && (
                      <div style={{ marginTop: 12, padding: '10px 12px', backgroundColor: 'var(--danger-bg)', border: '1.5px solid var(--danger-border)', borderRadius: 'var(--radius-sm)', color: 'var(--danger-text)', fontSize: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                          <AlertTriangle size={15} />
                          <span>Warning: Insufficient Available Category Budget!</span>
                        </div>
                        <p style={{ margin: '4px 0 0 0', lineHeight: 1.4 }}>
                          Available category budget is{' '}
                          <strong>
                            {modalCategoryBudget.availableBeforeThis < 0
                              ? `-₹${Math.abs(modalCategoryBudget.availableBeforeThis).toLocaleString('en-IN')}`
                              : `₹${modalCategoryBudget.availableBeforeThis.toLocaleString('en-IN')}`}
                          </strong>
                          , but this proposal requires <strong>₹{Number(selectedProposal.amount).toLocaleString('en-IN')}</strong>. Approving this proposal will result in a category budget deficit of ₹{(Number(selectedProposal.amount) - modalCategoryBudget.availableBeforeThis).toLocaleString('en-IN')}.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Admin Remarks Input for pending proposals */}
                {isAdmin && ['pending', 'under review'].includes((selectedProposal.status || '').toLowerCase()) && (
                  <div>
                    <label className="cbm-label" htmlFor="admin-remarks-input">
                      Administrative Decision Remarks
                    </label>
                    <textarea
                      id="admin-remarks-input"
                      rows={2}
                      className="cbm-input"
                      placeholder="Enter approval comments, stipulations, or reasons for rejection..."
                      value={adminRemarks}
                      onChange={(e) => setAdminRemarks(e.target.value)}
                      style={{ height: 'auto', padding: '8px 10px', fontSize: 12.5 }}
                    />
                  </div>
                )}

                {/* Existing remarks if any */}
                {selectedProposal.adminRemarks && (
                  <div style={{ padding: 10, backgroundColor: 'var(--slate-50)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Administrator Remarks:</span>
                    <p style={{ fontSize: 12.5, color: 'var(--text-body)', marginTop: 2 }}>{selectedProposal.adminRemarks}</p>
                  </div>
                )}

                {/* Faculty Cancellation Request Review Panel */}
                {selectedProposal.cancellationStatus === 'Requested' && (
                  <div style={{ marginTop: 6, padding: 12, borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--warning-bg)', border: '1px solid var(--warning-border)' }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--warning-text)', marginBottom: 4 }}>
                      Faculty Cancellation Request Pending Decision
                    </div>
                    {selectedProposal.cancellationReason && (
                      <p style={{ fontSize: 12.5, color: 'var(--text-body)', marginBottom: 10 }}>
                        <strong>Reason:</strong> {selectedProposal.cancellationReason}
                      </p>
                    )}
                    {isAdmin && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <button
                          onClick={() => handleCancellationDecision(selectedProposal, 'Accept')}
                          disabled={actionLoadingId === (selectedProposal.dbId || selectedProposal.id)}
                          style={{
                            padding: '8px 12px',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: 'var(--danger-bg)',
                            color: 'var(--danger-text)',
                            border: '1px solid var(--danger-border)',
                            fontWeight: 700,
                            fontSize: 12.5,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6
                          }}
                        >
                          <CheckCircle2 size={14} />
                          <span>Accept Cancellation</span>
                        </button>
                        <button
                          onClick={() => handleCancellationDecision(selectedProposal, 'Reject')}
                          disabled={actionLoadingId === (selectedProposal.dbId || selectedProposal.id)}
                          style={{
                            padding: '8px 12px',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-heading)',
                            border: '1px solid var(--border)',
                            fontWeight: 700,
                            fontSize: 12.5,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6
                          }}
                        >
                          <XCircle size={14} />
                          <span>Decline &amp; Keep Active</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Admin Status Actions for Pending Proposals */}
                {isAdmin && ['pending', 'under review'].includes((selectedProposal.status || '').toLowerCase()) && (
                  <div style={{ marginTop: 6, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-heading)', display: 'block', marginBottom: 8 }}>
                      Administrative Decision Actions:
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <button
                        onClick={() => handleAccept(selectedProposal)}
                        disabled={actionLoadingId === (selectedProposal.dbId || selectedProposal.id) || modalCategoryBudget?.isInsufficient}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 'var(--radius-sm)',
                          fontWeight: 700,
                          fontSize: 13,
                          cursor: modalCategoryBudget?.isInsufficient ? 'not-allowed' : 'pointer',
                          opacity: modalCategoryBudget?.isInsufficient ? 0.5 : 1,
                          border: '1px solid var(--success-border)',
                          backgroundColor: 'var(--success-bg)',
                          color: 'var(--success-text)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6
                        }}
                        title={modalCategoryBudget?.isInsufficient ? 'Cannot accept: Insufficient category budget' : 'Accept proposal and reserve proposed amount'}
                      >
                        <CheckCircle2 size={15} />
                        <span>Accept Proposal</span>
                      </button>

                      <button
                        onClick={() => handleReject(selectedProposal)}
                        disabled={actionLoadingId === (selectedProposal.dbId || selectedProposal.id)}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: 'var(--danger-bg)',
                          color: 'var(--danger-text)',
                          border: '1px solid var(--danger-border)',
                          fontWeight: 700,
                          fontSize: 13,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6
                        }}
                      >
                        <XCircle size={15} />
                        <span>Reject Proposal</span>
                      </button>
                    </div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block', marginTop: 6, textAlign: 'center' }}>
                      Acceptance will reserve ₹{Number(selectedProposal.amount).toLocaleString('en-IN')} under "{modalCategoryBudget?.categoryName}".
                    </span>
                  </div>
                )}

              </div>

              <button
                onClick={closeReviewModal}
                style={{
                  width: '100%',
                  padding: '8px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-body)',
                  border: '1px solid var(--border)',
                  fontWeight: 600,
                  fontSize: 12.5,
                  marginTop: 14,
                  cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        )}

      </div>
    </DashboardLayout>
  );
};
