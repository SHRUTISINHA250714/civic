/**
 * Prepares photos and recordings for upload. The hosting platform rejects requests over
 * 4.5 MB, and phone photos are often larger, so they are resized in the browser first.
 */
const MAX_SIDE = 1920;
const SMALL_ENOUGH = 1.2 * 1024 * 1024;

/** The Exif block of a JPEG (camera time and GPS), which the evidence checks rely on. */
function readExif(jpeg: Uint8Array): Uint8Array | null {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
  let at = 2;
  while (at + 4 < jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) {
    const size = 2 + (jpeg[at + 2] << 8) + jpeg[at + 3];
    const isExif = jpeg[at + 1] === 0xe1 && String.fromCharCode(...jpeg.slice(at + 4, at + 8)) === 'Exif';
    if (isExif) return jpeg.slice(at, at + size);
    at += size;
  }
  return null;
}

/** The resized pixels are already upright, so the stored rotation must be cleared. */
function resetOrientation(exif: Uint8Array) {
  const tiff = 10; // marker (2) + length (2) + "Exif\0\0" (6)
  const view = new DataView(exif.buffer, exif.byteOffset, exif.byteLength);
  const little = view.getUint16(tiff) === 0x4949;
  const ifd = tiff + view.getUint32(tiff + 4, little);
  const entries = view.getUint16(ifd, little);
  for (let i = 0; i < entries; i++) {
    const entry = ifd + 2 + i * 12;
    if (view.getUint16(entry, little) === 0x0112) view.setUint16(entry + 8, 1, little);
  }
}

export async function shrinkPhoto(file: File): Promise<File> {
  if (file.size <= SMALL_ENOUGH) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    if (!blob) return file;

    const pixels = new Uint8Array(await blob.arrayBuffer());
    const parts: BlobPart[] = [];
    let exif: Uint8Array | null = null;
    try {
      exif = readExif(new Uint8Array(await file.arrayBuffer()));
      if (exif) resetOrientation(exif);
    } catch {
      exif = null; // damaged metadata: send the photo without it
    }
    if (exif) parts.push(pixels.slice(0, 2), exif as BlobPart, pixels.slice(2));
    else parts.push(pixels);
    return new File(parts, file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file; // let the server decide
  }
}

/** Browsers record in different formats: Chrome and Firefox use WebM or Ogg, Safari uses MP4. */
export function recorderOptions(): MediaRecorderOptions {
  const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
  return { mimeType, audioBitsPerSecond: 32000 };
}

export function recordingFile(chunks: Blob[], mimeType: string): File {
  const type = (mimeType || 'audio/webm').split(';')[0];
  const extension = type === 'audio/mp4' ? 'm4a' : type === 'audio/ogg' ? 'ogg' : 'webm';
  return new File(chunks, `voice.${extension}`, { type });
}
