// The capture side of W4: asks the device for its sensor data through the platform bridge.
// Native methods (plugin FishifryW4; source in app/native/W4, not built yet):
//   W4.capabilities  -> { raw: boolean, reason?: string, details: string[] }
//   W4.captureStill  -> { handle, name, size, record: { platform, path, details } }
//   W4.read          { handle, offset, length } -> { base64 }
//   W4.discard       { handle } -> {}

import type { Finding, MediaInput, Operation, PlatformBridge } from '../../core/types.ts';

export type CapturePath = 'camera2/RAW_SENSOR' | 'avfoundation/bayer-raw';

/** What the native side reports about a capture it made. Only fishifry's own capture flow puts one on an input. */
export interface CaptureRecord {
  platform: 'android' | 'ios';
  path: CapturePath;
  /** What the platform reported at capture time, for the evidence list. */
  details: string[];
}

export interface CapturedInput extends MediaInput {
  capture?: CaptureRecord;
}

/** The platform owner's own definition of each capture path (facts/tandem/W4/facts.md). */
export const CONTRACT: Record<CapturePath, { platform: 'android' | 'ios'; words: string; source: string }> = {
  'camera2/RAW_SENSOR': {
    platform: 'android',
    words:
      'Android defines RAW_SENSOR as the "general raw camera sensor image format, usually representing a single-channel Bayer-mosaic image", ' +
      'and a DNG as storing "pixel data from camera sensors with minimal pre-processing applied"',
    source: 'developer.android.com/reference/android/graphics/ImageFormat and /android/hardware/camera2/DngCreator',
  },
  'avfoundation/bayer-raw': {
    platform: 'ios',
    words:
      'Apple says "RAW formats contain minimally processed image data from the camera sensor" and that shooting in them ' +
      '"bypasses the advanced processing that the image-capture pipeline provides"',
    source: 'developer.apple.com/documentation/avfoundation/capturing-photos-in-raw-and-apple-proraw-formats',
  },
};

const OPERATIONS: Operation[] = ['unfilter', 'un-ai'];

function refusal(condition: string, evidence: string[], requirement: string): Finding[] {
  return OPERATIONS.map((operation) => ({ way: 'W4', operation, state: 'NO_DETERMINISTIC_OUTCOME', condition, evidence, requirement }));
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

interface NativeCapabilities {
  raw: boolean;
  reason?: string;
  details?: string[];
}

interface NativeCapture {
  handle: string;
  name: string;
  size: number;
  record: CaptureRecord;
}

/**
 * Takes one still picture as sensor data. Gives the input to put through the gate, or the refusal when the device
 * offers no sensor data to apps. `release` drops the native copy once the answer has been saved or dismissed.
 */
export async function captureStill(
  platform: PlatformBridge,
): Promise<{ input: CapturedInput; release: () => Promise<void> } | { refused: Finding[] }> {
  const can = await platform.call<NativeCapabilities>('W4.capabilities');
  if (!can.raw) {
    return {
      refused: refusal(
        `This device's camera does not hand its sensor data to apps${can.reason ? `: ${can.reason}` : ''}.`,
        can.details ?? [],
        platform.platform === 'android'
          ? 'A camera that reports the RAW capability (REQUEST_AVAILABLE_CAPABILITIES_RAW). The device maker holds that.'
          : 'A camera that offers a Bayer RAW photo format (single cameras such as wide and tele). Apple holds that.',
      ),
    };
  }
  const shot = await platform.call<NativeCapture>('W4.captureStill');
  const contract: (typeof CONTRACT)[CapturePath] | undefined = shot.record ? CONTRACT[shot.record.path] : undefined;
  if (!contract || contract.platform !== platform.platform || shot.record.platform !== platform.platform) {
    throw new Error('the capture came back without a record of the sensor path it used');
  }
  const input: CapturedInput = {
    name: shot.name,
    size: shot.size,
    async read(offset, length) {
      const start = Math.min(Math.max(0, Math.floor(offset)), shot.size);
      const end = Math.min(shot.size, start + Math.max(0, Math.floor(length)));
      if (end === start) return new Uint8Array(0);
      const part = await platform.call<{ base64: string }>('W4.read', { handle: shot.handle, offset: start, length: end - start });
      return fromBase64(part.base64);
    },
    platform,
    capture: { platform: shot.record.platform, path: shot.record.path, details: [...(shot.record.details ?? [])] },
  };
  return { input, release: async () => void (await platform.call('W4.discard', { handle: shot.handle })) };
}

/** What W4 can say about video: nothing to return, on either platform, and why. */
export function videoFindings(platform: 'android' | 'ios'): Finding[] {
  if (platform === 'android') {
    return refusal(
      'Android hands apps sensor data for still pictures only. Video leaves the camera through an encoder, after the device has processed it.',
      [
        'MediaRecorder.VideoEncoder lists APV, AV1, Dolby Vision, H.263, H.264, HEVC, MPEG-4 SP, VP8 and VP9; none is sensor data',
        'the RAW capability is defined for RAW_SENSOR image buffers and DNG files, not for a recording',
      ],
      'A platform API that records the sensor mosaic as video. Google and the device maker hold that; none is documented.',
    );
  }
  return refusal(
    'Apple documents sensor RAW capture for still photos. For video there is Apple ProRes RAW, in Apple\'s own codec, on iPhone 17 Pro or later with an external drive; fishifry\'s pipeline cannot read that codec.',
    [
      'Apple (Final Cut Camera guide): "With iPhone 17 Pro or later and an external storage device, you can record Apple ProRes RAW"',
      'AVFoundation names the codec types proResRAW and proResRAWHQ without describing a capture setup',
    ],
    'A documented capture setup for ProRes RAW and a reader for it, both held by Apple; and an iPhone 17 Pro or later with an external drive.',
  );
}
