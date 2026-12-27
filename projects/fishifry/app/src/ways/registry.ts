// The way registry. One line registers a way: its folder exports `way`, and the line re-exports it under its id.
// The gate orders ways by id (W1, W2, ... W10), not by the order of these lines.
//
// W3 (declared invertible transform) was driven to termination and has no module: its proof is a test (test/W3.*),
// and what the person is shown about it is in core/considered.ts.
//
// W5 (provenance verdict) judges a credential at a validation time. The core contract names no other source, so W5
// reads the clock of the device once per probe and every finding of W5 states the day used and where it came from.
// A reversal (W7, W8) reads no clock (F-0010).
//
// W7 to W10 are registered the same way, one line each, when their folders export `way`.

export { way as W1 } from './W1/index.ts';
export { way as W2 } from './W2/index.ts';
export { way as W4 } from './W4/index.ts';
export { way as W5 } from './W5/index.ts';
export { way as W6 } from './W6/index.ts';
