import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FacultyLayout } from '../components/layout/FacultyLayout';
import { useAuth } from '../context/AuthContext';
import { useBudget } from '../context/BudgetContext';
import { Badge } from '../components/common/Badge';
import { TableSkeleton } from '../components/common/Skeleton';
import {
  Plus,
  Eye,
  Download,
  FileText,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  Calendar,
  XCircle
} from 'lucide-react';

export const FacultyProposalsPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { getFacultyMetrics, requestProposalCancellation, getProposalDocumentUrl, loading } = useBudget();

  const metrics = getFacultyMetrics(user?.email);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [selectedProposal, setSelectedProposal] = useState(null);
  const [docLoadingId, setDocLoadingId] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  const closePreviewDoc = () => {
    if (previewDoc?.isObjectUrl && previewDoc?.url) {
      try { URL.revokeObjectURL(previewDoc.url); } catch { /* ignore */ }
    }
    setPreviewDoc(null);
  };

  const closeProposalModal = () => {
    closePreviewDoc();
    setSelectedProposal(null);
  };

  const handleFacultyDocAction = async (proposalId, doc, download = false) => {
    setDocLoadingId(`${doc.id}:${download ? 'dl' : 'view'}`);
    try {
      const res = await getProposalDocumentUrl(proposalId, doc.id, { download });
      if (res?.success && res.url) {
        if (download) {
          const a = document.createElement('a');
          a.href = res.url;
          a.download = doc.originalFilename || 'proposal-document.pdf';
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
            filename: doc.originalFilename,
            mimeType: doc.mimeType || res.mimeType
          });
        }
      }
    } finally {
      setDocLoadingId(null);
    }
  };

  const proposals = useMemo(() => metrics?.proposals || [], [metrics?.proposals]);

  const distinctCategories = useMemo(() => {
    const names = new Set();
    proposals.forEach((p) => { if (p.category) names.add(p.category); });
    return Array.from(names).sort();
  }, [proposals]);

  const filteredProposals = useMemo(() => {
    return proposals.filter((p) => {
      if (categoryFilter !== 'All' && String(p.category || '').toLowerCase() !== categoryFilter.toLowerCase()) {
        return false;
      }

      if (statusFilter !== 'All') {
        const normStatus = String(p.status || '').toLowerCase();
        const workflowStatus = p.settlementWorkflowStatus;
        const normSettlement = String(p.settlementStatus || '').toLowerCase();
        const isSettled = workflowStatus === 'Accepted' || normSettlement === 'settled';
        const isPendingSettlement =
          workflowStatus === 'Pending Admin Review' || normSettlement === 'pending_settlement';

        if (statusFilter === 'Pending' && !['pending', 'under review'].includes(normStatus)) return false;
        if (statusFilter === 'Approved' && !['approved', 'accepted'].includes(normStatus)) return false;
        if (statusFilter === 'Pending Admin Review' && !isPendingSettlement) return false;
        if (statusFilter === 'Settled' && !isSettled) return false;
        if (statusFilter === 'Rejected' && normStatus !== 'rejected') return false;
        if (statusFilter === 'Cancelled' && normStatus !== 'cancelled') return false;
      }

      if (!searchTerm.trim()) return true;
      const term = searchTerm.trim().toLowerCase();
      const idStr = String(p.proposalNumber || p.proposalId || p.id || '').toLowerCase();
      const titleStr = String(p.title || '').toLowerCase();
      const catStr = String(p.category || '').toLowerCase();
      const subCatStr = String(p.subCategory || '').toLowerCase();
      const statusStr = String(p.status || '').toLowerCase();
      const settlementStr = String(p.settlementWorkflowStatus || p.settlementStatus || '').toLowerCase();

      return (
        idStr.includes(term) ||
        titleStr.includes(term) ||
        catStr.includes(term) ||
        subCatStr.includes(term) ||
        statusStr.includes(term) ||
        settlementStr.includes(term)
      );
    });
  }, [proposals, searchTerm, statusFilter, categoryFilter]);

  return (
    <FacultyLayout pageTitle="My Proposals">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
              My Budget Proposals
            </h1>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
              Track the evaluation, approval, and settlement status of your submitted CSE department budget proposals.
            </p>
          </div>

          <button
            onClick={() => navigate('/faculty/proposal/new')}
            className="cbm-btn cbm-btn-primary"
            style={{ height: 38, padding: '0 16px', fontSize: 13 }}
          >
            <Plus size={15} />
            <span>New Proposal</span>
          </button>
        </div>

        {/* Proposals Register Section */}
        <section className="cbm-section">
          <div className="cbm-section-header">
            <div>
              <h2 className="cbm-section-title">Submitted Proposals Register</h2>
              <p className="cbm-section-subtitle">
                Complete live register of department proposals submitted under your account
              </p>
            </div>

            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted)' }}>
              {filteredProposals.length} Proposals Recorded
            </div>
          </div>

          {/* Search, Status & Category Filter Toolbar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Filter size={14} style={{ color: 'var(--slate-500)' }} /> Status:
              </span>
              {['All', 'Pending', 'Approved', 'Pending Admin Review', 'Settled', 'Rejected', 'Cancelled'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  style={{
                    padding: '5px 11px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12,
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
                <Search
                  size={14}
                  style={{
                    position: 'absolute',
                    left: 11,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--slate-400)'
                  }}
                />
                <input
                  type="text"
                  placeholder="Search reference no, event, category, status..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="cbm-input"
                  style={{ height: 36, paddingLeft: 34, fontSize: 12.5 }}
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="cbm-select"
                style={{ height: 36, fontSize: 12.5 }}
              >
                <option value="All">All Categories</option>
                {distinctCategories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Proposals Table with compact non-scrolling columns */}
          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th>Proposal / Event</th>
                  <th>Category / Subcategory</th>
                  <th style={{ textAlign: 'right' }}>Proposed Amount</th>
                  <th>Proposal Status</th>
                  <th>Settlement Status</th>
                  <th style={{ textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <TableSkeleton rows={4} columns={6} />
                ) : filteredProposals.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '16px 14px', color: 'var(--text-muted)' }}>
                      <p style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>
                        No matching proposals found.
                      </p>
                      <button
                        onClick={() => navigate('/faculty/proposal/new')}
                        className="cbm-btn cbm-btn-outline cbm-btn-sm"
                      >
                        Create New Proposal
                      </button>
                    </td>
                  </tr>
                ) : (
                  filteredProposals.map((prop) => {
                    const normStatus = String(prop.status || '').toLowerCase();
                    const isAccepted = ['accepted', 'approved'].includes(normStatus);
                    const isRejected = normStatus === 'rejected';

                    const workflowStatus = prop.settlementWorkflowStatus;
                    const normSettlementStatus = String(prop.settlementStatus || '').toLowerCase();
                    const isSettled = workflowStatus === 'Accepted' || normSettlementStatus === 'settled';
                    const isPendingSettlement =
                      workflowStatus === 'Pending Admin Review' || normSettlementStatus === 'pending_settlement';
                    const displaySettlementAmount = prop.settlementActualAmount ?? prop.settlementAmount;

                    return (
                      <tr key={prop.dbId || prop.id}>
                        {/* 1. Proposal / Event */}
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-heading)' }}>{prop.title || '—'}</div>
                          <div style={{ fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace', fontSize: 11.5, marginTop: 2 }}>
                            {prop.proposalNumber || prop.proposalId || prop.id}
                          </div>
                          {prop.programDate && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400, marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
                              <Calendar size={11} /> {prop.programDate}
                            </div>
                          )}
                        </td>

                        {/* 3. Category / Subcategory */}
                        <td style={{ color: 'var(--text-body)', fontSize: 12.5 }}>
                          <div style={{ fontWeight: 600 }}>{prop.category || '—'}</div>
                          {prop.subCategory && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                              {prop.subCategory}
                            </div>
                          )}
                        </td>

                        {/* 5. Original Proposed Amount */}
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text-heading)', fontSize: 13 }}>
                          ₹{Number(prop.amount || 0).toLocaleString('en-IN')}
                        </td>

                        {/* 6. Proposal Status */}
                        <td>
                          <Badge status={prop.status} />
                          {prop.cancellationStatus === 'Requested' && (
                            <div style={{ marginTop: 4 }}>
                              <Badge status="Cancellation Requested" />
                            </div>
                          )}
                          {prop.cancellationStatus === 'Rejected' && prop.status !== 'Cancelled' && (
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                              Cancel declined
                            </div>
                          )}
                          {isRejected && prop.rejectedAt && (
                            <div style={{ fontSize: 10, color: 'var(--danger-text)', marginTop: 2 }}>
                              24h retention
                            </div>
                          )}
                        </td>

                        {/* 7. Settlement Status */}
                        <td>
                          {isSettled ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  color: '#0369A1',
                                  backgroundColor: '#E0F2FE',
                                  padding: '2px 6px',
                                  borderRadius: 4,
                                  width: 'fit-content'
                                }}
                              >
                                <CheckCircle2 size={11} /> Accepted
                              </span>
                              {displaySettlementAmount != null && (
                                <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0369A1' }}>
                                  ₹{Number(displaySettlementAmount).toLocaleString('en-IN')}
                                </span>
                              )}
                              {prop.settlementAcceptedAt && (
                                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                                  Accepted {new Date(prop.settlementAcceptedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                                </span>
                              )}
                            </div>
                          ) : isPendingSettlement ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  color: '#92400E',
                                  backgroundColor: '#FEF3C7',
                                  padding: '2px 6px',
                                  borderRadius: 4,
                                  width: 'fit-content'
                                }}
                              >
                                <Clock size={11} /> Pending Admin Review
                              </span>
                              {displaySettlementAmount != null && (
                                <span style={{ fontSize: 11, color: '#92400E', fontWeight: 600 }}>
                                  Claimed: ₹{Number(displaySettlementAmount).toLocaleString('en-IN')}
                                </span>
                              )}
                              {prop.settlementSubmittedAt && (
                                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                                  Submitted {new Date(prop.settlementSubmittedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                                </span>
                              )}
                            </div>
                          ) : isAccepted ? (
                            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                              Eligible (Submit in Settlements)
                            </span>
                          ) : (
                            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>

                        {/* 8. Actions (Details + Request Cancellation when eligible) */}
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                            <button
                              onClick={() => setSelectedProposal(prop)}
                              style={{
                                padding: '3px 8px',
                                borderRadius: 'var(--radius-sm)',
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-body)',
                                border: '1px solid var(--border)',
                                fontWeight: 600,
                                fontSize: 11.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                cursor: 'pointer',
                                height: 28
                              }}
                              title="View full proposal details"
                            >
                              <Eye size={12} />
                              <span>Details</span>
                            </button>
                            {!isRejected &&
                              String(prop.status || '').toLowerCase() !== 'cancelled' &&
                              !isSettled &&
                              !isPendingSettlement &&
                              prop.cancellationStatus !== 'Requested' && (
                                <button
                                  onClick={() => {
                                    setCancelTarget(prop);
                                    setCancelReason('');
                                  }}
                                  style={{
                                    padding: '3px 8px',
                                    borderRadius: 'var(--radius-sm)',
                                    backgroundColor: 'var(--danger-bg)',
                                    color: 'var(--danger-text)',
                                    border: '1px solid var(--danger-border)',
                                    fontWeight: 600,
                                    fontSize: 11.5,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    cursor: 'pointer',
                                    height: 28
                                  }}
                                  title="Request Admin to cancel this proposal"
                                >
                                  <XCircle size={12} />
                                  <span>Cancel</span>
                                </button>
                              )}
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

        {/* FULL PROPOSAL DETAILS MODAL */}
        {selectedProposal && (
          <div onClick={closeProposalModal} className="cbm-modal-backdrop">
            <div
              onClick={(e) => e.stopPropagation()}
              className="cbm-modal-content"
              style={{ maxWidth: 540 }}
            >
              {/* Modal Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                <div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Proposal Record Details
                  </span>
                  <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-heading)', marginTop: 2 }}>
                    {selectedProposal.proposalNumber || selectedProposal.proposalId || selectedProposal.id}
                  </h2>
                </div>
                <Badge status={selectedProposal.status} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Academic Year and Proposal Date */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Academic Year</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', marginTop: 1 }}>
                      {selectedProposal.academicYear || '—'}
                    </p>
                  </div>

                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Proposal Date</span>
                    <p style={{ fontSize: 13, color: 'var(--text-body)', marginTop: 1 }}>
                      {selectedProposal.proposalDate || '—'}
                    </p>
                  </div>
                </div>

                {/* Program Title */}
                <div style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Program Title</span>
                  <p style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-heading)', marginTop: 1 }}>
                    {selectedProposal.title || '—'}
                  </p>
                </div>

                {/* Category and Program Date */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Category</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-body)', marginTop: 1 }}>
                      {selectedProposal.category || '—'}
                      {selectedProposal.subCategory ? ` — ${selectedProposal.subCategory}` : ''}
                    </p>
                  </div>

                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Program Date</span>
                    <p style={{ fontSize: 13, color: 'var(--text-body)', marginTop: 1 }}>
                      {selectedProposal.programDate || '—'}
                    </p>
                  </div>
                </div>

                {/* Letter ID & Uploaded Supporting Documents (Never expose Drive URLs directly) */}
                {(selectedProposal.eventDetails?.letterId ||
                  selectedProposal.eventDetails?.documentDetails?.letterId ||
                  selectedProposal.eventDetails?.documentDetails?.fileName ||
                  (selectedProposal.documents && selectedProposal.documents.length > 0)) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                      <div>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Approval Form / Letter ID</span>
                        <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-heading)', marginTop: 1 }}>
                          {selectedProposal.eventDetails?.letterId || selectedProposal.eventDetails?.documentDetails?.letterId || '—'}
                        </p>
                      </div>

                      <div>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, display: 'block', marginBottom: 4 }}>
                          Submitted Documents ({selectedProposal.documents?.length || (selectedProposal.eventDetails?.documentDetails?.fileName ? 1 : 0)})
                        </span>

                        {Array.isArray(selectedProposal.documents) && selectedProposal.documents.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {selectedProposal.documents.map((doc) => {
                              const propUuid = selectedProposal.dbId || selectedProposal.id;
                              return (
                                <div
                                  key={doc.id}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    padding: '6px 10px',
                                    borderRadius: 'var(--radius-sm)',
                                    border: '1px solid var(--border)',
                                    backgroundColor: '#FFFFFF',
                                    gap: 8
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                    <FileText size={13} color="var(--primary)" style={{ flexShrink: 0 }} />
                                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-heading)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {doc.originalFilename}
                                    </span>
                                  </div>
                                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                                    <button
                                      type="button"
                                      disabled={docLoadingId === `${doc.id}:view`}
                                      onClick={() => handleFacultyDocAction(propUuid, doc, false)}
                                      className="cbm-btn cbm-btn-outline cbm-btn-sm"
                                      style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                                    >
                                      <Eye size={11} />
                                      <span>Preview</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={docLoadingId === `${doc.id}:dl`}
                                      onClick={() => handleFacultyDocAction(propUuid, doc, true)}
                                      className="cbm-btn cbm-btn-outline cbm-btn-sm"
                                      style={{ height: 24, fontSize: 11, padding: '0 8px' }}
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
                          <p style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)', marginTop: 1 }}>
                            📄 {selectedProposal.eventDetails.documentDetails.fileName}
                          </p>
                        ) : (
                          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 1 }}>No document attached</p>
                        )}
                      </div>

                      {previewDoc && (
                        <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 10, backgroundColor: 'var(--bg-page)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                            <span style={{ fontSize: 12, fontWeight: 700 }}>{previewDoc.filename}</span>
                            <button type="button" onClick={closePreviewDoc} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11.5, color: 'var(--text-muted)' }}>
                              Close Preview
                            </button>
                          </div>
                          {previewDoc.mimeType?.startsWith('image/') ? (
                            <img src={previewDoc.url} alt={previewDoc.filename} style={{ maxWidth: '100%', maxHeight: 320, display: 'block', margin: '0 auto', borderRadius: 4 }} />
                          ) : previewDoc.mimeType === 'application/pdf' ? (
                            <iframe src={previewDoc.url} title={previewDoc.filename} style={{ width: '100%', height: 340, border: 'none', borderRadius: 4 }} />
                          ) : (
                            <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>
                              Inline preview unavailable for this format. Use Download to open the file.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                {/* Financial Details (Separating Proposed Amount from Settlement Amount) */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      selectedProposal.settlementWorkflowStatus ||
                      selectedProposal.settlementStatus === 'settled' ||
                      selectedProposal.settlementActualAmount != null ||
                      selectedProposal.settlementAmount != null
                        ? '1fr 1fr'
                        : '1fr',
                    gap: 12,
                    backgroundColor: 'var(--slate-50)',
                    padding: 12,
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)'
                  }}
                >
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Approved / Proposed Amount</span>
                    <p style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-heading)', marginTop: 2 }}>
                      ₹{Number(selectedProposal.approvedAmount ?? selectedProposal.amount ?? 0).toLocaleString('en-IN')}
                    </p>
                  </div>

                  {(selectedProposal.settlementWorkflowStatus ||
                    selectedProposal.settlementStatus === 'settled' ||
                    selectedProposal.settlementActualAmount != null ||
                    selectedProposal.settlementAmount != null) && (
                    <div>
                      <span style={{ fontSize: 11, color: '#0369A1', textTransform: 'uppercase', fontWeight: 700 }}>
                        {selectedProposal.settlementWorkflowStatus === 'Accepted' || selectedProposal.settlementStatus === 'settled'
                          ? 'Accepted Settlement'
                          : 'Submitted Settlement (Pending Review)'}
                      </span>
                      <p style={{ fontSize: 18, fontWeight: 800, color: '#0369A1', marginTop: 2 }}>
                        ₹{Number(selectedProposal.settlementActualAmount ?? selectedProposal.settlementAmount ?? 0).toLocaleString('en-IN')}
                      </p>
                      {(selectedProposal.settlementAcceptedAt || selectedProposal.settlementSubmittedAt) && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {selectedProposal.settlementAcceptedAt
                            ? `Accepted ${new Date(selectedProposal.settlementAcceptedAt).toLocaleDateString('en-IN')}`
                            : `Submitted ${new Date(selectedProposal.settlementSubmittedAt).toLocaleDateString('en-IN')}`}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Settlement remarks */}
                {(selectedProposal.settlementFacultyRemarks || selectedProposal.settlementRemarks) && (
                  <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: '#F0F9FF', border: '1px solid #BAE6FD' }}>
                    <span style={{ fontSize: 11, color: '#0369A1', textTransform: 'uppercase', fontWeight: 700 }}>
                      Faculty Settlement Remarks
                    </span>
                    <p style={{ margin: '2px 0 0 0', fontSize: 12.5, color: '#0369A1' }}>
                      {selectedProposal.settlementFacultyRemarks || selectedProposal.settlementRemarks}
                    </p>
                  </div>
                )}

                {selectedProposal.settlementAdminRemarks && (
                  <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--success-bg)', border: '1px solid var(--success-border)' }}>
                    <span style={{ fontSize: 11, color: 'var(--success-text)', textTransform: 'uppercase', fontWeight: 700 }}>
                      Admin Settlement Remarks
                    </span>
                    <p style={{ margin: '2px 0 0 0', fontSize: 12.5, color: 'var(--success-text)' }}>
                      {selectedProposal.settlementAdminRemarks}
                    </p>
                  </div>
                )}

                {/* Admin Remarks */}
                {selectedProposal.adminRemarks && (
                  <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--gold-subtle)', border: '1px solid var(--gold-border)', marginTop: 4 }}>
                    <span style={{ fontSize: 11, color: 'var(--gold-text)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>
                      Admin Review Remarks
                    </span>
                    <p style={{ fontSize: 12.5, color: 'var(--text-heading)', marginTop: 2, lineHeight: 1.4 }}>
                      {selectedProposal.adminRemarks}
                    </p>
                  </div>
                )}
              </div>

              {/* Close Modal */}
              <button
                onClick={closeProposalModal}
                style={{
                  width: '100%',
                  padding: 8,
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-body)',
                  border: '1px solid var(--border)',
                  fontWeight: 600,
                  fontSize: 12.5,
                  marginTop: 16,
                  cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Cancel Proposal Confirmation Modal */}
        {cancelTarget && (
          <div className="cbm-modal-backdrop" onClick={() => !isCancelling && setCancelTarget(null)}>
            <div className="cbm-modal-content" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <XCircle size={18} color="var(--danger)" />
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-heading)' }}>
                  Request Proposal Cancellation
                </h3>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12, lineHeight: 1.5 }}>
                Request cancellation for <strong>{cancelTarget.title}</strong> ({cancelTarget.proposalNumber || cancelTarget.id})?
                An immediate notification will be sent to Admin to accept or decline this cancellation.
              </p>

              <div className="cbm-input-group" style={{ marginBottom: 14 }}>
                <label className="cbm-label" style={{ fontSize: 12 }}>
                  Cancellation Reason <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Optional)</span>
                </label>
                <textarea
                  rows={3}
                  className="cbm-textarea"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Briefly state why you want to cancel this proposal..."
                  disabled={isCancelling}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => setCancelTarget(null)}
                  className="cbm-btn cbm-btn-outline cbm-btn-sm"
                >
                  Keep Proposal
                </button>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={async () => {
                    setIsCancelling(true);
                    const res = await requestProposalCancellation(cancelTarget, cancelReason);
                    setIsCancelling(false);
                    if (res?.success) {
                      setCancelTarget(null);
                      setCancelReason('');
                    }
                  }}
                  style={{
                    padding: '6px 14px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--danger)',
                    color: '#FFFFFF',
                    border: 'none',
                    fontWeight: 600,
                    fontSize: 12.5,
                    cursor: isCancelling ? 'not-allowed' : 'pointer',
                    opacity: isCancelling ? 0.7 : 1
                  }}
                >
                  {isCancelling ? 'Sending...' : 'Send Cancellation Request'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </FacultyLayout>
  );
};
