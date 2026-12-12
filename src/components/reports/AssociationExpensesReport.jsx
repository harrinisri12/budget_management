import React from 'react';
import { REPORT_LAYOUT } from '../../utils/reportCalculations';
import { KecLogoLockup } from './KecLogoLockup';

export const AssociationExpensesReport = ({ reportData }) => {
  if (!reportData) return null;

  const { academicYearLabel = '', pages = [], rows = [], totalAmountFormatted = '0' } = reportData;
  const totalPages = pages.length || 1;
  const { columns } = REPORT_LAYOUT;

  return (
    <div className="kec-report-preview-stack" id="association-expenses-report-preview">
      {pages.map((page) => (
        <div key={page.pageNumber} className="kec-report-page-wrap">
          <div className="kec-report-page-indicator no-print">
            <span>
              Page {page.pageNumber} of {totalPages}
            </span>
          </div>

          <div className="kec-report-page-sheet">
            {page.isFirstPage && (
              <header className="kec-report-header">
                <KecLogoLockup className="kec-report-logo" />
                <h2 className="kec-report-dept">
                  DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING
                </h2>
                <p className="kec-report-title">
                  {academicYearLabel
                    ? `Association Expenses ${academicYearLabel}`
                    : 'Association Expenses'}
                </p>
                <p className="kec-report-subtitle">Sustainable Development Goals</p>
              </header>
            )}

            <div className="kec-report-table-wrap">
              <table className="kec-report-table">
                <colgroup>
                  {columns.map((col) => (
                    <col key={col.key} style={{ width: col.pct }} />
                  ))}
                </colgroup>

                <thead>
                  <tr>
                    <th>S.No</th>
                    <th>Program Date</th>
                    <th>Program Details</th>
                    <th>Bill Date</th>
                    <th>Amount</th>
                    <th>SDG</th>
                  </tr>
                </thead>

                <tbody>
                  {page.rows.length === 0 && page.isFirstPage ? (
                    <tr>
                      <td colSpan={6} className="kec-report-empty-cell">
                        No approved or settled expenses recorded for{' '}
                        {academicYearLabel ? `Academic Year ${academicYearLabel}` : 'the active academic year'}.
                      </td>
                    </tr>
                  ) : (
                    page.rows.map((row) => (
                      <tr key={row.proposalId || row.sNo}>
                        <td style={{ textAlign: 'center' }}>{row.sNo}</td>
                        <td style={{ textAlign: 'center' }}>{row.programDate}</td>
                        <td style={{ textAlign: 'left' }}>{row.programDetails}</td>
                        <td style={{ textAlign: 'center' }}>{row.billDate}</td>
                        <td style={{ textAlign: 'right' }}>{row.amountFormatted}</td>
                        <td style={{ textAlign: 'center' }}>{row.sdgTag}</td>
                      </tr>
                    ))
                  )}

                  {page.showTotalRow && rows.length > 0 && (
                    <tr className="kec-report-total-row">
                      <td colSpan={4} style={{ textAlign: 'right', fontWeight: 700 }}>
                        Total
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>
                        {totalAmountFormatted}
                      </td>
                      <td></td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
