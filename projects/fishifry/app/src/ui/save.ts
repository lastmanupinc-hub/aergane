// Hands a returned original to the person: the share sheet on a phone, a download in a browser.
// The bytes go from memory to the app's own cache folder and from there wherever the person sends them.
// An original the device itself holds (Finding.deviceOutput) never enters the page: the device saves it.

import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { DeviceOutput, Output, PlatformBridge } from '../core/types.ts';
import { dismissed, writeInPieces } from '../platform/write.ts';

export async function save(output: Output, fileName: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const uri = await writeInPieces(Filesystem, output.bytes, fileName, Directory.Cache);
    try {
      await Share.share({ title: fileName, files: [uri] });
    } catch (error) {
      if (!dismissed(error)) throw error;
    }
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

/** Asks the device to save an original it holds, through the bridge the input was asked with. */
export async function saveOnDevice(output: DeviceOutput, bridge: PlatformBridge): Promise<void> {
  await bridge.call<unknown>(output.method, { ...output.args });
}
