import { AppError } from '@/utils/errors';
import { validateImageFile } from '@/utils/sanitization';

const MAX_DATA_URL_LENGTH = 700_000;

/**
 * Encodes and (when browser Canvas is available) downscales an uploaded image
 * into a compact Data URL so report photos work without Firebase Storage.
 */
export async function encodeValidatedReportImage(
  actorUid: string,
  file: File,
): Promise<{ url: string; hash: string }> {
  validateImageFile(file);

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () =>
      reject(new AppError('SERVICE_UNAVAILABLE', 'Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  let finalUrl = rawDataUrl;

  // Compress large images in browser environments so Firestore documents stay well below 1 MB
  if (
    rawDataUrl.length > MAX_DATA_URL_LENGTH &&
    typeof Image !== 'undefined' &&
    typeof document !== 'undefined'
  ) {
    try {
      finalUrl = await compressDataUrl(rawDataUrl);
    } catch {
      // Fall back to validated rawDataUrl if canvas compression is unavailable
    }
  }

  const hash = `${actorUid}_${file.name}_${file.size}_${finalUrl.slice(-24)}`;
  return { url: finalUrl, hash };
}

function compressDataUrl(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = dataUrl;
  });
}
