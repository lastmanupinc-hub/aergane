# Token data

## Before pruning

The first run on the Sprite, December 27, 2026 (UTC), under build order 1.3. Every model call is in `before-pruning.csv`.

- 577 calls in 12 sessions read 52,548,903 tokens and wrote 694,124
- sub agents read 50,508,446 of them (96%)
- the largest single call carried 171,134 tokens
- about $66.61 at list prices, cache writes at the five-minute rate

| session | calls | first call | largest call | tokens read | USD |
|---|---|---|---|---|---|
| agent 1 | 21 | 16,913 | 104,151 | 1,347,900 | 3.52 |
| sub agent 1 | 40 | 11,736 | 171,134 | 4,015,331 | 5.84 |
| sub agent 2 | 32 | 12,435 | 152,853 | 2,782,839 | 5.09 |
| sub agent 3 | 39 | 11,879 | 111,311 | 2,797,566 | 2.71 |
| sub agent 4 | 38 | 11,724 | 161,580 | 3,551,686 | 3.49 |
| agent 2 | 14 | 17,469 | 87,672 | 692,557 | 1.98 |
| sub agent 5 | 76 | 14,036 | 166,375 | 7,458,343 | 12.39 |
| sub agent 6 | 65 | 14,497 | 163,630 | 6,727,107 | 7.09 |
| sub agent 7 | 45 | 14,749 | 161,063 | 4,232,601 | 5.27 |
| sub agent 8 | 73 | 14,501 | 167,685 | 8,171,956 | 9.03 |
| sub agent 9 | 84 | 13,702 | 166,076 | 7,148,439 | 6.42 |
| sub agent 10 | 50 | 14,532 | 129,147 | 3,622,578 | 3.77 |

## After pruning

Every step under build order 1.4 is in `runs/ledger.jsonl`, written by the loop itself: tokens in the first and the largest call, tokens read, cost, the gate's state, and the facts pruned.
