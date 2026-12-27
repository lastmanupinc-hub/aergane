# W7 log (tandem for way W7, 2026-12-26)

1. Asked the agencies there are: read ITU-T T.81 (JPEG) from w3.org by extracting its text (clauses 3.1.84, 4.2, A.3.4, K.1); read the sRGB transfer function from the W3C CSS Color 4 sample code (through a summariser). IEC 61966-2-1 is sold and was not read. Video coding standards not read; not needed.
2. Stated the question in symbols and derived the condition for a blind inverse (facts.md, items 1 to 4).
3. Wrote the proofs as fixed-vector tests, 22 in three files under app/test/W7.*.test.ts. First run: 21 pass, 1 fail. The failing test was my own misstatement of the theorem as a condition on pairs of filters that left out each filter's pair with itself (two constant maps with different values passed it). Restated it on families (item 1 as now written) and rewrote the test: 6 of 27 one-filter families invertible, 0 of 351 two-filter families.
4. Second run: 22 of 22 pass. Type-check of the three files in a temporary copy outside the home, same compiler options as the project: clean.
5. No surviving case. Wrote the termination as boundary text in facts.md. No way module, no registry line, no dependency, no native code.
6. Whole suite once at the end (`test/*.test.ts`): 49 tests, 49 pass (27 already there, 22 for W7).

Written: app/test/W7.identifiability.test.ts, app/test/W7.non-injective.test.ts, app/test/W7.un-ai.test.ts, facts/tandem/W7/facts.md, facts/tandem/W7/log.md. Nothing else touched. No commit, no push. No refusal met; the guard ledger is unchanged by this tandem.
