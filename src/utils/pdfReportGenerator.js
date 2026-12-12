import {
  REPORT_LAYOUT,
  measureHelveticaTextWidth,
  sanitizeReportText,
  wrapHelveticaText
} from './reportCalculations.js';
import { renderKecLogoJpegBytes } from './kecLogo.js';

const TIMES_BOLD_UPPER_WIDTHS = {
  32: 250, 38: 778, 45: 333, 65: 722, 66: 667, 67: 722, 68: 722, 69: 667,
  70: 611, 71: 778, 72: 778, 73: 389, 74: 500, 75: 778, 76: 667, 77: 944,
  78: 722, 79: 778, 80: 611, 81: 778, 82: 722, 83: 556, 84: 667, 85: 722,
  86: 722, 87: 1000, 88: 722, 89: 722, 90: 667
};

function measureTimesBoldTextWidth(text, fontSize = 12.5) {
  const str = sanitizeReportText(text);
  let units = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    units += TIMES_BOLD_UPPER_WIDTHS[code] ?? 620;
  }
  return (units / 1000) * fontSize;
}

/**
 * Escapes text as an ASCII-safe WinAnsi PDF string literal.
 */
function encodePdfText(rawText) {
  const clean = sanitizeReportText(rawText);
  let out = '(';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const code = clean.charCodeAt(i);
    if (ch === '(' || ch === ')' || ch === '\\') {
      out += `\\${ch}`;
    } else if (code >= 32 && code <= 126) {
      out += ch;
    } else if (code >= 160 && code <= 255) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += '?';
    }
  }
  out += ')';
  return out;
}

function fmt(num) {
  return Number(num).toFixed(2);
}

/**
 * Builds an A4 Portrait PDF 1.4 binary Uint8Array matching the reference PDF layout.
 */
