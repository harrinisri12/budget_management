import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FacultyLayout } from '../components/layout/FacultyLayout';
import { useAuth } from '../context/AuthContext';
import { useBudget } from '../context/BudgetContext';
import { Badge } from '../components/common/Badge';
import { TableSkeleton } from '../components/common/Skeleton';
import { Wallet, FileText, ArrowUpRight, Plus, Eye, Building, Search } from 'lucide-react';

export const FacultyDashboardPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { getFacultyMetrics, loading, activeAcademicYear } = useBudget();
  const [selectedProposal, setSelectedProposal] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');

  const metrics = getFacultyMetrics(user?.email, user?.id);

  const distinctCategories = useMemo(() => {
    const set = new Set();
    (metrics?.proposals || []).forEach((p) => { if (p.category) set.add(p.category); });
    return Array.from(set).sort();
  }, [metrics?.proposals]);

  const filteredRecentProposals = useMemo(() => {
    const all = metrics?.proposals || [];
    const hasFilter = searchTerm.trim() || statusFilter !== 'All' || categoryFilter !== 'All';
    const filtered = all.filter((p) => {
      if (statusFilter !== 'All' && String(p.status || '').toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      if (categoryFilter !== 'All' && String(p.category || '').toLowerCase() !== categoryFilter.toLowerCase()) {
        return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hit =
          String(p.proposalNumber || p.proposalId || p.id || '').toLowerCase().includes(q) ||
          String(p.title || '').toLowerCase().includes(q) ||
          String(p.category || '').toLowerCase().includes(q) ||
          String(p.subCategory || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
    return hasFilter ? filtered : filtered.slice(0, 5);
  }, [metrics?.proposals, searchTerm, statusFilter, categoryFilter]);
  const ayLabel = activeAcademicYear
    ? (activeAcademicYear.name || activeAcademicYear.academicYear || `${activeAcademicYear.startYear} - ${activeAcademicYear.endYear}`)
    : 'No Active Session';

  const formatCurrency = (val) => {
    const num = Number(val || 0);
    return num < 0
      ? `-₹${Math.abs(num).toLocaleString('en-IN')}`
      : `₹${num.toLocaleString('en-IN')}`;
  };

  return (
    <FacultyLayout pageTitle="Faculty Dashboard">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Welcome Administrative Header Area */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <Building size={14} style={{ color: 'var(--gold)' }} />
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', letterSpacing: '0.04em' }}>
                KONGU ENGINEERING COLLEGE • CSE FACULTY PORTAL
              </span>
            </div>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0, lineHeight: 1.25 }}>
              Welcome, {user?.name || 'Faculty Member'}
            </h1>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
              {user?.designation || 'Faculty Member'} • Manage departmental proposals, track available financial quotas, and review approvals.
            </p>
          </div>

          <button
            onClick={() => navigate('/faculty/proposal/new')}
            className="cbm-btn cbm-btn-primary"
            style={{ height: 38, padding: '0 16px', fontSize: 13 }}
          >
            <Plus size={15} />
            <span>Submit New Proposal</span>
          </button>
        </div>

        {/* 1. SECTION: FINANCIAL QUOTA & BALANCE OVERVIEW */}
        <section className="cbm-section" aria-labelledby="section-faculty-quota">
          <div className="cbm-section-header">
            <div>
              <h2 id="section-faculty-quota" className="cbm-section-title">
                Financial Quota &amp; Activity Summary
              </h2>
              <p className="cbm-section-subtitle">
                Individual faculty activity allocation and proposal expenditure breakdown for Academic Year {ayLabel}
              </p>
            </div>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', backgroundColor: 'var(--gold-subtle)', padding: '2px 8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--gold-border)' }}>
              AY {ayLabel} Quota
            </span>
          </div>

          {/* Unified Horizontal Metric Strip */}
          <div className="cbm-metric-strip">
            {/* Metric 1: Annual Quota Allocation */}
            <div className="cbm-metric-item cbm-metric-item-highlight">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Annual Quota Allocation</span>
                <div className="cbm-metric-icon cbm-metric-icon-gold">
                  <Wallet size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">₹{metrics.availableBalance.toLocaleString('en-IN')}</div>
                <div className="cbm-metric-supporting">Faculty Activity Financial Quota</div>
              </div>
            </div>

            {/* Metric 2: Amount Used */}
            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Amount Used</span>
                <div className="cbm-metric-icon">
                  <FileText size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">₹{Number(metrics.amountUsed ?? metrics.approvedAmount ?? 0).toLocaleString('en-IN')}</div>
                <div className="cbm-metric-supporting">Approved reservations &amp; settled expenses</div>
              </div>
            </div>

            {/* Metric 3: Remaining Quota */}
            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Remaining Quota</span>
                <div className="cbm-metric-icon">
                  <ArrowUpRight size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value" style={{ color: metrics.remainingBalance < 0 ? 'var(--danger-text)' : undefined }}>
                  {formatCurrency(metrics.remainingBalance)}
                </div>
                <div className="cbm-metric-supporting">Available quota for future programs</div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. SECTION: MY SUBMITTED PROPOSALS */}
        <section className="cbm-section" aria-labelledby="section-faculty-proposals">
          <div className="cbm-section-header">
            <div>
              <h2 id="section-faculty-proposals" className="cbm-section-title">
                My Submitted Proposals
              </h2>
              <p className="cbm-section-subtitle">
                Activity proposals submitted for departmental evaluation &amp; approval
              </p>
            </div>
            <button
              onClick={() => navigate('/faculty/proposals')}
              style={{
                height: 32,
                padding: '0 12px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-heading)',
                border: '1px solid var(--border)',
                fontWeight: 600,
                fontSize: 12,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--bg-page)';
                e.currentTarget.style.borderColor = 'var(--gold-border)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--bg-surface)';
                e.currentTarget.style.borderColor = 'var(--border)';
              }}
            >
              <span>View All ({metrics.proposals.length})</span>
              <ArrowUpRight size={12} style={{ color: 'var(--gold)' }} />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: 10, marginBottom: 12 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
              <input
                type="text"
                placeholder="Search proposal, event, ref..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="cbm-input"
                style={{ height: 34, paddingLeft: 32, fontSize: 12.5 }}
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="cbm-select"
              style={{ height: 34, fontSize: 12.5 }}
            >
              <option value="All">All Categories</option>
              {distinctCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="cbm-select"
              style={{ height: 34, fontSize: 12.5 }}
            >
              <option value="All">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th>Proposal / Event</th>
                  <th>Category / Subcategory</th>
                  <th>Dates</th>
                  <th style={{ textAlign: 'right' }}>Proposed Amount</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'center' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton rows={3} columns={6} />
                ) : filteredRecentProposals.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '16px 14px', color: 'var(--text-muted)' }}>
                      <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                        {metrics.proposals.length === 0 ? 'No proposals submitted yet.' : 'No proposals match your current filter.'}
                      </p>
                      {metrics.proposals.length === 0 && (
                        <button
                          onClick={() => navigate('/faculty/proposal/new')}
                          className="cbm-btn cbm-btn-primary cbm-btn-sm"
                          style={{ height: 28, fontSize: 11.5 }}
                        >
                          <Plus size={13} />
                          <span>Create Your First Proposal</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredRecentProposals.map((prop) => (
                    <tr key={prop.dbId || prop.id}>
                      <td>
                        <div style={{ color: 'var(--text-heading)', fontWeight: 600 }}>{prop.title}</div>
                        <div style={{ fontWeight: 600, color: 'var(--primary)', fontFamily: 'monospace', fontSize: 11.5, marginTop: 2 }}>
                          {prop.proposalNumber || prop.proposalId || prop.id}
                        </div>
                      </td>
                      <td style={{ color: 'var(--text-body)', fontSize: 12.5 }}>
                        <div style={{ fontWeight: 600 }}>{prop.category || '—'}</div>
                        {prop.subCategory && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            {prop.subCategory}
                          </div>
                        )}
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
                        <div>Sub: {prop.proposalDate || '—'}</div>
                        {prop.programDate && <div>Prog: {prop.programDate}</div>}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text-heading)' }}>
                        ₹{Number(prop.amount).toLocaleString('en-IN')}
                      </td>
                      <td>
                        <Badge status={prop.status} />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          onClick={() => setSelectedProposal(prop)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-body)',
                            border: '1px solid var(--border)',
                            fontWeight: 600,
                            fontSize: 12,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            cursor: 'pointer'
                          }}
                        >
                          <Eye size={12} />
                          <span>Details</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Details Modal */}
        {selectedProposal && (
          <div
            onClick={() => setSelectedProposal(null)}
            className="cbm-modal-backdrop"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="cbm-modal-content"
              style={{ maxWidth: 540 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                <div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Proposal Record</span>
                  <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-heading)', marginTop: 2 }}>{selectedProposal.proposalNumber || selectedProposal.proposalId || selectedProposal.id}</h2>
                </div>
                <Badge status={selectedProposal.status} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Academic Year</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', marginTop: 1 }}>{selectedProposal.academicYear || '—'}</p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Proposal Date</span>
                    <p style={{ fontSize: 13, color: 'var(--text-body)', marginTop: 1 }}>{selectedProposal.proposalDate}</p>
                  </div>
                </div>

                <div style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Program Title</span>
                  <p style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-heading)', marginTop: 1 }}>{selectedProposal.title}</p>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Category</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-body)', marginTop: 1 }}>
                      {selectedProposal.category} {selectedProposal.subCategory ? `— ${selectedProposal.subCategory}` : ''}
                    </p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Program Date</span>
                    <p style={{ fontSize: 13, color: 'var(--text-body)', marginTop: 1 }}>{selectedProposal.programDate}</p>
                  </div>
                </div>

                <div style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Guest Details</span>
                  <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 1 }}>{selectedProposal.guestDetails || 'None specified'}</p>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: (selectedProposal.settlementWorkflowStatus === 'Accepted' || (selectedProposal.settlementStatus || '').toLowerCase() === 'settled') ? '1fr 1fr' : '1fr', gap: 12 }}>
                  <div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Proposed Amount</span>
                    <p style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-heading)', marginTop: 1 }}>
                      ₹{Number(selectedProposal.amount || 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  {(selectedProposal.settlementWorkflowStatus === 'Accepted' || (selectedProposal.settlementStatus || '').toLowerCase() === 'settled') && (
                    <div>
                      <span style={{ fontSize: 11, color: 'var(--primary)', textTransform: 'uppercase', fontWeight: 600 }}>Accepted Settlement</span>
                      <p style={{ fontSize: 20, fontWeight: 800, color: 'var(--primary)', marginTop: 1 }}>
                        ₹{Number(selectedProposal.settlementActualAmount ?? selectedProposal.settlementAmount ?? selectedProposal.settlement_amount ?? 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                  )}
                </div>

                {((selectedProposal.status || '').toLowerCase() === 'rejected' && selectedProposal.rejectedAt) && (
                  <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--error-subtle)', border: '1px solid var(--error-border)', marginTop: 4 }}>
                    <span style={{ fontSize: 11, color: 'var(--error)', textTransform: 'uppercase', fontWeight: 700 }}>24-Hour Retention Notice</span>
                    <p style={{ fontSize: 12, color: 'var(--text-body)', marginTop: 2 }}>
                      This rejected proposal is scheduled to be automatically purged from the system 24 hours after rejection.
                    </p>
                  </div>
                )}

                {selectedProposal.adminRemarks && (
                  <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--gold-subtle)', border: '1px solid var(--gold-border)', marginTop: 4 }}>
                    <span style={{ fontSize: 11, color: 'var(--gold-text)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>Admin Review Remarks</span>
                    <p style={{ fontSize: 12.5, color: 'var(--text-heading)', marginTop: 2, lineHeight: 1.4 }}>{selectedProposal.adminRemarks}</p>
                  </div>
                )}
              </div>

              <button
                onClick={() => setSelectedProposal(null)}
                style={{
                  width: '100%',
                  padding: '8px',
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
