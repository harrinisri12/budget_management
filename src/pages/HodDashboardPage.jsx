import React, { useState, useMemo } from 'react';
import { HodLayout } from '../components/layout/HodLayout';
import { useBudget } from '../context/BudgetContext';
import {
  Wallet,
  Clock,
  CreditCard,
  Building,
  Layers,
  Search
} from 'lucide-react';

const formatCurrency = (val) => {
  const num = Number(val || 0);
  return num < 0
    ? `-₹${Math.abs(num).toLocaleString('en-IN')}`
    : `₹${num.toLocaleString('en-IN')}`;
};

export const HodDashboardPage = () => {
  const {
    kpis,
    proposals,
    settlements,
    transactions,
    academicYears,
    activeAcademicYear,
    categories
  } = useBudget();

  const [selectedAyId, setSelectedAyId] = useState('');
  const [categorySearch, setCategorySearch] = useState('');
  const [categoryHealthFilter, setCategoryHealthFilter] = useState('All');

  const ayOptions = useMemo(() => {
    const list = Array.isArray(academicYears) ? academicYears : [];
    if (list.length > 0) return list;
    return activeAcademicYear ? [activeAcademicYear] : [];
  }, [academicYears, activeAcademicYear]);

  const selectedAy = useMemo(() => {
    if (selectedAyId) {
      const found = ayOptions.find((ay) => String(ay.id) === String(selectedAyId));
      if (found) return found;
    }
    return activeAcademicYear || ayOptions[0] || null;
  }, [selectedAyId, ayOptions, activeAcademicYear]);

  const ayLabel = selectedAy
    ? (selectedAy.name || selectedAy.academicYear || `${selectedAy.startYear} - ${selectedAy.endYear}`)
    : 'No Active Academic Year';

  // Filter proposals, settlements, categories, and transactions for the selected academic year
  const selectedYearProposals = useMemo(() => {
    return (proposals || []).filter((p) => {
      if (!selectedAy) return true;
      return (
        p.academicYearId === selectedAy.id ||
        p.academicYear === selectedAy.academicYear ||
        p.academicYear === selectedAy.name
      );
    });
  }, [proposals, selectedAy]);

  const selectedYearSettlements = useMemo(() => {
    return (settlements || []).filter((s) => {
      if (!selectedAy) return true;
      if (s.academicYearId) return s.academicYearId === selectedAy.id;
      return selectedYearProposals.some((p) => (p.dbId || p.id) === s.proposalId);
    });
  }, [settlements, selectedAy, selectedYearProposals]);

  const effectiveCats = useMemo(() => {
    const ayCats = (categories || []).filter(
      (c) => !selectedAy || c.academic_year_id === selectedAy.id || c.academicYearId === selectedAy.id
    );
    if (ayCats.length > 0) return ayCats;
    if (Array.isArray(selectedAy?.categories) && selectedAy.categories.length > 0) {
      return selectedAy.categories;
    }
    return categories || [];
  }, [categories, selectedAy]);

  // Standalone category transactions (proposal_id IS NULL)
  const standaloneTransactionsByCategory = useMemo(() => {
    return (transactions || []).reduce((acc, t) => {
      const isApprovedOrSettled = ['approved', 'settled'].includes(String(t.status || '').toLowerCase());
      if (!t.proposalId && t.categoryId && isApprovedOrSettled) {
        acc[t.categoryId] = (acc[t.categoryId] || 0) + Number(t.amount || 0);
      }
      return acc;
    }, {});
  }, [transactions]);

  // Category-level financial summary (finalized settlements + standalone category transactions)
  const categorySummaries = useMemo(() => {
    return effectiveCats.map((c) => {
      const totalCategoryBudget = Number(c.allocated_amount || c.allocatedAmount || c.budget || 0);

      const catProposals = selectedYearProposals.filter(
        (p) =>
          p.categoryId === c.id ||
          (p.category && c.name && p.category.trim().toLowerCase() === c.name.trim().toLowerCase())
      );

      const settledProposals = catProposals.filter(
        (p) => p.settlementWorkflowStatus === 'Accepted' || (p.settlementStatus || '').toLowerCase() === 'settled'
      );

      const proposalActualExpenditure = settledProposals.reduce(
        (sum, p) => sum + Number(p.settlementActualAmount ?? p.settlementAmount ?? p.amount ?? 0),
        0
      );

      const standaloneExpenditure = standaloneTransactionsByCategory[c.id] || 0;
      const actualExpenditure = proposalActualExpenditure + standaloneExpenditure;
      const remainingBudget = totalCategoryBudget - actualExpenditure;
      const utilizationRate = totalCategoryBudget > 0
        ? Math.min(100, Math.round((actualExpenditure / totalCategoryBudget) * 100))
        : 0;

      return {
        id: c.id,
        name: c.name,
        totalBudget: totalCategoryBudget,
        actualExpenditure,
        settledCount: settledProposals.length,
        remainingBudget,
        utilizationRate
      };
    });
  }, [effectiveCats, selectedYearProposals, standaloneTransactionsByCategory]);

  // Total Budget, Actual Finalized Expenditure, Remaining Balance, Pending Proposals
  const totalBudget = Number(
    selectedAy?.budget ?? selectedAy?.annualBudget ?? (selectedAy?.id === activeAcademicYear?.id ? kpis.totalBudget : 0) ?? 0
  );

  const acceptedSettlements = useMemo(
    () => selectedYearSettlements.filter((s) => s.status === 'Accepted'),
    [selectedYearSettlements]
  );

  const totalFinalizedSettlements = useMemo(
    () => acceptedSettlements.reduce((sum, s) => sum + Number(s.actualAmount ?? 0), 0),
    [acceptedSettlements]
  );

  const totalStandaloneSpent = useMemo(
    () => effectiveCats.reduce((sum, c) => sum + (standaloneTransactionsByCategory[c.id] || 0), 0),
    [effectiveCats, standaloneTransactionsByCategory]
  );

  const totalActualExpenditure = totalFinalizedSettlements + totalStandaloneSpent;
  const remainingBalance = totalBudget - totalActualExpenditure;

  const pendingProposals = useMemo(
    () =>
      selectedYearProposals.filter((p) =>
        ['Pending', 'pending', 'Under Review', 'under review'].includes(p.status)
      ),
    [selectedYearProposals]
  );
  const pendingCount = pendingProposals.length;

  const filteredCategorySummaries = useMemo(() => {
    return categorySummaries.filter((cat) => {
      if (categoryHealthFilter === 'Within Budget' && cat.remainingBudget < 0) return false;
      if (categoryHealthFilter === 'Overspent' && cat.remainingBudget >= 0) return false;
      if (categorySearch.trim()) {
        const q = categorySearch.trim().toLowerCase();
        if (!String(cat.name || '').toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [categorySummaries, categorySearch, categoryHealthFilter]);

  return (
    <HodLayout pageTitle="Dashboard">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Page Header with Academic Year Selector */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <Building size={14} style={{ color: 'var(--gold)' }} />
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', letterSpacing: '0.04em' }}>
                {selectedAy ? `HOD PORTAL • ACADEMIC YEAR ${ayLabel}` : 'HOD PORTAL • NO ACADEMIC YEAR CONFIGURED'}
              </span>
            </div>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0, lineHeight: 1.25 }}>
              CSE Department Budget Dashboard
            </h1>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label
              htmlFor="hod-academic-year-select"
              style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}
            >
              Academic Year:
            </label>
            <select
              id="hod-academic-year-select"
              value={selectedAy?.id || ''}
              onChange={(e) => setSelectedAyId(e.target.value)}
              className="cbm-select"
              style={{ height: 36, minWidth: 160, fontSize: 12.5, fontWeight: 600 }}
            >
              {ayOptions.length === 0 ? (
                <option value="">No Academic Years</option>
              ) : (
                ayOptions.map((ay) => {
                  const label = ay.name || ay.academicYear || `${ay.startYear} - ${ay.endYear}`;
                  return (
                    <option key={ay.id} value={ay.id}>
                      {label}{ay.isActive || ay.status === 'ACTIVE' ? ' (Active)' : ''}
                    </option>
                  );
                })
              )}
            </select>
          </div>
        </div>

        {/* 1. BUDGET OVERVIEW */}
        <section className="cbm-section" aria-labelledby="hod-section-budget-overview">
          <div className="cbm-section-header">
            <div>
              <h2 id="hod-section-budget-overview" className="cbm-section-title">
                Budget Overview
              </h2>
              <p className="cbm-section-subtitle">
                Departmental fiscal allocation and finalized expenditure overview
              </p>
            </div>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', backgroundColor: 'var(--gold-subtle)', padding: '2px 8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--gold-border)' }}>
              Fiscal Session {ayLabel}
            </span>
          </div>

          <div className="cbm-metric-strip">
            {/* Card 1: Total Budget */}
            <div className="cbm-metric-item cbm-metric-item-highlight">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Total Budget</span>
                <div className="cbm-metric-icon cbm-metric-icon-gold">
                  <Wallet size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">₹{totalBudget.toLocaleString('en-IN')}</div>
                <div className="cbm-metric-supporting">Academic Year Quota</div>
              </div>
            </div>

            {/* Card 2: Remaining Balance */}
            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Remaining Balance</span>
                <div className="cbm-metric-icon">
                  <CreditCard size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value" style={{ color: remainingBalance < 0 ? 'var(--danger-text)' : undefined }}>
                  {formatCurrency(remainingBalance)}
                </div>
                <div className="cbm-metric-supporting">
                  {remainingBalance < 0 ? 'Category/Budget Deficit' : 'Department Available Surplus'}
                </div>
              </div>
            </div>

            {/* Card 3: Pending Proposals */}
            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Pending Proposals</span>
                <div className="cbm-metric-icon">
                  <Clock size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">{pendingCount} Request{pendingCount === 1 ? '' : 's'}</div>
                <div className="cbm-metric-supporting">Awaiting Evaluation</div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. CATEGORY BUDGET SUMMARY */}
        <section className="cbm-section" aria-labelledby="hod-section-category-summary">
          <div className="cbm-section-header">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Layers size={15} style={{ color: 'var(--primary)' }} />
                <h2 id="hod-section-category-summary" className="cbm-section-title">
                  Category Budget Summary
                </h2>
              </div>
              <p className="cbm-section-subtitle">
                Category budget allocations, finalized settlements, and remaining budgets.
              </p>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 10, marginBottom: 12 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
              <input
                type="text"
                placeholder="Search category..."
                value={categorySearch}
                onChange={(e) => setCategorySearch(e.target.value)}
                className="cbm-input"
                style={{ height: 34, paddingLeft: 32, fontSize: 12.5 }}
              />
            </div>

            <select
              value={categoryHealthFilter}
              onChange={(e) => setCategoryHealthFilter(e.target.value)}
              className="cbm-select"
              style={{ height: 34, fontSize: 12.5 }}
            >
              <option value="All">All Category Statuses</option>
              <option value="Within Budget">Within Budget</option>
              <option value="Overspent">Overspent</option>
            </select>
          </div>

          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th style={{ width: '28%' }}>Category Name</th>
                  <th style={{ width: '20%', textAlign: 'right' }}>Total Category Budget</th>
                  <th style={{ width: '20%', textAlign: 'right' }}>Actual Expenditure</th>
                  <th style={{ width: '20%', textAlign: 'right' }}>Remaining Budget</th>
                  <th style={{ width: '12%', textAlign: 'center' }}>Utilization</th>
                </tr>
              </thead>
              <tbody>
                {filteredCategorySummaries.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)' }}>
                      {categorySummaries.length === 0
                        ? 'No categories configured for the selected academic session.'
                        : 'No categories match your current filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredCategorySummaries.map((cat) => (
                    <tr key={cat.id || cat.name}>
                      <td style={{ fontWeight: 600, color: 'var(--text-heading)' }}>
                        {cat.name}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--text-heading)' }}>
                        ₹{cat.totalBudget.toLocaleString('en-IN')}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: '#0369A1' }}>
                        ₹{cat.actualExpenditure.toLocaleString('en-IN')}
                        {cat.settledCount > 0 && (
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 400 }}>
                            {cat.settledCount} finalized settlement{cat.settledCount > 1 ? 's' : ''}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: cat.remainingBudget >= 0 ? 'var(--success-text)' : 'var(--danger-text)' }}>
                        {formatCurrency(cat.remainingBudget)}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span
                          style={{
                            padding: '2px 6px',
                            borderRadius: 4,
                            fontSize: 11,
                            fontWeight: 700,
                            backgroundColor: cat.remainingBudget >= 0 ? 'var(--success-bg)' : 'var(--danger-bg)',
                            color: cat.remainingBudget >= 0 ? 'var(--success-text)' : 'var(--danger-text)',
                            border: cat.remainingBudget >= 0 ? '1px solid var(--success-border)' : '1px solid var(--danger-border)'
                          }}
                        >
                          {cat.utilizationRate}%
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </HodLayout>
  );
};
