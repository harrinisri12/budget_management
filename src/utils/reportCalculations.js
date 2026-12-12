/**
 * Consolidated Association Expenses & Sustainable Development Goals (SDG) Report Utilities
 * Pure database-driven transformations, financial calculations, and A4 pagination.
 */

export const REPORT_LAYOUT = {
  pageWidth: 595.28, // A4 Portrait width in pt
  pageHeight: 841.89, // A4 Portrait height in pt
  marginX: 42,
  marginTop: 40,
  marginBottom: 42,
  firstPageHeaderHeight: 142, // Logo + Dept + Title + Subtitle + spacing before table
  tableHeaderHeight: 28,
  minRowHeight: 28,
  bodyFontSize: 9.5,
  bodyLineHeight: 13,
  cellPadX: 6,
  cellPadY: 7,
  columns: [
    { key: 'sNo', label: 'S.No', width: 38, pct: '7.4%', align: 'center' },
    { key: 'programDate', label: 'Program Date', width: 90, pct: '17.6%', align: 'center' },
    { key: 'programDetails', label: 'Program Details', width: 187.28, pct: '36.6%', align: 'left' },
    { key: 'billDate', label: 'Bill Date', width: 74, pct: '14.5%', align: 'center' },
    { key: 'amount', label: 'Amount', width: 64, pct: '12.5%', align: 'right' },
    { key: 'sdgTag', label: 'SDG', width: 58, pct: '11.4%', align: 'center' }
  ]
};

// Standard Adobe Helvetica glyph widths (in 1/1000 em) for ASCII 32..126
const HELVETICA_WIDTHS = {
  32: 278, 33: 278, 34: 355, 35: 556, 36: 556, 37: 889, 38: 667, 39: 191,
  40: 333, 41: 333, 42: 389, 43: 584, 44: 278, 45: 333, 46: 278, 47: 278,
  48: 556, 49: 556, 50: 556, 51: 556, 52: 556, 53: 556, 54: 556, 55: 556,
  56: 556, 57: 556, 58: 278, 59: 278, 60: 584, 61: 584, 62: 584, 63: 556,
  64: 1015, 65: 667, 66: 667, 67: 722, 68: 722, 69: 667, 70: 611, 71: 778,
  72: 722, 73: 278, 74: 500, 75: 667, 76: 556, 77: 833, 78: 722, 79: 778,
  80: 667, 81: 778, 82: 722, 83: 667, 84: 611, 85: 722, 86: 667, 87: 944,
  88: 667, 89: 667, 90: 611, 91: 278, 92: 278, 93: 278, 94: 469, 95: 556,
  96: 333, 97: 556, 98: 556, 99: 500, 100: 556, 101: 556, 102: 278, 103: 556,
  104: 556, 105: 222, 106: 222, 107: 500, 108: 222, 109: 833, 110: 556, 111: 556,
  112: 556, 113: 556, 114: 333, 115: 500, 116: 278, 117: 556, 118: 500, 119: 722,
  120: 500, 121: 500, 122: 500, 123: 334, 124: 260, 125: 334, 126: 584
};

/**
 * Sanitizes text to safe single-line printable characters for WinAnsi PDF fonts.
 */
export function sanitizeReportText(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/\r?\n+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u20B9/g, 'Rs. ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function measureHelveticaTextWidth(text, fontSize = 9.5, isBold = false) {
  const str = sanitizeReportText(text);
  let units = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    units += HELVETICA_WIDTHS[code] ?? 556;
  }
  const boldFactor = isBold ? 1.05 : 1.0;
  return (units / 1000) * fontSize * boldFactor;
}

