# F-0010 meaning of the objective under the owner's correction (answer from the agent's Claude, 2026-12-27; replaces F-0005)

Ruling body: the owner, in core/GOALS.md (2026-12-27). The goal: "to reverse edits on other peoples photos to catch catfish when they try and send fake or filtered photos". Two limits this home had written are not the owner's: that the original must exist, and that AI is never used to undo AI. Where a file of the home names F-0005, read this fact.

## The case
A person R receives a picture or video file F from a sender S. R holds F and nothing else of S's: not S's library, device or export. F has a history: capture, zero or more edits, then whatever the messenger did on the way (often: metadata stripped, rescaled, compressed again).
- filter: an edit applied for look after capture (colour, tone, blur, smoothing, reshaping, overlay).
- AI: an edit computed by a trained model, or content synthesised by one (erase, fill, expand, enhance, upscale, retouch, restyle, full generation). A fake is a file whose whole content was generated.
- unfilter(F): the media as it was before the filter. un-AI(F): the media as it was before the AI edit.

## The answer for each (F, operation): one of four states
- DETERMINISTIC_COMPLIANCE, always with a basis:
  - `original`: the earlier media itself, returned from a named source with the evidence that it precedes the edit (W1, W2, W4, W6, W9; W5 when the record carries it).
  - `record`: the file's own record proves no such edit was applied; F is the answer (W5).
  - `reversal`: an earlier picture computed from F alone by a named, repeatable method that found an edit and reversed it (W7, W8). It is an estimate. W7's proofs (`app/test/W7.*`) stand: many earlier pictures lead to the same F, so a reversal is never called the original.
- DETERMINISTIC_VIOLATION: a record or a generator's own mark proves nothing earlier exists to return (a fake: W5, W10).
- NO_DETERMINISTIC_OUTCOME: no proof in reach, and no method of this build found an edit it can reverse. The answer names what was looked for, what would settle it and who holds it. A method that finds signs of an edit it cannot reverse, or signs of full generation without proof, says so here, in `edits` and the condition.
- INVALID_INPUT: not a readable picture or video.

## What a reversal must meet (the gate of W7 and W8)
1. The edit is named: its kind, where in the picture, and what was measured. No edit found means no reversal: an unedited photo is never "improved". Finding nothing is NO_DETERMINISTIC_OUTCOME, not proof that nothing was done.
2. Repeatable: fixed code, fixed weights named by their SHA-256, no random draw, no clock. The same F gives the same output bytes; a test proves it.
3. Said to be an estimate, on the screen ("Reversed (estimate)", apart from "Returned" and "Nothing to undo"), in `output.note`, and inside the output file (a text field stating it was made by fishifry, by which method). M2 stands: fishifry never makes a file pass as untouched.
4. The method and its weights may be used under their own licence, read at the source and quoted in the way's facts. Weights and libraries are dependencies fetched by the build with a checked SHA-256, as npm packages are (F-0007); they are not written into the home.
Never returned: a relabelled F (M2); a score alone as the answer (M4); a reversal called the original; output of a method that draws randomness.

## Contract of the portable core (TypeScript, `app/src/core/types.ts`; lines marked new came with this fact)
```ts
type State = 'DETERMINISTIC_COMPLIANCE' | 'DETERMINISTIC_VIOLATION' | 'NO_DETERMINISTIC_OUTCOME' | 'INVALID_INPUT';
type Operation = 'unfilter' | 'un-ai';
type Basis = 'original' | 'record' | 'reversal';                         // new
interface EditFound { kind: string; where: string; measure: string }     // new: what, where in the picture, what was measured
interface Method { name: string; version: string; weights?: string }     // new: weights = SHA-256 of the model file
interface Raster { width: number; height: number; data: Uint8ClampedArray }  // new: RGBA, 8 bits, rows top to bottom, as decoded
interface Finding {
  way: string; operation: Operation; state: State;
  condition: string; evidence: string[]; requirement?: string;
  output?: { bytes: Uint8Array; mime: string; note: string };
  deviceOutput?: DeviceOutput;                                           // F-0009
  basis?: Basis;        // new. With COMPLIANCE: absent reads as 'original' when there is an output, 'record' when there is none
  edits?: EditFound[];  // new. Any state. Required, one or more, with basis 'reversal'
  method?: Method;      // new. Required with basis 'reversal'
}
interface MediaInput { /* F-0007, F-0009 */ pixels?: () => Promise<Raster> }  // new: set by the platform; for a video, absent until a frame source exists
interface Way { id: string; probe(input: MediaInput): Promise<Finding[]>; }
```
- A finding with basis 'reversal' and no output, no edit or no method counts as a failed way.
- Verdict per operation, unchanged: COMPLIANCE if any way returns it; else VIOLATION if any way proves it; else INVALID_INPUT if no way could read F; else NO_DETERMINISTIC_OUTCOME. Every successful finding is kept and shown: basis `original` first, then `record`, then `reversal`; way order within each.
- Pixels: the web view decodes (the platform sets `input.pixels`); Node has no decoder, so a way keeps its mathematics in pure functions over `Raster` and its tests hand rasters straight to them. A reversal is written as PNG by the fixed encoder (`app/src/ways/W4/png.ts`, to move to `app/src/core/`), so the same pixels give the same bytes on every device.

## Where the work runs
"No media leaves the device" was this home's line (F-0005), not a rule of any ruling body. It is now a door state, not a limit. Evidence that selects the device (H1) first: no rule gates it; nothing is spent; the same engine ships to both phones (F-0006, 2). H2 (the Sprite) and H3 (a hosted model through a connector) send another person's photo off the phone, which brings in ruling bodies H1 does not meet (Fly's terms, the service's terms, the law on pictures of people), and H3 needs a connector and spending that are the owner's by hand. They stay exposed and are taken when H1 terminates. W9 cannot work without a search service; its ruling bodies are that service's terms.
