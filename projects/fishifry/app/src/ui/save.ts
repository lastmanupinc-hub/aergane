// Hands a returned original to the person: the share sheet on a phone, a download in a browser.
// The bytes go from memory to the app's own cache folder and from there wherever the person sends them.

import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { Output } from '../core/types.ts';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let at = 0; at < bytes.length; at += step) {
    binary += String.fromCharCode(...bytes.subarray(at, at + step));
  }
  return btoa(binary);
}

export async function save(output: Output, fileName: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const written = await Filesystem.writeFile({
      path: fileName,
      data: toBase64(output.bytes),
      directory: Directory.Cache,
    });
    await Share.share({ title: fileName, files: [written.uri] });
    return;
  }
  const url = URL.createObjectURL(new Blob([output.bytes as BlobPart], { type: output.mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
