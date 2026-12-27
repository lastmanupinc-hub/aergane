// Writes returned bytes to a file through the device's filesystem plugin, a piece at a time, so that no single
// message to the native side carries the whole file.

/** The two calls used, as @capacitor/filesystem defines them: data without an encoding is base64 of binary. */
export interface FileWriter<D> {
  writeFile(options: { path: string; data: string; directory: D }): Promise<{ uri: string }>;
  appendFile(options: { path: string; data: string; directory: D }): Promise<void>;
}

/** Bytes per call: 768 KiB, a multiple of 3, so each piece is whole base64 with no padding until the last. */
export const WRITE_CHUNK = 3 * 256 * 1024;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let line = '';
  for (let at = 0; at < bytes.length; at += 3) {
    const a = bytes[at] as number;
    const b = at + 1 < bytes.length ? (bytes[at + 1] as number) : 0;
    const c = at + 2 < bytes.length ? (bytes[at + 2] as number) : 0;
    line += ALPHABET.charAt(a >> 2) + ALPHABET.charAt(((a & 3) << 4) | (b >> 4));
    line += at + 1 < bytes.length ? ALPHABET.charAt(((b & 15) << 2) | (c >> 6)) : '=';
    line += at + 2 < bytes.length ? ALPHABET.charAt(c & 63) : '=';
    if (line.length >= 8192) {
      parts.push(line);
      line = '';
    }
  }
  parts.push(line);
  return parts.join('');
}

/** Writes `bytes` to `path` in `directory` and gives the file's URI. An empty file is written as one empty piece. */
export async function writeInPieces<D>(
  writer: FileWriter<D>,
  bytes: Uint8Array,
  path: string,
  directory: D,
  chunk: number = WRITE_CHUNK,
): Promise<string> {
  if (!Number.isInteger(chunk) || chunk < 3 || chunk % 3 !== 0) throw new Error('the piece length must be a multiple of 3');
  const first = await writer.writeFile({ path, data: toBase64(bytes.subarray(0, chunk)), directory });
  for (let at = chunk; at < bytes.length; at += chunk) {
    await writer.appendFile({ path, data: toBase64(bytes.subarray(at, at + chunk)), directory });
  }
  return first.uri;
}

/** The message of whatever was thrown. A rejection from the native side may be a plain object with a `message`. */
export function messageOf(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.length > 0) return message;
  }
  return typeof error === 'string' ? error : String(error);
}

/**
 * True when a share or save sheet was closed by the person without sending the file anywhere. Capacitor's Share
 * plugin rejects with the message "Share canceled" on both platforms; closing the sheet is a choice, not a failure.
 */
export function dismissed(error: unknown): boolean {
  return /\bshare cancell?ed\b/i.test(messageOf(error));
}
