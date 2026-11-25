// Make a large photo smaller in the browser, so it fits in one server action.
// The server re-encodes every picture again, so this only has to be good
// enough. It needs `createImageBitmap` and `OffscreenCanvas`. Where the
// browser has no such thing, or the picture cannot be drawn, it gives null.

import type { PaprikaPhoto } from '@beryl/core';

const LONG_EDGE = 1600;
const QUALITY = 0.8;

export async function shrinkPhoto(photo: PaprikaPhoto): Promise<PaprikaPhoto | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  try {
    const bitmap = await createImageBitmap(
      new Blob([photo.bytes as BlobPart], { type: photo.type }),
    );
    try {
      const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(bitmap.width * scale)),
        Math.max(1, Math.round(bitmap.height * scale)),
      );
      const context = canvas.getContext('2d');
      if (context === null) return null;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY });
      return { bytes: new Uint8Array(await blob.arrayBuffer()), type: 'image/jpeg' };
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}
