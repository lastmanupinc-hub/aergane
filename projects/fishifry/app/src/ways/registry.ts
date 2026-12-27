// The way registry. One line registers a way: its folder exports `way`, and the line re-exports it under its id.
// The gate orders ways by id (W1, W2, ... W10), not by the order of these lines.
//
//   export { way as W1 } from './W1/index.ts';
//   export { way as W2 } from './W2/index.ts';
//   export { way as W3 } from './W3/index.ts';
//   export { way as W4 } from './W4/index.ts';
//   export { way as W5 } from './W5/index.ts';
//   export { way as W6 } from './W6/index.ts';
//   export { way as W7 } from './W7/index.ts';
//
// It starts empty.

export {};
