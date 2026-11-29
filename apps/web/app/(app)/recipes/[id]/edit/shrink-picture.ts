// Make a phone photo small enough to send. A server action body is limited
// (about 1 MB by default), and a phone photo is often 3 to 10 MB. The page
// only shows 800 pixels, so the browser draws it at most 1600 pixels on the
// long side and saves a JPEG. The server still checks the file itself: this
// only saves bytes, it is not a check. A browser that cannot read the file
// (some HEIC photos) sends it as it is.

export const SEND_LIMIT_BYTES = 900_000;
const LONG_EDGE = 1600;
const QUALITIES = [0.85, 0.7, 0.55] as const;

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/** The file to send. Returns the original when it cannot be shrunk. */
export async function shrinkPicture(file: File): Promise<File | Blob> {
  if (file.size <= SEND_LIMIT_BYTES && file.type === 'image/webp') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    let smallest: Blob | null = null;
    for (const quality of QUALITIES) {
      const blob = await toBlob(canvas, quality);
      if (blob === null) break;
      smallest = blob;
      if (blob.size <= SEND_LIMIT_BYTES) break;
    }
    return smallest !== null && smallest.size < file.size ? smallest : file;
  } catch {
    return file;
  }
}
