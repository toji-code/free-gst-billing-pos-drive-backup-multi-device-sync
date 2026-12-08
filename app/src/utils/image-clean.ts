/**
 * Client-side Canvas utility to remove light/white paper backgrounds from
 * signature photos and boost pen/stamp ink contrast into clean transparent PNG.
 */
export async function cleanSignatureImage(dataUrl: string): Promise<string> {
  if (!dataUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          resolve(dataUrl);
          return;
        }

        const maxDim = 800;
        const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const width = Math.max(1, Math.round(srcW * scale));
        const height = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(dataUrl);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const imgData = ctx.getImageData(0, 0, width, height);
        const data = imgData.data;

        let minX = width;
        let minY = height;
        let maxX = -1;
        let maxY = -1;

        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const idx = (y * width + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const a = data[idx + 3];

            if (a < 15) {
              data[idx + 3] = 0;
              continue;
            }

            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;

            if (lum > 185 && sat < 0.22) {
              data[idx] = 0;
              data[idx + 1] = 0;
              data[idx + 2] = 0;
              data[idx + 3] = 0;
              continue;
            }

            // Soft anti-aliased edge feathering near the paper threshold
            if (lum > 155 && sat < 0.24) {
              const factor = Math.max(0, Math.min(1, (185 - lum) / 30));
              data[idx] = Math.max(0, Math.round(r * 0.72));
              data[idx + 1] = Math.max(0, Math.round(g * 0.72));
              data[idx + 2] = Math.max(0, Math.round(b * 0.72));
              data[idx + 3] = Math.round(a * factor);
            } else {
              // Darken pen/stamp ink slightly for crisp print contrast while preserving ink hue
              data[idx] = Math.max(0, Math.round(r * 0.78));
              data[idx + 1] = Math.max(0, Math.round(g * 0.78));
              data[idx + 2] = Math.max(0, Math.round(b * 0.78));
            }

            if (data[idx + 3] > 10) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        ctx.putImageData(imgData, 0, 0);

        if (maxX >= minX && maxY >= minY) {
          const pad = 4;
          const cropX = Math.max(0, minX - pad);
          const cropY = Math.max(0, minY - pad);
          const cropW = Math.min(width - cropX, maxX - minX + 1 + pad * 2);
          const cropH = Math.min(height - cropY, maxY - minY + 1 + pad * 2);

          const outCanvas = document.createElement('canvas');
          outCanvas.width = cropW;
          outCanvas.height = cropH;
          const outCtx = outCanvas.getContext('2d');
          if (outCtx) {
            outCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
            resolve(outCanvas.toDataURL('image/png'));
            return;
          }
        }

        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
