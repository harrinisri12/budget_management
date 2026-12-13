import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { api } from '../lib/api';
import { useAuth } from './AuthContext';
import { BudgetContext } from './BudgetContext';

const CATEGORY_COLORS = {
  'CSEA Association': '#C5A059',
  'CCC Coding Club': '#121212',
  'Lab & Equipment': '#52525B',
  'Technical Workshop': '#3F3F46',
  'Department Maintenance': '#71717A',
  'Academic Research': '#9E7A32'
};

export const BudgetProvider = ({ children }) => {
  const { isAuthenticated, user, loading: authLoading } = useAuth();
  const userId = user?.id;
  const userRole = user?.role;

  const [facultyList, setFacultyList] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [activeAcademicYear, setActiveAcademicYear] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [proposals, setProposals] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [eligibleSettlementProposals, setEligibleSettlementProposals] = useState(null);
  const [categories, setCategories] = useState([]);
  const [categoryAllocations, setCategoryAllocations] = useState([]);
  const [monthlySpending, setMonthlySpending] = useState([]);
  const [kpis, setKpis] = useState({
    totalBudget: 0,
    allocated: 0,
    spent: 0,
    remaining: 0
  });

  const [dataLoading, setDataLoading] = useState(true);
  const loading = authLoading || (isAuthenticated ? dataLoading : false);
  const [toast, setToast] = useState(null);
  const [notifications, setNotifications] = useState([]);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  }, []);

  // 1. Fetch Academic Years from Database / API
  const refreshAcademicYears = useCallback(async () => {
    try {
      try {
        const res = await api.get('/api/academic-years');
        if (res?.success && res.academicYears) {
          const formatted = res.academicYears.map(ay => {
            const sYear = ay.startYear || ay.start_year || (ay.name ? parseInt(ay.name.split('-')[0]) : 2026);
            const eYear = ay.endYear || ay.end_year || sYear + 1;
            const normName = ay.name || `${sYear} - ${eYear}`;
            const sDate = ay.startDate || ay.start_date || `${sYear}-06-01`;
            const eDate = ay.endDate || ay.end_date || `${eYear}-05-31`;
            const isAct = ay.status === 'ACTIVE' || ay.status === 'Active' || Boolean(ay.isActive || ay.is_active);

            return {
              id: ay.id,
              startYear: sYear,
              endYear: eYear,
              startDate: sDate,
              endDate: eDate,
              name: normName,
              academicYear: ay.academicYear || ay.academic_year || `${sYear}-${eYear}`,
              status: isAct ? 'ACTIVE' : (ay.status || 'DRAFT'),
              isActive: isAct,
              annualBudget: Number(ay.budget !== undefined ? ay.budget : (ay.annualBudget || 0)),
              budget: Number(ay.budget !== undefined ? ay.budget : (ay.annualBudget || 0)),
              categoriesCount: ay.categoriesCount !== undefined ? ay.categoriesCount : (ay.categories?.length || 0),
              categories: ay.categories || [],
              createdAt: ay.createdAt || ay.created_at,
              updatedAt: ay.updatedAt || ay.updated_at
            };
          });

          setAcademicYears(formatted);
          const active = formatted.find(ay => ay.isActive);
          if (active) setActiveAcademicYear(active);
          return formatted;
        }
      } catch (apiErr) {
        console.warn('API fetch academic years notice, trying direct Supabase query:', apiErr.message);
      }

      // Direct Supabase query
      const { data, error } = await supabase
        .from('academic_years')
        .select('*, budget_categories(id, name, allocated_amount, spent_amount, subcategories(id, name))')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching academic years from Supabase:', error.message);
        return [];
      }

      const formatted = (data || []).map(ay => {
        const rawAy = ay.academic_year || ay.name || '';
        const match = String(rawAy).match(/(\d{4})/);
        const sYear = match ? parseInt(match[1], 10) : (ay.start_year || 2026);
        const eYear = sYear + 1;
        const normName = `${sYear} - ${eYear}`;
        const sDate = ay.start_date || `${sYear}-06-01`;
        const eDate = ay.end_date || `${eYear}-05-31`;
        const isAct = ay.status === 'ACTIVE' || ay.status === 'Active' || Boolean(ay.is_active);
        const finalBudget = Number(ay.budget !== undefined ? ay.budget : (ay.annual_budget || 0));

        const cats = (ay.budget_categories || []).map(c => ({
          id: c.id,
          name: c.name,
          description: '',
          budget: Number(c.allocated_amount || 0),
          allocated_amount: Number(c.allocated_amount || 0),
          spent_amount: Number(c.spent_amount || 0),
          subcategories: (c.subcategories || []).map(s => ({
            id: s.id,
            name: s.name,
            categoryId: s.category_id || c.id
          }))
        }));

        return {
          id: ay.id,
          startYear: sYear,
          endYear: eYear,
          startDate: sDate,
          endDate: eDate,
          name: normName,
          academicYear: ay.academic_year || `${sYear}-${eYear}`,
          status: isAct ? 'ACTIVE' : (ay.status || 'DRAFT'),
          isActive: isAct,
          annualBudget: finalBudget,
          budget: finalBudget,
          categoriesCount: cats.length,
          categories: cats,
          createdAt: ay.created_at,
          updatedAt: ay.updated_at
        };
      });

      setAcademicYears(formatted);
      const active = formatted.find(ay => ay.isActive);
      if (active) setActiveAcademicYear(active);
      return formatted;
    } catch (err) {
      console.error('Refresh academic years error:', err);
      return [];
    }
  }, []);

  // 1b. Fetch Active Academic Year Configuration with Categories and Subcategories
  const fetchActiveAcademicYearConfig = useCallback(async () => {
    try {
      try {
        const res = await api.get('/api/academic-years/active');
        if (res?.success && res.academicYear) {
          const ay = res.academicYear;
          const match = String(ay.academicYear || ay.name || '').match(/(\d{4})/);
          const sYear = match ? parseInt(match[1], 10) : (ay.startYear || 2026);
          const eYear = sYear + 1;
          const formatted = {
            ...ay,
            startDate: ay.startDate || `${sYear}-06-01`,
            endDate: ay.endDate || `${eYear}-05-31`,
            isActive: true,
            status: 'ACTIVE'
          };
          setActiveAcademicYear(formatted);
          return formatted;
        }
      } catch (apiErr) {
        console.warn('API active year notice, trying direct Supabase query:', apiErr.message);
      }

      // Direct Supabase query
      const { data: dbActive, error: dbErr } = await supabase
        .from('academic_years')
        .select('*')
        .or('status.eq.ACTIVE,is_active.eq.true')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (dbErr || !dbActive) return null;

      const { data: cats } = await supabase
        .from('budget_categories')
        .select('*, subcategories(id, name)')
        .eq('academic_year_id', dbActive.id)
        .order('allocated_amount', { ascending: false });

      const match = String(dbActive.academic_year || dbActive.name || '').match(/(\d{4})/);
      const sYear = match ? parseInt(match[1], 10) : (dbActive.start_year || 2026);
      const eYear = sYear + 1;
      const finalBudget = Number(dbActive.budget !== undefined ? dbActive.budget : (dbActive.annual_budget || 0));

      const formatted = {
        id: dbActive.id,
        name: `${sYear} - ${eYear}`,
        academicYear: dbActive.academic_year || `${sYear}-${eYear}`,
        startDate: dbActive.start_date || `${sYear}-06-01`,
        endDate: dbActive.end_date || `${eYear}-05-31`,
        annualBudget: finalBudget,
        budget: finalBudget,
        status: 'ACTIVE',
        isActive: true,
        categories: (cats || []).map(c => ({
          id: c.id,
          name: c.name,
          description: '',
          budget: Number(c.allocated_amount || 0),
          allocated_amount: Number(c.allocated_amount || 0),
          spent_amount: Number(c.spent_amount || 0),
          subcategories: (c.subcategories || []).map(s => ({
            id: s.id,
            name: typeof s === 'string' ? s : s.name,
            categoryId: s.category_id || c.id
          }))
        }))
      };

      setActiveAcademicYear(formatted);
      return formatted;
    } catch (err) {
      console.error('Fetch active academic year config error:', err);
      return null;
    }
  }, []);

  // 1c. Fetch Academic Year Details by ID
  const fetchAcademicYearDetails = useCallback(async (id) => {
    try {
      const res = await api.get(`/api/academic-years/${id}`);
      if (res?.success && res.academicYear) {
        return res.academicYear;
      }
      return null;
    } catch (err) {
      console.warn('Fetch academic year details notice:', err.message);
      return null;
    }
  }, []);

  // 2. Fetch Directory Users from Database / API
  const refreshFaculty = useCallback(async () => {
    try {
      try {
        const res = await api.get('/api/faculty');
        if (res?.success && res.faculty) {
          setFacultyList(res.faculty);
          return res.faculty;
        }
      } catch (apiErr) {
        console.warn('API fetch faculty notice, trying direct Supabase query:', apiErr.message);
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('*, departments(name, code)')
        .in('role', ['faculty', 'hod', 'admin'])
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching faculty from Supabase:', error.message);
        return [];
      }

      const formatted = (data || []).map(f => {
        let displayRole = 'Faculty';
        if (f.role === 'hod') displayRole = 'HOD';
        if (f.role === 'admin') displayRole = 'Admin (Budget Coordinator)';

        return {
          id: f.id,
          name: f.name,
          email: f.email,
          role: f.role || 'faculty',
          displayRole,
          department: f.departments?.name || 'Computer Science and Engineering (CSE)',
          designation: f.designation || (f.role === 'hod' ? 'HOD' : f.role === 'admin' ? 'Budget Coordinator' : 'Assistant Professor'),
          employeeId: f.employee_id || '',
          phone: f.phone || '',
          status: f.status || 'Active',
          joinedDate: f.created_at ? new Date(f.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : ''
        };
      });

      setFacultyList(formatted);
      return formatted;
    } catch (err) {
      console.error('Refresh faculty error:', err);
      return [];
    }
  }, []);

  // 3. Fetch Proposals from Database / API
  const refreshProposals = useCallback(async () => {
    try {
      try {
        const res = await api.get('/api/proposals');
        if (res?.success && res.proposals) {
          setProposals(res.proposals);
          return res.proposals;
        }
      } catch (apiErr) {
        console.warn('API fetch proposals notice, trying direct Supabase query:', apiErr.message);
      }

      let query = supabase
        .from('proposals')
        .select('*, profiles:faculty_id(id, name, email), budget_categories:category_id(id, name), academic_years:academic_year_id(id, academic_year, budget)')
        .order('created_at', { ascending: false });

      if (userId && userRole !== 'admin' && userRole !== 'hod') {
        query = query.eq('faculty_id', userId);
      }

      const { data, error } = await query;
      if (error) {
        console.error('Error fetching proposals from Supabase:', error.message);
        return [];
      }

      // Filter out rejected proposals that have exceeded the 24-hour retention period
      const cutoffTime = Date.now() - 24 * 60 * 60 * 1000;
      const activeData = (data || []).filter(p => {
        const isRejected = (p.status || '').toLowerCase() === 'rejected';
        if (isRejected && p.rejected_at) {
          const t = new Date(p.rejected_at).getTime();
          if (!isNaN(t) && t <= cutoffTime) return false;
        }
        return true;
      });

      const formatted = activeData.map(p => ({
        id: p.id,
        dbId: p.id,
        proposalNumber: p.proposal_number || p.id,
        proposalId: p.proposal_number || p.id,
        academicYearId: p.academic_year_id,
        academicYear: p.academic_years?.academic_year || p.academic_years?.name || p.academic_year || '',
        proposalDate: p.proposal_date ? new Date(p.proposal_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '',
        facultyName: p.profiles?.name || 'Faculty Member',
        facultyEmail: p.profiles?.email || '',
        facultyId: p.faculty_id,
        category: p.category || p.budget_categories?.name || '',
        categoryId: p.category_id,
        subCategory: p.sub_category || '',
        subcategoryId: p.subcategory_id,
        title: p.title,
        programDate: p.program_date ? new Date(p.program_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '',
        guestDetails: p.guest_details || '',
        eventDetails: (p.event_details && typeof p.event_details === 'object') ? p.event_details : {},
        amount: Number(p.amount || 0),
        status: p.status,
        adminRemarks: p.admin_remarks || '',
        acceptedAt: p.accepted_at || null,
        acceptedBy: p.accepted_by || null,
        rejectedAt: p.rejected_at || p.rejection_timestamp || null,
        rejectedBy: p.rejected_by || null,
        approvedAmount: ['Accepted', 'accepted', 'Approved', 'approved'].includes(p.status) ? Number(p.amount || 0) : null,
        settlementAmount: p.settlement_amount !== null && p.settlement_amount !== undefined ? Number(p.settlement_amount) : null,
        settlementStatus: p.settlement_status || (p.settlement_amount !== null && p.settlement_amount !== undefined ? 'settled' : 'pending'),
        settledAt: p.settled_at || null,
        reservationStatus: p.reservation_status || null,
        reservationReconciledAt: p.reservation_reconciled_at || null,
        reservationReconciliationNote: p.reservation_reconciliation_note || '',
        cancellationStatus: p.cancellation_status || 'None',
        cancellationReason: p.cancellation_reason || '',
        cancellationRequestedAt: p.cancellation_requested_at || null,
        cancellationRequestedBy: p.cancellation_requested_by || null,
        cancellationReviewedBy: p.cancellation_reviewed_by || null,
        cancellationReviewedAt: p.cancellation_reviewed_at || null,
        cancellationAdminRemarks: p.cancellation_admin_remarks || '',
        cancelledAt: p.cancelled_at || null
      }));

      setProposals(formatted);
      return formatted;
    } catch (err) {
      console.error('Refresh proposals error:', err);
      return [];
    }
  }, [userId, userRole]);

  // 3b. Fetch Notifications from Database / API
  const refreshNotifications = useCallback(async () => {
    try {
      try {
        const res = await api.get('/api/notifications');
        if (res?.success && Array.isArray(res.notifications)) {
          setNotifications(res.notifications);
          return res.notifications;
        }
      } catch (apiErr) {
        console.warn('API fetch notifications notice, trying direct Supabase query:', apiErr.message);
      }

      if (!userId) return [];
      let query = supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(25);

      if (userRole === 'admin' || userRole === 'hod') {
        query = query.or(`recipient_id.eq.${userId},recipient_role.eq.admin`);
      } else {
        query = query.eq('recipient_id', userId);
      }

      const { data, error } = await query;
      if (error) return [];
      const formatted = (data || []).map((n) => ({
        id: n.id,
        recipientId: n.recipient_id,
        recipientRole: n.recipient_role,
        type: n.type,
        title: n.title,
        message: n.message,
        proposalId: n.proposal_id,
        actorId: n.actor_id,
        isRead: Boolean(n.is_read),
        readAt: n.read_at,
        createdAt: n.created_at
      }));
      setNotifications(formatted);
      return formatted;
    } catch {
      return [];
    }
  }, [userId, userRole]);

  const markNotificationRead = useCallback(async (notificationId) => {
    if (!notificationId) return;
    setNotifications((prev) => prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n)));
    try {
      await api.patch(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {});
    } catch {
      try {
        await supabase
          .from('notifications')
          .update({ is_read: true, read_at: new Date().toISOString() })
          .eq('id', notificationId);
      } catch {
        // ignore
      }
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await api.patch('/api/notifications/read-all', {});
    } catch {
      // ignore
    }
  }, []);

  // 4. Fetch Transactions from Database / API
  const refreshTransactions = useCallback(async () => {
    try {
      try {
        const res = await api.get('/api/transactions');
        if (res?.success && res.transactions) {
          setTransactions(res.transactions);
          return res.transactions;
        }
      } catch (apiErr) {
        console.warn('API fetch transactions notice, trying direct Supabase query:', apiErr.message);
      }

      const { data, error } = await supabase
        .from('transactions')
        .select('*, budget_categories(name), profiles:requested_by(name, email), departments(code, name)')
        .order('transaction_date', { ascending: false });

      if (error) {
        console.error('Error fetching transactions from Supabase:', error.message);
        return [];
      }

      const formatted = (data || []).map(t => ({
        id: t.transaction_number || t.id,
        dbId: t.id,
        date: t.transaction_date ? new Date(t.transaction_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '',
        department: t.departments?.code || 'CSE',
        category: t.budget_categories?.name || 'General Activity',
        categoryId: t.category_id,
        proposalId: t.proposal_id || null,
        settlementId: t.settlement_id || null,
        amount: Number(t.amount || 0),
        status: t.status,
        description: t.description,
        requestedBy: t.profiles?.name || 'CSE Faculty',
        requestedEmail: t.profiles?.email || '',
        vendor: t.vendor || 'Kongu Procurement'
      }));

      setTransactions(formatted);
      return formatted;
    } catch (err) {
      console.error('Refresh transactions error:', err);
      return [];
    }
  }, []);

  // 5. Fetch Budget & Dashboard Analytics from Database
  const refreshBudget = useCallback(async () => {
    try {
      try {
        const res = await api.get('/api/budgets/dashboard');
        if (res?.success) {
          if (res.kpis) setKpis(res.kpis);
          if (res.categories) setCategories(res.categories);
          if (res.categoryAllocations) setCategoryAllocations(res.categoryAllocations);
          if (res.monthlySpending) setMonthlySpending(res.monthlySpending);
          return;
        }
      } catch (apiErr) {
        console.warn('API dashboard notice, calculating directly from Supabase:', apiErr.message);
      }

      const { data: activeAy } = await supabase
        .from('academic_years')
        .select('*')
        .or('status.eq.ACTIVE,is_active.eq.true')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const activeAyId = activeAy?.id;
      const totalBudget = Number(activeAy?.budget || 0);

      let catQuery = supabase
        .from('budget_categories')
        .select('*')
        .order('allocated_amount', { ascending: false });

      if (activeAyId) {
        catQuery = catQuery.eq('academic_year_id', activeAyId);
      }

      const { data: catData } = await catQuery;
      const cats = catData || [];
      const totalAllocated = cats.reduce((sum, c) => sum + Number(c.allocated_amount || 0), 0);
      const totalSpent = cats.reduce((sum, c) => sum + Number(c.spent_amount || 0), 0);
      // Do not clamp remaining balance to zero — preserve negative remaining when overspent
      const remaining = totalBudget - totalSpent;

      setKpis({
        totalBudget,
        allocated: totalAllocated,
        spent: totalSpent,
        remaining
      });

      const formattedAllocations = cats.map(c => ({
        id: c.id,
        name: c.name,
        allocated: Number(c.allocated_amount || 0),
        spent: Number(c.spent_amount || 0),
        remaining: Number(c.allocated_amount || 0) - Number(c.spent_amount || 0),
        color: CATEGORY_COLORS[c.name] || '#C5A059',
        percentage: totalBudget > 0 ? Number(((Number(c.allocated_amount || 0) / totalBudget) * 100).toFixed(1)) : 0
      }));

      setCategoryAllocations(formattedAllocations);
      setCategories(cats);
    } catch (err) {
      console.error('Refresh budget error:', err);
    }
  }, []);

  // 5b. Fetch Settlements (Admin fetches all; Faculty fetches own + eligible proposals)
  const refreshSettlements = useCallback(async () => {
    try {
      if (!userId) return [];

      if (userRole === 'admin' || userRole === 'hod') {
        const res = await api.get('/api/settlements');
        if (res?.success && Array.isArray(res.settlements)) {
          setSettlements(res.settlements);
          setEligibleSettlementProposals([]);
          return res.settlements;
        }
      } else {
        const [myRes, eligRes] = await Promise.allSettled([
          api.get('/api/settlements/my'),
          api.get('/api/settlements/eligible')
        ]);
        const mySettlements = myRes.status === 'fulfilled' && myRes.value?.success ? (myRes.value.settlements || []) : [];
        setSettlements(mySettlements);
        if (eligRes.status === 'fulfilled' && eligRes.value?.success) {
          setEligibleSettlementProposals(eligRes.value.proposals || []);
        }
        return mySettlements;
      }
      return [];
    } catch (err) {
      console.warn('Refresh settlements notice:', err.message);
      return [];
    }
  }, [userId, userRole]);

  // Initial load
  useEffect(() => {
    if (authLoading || !isAuthenticated) return;

    let isMounted = true;
    const loadData = async () => {
      try {
        await Promise.allSettled([
          refreshAcademicYears(),
          refreshFaculty(),
          refreshProposals(),
          refreshTransactions(),
          refreshBudget(),
          refreshSettlements(),
          refreshNotifications(),
          fetchActiveAcademicYearConfig()
        ]);
      } catch (err) {
        console.error('Initial data load error:', err);
      } finally {
        if (isMounted) {
          setDataLoading(false);
        }
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, [
    isAuthenticated,
    authLoading,
    refreshAcademicYears,
    refreshFaculty,
    refreshProposals,
    refreshTransactions,
    refreshBudget,
    refreshSettlements,
    refreshNotifications,
    fetchActiveAcademicYearConfig
  ]);

  // Admin: Create Full Academic Year Configuration
  const createFullAcademicYear = async (payload) => {
    try {
      const sYear = parseInt(payload.startYear) || 2026;
      const eYear = sYear + 1;
      const cleanName = `${sYear} - ${eYear}`;
      const cleanAy = `${sYear}-${eYear}`;
      const totalBudget = Number(payload.budget !== undefined ? payload.budget : (payload.annualBudget || 0));

      const apiPayload = {
        ...payload,
        startYear: sYear,
        endYear: eYear,
        name: cleanName,
        academicYear: cleanAy,
        budget: totalBudget,
        annualBudget: totalBudget
      };

      const res = await api.post('/api/academic-years', apiPayload);

      if (res?.success && res.academicYear) {
        showToast(res.message || `Academic Year "${cleanName}" created successfully!`, 'success');
        await refreshAcademicYears();
        await fetchActiveAcademicYearConfig();
        return { success: true, academicYear: res.academicYear };
      }

      const errMsg = res?.error || 'Failed to create academic year.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    } catch (err) {
      console.error('Error creating academic year:', err);
      const errMsg = err.message || 'Error communicating with server to create academic year.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    }
  };

  const addAcademicYear = async (newYearData) => {
    return createFullAcademicYear(newYearData);
  };

  // Admin: Update Academic Year
  const updateAcademicYear = async (id, updateData) => {
    try {
      const sYear = updateData.startYear ? parseInt(updateData.startYear) : undefined;
      const eYear = sYear ? sYear + 1 : (updateData.endYear ? parseInt(updateData.endYear) : undefined);
      const totalBudget = updateData.budget !== undefined ? Number(updateData.budget) : (updateData.annualBudget !== undefined ? Number(updateData.annualBudget) : undefined);

      const res = await api.patch(`/api/academic-years/${id}`, {
        ...updateData,
        startYear: sYear,
        endYear: eYear,
        budget: totalBudget,
        annualBudget: totalBudget
      });

      if (res?.success) {
        showToast(res.message || 'Academic Year updated successfully.', 'success');
        await refreshAcademicYears();
        await fetchActiveAcademicYearConfig();
        return { success: true };
      }

      const errMsg = res?.error || 'Failed to update academic year.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    } catch (err) {
      console.error('Error updating academic year:', err);
      const errMsg = err.message || 'Error updating academic year.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    }
  };

  // Admin: Change Academic Year Status
  const updateAcademicYearStatus = async (id, newStatus) => {
    try {
      const res = await api.patch(`/api/academic-years/${id}/status`, { status: newStatus });
      if (res?.success) {
        showToast(res.message || `Academic Year status updated to ${newStatus}.`, 'success');
        await refreshAcademicYears();
        await fetchActiveAcademicYearConfig();
        return { success: true, status: newStatus };
      }

      const errMsg = res?.error || 'Failed to update academic year status.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    } catch (err) {
      console.error('Error updating academic year status:', err);
      const errMsg = err.message || 'Error updating status.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    }
  };

  const toggleAcademicYearStatus = async (id, newIsActive) => {
    return updateAcademicYearStatus(id, newIsActive ? 'ACTIVE' : 'CLOSED');
  };

  // Admin / HOD: Delete Academic Year
  const deleteAcademicYear = async (id) => {
    try {
      const res = await api.delete(`/api/academic-years/${id}`);
      if (res?.success) {
        showToast(res.message || 'Academic Year deleted successfully from database.', 'success');
        // Optimistically remove from state
        setAcademicYears(prev => prev.filter(ay => ay.id !== id && ay.academicYear !== id));
        // Re-sync with database to ensure perfect consistency
        await refreshAcademicYears();
        await fetchActiveAcademicYearConfig();
        return { success: true };
      } else {
        const errMsg = res?.error || 'Failed to delete academic year.';
        showToast(errMsg, 'error');
        await refreshAcademicYears();
        return { success: false, error: errMsg };
      }
    } catch (err) {
      console.error('Error deleting academic year:', err);
      const errMsg = err.message || 'Error deleting academic year.';
      showToast(errMsg, 'error');
      // Re-fetch to ensure the UI state accurately reflects the database
      await refreshAcademicYears();
      return { success: false, error: errMsg };
    }
  };

  // Admin: Add User / Faculty Member
  const addFaculty = async (newFacultyData) => {
    try {
      const cleanEmail = (newFacultyData.email || '').trim().toLowerCase();
      if (!cleanEmail.endsWith('@kongu.edu')) {
        return { success: false, error: 'Please use a valid Kongu email address (@kongu.edu).' };
      }

      const assignedRole = newFacultyData.role || 'faculty';
      const cleanData = {
        ...newFacultyData,
        email: cleanEmail,
        role: assignedRole
      };

      const res = await api.post('/api/faculty', cleanData);
      if (res?.success) {
        showToast(res.message || `Account for ${newFacultyData.name} created successfully!`, 'success');
        await refreshFaculty();
        return { success: true, faculty: res.faculty };
      }
      return { success: false, error: res?.error || 'Failed to add user.' };
    } catch (err) {
      console.error('Error adding user/faculty:', err);
      const errMsg = err.message || 'Error communicating with server.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    }
  };

  // Admin: Delete Faculty
  const deleteFaculty = async (id) => {
    try {
      const res = await api.delete(`/api/faculty/${id}`);
      if (res?.success) {
        showToast(res.message || 'Faculty removed from roster.', 'info');
        await refreshFaculty();
        return { success: true };
      }
      return { success: false, error: res?.error };
    } catch (err) {
      console.error('Error deleting faculty:', err);
      showToast(err.message || 'Error deleting faculty', 'error');
      return { success: false, error: err.message };
    }
  };

  // Admin: Update Faculty Status
  const updateFacultyStatus = async (id, newStatus) => {
    try {
      const res = await api.patch(`/api/faculty/${id}`, { status: newStatus });
      if (res?.success) {
        showToast(`Faculty status updated to ${newStatus}.`, 'success');
        await refreshFaculty();
        return { success: true };
      }
      return { success: false, error: res?.error };
    } catch (err) {
      console.error('Error updating faculty status:', err);
      showToast(err.message || 'Error updating status', 'error');
      return { success: false, error: err.message };
    }
  };

  // Helper to suggest next default Proposal ID format based on real records
  const generateProposalId = () => {
    const year = new Date().getFullYear();
    const prefix = `PROP-${year}-`;

    let maxNum = 0;
    proposals.forEach((p) => {
      const propIdStr = p.id || p.proposalId || '';
      if (propIdStr.startsWith(prefix)) {
        const numPart = parseInt(propIdStr.replace(prefix, ''), 10);
        if (!isNaN(numPart) && numPart > maxNum) {
          maxNum = numPart;
        }
      }
    });

    const nextNum = String(maxNum + 1).padStart(3, '0');
    return `${prefix}${nextNum}`;
  };

  // Faculty: Add Proposal
  const addProposal = async (proposalData) => {
    try {
      if (!proposalData.academicYearId && !proposalData.academicYear) {
        return { success: false, error: 'Please select an Academic Year.' };
      }

      if (!proposalData.category) {
        return { success: false, error: 'Please select a Category.' };
      }

      try {
        const res = await api.post('/api/proposals', {
          proposalId: proposalData.proposalId,
          academicYearId: proposalData.academicYearId,
          academicYear: proposalData.academicYear,
          category: proposalData.category,
          subCategory: proposalData.subCategory || '',
          categoryId: proposalData.categoryId,
          subcategoryId: proposalData.subcategoryId,
          title: proposalData.title,
          programDate: proposalData.programDate,
          proposalDate: proposalData.proposalDate,
          guestDetails: proposalData.guestDetails || '',
          eventDetails: proposalData.eventDetails || {},
          amount: proposalData.amount,
          documents: Array.isArray(proposalData.documents) ? proposalData.documents : []
        });

        if (res?.success) {
          showToast(res.message || 'Proposal submitted successfully.', 'success');
          await refreshProposals();
          return { success: true, proposal: res.proposal };
        }
      } catch (apiErr) {
        if (
          (Array.isArray(proposalData.documents) && proposalData.documents.length > 0) ||
          (apiErr.message && (apiErr.message.includes('schema migration') || apiErr.message.includes('event_details') || apiErr.message.includes('Validation') || apiErr.message.includes('required') || apiErr.message.includes('upload')))
        ) {
          showToast(apiErr.message, 'error');
          return { success: false, error: apiErr.message };
        }
        console.warn('API proposal submit notice, attempting direct Supabase insert:', apiErr.message);
      }

      // Direct Supabase insert fallback for maximum resilience
      const { data: sessionData } = await supabase.auth.getSession();
      const currentUserId = sessionData?.session?.user?.id || userId;

      if (!currentUserId) {
        return { success: false, error: 'User session not found. Please log in again.' };
      }

      const ayClean = (proposalData.academicYear || '2026-2027').replace(/\s+/g, '');
      const catClean = (proposalData.category || 'GENERAL').replace(/[^a-zA-Z0-9]+/g, '-');
      const subClean = proposalData.subCategory ? proposalData.subCategory.replace(/[^a-zA-Z0-9]+/g, '-') : '';
      const prefix = subClean ? `KEC/${ayClean}/${catClean}/${subClean}` : `KEC/${ayClean}/${catClean}`;

      const { count } = await supabase
        .from('proposals')
        .select('id', { count: 'exact', head: true });

      const nextNum = String((count || 0) + 1).padStart(3, '0');
      const generatedProposalNumber = `${prefix}/${nextNum}`;

      const { data: sbProp, error: sbErr } = await supabase
        .from('proposals')
        .insert({
          proposal_number: generatedProposalNumber,
          faculty_id: currentUserId,
          academic_year_id: proposalData.academicYearId || null,
          category_id: proposalData.categoryId || null,
          subcategory_id: proposalData.subcategoryId || null,
          category: proposalData.category,
          sub_category: proposalData.subCategory || null,
          title: proposalData.title,
          proposal_date: proposalData.proposalDate || new Date().toISOString().split('T')[0],
          program_date: proposalData.programDate,
          guest_details: proposalData.guestDetails || null,
          event_details: proposalData.eventDetails || {},
          amount: Number(proposalData.amount),
          status: 'Pending'
        })
        .select()
        .single();

      if (sbErr) {
        console.error('Direct Supabase insert error:', sbErr.message);
        if (sbErr.message && (sbErr.message.includes('event_details') || sbErr.code === '42703')) {
          const schemaErrorMsg = 'Database schema migration required: The "event_details" column is missing from the "proposals" table. Please apply the migration in Supabase SQL Editor: ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS event_details JSONB NOT NULL DEFAULT \'{}\'::jsonb;';
          showToast(schemaErrorMsg, 'error');
          return { success: false, error: schemaErrorMsg };
        }
        showToast(sbErr.message, 'error');
        return { success: false, error: sbErr.message };
      }

      showToast(`Proposal submitted successfully. Proposal ID: ${generatedProposalNumber}`, 'success');
      await refreshProposals();
      return {
        success: true,
        proposal: {
          id: sbProp.id,
          proposalNumber: sbProp.proposal_number || generatedProposalNumber,
          proposalId: sbProp.proposal_number || generatedProposalNumber,
          title: sbProp.title,
          academicYear: proposalData.academicYear,
          category: sbProp.category,
          subCategory: sbProp.sub_category,
          amount: sbProp.amount,
          status: sbProp.status,
          proposalDate: sbProp.proposal_date,
          eventDetails: (sbProp.event_details && typeof sbProp.event_details === 'object') ? sbProp.event_details : (proposalData.eventDetails || {})
        }
      };
    } catch (err) {
      console.error('Error adding proposal:', err);
      showToast(err.message || 'Error submitting proposal.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Admin: Accept Proposal (immediately deducts proposed amount from budget)
  const acceptProposal = async (id, remarks = '') => {
    try {
      let targetUuid = id;
      if (typeof id === 'object' && id !== null) {
        targetUuid = id.dbId || id.id || id.proposalId || id.proposalNumber;
      } else if (typeof id === 'string') {
        const found = proposals.find(p => p.dbId === id || p.id === id || p.proposalId === id || p.proposalNumber === id);
        if (found) targetUuid = found.dbId || found.id || found.proposalNumber;
      }

      if (!targetUuid) {
        return { success: false, error: 'Valid proposal ID is required.' };
      }

      let res = null;
      try {
        res = await api.post(`/api/proposals/${encodeURIComponent(targetUuid)}/accept`, { remarks, proposalId: targetUuid });
      } catch (apiErr) {
        const isNotFound = apiErr?.status === 404 ||
          (apiErr?.message && (
            apiErr.message.includes('404') ||
            apiErr.message.toLowerCase().includes('not found')
          ));

        if (isNotFound) {
          // Fallback 1: Try PATCH /api/proposals/:id/status with canonical 'Approved' status
          try {
            res = await api.patch(`/api/proposals/${encodeURIComponent(targetUuid)}/status`, {
              status: 'Approved',
              remarks
            });
          } catch {
            // Fallback 2: Try direct PostgreSQL RPC function accept_proposal
            try {
              const { data: rpcRes, error: rpcErr } = await supabase.rpc('accept_proposal', {
                p_proposal_id: targetUuid,
                p_remarks: remarks || null
              });

              if (!rpcErr && rpcRes?.success) {
                res = { success: true, message: 'Proposal approved successfully and budget reserved.' };
              } else {
                throw rpcErr || new Error('RPC not available');
              }
            } catch {
              // Fallback 3: Direct Supabase client update using core columns
              const targetProposal = proposals.find(p => p.dbId === targetUuid || p.id === targetUuid || p.proposalId === targetUuid || p.proposalNumber === targetUuid);
              const proposedAmt = Number(targetProposal?.amount || 0);
              const catId = targetProposal?.categoryId;

              if (catId && proposedAmt > 0) {
                const { data: catData } = await supabase.from('budget_categories').select('*').eq('id', catId).maybeSingle();
                if (catData) {
                  const newSpent = Number(catData.spent_amount || 0) + proposedAmt;
                  await supabase.from('budget_categories').update({ spent_amount: newSpent }).eq('id', catId);
                }
              }

              const { data: updatedProposal, error: updateErr } = await supabase
                .from('proposals')
                .update({
                  status: 'Approved',
                  accepted_at: new Date().toISOString(),
                  accepted_by: userId,
                  settlement_status: 'pending',
                  reservation_status: 'reserved',
                  admin_remarks: remarks || null,
                  updated_at: new Date().toISOString()
                })
                .eq('id', targetUuid)
                .select('*')
                .single();

              if (updateErr) throw updateErr;
              res = { success: true, proposal: updatedProposal, message: 'Proposal approved successfully and budget reserved.' };
            }
          }
        } else {
          throw apiErr;
        }
      }

      if (res?.success) {
        const dtStatus = res.driveTransfer?.status;
        if (dtStatus === 'failed' || dtStatus === 'partial') {
          showToast(`${res.message || 'Proposal approved.'} Note: Google Drive transfer queued for retry.`, 'info');
        } else {
          showToast(res.message || 'Proposal approved successfully and budget reserved.', 'success');
        }
        await Promise.allSettled([refreshProposals(), refreshBudget(), refreshTransactions(), refreshSettlements()]);
        return { success: true, proposal: res.proposal, driveTransfer: res.driveTransfer || null };
      }
      const errMsg = res?.error || 'Failed to accept proposal.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    } catch (err) {
      console.error('Error accepting proposal:', err);
      showToast(err.message || 'Error accepting proposal.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Admin: Reject Proposal (records rejection timestamp, scheduled for 24h automatic deletion)
  const rejectProposal = async (id, remarks = '') => {
    try {
      let targetUuid = id;
      if (typeof id === 'object' && id !== null) {
        targetUuid = id.dbId || id.id || id.proposalId || id.proposalNumber;
      } else if (typeof id === 'string') {
        const found = proposals.find(p => p.dbId === id || p.id === id || p.proposalId === id || p.proposalNumber === id);
        if (found) targetUuid = found.dbId || found.id || found.proposalNumber;
      }

      if (!targetUuid) {
        return { success: false, error: 'Valid proposal ID is required.' };
      }

      let res = null;
      try {
        res = await api.post(`/api/proposals/${encodeURIComponent(targetUuid)}/reject`, { remarks, proposalId: targetUuid });
      } catch (apiErr) {
        const isNotFound = apiErr?.status === 404 ||
          (apiErr?.message && (
            apiErr.message.includes('404') ||
            apiErr.message.toLowerCase().includes('not found')
          ));

        if (isNotFound) {
          // Fallback 1: Try PATCH /api/proposals/:id/status
          try {
            res = await api.patch(`/api/proposals/${encodeURIComponent(targetUuid)}/status`, {
              status: 'Rejected',
              remarks
            });
          } catch {
            // Fallback 2: Try PostgreSQL RPC function
            try {
              const { data: rpcRes, error: rpcErr } = await supabase.rpc('reject_proposal', {
                p_admin_id: userId,
                p_proposal_id: targetUuid,
                p_remarks: remarks || null
              });
              if (!rpcErr && rpcRes?.success) {
                res = { success: true, message: 'Proposal rejected. Scheduled for automatic deletion after 24 hours.' };
              } else {
                throw rpcErr || new Error('RPC not available');
              }
            } catch {
              // Fallback 3: Direct Supabase client update using core schema columns
              const { data: updatedProposal, error: updateErr } = await supabase
                .from('proposals')
                .update({
                  status: 'Rejected',
                  admin_remarks: remarks || null,
                  updated_at: new Date().toISOString()
                })
                .eq('id', targetUuid)
                .select('*')
                .single();

              if (updateErr) throw updateErr;
              res = { success: true, proposal: updatedProposal, message: 'Proposal rejected. Scheduled for automatic deletion after 24 hours.' };
            }
          }
        } else {
          throw apiErr;
        }
      }

      if (res?.success) {
        showToast(res.message || 'Proposal rejected. Scheduled for automatic deletion after 24 hours.', 'info');
        await refreshProposals();
        await refreshBudget();
        await refreshNotifications();
        return { success: true, proposal: res.proposal };
      }
      const errMsg = res?.error || 'Failed to reject proposal.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    } catch (err) {
      console.error('Error rejecting proposal:', err);
      showToast(err.message || 'Error rejecting proposal.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Faculty: Request Proposal Cancellation (notifies Admin for approval)
  const requestProposalCancellation = async (id, reason = '') => {
    try {
      let targetUuid = id;
      if (typeof id === 'object' && id !== null) {
        targetUuid = id.dbId || id.id || id.proposalId || id.proposalNumber;
      } else if (typeof id === 'string') {
        const found = proposals.find(p => p.dbId === id || p.id === id || p.proposalId === id || p.proposalNumber === id);
        if (found) targetUuid = found.dbId || found.id || found.proposalNumber;
      }

      if (!targetUuid) {
        return { success: false, error: 'Valid proposal ID is required.' };
      }

      let res = null;
      try {
        res = await api.post(`/api/proposals/${encodeURIComponent(targetUuid)}/cancel-request`, { reason });
      } catch (apiErr) {
        const isNotFound = apiErr?.status === 404 || apiErr?.message?.toLowerCase().includes('not found');
        if (!isNotFound) throw apiErr;

        const { data: rpcRes, error: rpcErr } = await supabase.rpc('request_proposal_cancellation', {
          p_proposal_id: targetUuid,
          p_reason: reason || null
        });
        if (rpcErr) throw rpcErr;
        res = { success: true, result: rpcRes, message: 'Cancellation request sent to Admin for review.' };
      }

      if (res?.success) {
        showToast(res.message || 'Cancellation request sent to Admin for review.', 'info');
        await Promise.all([refreshProposals(), refreshNotifications()]);
        return { success: true, proposal: res.proposal || null };
      }
      return { success: false, error: res?.error || 'Failed to request cancellation.' };
    } catch (err) {
      console.error('Error requesting proposal cancellation:', err);
      showToast(err.message || 'Failed to request cancellation.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Admin: Accept or Decline a Faculty Cancellation Request
  const reviewProposalCancellation = async (id, decision, remarks = '') => {
    try {
      let targetUuid = id;
      if (typeof id === 'object' && id !== null) {
        targetUuid = id.dbId || id.id || id.proposalId || id.proposalNumber;
      } else if (typeof id === 'string') {
        const found = proposals.find(p => p.dbId === id || p.id === id || p.proposalId === id || p.proposalNumber === id);
        if (found) targetUuid = found.dbId || found.id || found.proposalNumber;
      }

      if (!targetUuid) {
        return { success: false, error: 'Valid proposal ID is required.' };
      }

      let res = null;
      try {
        res = await api.post(`/api/proposals/${encodeURIComponent(targetUuid)}/cancel-review`, { decision, remarks });
      } catch (apiErr) {
        const isNotFound = apiErr?.status === 404 || apiErr?.message?.toLowerCase().includes('not found');
        if (!isNotFound) throw apiErr;

        const { data: rpcRes, error: rpcErr } = await supabase.rpc('review_proposal_cancellation', {
          p_proposal_id: targetUuid,
          p_decision: decision,
          p_admin_remarks: remarks || null
        });
        if (rpcErr) throw rpcErr;
        res = { success: true, result: rpcRes };
      }

      if (res?.success) {
        const accepted = String(decision).toLowerCase().startsWith('accept');
        showToast(
          res.message || (accepted ? 'Proposal cancellation accepted.' : 'Proposal cancellation declined.'),
          accepted ? 'info' : 'success'
        );
        await Promise.all([refreshProposals(), refreshBudget(), refreshTransactions(), refreshNotifications()]);
        return { success: true, proposal: res.proposal || null };
      }
      return { success: false, error: res?.error || 'Failed to review cancellation.' };
    } catch (err) {
      console.error('Error reviewing proposal cancellation:', err);
      showToast(err.message || 'Failed to review cancellation.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Faculty: Submit Settlement with mandatory evidence documents (calls POST /api/settlements)
  const submitSettlement = async ({ proposalId, actualAmount, remarks = '', documents = [] }) => {
    try {
      const parsedAmount = Number(actualAmount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        return { success: false, error: 'Actual expenditure amount must be greater than zero.' };
      }
      if (!Array.isArray(documents) || documents.length === 0) {
        return { success: false, error: 'At least one supporting evidence document is mandatory.' };
      }

      const res = await api.post('/api/settlements', {
        proposalId,
        actualAmount: parsedAmount,
        remarks: remarks ? String(remarks).trim() : '',
        documents
      });

      if (res?.success) {
        showToast(res.message || 'Settlement submitted for admin review.', 'success');
        await Promise.allSettled([refreshSettlements(), refreshProposals()]);
        return { success: true, settlement: res.settlement };
      }

      const errMsg = res?.error || 'Failed to submit settlement.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    } catch (err) {
      console.error('Error submitting settlement:', err);
      showToast(err.message || 'Error submitting settlement.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Admin: Accept Pending Settlement atomically via accept_settlement RPC
  const acceptSettlement = async (settlementId, { remarks = '' } = {}) => {
    try {
      if (!settlementId) {
        return { success: false, error: 'Valid settlement ID is required.' };
      }

      const res = await api.post(`/api/settlements/${encodeURIComponent(settlementId)}/accept`, {
        remarks: remarks ? String(remarks).trim() : ''
      });

      if (res?.success) {
        const dtStatus = res.driveTransfer?.status;
        if (dtStatus === 'failed' || dtStatus === 'partial') {
          showToast(`${res.message || 'Settlement accepted.'} Note: Google Drive transfer queued for retry.`, 'info');
        } else {
          showToast(res.message || 'Settlement accepted and financial ledgers updated.', 'success');
        }
        await Promise.allSettled([
          refreshSettlements(),
          refreshProposals(),
          refreshBudget(),
          refreshTransactions()
        ]);
        return { success: true, result: res.result, driveTransfer: res.driveTransfer || null };
      }

      const errMsg = res?.error || 'Failed to accept settlement.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg, code: res?.code };
    } catch (err) {
      console.error('Error accepting settlement:', err);
      showToast(err.message || 'Error accepting settlement.', 'error');
      return {
        success: false,
        error: err.message,
        code: err?.response?.code
      };
    }
  };

  // Authorized short-lived signed URL or authenticated proxy Blob URL for settlement evidence preview/download
  const getSettlementDocumentUrl = async (settlementId, documentId, { download = false } = {}) => {
    try {
      const res = await api.get(
        `/api/settlements/${encodeURIComponent(settlementId)}/documents/${encodeURIComponent(documentId)}/url${download ? '?download=true' : ''}`
      );
      if (res?.success && res.mode === 'proxy' && res.contentPath) {
        const blobRes = await api.fetchBlob(res.contentPath);
        return {
          success: true,
          url: blobRes.url,
          isObjectUrl: true,
          filename: res.filename,
          mimeType: res.mimeType || blobRes.contentType
        };
      }
      if (res?.success && res.url) {
        return { success: true, url: res.url, isObjectUrl: false, filename: res.filename, mimeType: res.mimeType };
      }
      return { success: false, error: res?.error || 'Unable to generate evidence link.' };
    } catch (err) {
      console.error('Error fetching evidence document:', err);
      showToast(err.message || 'Unable to open evidence document.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Authenticated backend proxy Blob URL for proposal documents (Supabase temp or Google Drive)
  const getProposalDocumentUrl = async (proposalId, documentId, { download = false } = {}) => {
    try {
      const contentPath = `/api/proposals/${encodeURIComponent(proposalId)}/documents/${encodeURIComponent(documentId)}/content${download ? '?download=true' : ''}`;
      const blobRes = await api.fetchBlob(contentPath);
      return {
        success: true,
        url: blobRes.url,
        isObjectUrl: true,
        mimeType: blobRes.contentType
      };
    } catch (err) {
      console.error('Error fetching proposal document:', err);
      showToast(err.message || 'Unable to open proposal document.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Admin: Retry Google Drive transfer for a proposal or settlement
  const retryProposalDriveUpload = async (proposalId) => {
    try {
      const res = await api.post(`/api/proposals/${encodeURIComponent(proposalId)}/documents/retry-drive`, {});
      if (res?.success) {
        const st = res.result?.status;
        if (st === 'completed' || st === 'nothing_to_transfer') {
          showToast('Proposal documents synced to Google Drive successfully.', 'success');
        } else {
          showToast(res.result?.errors?.[0] || 'Google Drive transfer did not complete yet.', 'info');
        }
        await refreshProposals();
        return res;
      }
      return { success: false, error: res?.error || 'Retry failed.' };
    } catch (err) {
      showToast(err.message || 'Failed retrying Google Drive upload.', 'error');
      return { success: false, error: err.message };
    }
  };

  const retrySettlementDriveUpload = async (settlementId) => {
    try {
      const res = await api.post(`/api/settlements/${encodeURIComponent(settlementId)}/documents/retry-drive`, {});
      if (res?.success) {
        const st = res.result?.status;
        if (st === 'completed' || st === 'nothing_to_transfer') {
          showToast('Settlement evidence synced to Google Drive successfully.', 'success');
        } else {
          showToast(res.result?.errors?.[0] || 'Google Drive transfer did not complete yet.', 'info');
        }
        await refreshSettlements();
        return res;
      }
      return { success: false, error: res?.error || 'Retry failed.' };
    } catch (err) {
      showToast(err.message || 'Failed retrying Google Drive upload.', 'error');
      return { success: false, error: err.message };
    }
  };

  // Admin/HOD: Update Proposal Status (backward compatible wrapper)
  const updateProposalStatus = async (id, newStatus, remarks = '') => {
    try {
      const norm = (newStatus || '').toLowerCase();
      if (norm === 'accepted' || norm === 'approved') {
        return await acceptProposal(id, remarks);
      }
      if (norm === 'rejected') {
        return await rejectProposal(id, remarks);
      }

      let targetUuid = id;
      if (typeof id === 'object' && id !== null) {
        targetUuid = id.dbId || id.id;
      } else if (typeof id === 'string') {
        const found = proposals.find(p => p.dbId === id || p.id === id || p.proposalId === id || p.proposalNumber === id);
        if (found) targetUuid = found.dbId || found.id;
      }

      if (!targetUuid) {
        return { success: false, error: 'Valid proposal ID is required.' };
      }

      const res = await api.patch(`/api/proposals/${encodeURIComponent(targetUuid)}/status`, {
        status: newStatus,
        remarks
      });

      if (res?.success) {
        showToast(res.message || `Proposal status updated to ${newStatus}.`, 'success');
        await refreshProposals();
        await refreshBudget();
        return { success: true, proposal: res.proposal };
      }
      return { success: false, error: res?.error || 'Failed to update proposal status.' };
    } catch (err) {
      console.error('Error updating proposal status:', err);
      showToast(err.message || 'Error updating status', 'error');
      return { success: false, error: err.message };
    }
  };

  // Enrich proposals with active settlement metadata (Pending Admin Review / Accepted, dates, remarks)
  const enrichedProposals = React.useMemo(() => {
    const byPropId = new Map();
    (settlements || []).forEach((s) => {
      if (!s?.proposalId) return;
      if (!byPropId.has(s.proposalId) || s.isActive) {
        byPropId.set(s.proposalId, s);
      }
    });
    return (proposals || []).map((p) => {
      const s = byPropId.get(p.dbId || p.id);
      if (!s) return p;
      return {
        ...p,
        settlementId: s.id,
        settlementWorkflowStatus: s.status,
        settlementSubmittedAt: s.submittedAt,
        settlementAcceptedAt: s.acceptedAt,
        settlementActualAmount: s.actualAmount,
        settlementFacultyRemarks: s.facultyRemarks,
        settlementAdminRemarks: s.adminRemarks,
        settlementDocuments: s.documents || []
      };
    });
  }, [proposals, settlements]);

  // Faculty metrics calculation helper adhering to budget calculation rules
  const getFacultyMetrics = (facultyEmail, facultyId = null) => {
    const cleanEmail = facultyEmail ? facultyEmail.trim().toLowerCase() : '';
    const resolvedFacultyId =
      facultyId ||
      (user && cleanEmail && String(user.email || '').trim().toLowerCase() === cleanEmail ? user.id : null);

    const ownedProposals = (cleanEmail || resolvedFacultyId)
      ? enrichedProposals.filter((p) => {
          const emailMatch = cleanEmail && p.facultyEmail && p.facultyEmail.trim().toLowerCase() === cleanEmail;
          const idMatch = resolvedFacultyId && p.facultyId === resolvedFacultyId;
          return Boolean(emailMatch || idMatch);
        })
      : enrichedProposals;

    // Consistent active academic year filtering
    const facultyProposals = activeAcademicYear?.id
      ? ownedProposals.filter((p) => !p.academicYearId || p.academicYearId === activeAcademicYear.id)
      : ownedProposals;

    // Filter proposals: pending and rejected do NOT reduce available budget
    const activeProposals = facultyProposals.filter(p => !['Rejected', 'rejected', 'Cancelled', 'cancelled', 'Canceled', 'canceled'].includes(p.status));
    const totalProposed = activeProposals.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    // Settlement stage classification using enrichedProposals + fallback legacy status
    const pendingReviewProposals = [];
    const acceptedSettlementProposals = [];
    const awaitingSettlementProposals = [];

    facultyProposals.forEach((p) => {
      const statusLower = String(p.status || '').toLowerCase();
      const isApproved = statusLower === 'accepted' || statusLower === 'approved';
      if (!isApproved) return;

      const wfStatus = p.settlementWorkflowStatus;
      const normSet = String(p.settlementStatus || '').toLowerCase();
      const isAcceptedSettlement = wfStatus === 'Accepted' || normSet === 'settled';
      const isPendingSettlement = wfStatus === 'Pending Admin Review' || normSet === 'pending_settlement';

      if (isAcceptedSettlement) {
        acceptedSettlementProposals.push(p);
      } else if (isPendingSettlement) {
        pendingReviewProposals.push(p);
      } else {
        awaitingSettlementProposals.push(p);
      }
    });

    // Committed: accepted/approved unsettled (including Pending Admin Review) count approved amount;
    // Accepted settlements count actual accepted settlement amount.
    const acceptedProps = facultyProposals.filter(p => ['Accepted', 'accepted', 'Approved', 'approved'].includes(p.status));
    const proposalCommittedAmount = acceptedProps.reduce((sum, p) => {
      const wfStatus = p.settlementWorkflowStatus;
      const normSet = String(p.settlementStatus || p.settlement_status || '').toLowerCase();
      if (wfStatus === 'Accepted' || normSet === 'settled') {
        return sum + Number(p.settlementActualAmount ?? p.settlementAmount ?? p.settlement_amount ?? 0);
      }
      return sum + Number(p.approvedAmount ?? p.amount ?? 0);
    }, 0);

    // Standalone approved/settled transactions belonging to this faculty member (excluding proposal-linked transactions to avoid double-counting)
    const standaloneTxnAmount = (transactions || []).reduce((sum, t) => {
      if (t.proposalId) return sum;
      const st = String(t.status || '').toLowerCase();
      if (st !== 'approved' && st !== 'settled') return sum;
      const matchesFaculty =
        (resolvedFacultyId && t.requestedBy === resolvedFacultyId) ||
        (cleanEmail && String(t.requestedEmail || '').trim().toLowerCase() === cleanEmail);
      if (!matchesFaculty) return sum;
      if (activeAcademicYear?.id && t.academicYearId && t.academicYearId !== activeAcademicYear.id) return sum;
      return sum + Number(t.amount || 0);
    }, 0);

    const committedAmount = proposalCommittedAmount + standaloneTxnAmount;

    const acceptedSettlementTotal = acceptedSettlementProposals.reduce(
      (sum, p) => sum + Number(p.settlementActualAmount ?? p.settlementAmount ?? p.settlement_amount ?? 0),
      0
    );

    const annualQuota = Number(activeAcademicYear?.budget || activeAcademicYear?.annualBudget || kpis?.totalBudget || 0);

    // Common departmental Amount Used across all faculty members for the active academic year:
    // Uses department-wide KPIs from /api/budgets/dashboard (and recorded category spent / local fallback),
    // while keeping proposals & settlement lists above strictly faculty-specific.
    const activeAyCats = (categories || []).filter(
      (c) => !activeAcademicYear?.id || c.academic_year_id === activeAcademicYear.id || c.academicYearId === activeAcademicYear.id
    );
    const recordedDeptSpent = activeAyCats.reduce(
      (sum, c) => sum + Number(c.spent_amount || c.spentAmount || c.spent || 0),
      0
    );
    const commonDepartmentSpent = Math.max(
      Number(kpis?.spent || 0),
      recordedDeptSpent,
      committedAmount
    );

    // Do not clamp remaining balance to zero
    const remainingBalance = annualQuota - commonDepartmentSpent;

    return {
      availableBalance: annualQuota,
      totalProposed,
      approvedAmount: commonDepartmentSpent,
      amountUsed: commonDepartmentSpent,
      remainingBalance,
      proposals: facultyProposals,
      awaitingSettlementProposals,
      pendingReviewProposals,
      acceptedSettlementProposals,
      awaitingSettlementCount: awaitingSettlementProposals.length,
      pendingReviewCount: pendingReviewProposals.length,
      acceptedSettlementCount: acceptedSettlementProposals.length,
      acceptedSettlementTotal
    };
  };

  // Admin: Update Faculty Password
  const updateFacultyPassword = async (id, newPassword) => {
    try {
      const res = await api.patch(`/api/faculty/${id}/password`, { password: newPassword });
      if (res?.success) {
        showToast(res.message || 'Faculty password updated successfully.', 'success');
        return { success: true };
      }
      return { success: false, error: res?.error || 'Failed to update password.' };
    } catch (err) {
      console.error('Error updating faculty password:', err);
      showToast(err.message || 'Error updating password', 'error');
      return { success: false, error: err.message };
    }
  };

  return (
    <BudgetContext.Provider
      value={{
        facultyList,
        academicYears,
        activeAcademicYear,
        transactions,
        proposals: enrichedProposals,
        settlements,
        eligibleSettlementProposals,
        categories,
        categoryAllocations,
        monthlySpending,
        kpis,
        toast,
        loading,
        showToast,
        createFullAcademicYear,
        addAcademicYear,
        updateAcademicYear,
        updateAcademicYearStatus,
        toggleAcademicYearStatus,
        deleteAcademicYear,
        refreshAcademicYears,
        fetchActiveAcademicYearConfig,
        fetchAcademicYearDetails,
        addFaculty,
        deleteFaculty,
        updateFacultyStatus,
        updateFacultyPassword,
        generateProposalId,
        addProposal,
        updateProposalStatus,
        acceptProposal,
        rejectProposal,
        requestProposalCancellation,
        reviewProposalCancellation,
        notifications,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        submitSettlement,
        acceptSettlement,
        getSettlementDocumentUrl,
        getProposalDocumentUrl,
        retryProposalDriveUpload,
        retrySettlementDriveUpload,
        getFacultyMetrics,
        refreshFaculty,
        refreshProposals,
        refreshSettlements,
        refreshTransactions,
        refreshBudget
      }}
    >
      {children}
    </BudgetContext.Provider>
  );
};
