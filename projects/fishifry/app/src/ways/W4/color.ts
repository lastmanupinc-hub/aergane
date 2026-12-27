// Colour arithmetic for the fixed pipeline. Only + - * / on doubles and exact integers:
// those are correctly rounded by IEEE 754, so every engine computes the same bits. No pow, exp or log.

export type Mat = number[]; // 3x3, row-major
export type Vec = number[]; // 3

export function mul(a: Mat, b: Mat): Mat {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
    }
  }
  return out;
}

export function apply(m: Mat, v: Vec): Vec {
  return [
    m[0]! * v[0]! + m[1]! * v[1]! + m[2]! * v[2]!,
    m[3]! * v[0]! + m[4]! * v[1]! + m[5]! * v[2]!,
    m[6]! * v[0]! + m[7]! * v[1]! + m[8]! * v[2]!,
  ];
}

export function diag(v: Vec): Mat {
  return [v[0]!, 0, 0, 0, v[1]!, 0, 0, 0, v[2]!];
}

export const IDENTITY: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Inverse by cofactors. Throws when the matrix is singular. */
export function inverse(m: Mat): Mat {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (det === 0 || !Number.isFinite(det)) throw new Error('a colour matrix in the file cannot be inverted');
  return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
}

/** CIE XYZ of a white point given by its chromaticity, with Y = 1. */
export function whiteXyz(x: number, y: number): Vec {
  return [x / y, 1, (1 - x - y) / y];
}

export const D50 = whiteXyz(0.3457, 0.3585);
export const D65 = whiteXyz(0.3127, 0.329);

const BRADFORD: Mat = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];

/** Linear Bradford chromatic adaptation from one white to another. */
export function adapt(from: Vec, to: Vec): Mat {
  const a = apply(BRADFORD, from);
  const b = apply(BRADFORD, to);
  return mul(inverse(BRADFORD), mul(diag([b[0]! / a[0]!, b[1]! / a[1]!, b[2]! / a[2]!]), BRADFORD));
}

/** Linear sRGB to XYZ (D65), from the sRGB primaries and white of IEC 61966-2-1. */
function srgbToXyzD65(): Mat {
  const p = [whiteXyz(0.64, 0.33), whiteXyz(0.3, 0.6), whiteXyz(0.15, 0.06)];
  const P: Mat = [p[0]![0]!, p[1]![0]!, p[2]![0]!, 1, 1, 1, p[0]![2]!, p[1]![2]!, p[2]![2]!];
  return mul(P, diag(apply(inverse(P), D65)));
}

/** XYZ with a D50 white to linear sRGB. */
export const XYZ_D50_TO_SRGB: Mat = mul(inverse(srgbToXyzD65()), adapt(D50, D65));
/** Linear sRGB to XYZ with a D50 white. */
export const SRGB_TO_XYZ_D50: Mat = inverse(XYZ_D50_TO_SRGB);

/**
 * The sRGB transfer curve as a table from a 16-bit linear value to its 8-bit code, built with exact integers.
 * Code v is reached when 255 * encoded >= v + 1/2. With L = 65535 * linear:
 *   v <= 9  (linear segment, encoded = 12.92 * linear):       L * 510 * 1292 >= (2v + 1) * 100 * 65535
 *   v >= 10 (encoded = 1.055 * linear^(1/2.4) - 0.055):       L^5 * 538050^12 >= (2000v + 29050)^12 * 65535^5
 */
function buildEncode(): Uint8Array {
  const reached = (v: number, L: number): boolean => {
    const l = BigInt(L);
    if (v <= 9) return l * 510n * 1292n >= BigInt(2 * v + 1) * 100n * 65535n;
    return l ** 5n * 538050n ** 12n >= BigInt(2000 * v + 29050) ** 12n * 65535n ** 5n;
  };
  const table = new Uint8Array(65536);
  let from = 0;
  for (let v = 0; v < 255; v++) {
    let lo = from;
    let hi = 65536; // first L that reaches code v + 1, or 65536 when none does
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (reached(v, mid)) hi = mid;
      else lo = mid + 1;
    }
    table.fill(v, from, lo);
    from = lo;
  }
  table.fill(255, from);
  return table;
}

let encodeTable: Uint8Array | undefined;

/** 16-bit linear (0..65535) to 8-bit sRGB code. */
export function encodeTableSrgb(): Uint8Array {
  encodeTable ??= buildEncode();
  return encodeTable;
}
