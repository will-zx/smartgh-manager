// Data tanaman disisipkan ke EXIF JPEG sebelum diunggah ke ImgBB.
// Foto di-reencode lewat canvas (maks 1600 px) supaya format dan ukurannya
// seragam; EXIF kamera asli tidak dipertahankan.

function ascii(value, max) {
  return String(value ?? '')
    .replace(/[^\x20-\x7e]/g, '?')
    .slice(0, max);
}

const pad2 = (n) => String(n).padStart(2, '0');

function exifDateTime(date) {
  return (
    `${date.getFullYear()}:${pad2(date.getMonth() + 1)}:${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

// APP1 Exif segment: TIFF header + IFD0 (ImageDescription, DateTime,
// ExifIFDPointer) + Exif SubIFD (DateTimeOriginal, DateTimeDigitized).
export function buildExifSegment(meta, date = new Date()) {
  const text = JSON.stringify({
    date: ascii(meta.date, 10),
    plant: ascii(meta.plant, 40),
    height_cm: meta.height_cm ?? null,
    diameter_stem_mm: meta.diameter_stem_mm ?? null,
    leaf_count: meta.leaf_count ?? null,
    note: ascii(meta.note, 300),
  });
  const enc = new TextEncoder();
  const desc = new Uint8Array([...enc.encode(text), 0]);
  const dt = enc.encode(exifDateTime(date) + '\0'); // 20 byte ASCII

  const ifd0Offset = 8;
  const ifd0Size = 2 + 3 * 12 + 4;
  const descOffset = ifd0Offset + ifd0Size;
  const dtOffset = descOffset + desc.length;
  const exifIfdOffset = dtOffset + dt.length;
  const exifSize = 2 + 2 * 12 + 4;

  const buf = new ArrayBuffer(exifIfdOffset + exifSize);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);

  u8[0] = 0x49;
  u8[1] = 0x49; // "II" little-endian
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifd0Offset, true);

  const entry = (p, tag, type, count, value) => {
    dv.setUint16(p, tag, true);
    dv.setUint16(p + 2, type, true);
    dv.setUint32(p + 4, count, true);
    dv.setUint32(p + 8, value, true);
  };

  let p = ifd0Offset;
  dv.setUint16(p, 3, true);
  p += 2;
  entry(p, 0x010e, 2, desc.length, descOffset);
  p += 12;
  entry(p, 0x0132, 2, dt.length, dtOffset);
  p += 12;
  entry(p, 0x8769, 4, 1, exifIfdOffset);
  p += 12;
  dv.setUint32(p, 0, true);

  u8.set(desc, descOffset);
  u8.set(dt, dtOffset);

  p = exifIfdOffset;
  dv.setUint16(p, 2, true);
  p += 2;
  entry(p, 0x9003, 2, dt.length, dtOffset);
  p += 12;
  entry(p, 0x9004, 2, dt.length, dtOffset);
  p += 12;
  dv.setUint32(p, 0, true);

  const tiff = u8;
  const payloadLen = 6 + tiff.length;
  const seg = new Uint8Array(4 + payloadLen);
  seg[0] = 0xff;
  seg[1] = 0xe1;
  seg[2] = (payloadLen + 2) >> 8;
  seg[3] = (payloadLen + 2) & 0xff;
  seg.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 4); // "Exif\0\0"
  seg.set(tiff, 10);
  return seg;
}

export function injectExif(jpeg, segment) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    throw new Error('Bukan JPEG.');
  }
  const out = new Uint8Array(jpeg.length + segment.length);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(segment, 2);
  out.set(jpeg.subarray(2), 2 + segment.length);
  return out;
}

export async function attachExif(file, meta) {
  const bitmap = await createImageBitmap(file);
  const max = 1600;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const jpegBlob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Foto tidak dapat diproses.'))),
      'image/jpeg',
      0.9,
    );
  });
  const bytes = new Uint8Array(await jpegBlob.arrayBuffer());
  const out = injectExif(bytes, buildExifSegment(meta));
  return new Blob([out], { type: 'image/jpeg' });
}
