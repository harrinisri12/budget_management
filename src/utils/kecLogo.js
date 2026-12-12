/**
 * Shared KEC institutional logo asset URL and high-DPI JPEG rasterizer for PDF export.
 */
export const KEC_REPORT_LOGO_URL = new URL('../assets/kec-report-logo.png', import.meta.url).href;

/**
 * Rasterizes the official KEC logo PNG onto a white background as JPEG bytes
 * for direct /DCTDecode embedding in the generated PDF.
 */
export async function renderKecLogoJpegBytes() {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = 2;
        const widthPx = (img.naturalWidth || 487) * scale;
        const heightPx = (img.naturalHeight || 207) * scale;
        const canvas = document.createElement('canvas');
        canvas.width = widthPx;
        canvas.height = heightPx;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, widthPx, heightPx);
        ctx.drawImage(img, 0, 0, widthPx, heightPx);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
        const base64 = dataUrl.split(',')[1] || '';
        const binaryStr = atob(base64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        resolve({ bytes, width: widthPx, height: heightPx });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Failed to load KEC logo image for PDF generation.'));
    img.src = KEC_REPORT_LOGO_URL;
  });
}
