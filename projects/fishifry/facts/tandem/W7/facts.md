# W7 facts: blind estimate-and-invert (tandem for way W7, 2026-12-26)

Outcome: the way terminates. NO_DETERMINISTIC_OUTCOME for P3, P4, P5 and P6. No way module is written; the gate's own finding is the answer. Proofs are executed in `app/test/W7.identifiability.test.ts`, `W7.non-injective.test.ts`, `W7.un-ai.test.ts` (22 tests, all pass on Node 24.24.0; all three files type-check under the project's compiler options).

## The question in symbols
- X: the set of pictures (sample arrays of one size and depth; a video is a sequence of them plus sound). F: the family of filters that might have been applied, each a function T: X -> Y. Seen: y = T(x). Not seen: x, and T.
- A blind inverse is one function g with g(T(x)) = x for every T in F and every x in X.
- Candidates for one output: S(y) = { x : T(x) = y for some T in F }. g exists exactly when every S(y) on the range has one member.

## Proved
1. Condition. g exists if and only if, for all T1, T2 in F (T1 = T2 included), T1(x1) = T2(x2) implies x1 = x2. Proof: if g exists, apply it to both sides. If the condition holds, g(y) = "the one x that reaches y" is well defined. So every member must be one-to-one, and no two members may reach a common output from different inputs.
2. Pictures to pictures, finitely many (8-bit files of one size). A one-to-one map of a finite set to itself is a bijection, g is then the inverse of every member, so all members are equal: **F has exactly one member and it is a bijection.** An inverse from the output alone exists only when the transform is already known. Executed, exhaustive on 3 levels: of 27 maps the 6 bijections have an inverse as families of one; none of the 351 families of two has one.
3. "No filter" as a possibility. If the identity is in F then T(x) = identity(T(x)), so g(T(x)) is both x and T(x): no other member may change any picture. This holds on any X, real-valued samples included; it does not depend on quantisation. Consequence: **the samples never say whether a filter was applied at all**; (no filter, y) and (T, x) are the same bytes. Executed.
4. Larger output space. With T: X -> Y an inverse can serve several members only where their ranges never meet from different inputs, which means the output itself tells which transform was applied. That is a record carried in the file: way W3 (declared transform) or W5 (provenance). It is not blind.
5. One output, two unknowns. y = x + b and y = a·x each have a candidate x for every b, every a. Executed with fixed vectors: two pictures, two offsets, same bytes; two pictures, two gains, same bytes.
6. A known family is not enough. Family: every non-decreasing tone curve, applied per sample. Exhaustive on all 256 pictures of 4 samples x 2 bits: 24 pictures have one candidate (exactly those using all four levels), 232 have two or more. Add one more filter in common use, the negative: no picture has one candidate (the fewest is 2). The 24 existed only because the family was assumed to end at tone curves; that assumption is knowledge of what was applied, the missing record itself.
7. No record, no family. Without a record F is every function. For any y and any other picture x, "replace with y" sends x to y, and so does a bijection of X (swap x and y). S(y) = X: the output excludes nothing. Executed on 16 x 16 pairs.
8. Estimating from the samples replaces the record with a prior about pictures. Executed: a red wall nobody filtered and a grey wall with a red tint are the same bytes; a grey-world estimate returns the grey wall for both, right for one history and wrong for the other, and the bytes cannot say which. A prior, a best fit and a similarity threshold are not proof (F-0005).

