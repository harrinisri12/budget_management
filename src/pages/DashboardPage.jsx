import React from 'react';
import { useNavigate } from 'react-router-dom';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { TransactionTable } from '../components/dashboard/TransactionTable';
import { useBudget } from '../context/BudgetContext';
import {
  Wallet,
  Clock,
  CreditCard,
  Building,
  Activity,
  Layers,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight
} from 'lucide-react';

const formatCurrency = (val) => {
  const num = Number(val || 0);
  return num < 0
    ? `-₹${Math.abs(num).toLocaleString('en-IN')}`
    : `₹${num.toLocaleString('en-IN')}`;
};

export const DashboardPage = () => {
  const navigate = useNavigate();
  const { kpis, proposals, settlements, transactions, activeAcademicYear, categories } = useBudget();

  // 1. TOTAL BUDGET: Active academic year real database budget
  const totalBudget = Number(activeAcademicYear?.budget ?? activeAcademicYear?.annualBudget ?? kpis.totalBudget ?? 0);

  const activeAyCategories = (categories || []).filter(c => !activeAcademicYear || c.academic_year_id === activeAcademicYear.id || c.academicYearId === activeAcademicYear.id);

  // 3. REMAINING BALANCE: Available budget = annual budget minus accepted proposals that have not yet been settled,
  // minus finalized settlement expenses. Pending and rejected proposals must not reduce available budget.
  const activeYearProposals = (proposals || []).filter(
    (p) => !activeAcademicYear || p.academicYearId === activeAcademicYear.id || p.academicYear === activeAcademicYear.academicYear || p.academicYear === activeAcademicYear.name
  );

  const acceptedProposals = activeYearProposals.filter(
    (p) => ['Accepted', 'accepted', 'Approved', 'approved'].includes(p.status)
  );

  const proposalDeductions = acceptedProposals.reduce((sum, p) => {
    if (p.settlementWorkflowStatus === 'Accepted' || p.settlementStatus === 'settled' || p.settlement_status === 'settled') {
      return sum + Number(p.settlementActualAmount ?? p.settlementAmount ?? p.settlement_amount ?? 0);
    }
    return sum + Number(p.approvedAmount ?? p.approved_amount ?? p.amount ?? 0);
  }, 0);

  const effectiveCats = activeAyCategories.length > 0 ? activeAyCategories : (activeAcademicYear?.categories || categories || []);

  const standaloneTransactionsByCategory = (transactions || []).reduce((acc, t) => {
    const isApprovedOrSettled = ['approved', 'settled'].includes(String(t.status || '').toLowerCase());
    if (!t.proposalId && t.categoryId && isApprovedOrSettled) {
      acc[t.categoryId] = (acc[t.categoryId] || 0) + Number(t.amount || 0);
    }
    return acc;
  }, {});

  const activeYearStandaloneSpent = effectiveCats.reduce(
    (sum, c) => sum + (standaloneTransactionsByCategory[c.id] || 0),
    0
  );

  const recordedCategorySpent = effectiveCats.reduce(
    (sum, c) => sum + Number(c.spent_amount || c.spentAmount || c.spent || 0),
    0
  );

  const totalEffectiveSpent = Math.max(recordedCategorySpent, proposalDeductions + activeYearStandaloneSpent);
  const remainingBalance = totalBudget - totalEffectiveSpent;

  // Settlement overview metrics (do not count Pending Admin Review as actual expenditure)
  const activeYearSettlements = (settlements || []).filter(
    (s) => !activeAcademicYear || !s.academicYearId || s.academicYearId === activeAcademicYear.id
  );
  const pendingSettlementReviews = activeYearSettlements.filter(
    (s) => s.status === 'Pending Admin Review'
  );
  const acceptedSettlements = activeYearSettlements.filter(
    (s) => s.status === 'Accepted'
  );
  const totalActualSettlementExpenditure = acceptedSettlements.reduce(
    (sum, s) => sum + Number(s.actualAmount ?? 0),
    0
  );
  const overBudgetSettlementsCount = acceptedSettlements.filter(
    (s) => Number(s.actualAmount ?? 0) > Number(s.approvedAmount ?? 0)
  ).length;

  // 4. PENDING PROPOSALS: Count and sum of proposals awaiting evaluation
  const pendingProposals = activeYearProposals.filter(
    (p) => ['Pending', 'pending', 'Under Review', 'under review'].includes(p.status)
  );
  const pendingCount = pendingProposals.length;
  const pendingTotal = pendingProposals.reduce(
    (sum, p) => sum + (Number(p.amount) || 0),
    0
  );

  const ayLabel = activeAcademicYear
    ? (activeAcademicYear.name || activeAcademicYear.academicYear || `${activeAcademicYear.startYear} - ${activeAcademicYear.endYear}`)
    : 'No Active Academic Year';

  // 5. CATEGORY BUDGET SUMMARY:
  // Remaining Budget = Total Category Budget - Reserved Amount - Actual Expenditure
  // Reserved amount includes accepted proposals awaiting settlement
  // Actual expenditure includes finalized settlements + standalone category transactions (proposal_id IS NULL)
  // A settled proposal is NOT counted in both amounts, and proposal-linked transactions are NOT double-counted
  // Pending and rejected proposals do NOT reduce remaining budget
  const categorySummaries = effectiveCats.map((c) => {
    const totalCategoryBudget = Number(c.allocated_amount || c.allocatedAmount || c.budget || 0);

    const catProposals = activeYearProposals.filter((p) =>
      p.categoryId === c.id ||
      (p.category && c.name && p.category.trim().toLowerCase() === c.name.trim().toLowerCase())
    );

    const acceptedAwaitingSettlement = catProposals.filter((p) => {
      const normStatus = (p.status || '').toLowerCase();
      const isAccepted = normStatus === 'accepted' || normStatus === 'approved';
      const isSettled = p.settlementWorkflowStatus === 'Accepted' || (p.settlementStatus || '').toLowerCase() === 'settled';
      return isAccepted && !isSettled;
    });

    const reservedAmount = acceptedAwaitingSettlement.reduce(
      (sum, p) => sum + Number(p.approvedAmount ?? p.amount ?? 0),
      0
    );

    const settledProposals = catProposals.filter((p) => {
      return p.settlementWorkflowStatus === 'Accepted' || (p.settlementStatus || '').toLowerCase() === 'settled';
    });

    const proposalActualExpenditure = settledProposals.reduce(
      (sum, p) => sum + Number(p.settlementActualAmount ?? p.settlementAmount ?? p.amount ?? 0),
      0
    );
    const standaloneExpenditure = standaloneTransactionsByCategory[c.id] || 0;
    const actualExpenditure = proposalActualExpenditure + standaloneExpenditure;

    const remainingBudget = totalCategoryBudget - reservedAmount - actualExpenditure;
    const totalCommitted = reservedAmount + actualExpenditure;
    const utilizationRate = totalCategoryBudget > 0
      ? Math.min(100, Math.round((totalCommitted / totalCategoryBudget) * 100))
      : 0;

    return {
      id: c.id,
      name: c.name,
      totalBudget: totalCategoryBudget,
      reservedAmount,
      reservedCount: acceptedAwaitingSettlement.length,
      actualExpenditure,
      settledCount: settledProposals.length,
      remainingBudget,
      utilizationRate
    };
  });



  return (
    <DashboardLayout pageTitle="Dashboard">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Page Top Title Area with Download Excel Button */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <Building size={14} style={{ color: 'var(--gold)' }} />
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', letterSpacing: '0.04em' }}>
                {activeAcademicYear ? `ADMINISTRATIVE PORTAL • ACADEMIC YEAR ${ayLabel}` : 'ADMINISTRATIVE PORTAL • NO ACTIVE ACADEMIC YEAR CONFIGURED'}
              </span>
            </div>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0, lineHeight: 1.25 }}>
              CSE Department Budget Dashboard
            </h1>
          </div>
        </div>

        {/* 1. SECTION: BUDGET & FINANCIAL OVERVIEW */}
        <section className="cbm-section" aria-labelledby="section-budget-overview">
          <div className="cbm-section-header">
            <div>
              <h2 id="section-budget-overview" className="cbm-section-title">
                Budget Overview
              </h2>
              <p className="cbm-section-subtitle">
                Departmental fiscal allocation and current disbursement status
              </p>
            </div>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', backgroundColor: 'var(--gold-subtle)', padding: '2px 8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--gold-border)' }}>
              Fiscal Session {ayLabel}
            </span>
          </div>

          {/* Unified Horizontal Metric Strip */}
          <div className="cbm-metric-strip">
            {/* Metric 1: Total Budget */}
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

            {/* Metric 3: Remaining Balance */}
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

            {/* Metric 4: Pending Proposals */}
            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Pending Proposals</span>
                <div className="cbm-metric-icon">
                  <Clock size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">{pendingCount} Request{pendingCount === 1 ? '' : 's'}</div>
                <div className="cbm-metric-supporting">
                  {pendingTotal > 0 ? `₹${pendingTotal.toLocaleString('en-IN')} awaiting review` : 'All evaluated'}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 1b. SETTLEMENT WORKFLOW OVERVIEW */}
        <section className="cbm-section" aria-labelledby="section-settlement-overview">
          <div className="cbm-section-header">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Receipt size={15} style={{ color: 'var(--primary)' }} />
                <h2 id="section-settlement-overview" className="cbm-section-title">
                  Settlement Review Overview
                </h2>
              </div>
              <p className="cbm-section-subtitle">
                Faculty post-event expenditure submissions awaiting verification and accepted settlements
              </p>
            </div>
            <button
              onClick={() => navigate('/settlements')}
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
                gap: 4
              }}
            >
              <span>Open Settlements</span>
              <ArrowUpRight size={12} style={{ color: 'var(--gold)' }} />
            </button>
          </div>

          <div className="cbm-metric-strip">
            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Pending Settlement Reviews</span>
                <div className="cbm-metric-icon">
                  <Clock size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">{pendingSettlementReviews.length}</div>
                <div className="cbm-metric-supporting">Awaiting admin review</div>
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
                <div className="cbm-metric-value">{acceptedSettlements.length}</div>
                <div className="cbm-metric-supporting">Verified &amp; settled</div>
              </div>
            </div>

            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Total Actual Expenditure</span>
                <div className="cbm-metric-icon">
                  <CreditCard size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value">{formatCurrency(totalActualSettlementExpenditure)}</div>
                <div className="cbm-metric-supporting">From accepted settlements only</div>
              </div>
            </div>

            <div className="cbm-metric-item">
              <div className="cbm-metric-header">
                <span className="cbm-metric-label">Over-Budget Settlements</span>
                <div className="cbm-metric-icon">
                  <AlertTriangle size={15} />
                </div>
              </div>
              <div>
                <div className="cbm-metric-value" style={{ color: overBudgetSettlementsCount > 0 ? '#92400E' : undefined }}>
                  {overBudgetSettlementsCount}
                </div>
                <div className="cbm-metric-supporting">Actual exceeds approved amount</div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. ADMIN CATEGORY BUDGET SUMMARY */}
        <section className="cbm-section" aria-labelledby="section-category-summary">
          <div className="cbm-section-header">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Layers size={15} style={{ color: 'var(--primary)' }} />
                <h2 id="section-category-summary" className="cbm-section-title">
                  Admin Category Budget Summary
                </h2>
              </div>
              <p className="cbm-section-subtitle">
                Category budget allocations, reserved amounts for accepted proposals, finalized settlements, and remaining budgets.
              </p>
            </div>
          </div>

          <div className="cbm-table-container">
            <table className="cbm-table">
              <thead>
                <tr>
                  <th>Category Name</th>
                  <th style={{ textAlign: 'right' }}>Total Category Budget</th>
                  <th style={{ textAlign: 'right' }}>Reserved Amount</th>
                  <th style={{ textAlign: 'right' }}>Actual Expenditure</th>
                  <th style={{ textAlign: 'right' }}>Remaining Budget</th>
                  <th style={{ textAlign: 'center' }}>Utilization</th>
                </tr>
              </thead>
              <tbody>
                {categorySummaries.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)' }}>
                      No categories configured for the active academic session.
                    </td>
                  </tr>
                ) : (
                  categorySummaries.map((cat) => (
                    <tr key={cat.id || cat.name}>
                      <td style={{ fontWeight: 600, color: 'var(--text-heading)' }}>
                        {cat.name}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--text-heading)' }}>
                        ₹{cat.totalBudget.toLocaleString('en-IN')}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--gold-text)' }}>
                        ₹{cat.reservedAmount.toLocaleString('en-IN')}
                        {cat.reservedCount > 0 && (
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 400 }}>
                            {cat.reservedCount} accepted proposal{cat.reservedCount > 1 ? 's' : ''} awaiting settlement
                          </div>
                        )}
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

        {/* 3. RECENT DEPARTMENT ACTIVITY & TRANSACTIONS */}
        <section className="cbm-section" aria-labelledby="section-recent-activity">
          <div className="cbm-section-header">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Activity size={15} style={{ color: 'var(--gold)' }} />
                <h2 id="section-recent-activity" className="cbm-section-title">
                  Recent Department Activity
                </h2>
              </div>
            </div>
          </div>
          <TransactionTable />
        </section>
      </div>
    </DashboardLayout>
  );
};
