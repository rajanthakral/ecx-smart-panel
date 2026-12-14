/**
 * Cleans up camera photos / scanned book pages:
 * - Resizes oversized 12MP+ phone photos down to crisp board resolution
 * - Optional Book Scan Clean mode: whitens gray/yellow paper & shadows while deepening text/diagrams
 */
export async function processCapturedImage(
  sourceDataUrl: string,
  options: { cleanScan: boolean; maxDim?: number }
): Promise<string> {
  const maxDim = options.maxDim ?? 1800;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(sourceDataUrl);
        return;
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      if (options.cleanScan) {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;

        // Estimate paper brightness from upper quartile luminance so dark shadows still lift cleanly
        let lumSum = 0;
        let samples = 0;
        for (let i = 0; i < d.length; i += 16) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (lum > 110) {
            lumSum += lum;
            samples++;
          }
        }
        const avgPaper = samples > 0 ? lumSum / samples : 200;
        const whitePoint = Math.max(152, Math.min(220, avgPaper * 0.88));
        const blackPoint = 48;

        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;

          if (lum >= whitePoint) {
            d[i] = 255;
            d[i + 1] = 255;
            d[i + 2] = 255;
          } else if (lum <= blackPoint) {
            d[i] = Math.round(r * 0.55);
            d[i + 1] = Math.round(g * 0.55);
            d[i + 2] = Math.round(b * 0.55);
          } else {
            // Contrast curve while preserving colored diagram hues
            const t = (lum - blackPoint) / (whitePoint - blackPoint);
            const curved = t * t * (3 - 2 * t); // smoothstep contrast stretch
            const targetLum = curved * 255;
            const gain = lum > 1 ? targetLum / lum : 1;
            d[i] = Math.max(0, Math.min(255, Math.round(r * gain)));
            d[i + 1] = Math.max(0, Math.min(255, Math.round(g * gain)));
            d[i + 2] = Math.max(0, Math.min(255, Math.round(b * gain)));
          }
        }
        ctx.putImageData(imgData, 0, 0);
      }

      resolve(canvas.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}
