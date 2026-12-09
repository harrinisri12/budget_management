import React, { useState, useMemo } from 'react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { Badge } from '../components/common/Badge';
import { UserCheck, Shield, Search } from 'lucide-react';
import { useBudget } from '../context/BudgetContext';

export const CCCPage = () => {
  const { categories, activeAcademicYear, proposals } = useBudget();
  const [searchTerm, setSearchTerm] = useState('');
  const [subcatFilter, setSubcatFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  // Find CCC category from active academic year or budget categories
  const activeCategories = (activeAcademicYear?.categories && activeAcademicYear.categories.length > 0)
    ? activeAcademicYear.categories
    : (categories || []);
  const cccCategory = activeCategories.find(c => c.name.toLowerCase().includes('ccc')) || null;

  const allocated = Number(cccCategory?.budget || cccCategory?.allocated_amount || 0);

  // Filter proposals and activities for CCC in the active academic year
  const cccProposals = proposals.filter((p) => {
    const matchesAy = !activeAcademicYear?.id || !p.academicYearId || p.academicYearId === activeAcademicYear.id;
    return matchesAy && (p.category || '').toLowerCase().includes('ccc');
  });

  const spent = cccProposals.reduce((sum, p) => {
    const sLower = (p.status || '').toLowerCase();
    const ssLower = (p.settlementStatus || '').toLowerCase();
    const isSettled = p.settlementWorkflowStatus === 'Accepted' || sLower === 'settled' || ssLower === 'settled';
    const isAccepted = ['accepted', 'approved'].includes(sLower);
    if (isSettled) {
      return sum + (Number(p.settlementActualAmount ?? p.settlementAmount ?? p.amount ?? 0) || 0);
    }
    if (isAccepted) {
      return sum + (Number(p.approvedAmount ?? p.amount ?? 0) || 0);
    }
    return sum;
  }, 0);

  const remaining = allocated - spent;
  const spentPercent = allocated > 0 ? ((spent / allocated) * 100).toFixed(1) : '0';

  const ayLabel = activeAcademicYear?.name || activeAcademicYear?.academicYear || 'No Active Academic Year';

  const distinctSubcategories = useMemo(() => {
    const set = new Set();
    cccProposals.forEach((p) => { if (p.subCategory) set.add(p.subCategory); });
    return Array.from(set).sort();
  }, [cccProposals]);

  const filteredCccProposals = useMemo(() => {
    return cccProposals.filter((p) => {
      if (subcatFilter !== 'All' && String(p.subCategory || '').toLowerCase() !== subcatFilter.toLowerCase()) {
        return false;
      }
      if (statusFilter !== 'All' && String(p.status || '').toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hit =
          String(p.title || '').toLowerCase().includes(q) ||
          String(p.proposalNumber || p.proposalId || p.id || '').toLowerCase().includes(q) ||
          String(p.subCategory || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [cccProposals, searchTerm, subcatFilter, statusFilter]);

  return (
    <DashboardLayout pageTitle="CCC Coding Club">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Page Header */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', letterSpacing: '0.05em' }}>
              CSE DEPARTMENT COMPETITIVE PROGRAMMING CLUB
            </span>
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
            Competitive Coding Club (CCC)
          </h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0, maxWidth: 850 }}>
            Specialized CSE algorithmic coding hub fostering competitive programming, hackathons, LeetCode sprints, and open-source contributions.
          </p>
        </div>

        {/* SECTION 1: Club Quota & Department Overview */}
        <section className="cbm-section">
          <div className="cbm-section-header">
            <div>
              <h2 className="cbm-section-title">Club Quota & Overview</h2>
              <p className="cbm-section-subtitle">
                Fiscal allocation and departmental coordination for Kongu Collegiate Coding Club ({ayLabel})
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-heading)' }}>
                <UserCheck size={13} style={{ color: 'var(--gold)' }} />
                <span>Department: <strong>CSE</strong></span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--text-heading)' }}>
                <Shield size={13} style={{ color: 'var(--gold)' }} />
                <span>Session: <strong>{ayLabel}</strong></span>
              </div>
            </div>
          </div>

          {/* Metric Strip */}
          <div className="cbm-metric-strip">
            <div className="cbm-metric-item">
              <span className="cbm-metric-label">Allocated Category Budget</span>
              <div className="cbm-metric-value">₹{allocated.toLocaleString('en-IN')}</div>
              <span className="cbm-metric-supporting">Direct {ayLabel} Category Quota</span>
            </div>

            <div className="cbm-metric-item">
              <span className="cbm-metric-label">Amount Disbursed / Approved</span>
              <div className="cbm-metric-value">₹{spent.toLocaleString('en-IN')}</div>
              <span className="cbm-metric-supporting">{spentPercent}% of allocated funds utilized</span>
            </div>

            <div className="cbm-metric-item cbm-metric-item-highlight">
              <span className="cbm-metric-label">Remaining Balance</span>
              <div className="cbm-metric-value" style={{ color: remaining < 0 ? 'var(--danger-text)' : undefined }}>
                {remaining < 0
                  ? `-₹${Math.abs(remaining).toLocaleString('en-IN')}`
                  : `₹${remaining.toLocaleString('en-IN')}`}
              </div>
              <span className="cbm-metric-supporting">Available for contests & hackathons</span>
            </div>
          </div>
        </section>

        {/* SECTION 2: Activities & Contests Table */}
        <section className="cbm-section">
          <div className="cbm-section-header">
            <div>
              <h2 className="cbm-section-title">CCC Hackathons & Contests Proposals</h2>
              <p className="cbm-section-subtitle">
                Competitive programming bootcamps, hackathons, and server compute proposals
              </p>
            </div>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
              {filteredCccProposals.length} of {cccProposals.length} Proposals Logged
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: 10, marginBottom: 12 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
              <input
                type="text"
                placeholder="Search contest, ref no..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="cbm-input"
                style={{ height: 34, paddingLeft: 32, fontSize: 12.5 }}
              />
            </div>

            <select
              value={subcatFilter}
              onChange={(e) => setSubcatFilter(e.target.value)}
              className="cbm-select"
              style={{ height: 34, fontSize: 12.5 }}
            >
              <option value="All">All Subcategories</option>
              {distinctSubcategories.map((sub) => (
                <option key={sub} value={sub}>{sub}</option>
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
                  <th>Coding Event / Contest Name</th>
                  <th>Subcategory</th>
                  <th>Program Date</th>
                  <th style={{ textAlign: 'right' }}>Proposed Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredCccProposals.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '16px 14px', color: 'var(--text-muted)' }}>
                      {cccProposals.length === 0
                        ? 'No proposals or activities recorded under CCC Coding Club yet.'
                        : 'No contests or activities match your current filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredCccProposals.map((prop, i) => (
                    <tr key={prop.dbId || prop.id || i}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-heading)' }}>
                          {prop.title}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          ID: {prop.proposalNumber || prop.proposalId || prop.id}
                        </div>
                      </td>
                      <td>
                        <span style={{ padding: '2px 8px', borderRadius: 4, backgroundColor: 'var(--bg-page)', border: '1px solid var(--border)', color: 'var(--text-body)', fontWeight: 600, fontSize: 11.5 }}>
                          {prop.subCategory || 'Coding Event'}
                        </span>
                      </td>
                      <td style={{ fontWeight: 500, color: 'var(--text-muted)', fontSize: 12.5 }}>
                        {prop.programDate || prop.proposalDate || '—'}
                      </td>
                      <td style={{ fontWeight: 700, textAlign: 'right', color: 'var(--text-heading)' }}>
                        ₹{Number(prop.amount || 0).toLocaleString('en-IN')}
                      </td>
                      <td>
                        <Badge status={prop.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
};
