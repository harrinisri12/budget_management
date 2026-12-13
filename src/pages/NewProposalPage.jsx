import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { FacultyLayout } from '../components/layout/FacultyLayout';
import { useAuth } from '../context/AuthContext';
import { useBudget } from '../context/BudgetContext';
import { ProposalStepper } from '../components/proposal/ProposalStepper';
import { Step1ProposalConfig } from '../components/proposal/Step1ProposalConfig';
import { Step2ProposalDetailsAndBudget } from '../components/proposal/Step2ProposalDetailsAndBudget';
import { Step3ReviewAndSubmit } from '../components/proposal/Step3ReviewAndSubmit';
import {
  getProposalSchema,
  calculateHackathonDuration,
  isRecurringOrNonRecurringCategory,
  formatMonthLabel
} from '../config/proposalFormSchemas';
import { slugify } from '../utils/slugify';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';

const readFileAsBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}".`));
    reader.readAsDataURL(file);
  });

export const NewProposalPage = () => {
  const { user } = useAuth();
  const {
    academicYears,
    fetchActiveAcademicYearConfig,
    addProposal,
    getFacultyMetrics
  } = useBudget();

  // Workflow Step State (1: Config, 2: Details & Budget, 3: Review & Submit)
  const [currentStep, setCurrentStep] = useState(1);
  const [maxStepReached, setMaxStepReached] = useState(1);

  // ---------------------------------------------------------------------------
  // Step 1: Proposal Configuration State
  // ---------------------------------------------------------------------------
  const [availableAcademicYears, setAvailableAcademicYears] = useState([]);
  const [selectedAyId, setSelectedAyId] = useState('');
  const [configuredCategories, setConfiguredCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');

  const [availableSubcategories, setAvailableSubcategories] = useState([]);
  const [subcategoriesLoading, setSubcategoriesLoading] = useState(false);
  const [subcategoriesError, setSubcategoriesError] = useState('');
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState('');

  // Request ID refs to prevent stale API responses from replacing newer data
  const latestAyReqId = useRef(0);
  const latestCatReqId = useRef(0);

  // Fixed Submission Date
  const [submissionDateStr] = useState(() =>
    new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  );
  const [todayIso] = useState(() => new Date().toISOString().split('T')[0]);

  // Load subcategories strictly for a given category ID
  const loadSubcategoriesForCat = useCallback(async (catId) => {
    if (!catId) {
      setAvailableSubcategories([]);
      setSelectedSubCategoryId('');
      setSubcategoriesLoading(false);
      setSubcategoriesError('');
      return;
    }

    const reqId = ++latestCatReqId.current;
    setSubcategoriesLoading(true);
    setSubcategoriesError('');

    try {
      // 1. Primary: Load via backend API
      try {
        const res = await api.get(`/api/categories/sub-categories?categoryId=${encodeURIComponent(catId)}`);
        if (latestCatReqId.current !== reqId) return;

        if (res?.success) {
          const rawList = res.subCategories || res.subcategories || [];
          const formatted = rawList.map((s) => ({
            id: s.id,
            name: typeof s === 'string' ? s : s.name,
            categoryId: s.categoryId || s.category_id || catId
          }));
          setAvailableSubcategories(formatted);
          setSubcategoriesLoading(false);
          return;
        }
      } catch (apiErr) {
        console.warn('API /api/categories/sub-categories notice, falling back to direct query:', apiErr.message);
      }

      // 2. Direct Supabase query fallback
      const { data: dbSubs, error: subErr } = await supabase
        .from('subcategories')
        .select('id, name, category_id')
        .eq('category_id', catId)
        .order('name', { ascending: true });

      if (latestCatReqId.current !== reqId) return;

      if (subErr) {
        throw new Error(subErr.message);
      }

      const formatted = (dbSubs || []).map((s) => ({
        id: s.id,
        name: s.name,
        categoryId: s.category_id || catId
      }));
      setAvailableSubcategories(formatted);
    } catch (err) {
      if (latestCatReqId.current !== reqId) return;
      console.error('Error loading subcategories:', err.message);
      setSubcategoriesError('Unable to load subcategories. Please click Retry.');
      setAvailableSubcategories([]);
    } finally {
      if (latestCatReqId.current === reqId) {
        setSubcategoriesLoading(false);
      }
    }
  }, []);

  // Load categories strictly for a given academic year ID
  const loadCategoriesForAy = useCallback(async (ayId) => {
    if (!ayId) {
      setConfiguredCategories([]);
      setSelectedCategoryId('');
      setAvailableSubcategories([]);
      setSelectedSubCategoryId('');
      setCategoriesLoading(false);
      setCategoriesError('');
      return;
    }

    const reqId = ++latestAyReqId.current;
    setCategoriesLoading(true);
    setCategoriesError('');

    try {
      // 1. Primary: Fetch categories from backend API endpoint scoped to this academic year
      try {
        const res = await api.get(`/api/categories?academicYearId=${encodeURIComponent(ayId)}`);
        if (latestAyReqId.current !== reqId) return;

        if (res?.success && Array.isArray(res.categories)) {
          const formatted = res.categories.map((c) => ({
            id: c.id,
            name: c.name,
            academicYearId: c.academicYearId || c.academic_year_id || ayId,
            budgetId: c.budgetId || c.budget_id,
            budget: Number(c.budget !== undefined ? c.budget : (c.allocatedAmount || c.allocated_amount || 0)),
            allocatedAmount: Number(c.allocatedAmount !== undefined ? c.allocatedAmount : (c.budget || c.allocated_amount || 0)),
            spentAmount: Number(c.spentAmount || c.spent_amount || 0),
            subcategories: (c.subcategories || []).map((s) => ({
              id: s.id,
              name: typeof s === 'string' ? s : s.name,
              categoryId: s.categoryId || s.category_id || c.id
            }))
          }));
          setConfiguredCategories(formatted);
          setCategoriesLoading(false);
          return;
        }
      } catch (apiErr) {
        console.warn('API /api/categories notice, falling back to direct database query:', apiErr.message);
      }

      // 2. Direct Supabase query scoped strictly to this academic year
      const { data: dbCats, error: catErr } = await supabase
        .from('budget_categories')
        .select('id, budget_id, academic_year_id, name, allocated_amount, spent_amount, created_at, subcategories(id, name, category_id)')
        .eq('academic_year_id', ayId)
        .order('name', { ascending: true });

      if (latestAyReqId.current !== reqId) return;

      if (catErr) {
        throw new Error(catErr.message);
      }

      const formatted = (dbCats || []).map((c) => ({
        id: c.id,
        name: c.name,
        academicYearId: c.academic_year_id || ayId,
        budgetId: c.budget_id,
        budget: Number(c.allocated_amount || 0),
        allocatedAmount: Number(c.allocated_amount || 0),
        spentAmount: Number(c.spent_amount || 0),
        subcategories: (c.subcategories || []).map((s) => ({
          id: s.id,
          name: typeof s === 'string' ? s : s.name,
          categoryId: s.category_id || c.id
        }))
      }));
      setConfiguredCategories(formatted);
    } catch (err) {
      if (latestAyReqId.current !== reqId) return;
      console.error('Could not load categories for academic year:', err.message);
      setCategoriesError('Unable to load categories for the selected academic year. Please click Retry.');
      setConfiguredCategories([]);
    } finally {
      if (latestAyReqId.current === reqId) {
        setCategoriesLoading(false);
      }
    }
  }, []);

  // Load available academic years from backend API / database
  const loadAcademicYears = useCallback(async () => {
    try {
      // 1. Primary: Load via backend API
      try {
        const res = await api.get('/api/academic-years');
        if (res?.success && Array.isArray(res.academicYears) && res.academicYears.length > 0) {
          const list = res.academicYears.map((ay) => ({
            id: ay.id,
            academicYear: ay.academicYear || ay.academic_year || ay.name,
            name: ay.name || ay.academicYear || ay.academic_year,
            budget: Number(ay.budget !== undefined ? ay.budget : (ay.annualBudget || 0)),
            annualBudget: Number(ay.annualBudget !== undefined ? ay.annualBudget : (ay.budget || 0)),
            isActive: Boolean(ay.isActive || ay.is_active || ay.status === 'ACTIVE' || ay.status === 'Active'),
            status: (ay.status || 'DRAFT').toUpperCase()
          }));
          setAvailableAcademicYears(list);
          return list;
        }
      } catch (apiErr) {
        console.warn('API /api/academic-years notice, falling back to direct query:', apiErr.message);
      }

      // 2. Direct Supabase query fallback
      const { data: dbAys, error: dbErr } = await supabase
        .from('academic_years')
        .select('id, academic_year, budget, is_active, status, start_date, end_date')
        .order('created_at', { ascending: false });

      if (!dbErr && dbAys && dbAys.length > 0) {
        const formatted = dbAys.map((ay) => {
          const isAct = ay.status === 'ACTIVE' || ay.status === 'Active' || Boolean(ay.is_active);
          return {
            id: ay.id,
            academicYear: ay.academic_year,
            name: ay.academic_year,
            budget: Number(ay.budget || 0),
            annualBudget: Number(ay.budget || 0),
            isActive: isAct,
            status: isAct ? 'ACTIVE' : (ay.status || 'DRAFT')
          };
        });
        setAvailableAcademicYears(formatted);
        return formatted;
      }
    } catch (err) {
      console.error('Error loading academic years:', err);
    }
    return [];
  }, []);

  // Load academic years on mount and auto-select active cycle
  useEffect(() => {
    fetchActiveAcademicYearConfig();
    loadAcademicYears().then((years) => {
      if (years && years.length > 0) {
        const active = years.find((ay) => ay.isActive || ay.status === 'ACTIVE') || years[0];
        if (active?.id) {
          setSelectedAyId(active.id);
          loadCategoriesForAy(active.id);
        }
      }
    });
  }, [fetchActiveAcademicYearConfig, loadAcademicYears, loadCategoriesForAy]);

  // Handle academic year change
  const handleAyChange = (newAyId) => {
    setSelectedAyId(newAyId);
    setSelectedCategoryId('');
    setSelectedSubCategoryId('');
    setConfiguredCategories([]);
    setAvailableSubcategories([]);
    setCategoriesError('');
    setSubcategoriesError('');
    setEventData({});
    if (newAyId) {
      loadCategoriesForAy(newAyId);
    }
  };

  // Handle category change
  const handleCategoryChange = (newCatId) => {
    setSelectedCategoryId(newCatId);
    setSelectedSubCategoryId('');
    setAvailableSubcategories([]);
    setSubcategoriesError('');
    setEventData({}); // Reset dynamic activity fields
    if (newCatId) {
      loadSubcategoriesForCat(newCatId);
    }
  };

  // Handle subcategory change
  const handleSubCategoryChange = (newSubId) => {
    setSelectedSubCategoryId(newSubId);
    setEventData({}); // Reset dynamic activity fields when subcategory changes
  };

  // Selected Academic Year Object
  const currentAyObj = useMemo(() => {
    const combined = availableAcademicYears.length > 0 ? availableAcademicYears : (academicYears || []);
    return (
      combined.find((ay) => ay.id === selectedAyId) ||
      null
    );
  }, [availableAcademicYears, academicYears, selectedAyId]);

  // Selected Academic Year Label
  const selectedAcademicYearLabel = useMemo(() => {
    if (!currentAyObj) return '';
    return currentAyObj.name || currentAyObj.academicYear || `${currentAyObj.startYear}-${currentAyObj.endYear}`;
  }, [currentAyObj]);

  // Selected Category Object
  const selectedCategoryObj = useMemo(() => {
    return configuredCategories.find((c) => c.id === selectedCategoryId) || null;
  }, [configuredCategories, selectedCategoryId]);

  const selectedCategoryName = selectedCategoryObj?.name || '';

  // Selected Subcategory Object
  const selectedSubCategoryObj = useMemo(() => {
    return availableSubcategories.find((s) => s.id === selectedSubCategoryId) || null;
  }, [availableSubcategories, selectedSubCategoryId]);

  const selectedSubCategoryName = selectedSubCategoryObj?.name || '';

  // ---------------------------------------------------------------------------
  // Dynamic Schema Resolution (Category & Subcategory)
  // ---------------------------------------------------------------------------
  const activeSchema = useMemo(() => {
    return getProposalSchema(selectedCategoryName, selectedSubCategoryName);
  }, [selectedCategoryName, selectedSubCategoryName]);

  // Proposal ID Preview matching institutional numbering: KEC/{AY}/{CAT}/{SUBCAT}/(assigned on submit)
  const proposalIdPreview = useMemo(() => {
    if (!currentAyObj) return 'KEC/NO-SESSION/(pending)';
    const compactAy = selectedAcademicYearLabel.replace(/\s+/g, '');
    const catSlug = slugify(selectedCategoryName || 'GENERAL');
    const subCatSlug = slugify(selectedSubCategoryName);

    if (subCatSlug) {
      return `KEC/${compactAy}/${catSlug}/${subCatSlug}/(assigned on submit)`;
    }
    return `KEC/${compactAy}/${catSlug}/(assigned on submit)`;
  }, [currentAyObj, selectedAcademicYearLabel, selectedCategoryName, selectedSubCategoryName]);

  // ---------------------------------------------------------------------------
  // Step 2: Programme Details State (Mandatory Common Fields + Dynamic Fields)
  // ---------------------------------------------------------------------------
  const [title, setTitle] = useState('');
  const [programDate, setProgramDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('12:30');
  const [venue, setVenue] = useState('CC3 Seminar Hall');
  const [programmeLevel, setProgrammeLevel] = useState('Department');
  const [selectedAudiences, setSelectedAudiences] = useState(['Students (UG)']);
  const [coordinatorName, setCoordinatorName] = useState(user?.name || '');
  const [coordinatorDesignation, setCoordinatorDesignation] = useState(
    user?.designation || (user?.role === 'hod' ? 'HOD' : 'Assistant Professor')
  );
  const [coordinatorContact, setCoordinatorContact] = useState(user?.phone || '');
  // Manual Hackathon Duration Entry (Hours)
  const [hackathonDurationHours, setHackathonDurationHours] = useState('');

  // Category-specific dynamic answers dictionary
  const [eventData, setEventData] = useState({});

  const handleAudienceChange = (audienceName) => {
    setSelectedAudiences(audienceName ? [audienceName] : []);
  };
  const handleToggleAudience = (audienceName) => {
    if (!audienceName) return;
    setSelectedAudiences((prev) => {
      const current = Array.isArray(prev) ? prev : [];
      return current.includes(audienceName)
        ? current.filter((item) => item !== audienceName)
        : [...current, audienceName];
    });
  };

  const handleEventDataChange = (key, value) => {
    setEventData((prev) => ({
      ...prev,
      [key]: value
    }));
  };

  // ---------------------------------------------------------------------------
  // Step 3: Budget Details State (Single Amount Per Proposal)
  // ---------------------------------------------------------------------------
  // Funding source head is strictly and automatically derived from the Category selected in Step 1
  const fundingSource = useMemo(() => {
    return selectedCategoryName || '';
  }, [selectedCategoryName]);

  const [proposedAmount, setProposedAmount] = useState('');
  const [budgetRemarks, setBudgetRemarks] = useState('');

  // Step 3: Sanction / Reference Letter ID and Uploaded PDF File + optional supporting docs
  const [letterId, setLetterId] = useState('');
  const [letterFile, setLetterFile] = useState(null);
  const [supportingFiles, setSupportingFiles] = useState([]);

  // Authoritative Budget Metrics
  const metrics = (typeof getFacultyMetrics === 'function' ? getFacultyMetrics(user?.email) : null) || {};
  const allocatedQuota = Number(metrics.availableBalance || 0);
  const approvedCommittedExpenditure = Number(metrics.approvedAmount || 0);
  const currentAvailableBalance = Number(metrics.remainingBalance ?? 0);

  const totalProposedAmount = useMemo(() => {
    const val = Number(proposedAmount);
    return !isNaN(val) && val > 0 ? val : 0;
  }, [proposedAmount]);

  const hasQuotaTracking = allocatedQuota > 0 || currentAvailableBalance > 0;
  const remainingBalanceAfterProposal = currentAvailableBalance - totalProposedAmount;
  const isOverBudget = hasQuotaTracking && totalProposedAmount > currentAvailableBalance;

  // ---------------------------------------------------------------------------
  // Step 4: Submission State & Handler
  // ---------------------------------------------------------------------------
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const [submittedProposal, setSubmittedProposal] = useState(null);

  const handleSubmitProposal = async () => {
    setSubmissionError('');

    if (!currentAyObj) {
      setSubmissionError('Active academic year is missing. Please contact the administrator.');
      return;
    }

    if (!selectedCategoryId) {
      setSubmissionError('Please select a Category.');
      return;
    }

    if (availableSubcategories.length > 0 && !selectedSubCategoryId) {
      setSubmissionError('Please select a Subcategory event classification.');
      return;
    }

    const isImpresed = activeSchema.type === 'impresed';
    const isRecurringFlow = isRecurringOrNonRecurringCategory(selectedCategoryName, activeSchema.type, selectedSubCategoryName);
    const hideStandardProgrammeHeader = isImpresed || isRecurringFlow;

    if (!hideStandardProgrammeHeader && !title.trim()) {
      setSubmissionError('Please enter the Programme Title.');
      return;
    }

    if (!hideStandardProgrammeHeader && !programDate) {
      setSubmissionError('Please select the Programme Start Date.');
      return;
    }

    if (totalProposedAmount <= 0) {
      setSubmissionError('Please specify a valid proposed budget amount greater than ₹0.');
      return;
    }

    if (isOverBudget) {
      setSubmissionError('Insufficient balance. Proposed amount exceeds your permitted remaining quota.');
      return;
    }

    const trimmedLetterId = (letterId || '').trim();
    if (!trimmedLetterId) {
      setSubmissionError('Approval Form / Letter ID is mandatory and cannot be empty or whitespace only.');
      return;
    }

    if (!letterFile || !letterFile.name) {
      setSubmissionError('Approval Form / Letter (PDF Document) is mandatory. Please upload a valid PDF document.');
      return;
    }

    setIsSubmitting(true);

    try {
      // Build formatted guest string for backwards compatibility
      let formattedGuestDetails = '';
      const gName = eventData.guestName || eventData.resourcePersonName || '';
      const gDesig = eventData.guestDesignation || eventData.resourcePersonDesignation || '';
      const gOrg = eventData.guestOrg || eventData.resourcePersonOrg || '';
      const gExtra = eventData.guestDetails || '';
      const parts = [gName, gDesig, gOrg, gExtra].filter(Boolean);
      formattedGuestDetails = parts.join(', ');

      // Derive fallback proposal title for IMPRESED / Recurring / Non-Recurring forms
      const resolvedTitle = title.trim() || (
        isImpresed
          ? `IMPRESED - ${formatMonthLabel(eventData.imprestMonth) || 'Monthly Requisition'}`
          : String(
              eventData.equipmentName ||
              eventData.furnitureType ||
              eventData.softwareName ||
              eventData.itemName ||
              eventData.serviceDescription ||
              eventData.activityTitle ||
              selectedSubCategoryName ||
              selectedCategoryName
            ).trim().slice(0, 120)
      );
      const resolvedProgramDate = hideStandardProgrammeHeader ? (programDate || null) : programDate;

      // Hackathon duration calculation and manual entry resolution
      const computedHackathonDuration = activeSchema.type === 'hackathon'
        ? calculateHackathonDuration(programDate, endDate, startTime, endTime)
        : null;

      const effectiveDurationHours = (activeSchema.type === 'hackathon' && hackathonDurationHours)
        ? Number(hackathonDurationHours)
        : (computedHackathonDuration?.isValid ? computedHackathonDuration.hours : null);

      const effectiveDurationText = effectiveDurationHours
        ? `${effectiveDurationHours} Hour${effectiveDurationHours === 1 ? '' : 's'}`
        : (computedHackathonDuration?.isValid ? computedHackathonDuration.displayText : null);

      if (!letterFile?.file) {
        setSubmissionError('The Approval Form / Letter PDF file could not be read. Please re-attach it.');
        setIsSubmitting(false);
        return;
      }

      const encodedDocuments = [];
      const letterBase64 = await readFileAsBase64(letterFile.file);
      encodedDocuments.push({
        documentType: 'approval_letter',
        letterId: trimmedLetterId,
        filename: letterFile.name,
        mimeType: letterFile.type || 'application/pdf',
        size: letterFile.size,
        base64: letterBase64
      });

      for (const extraFile of supportingFiles) {
        const extraBase64 = await readFileAsBase64(extraFile);
        encodedDocuments.push({
          documentType: 'supporting',
          letterId: trimmedLetterId,
          filename: extraFile.name,
          mimeType: extraFile.type,
          size: extraFile.size,
          base64: extraBase64
        });
      }

      // Document details metadata (Letter ID & PDF)
      const documentDetails = {
        letterId: trimmedLetterId,
        fileName: letterFile.name,
        fileSize: letterFile.size,
        fileType: letterFile.type || 'application/pdf',
        uploadedAt: letterFile.uploadedAt || new Date().toISOString(),
        hasDocument: true,
        documentCount: encodedDocuments.length,
        storageStatus: 'supabase_temp_pending_approval'
      };

      // Build rich, structured event details payload
      const richEventDetails = {
        schemaType: activeSchema.type,
        categoryName: selectedCategoryName,
        subCategoryName: selectedSubCategoryName,
        letterId: trimmedLetterId,
        documentDetails,
        programmeDetails: {
          title: resolvedTitle,
          programDate: resolvedProgramDate,
          endDate: endDate || null,
          startTime,
          endTime,
          durationHours: effectiveDurationHours,
          duration: effectiveDurationText,
          venue,
          programmeLevel,
          audiences: hideStandardProgrammeHeader ? [] : selectedAudiences,
          coordinator: {
            name: coordinatorName,
            designation: coordinatorDesignation,
            contact: coordinatorContact
          }
        },
        categoryDetails: {
          ...eventData,
          ...(activeSchema.type === 'hackathon' ? {
            hackathonDurationHours: effectiveDurationHours,
            durationHours: effectiveDurationHours,
            duration: effectiveDurationText
          } : {})
        },
        fundingSource,
        budgetRemarks: budgetRemarks.trim() || null,
        totalProposedAmount,
        amount: totalProposedAmount
      };

      const payload = {
        proposalId: proposalIdPreview,
        academicYearId: selectedAyId || currentAyObj.id,
        academicYear: selectedAcademicYearLabel,
        proposalDate: todayIso,
        facultyName: user?.name || 'Faculty Member',
        facultyEmail: user?.email || 'faculty@kongu.edu',
        category: selectedCategoryName,
        categoryId: selectedCategoryId,
        subCategory: availableSubcategories.length > 0 ? selectedSubCategoryName : '',
        subcategoryId: availableSubcategories.length > 0 ? (selectedSubCategoryId || null) : null,
        title: resolvedTitle,
        programDate: resolvedProgramDate,
        guestDetails: formattedGuestDetails,
        eventDetails: richEventDetails,
        amount: totalProposedAmount,
        documents: encodedDocuments
      };

      const result = await addProposal(payload);

      if (result.success) {
        setSubmittedProposal(result.proposal);
        setCurrentStep(3);
        setMaxStepReached(3);
      } else {
        setSubmissionError(result.error || 'Failed to submit proposal. Please check the entered data.');
      }
    } catch (err) {
      console.error('Submission error:', err);
      setSubmissionError(err.message || 'Error communicating with server during submission.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Reset form to start a new proposal
  const handleResetForm = () => {
    setTitle('');
    setProgramDate('');
    setEndDate('');
    setStartTime('10:00');
    setEndTime('12:30');
    setVenue('CC3 Seminar Hall');
    setSelectedAudiences(['Students (UG)']);
    setEventData({});
    setHackathonDurationHours('');
    setProposedAmount('');
    setBudgetRemarks('');
    setLetterId('');
    if (letterFile?.previewUrl) {
      try { URL.revokeObjectURL(letterFile.previewUrl); } catch { /* ignore */ }
    }
    setLetterFile(null);
    setSupportingFiles([]);
    setSubmittedProposal(null);
    setSubmissionError('');
    setCurrentStep(1);
    setMaxStepReached(1);
  };

  // Stepper click handler
  const handleStepClick = (stepId) => {
    if (stepId <= maxStepReached && !submittedProposal) {
      setCurrentStep(stepId);
    }
  };

  const handleContinueStep1 = () => {
    setCurrentStep(2);
    setMaxStepReached((prev) => Math.max(prev, 2));
  };

  const handleContinueStep2 = () => {
    const trimmedId = (letterId || '').trim();
    if (!trimmedId) {
      setSubmissionError('Approval Form / Letter ID is required and cannot be empty or whitespace only.');
      return;
    }
    if (!letterFile || !letterFile.name) {
      setSubmissionError('Approval Form / Letter (PDF Document) is mandatory. Please upload a valid PDF document.');
      return;
    }
    setSubmissionError('');
    setCurrentStep(3);
    setMaxStepReached((prev) => Math.max(prev, 3));
  };

  return (
    <FacultyLayout pageTitle="New Proposal">
      <div style={{ maxWidth: 1100, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Page Title & Session Indicator */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0, lineHeight: 1.25 }}>
              Submit Programme Budget Proposal
            </h1>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              CSE Department Budget Management
            </span>
          </div>
          {selectedAcademicYearLabel && (
            <span style={{ fontSize: 11.5, fontWeight: 700, padding: '4px 10px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)' }}>
              Session: {selectedAcademicYearLabel}
            </span>
          )}
        </div>

        {/* Horizontal 3-Step Progress Stepper */}
        <ProposalStepper
          currentStep={currentStep}
          onStepClick={handleStepClick}
          maxStepReached={maxStepReached}
          isSubmitted={Boolean(submittedProposal)}
        />

        {/* STEP CONTENT CONTAINER */}
        <div>
          {/* STEP 1: Academic Year & Category Selection */}
          {currentStep === 1 && (
            <Step1ProposalConfig
              academicYears={availableAcademicYears.length > 0 ? availableAcademicYears : academicYears}
              selectedAyId={selectedAyId}
              onAyChange={handleAyChange}
              submissionDateStr={submissionDateStr}
              categories={configuredCategories}
              categoriesLoading={categoriesLoading}
              categoriesError={categoriesError}
              onReloadCategories={() => loadCategoriesForAy(selectedAyId)}
              selectedCategoryId={selectedCategoryId}
              onCategoryChange={handleCategoryChange}
              availableSubcategories={availableSubcategories}
              subcategoriesLoading={subcategoriesLoading}
              subcategoriesError={subcategoriesError}
              selectedSubCategoryId={selectedSubCategoryId}
              onSubCategoryChange={handleSubCategoryChange}
              onContinue={handleContinueStep1}
            />
          )}

          {/* STEP 2: Proposal Details & Budget */}
          {currentStep === 2 && (
            <Step2ProposalDetailsAndBudget
              proposalIdPreview={proposalIdPreview}
              categoryName={selectedCategoryName}
              subCategoryName={selectedSubCategoryName}
              schema={activeSchema}
              title={title}
              onTitleChange={setTitle}
              programDate={programDate}
              onProgramDateChange={setProgramDate}
              endDate={endDate}
              onEndDateChange={setEndDate}
              startTime={startTime}
              onStartTimeChange={setStartTime}
              endTime={endTime}
              onEndTimeChange={setEndTime}
              venue={venue}
              onVenueChange={setVenue}
              programmeLevel={programmeLevel}
              onProgrammeLevelChange={setProgrammeLevel}
              selectedAudience={selectedAudiences[0] || ''}
              onAudienceChange={handleAudienceChange}
              selectedAudiences={selectedAudiences}
              onToggleAudience={handleToggleAudience}
              coordinatorName={coordinatorName}
              onCoordinatorNameChange={setCoordinatorName}
              coordinatorDesignation={coordinatorDesignation}
              onCoordinatorDesignationChange={setCoordinatorDesignation}
              coordinatorContact={coordinatorContact}
              onCoordinatorContactChange={setCoordinatorContact}
              hackathonDurationHours={hackathonDurationHours}
              onHackathonDurationHoursChange={setHackathonDurationHours}
              eventData={eventData}
              onEventDataChange={handleEventDataChange}
              academicYearLabel={selectedAcademicYearLabel}
              allocatedQuota={allocatedQuota}
              approvedCommittedExpenditure={approvedCommittedExpenditure}
              availableBalance={currentAvailableBalance}
              proposedAmount={proposedAmount}
              onProposedAmountChange={setProposedAmount}
              fundingCategory={selectedCategoryName}
              categoryBudget={selectedCategoryObj?.budget || selectedCategoryObj?.allocatedAmount || 0}
              fundingSource={fundingSource}
              budgetRemarks={budgetRemarks}
              onBudgetRemarksChange={setBudgetRemarks}
              letterId={letterId}
              onLetterIdChange={setLetterId}
              letterFile={letterFile}
              onLetterFileChange={setLetterFile}
              supportingFiles={supportingFiles}
              onSupportingFilesChange={setSupportingFiles}
              onBack={() => setCurrentStep(1)}
              onContinue={handleContinueStep2}
            />
          )}

          {/* STEP 3: Review & Submit */}
          {currentStep === 3 && (
            <Step3ReviewAndSubmit
              academicYearLabel={selectedAcademicYearLabel}
              submissionDateStr={submissionDateStr}
              categoryName={selectedCategoryName}
              subCategoryName={selectedSubCategoryName}
              proposalIdPreview={proposalIdPreview}
              schema={activeSchema}
              title={title}
              programDate={programDate}
              endDate={endDate}
              startTime={startTime}
              endTime={endTime}
              venue={venue}
              programmeLevel={programmeLevel}
              selectedAudiences={selectedAudiences}
              coordinatorName={coordinatorName}
              coordinatorDesignation={coordinatorDesignation}
              coordinatorContact={coordinatorContact}
              hackathonDurationHours={hackathonDurationHours}
              letterId={letterId}
              letterFile={letterFile}
              supportingFiles={supportingFiles}
              eventData={eventData}
              fundingSource={fundingSource}
              budgetRemarks={budgetRemarks}
              proposedAmount={totalProposedAmount}
              availableBalance={currentAvailableBalance}
              remainingBalance={remainingBalanceAfterProposal}
              isOverBudget={isOverBudget}
              isSubmitting={isSubmitting}
              error={submissionError}
              onEditStep={(stepNum) => setCurrentStep(stepNum)}
              onBack={() => setCurrentStep(2)}
              onSubmit={handleSubmitProposal}
              submittedProposal={submittedProposal}
              onResetForm={handleResetForm}
            />
          )}
        </div>
      </div>
    </FacultyLayout>
  );
};
