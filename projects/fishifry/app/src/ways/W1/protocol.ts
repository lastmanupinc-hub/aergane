// What W1 asks the device side (PlatformBridge.call) and what it expects back.
// The iOS plugin in native/W1/ios answers these; its jsName is FishifryW1 and each method is the part after "W1.".

export const METHOD = {
  /** {} -> { access } */
  access: 'W1.access',
  /** {} -> { access }; shows the system's permission prompt when the status is notDetermined. */
  requestAccess: 'W1.requestAccess',
  /** {} -> Picked, or { cancelled: true }. The system picker; needs no permission. */
  pick: 'W1.pick',
  /** { ref } -> Description */
  describe: 'W1.describe',
  /** { ref } -> Adjustment */
  adjustment: 'W1.adjustment',
  /** { ref, type, maxBytes, allowNetwork } -> Exported. Copies one resource of the item out to a private file. */
  export: 'W1.copyOut',
  /** { token, offset, length } -> { data: base64 } */
  read: 'W1.read',
  /** { token } -> {} */
  release: 'W1.release',
  /** { ref, type, allowNetwork } -> { completed }; writes the resource to a file and opens the system share sheet. */
  share: 'W1.share',
} as const;

/** Error codes the device side rejects with. */
export const CODE = {
  networkRequired: 'NETWORK_REQUIRED',
  noAccess: 'NO_ACCESS',
  notFound: 'NOT_FOUND',
} as const;

export type Access = 'authorized' | 'limited' | 'denied' | 'restricted' | 'notDetermined';
export const ACCESS: readonly Access[] = ['authorized', 'limited', 'denied', 'restricted', 'notDetermined'];

export interface LibraryResource {
  /** PHAssetResourceType by name: photo, video, fullSizePhoto, fullSizeVideo, adjustmentData, pairedVideo, alternatePhoto ... */
  type: string;
  mime: string;
  name: string;
}

export interface Description {
  access: Access;
  /** The library returned an item for the reference under the current access. */
  found: boolean;
  mediaType: 'image' | 'video' | 'audio' | 'unknown';
  hasAdjustments: boolean;
  resources: LibraryResource[];
}

export interface Adjustment {
  formatIdentifier: string;
  formatVersion: string;
}

export type Exported =
  | { tooLarge: false; token: string; size: number; mime: string; name: string }
  | { tooLarge: true };

export interface Picked {
  /** The library's identifier of the picked item; null when the system gave none. */
  ref: string | null;
  /** Handle for reading the picked (current) file with METHOD.read. */
  token: string;
  size: number;
  name: string;
  mime: string;
}

/** The largest original W1 hands over in memory. Larger ones are saved by the device side (METHOD.share). */
export const MAX_OUTPUT_BYTES = 128 * 1024 * 1024;
/** Bytes asked for per METHOD.read call. */
export const CHUNK_BYTES = 1024 * 1024;