export function buildAssociationReportPdfBytes(reportData, logoImage = null) {
  const {
    pageWidth,
    pageHeight,
    marginX,
    marginTop,
    firstPageHeaderHeight,
    tableHeaderHeight,
    minRowHeight,
    bodyFontSize,
    bodyLineHeight,
    cellPadX,
    columns
  } = REPORT_LAYOUT;

  const pages = Array.isArray(reportData?.pages) && reportData.pages.length > 0
    ? reportData.pages
    : [{ pageNumber: 1, isFirstPage: true, isLastPage: true, academicYearLabel: reportData?.academicYearLabel || '', rows: [], showTotalRow: false }];

  const totalTableWidth = columns.reduce((s, c) => s + c.width, 0);
  const toPdfY = (topDownY) => pageHeight - topDownY;

  const pageStreams = pages.map((page) => {
    const cmds = [];
    cmds.push('0 0 0 RG');
    cmds.push('0 0 0 rg');
    cmds.push('0.75 w');

    const drawCenteredText = (text, fontRef, fontSize, topBaselineY, widthMeasurer) => {
      const w = widthMeasurer(text, fontSize);
      const x = (pageWidth - w) / 2;
      cmds.push(`BT /${fontRef} ${fmt(fontSize)} Tf ${fmt(x)} ${fmt(toPdfY(topBaselineY))} Td ${encodePdfText(text)} Tj ET`);
    };

    const drawCellText = (text, fontRef, fontSize, x, baselineTopY) => {
      cmds.push(`BT /${fontRef} ${fmt(fontSize)} Tf ${fmt(x)} ${fmt(toPdfY(baselineTopY))} Td ${encodePdfText(text)} Tj ET`);
    };

    const drawRect = (x, topY, w, h) => {
      cmds.push(`${fmt(x)} ${fmt(toPdfY(topY + h))} ${fmt(w)} ${fmt(h)} re S`);
    };

    let currentTopY = marginTop;

    if (page.isFirstPage) {
      if (logoImage?.bytes?.length) {
        const logoW = 180;
        const logoH = (logoImage.height / logoImage.width) * logoW;
        const logoX = (pageWidth - logoW) / 2;
        const logoTopY = marginTop - 4;
        cmds.push(`q ${fmt(logoW)} 0 0 ${fmt(logoH)} ${fmt(logoX)} ${fmt(toPdfY(logoTopY + logoH))} cm /Im1 Do Q`);
      }

      const ayDisplay = reportData?.academicYearLabel || page.academicYearLabel || '';
      const heading1 = 'DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING';
      const heading2 = ayDisplay ? `Association Expenses ${ayDisplay}` : 'Association Expenses';
      const heading3 = 'Sustainable Development Goals';

      drawCenteredText(heading1, 'F3', 12.5, marginTop + 74, measureTimesBoldTextWidth);
      drawCenteredText(heading2, 'F2', 11, marginTop + 95, (t, s) => measureHelveticaTextWidth(t, s, true));
      drawCenteredText(heading3, 'F2', 11, marginTop + 114, (t, s) => measureHelveticaTextWidth(t, s, true));

      currentTopY = marginTop + firstPageHeaderHeight;
    }

    // Draw Table Header (repeated on every page)
    let colX = marginX;
    for (const col of columns) {
      drawRect(colX, currentTopY, col.width, tableHeaderHeight);
      const textW = measureHelveticaTextWidth(col.label, 10, true);
      const textX = colX + (col.width - textW) / 2;
      const baselineTopY = currentTopY + (tableHeaderHeight + 10 * 0.72) / 2;
      drawCellText(col.label, 'F2', 10, textX, baselineTopY);
      colX += col.width;
    }
    currentTopY += tableHeaderHeight;

    // Empty state row if zero records
    if (page.rows.length === 0 && page.isFirstPage) {
      const emptyH = 42;
      drawRect(marginX, currentTopY, totalTableWidth, emptyH);
      const emptyMsg = 'No approved or settled expenses recorded for this academic year.';
      const msgW = measureHelveticaTextWidth(emptyMsg, bodyFontSize, false);
      drawCellText(
        emptyMsg,
        'F1',
        bodyFontSize,
        marginX + (totalTableWidth - msgW) / 2,
        currentTopY + (emptyH + bodyFontSize * 0.72) / 2
      );
      currentTopY += emptyH;
    }

    // Draw Data Rows
    for (const row of page.rows) {
      const rowH = row.rowHeight || minRowHeight;
      let cellX = marginX;

      for (const col of columns) {
        drawRect(cellX, currentTopY, col.width, rowH);

        if (col.key === 'sNo') {
          const txt = String(row.sNo);
          const w = measureHelveticaTextWidth(txt, bodyFontSize, false);
          drawCellText(txt, 'F1', bodyFontSize, cellX + (col.width - w) / 2, currentTopY + (rowH + bodyFontSize * 0.72) / 2);
        } else if (col.key === 'programDate') {
          const lines = row.programDateLines || wrapHelveticaText(row.programDate, bodyFontSize, col.width - cellPadX * 2);
          const blockH = lines.length * bodyLineHeight;
          const firstBaseline = currentTopY + (rowH - blockH) / 2 + bodyFontSize * 0.85;
          lines.forEach((line, idx) => {
            const w = measureHelveticaTextWidth(line, bodyFontSize, false);
            drawCellText(line, 'F1', bodyFontSize, cellX + (col.width - w) / 2, firstBaseline + idx * bodyLineHeight);
          });
        } else if (col.key === 'programDetails') {
          const lines = row.programDetailLines || wrapHelveticaText(row.programDetails, bodyFontSize, col.width - cellPadX * 2);
          const blockH = lines.length * bodyLineHeight;
          const firstBaseline = currentTopY + (rowH - blockH) / 2 + bodyFontSize * 0.85;
          lines.forEach((line, idx) => {
            drawCellText(line, 'F1', bodyFontSize, cellX + cellPadX, firstBaseline + idx * bodyLineHeight);
          });
        } else if (col.key === 'billDate') {
          const txt = String(row.billDate || '—');
          const w = measureHelveticaTextWidth(txt, bodyFontSize, false);
          drawCellText(txt, 'F1', bodyFontSize, cellX + (col.width - w) / 2, currentTopY + (rowH + bodyFontSize * 0.72) / 2);
        } else if (col.key === 'amount') {
          const txt = String(row.amountFormatted ?? '0');
          const w = measureHelveticaTextWidth(txt, bodyFontSize, false);
          drawCellText(txt, 'F1', bodyFontSize, cellX + col.width - cellPadX - w, currentTopY + (rowH + bodyFontSize * 0.72) / 2);
        } else if (col.key === 'sdgTag') {
          const lines = row.sdgLines || wrapHelveticaText(row.sdgTag, bodyFontSize, col.width - cellPadX * 2);
          const blockH = lines.length * bodyLineHeight;
          const firstBaseline = currentTopY + (rowH - blockH) / 2 + bodyFontSize * 0.85;
          lines.forEach((line, idx) => {
            const w = measureHelveticaTextWidth(line, bodyFontSize, false);
            drawCellText(line, 'F1', bodyFontSize, cellX + (col.width - w) / 2, firstBaseline + idx * bodyLineHeight);
          });
        }

        cellX += col.width;
      }

      currentTopY += rowH;
    }

    // Draw Total Row on final page when records exist
    if (page.showTotalRow && (reportData?.rows?.length || 0) > 0) {
      const totalH = minRowHeight;
      const leftMergedWidth = columns[0].width + columns[1].width + columns[2].width + columns[3].width;
      const amountCol = columns[4];
      const sdgCol = columns[5];

      drawRect(marginX, currentTopY, leftMergedWidth, totalH);
      const totalLabel = 'Total';
      const labelW = measureHelveticaTextWidth(totalLabel, 10, true);
      drawCellText(
        totalLabel,
        'F2',
        10,
        marginX + leftMergedWidth - cellPadX - labelW,
        currentTopY + (totalH + 10 * 0.72) / 2
      );

      const amtX = marginX + leftMergedWidth;
      drawRect(amtX, currentTopY, amountCol.width, totalH);
      const totalAmtText = String(reportData.totalAmountFormatted ?? '0');
      const amtW = measureHelveticaTextWidth(totalAmtText, 10, true);
      drawCellText(
        totalAmtText,
        'F2',
        10,
        amtX + amountCol.width - cellPadX - amtW,
        currentTopY + (totalH + 10 * 0.72) / 2
      );

      drawRect(amtX + amountCol.width, currentTopY, sdgCol.width, totalH);
    }

    return cmds.join('\n');
  });

  // Assemble PDF binary chunks with exact byte offsets for xref
  const encoder = new TextEncoder();
  const objects = []; // 1-indexed via array push -> objId = index + 1

  const catalogObjId = 1;
  const pagesObjId = 2;
  const fontRegularId = 3;
  const fontBoldId = 4;
  const fontTimesBoldId = 5;
  const hasLogo = Boolean(logoImage?.bytes?.length);
  const logoObjId = hasLogo ? 6 : null;

  const firstPageObjId = hasLogo ? 7 : 6;
  const pageObjIds = [];
  for (let i = 0; i < pageStreams.length; i++) {
    pageObjIds.push(firstPageObjId + i * 2);
  }

  // Obj 1: Catalog
  objects.push(encoder.encode(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`));

  // Obj 2: Pages
  objects.push(encoder.encode(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`));

  // Obj 3..5: Standard 14 Fonts
  objects.push(encoder.encode('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
  objects.push(encoder.encode('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'));
  objects.push(encoder.encode('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>'));

  // Obj 6 (optional): JPEG Logo Image XObject
  if (hasLogo) {
    const imgHeader = encoder.encode(
      `<< /Type /XObject /Subtype /Image /Width ${logoImage.width} /Height ${logoImage.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoImage.bytes.length} >>\nstream\n`
    );
    const imgFooter = encoder.encode('\nendstream');
    const combined = new Uint8Array(imgHeader.length + logoImage.bytes.length + imgFooter.length);
    combined.set(imgHeader, 0);
    combined.set(logoImage.bytes, imgHeader.length);
    combined.set(imgFooter, imgHeader.length + logoImage.bytes.length);
    objects.push(combined);
  }

  // Page & Content Stream objects
  for (let i = 0; i < pageStreams.length; i++) {
    const contentObjId = firstPageObjId + i * 2 + 1;
    const xObjectRef = hasLogo && i === 0 ? ` /XObject << /Im1 ${logoObjId} 0 R >>` : '';
    const pageDict =
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${fmt(pageWidth)} ${fmt(pageHeight)}] ` +
      `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R /F3 ${fontTimesBoldId} 0 R >>${xObjectRef} >> ` +
      `/Contents ${contentObjId} 0 R >>`;
    objects.push(encoder.encode(pageDict));

    const streamBytes = encoder.encode(pageStreams[i]);
    const streamObj = `<< /Length ${streamBytes.length} >>\nstream\n${pageStreams[i]}\nendstream`;
    objects.push(encoder.encode(streamObj));
  }

  const chunks = [];
  let offset = 0;
  const pushBytes = (u8) => {
    chunks.push(u8);
    offset += u8.length;
  };
  const pushAscii = (str) => pushBytes(encoder.encode(str));

  pushAscii('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const offsets = [0];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(offset);
    pushAscii(`${i + 1} 0 obj\n`);
    pushBytes(objects[i]);
    pushAscii('\nendobj\n');
  }

  const xrefOffset = offset;
  pushAscii(`xref\n0 ${objects.length + 1}\n`);
  pushAscii('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushAscii(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushAscii(
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObjId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const pdfBytes = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    pdfBytes.set(c, pos);
    pos += c.length;
  }

  return pdfBytes;
}

/**
 * Generates and downloads the consolidated Association Expenses & SDG report as a PDF file.
 */
export async function downloadAssociationReportPdf(reportData) {
  let logoImage = null;
  try {
    logoImage = await renderKecLogoJpegBytes(840, 285);
  } catch (err) {
    console.warn('Could not rasterize KEC logo for PDF:', err?.message);
  }

  const pdfBytes = buildAssociationReportPdfBytes(reportData, logoImage);
  const ayClean = String(reportData?.academicYearLabel || 'Report').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `KEC_CSE_Association_Expenses_SDG_${ayClean}.pdf`;

  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { success: true, filename, pagesCount: reportData?.pages?.length || 1 };
}
