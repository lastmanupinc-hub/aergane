// What W6 needs beyond one file: the other files the person chose together with it (an export folder).
// The core types are not changed. The picker attaches `exportSet` to the MediaInput it hands to the gate;
// the gate copies the input's own properties, so the set reaches this way.

import type { MediaInput } from '../../core/types.ts';

export interface ExportEntry {
  /** Path inside the chosen set, '/' separated, e.g. `Takeout/Google Photos/Photos from 2024/IMG_0001.jpg`. */
  path: string;
  /** Length in bytes. */
  size: number;
  /** Bytes [offset, offset + length), shorter at the end of the file, empty past it. */
  read(offset: number, length: number): Promise<Uint8Array>;
}

export interface ExportSet {
  /** The picked file's own path inside the set. */
  self: string;
  /** The files of the set. Listing the picked file itself is allowed and not required. */
  entries: readonly ExportEntry[];
}

export type ExportInput = MediaInput & { exportSet?: ExportSet };

/** What a folder pick hands over: a File from `<input type="file" webkitdirectory multiple>`, or anything shaped like it. */
export interface PickedFile {
  name: string;
  size: number;
  /** Path below the picked folder. Empty or absent when files were picked one by one. */
  webkitRelativePath?: string;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}
