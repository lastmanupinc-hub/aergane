# Memory

Index of the library. Keys are stored in sequence; walk them in order to reach the last gate that stopped progress.

## Keys
- K-0001 gate "built during Hack-mas" (rules 1, 2): DETERMINISTIC_COMPLIANCE. Evidence: F-0001.
- K-0002 door S2, meaning fixed: four-state answer per (file, operation) and the core's contract. Evidence: F-0005.
- K-0003 delivery way V1 selected by recorded evidence. Evidence: F-0006.
- K-0004 app shell and core contract in place and executed: 27 tests pass, types check, web build made; a readable file answers NO_DETERMINISTIC_OUTCOME, a non-media file INVALID_INPUT. Evidence: F-0007; source projects/fishifry/app/.
- K-0005 B-0003 requirement (a) met: the app tree (.github/, projects/fishifry/app/) is exported by `projects/fishifry/publish-app` to the public repository `fishifry`; the whole home is in the private repository `fishifry-agent`. Commits carry the account's noreply identity. Evidence: push accepted; visibility public.
- K-0006 B-0002 cleared by the ruling body's own arrangement: the owner created the Sprite `fishifry` and the connector and started the loop there. Evidence: F-0008.
- K-0007 B-0001 cleared: the loop runs on the Sprite from this home; one connector (`fishifry-anthropic`) exists and every model call of the agent goes through it; a direct call returned HTTP 200. Evidence: F-0008. Not readable from inside the Sprite: which Fly plan pays for it (the owner's).

## Boundaries
- B-0001 S1 Sprite + connector: DETERMINISTIC_VIOLATION. Cleared (K-0007).
- B-0002 S1 Sprite spending is the owner's: DETERMINISTIC_VIOLATION. Cleared by the owner (K-0006).
- B-0003 P1, P2 builds on GitHub Actions in a private repository: DETERMINISTIC_VIOLATION. Requirement (a) met (K-0005); superseded by B-0004.
- B-0004 GitHub account locked for a billing issue, public repositories included: DETERMINISTIC_VIOLATION. Open; waits on the owner. Read again 2026-12-27 03:01 UTC: persists (F-0008).

## Doors
- memory/doors/PARTITION.md

## Facts
- projects/fishifry/facts/F-0001-clock.md
- projects/fishifry/facts/F-0002-host.md
- projects/fishifry/facts/F-0003-substrate.md
- projects/fishifry/facts/F-0004-sprites.md
- projects/fishifry/facts/F-0005-meaning.md
- projects/fishifry/facts/F-0006-delivery-evidence.md
- projects/fishifry/facts/F-0007-capacitor-and-runners.md
- projects/fishifry/facts/F-0008-sprite-host.md
- projects/fishifry/facts/tandem/W1..W7/ (one folder per way: facts.md, log.md)
