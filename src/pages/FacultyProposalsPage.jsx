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
  Search,
  CheckCircle2,
  Clock,
  Calendar
} from 'lucide-react';

export const FacultyProposalsPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { getFacultyMetrics, loading } = useBudget();

  const metrics = getFacultyMetrics(user?.email);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProposal, setSelectedProposal] = useState(null);

  const proposals = useMemo(() => metrics?.proposals || [], [metrics?.proposals]);

  const filteredProposals = useMemo(() => {
    return proposals.filter((p) => {
      const term = searchTerm.toLowerCase();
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
  }, [proposals, searchTerm]);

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

          {/* Search bar */}
          <div style={{ marginBottom: 16, maxWidth: 360, width: '100%', position: 'relative' }}>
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
              style={{ height: 38, paddingLeft: 34, fontSize: 13 }}
            />
          </div>

          {/* Proposals Table with exact required columns:
              1. Reference number
              2. Event name
              3. Category
              4. Subcategory
              5. Original proposed amount
              6. Proposal status
              7. Settlement status
              8. Fill Settlement Form action
          */}
          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th style={{ width: '15%' }}>Reference Number</th>
                  <th style={{ width: '22%' }}>Event Name</th>
                  <th style={{ width: '14%' }}>Category</th>
                  <th style={{ width: '13%' }}>Subcategory</th>
                  <th style={{ width: '11%', textAlign: 'right' }}>Proposed Amount</th>
                  <th style={{ width: '10%' }}>Proposal Status</th>
                  <th style={{ width: '15%' }}>Settlement Status</th>
                  <th style={{ width: '15%', textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <TableSkeleton rows={4} columns={8} />
                ) : filteredProposals.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: '16px 14px', color: 'var(--text-muted)' }}>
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
                        {/* 1. Reference Number */}
                        <td style={{ fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace', fontSize: 12 }}>
                          {prop.proposalNumber || prop.proposalId || prop.id}
                        </td>

                        {/* 2. Event Name */}
                        <td style={{ fontWeight: 600, color: 'var(--text-heading)' }}>
                          <div>{prop.title || '—'}</div>
                          {prop.programDate && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400, marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
                              <Calendar size={11} /> {prop.programDate}
                            </div>
                          )}
                        </td>

                        {/* 3. Category */}
                        <td style={{ color: 'var(--text-body)', fontWeight: 500 }}>
                          {prop.category || '—'}
                        </td>

                        {/* 4. Subcategory */}
                        <td style={{ color: 'var(--text-body)' }}>
                          {prop.subCategory ? (
                            <span style={{ fontSize: 12, padding: '2px 6px', borderRadius: 4, backgroundColor: 'var(--slate-100)', color: 'var(--slate-700)', fontWeight: 500 }}>
                              {prop.subCategory}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>—</span>
                          )}
                        </td>

                        {/* 5. Original Proposed Amount */}
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text-heading)', fontSize: 13 }}>
                          ₹{Number(prop.amount || 0).toLocaleString('en-IN')}
                        </td>

                        {/* 6. Proposal Status */}
                        <td>
                          <Badge status={prop.status} />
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

                        {/* 8. Actions (Details only; settlement submission lives in Settlements page) */}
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
          <div onClick={() => setSelectedProposal(null)} className="cbm-modal-backdrop">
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

                {/* Letter ID & Document Link if any */}
                {(selectedProposal.eventDetails?.letterId ||
                  selectedProposal.eventDetails?.documentDetails?.letterId ||
                  selectedProposal.eventDetails?.documentDetails?.fileName ||
                  selectedProposal.eventDetails?.documentDetails?.driveUrl) && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                      <div>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Sanction Letter ID</span>
                        <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-heading)', marginTop: 1 }}>
                          {selectedProposal.eventDetails?.letterId || selectedProposal.eventDetails?.documentDetails?.letterId || '—'}
                        </p>
                      </div>

                      <div>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Document</span>
                        <p style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--primary)', marginTop: 1 }}>
                          {selectedProposal.eventDetails?.documentDetails?.driveUrl ? (
                            <a
                              href={selectedProposal.eventDetails.documentDetails.driveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--primary)', textDecoration: 'underline' }}
                            >
                              📄 View Google Drive File
                            </a>
                          ) : selectedProposal.eventDetails?.documentDetails?.fileName ? (
                            `📄 ${selectedProposal.eventDetails.documentDetails.fileName}`
                          ) : (
                            'No document attached'
                          )}
                        </p>
                      </div>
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
                onClick={() => setSelectedProposal(null)}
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
      </div>
    </FacultyLayout>
  );
};
