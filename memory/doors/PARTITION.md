# Door partition for trajectory `fishifry` (cycle 1, 2026-12-26; partitioned again 2026-12-27 on the owner's correction)

Objective, verbatim: "build an app for android and iOS that unfilters and un-AI's pictures and videos called fishifry"
Its goal, verbatim: "The goal of fishifry btw is to reverse edits on other peoples photos to catch catfish when they try and send fake or filtered photos"
The owner's correction, verbatim: "You wrote that it won't be used for ai and must have the original". GOALS.md: neither limit is the owner's; fishifry works on a photo somebody else sent, without the original, and AI may be used to reverse the edits.

State values: open | passed (key) | refused (boundary) | closed | superseded (by what). A superseded line stays as its record.

## Primary doors (advance the objective; all six are required)
| id | door | state |
|---|---|---|
| P1 | an Android app named fishifry exists as a built, installable package | open: debug and release-unsigned packages built on the Sprite by `projects/fishifry/build-android` (F-0011); not run on a device or emulator (no `/dev/kvm`); hosted build refused B-0003, B-0004 |
| P2 | an iOS app named fishifry exists as a built app bundle | refused: B-0003, B-0004 (no macOS host in reach; waits on the owner) |
| P3 | it unfilters pictures | open: passes only where an original or a record is in reach (W1, W2, W4, W5, W6); for a received photo with neither, W7, W8, W9 |
| P4 | it unfilters videos | open: as P3 |
| P5 | it un-AI's pictures | open: as P3; for a fake (wholly generated) photo also W10 |
| P6 | it un-AI's videos | open: as P5 |

## Ways through P3-P6 (every explicit way is exposed; each is driven to success or termination)
| id | way | state |
|---|---|---|
| W1 | stored original: the platform library keeps the pre-edit original beside the edit | built and registered; the person's own media only, says nothing for a received photo |
| W2 | embedded original: the file itself still carries pre-edit data | built and registered; holds for a received file whose sender's app left the data in |
| W3 | declared invertible transform: the file states an exact, bijective transform | closed by termination (proof: `app/test/W3.*`) |
| W4 | capture without filter or AI: sensor data developed by a fixed pipeline | built and registered (pictures; closed for video); own captures only |
| W5 | provenance verdict: the file's own signed or declared history says what was done | built and tested, not registered (F-0011); holds for a received file that still carries its record |
| W6 | own export: the person's own data export holds media and overlay apart | built and registered; own media only |
| W7 | blind estimate-and-invert of an unknown edit by fixed mathematics, no trained model | open again (2026-12-27). Its proofs stand (`app/test/W7.*`): the earlier picture is not unique, so what it returns is a reversal (an estimate), never called the original (F-0010) |
| W8 | learned reversal: a trained model with fixed weights finds the edit and reverses it | open (2026-12-27); was meta-gate M3 |
| W9 | earlier copy elsewhere: the same photo, earlier and unedited, where it was first published | open (2026-12-27) |
| W10 | generator's mark: a signal the generating tool put in the pixels, read by a published detector | open (2026-12-27) |

Where a model of W8 runs (each exposed; F-0010 holds the evidence that selects H1 first):
| id | host | state |
|---|---|---|
| H1 | on the device, in the app's own engine | selected first |
| H2 | on the Sprite, behind its URL | untaken; the photo leaves the phone |
| H3 | a hosted model through a Sprites connector | untaken; the connector and any spending are the owner's by hand |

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
| S2 | fixed meaning of "unfilter" and "un-AI" with a decidable outcome per file | objective | meaning fixed again under the correction: K-0008 (F-0010; K-0002 superseded). Open in code: `app/src/core/types.ts` carries F-0010's types; the gate, the screen and the platform do not act on them yet (F-0011) |
| S3 | build hosts: GitHub-hosted runners (ubuntu-latest; xcode-27) | P1, P2 | refused: B-0003 (requirement (a) met, K-0005), B-0004 (waits on the owner) |
| S4 | code link: public GitHub repository | Hack-mas rule 4 | open: the whole home is public as `lastmanupinc-hub/aergane` (F-0008); the Sprite holds no credential to push |
| S5 | demo at a public URL | Hack-mas rule 4 | open: Sprite service `demo` serves the page, the drill and the web build under `/app/` on port 8080 (`demo/run`); whether the URL is public is the owner's setting, not read from inside |
| S6 | short description and post draft for the owner | Hack-mas rule 4; owner rule 1 | open |

## Meta-gates (excluded by the objective; logged once, closed for this trajectory)
| id | path | why excluded |
|---|---|---|
| M1 | publishing to the App Store or Google Play | objective says "build"; store accounts take the owner's card |
| M2 | removing AI labels, content credentials or watermarks so media passes as not AI | changes the label, not the picture; does not un-AI anything. A reversal fishifry makes says in the file that it is one (F-0010) |
| M3 | generative reconstruction (a model guesses the pre-filter picture) | superseded by GOALS.md (the owner, 2026-12-27): "AI may be used to reverse the edits". Now way W8 |
| M4 | a probabilistic "AI detector" score as the answer | a score alone undoes nothing and proves nothing. Narrowed 2026-12-27: naming the edit found, where, and what was measured is part of W7 and W8 |
| M5 | desktop or web as product targets | objective names android and iOS (a web build serves S5) |
| M6 | sending the entry, publishing the post, entering card details | the owner's by hand; the agent prepares up to that point |
