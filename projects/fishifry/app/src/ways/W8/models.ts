// The models W8 runs and the runtime it runs them in. None of these files is in the home: `projects/fishifry/fetch-w8`
// fetches each against the SHA-256 named here and the build copies them beside the app (dist/w8/). Before a file is
// used its bytes are hashed again on the device; a file that is not the one named here is not run.

export type ModelName = 'yunet' | 'global' | 'local' | 'detector';

export interface FileIdentity {
  file: string;
  sha256: string;
}

/** The model files. `from` is the SHA-256 of the authors' checkpoint a converted file was made from. */
export const MODELS: Record<ModelName, FileIdentity & { title: string; from?: string }> = {
  yunet: {
    title: 'YuNet face detector (face_detection_yunet_2023mar; Shiqi Yu and others; MIT)',
    file: 'yunet.onnx',
    sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  },
  global: {
    title: "FALdetector's classifier (global.pth converted to ONNX; Wang, Wang, Owens, Zhang, Efros, ICCV 2019; Apache-2.0)",
    file: 'fal-global.onnx',
    sha256: '107e20d40c7907a9394b24e2f0ef12a71484afbf26103bd3e3cc011dd205bda3',
    from: 'aeaf8e135c018fb5298c0ed3d2fc47b39dd656708463f86713187ca62bb9586d',
  },
  local: {
    title: "FALdetector's flow predictor (local.pth converted to ONNX; Wang, Wang, Owens, Zhang, Efros, ICCV 2019; Apache-2.0)",
    file: 'fal-local.onnx',
    sha256: '331895713f303e30d724193d5da6982668935c61cf8125914ed3127ba650cfb2',
    from: 'f4413d59e61f6ecb2960263385e3b17e248acd3d1db4575666c0a02d121c7aaa',
  },
  detector: {
    title: "PE-Core Tiny detector of generated pictures (Deckard618/imdet pe_tiny, trained from Meta's Perception Encoder; Apache-2.0)",
    file: 'gen-pe-tiny.onnx',
    sha256: '87cf796d2ca7cd20039e17c4be40ff4559f58d16d29410e38e3fb8234e60c10e',
  },
};

/** onnxruntime-web (Microsoft, MIT), its WebAssembly backend alone. `module` is imported; all three are hashed first. */
export const RUNTIME = {
  name: 'onnxruntime-web',
  version: '1.31.1',
  module: 'ort.wasm.min.mjs',
  files: [
    { file: 'ort.wasm.min.mjs', sha256: 'c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234' },
    { file: 'ort-wasm-simd-threaded.mjs', sha256: '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3' },
    { file: 'ort-wasm-simd-threaded.wasm', sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d' },
  ] as readonly FileIdentity[],
} as const;

/** How every device is made to give the same numbers (tandem/W8/facts F-0002), in the words the evidence uses. */
export const RUNTIME_LINE =
  `Run in ${RUNTIME.name} ${RUNTIME.version}: WebAssembly only, one thread, fixed-width SIMD, no graphics processor. ` +
  'WebAssembly fixes the result of every floating-point operation, so the same file gives the same bytes on every device.';

/** Where the files come from: beside the app on a device, a folder in a test. */
export interface Assets {
  /** The bytes of one file. Rejects when the build does not carry it. */
  bytes(file: string): Promise<Uint8Array>;
  /** The runtime's module, imported. */
  module(file: string): Promise<unknown>;
}

/** What W8 asks of the runtime. One session at a time: a model is released before the next is opened. */
export interface Models {
  /** Runs one model on one input (32-bit floats, the dimensions given) and resolves to its outputs by name. */
  run(model: ModelName, data: Float32Array, dims: readonly number[]): Promise<Record<string, Float32Array>>;
  /** Frees every session. */
  release(): Promise<void>;
}

/** A condition of the device or the build that stops W8 before any model ran. Not a defect: the finding names it. */
export class Unavailable extends Error {
  requirement: string;
  constructor(message: string, requirement: string) {
    super(message);
    this.name = 'Unavailable';
    this.requirement = requirement;
  }
}

/** A module that validates only where fixed-width SIMD exists (one v128 constant, one lane read). */
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
]);

/** Why the runtime cannot start on this engine; undefined when it can. */
export function engineFault(scope: unknown = globalThis): Unavailable | undefined {
  const wasm = (scope as { WebAssembly?: { validate?: (bytes: Uint8Array) => boolean } }).WebAssembly;
  const need = 'Android System WebView or Chrome 91 or later; iOS 16.4 or later. The device\'s owner updates it.';
  if (!wasm || typeof wasm.validate !== 'function') return new Unavailable('this device\'s engine has no WebAssembly', need);
  let simd = false;
  try {
    simd = wasm.validate(SIMD_PROBE);
  } catch {
    simd = false;
  }
  if (!simd) return new Unavailable('this device\'s engine has no fixed-width SIMD for WebAssembly, which the model\'s runtime needs', need);
  return undefined;
}

/** SHA-256 of some bytes, as 64 hexadecimal digits in lower case. */
export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  let hex = '';
  for (const byte of new Uint8Array(digest)) hex += (byte < 16 ? '0' : '') + byte.toString(16);
  return hex;
}

