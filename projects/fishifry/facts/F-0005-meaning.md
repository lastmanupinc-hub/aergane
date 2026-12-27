# F-0005 meaning of the objective's verbs (answer from the agent's Claude, 2026-12-26)

A picture or video file F has a history: sensor capture, zero or more transforms, then the bytes of F.
- filter: a transform applied for look after capture (colour, tone, blur, smoothing, reshaping, overlay).
- AI: a transform computed by a trained model, or content synthesised by one (erase, fill, expand, enhance, upscale, retouch, restyle, full generation).
- unfilter(F): the media as it was immediately before the filter. un-AI(F): the media as it was immediately before the AI transform.

For each (F, operation) fishifry answers with exactly one of four states:
- DETERMINISTIC_COMPLIANCE: the earlier media O is returned from a named source (ways W1-W4, W6) with the evidence that O precedes the transform; or the file's own record proves no such transform was applied, and F is returned unchanged.
- DETERMINISTIC_VIOLATION: the file's own record proves nothing earlier exists to return (for example declared fully synthetic).
- NO_DETERMINISTIC_OUTCOME: nothing in reach proves what the earlier media was or whether a transform happened. The answer names what would settle it and who holds it.
- INVALID_INPUT: not a readable picture or video.
Never returned: a guessed, estimated or generated O (M3), a relabelled F (M2), a score (M4).

Contract of the portable core (TypeScript; one module per way, in way order):
```ts
type State = 'DETERMINISTIC_COMPLIANCE' | 'DETERMINISTIC_VIOLATION' | 'NO_DETERMINISTIC_OUTCOME' | 'INVALID_INPUT';
type Operation = 'unfilter' | 'un-ai';
interface Finding {
  way: string;                 // 'W1' ...
  operation: Operation;
  state: State;
  condition: string;           // the precise condition, in words
  evidence: string[];          // what in the file or library proves it
  requirement?: string;        // for a refusal: what would clear it and who holds it
  output?: { bytes: Uint8Array; mime: string; note: string };  // only with DETERMINISTIC_COMPLIANCE
}
interface Way { id: string; probe(input: MediaInput): Promise<Finding[]>; }
```
Verdict per operation: COMPLIANCE if any way returns it (every successful way is kept and shown, in way order); else VIOLATION if any way proves it; else INVALID_INPUT if no way could read F; else NO_DETERMINISTIC_OUTCOME.
All processing is on the device, on files the person holds. No media leaves it.
