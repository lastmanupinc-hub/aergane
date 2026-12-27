// Standard base64 (RFC 4648, with padding) to bytes. The device side sends file ranges in this form.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VALUE = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i += 1) VALUE[ALPHABET.charCodeAt(i)] = i;

/** Throws on anything that is not canonical padded base64. */
export function decodeBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0) throw new Error('base64 length is not a multiple of 4');
  if (text.length === 0) return new Uint8Array(0);
  let padding = 0;
  if (text.charCodeAt(text.length - 1) === 61) padding += 1;
  if (text.charCodeAt(text.length - 2) === 61) padding += 1;
  const out = new Uint8Array((text.length / 4) * 3 - padding);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const last = i + 4 === text.length;
    let quad = 0;
    for (let k = 0; k < 4; k += 1) {
      const code = text.charCodeAt(i + k);
      const padded = last && k >= 4 - padding;
      const value = padded ? (code === 61 ? 0 : -1) : code < 128 ? (VALUE[code] ?? -1) : -1;
      if (value < 0) throw new Error(`base64 has an invalid character at ${i + k}`);
      quad = quad * 64 + value;
    }
    const b0 = Math.floor(quad / 65536) % 256;
    const b1 = Math.floor(quad / 256) % 256;
    const b2 = quad % 256;
    if (o < out.length) out[o++] = b0;
    if (o < out.length) out[o++] = b1;
    if (o < out.length) out[o++] = b2;
  }
  return out;
}