const BUILD_STEP =
  'A build that carries the files: run projects/fishifry/fetch-w8 and copy its app folder to dist/w8/, ' +
  "under a content policy that lets the page fetch its own files (connect-src 'self'). The builder of this app.";
const POLICY_STEP =
  "The app's content policy with 'wasm-unsafe-eval' in script-src, which lets the page compile WebAssembly from its own files. The builder of this app.";

/**
 * Why this page may not compile WebAssembly; undefined when it may. A content policy without 'wasm-unsafe-eval'
 * refuses every compilation, and the runtime would fail later in words that name no cause. Compiling the SIMD probe
 * (31 bytes) asks the question first.
 */
export function compileFault(scope: unknown = globalThis): Unavailable | undefined {
  const wasm = (scope as { WebAssembly?: { Module?: new (bytes: Uint8Array) => unknown } }).WebAssembly;
  if (!wasm || typeof wasm.Module !== 'function') return undefined;
  try {
    new wasm.Module(SIMD_PROBE);
    return undefined;
  } catch (error) {
    return new Unavailable(`this page may not compile WebAssembly (${error instanceof Error ? error.message : String(error)})`, POLICY_STEP);
  }
}

/** One file's bytes, refused unless they are the file named. */
async function checked(assets: Assets, identity: FileIdentity): Promise<Uint8Array> {
  let bytes: Uint8Array;
  try {
    bytes = await assets.bytes(identity.file);
  } catch (error) {
    throw new Unavailable(`this build does not carry ${identity.file} (${error instanceof Error ? error.message : String(error)})`, BUILD_STEP);
  }
  const got = await sha256(bytes);
  if (got !== identity.sha256) {
    throw new Unavailable(`${identity.file} in this build has SHA-256 ${got}; the method names ${identity.sha256}, and no other file is run`, BUILD_STEP);
  }
  return bytes;
}

// The part of onnxruntime-web that W8 uses, by shape. The package is not a dependency of the type check.
interface OrtTensor {
  data: unknown;
}
interface OrtSession {
  inputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
  release(): Promise<void>;
}
interface Ort {
  env: { wasm: { numThreads?: number; simd?: unknown; proxy?: boolean } };
  InferenceSession: { create(model: Uint8Array, options: Record<string, unknown>): Promise<OrtSession> };
  Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => unknown;
}

/** The session options, fixed. */
export const SESSION = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' } as const;

/** Opens the runtime: checks the engine, hashes the runtime's files, imports it, and fixes its flags. */
export async function openModels(assets: Assets, scope: unknown = globalThis): Promise<Models> {
  const fault = engineFault(scope) ?? compileFault(scope);
  if (fault) throw fault;
  for (const identity of RUNTIME.files) await checked(assets, identity);
  let ort: Ort;
  try {
    const loaded = (await assets.module(RUNTIME.module)) as Partial<Ort> & { default?: Ort };
    ort = loaded.InferenceSession && loaded.Tensor && loaded.env ? (loaded as Ort) : (loaded.default as Ort);
    if (!ort || !ort.InferenceSession || !ort.Tensor || !ort.env) throw new Error('it does not export a runtime');
  } catch (error) {
    throw new Unavailable(`the model's runtime (${RUNTIME.module}) could not be loaded: ${error instanceof Error ? error.message : String(error)}`, BUILD_STEP);
  }
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  ort.env.wasm.proxy = false;

  let open: { model: ModelName; session: OrtSession } | undefined;
  const release = async (): Promise<void> => {
    const was = open;
    open = undefined;
    if (was) await was.session.release();
  };
  return {
    async run(model, data, dims) {
      if (!open || open.model !== model) {
        await release();
        const bytes = await checked(assets, MODELS[model]);
        open = { model, session: await ort.InferenceSession.create(bytes, { ...SESSION, executionProviders: [...SESSION.executionProviders] }) };
      }
      const session = open.session;
      const result = await session.run({ [session.inputNames[0] ?? 'input']: new ort.Tensor('float32', data, dims) });
      const out: Record<string, Float32Array> = {};
      for (const [name, value] of Object.entries(result)) {
        if (!(value.data instanceof Float32Array)) throw new Error(`output ${name} of ${MODELS[model].file} is not 32-bit floats`);
        out[name] = value.data;
      }
      return out;
    },
    release,
  };
}

/**
 * The files beside the app: `w8/` under the page's own address. Nothing is asked of any other host; the page's
 * content policy needs `connect-src 'self'` for the fetch and `'wasm-unsafe-eval'` in `script-src` for the runtime.
 */
export function webAssets(base?: string): Assets {
  const at = (file: string): string => {
    const doc = (globalThis as { document?: { baseURI?: string } }).document;
    const root = base ?? (doc && doc.baseURI ? new URL('w8/', doc.baseURI).href : undefined);
    if (!root) throw new Error('there is no page to load it from');
    return new URL(file, root).href;
  };
  return {
    async bytes(file) {
      const response = await fetch(at(file));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    async module(file) {
      const address = at(file);
      return import(/* the runtime is a file beside the app, not part of the bundle */ address);
    },
  };
}
