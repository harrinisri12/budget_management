/**
 * Shared KEC institutional logo SVG lockup and high-DPI JPEG rasterizer for PDF export.
 */
export const KEC_LOGO_SVG_STRING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 190" width="560" height="190">
  <defs>
    <linearGradient id="kecGreenStem" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#8DC63F"/>
      <stop offset="50%" stop-color="#76B82A"/>
      <stop offset="100%" stop-color="#4E9313"/>
    </linearGradient>
    <linearGradient id="kecLimeAccent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#C5E038"/>
      <stop offset="100%" stop-color="#8DC63F"/>
    </linearGradient>
    <linearGradient id="kecBlueRibbon" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00B0F0"/>
      <stop offset="45%" stop-color="#0095DA"/>
      <stop offset="100%" stop-color="#0066B3"/>
    </linearGradient>
  </defs>

  <rect width="560" height="190" fill="#FFFFFF"/>

  <g transform="translate(152, 6) scale(0.225)">
    <path d="M 285 35 C 345 35, 430 75, 442 155 C 448 195, 418 235, 375 240 C 338 245, 310 212, 316 172 C 324 122, 290 68, 285 35 Z" fill="url(#kecLimeAccent)"/>
    <path d="M 185 25 C 230 25, 240 75, 232 140 C 220 230, 220 360, 235 440 C 240 475, 215 495, 185 495 C 155 495, 135 470, 142 430 C 150 340, 148 205, 138 110 C 132 55, 150 25, 185 25 Z" fill="url(#kecGreenStem)"/>
    <path d="M 65 260 C 40 205, 85 155, 145 165 C 205 175, 270 190, 335 160 C 395 130, 460 155, 450 220 C 438 285, 370 330, 300 358 C 230 385, 145 395, 90 345 C 60 315, 55 285, 85 265 C 108 248, 140 260, 185 278 C 240 300, 315 295, 360 345 C 382 368, 365 408, 330 418 C 275 435, 195 400, 125 335 C 90 300, 65 280, 65 260 Z" fill="url(#kecBlueRibbon)"/>
  </g>

  <text x="260" y="96" font-family="Arial Rounded MT Bold, Arial, Helvetica, sans-serif" font-size="68" font-weight="800" fill="#7DC242" letter-spacing="2">EC</text>

  <text x="280" y="136" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="23" font-weight="800" letter-spacing="0.8">
    <tspan fill="#0077C8">KONGU </tspan><tspan fill="#4E9A28">ENGINEERING COLLEGE</tspan>
  </text>

  <line x1="78" y1="164" x2="188" y2="164" stroke="#1E293B" stroke-width="2.2"/>
  <text x="280" y="169" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" fill="#1E293B" letter-spacing="1.2">TRANSFORM YOURSELF</text>
  <line x1="372" y1="164" x2="482" y2="164" stroke="#1E293B" stroke-width="2.2"/>
</svg>`;

export const KEC_LOGO_DATA_URI = `data:image/svg+xml;utf8,${encodeURIComponent(KEC_LOGO_SVG_STRING)}`;

/**
 * Rasterizes the KEC logo lockup SVG to JPEG bytes for /DCTDecode PDF embedding.
 */
export async function renderKecLogoJpegBytes(widthPx = 840, heightPx = 285) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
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
    img.onerror = () => reject(new Error('Failed to render KEC logo for PDF generation.'));
    img.src = KEC_LOGO_DATA_URI;
  });
}
