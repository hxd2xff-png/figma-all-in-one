import { deflate, inflate, DeflateOptions } from 'pako';

// PNG 的所有 IDAT 块共用一个 zlib 数据流。只重压该流，保留滤波像素和元数据。
export function compressPng(bytes: Uint8Array, level: number): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Uint8Array[] = [];
  let first = -1;
  let end = 0;
  let length = 0;
  for (let pos = 8; pos < bytes.length;) {
    const size = view.getUint32(pos);
    const next = pos + size + 12;
    if (next > bytes.length) throw new Error('PNG 数据不完整');
    if (view.getUint32(pos + 4) === 0x49444154) {
      if (first < 0) first = pos;
      chunks.push(bytes.subarray(pos + 8, next - 4));
      length += size;
      end = next;
    }
    pos = next;
  }
  if (first < 0) throw new Error('PNG 缺少 IDAT');
  const stream = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { stream.set(chunk, offset); offset += chunk.length; }
  const data = deflate(inflate(stream), { level: level as DeflateOptions['level'] });
  const out = new Uint8Array(first + 12 + data.length + bytes.length - end);
  out.set(bytes.subarray(0, first));
  const header = new DataView(out.buffer);
  header.setUint32(first, data.length);
  header.setUint32(first + 4, 0x49444154);
  out.set(data, first + 8);
  let crc = -1;
  for (const value of out.subarray(first + 4, first + 8 + data.length)) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  header.setUint32(first + 8 + data.length, ~crc);
  out.set(bytes.subarray(end), first + 12 + data.length);
  return out;
}