export function wrapHelveticaText(text, fontSize, maxWidth) {
  const clean = sanitizeReportText(text);
  if (!clean) return ['—'];

  const safeWidth = Math.max(20, maxWidth - 2);
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  const pushSplitWord = (word) => {
    let chunk = '';
    for (let i = 0; i < word.length; i++) {
      const next = chunk + word[i];
      if (chunk && measureHelveticaTextWidth(next, fontSize) > safeWidth) {
        lines.push(chunk);
        chunk = word[i];
      } else {
        chunk = next;
      }
    }
    if (chunk) {
      current = chunk;
    }
  };

  for (const word of words) {
    if (!current) {
      if (measureHelveticaTextWidth(word, fontSize) <= safeWidth) {
        current = word;
      } else {
        pushSplitWord(word);
      }
      continue;
    }

    const candidate = `${current} ${word}`;
    if (measureHelveticaTextWidth(candidate, fontSize) <= safeWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = '';
      if (measureHelveticaTextWidth(word, fontSize) <= safeWidth) {
        current = word;
      } else {
        pushSplitWord(word);
      }
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines.length > 0 ? lines : ['—'];
}

export function formatNumberIndian(val) {
  if (val === null || val === undefined || val === '' || isNaN(Number(val))) return '0';
  const num = Number(val);
  const rounded = Number.isInteger(num) ? num : Number(num.toFixed(2));
  return rounded.toLocaleString('en-IN');
}

export function canonicalAcademicYear(raw) {
  if (!raw) return '';
  const match = String(raw).trim().match(/(\d{4})/);
  if (match) {
    const start = parseInt(match[1], 10);
    return `${start}-${start + 1}`;
  }
  return String(raw).trim().replace(/\s+/g, '').replace(/[–—/]/g, '-');
}

/**
 * Timezone-safe date parser returning DD.MM.YYYY.
 */
export function formatDateDDMMYYYY(rawDate) {
  if (!rawDate) return '—';
  const str = String(rawDate).trim();
  if (!str) return '—';

  if (/^\d{2}\.\d{2}\.\d{4}$/.test(str)) {
    return str;
  }

  // ISO date-only YYYY-MM-DD (avoid UTC shift)
  const isoDateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    return `${isoDateOnly[3]}.${isoDateOnly[2]}.${isoDateOnly[1]}`;
  }

  const parsed = new Date(str);
  if (isNaN(parsed.getTime())) {
    return str;
  }
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function parseSortableTimestamp(rawDate) {
  if (!rawDate) return Number.MAX_SAFE_INTEGER;
  const str = String(rawDate).trim();
  const isoDateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    return Date.UTC(Number(isoDateOnly[1]), Number(isoDateOnly[2]) - 1, Number(isoDateOnly[3]));
  }
  const t = new Date(str).getTime();
  return isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
}

export function resolveActiveAcademicYear(academicYears = []) {
  if (!Array.isArray(academicYears) || academicYears.length === 0) return null;
  return (
    academicYears.find((ay) => ay?.isActive || String(ay?.status || '').toUpperCase() === 'ACTIVE') ||
    academicYears[0]
  );
}

/**
 * Enriches proposals with their active settlement records (without duplicates).
 */
export function mergeProposalsWithSettlements(proposals = [], settlements = []) {
  const byPropId = new Map();
  (settlements || []).forEach((s) => {
    if (!s?.proposalId) return;
    if (!byPropId.has(s.proposalId) || s.isActive) {
      byPropId.set(s.proposalId, s);
    }
  });

  const seenProposalIds = new Set();
  const merged = [];

  (proposals || []).forEach((p) => {
    const key = p?.dbId || p?.id;
    if (!key || seenProposalIds.has(key)) return;
    seenProposalIds.add(key);

    const s = byPropId.get(key);
    if (!s) {
      merged.push(p);
      return;
    }

    merged.push({
      ...p,
      settlementId: s.id,
      settlementWorkflowStatus: s.status,
      settlementSubmittedAt: s.submittedAt,
      settlementAcceptedAt: s.acceptedAt,
      settlementActualAmount: s.actualAmount
    });
  });

  return merged;
}

/**
 * Determines whether a proposal is approved (non-cancelled, non-pending, non-rejected)
 * and resolves its exact expenditure amount:
 * - Settled (Accepted settlement): actual settlement amount replaces approved amount
 *   (equal = no change, less = excess returned, greater = additional deducted).
 * - Approved & unsettled (including Pending Admin Review settlement): approved proposal amount.
 */
export function resolveProposalExpenditure(proposal) {
  if (!proposal) return { included: false, amount: 0, isSettled: false };

  const statusLower = String(proposal.status || '').trim().toLowerCase();
  const cancelLower = String(proposal.cancellationStatus || '').trim().toLowerCase();
  if (statusLower === 'cancelled' || cancelLower === 'approved') {
    return { included: false, amount: 0, isSettled: false };
  }

  if (!['approved', 'accepted', 'settled'].includes(statusLower)) {
    return { included: false, amount: 0, isSettled: false };
  }

  const wfLower = String(proposal.settlementWorkflowStatus || '').trim().toLowerCase();
  const ssLower = String(proposal.settlementStatus || proposal.settlement_status || '').trim().toLowerCase();
  const isSettled = wfLower === 'accepted' || ssLower === 'settled' || statusLower === 'settled';

  if (isSettled) {
    const rawSettled = proposal.settlementActualAmount ?? proposal.settlementAmount ?? proposal.settlement_amount;
    if (rawSettled !== null && rawSettled !== undefined && !isNaN(Number(rawSettled))) {
      return { included: true, amount: Number(rawSettled), isSettled: true };
    }
  }

  const approvedAmt = Number(proposal.approvedAmount ?? proposal.approved_amount ?? proposal.amount ?? 0);
  return {
    included: true,
    amount: isNaN(approvedAmt) ? 0 : approvedAmt,
    isSettled: false
  };
}

function resolveSdgTag(proposal) {
  const explicit =
    proposal?.eventDetails?.sdgTag ||
    proposal?.eventDetails?.programmeDetails?.sdgTag ||
    proposal?.sdgTag;
  if (explicit && String(explicit).trim()) {
    return String(explicit).trim();
  }

  const contextText = [
    proposal?.subCategory,
    proposal?.category,
    proposal?.title,
    proposal?.eventDetails?.subCategoryName
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (contextText.includes('gender') || contextText.includes('women') || contextText.includes('equality')) {
    return 'SDG-5';
  }
  if (
    contextText.includes('interview') ||
    contextText.includes('coding') ||
    contextText.includes('hackathon') ||
    contextText.includes('internship') ||
    contextText.includes('placement')
  ) {
    return 'SDG-8';
  }
  if (
    contextText.includes('orientation') ||
    contextText.includes('valedictory') ||
    contextText.includes('inauguration') ||
    contextText.includes('faculty') ||
    contextText.includes('fdp') ||
    contextText.includes('workshop') ||
    contextText.includes('guest lecture') ||
    contextText.includes('alumini') ||
    contextText.includes('alumni')
  ) {
    return 'SDG-4';
  }
  return 'SDG-9';
}

/**
 * Builds the single consolidated Association Expenses & SDG report dataset
 * strictly from database records for the active academic year.
 */
export function buildAssociationExpensesReport({
  academicYear = null,
  proposals = [],
  settlements = []
}) {
  if (!academicYear) {
    return {
      academicYearLabel: '',
      rows: [],
      totalAmount: 0,
      count: 0,
      pages: []
    };
  }

  const ayLabel = canonicalAcademicYear(academicYear.academicYear || academicYear.name || '');
  const ayId = academicYear.id;
  const merged = mergeProposalsWithSettlements(proposals, settlements);

  const yearFiltered = merged.filter((p) => {
    const pAyId = p.academicYearId || p.academic_year_id;
    if (ayId && pAyId) {
      return pAyId === ayId;
    }
    const pAyCanon = canonicalAcademicYear(p.academicYear || '');
    return Boolean(ayLabel && pAyCanon && pAyCanon === ayLabel);
  });

  const eligibleItems = [];
  for (const p of yearFiltered) {
    const { included, amount, isSettled } = resolveProposalExpenditure(p);
    if (!included) continue;

    const progDetails = p.eventDetails?.programmeDetails || {};
    const docDetails = p.eventDetails?.documentDetails || {};

    const startDateRaw = progDetails.programDate || p.programDate || p.proposalDate || p.createdAt;
    const endDateRaw = progDetails.endDate;

    let programDateText = '—';
    if (startDateRaw && endDateRaw && formatDateDDMMYYYY(startDateRaw) !== formatDateDDMMYYYY(endDateRaw)) {
      programDateText = `${formatDateDDMMYYYY(startDateRaw)} to ${formatDateDDMMYYYY(endDateRaw)}`;
    } else if (startDateRaw) {
      programDateText = formatDateDDMMYYYY(startDateRaw);
    }

    const billDateRaw = isSettled
      ? (p.settlementAcceptedAt || p.settledAt || p.settlementSubmittedAt || p.acceptedAt || p.proposalDate)
      : (p.acceptedAt || docDetails.uploadedAt || p.proposalDate);

    const programDetailsText = sanitizeReportText(
      progDetails.title || p.title || 'Department Program'
    );

    eligibleItems.push({
      proposalId: p.dbId || p.id,
      proposalNumber: p.proposalNumber || p.id,
      sortTime: parseSortableTimestamp(startDateRaw || p.acceptedAt || p.createdAt),
      programDate: programDateText,
      programDetails: programDetailsText,
      billDate: formatDateDDMMYYYY(billDateRaw),
      amount,
      amountFormatted: formatNumberIndian(amount),
      sdgTag: sanitizeReportText(resolveSdgTag(p))
    });
  }

  eligibleItems.sort((a, b) => {
    if (a.sortTime !== b.sortTime) return a.sortTime - b.sortTime;
    return String(a.proposalNumber).localeCompare(String(b.proposalNumber));
  });

  const rows = eligibleItems.map((item, idx) => ({
    ...item,
    sNo: idx + 1
  }));

  const totalAmount = rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const reportBase = {
    academicYearLabel: ayLabel,
    rows,
    totalAmount,
    totalAmountFormatted: formatNumberIndian(totalAmount),
    count: rows.length
  };

  return {
    ...reportBase,
    pages: paginateAssociationReport(reportBase)
  };
}

/**
 * Splits rows into A4 pages matching exact PDF geometry so Preview and PDF match page-for-page.
 */
export function paginateAssociationReport({ rows = [], academicYearLabel = '' }) {
  const {
    pageHeight,
    marginTop,
    marginBottom,
    firstPageHeaderHeight,
    tableHeaderHeight,
    minRowHeight,
    bodyFontSize,
    bodyLineHeight,
    cellPadX,
    cellPadY,
    columns
  } = REPORT_LAYOUT;

  const colMap = Object.fromEntries(columns.map((c) => [c.key, c]));

  const firstPageAvailable = pageHeight - marginTop - marginBottom - firstPageHeaderHeight;
  const nextPageAvailable = pageHeight - marginTop - marginBottom;

  if (!rows || rows.length === 0) {
    return [
      {
        pageNumber: 1,
        isFirstPage: true,
        isLastPage: true,
        academicYearLabel,
        rows: [],
        showTotalRow: false
      }
    ];
  }

  const measuredRows = rows.map((row) => {
    const programDateLines = wrapHelveticaText(
      row.programDate,
      bodyFontSize,
      colMap.programDate.width - cellPadX * 2
    );
    const programDetailLines = wrapHelveticaText(
      row.programDetails,
      bodyFontSize,
      colMap.programDetails.width - cellPadX * 2
    );
    const sdgLines = wrapHelveticaText(
      row.sdgTag,
      bodyFontSize,
      colMap.sdgTag.width - cellPadX * 2
    );

    const maxLines = Math.max(
      1,
      programDateLines.length,
      programDetailLines.length,
      sdgLines.length
    );
    const rowHeight = Math.max(minRowHeight, maxLines * bodyLineHeight + cellPadY * 2);

    return {
      ...row,
      programDateLines,
      programDetailLines,
      sdgLines,
      rowHeight
    };
  });

  const pages = [];
  let currentRows = [];
  let currentPageNum = 1;
  let usedHeight = tableHeaderHeight;
  let maxAvailable = firstPageAvailable;

  for (const mRow of measuredRows) {
    if (currentRows.length > 0 && usedHeight + mRow.rowHeight > maxAvailable) {
      pages.push({
        pageNumber: currentPageNum,
        isFirstPage: currentPageNum === 1,
        isLastPage: false,
        academicYearLabel,
        rows: currentRows,
        showTotalRow: false
      });
      currentPageNum += 1;
      currentRows = [];
      usedHeight = tableHeaderHeight;
      maxAvailable = nextPageAvailable;
    }

    currentRows.push(mRow);
    usedHeight += mRow.rowHeight;
  }

  // Check if Total row fits on the final page
  const totalRowHeight = minRowHeight;
  if (currentRows.length > 0 && usedHeight + totalRowHeight > maxAvailable) {
    pages.push({
      pageNumber: currentPageNum,
      isFirstPage: currentPageNum === 1,
      isLastPage: false,
      academicYearLabel,
      rows: currentRows,
      showTotalRow: false
    });
    currentPageNum += 1;
    currentRows = [];
  }

  pages.push({
    pageNumber: currentPageNum,
    isFirstPage: currentPageNum === 1,
    isLastPage: true,
    academicYearLabel,
    rows: currentRows,
    showTotalRow: true
  });

  return pages;
}
