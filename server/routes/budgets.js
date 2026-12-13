import express from 'express';
import { supabaseAdmin } from '../supabaseClient.js';
import { authenticateUser } from '../middleware/auth.js';

const router = express.Router();

const CATEGORY_COLORS = {
  'CSEA Association': '#443CDE',
  'CCC Coding Club': '#635BFF',
  'Lab & Equipment': '#3B82F6',
  'Technical Workshop': '#10B981',
  'Department Maintenance': '#F59E0B',
  'Academic Research': '#8B5CF6'
};

// GET /api/budgets - Get budget info
router.get('/', authenticateUser, async (req, res) => {
  try {
    const db = req.supabase || supabaseAdmin;
    const { data: budgets, error } = await db
      .from('budgets')
      .select('*, departments(name, code)')
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }

    return res.json({ success: true, budgets: budgets || [] });
  } catch (err) {
    console.error('Error fetching budgets:', err);
    return res.status(500).json({ success: false, error: 'Server error retrieving budgets.' });
  }
});

// GET /api/budget-categories - Get categories with allocations
router.get('/categories', authenticateUser, async (req, res) => {
  try {
    const db = req.supabase || supabaseAdmin;
    const { data: categories, error } = await db
      .from('budget_categories')
      .select('*')
      .order('allocated_amount', { ascending: false });

    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }

    return res.json({ success: true, categories: categories || [] });
  } catch (err) {
    console.error('Error fetching categories:', err);
    return res.status(500).json({ success: false, error: 'Server error retrieving budget categories.' });
  }
});