## Even a known filter is rarely one-to-one on 8-bit files (the limits W3 inherits)
Each is executed as two different inputs with one output under one fixed, known transform.
- Clipping: +100 sends 200 and 250 to 255; 156 of 256 levels remain.
- Rounding after a contraction: contrast x 0.5 about mid-grey leaves 129 of 256 levels.
- Gamma at 8 bits: sRGB code to linear-light code leaves 183 of 256 levels (codes 0 to 6 all become 0); linear to sRGB leaves 183 too. Transfer function: at or below 0.04045 divide by 12.92, above it ((c + 0.055) / 1.055)^2.4; inverse above 0.0031308 is 1.055·c^(1/2.4) - 0.055, else 12.92·c (W3C CSS Color 4 sample code, https://drafts.csswg.org/css-color-4/conversions.js, read 2026-12-26 through a summariser; IEC 61966-2-1 itself is sold, not readable, not read).
- Desaturation: a colour matrix of rank 1; (255, 0, 0) and (0, 76, 0) both become grey 54.
- Blur: a moving average of width 3 sends a striped row (10, 20, 30, ...) and a flat row (20, ...) to the same row; the stripe is in its null space.
- Chroma subsampling: one stored sample for four keeps their mean; (100, 100, 100, 100) and (90, 110, 90, 110) are one sample.
- JPEG, in the standard's words (ITU-T T.81 | ISO/IEC 10918-1, https://www.w3.org/Graphics/JPEG/itu-t81.pdf, text extracted and read 2026-12-26): 4.2 "Those based on the discrete cosine transform (DCT) are lossy"; 3.1.84 "lossy: A descriptive term for encoding and decoding processes which are not lossless."; A.3.4 "The uniform quantizer is defined by the following equation. Rounding is to the nearest integer: Sqvu = round(Svu / Qvu)" and "Rvu = Sqvu × Qvu". Executed: coefficients 17 and 23 at step 16 are both 1 and both come back 16; at the finest table possible (every step 1) a flat 8x8 block and the same block with one sample one level higher have the same 64 quantised coefficients (largest difference 0.24, under the rounding step 0.5); with the standard's example Table K.1 a ±2 checkerboard and a flat block have the same 64 coefficients (largest 13.1 where the step is 99). Table K.1: the left four columns were read from the extracted text; the extraction prints the right four with a spurious leading digit, so those were entered from the table as published; the smallest step the assertion leans on is 12 against a coefficient of 0.52.
- Not read: the video coding standards. The argument above does not need them; items 1 to 3 hold for any media set X.

## un-AI
- Erase, fill, expand: the step writes a region R from the surroundings and the model's own inputs (weights, prompt, seed). The result does not read what R held, so every content of R is a candidate: L^|R| originals for L levels, whatever the model. Executed: two originals that differ only inside R give the same bytes under two different stand-in models; exhaustive on 3 samples x 2 bits, every output has exactly 4 originals under three different models.
- Retouch, enhance, restyle (steps that do read the region): unknown maps of pictures to pictures, so items 1 to 3 apply; a known one is still many-to-one. Executed: a median of three removes a blemish, and the row with and without the blemish give one output.
- Full generation: there is no earlier media. Whether a given file is captured or generated is not a function of its samples: for every picture both histories exist (a scene that held these values; a generator whose range includes them). Executed on every 2-sample, 2-bit picture. A classifier's answer is a score (meta-gate M4). Only a record decides (W5).
- Which region was changed is not a function of the samples either: by item 3 every region of every picture fits "nothing was changed here".

## Does any case survive?
- Inside W7 (no record): none. The output alone determines the input only when F is one bijection and the file was stored without loss after it. Then the transform is known, which is W3's premise, not W7's.
- Considered and closed:
  - A reference in the scene (a colour chart): it fixes T only inside an assumed family and against an assumed unfiltered rendering of the chart (camera and light unknown). Both assumptions are records the file does not carry.
  - Statistics of natural pictures: a prior (item 8).
  - Two files of one original under two filters: more equations, the family still unknown; by item 7 each file is still a candidate original of the other.
  - The identity as an answer ("nothing was applied, return F unchanged"): never provable from samples (item 3); F-0005 already asks for the file's own record.

## Boundary text for the library (termination of W7)
- gate state: NO_DETERMINISTIC_OUTCOME (terminal for the way; nothing inside the way clears it)
- doors: W7, for P3, P4, P5, P6
- step refused, verbatim: "estimate the filter or AI step from the file's samples alone and return its inverse as the earlier picture or video"
- refused by: arithmetic, not by an agency. The earlier media is not a function of the later samples (items 1 to 3, 7; un-AI: the region's earlier content is not read by the step that replaced it).
- precise condition: the file's samples are the only input. For every such file more than one earlier media fits, "no filter was applied" among them, and nothing in the samples selects one.
- requirement to clear: the earlier media itself, or a record that states the exact transform and that it is one-to-one on the stored samples with no lossy coding after it.
- ruling body: the holder of the original. That is whoever took, edited or generated the file; the device, app or library that kept the original beside the edit (W1, W6); the file itself where it still carries the earlier data (W2) or the exact transform (W3); the signer of its provenance (W5).
- not crossed by: ways W1 to W6. Crossed by: returning an estimate, a best fit or a reconstruction as the earlier media (M3), or a score in place of an answer (M4).

## What this settles for the other ways (no change to F-0005)
- W3: a declared transform counts only if it is a bijection on the stored sample lattice (8-bit integers after rounding and clipping, not the real-valued formula) and nothing lossy was applied after it. Every item in "Even a known filter" fails that.
- W2: a difference between an embedded preview and the main picture proves that they differ. It does not prove which is earlier or that a filter separates them; that has to come from the file's own statement.
- W5: "no transform was applied" and "fully synthetic" can only come from a record; samples decide neither.
- Gate: unchanged. Its own NO_DETERMINISTIC_OUTCOME finding already names the requirement in the same terms as the boundary above.
