import React, { useState, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { HodLayout } from '../components/layout/HodLayout';
import { useBudget } from '../context/BudgetContext';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Modal } from '../components/common/Modal';
import { TableSkeleton } from '../components/common/Skeleton';
import {
  Search,
  Eye,
  Download,
  FileText,
  ArrowLeft,
  CalendarDays,
  Receipt,
  Clock,
  CheckCircle2,
  Building2,
  UserCheck,
  MapPin
} from 'lucide-react';

const formatCurrency = (val) => {
  if (val === null || val === undefined || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  return num < 0
    ? `-₹${Math.abs(num).toLocaleString('en-IN')}`
    : `₹${num.toLocaleString('en-IN')}`;
};

const formatDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatDateTime = (val) => {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

export const HodEventsPage = () => {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const {
    proposals,
    settlements,
    academicYears,
    categories,
    loading,
    getProposalDocumentUrl,
    getSettlementDocumentUrl
  } = useBudget();

  const [searchTerm, setSearchTerm] = useState('');
  const [ayFilter, setAyFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [docLoadingKey, setDocLoadingKey] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);

  const closePreviewDoc = () => {
    if (previewDoc?.isObjectUrl && previewDoc?.url) {
      try {
        URL.revokeObjectURL(previewDoc.url);
      } catch {
        /* ignore */
      }
    }
    setPreviewDoc(null);
  };

  // Map settlements by proposalId for fast lookup
  const settlementByProposalId = useMemo(() => {
    const map = new Map();
    (settlements || []).forEach((s) => {
      if (s.proposalId) {
        map.set(String(s.proposalId), s);
      }
    });
    return map;
  }, [settlements]);

  // Map academicYearId -> academic year label
  const ayLabelMap = useMemo(() => {
    const map = new Map();
    (academicYears || []).forEach((ay) => {
      const label = ay.name || ay.academicYear || `${ay.startYear} - ${ay.endYear}`;
      map.set(String(ay.id), label);
    });
    return map;
  }, [academicYears]);

  // Exclude Cancelled events and Rejected proposals (never mutate DB)
  const eligibleEvents = useMemo(() => {
    return (proposals || [])
      .filter((p) => {
        const normStatus = String(p.status || '').trim().toLowerCase();
        return normStatus !== 'cancelled' && normStatus !== 'canceled' && normStatus !== 'rejected';
      })
      .map((p) => {
        const propKey = String(p.dbId || p.id);
        const linkedSettlement = settlementByProposalId.get(propKey) || null;
        const ayLabel =
          ayLabelMap.get(String(p.academicYearId)) ||
          p.academicYear ||
          '—';
        const isSettled =
          p.settlementWorkflowStatus === 'Accepted' ||
          String(p.settlementStatus || p.settlement_status || '').toLowerCase() === 'settled' ||
          linkedSettlement?.status === 'Accepted';
        const isPendingSettlement =
          !isSettled &&
          (p.settlementWorkflowStatus === 'Pending Admin Review' ||
            String(p.settlementStatus || p.settlement_status || '').toLowerCase() === 'pending_settlement' ||
            linkedSettlement?.status === 'Pending Admin Review');
        const settlementAmt =
          linkedSettlement?.actualAmount ??
          p.settlementActualAmount ??
          p.settlementAmount ??
          null;

        return {
          ...p,
          propKey,
          refId: p.proposalNumber || p.proposalId || p.id,
          ayLabel,
          eventDate: p.programDate || p.eventDate || p.date || p.proposalDate || p.createdAt,
          linkedSettlement,
          isSettled,
          isPendingSettlement,
          settlementAmt
        };
      });
  }, [proposals, settlementByProposalId, ayLabelMap]);

  // Distinct category options for filter
  const categoryOptions = useMemo(() => {
    const names = new Set();
    (categories || []).forEach((c) => {
      if (c.name) names.add(c.name);
    });
    eligibleEvents.forEach((ev) => {
      if (ev.category) names.add(ev.category);
    });
    return Array.from(names).sort();
  }, [categories, eligibleEvents]);

  // Filtered list for All Events table
  const filteredEvents = useMemo(() => {
    return eligibleEvents.filter((ev) => {
      if (ayFilter !== 'All' && String(ev.academicYearId) !== String(ayFilter) && ev.ayLabel !== ayFilter) {
        return false;
      }
      if (categoryFilter !== 'All' && ev.category !== categoryFilter) {
        return false;
      }
      if (statusFilter !== 'All') {
        const normStatus = String(ev.status || '').toLowerCase();
        if (statusFilter === 'Pending' && normStatus !== 'pending' && normStatus !== 'under review') {
          return false;
        }
        if (statusFilter === 'Approved' && normStatus !== 'accepted' && normStatus !== 'approved') {
          return false;
        }
        if (statusFilter === 'Settled' && !ev.isSettled) {
          return false;
        }
        if (statusFilter === 'Pending Settlement' && !ev.isPendingSettlement) {
          return false;
        }
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const matchesTitle = String(ev.title || '').toLowerCase().includes(q);
        const matchesRef = String(ev.refId || '').toLowerCase().includes(q);
        if (!matchesTitle && !matchesRef) return false;
      }
      return true;
    });
  }, [eligibleEvents, ayFilter, categoryFilter, statusFilter, searchTerm]);

  // Selected event when viewing /hod/events/:eventId
  const selectedEvent = useMemo(() => {
    if (!eventId) return null;
    const decoded = decodeURIComponent(eventId);
    return (
      eligibleEvents.find(
        (ev) =>
          String(ev.propKey) === decoded ||
          String(ev.id) === decoded ||
          String(ev.refId) === decoded
      ) || null
    );
  }, [eventId, eligibleEvents]);

  const handleProposalDocAction = async (proposalId, doc, download = false) => {
    setDocLoadingKey(`prop:${doc.id}:${download ? 'dl' : 'view'}`);
    try {
      const res = await getProposalDocumentUrl(proposalId, doc.id, { download });
      if (res?.success && res.url) {
        if (download) {
          const a = document.createElement('a');
          a.href = res.url;
          a.download = doc.driveFilename || doc.originalFilename || 'proposal-document.pdf';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          if (res.isObjectUrl) {
            setTimeout(() => {
              try { URL.revokeObjectURL(res.url); } catch { /* ignore */ }
            }, 10000);
          }
        } else {
          closePreviewDoc();
          setPreviewDoc({
            url: res.url,
            isObjectUrl: res.isObjectUrl,
            filename: doc.driveFilename || doc.originalFilename || 'Proposal Document',
            mimeType: doc.mimeType || res.mimeType
          });
        }
      }
    } finally {
      setDocLoadingKey(null);
    }
  };

  const handleSettlementDocAction = async (settlementId, doc, download = false) => {
    setDocLoadingKey(`set:${doc.id}:${download ? 'dl' : 'view'}`);
    try {
      const res = await getSettlementDocumentUrl(settlementId, doc.id, { download });
      if (res?.success && res.url) {
        if (download) {
          const a = document.createElement('a');
          a.href = res.url;
          a.download = doc.driveFilename || doc.originalFilename || 'settlement-document';
          if (!res.isObjectUrl) {
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
          }
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          if (res.isObjectUrl) {
            setTimeout(() => {
              try { URL.revokeObjectURL(res.url); } catch { /* ignore */ }
            }, 10000);
          }
        } else {
          closePreviewDoc();
          setPreviewDoc({
            url: res.url,
            isObjectUrl: res.isObjectUrl,
            filename: doc.driveFilename || doc.originalFilename || 'Settlement Document',
            mimeType: doc.mimeType || res.mimeType
          });
        }
      }
    } finally {
      setDocLoadingKey(null);
    }
  };

  // Dedicated Event Details View
  if (eventId) {
    if (loading && !selectedEvent) {
      return (
        <HodLayout pageTitle="Event Details">
          <div className="cbm-card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
            Loading event details...
          </div>
        </HodLayout>
      );
    }

    if (!selectedEvent) {
      return (
        <HodLayout pageTitle="Event Details">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Button
              type="button"
              variant="outline"
              icon={ArrowLeft}
              onClick={() => navigate('/hod/events')}
              style={{ alignSelf: 'flex-start', height: 34, fontSize: 12.5 }}
            >
              Back to All Events
            </Button>
            <div className="cbm-card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              Event not found or unavailable for HOD view.
            </div>
          </div>
        </HodLayout>
      );
    }

    const s = selectedEvent.linkedSettlement;
    const approvedBudget = s?.approvedAmount ?? selectedEvent.approvedAmount ?? selectedEvent.amount ?? 0;
    const actualExp = s?.actualAmount ?? selectedEvent.settlementActualAmount ?? selectedEvent.settlementAmount ?? null;
    const remainingAmt = actualExp != null ? Number(approvedBudget) - Number(actualExp) : null;
    const proposalDocs = Array.isArray(selectedEvent.documents) ? selectedEvent.documents : [];
    const settlementDocs = Array.isArray(s?.documents) ? s.documents : [];

    // Build chronological Event History
    const historyItems = [
      {
        label: 'Proposal Submitted',
        timestamp: selectedEvent.createdAt || selectedEvent.proposalDate,
        detail: `Submitted by ${selectedEvent.facultyName || 'Faculty Member'} for ${formatCurrency(selectedEvent.amount)}`
      }
    ];
    if (selectedEvent.acceptedAt || ['accepted', 'approved'].includes(String(selectedEvent.status || '').toLowerCase())) {
      historyItems.push({
        label: 'Proposal Approved',
        timestamp: selectedEvent.acceptedAt,
        detail: `Approved amount: ${formatCurrency(selectedEvent.approvedAmount ?? selectedEvent.amount)}`
      });
    }
    if (s?.submittedAt || selectedEvent.settlementSubmittedAt) {
      historyItems.push({
        label: 'Settlement Submitted',
        timestamp: s?.submittedAt || selectedEvent.settlementSubmittedAt,
        detail: `Claimed expenditure: ${formatCurrency(s?.actualAmount ?? selectedEvent.settlementActualAmount ?? selectedEvent.settlementAmount)}`
      });
    }
    if (s?.reviewedAt || selectedEvent.settlementAcceptedAt || selectedEvent.isSettled) {
      historyItems.push({
        label: 'Settlement Verified',
        timestamp: s?.reviewedAt || selectedEvent.settlementAcceptedAt,
        detail: `Finalized expenditure: ${formatCurrency(actualExp)}`
      });
    }

    return (
      <HodLayout pageTitle="Event Details">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Top Bar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Button
                type="button"
                variant="outline"
                icon={ArrowLeft}
                onClick={() => navigate('/hod/events')}
                style={{ height: 34, fontSize: 12.5 }}
              >
                Back to All Events
              </Button>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', fontFamily: 'monospace' }}>
                  {selectedEvent.refId}
                </div>
                <h1 style={{ fontSize: 19, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
                  {selectedEvent.title}
                </h1>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Badge status={selectedEvent.status} />
              {selectedEvent.isSettled && (
                <span style={{ fontSize: 11, fontWeight: 700, color: '#0369A1', backgroundColor: '#E0F2FE', padding: '3px 8px', borderRadius: 4 }}>
                  Settled
                </span>
              )}
            </div>
          </div>

          {/* A. Event Information */}
          <section className="cbm-section">
            <div className="cbm-section-header">
              <div>
                <h2 className="cbm-section-title">Event Information</h2>
                <p className="cbm-section-subtitle">Core event metadata and coordinator details</p>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 16 }}>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Reference ID</span>
                <p style={{ fontSize: 13, fontWeight: 700, fontFamily: 'monospace', color: 'var(--primary)', margin: '2px 0 0 0' }}>{selectedEvent.refId}</p>
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Event Name</span>
                <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>{selectedEvent.title}</p>
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Category</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                  {selectedEvent.category || '—'}{selectedEvent.subCategory ? ` / ${selectedEvent.subCategory}` : ''}
                </p>
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Academic Year</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>{selectedEvent.ayLabel}</p>
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Event Date</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '2px 0 0 0', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <CalendarDays size={13} style={{ color: 'var(--gold)' }} />
                  {formatDate(selectedEvent.eventDate)}
                </p>
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Venue</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '2px 0 0 0', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <MapPin size={13} style={{ color: 'var(--slate-400)' }} />
                  {selectedEvent.venue || selectedEvent.location || '—'}
                </p>
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Event Coordinator</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '2px 0 0 0', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <UserCheck size={13} style={{ color: 'var(--slate-400)' }} />
                  {selectedEvent.facultyName || 'Faculty Coordinator'}
                </p>
                {selectedEvent.facultyEmail && (
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{selectedEvent.facultyEmail}</span>
                )}
              </div>
              {(() => {
                const rawAud = selectedEvent.eventDetails?.audiences ?? selectedEvent.eventDetails?.audience;
                const audText = Array.isArray(rawAud) ? rawAud.filter(Boolean).join(', ') : (rawAud || '');
                if (!audText) return null;
                return (
                  <div>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Intended Target Audience</span>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                      {audText}
                    </p>
                  </div>
                );
              })()}
              <div style={{ gridColumn: '1 / -1' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Event Description</span>
                <p style={{ fontSize: 13, color: 'var(--text-body)', margin: '4px 0 0 0', lineHeight: 1.5 }}>
                  {selectedEvent.description || selectedEvent.objectives || selectedEvent.remarks || 'No description provided.'}
                </p>
              </div>
            </div>
          </section>

          {/* B. Proposal Details */}
          <section className="cbm-section">
            <div className="cbm-section-header">
              <div>
                <h2 className="cbm-section-title">Proposal Details</h2>
                <p className="cbm-section-subtitle">Proposed budget, remarks, and uploaded proposal documents</p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 16, marginBottom: 16 }}>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Proposed Budget</span>
                <p style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                  {formatCurrency(selectedEvent.amount)}
                </p>
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Approved Budget</span>
                <p style={{ fontSize: 15, fontWeight: 700, color: 'var(--success-text)', margin: '2px 0 0 0' }}>
                  {['accepted', 'approved'].includes(String(selectedEvent.status || '').toLowerCase()) || selectedEvent.isSettled
                    ? formatCurrency(approvedBudget)
                    : 'Pending Approval'}
                </p>
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Proposal Remarks</span>
                <p style={{ fontSize: 13, color: 'var(--text-body)', margin: '2px 0 0 0' }}>
                  {selectedEvent.adminRemarks || selectedEvent.remarks || '—'}
                </p>
              </div>
            </div>

            {Array.isArray(selectedEvent.budgetBreakdown) && selectedEvent.budgetBreakdown.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
                  Budget Breakdown
                </span>
                <div className="cbm-table-container">
                  <table className="cbm-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th style={{ textAlign: 'right' }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedEvent.budgetBreakdown.map((item, idx) => (
                        <tr key={idx}>
                          <td>{item.description || item.name || item.item || `Item ${idx + 1}`}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatCurrency(item.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: 8 }}>
                Uploaded Proposal Documents ({proposalDocs.length})
              </span>
              {proposalDocs.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: 0 }}>No proposal documents uploaded.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {proposalDocs.map((doc) => (
                    <div
                      key={doc.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border)',
                        backgroundColor: 'var(--bg-page)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <FileText size={16} style={{ color: 'var(--primary)' }} />
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)' }}>
                            {doc.driveFilename || doc.originalFilename || 'Proposal Document'}
                          </div>
                          {doc.fileSize && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {(Number(doc.fileSize) / 1024).toFixed(1)} KB
                            </div>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Button
                          type="button"
                          variant="outline"
                          icon={Eye}
                          isLoading={docLoadingKey === `prop:${doc.id}:view`}
                          onClick={() => handleProposalDocAction(selectedEvent.propKey, doc, false)}
                          style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                        >
                          Preview
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          icon={Download}
                          isLoading={docLoadingKey === `prop:${doc.id}:dl`}
                          onClick={() => handleProposalDocAction(selectedEvent.propKey, doc, true)}
                          style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                        >
                          Download
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* C. Settlement Details */}
          <section className="cbm-section">
            <div className="cbm-section-header">
              <div>
                <h2 className="cbm-section-title">Settlement Details</h2>
                <p className="cbm-section-subtitle">Actual expenditure, remaining balance, and supporting bills</p>
              </div>
              {s?.status && <Badge status={s.status} />}
            </div>

            {!s && actualExp == null ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
                Settlement has not been submitted for this event yet.
              </p>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 16, marginBottom: 16 }}>
                  <div>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Approved Budget</span>
                    <p style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                      {formatCurrency(approvedBudget)}
                    </p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Actual Expenditure</span>
                    <p style={{ fontSize: 15, fontWeight: 700, color: '#0369A1', margin: '2px 0 0 0' }}>
                      {formatCurrency(actualExp)}
                    </p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Remaining Amount</span>
                    <p style={{ fontSize: 15, fontWeight: 700, color: remainingAmt >= 0 ? 'var(--success-text)' : 'var(--danger-text)', margin: '2px 0 0 0' }}>
                      {formatCurrency(remainingAmt)}
                    </p>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Settlement Remarks</span>
                    <p style={{ fontSize: 13, color: 'var(--text-body)', margin: '2px 0 0 0' }}>
                      {s?.adminRemarks || s?.facultyRemarks || selectedEvent.settlementAdminRemarks || selectedEvent.settlementFacultyRemarks || '—'}
                    </p>
                  </div>
                </div>

                {Array.isArray(s?.expenseBreakdown) && s.expenseBreakdown.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: 6 }}>
                      Expense Breakdown
                    </span>
                    <div className="cbm-table-container">
                      <table className="cbm-table">
                        <thead>
                          <tr>
                            <th>Particulars</th>
                            <th style={{ textAlign: 'right' }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.expenseBreakdown.map((item, idx) => (
                            <tr key={idx}>
                              <td>{item.description || item.name || item.item || `Expense ${idx + 1}`}</td>
                              <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatCurrency(item.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: 8 }}>
                    Uploaded Bills &amp; Supporting Documents ({settlementDocs.length})
                  </span>
                  {settlementDocs.length === 0 ? (
                    <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: 0 }}>No settlement bills uploaded.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {settlementDocs.map((doc) => (
                        <div
                          key={doc.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: 10,
                            padding: '10px 12px',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border)',
                            backgroundColor: 'var(--bg-page)'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Receipt size={16} style={{ color: '#0369A1' }} />
                            <div>
                              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)' }}>
                                {doc.driveFilename || doc.originalFilename || 'Supporting Bill'}
                              </div>
                              {doc.fileSize && (
                                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                  {(Number(doc.fileSize) / 1024).toFixed(1)} KB
                                </div>
                              )}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Button
                              type="button"
                              variant="outline"
                              icon={Eye}
                              isLoading={docLoadingKey === `set:${doc.id}:view`}
                              onClick={() => handleSettlementDocAction(s.id, doc, false)}
                              style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                            >
                              Preview
                            </Button>
                            <Button
                              type="button"
                              variant="primary"
                              icon={Download}
                              isLoading={docLoadingKey === `set:${doc.id}:dl`}
                              onClick={() => handleSettlementDocAction(s.id, doc, true)}
                              style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                            >
                              Download
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* D. Event History */}
          <section className="cbm-section">
            <div className="cbm-section-header">
              <div>
                <h2 className="cbm-section-title">Event History</h2>
                <p className="cbm-section-subtitle">Audit timeline of proposal and settlement milestones</p>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {historyItems.map((h, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    paddingBottom: idx < historyItems.length - 1 ? 12 : 0,
                    borderBottom: idx < historyItems.length - 1 ? '1px solid var(--border-subtle)' : 'none'
                  }}
                >
                  <div style={{ width: 28, height: 28, borderRadius: '50%', backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    {idx === historyItems.length - 1 ? <CheckCircle2 size={14} /> : <Clock size={14} />}
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-heading)' }}>{h.label}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-body)', marginTop: 2 }}>{h.detail}</div>
                    {h.timestamp && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                        {formatDateTime(h.timestamp)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Document Preview Modal */}
        <Modal
          isOpen={!!previewDoc}
          onClose={closePreviewDoc}
          title={previewDoc?.filename || 'Document Preview'}
          maxWidth="820px"
        >
          {previewDoc && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {String(previewDoc.mimeType || '').startsWith('image/') ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.filename}
                  style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: 'var(--radius-sm)' }}
                />
              ) : (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.filename}
                  style={{ width: '100%', height: '70vh', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}
                />
              )}
            </div>
          )}
        </Modal>
      </HodLayout>
    );
  }

  // All Events Table View
  return (
    <HodLayout pageTitle="All Events">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <Building2 size={14} style={{ color: 'var(--gold)' }} />
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gold-text)', letterSpacing: '0.04em' }}>
              HOD PORTAL
            </span>
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
            All Department Events
          </h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
            Consolidated view of active, approved, pending, and settled CSE department events.
          </p>
        </div>

        <section className="cbm-section">
          {/* Search & Filters */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 10, marginBottom: 14 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
              <input
                type="text"
                placeholder="Search Event Name or Reference ID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="cbm-input"
                style={{ height: 34, paddingLeft: 32, fontSize: 12.5 }}
              />
            </div>

            <select
              value={ayFilter}
              onChange={(e) => setAyFilter(e.target.value)}
              className="cbm-select"
              style={{ height: 34, fontSize: 12.5 }}
            >
              <option value="All">All Academic Years</option>
              {(academicYears || []).map((ay) => {
                const label = ay.name || ay.academicYear || `${ay.startYear} - ${ay.endYear}`;
                return (
                  <option key={ay.id} value={ay.id}>
                    {label}
                  </option>
                );
              })}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="cbm-select"
              style={{ height: 34, fontSize: 12.5 }}
            >
              <option value="All">All Categories</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="cbm-select"
              style={{ height: 34, fontSize: 12.5 }}
            >
              <option value="All">All Event Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="Pending Settlement">Pending Settlement Review</option>
              <option value="Settled">Settled</option>
            </select>
          </div>

          <div className="cbm-table-container">
            <table className="cbm-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ padding: '10px 8px' }}>Reference ID</th>
                  <th style={{ padding: '10px 8px' }}>Event Name</th>
                  <th style={{ padding: '10px 8px' }}>Category</th>
                  <th style={{ padding: '10px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>Academic Year</th>
                  <th style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>Event Date</th>
                  <th style={{ padding: '10px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>Proposal Amount</th>
                  <th style={{ padding: '10px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>Settlement Amount</th>
                  <th style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>Event Status</th>
                  <th style={{ padding: '10px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton rows={5} columns={9} />
                ) : filteredEvents.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: '20px 14px', color: 'var(--text-muted)' }}>
                      No eligible events match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredEvents.map((ev) => (
                    <tr key={ev.propKey}>
                      <td
                        style={{
                          padding: '10px 8px',
                          fontWeight: 700,
                          fontFamily: 'monospace',
                          color: 'var(--primary)',
                          fontSize: 11.5,
                          lineHeight: 1.35,
                          overflowWrap: 'break-word',
                          wordBreak: 'normal'
                        }}
                      >
                        {ev.refId}
                      </td>
                      <td style={{ padding: '10px 8px', overflowWrap: 'break-word', wordBreak: 'normal' }}>
                        <div style={{ fontWeight: 600, color: 'var(--text-heading)', lineHeight: 1.35 }}>
                          {ev.title}
                        </div>
                        {ev.facultyName && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            {ev.facultyName}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 8px', overflowWrap: 'break-word', wordBreak: 'normal' }}>
                        <div style={{ fontWeight: 600, lineHeight: 1.35 }}>{ev.category || '—'}</div>
                        {ev.subCategory && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            {ev.subCategory}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 8px', whiteSpace: 'nowrap', textAlign: 'center' }}>
                        {ev.ayLabel}
                      </td>
                      <td style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>
                        {formatDate(ev.eventDate)}
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, color: 'var(--text-heading)', whiteSpace: 'nowrap' }}>
                        {formatCurrency(ev.amount)}
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, color: ev.settlementAmt != null ? '#0369A1' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {ev.settlementAmt != null ? formatCurrency(ev.settlementAmt) : '—'}
                      </td>
                      <td style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, whiteSpace: 'nowrap' }}>
                          <Badge status={ev.status} />
                          {ev.isSettled ? (
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#0369A1' }}>Settled</span>
                          ) : ev.isPendingSettlement ? (
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#92400E' }}>Settlement Review</span>
                          ) : null}
                        </div>
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <Button
                          type="button"
                          variant="outline"
                          icon={Eye}
                          onClick={() => navigate(`/hod/events/${encodeURIComponent(ev.propKey)}`)}
                          style={{ height: 30, padding: '0 10px', fontSize: 11.5, whiteSpace: 'nowrap' }}
                        >
                          View Details
                        </Button>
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
