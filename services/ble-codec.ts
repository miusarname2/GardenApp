const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;

    const c0 = b0 >> 2;
    const c1 = ((b0 & 0x03) << 4) | (b1 >> 4);
    const c2 = ((b1 & 0x0f) << 2) | (b2 >> 6);
    const c3 = b2 & 0x3f;

    output += BASE64_ALPHABET[c0] + BASE64_ALPHABET[c1];
    output += i + 1 < bytes.length ? BASE64_ALPHABET[c2] : '=';
    output += i + 2 < bytes.length ? BASE64_ALPHABET[c3] : '=';
  }
  return output;
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  if (len === 0) return new Uint8Array(0);

  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLength = Math.floor((len * 3) / 4) - padding;
  const bytes = new Uint8Array(Math.max(0, byteLength));

  let byteIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const e0 = BASE64_ALPHABET.indexOf(clean[i]);
    const e1 = BASE64_ALPHABET.indexOf(clean[i + 1]);
    const e2 = clean[i + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 2]);
    const e3 = clean[i + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 3]);

    if (e0 < 0 || e1 < 0 || e2 < 0 || e3 < 0) continue;

    const n = (e0 << 18) | (e1 << 12) | (e2 << 6) | e3;
    if (byteIdx < bytes.length) bytes[byteIdx++] = (n >> 16) & 0xff;
    if (byteIdx < bytes.length) bytes[byteIdx++] = (n >> 8) & 0xff;
    if (byteIdx < bytes.length) bytes[byteIdx++] = n & 0xff;
  }
  return bytes;
}

export function encodeUtf8ToBase64(text: string): string {
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  if (encoder) {
    return bytesToBase64(encoder.encode(text));
  }
  const utf8Binary = unescape(encodeURIComponent(text));
  const bytes = new Uint8Array(utf8Binary.length);
  for (let i = 0; i < utf8Binary.length; i++) {
    bytes[i] = utf8Binary.charCodeAt(i);
  }
  return bytesToBase64(bytes);
}

/**
 * Decodes incoming base64 BLE chunks into UTF-8 text and splits `\n`-delimited lines,
 * preserving incomplete UTF-8 multi-byte sequences and partial lines across MTU packets.
 */
export function createBleLineStreamDecoder(maxBufferLength = 4096) {
  const decoder =
    typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;
  let lineBuffer = '';

  return {
    pushBase64(base64Chunk: string): string[] {
      const bytes = base64ToBytes(base64Chunk);
      if (bytes.length === 0) return [];

      let decoded = '';
      if (decoder) {
        decoded = decoder.decode(bytes, { stream: true });
      } else {
        let latin = '';
        for (let i = 0; i < bytes.length; i++) latin += String.fromCharCode(bytes[i]);
        try {
          decoded = decodeURIComponent(escape(latin));
        } catch {
          decoded = latin;
        }
      }

      lineBuffer += decoded;
      const lines: string[] = [];
      let nlIndex = lineBuffer.indexOf('\n');
      while (nlIndex >= 0) {
        const line = lineBuffer.slice(0, nlIndex).trim();
        lineBuffer = lineBuffer.slice(nlIndex + 1);
        if (line) lines.push(line);
        nlIndex = lineBuffer.indexOf('\n');
      }

      if (lineBuffer.length > maxBufferLength) {
        lineBuffer = '';
      }

      return lines;
    },
    reset() {
      lineBuffer = '';
    },
  };
}
