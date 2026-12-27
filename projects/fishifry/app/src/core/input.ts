// Makes a MediaInput from what a platform hands over. Nothing here leaves the device.

import type { MediaInput } from './types.ts';

function clamp(offset: number, length: number, size: number): [number, number] {
  const start = Math.min(Math.max(0, Math.floor(offset)), size);
  const end = Math.min(size, start + Math.max(0, Math.floor(length)));
  return [start, end];
}

export function fromBytes(name: string, bytes: Uint8Array): MediaInput {
  return {
    name,
    size: bytes.length,
    async read(offset, length) {
      const [start, end] = clamp(offset, length, bytes.length);
      return bytes.subarray(start, end);
    },
  };
}

/** A File from a file input, or any Blob. Reads only the ranges a way asks for. */
export function fromBlob(name: string, blob: Blob): MediaInput {
  return {
    name,
    size: blob.size,
    async read(offset, length) {
      const [start, end] = clamp(offset, length, blob.size);
      return new Uint8Array(await blob.slice(start, end).arrayBuffer());
    },
  };
}
