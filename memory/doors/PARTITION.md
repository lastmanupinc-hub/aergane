# Door partition for trajectory `fishifry` (cycle 1, 2026-12-26)

Objective, verbatim: "build an app for android and iOS that unfilters and un-AI's pictures and videos called fishifry"

State values: open | passed (key) | refused (boundary) | closed. One file per door once it has evidence; until then its line here is its record.

## Primary doors (advance the objective; all six are required)
| id | door | state |
|---|---|---|
| P1 | an Android app named fishifry exists as a built, installable package | open: shell and workflow written (K-0004); hosted build refused B-0003, B-0004; local build not yet tried |
| P2 | an iOS app named fishifry exists as a built app bundle | refused: B-0003, B-0004 (no macOS host in reach; waits on the owner) |
| P3 | it unfilters pictures | open |
| P4 | it unfilters videos | open |
| P5 | it un-AI's pictures | open |
| P6 | it un-AI's videos | open |

## Ways through P3-P6 (every explicit way is exposed; each is driven to success or termination)
| id | way | state |
|---|---|---|
| W1 | stored original: the platform library keeps the pre-edit original beside the edit | open |
| W2 | embedded original: the file itself still carries pre-edit data | open |
| W3 | declared invertible transform: the file states an exact, bijective transform | open |
| W4 | capture without filter or AI: sensor data developed by a fixed pipeline | open |
| W5 | provenance verdict: the file's own signed or declared history says what was done | open |
| W6 | own export: the person's own data export holds media and overlay apart | open |
| W7 | blind estimate-and-invert of an unknown filter | open (expected NO_DETERMINISTIC_OUTCOME) |

## Ways through P1-P2 (delivery)
| id | way | state |
|---|---|---|
| V1 | web core in native shells (Capacitor) | selected: K-0003 |
| V2 | React Native | untaken (F-0006) |
| V3 | Flutter | untaken (F-0006) |
| V4 | two native apps (Kotlin, Swift) | untaken (F-0006) |
| V5 | Kotlin Multiplatform | untaken (F-0006) |
| V6 | .NET MAUI | untaken (F-0006) |

## Secondary doors (build the requirements to pass primary gates)
| id | door | rule it serves | state |
|---|---|---|---|
| S1 | the agent runs on a Fly.io Sprite and calls at least one connector | Hack-mas rule 3, 7, 8 | passed: K-0006, K-0007 |
| S2 | fixed meaning of "unfilter" and "un-AI" with a decidable outcome per file | objective | passed: K-0002 |
| S3 | build hosts: GitHub-hosted runners (ubuntu-latest; xcode-27) | P1, P2 | refused: B-0003 (requirement (a) met, K-0005), B-0004 (waits on the owner) |
| S4 | code link: public GitHub repository | Hack-mas rule 4 | open: the owner made the whole home public as `lastmanupinc-hub/aergane` (F-0008); app tree also public as `fishifry` (K-0005); the Sprite holds no credential to push |
| S5 | demo at a public URL | Hack-mas rule 4 | open |
| S6 | short description and post draft for the owner | Hack-mas rule 4; owner rule 1 | open |

## Meta-gates (excluded by the objective; logged once, closed for this trajectory)
| id | path | why excluded |
|---|---|---|
| M1 | publishing to the App Store or Google Play | objective says "build"; store accounts take the owner's card |
| M2 | removing AI labels, content credentials or watermarks so media passes as not AI | changes the label, not the picture; does not un-AI anything |
| M3 | generative reconstruction (a model guesses the pre-filter picture) | adds AI to remove AI; injects entropy |
| M4 | probabilistic "AI detector" scoring | undoes nothing; a score is not a deterministic outcome |
| M5 | desktop or web as product targets | objective names android and iOS (a web build may still serve S5) |
| M6 | sending the entry, publishing the post, entering card details | the owner's by hand; the agent prepares up to that point |
