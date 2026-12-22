// Minimal ZIP support (no compression: PDFs and photos are already compressed).
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = ~0; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }

export function makeZip(entries) {
  const parts = [], central = []; let off = 0, clen = 0;
  for (const [name, data] of entries) {
    const n = new TextEncoder().encode(name), crc = crc32(data);
    const common = v => { // fields shared by the local and central headers
      const d = new DataView(new ArrayBuffer(26));
      d.setUint16(0, 20, true); d.setUint16(2, 0x800, true); d.setUint16(4, 0, true); d.setUint16(6, 0, true); d.setUint16(8, 0x21, true);
      d.setUint32(10, crc, true); d.setUint32(14, data.length, true); d.setUint32(18, data.length, true); d.setUint16(22, n.length, true);
      return new Uint8Array(d.buffer);
    };
    parts.push(new Uint8Array([80, 75, 3, 4]), common(), n, data);
    const tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, off, true);
    // Central entry: signature, made-by version, common fields (incl. extra length), comment/disk/attributes, offset, name
    central.push(new Uint8Array([80, 75, 1, 2, 20, 0]), common(), new Uint8Array(tail.buffer), n);
    off += 30 + n.length + data.length; clen += 46 + n.length;
  }
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true); e.setUint32(12, clen, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

export async function readZip(file) {
  const buf = await file.arrayBuffer(), d = new DataView(buf), out = new Map();
  let e = buf.byteLength - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a ZIP file');
  let p = d.getUint32(e + 16, true);
  for (let i = d.getUint16(e + 10, true); i > 0; i--) {
    const method = d.getUint16(p + 10, true), crc = d.getUint32(p + 16, true), csize = d.getUint32(p + 20, true);
    const nl = d.getUint16(p + 28, true), skip = d.getUint16(p + 30, true) + d.getUint16(p + 32, true), lo = d.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl));
    const start = lo + 30 + d.getUint16(lo + 26, true) + d.getUint16(lo + 28, true);
    let data = new Uint8Array(buf, start, csize);
    // Also accept backups that were unzipped and re-zipped by another program.
    if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    if (crc32(data) !== crc) throw new Error('Damaged ZIP file');
    out.set(name, data);
    p += 46 + nl + skip;
  }
  return out;
}
