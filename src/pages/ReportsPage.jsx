import React, { useState, useCallback } from 'react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { Eye, Download, AlertTriangle, FileText, Loader2 } from 'lucide-react';
import { Button } from '../components/common/Button';
import { useAuth } from '../context/AuthContext';
import { useBudget } from '../context/BudgetContext';
import { api } from '../lib/api';
import {
  buildAssociationExpensesReport,
  resolveActiveAcademicYear
} from '../utils/reportCalculations';
import { downloadAssociationReportPdf } from '../utils/pdfReportGenerator';
import { AssociationExpensesReport } from '../components/reports/AssociationExpensesReport';

export const ReportsPage = () => {
  const { isAdmin } = useAuth();
  const { showToast } = useBudget();

  const [reportData, setReportData] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [reportError, setReportError] = useState('');

  const fetchConsolidatedReport = useCallback(async () => {
    if (!isAdmin) {
      throw new Error('Administrator authorization is required to generate reports.');
    }

    const [ayRes, propRes, setRes] = await Promise.all([
      api.get('/api/academic-years'),
      api.get('/api/proposals'),
      api.get('/api/settlements')
    ]);

    if (!ayRes?.success) {
      throw new Error(ayRes?.error || 'Failed to retrieve academic year records.');
    }
    if (!propRes?.success) {
      throw new Error(propRes?.error || 'Failed to retrieve proposal records.');
    }
    if (!setRes?.success) {
      throw new Error(setRes?.error || 'Failed to retrieve settlement records.');
    }

    const activeAy = resolveActiveAcademicYear(ayRes.academicYears || []);
    if (!activeAy) {
      throw new Error('No academic year is configured in the database.');
    }

    return buildAssociationExpensesReport({
      academicYear: activeAy,
      proposals: propRes.proposals || [],
      settlements: setRes.settlements || []
    });
  }, [isAdmin]);

  const handlePreviewReport = async () => {
    if (!isAdmin || loadingPreview || downloadingPdf) return;
    setLoadingPreview(true);
    setReportError('');
    try {
      const generated = await fetchConsolidatedReport();
      setReportData(generated);
    } catch (err) {
      const msg = err.message || 'Unable to load report data from the server.';
      setReportError(msg);
      showToast?.(msg, 'error');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!isAdmin || loadingPreview || downloadingPdf) return;
    setDownloadingPdf(true);
    setReportError('');
    try {
      let dataToDownload = reportData;
      if (!dataToDownload) {
        dataToDownload = await fetchConsolidatedReport();
        setReportData(dataToDownload);
      }

      const result = await downloadAssociationReportPdf(dataToDownload);
      if (result?.success) {
        showToast?.(`Downloaded ${result.filename}`, 'success');
      }
    } catch (err) {
      const msg = err.message || 'Failed to generate PDF report.';
      setReportError(msg);
      showToast?.(msg, 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <DashboardLayout pageTitle="Reports">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Minimal Report Title & Actions Bar */}
        <div
          className="cbm-card no-print"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 14
          }}
        >
          <div>
            <h1 style={{ fontSize: 19, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
              Association Expenses and Sustainable Development Goals Report
            </h1>
            {reportData?.academicYearLabel && (
              <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: '4px 0 0 0' }}>
                Academic Year {reportData.academicYearLabel}
              </p>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Button
              type="button"
              variant="outline"
              icon={Eye}
              isLoading={loadingPreview}
              disabled={!isAdmin || loadingPreview || downloadingPdf}
              onClick={handlePreviewReport}
              style={{ height: 38, padding: '0 16px', fontSize: 13 }}
            >
              Preview Report
            </Button>

            <Button
              type="button"
              variant="primary"
              icon={Download}
              isLoading={downloadingPdf}
              disabled={!isAdmin || loadingPreview || downloadingPdf}
              onClick={handleDownloadPdf}
              style={{ height: 38, padding: '0 16px', fontSize: 13 }}
            >
              Download PDF
            </Button>
          </div>
        </div>

        {/* Report Preview Area */}
        {reportError && (
          <div
            role="alert"
            className="no-print"
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--danger-bg)',
              border: '1px solid var(--danger-border)',
              color: 'var(--danger-text)',
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 10
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>{reportError}</span>
          </div>
        )}

        <section className="kec-report-preview-area" aria-label="Report Preview">
          {loadingPreview ? (
            <div
              className="cbm-card"
              style={{
                minHeight: 260,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                color: 'var(--text-muted)',
                fontSize: 13
              }}
            >
              <Loader2 size={24} className="animate-spin" style={{ color: 'var(--gold)' }} />
              <span>Fetching database records and preparing report preview...</span>
            </div>
          ) : reportData ? (
            <AssociationExpensesReport reportData={reportData} />
          ) : (
            <div
              className="cbm-card"
              style={{
                minHeight: 260,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                textAlign: 'center',
                color: 'var(--text-muted)'
              }}
            >
              <FileText size={28} style={{ color: 'var(--slate-400)' }} />
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600, color: 'var(--text-heading)' }}>
                Report Preview Ready
              </p>
              <p style={{ margin: 0, fontSize: 12.5, maxWidth: 460 }}>
                Click <strong>Preview Report</strong> to load the consolidated Association Expenses and Sustainable Development Goals report from the database.
              </p>
            </div>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
};
