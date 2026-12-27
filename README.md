# ærgane

An agent that runs on a Fly.io Sprite and builds software from a one-line trajectory. Entry for Fly.io Hack-mas (December 26, 2026 to January 1, 2027).

## What it is

ærgane is a Claude session with a clean context that follows one fixed build order (`core/BUILD_ORDER.md`). Every step it proposes is answered by a gate with exactly one of four states:

- `DETERMINISTIC_COMPLIANCE`: the step holds, and the agent continues.
- `DETERMINISTIC_VIOLATION`: the step fails a gate.
- `NO_DETERMINISTIC_OUTCOME`: the boundary is ambiguous.
- `INVALID_INPUT`: the input is not valid.

A refusal is a first-class outcome. The agent records it word for word with the ruling body that issued it (`memory/boundaries/`), works out what would clear it, and launches a sub agent to build exactly that. What clears a gate is stored as a key in its library (`memory/`), so a later run walks the same gates in order. When only an outside party can supply what is missing, it sleeps until that is supplied.

## The trajectory it is working on

> build an app for android and iOS that unfilters and un-AI's pictures and videos called fishifry

Its work on that trajectory is in `projects/fishifry/` (the app is in `projects/fishifry/app/`, its state in `projects/fishifry/CURRENT.md`).

## Where it runs

On a Fly.io Sprite named `fishifry`. Its Claude calls go through one Sprites connector, so the model key is held by the connector and is not on the Sprite.

## Layout

- `core/`: identity, rules, goals and the build order
- `memory/`: the library: boundaries (one file per named refusal) and doors
- `projects/<id>/`: current state, facts and the work of one trajectory
- `runtime/agent`: the start instructions
- `hygiene/`: what the agent keeps when it prunes its own work
