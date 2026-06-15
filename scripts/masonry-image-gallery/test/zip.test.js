import { describe, it, expect } from 'vitest';
import { crc32, buildZip } from '../src/zip.js';

const bytes = (s) => new TextEncoder().encode(s);

// Minimal STORE-only reader: walk the central directory and pull each entry's
// name + raw data back out, so we can assert the archive round-trips.
function readZip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const dec = new TextDecoder();
  // Locate the End Of Central Directory record (no trailing comment here).
  let eocd = buf.length - 22;
  if (dv.getUint32(eocd, true) !== 0x06054b50) throw new Error('no EOCD');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true); // central directory offset
  const out = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad central record');
    const crc = dv.getUint32(p + 16, true);
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    // Jump to the local header to read the data.
    if (dv.getUint32(localOff, true) !== 0x04034b50) throw new Error('bad local header');
    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(dataStart, dataStart + size);
    out.push({ name, crc, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

describe('crc32', () => {
  it('matches the canonical check value for "123456789"', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
  });

  it('is 0 for an empty input', () => {
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
});

describe('buildZip', () => {
  it('produces a parseable archive that round-trips names and bytes', () => {
    const files = [
      { name: 'hello.txt', bytes: bytes('hello world') },
      { name: 'sub/data.bin', bytes: new Uint8Array([0, 1, 2, 255, 128]) },
    ];
    const zip = buildZip(files);

    // Local + end-of-central-directory signatures present.
    const dv = new DataView(zip.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);

    const entries = readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(['hello.txt', 'sub/data.bin']);
    expect(new TextDecoder().decode(entries[0].data)).toBe('hello world');
    expect([...entries[1].data]).toEqual([0, 1, 2, 255, 128]);
  });

  it('stores a per-entry CRC that matches the data', () => {
    const data = bytes('checksum me');
    const entries = readZip(buildZip([{ name: 'a.txt', bytes: data }]));
    expect(entries[0].crc).toBe(crc32(data));
  });

  it('records the correct entry count in the EOCD', () => {
    const files = [1, 2, 3].map((n) => ({ name: `f${n}.bin`, bytes: bytes('x') }));
    const zip = buildZip(files);
    const dv = new DataView(zip.buffer);
    expect(dv.getUint16(zip.length - 22 + 10, true)).toBe(3);
  });
});
