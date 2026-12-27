# W6 log (tandem for way W6, 2026-12-26)

1. Researched each platform's own pages (facts.md). Apple documents a route to the pre-edit file; no platform documents which file of an export pair is the earlier one. Instagram and TikTok pages unread (script-only pages); BeReal's page refused (403; guard ledger R012, closed with `next`).
2. Settled how sibling files reach the way without touching core types: an extra own property `exportSet` on the MediaInput (`withExportSet`, `exportSetFor`, `entryFromFile`).
3. Built `app/src/ways/W6/`: `layouts.ts` (three layouts and the `record.stated` hinge), `pairing.ts` (pairing by name, same folder only), `records.ts` (Takeout JSON record, AAE adjustment record, PNG layer header), `index.ts` (the way; `createWay(table)` for a table with a record stated).
4. Tests: `test/W6.pairing.test.ts`, `test/W6.records.test.ts`, `test/W6.way.test.ts`: 30 pass on Node 24.24.0. Whole suite at that moment: 105 pass, 0 fail. Type-check with the compiler from the working copy outside the home: no error in W6 files (the only errors are the Capacitor imports of `src/ui/save.ts`, because the home has no node_modules).

## Outcome
- As shipped: NO_DETERMINISTIC_OUTCOME for the way on P3, P4, P5 and P6. For a file that follows an export naming, the finding lists the pair, what the record beside it says, where the naming is known from, and names what is missing and who holds it, with the platform's own documented route to the earlier file where it has one (Apple: Unmodified Originals; Google: Revert).
- Proven by test with a table whose record is stated: the edited copy of a picture or a video returns its sibling byte for byte (DETERMINISTIC_COMPLIANCE) only when exactly one readable sibling of the same kind is in the same folder; missing, several or unreadable siblings give no output; the earlier file of a pair and a Snapchat main or overlay file are never returned as proven.
- To move the way to success: one field per layout, with the source of the statement.

## Not done
- No real export was read: none is in the home, and the person's own exports are theirs to choose in the app.
- Localised or shortened "-edited" suffixes are not matched (reported by third parties only).
