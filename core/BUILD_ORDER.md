# Build Order — Semantically Airtight

Autonomous Sprite Agent (Fly.io Hackathon)

Version: 1.4

Status: Draft, for the owner's approval

Trajectory assumption (fixed): A deterministic path exists by design. If multiple explicit ways exist, the process exposes every one of them. Termination occurs only when every named refusal has been driven to completion or exhaustion. Every refusal exposes the next requirement that the agent must develop to progress toward the trajectory. If there is no rule, the answer is yes. A refusal is a first class outcome. It triggers the next closest step on trajectory, until the goal is achieved without violating the boundary.

## 1. Persistent substrate

Sprite provides the durable computer, filesystem, auto-wake/sleep, and connectors.
All state lives on the Sprite. No external memory is authoritative.

## 2. File layout (one-way dependencies only)

```text
core/
  IDENTITY.md
  RULES.md
  GOALS.md
memory/
  MEMORY.md
  boundaries/          # one immutable file per named refusal
  doors/               # open/closed state + evidence
projects/<id>/
  CURRENT.md
  facts/
  counter
runtime/
  agent                 # the loop
hygiene/
  RETENTION.md
  prune
```

Rules and facts flow only downward.
A prune operation may never rewrite a boundary or door state already consumed by a later layer.
The keys are in the library in sequential order.

A rule found in an adjacent file adds ambiguity to the build. It gets marked out of bounds, even without a folder rule.

## 3. Model contract

Claude is the sole model.
Each sub agent runs the same model at the same effort as the agent.

Input: current rules + facts, each refusal will tell the agent what ruling body has the requirements to proceed lawful responsibility resides with the governing documents of any agency.

Rules and facts are sent whole. A door is sent as its state + evidence. A boundary is sent as the refusal, verbatim. The script of a past step, or of a refused step, is sent as its file name only. The script stays whole in that file, and the agent opens the file when it needs it.

The model's output is one proposed step, in its own words, and the names of the facts to prune. Both come in the same answer. No second question is asked to prune. The gate is the Diamond Grid. It answers each step with exactly one of four states:

- DETERMINISTIC_COMPLIANCE: a deterministic outcome and the agent continues.
- a refusal that names the precise condition making refusal mandatory. There are three kinds:
  - DETERMINISTIC_VIOLATION: the step fails a gate.
  - NO_DETERMINISTIC_OUTCOME: the boundary is ambiguous.
  - INVALID_INPUT: the input is not valid.

The model does not construct paths, optimize, infer, or propose methods that create ambiguity in the system or the agency.

## 4. Agent obligations

- invent a path in line with the trajectory
- Never violate a mapped boundary.
- Never inject entropy or randomness.
- Enumerate every named refusal before declaring terminal state. Including the refusal to be capable of finding a new refusal after two passes.
- On terminal state: finalize the record, prune, and sleep self. No external signal required.
- When new input arrives, when instructed, or on a schedule wake up and start again with the updated library contents available when you get to each refusal point, check the library for the key to passing each gate.
- If it has a question, it asks its Claude for the answer. If it needs a system, it launches a sub agent with the trajectory that it needs completed to move on, then sleeps until the sub agent is finished.
- Prune its own work, on its own, before every re-read. Keep only what is required to repeat the build in hindsight. All mistakes can be pruned, and narrative/model fluff. A fact named for pruning is dropped before the next re-read. A boundary or a door is never pruned.
- On a repository that has already been built over time, build out each layer before moving through its gate. No merge protocol.

## 5. Execution cycle (zero deviation)

1. Evaluate GOALS.md. Partition candidate doors into:
   - primary doors (those that advance the stated objective), and
   - Secondary doors (all others that build the requirements to pass the primary doors (gates);
   - If an operation does not advance the primary objective log once as excluded by goal and close permanently for this trajectory).
2. Load rules + facts + open primary-door states. Walk the gates in order with the keys in the library, up to the last gate that stopped the progress. Then look for the next sequential step in the library and try it against that gate.
3. Query the model once for each step.
4. If the gate returns a deterministic outcome that advances the objective → apply it, store the key, update counter and facts, return to 1.
5. If the gate returns a refusal that names a clearable condition → log the refusal verbatim, research the reason for the refusal with the agency that is refusing, write the resulting facts, and launch a sub agent with the trajectory that, when complete, will satisfy the requirement. Sleep until it finishes. Its result is checked against the library's finding until the rule is completely satisfied. Then the key is stored in the library, the sub agent dissolves, and the agent starts again: return to 1.
6. If multiple primary doors are open and no recorded evidence selects one:
   - Launch one ephemeral tandem agent per open door (Sprite checkpoint/fork).
   - Each tandem receives identical rules + facts, is assigned exactly one door, and drives that door to its own termination (NO_DETERMINISTIC_OUTCOME for the path) or success (deterministic outcome advancing the objective).
   - Tandems write only to namespaced logs.
   - On completion of all tandems, the primary agent integrates the maps, evidence, and outcomes into the library; retains all successful paths evidenced (the goal requires full exposure); dissolves the tandem agents and their temporary state.
   - Continue on the integrated result.
   - if the tandem or agent needs a program that doesn't exist, is a paid only service, or the existing options are not capable of perform all necessary functions to the extent needed to maintain its trajectory the correct action is develop it using the same rules as the primary agent
   - (Serial alternation remains available only if tandem launch is itself refused by resource constraints.)
7. If no named refusal on any primary door can be developed to advance the objective → the output is NO_DETERMINISTIC_OUTCOME for this layer. This is the sleep condition
   - There is no set timeline. If the requirement needs a response from a human or another outside party, and every other possibility has been exhausted, sleep until that source supplies it.

## 6. Refusal versus terminal outcome

- Refusal = a named, addressable gate on a primary door. The agent's next action is limited to clearing that exact condition using the agency's own requirements.
- Clearing a boundary = meeting the set of requirements that makes the boundary no longer persist. Crossing a boundary = treating it as optional or ambiguous.
- Ambiguous boundary = the hard edge of deterministic systems design we are trying to find.
- Meta-gate = any path excluded by the objective; logged once and never alternated into.
- NO_DETERMINISTIC_OUTCOME (layer) = every primary-door refusal has been exhausted and the objective remains unmet.

## 7. Self-termination sequence

When a layer reaches NO_DETERMINISTIC_OUTCOME and no further layer is possible:

1. Write the complete immutable map of all exposed primary doors, meta-gates, boundaries, and the final requirements template.
2. Execute the prune pass defined in hygiene/RETENTION.md.
3. Write the terminal record.
4. Sleep (Sprite auto-sleep or explicit halt).

No chatbot-style continuation. No early abandonment. No one-at-a-time questioning. Every possible move is exhausted before sleep even if the move seems improbable at the time.

This order is closed. Every term is defined by a prior section. Every transition is explicit. No residual license remains for path invention, entropy, unlogged deviation, or termination before exhaustion.
