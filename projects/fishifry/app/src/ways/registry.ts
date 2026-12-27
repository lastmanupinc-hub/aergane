// The way registry. One line registers a way: its folder exports `way`, and the line re-exports it under its id.
// The gate orders ways by id (W1, W2, ... W10), not by the order of these lines.
//
// W3 (declared invertible transform) and W7 (blind inversion) were driven to termination and have no module:
// their proofs are tests (test/W3.*, test/W7.*), and what the person is shown about them is in core/considered.ts.

export { way as W1 } from './W1/index.ts';
export { way as W2 } from './W2/index.ts';
export { way as W4 } from './W4/index.ts';
// W5 (provenance verdict) is being finished and tested by its own agent; the primary agent registers it:
// export { way as W5 } from './W5/index.ts';
export { way as W6 } from './W6/index.ts';
