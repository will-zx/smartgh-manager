import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExifSegment, injectExif } from './exif.js';

const meta = {
  date: '2026-12-22',
  plant: 'Tanaman 1',
  height_cm: 12.5,
  diameter_stem_mm: 3.2,
  leaf_count: 4,
  note: 'daun kuning — cek',
};
const fixedDate = new Date(2026, 11, 22, 9, 30, 5);

test('injects a valid APP1 Exif segment right after SOI', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const seg = buildExifSegment(meta, fixedDate);
  const out = injectExif(jpeg, seg);
  assert.deepEqual([...out.slice(0, 4)], [0xff, 0xd8, 0xff, 0xe1]);
  assert.equal((out[4] << 8) | out[5], seg.length - 2);
  assert.equal(out[out.length - 2], 0xff);
  assert.equal(out[out.length - 1], 0xd9);
  const ascii = new TextDecoder().decode(out);
  assert.match(ascii, /Exif\0\0/);
  assert.ok(ascii.includes('"date":"2026-12-22"'));
  assert.ok(ascii.includes('"height_cm":12.5'));
  assert.ok(ascii.includes('"note":"daun kuning ? cek"'));
  assert.ok(ascii.includes('2026:12:22 09:30:05'));
});

test('IFD tags point to the description and original timestamp', () => {
  const seg = buildExifSegment(meta, fixedDate);
  const tiff = seg.subarray(10);
  const dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  assert.equal(dv.getUint16(2, true), 42);
  const ifd0 = dv.getUint32(4, true);
  const count = dv.getUint16(ifd0, true);
  const tags = new Map();
  for (let i = 0; i < count; i += 1) {
    const at = ifd0 + 2 + i * 12;
    const value = dv.getUint32(at + 8, true);
    tags.set(dv.getUint16(at, true), {
      offset: value,
      value,
      count: dv.getUint32(at + 4, true),
    });
  }
  assert.ok(tags.has(0x010e));
  assert.ok(tags.has(0x0132));
  assert.ok(tags.has(0x8769));
  const desc = new TextDecoder().decode(
    tiff.subarray(tags.get(0x010e).offset, tags.get(0x010e).offset + tags.get(0x010e).count - 1),
  );
  assert.equal(JSON.parse(desc).plant, 'Tanaman 1');

  const exifIfd = tags.get(0x8769).value;
  const exifCount = dv.getUint16(exifIfd, true);
  const exifTags = new Map();
  for (let i = 0; i < exifCount; i += 1) {
    const at = exifIfd + 2 + i * 12;
    exifTags.set(dv.getUint16(at, true), dv.getUint32(at + 8, true));
  }
  assert.ok(exifTags.has(0x9003));
  const dto = new TextDecoder().decode(
    tiff.subarray(exifTags.get(0x9003), exifTags.get(0x9003) + 19),
  );
  assert.equal(dto, '2026:12:22 09:30:05');
});
