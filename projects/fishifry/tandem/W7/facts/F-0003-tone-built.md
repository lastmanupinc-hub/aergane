# F-0003 kind 1 (tone) as built and measured (2026-12-27; `app/src/ways/W7/tone.ts`, proof `app/test/W7.tone.test.ts`, `W7.way.test.ts`)

## What is found
- Linear stretch T(u) = clip(round(gain u + offset)), gain above 1 and below `MAX_GAIN` 3.9. The gain is fitted with no grid: the used levels must form a digital straight line (pairwise bounds (|s - t| - 1)/d < gain < (|s - t| + 1)/d, followed outward from the fullest level).
- Gamma T(u) = round(255 (u/255)^g), g from a fixed list of 540: 0.30 to 3.00 in steps of 0.01 and their reciprocals. A gamma off the list (0.817, 1.237) is not found.
- Found needs: 4096 samples, 32 used levels, 8 empty levels each between two used producible levels, 3 in 4 of the producible levels used, every used level producible.
- `TIE` = 1/4096: a value that near to halfway may have become either level. Without it contrast x1.3 about 128 (1.3 x 5 = 6.5) was not named, and editors that compute in 32-bit floats differ.
- `ADOPT_GAPS` = 3: a map found in one channel is taken for another where it fits. Without it gamma 0.8 was undone in red and blue only, which casts a colour.
- Not found, on purpose: gain below 1 or a fade (no empty level); 6 or 7 bits brought to 8 and video levels 16..235 brought to 0..255 (storage, `STORAGE` in tone.ts; a true contrast of exactly x2 is lost with them); at most 256 colours; any alpha below 255; after 8x8 DCT rounding (a messenger).

## What the samples do not say (stated in every `measure`)
- The offset of a stretch is in the samples only up to a whole number of earlier levels. It is read by a fixed rule: about level 128, then 127.5, then 0 (plain gain), whichever fits to the sample; else "offset unknown", placed about 128. A levels edit (black 30, white 220) is read as "gain x1.342" and comes back with every level 30 lower: contrast restored to the level, brightness not.
- A drawn or rendered picture with fewer steps than levels (a gradient of 100 steps from 0 to 255) has exactly the levels of a stretch (read as "contrast x2.576 about level 127.5"). No arithmetic on the samples tells it from an edited photograph; the test keeps this on record as a known limit and the constant `DRAWN` says it in the finding. S2-core: the screen should let the person read this sentence.

## Measured (128 x 128 fixture, 16384 samples a channel; reversal against the raster before the edit)
- contrast x1.3 about 128: every sample not clipped at 0 or 255 exact; 99.55 % of all equal, largest difference 20 (clipped ones); gain x1.2: 99.33 %; gain x1.04: 100 %.
- gamma 0.7, 0.8, 1.5, 1/2.2: within 1 level, 71 to 93 % equal; gamma 2.2: within 8 levels (dark levels merged), 81 % equal. Each at least 20 dB closer than the edited raster.
- warm (red x1.15, blue x0.85): red found and exact, blue not found and left as it is.
- gain x1.1 then contrast x1.2 (no clipping): both found in two rounds, last applied first, 100 % equal.
- 40 unedited fixtures of other sizes and ranges: none found. 4096 x 4096: find 90 ms, reverse 0.3 s.
