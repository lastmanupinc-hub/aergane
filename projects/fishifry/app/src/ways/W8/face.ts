// Where the faces are: YuNet (face_detection_yunet_2023mar, Shiqi Yu and others, MIT), its input made and its
// output read by W8's own arithmetic. FALdetector was trained on face crops, so it is asked about faces only.

import type { Raster } from '../../core/types.ts';
import { exp, resize } from './math.ts';
import type { Box } from './math.ts';

/** The side of the model's square input, and the grid steps of its three outputs. */
export const INPUT = 640;
export const STRIDES = [8, 16, 32] as const;
/** A face counts from this score (the model's own sample uses it), and two boxes are one face from this overlap. */
export const MIN_SCORE = 0.9;
export const MAX_OVERLAP = 0.3;
/**
 * The picture is asked twice: fitted into 640 and into 320. The model's card: "faces of pixels between around 10x10
 * to 300x300"; a face that fills the picture is larger than that at 640 and inside the range at 320.
 */
export const FITS = [640, 320] as const;

export interface Face {
  /** In pixels of the picture; may reach past its edge. */
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
}

export interface Asked {
  /** 3 x 640 x 640: planes B, G, R, values 0 to 255, the picture in the top left corner, zero elsewhere. */
  data: Float32Array;
  /** Pixels of the picture per pixel of the input, across and down. */
  scaleX: number;
  scaleY: number;
}

/** The picture as YuNet's input, fitted into a square of `fit` pixels (never enlarged). */
export function ask(picture: Raster, fit: number): Asked {
  const longer = picture.width > picture.height ? picture.width : picture.height;
  let small = picture;
  if (longer > fit) {
    const w = Math.floor((picture.width * fit) / longer + 0.5), h = Math.floor((picture.height * fit) / longer + 0.5);
    small = resize(picture, w < 1 ? 1 : w, h < 1 ? 1 : h);
  }
  const plane = INPUT * INPUT;
  const data = new Float32Array(plane * 3);
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const p = (y * small.width + x) * 4, o = y * INPUT + x;
      data[o] = small.data[p + 2]!;
      data[plane + o] = small.data[p + 1]!;
      data[plane * 2 + o] = small.data[p]!;
    }
  }
  return { data, scaleX: picture.width / small.width, scaleY: picture.height / small.height };
}

/** The model's outputs (cls_8, obj_8, bbox_8, ... for each grid step) as faces in pixels of the picture. */
export function decode(out: Record<string, Float32Array>, asked: Asked): Face[] {
  const faces: Face[] = [];
  for (const stride of STRIDES) {
    const cols = INPUT / stride, rows = INPUT / stride;
    const cls = out[`cls_${stride}`], obj = out[`obj_${stride}`], bbox = out[`bbox_${stride}`];
    if (!cls || !obj || !bbox || cls.length !== cols * rows || obj.length !== cols * rows || bbox.length !== cols * rows * 4) {
      throw new Error(`the face detector's output for grid step ${stride} is not the shape its model file states`);
    }
    for (let i = 0; i < cols * rows; i++) {
      const c = cls[i]! < 0 ? 0 : cls[i]! > 1 ? 1 : cls[i]!;
      const o = obj[i]! < 0 ? 0 : obj[i]! > 1 ? 1 : obj[i]!;
      const score = Math.sqrt(c * o);
      if (!(score >= MIN_SCORE)) continue;
      const col = i % cols, row = Math.floor(i / cols);
      const cx = (col + bbox[i * 4]!) * stride, cy = (row + bbox[i * 4 + 1]!) * stride;
      const w = exp(bbox[i * 4 + 2]!) * stride, h = exp(bbox[i * 4 + 3]!) * stride;
      if (!(w > 0 && h > 0 && w < Infinity && h < Infinity && cx === cx && cy === cy)) continue;
      faces.push({
        x: (cx - w / 2) * asked.scaleX,
        y: (cy - h / 2) * asked.scaleY,
        width: w * asked.scaleX,
        height: h * asked.scaleY,
        score,
      });
    }
  }
  return faces;
}

function overlap(a: Face, b: Face): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.width * a.height + b.width * b.height - w * h);
}

/** A fixed order: the given key first, then left to right, top to bottom, wider, taller. No two different faces compare equal. */
function order(key: (f: Face) => number): (a: Face, b: Face) => number {
  return (a, b) => key(b) - key(a) || a.x - b.x || a.y - b.y || a.width - b.width || a.height - b.height;
}

/** One box a face: the best score stays, and every box that overlaps it by more than MAX_OVERLAP goes. */
export function distinct(faces: readonly Face[]): Face[] {
  const kept: Face[] = [];
  for (const face of [...faces].sort(order((f) => f.score))) {
    if (kept.every((k) => overlap(k, face) <= MAX_OVERLAP)) kept.push(face);
  }
  return kept;
}

/** Largest first. */
export function bySize(faces: readonly Face[]): Face[] {
  return [...faces].sort(order((f) => f.width * f.height));
}

/**
 * The crop FALdetector is asked about, for one face. Its authors start from their detector's box, which is about
 * square, and widen it "wid // 2.5" to the left, right and below and "wid // 1.5" above, cut at the picture's edge.
 * YuNet's box is taller than wide, so the square here has the mean of its two sides, on the same centre.
 */
export function cropFor(face: Face, pictureWidth: number, pictureHeight: number): Box {
  const side = (face.width + face.height) / 2;
  const cx = face.x + face.width / 2, cy = face.y + face.height / 2;
  const left = Math.floor(cx - side / 2), top = Math.floor(cy - side / 2);
  const wid = Math.floor(side);
  const clamp = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v);
  return {
    left: clamp(left - Math.floor(wid / 2.5), pictureWidth - 1),
    top: clamp(top - Math.floor(wid / 1.5), pictureHeight - 1),
    right: clamp(left + wid + Math.floor(wid / 2.5), pictureWidth - 1),
    bottom: clamp(top + wid + Math.floor(wid / 2.5), pictureHeight - 1),
  };
}