// GET /api/dashboard - Aggregated 100% database-driven dashboard KPIs & analytics
router.get('/dashboard', authenticateUser, async (req, res) => {
  try {
    // Use supabaseAdmin for aggregated department-wide KPIs (no individual proposal rows are returned)
    const db = supabaseAdmin;
    // 1. Fetch active academic year from Supabase
    const { data: activeAy } = await db
      .from('academic_years')
      .select('id, academic_year, budget, is_active, status')
      .or('status.eq.ACTIVE,is_active.eq.true')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const activeAyId = activeAy?.id;
    const totalBudget = Number(activeAy?.budget || 0);

    // 2. Fetch category allocations belonging to the active academic year
    let catQuery = db
      .from('budget_categories')
      .select('*')
      .order('allocated_amount', { ascending: false });

    if (activeAyId) {
      catQuery = catQuery.eq('academic_year_id', activeAyId);
    }

    const { data: categories } = await catQuery;
    const cats = categories || [];

    // 3. Fetch proposals for active academic year to apply budget calculation rules:
    // Available budget = annual budget minus accepted proposals that have not yet been settled,
    // minus finalized settlement expenses. Pending and rejected proposals must not reduce available budget.
    let propQuery = db
      .from('proposals')
      .select('*');

    if (activeAyId) {
      propQuery = propQuery.eq('academic_year_id', activeAyId);
    }

    const { data: proposals } = await propQuery;
    const activeProps = proposals || [];

    // Filter proposals by evaluation status
    const acceptedProps = activeProps.filter(p => ['Accepted', 'accepted', 'Approved', 'approved'].includes(p.status));
    const pendingProps = activeProps.filter(p => ['Pending', 'pending', 'Under Review', 'under review'].includes(p.status));
    const pendingCount = pendingProps.length;
    const pendingTotal = pendingProps.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    // Compute spent per category based on budget calculation rules:
    // Accepted/Approved unsettled proposals use reserved p.amount; settled proposals use p.settlement_amount.
    const catProposalsMap = {};
    acceptedProps.forEach(p => {
      const catId = p.category_id;
      if (!catId) return;
      if (!catProposalsMap[catId]) {
        catProposalsMap[catId] = 0;
      }
      if (p.settlement_status === 'settled' && p.settlement_amount !== null && p.settlement_amount !== undefined) {
        catProposalsMap[catId] += Number(p.settlement_amount || 0);
      } else {
        catProposalsMap[catId] += Number(p.amount ?? 0);
      }
    });

    // 5. Fetch transactions once (used for monthly spending and standalone transaction fallback without double-counting proposals)
    const { data: txns } = await db
      .from('transactions')
      .select('amount, transaction_date, status, proposal_id, category_id')
      .order('transaction_date', { ascending: true });

    const standaloneCatMap = {};
    (txns || []).forEach(t => {
      if (!t.proposal_id && t.category_id && ['approved', 'settled'].includes(String(t.status || '').toLowerCase())) {
        standaloneCatMap[t.category_id] = (standaloneCatMap[t.category_id] || 0) + Number(t.amount || 0);
      }
    });

    // 4. Calculate category breakdown (prefer stored c.spent_amount when recorded, without clamping negative remaining)
    const totalAllocated = cats.reduce((sum, c) => sum + Number(c.allocated_amount || 0), 0);

    const categoryAllocations = cats.map(c => {
      const allocated = Number(c.allocated_amount || 0);
      const propSpent = catProposalsMap[c.id];
      const standaloneSpent = standaloneCatMap[c.id] || 0;
      const fallbackSpent = (propSpent || 0) + standaloneSpent;
      const storedSpent = Number(c.spent_amount || 0);
      const spent = storedSpent !== 0 || (propSpent === undefined && standaloneSpent === 0) ? storedSpent : fallbackSpent;
      const pct = totalBudget > 0 ? Number(((allocated / totalBudget) * 100).toFixed(1)) : 0;
      return {
        id: c.id,
        name: c.name,
        allocated,
        spent,
        remaining: allocated - spent,
        color: CATEGORY_COLORS[c.name] || '#443CDE',
        percentage: pct
      };
    });

    const totalCategorySpent = categoryAllocations.reduce((sum, c) => sum + c.spent, 0);

    // 4b. Settlement workflow summary metrics (graceful if settlements table not yet created)
    let settlementSummary = {
      pendingReviewCount: 0,
      acceptedCount: 0,
      totalActualExpenditure: 0,
      overBudgetCount: 0
    };
    const acceptedSettlementByPropId = new Map();
    try {
      let setQuery = db
        .from('settlements')
        .select('id, proposal_id, status, approved_amount, actual_amount')
        .eq('is_active', true);
      if (activeAyId) {
        setQuery = setQuery.eq('academic_year_id', activeAyId);
      }
      const { data: setRows, error: setErr } = await setQuery;
      if (!setErr && Array.isArray(setRows)) {
        const pendingRows = setRows.filter(s => s.status === 'Pending Admin Review');
        const acceptedRows = setRows.filter(s => s.status === 'Accepted');
        acceptedRows.forEach(s => {
          if (s.proposal_id) {
            acceptedSettlementByPropId.set(s.proposal_id, Number(s.actual_amount || 0));
          }
        });
        settlementSummary = {
          pendingReviewCount: pendingRows.length,
          acceptedCount: acceptedRows.length,
          totalActualExpenditure: acceptedRows.reduce((sum, s) => sum + Number(s.actual_amount || 0), 0),
          overBudgetCount: acceptedRows.filter(s => Number(s.actual_amount || 0) > Number(s.approved_amount || 0)).length
        };
      }
    } catch {
      // Ignore if settlements table not yet created
    }

    const proposalDeductions = acceptedProps.reduce((sum, p) => {
      if (acceptedSettlementByPropId.has(p.id)) {
        return sum + acceptedSettlementByPropId.get(p.id);
      }
      if (p.settlement_status === 'settled' && p.settlement_amount !== null && p.settlement_amount !== undefined) {
        return sum + Number(p.settlement_amount || 0);
      }
      return sum + Number(p.amount ?? 0);
    }, 0);

    const activeCatIds = new Set(cats.map(c => c.id));
    const activeYearStandaloneSpent = Object.entries(standaloneCatMap).reduce(
      (sum, [catId, amt]) => (activeCatIds.size === 0 || activeCatIds.has(catId) ? sum + Number(amt || 0) : sum),
      0
    );

    const totalSpent = Math.max(totalCategorySpent, proposalDeductions + activeYearStandaloneSpent);
    // Do NOT clamp remaining balance to zero — preserve negative remaining when overspent
    const remaining = totalBudget - totalSpent;

    const monthlyMap = {};
    if (txns && txns.length > 0) {
      txns.forEach(t => {
        if (!t.transaction_date) return;
        const d = new Date(t.transaction_date);
        const monthName = d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
        if (!monthlyMap[monthName]) {
          monthlyMap[monthName] = { month: monthName, budget: 0, spending: 0 };
        }
        monthlyMap[monthName].spending += Number(t.amount || 0);
      });
    } else if (acceptedProps.length > 0) {
      acceptedProps.forEach(p => {
        const dt = p.proposal_date || p.program_date;
        if (!dt) return;
        const d = new Date(dt);
        const monthName = d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
        if (!monthlyMap[monthName]) {
          monthlyMap[monthName] = { month: monthName, budget: 0, spending: 0 };
        }
        const effectiveAmount = (p.settlement_status === 'settled' && p.settlement_amount !== null)
          ? Number(p.settlement_amount)
          : Number(p.amount ?? 0);
        monthlyMap[monthName].spending += effectiveAmount;
      });
    }

    const monthlySpending = Object.values(monthlyMap);

    return res.json({
      success: true,
      activeAcademicYear: activeAy ? {
        id: activeAy.id,
        academicYear: activeAy.academic_year,
        budget: totalBudget,
        status: activeAy.status,
        isActive: Boolean(activeAy.is_active || activeAy.status === 'ACTIVE')
      } : null,
      kpis: {
        totalBudget,
        allocated: totalAllocated,
        spent: totalSpent,
        remaining,
        pendingCount,
        pendingTotal,
        ...settlementSummary
      },
      categories: cats,
      categoryAllocations,
      monthlySpending
    });
  } catch (err) {
    console.error('Error generating dashboard data:', err);
    return res.status(500).json({ success: false, error: 'Server error generating dashboard data.' });
  }
});

export default router;
