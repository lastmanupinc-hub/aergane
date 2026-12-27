// The contract of the portable core (F-0010, which replaces F-0005). One module per way; the gate turns their findings into a verdict.

export type State =
  | 'DETERMINISTIC_COMPLIANCE'
  | 'DETERMINISTIC_VIOLATION'
  | 'NO_DETERMINISTIC_OUTCOME'
  | 'INVALID_INPUT';

export type Operation = 'unfilter' | 'un-ai';

export interface Output {
  bytes: Uint8Array;
  mime: string;
  note: string;
}

/**
 * A returned original that stays on the device side: too large to hand over in memory, so the device saves it itself
 * (F-0009). `method` is called with `args` on the PlatformBridge the input carried; it opens the system's own save
 * or share sheet. The bytes never pass through the page.
 */
export interface DeviceOutput {
  method: string;
  args: Record<string, unknown>;
  mime: string;
  note: string;
}

/**
 * How a DETERMINISTIC_COMPLIANCE was reached (F-0010). 'original': the earlier media itself, from a named source.
 * 'record': the file's own record proves no such edit. 'reversal': an earlier picture computed from the file alone
 * by a named, repeatable method; an estimate, never called the original.
 */
export type Basis = 'original' | 'record' | 'reversal';

/** One edit a way found: what it is, where in the picture, and what was measured. */
export interface EditFound {
  kind: string;
  where: string;
  measure: string;
}

/** The method behind a reversal. `weights` is the SHA-256 of the model file (64 hexadecimal digits, lower case), when there is one. */
export interface Method {
  name: string;
  version: string;
  weights?: string;
}

/**
 * Decoded pixels: RGBA, 8 bits a sample, not premultiplied, rows top to bottom. The picture as the person sees it:
 * upright (the file's orientation tag applied) and in sRGB (the file's colour profile applied).
 */
export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * Why `MediaInput.pixels()` gave no raster. It rejects with an Error that carries one of these as `code`:
 * UNREADABLE (the file's bytes could not be read), UNDECODABLE (this device's engine cannot decode the file as a
 * picture), TOO_LARGE (more bytes or more pixels than this build decodes; the message names the limit),
 * NO_READBACK (the engine does not hand decoded pixels back as they are). A way catches it and says so in its
 * finding (NO_DETERMINISTIC_OUTCOME); it is a property of the file or the device, not a defect of the way.
 */
export type PixelsRefusal = 'UNREADABLE' | 'UNDECODABLE' | 'TOO_LARGE' | 'NO_READBACK';

export interface Finding {
  /** 'W1' ... for a way; 'gate' for a finding the gate itself writes. */
  way: string;
  operation: Operation;
  state: State;
  /** The precise condition, in words. */
  condition: string;
  /** What in the file or library proves it. */
  evidence: string[];
  /** For a refusal: what would clear it and who holds it. */
  requirement?: string;
  /** Only with DETERMINISTIC_COMPLIANCE. */
  output?: Output;
  /** Only with DETERMINISTIC_COMPLIANCE, and never beside `output`: the same original, held by the device. */
  deviceOutput?: DeviceOutput;
  /**
   * Only with DETERMINISTIC_COMPLIANCE. Absent reads as 'original' when there is an output, 'record' when there is
   * none (`basisOf` in core/gate.ts). 'original' needs an output; 'record' has none; 'reversal' needs `output` built
   * by `reversalOutput` (core/reversal.ts), one or more `edits` and a `method`, or the gate counts the way as failed.
   */
  basis?: Basis;
  /** Edits found, with any state. One or more are required with basis 'reversal'. */
  edits?: EditFound[];
  /** Required with basis 'reversal'. */
  method?: Method;
}

export interface Way {
  id: string;
  probe(input: MediaInput): Promise<Finding[]>;
}

export type Kind = 'picture' | 'video';

export type Format =
  | 'jpeg'
  | 'png'
  | 'gif'
  | 'webp'
  | 'tiff'
  | 'dng'
  | 'heif'
  | 'avif'
  | 'mp4'
  | 'mov'
  | 'webm'
  | 'matroska';

/** What the first bytes of the file say it is. */
export interface Container {
  format: Format;
  kind: Kind;
  mime: string;
  /** The signature that decided it, in words. */
  detail: string;
}

/**
 * The device side that a way may need (the photo library for W1, the camera for W4).
 * Absent on the web and until a native plugin provides it. `call` is the one entry point,
 * so a way can add native methods without this type changing.
 */
export interface PlatformBridge {
  platform: 'android' | 'ios';
  call<T>(method: string, args?: Record<string, unknown>): Promise<T>;
}

/** One picked file. Random access, so a way can parse a large video without holding it in memory. */
export interface MediaInput {
  name: string;
  /** Length in bytes. */
  size: number;
  /** Bytes [offset, offset + length), shorter at the end of the file, empty past it. */
  read(offset: number, length: number): Promise<Uint8Array>;
  /** Set by the gate before any way is probed. */
  container?: Container;
  /** The device library's reference for this item (asset id, content URI) when it was picked from the library. */
  ref?: string;
  platform?: PlatformBridge;
  /**
   * The decoded picture, set by the platform where a decoder exists (F-0010; src/platform/pixels.ts). Absent in
   * Node, and the gate takes it off a video until a frame source exists. Decoded once for an input: every call
   * gives the same raster, shared by the ways, so a way reads it and never writes into it. A file that cannot be
   * decoded rejects with a `PixelsRefusal` code.
   */
  pixels?: () => Promise<Raster>;
}

export interface Verdict {
  operation: Operation;
  state: State;
  /**
   * The findings that decide the state, in way order. With COMPLIANCE: every successful finding, basis 'original'
   * first, then 'record', then 'reversal', way order within each.
   */
  deciding: Finding[];
  /** Every finding for this operation, in way order. */
  findings: Finding[];
}

export interface GateResult {
  name: string;
  size: number;
  /** Absent when the file is not a readable picture or video. */
  container?: Container;
  /** Ids of the ways that were probed, in order. */
  probed: string[];
  unfilter: Verdict;
  unAi: Verdict;
}
