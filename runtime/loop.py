#!/usr/bin/env python3
"""The loop of core/BUILD_ORDER.md (1.4).

Each step is one question to a Claude session with a clean context. It is sent the rules and facts whole, each door as
its state and evidence, each boundary as the refusal verbatim, and scripts by file name only. Its one answer holds the
step it took and the names of the facts to prune. The gate decides the step by running its check. Then everything the
session read is gone; only what the home holds is carried on.

A step can ask for sub agents. Each is this same loop on one door, with its own facts and the same pruning. The agent
sleeps until all of them have ended, then wakes for its next step.

usage: python3 runtime/loop.py --project fishifry --budget 60 [--steps 40] [--model claude-fable-5-2]
"""
import argparse
import json
import os
import re
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gate  # noqa: E402

HOME = Path(__file__).resolve().parent.parent
# USD per million tokens: input, output, cache read (list prices, November 2026). Cache writes cost 1.25 x input.
PRICES = {"claude-fable-5-2": (8, 40, .2), "claude-opus-5-5": (4, 20, .2), "claude-sonnet-5-5": (2, 10, .1), "claude-haiku-5-5": (.1, .5, .01)}
ANSWER = {
    "type": "object",
    "required": ["step", "door", "check", "result", "prune", "launch", "next", "end"],
    "properties": {
        "step": {"type": "string", "description": "the one step you took, in your own words"},
        "door": {"type": "string", "description": "the door it serves"},
        "check": {"type": ["string", "null"], "description": "a shell command, run from the home, whose exit code 0 proves the step; null if nothing can"},
        "result": {"type": "string", "description": "what is true now, for CURRENT.md, at most 900 characters"},
        "prune": {"type": "array", "items": {"type": "string"}, "description": "file names of facts to drop before the next re-read"},
        "launch": {"type": "array", "items": {"type": "object", "required": ["door", "trajectory"], "properties": {"door": {"type": "string"}, "trajectory": {"type": "string"}}}},
        "next": {"type": "string", "description": "the next step on the trajectory"},
        "end": {"type": ["string", "null"], "enum": ["success", "exhausted", "waiting", None], "description": "set only when this trajectory has ended or only an outside party can continue it"},
    },
}
LOCK = threading.Lock()
# What a model account answers when it will not take more work: an API limit, a sign-in's limit, a rejected sign-in.
LIMIT = re.compile(r"usage limit|credit balance|rate_limit|billing|hit your (\w+ )?limit|limit reached|API Error: 40[13]|authentication_error|OAuth token", re.I)


def feed(pipe, data):
    try:
        pipe.write(data)
        pipe.close()
    except OSError:
        pass  # the program ended without reading; its exit is handled where it is read


def text(path):
    return path.read_text(encoding="utf-8").strip() if path.exists() else ""


class Loop:
    def __init__(self, args, door=None, trajectory=None):
        self.args, self.door, self.trajectory = args, door, trajectory
        self.project = HOME / "projects" / args.project
        self.base = self.project / "tandem" / door if door else self.project
        self.facts = self.base / "facts"
        self.facts.mkdir(parents=True, exist_ok=True)

    def packet(self):
        """All the model is sent for one step."""
        part = []
        add = lambda title, body: body and part.append(f"<{title}>\n{body}\n</{title}>")
        for name in ("IDENTITY", "RULES", "GOALS", "BUILD_ORDER"):
            add(f"core/{name}.md", text(HOME / "core" / f"{name}.md"))
        add("library", text(HOME / "memory/MEMORY.md"))
        for path in sorted((HOME / "memory/doors").glob("*.md")):
            add(f"memory/doors/{path.name}", text(path))
        for path in sorted((HOME / "memory/boundaries").glob("B-*.md")):
            add(f"memory/boundaries/{path.name}", text(path))
        shared = sorted((self.project / "facts").glob("F-*.md"))
        for path in shared + (sorted(self.facts.glob("F-*.md")) if self.door else []):
            add(path.relative_to(HOME).as_posix(), text(path))
        add("CURRENT.md", text(self.base / "CURRENT.md"))
        scripts = [p.relative_to(HOME).as_posix() for folder in (HOME / "runtime", self.base / "steps") for p in sorted(folder.glob("*")) if p.is_file()]
        add("scripts, by name only; open one when you need it", "\n".join(scripts))
        if self.door:
            part.append(f"You are a sub agent. Your door: {self.door}. Your trajectory: {self.trajectory}\nYour facts folder: {self.facts.relative_to(HOME).as_posix()}. Other sub agents work beside you on other doors.")
        part.append(
            "Take the one next step of the execution cycle, with your tools, in this home. Then answer once, with the step and the "
            "names of the facts to prune. After your answer this session is gone: what a later step needs must be in a file "
            "of the home. New facts go into your facts folder as F-<number>-<name>.md. The gate runs your check itself. To have "
            "sub agents work, name them in `launch`; the loop starts them and wakes you when all have ended.")
        return "\n\n".join(part)

    def ask(self, packet):
        """One question. Returns (answer or None, usage dict, error text)."""
        env = dict(os.environ, BASH_MAX_OUTPUT_LENGTH="8000", MAX_MCP_OUTPUT_TOKENS="6000")
        cmd = ["claude", "-p", "--model", self.args.model, "--output-format", "stream-json", "--verbose",
               "--json-schema", json.dumps(ANSWER), "--max-turns", str(self.args.turns),
               "--settings", str(HOME / "runtime/settings.json"), "--dangerously-skip-permissions"]
        run = subprocess.Popen(cmd, cwd=HOME, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        threading.Thread(target=feed, args=(run.stdin, packet.encode()), daemon=True).start()
        # With LOOP_FILM set, every event is kept there with the second it arrived. The folder lies outside the home.
        film = open(Path(os.environ["LOOP_FILM"], f"{self.door or 'primary'}-{time.time():.0f}.jsonl"), "w", encoding="utf-8") if os.environ.get("LOOP_FILM") else None
        answer, error, calls, whole = None, "", {}, None
        for raw in run.stdout:
            line = raw.decode("utf-8", "replace")
            if film:
                film.write(json.dumps([round(time.time(), 2), line.rstrip()], ensure_ascii=False) + "\n")
                film.flush()
            try:
                event = json.loads(line)
            except ValueError:
                continue
            message = event.get("message") if isinstance(event.get("message"), dict) else {}
            if event.get("type") == "assistant" and message.get("usage"):
                calls[message.get("id")] = message["usage"]
            if event.get("type") == "result":
                answer = event.get("structured_output")
                whole = event.get("usage")
                if event.get("is_error") or answer is None:
                    error = str(event.get("result") or event.get("subtype") or "no answer")[:400]
        run.wait()
        if film:
            film.close()
        if not calls and not answer and not error:
            error = f"claude ended with exit code {run.returncode} and no result"
        price = PRICES.get(self.args.model, (8, 40, .2))
        size = lambda u: (u.get("input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0)
        # An event of a call carries the counts from its start; only the result carries the whole step, output included.
        total = whole or {key: sum(u.get(key) or 0 for u in calls.values()) for key in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens")}
        cost = ((total.get("input_tokens") or 0) * price[0] + (total.get("cache_creation_input_tokens") or 0) * price[0] * 1.25
                + (total.get("cache_read_input_tokens") or 0) * price[2] + (total.get("output_tokens") or 0) * price[1]) / 1e6
        first = next(iter(calls.values()), {})
        return answer, {"calls": len(calls), "first": size(first), "peak": max(map(size, calls.values()), default=0),
                        "read": size(total), "out": total.get("output_tokens") or 0,
                        "cost": round(cost, 4)}, error

    def record(self, row):
        with LOCK:
            runs = HOME / "runs"
            runs.mkdir(exist_ok=True)
            with open(runs / "ledger.jsonl", "a", encoding="utf-8") as ledger:
                ledger.write(json.dumps(row, ensure_ascii=False) + "\n")

    def refuse(self, step, state, condition):
        """Names a refusal once. The same step refused for the same reason does not grow the library."""
        with LOCK:
            folder = HOME / "memory/boundaries"
            mark = gate.digest(f"{step.get('door')}|{step.get('check')}|{condition}")
            if any(mark in text(p) for p in folder.glob("B-*.md")):
                return None
            number = 1 + max([int(p.name[2:6]) for p in folder.glob("B-*.md")] or [0])
            path = folder / f"B-{number:04d}.md"
            path.write_text(f"# B-{number:04d}  (immutable)\n- door: {step.get('door')}\n- gate state: {state}\n- step refused, verbatim: \"{str(step.get('step'))[:500]}\"\n"
                            f"- precise condition: {condition}\n- check: `{str(step.get('check'))[:300]}`\n- mark: {mark}\n", encoding="utf-8")
            return path.name

    def commit(self, message):
        with LOCK:
            subprocess.run(["git", "add", "-A"], cwd=HOME, capture_output=True)
            subprocess.run(["git", "commit", "-q", "-m", message[:200]], cwd=HOME, capture_output=True)

    def run(self):
        for number in range(1, self.args.steps + 1):
            if spent() >= self.args.budget:
                return self.sleep("the budget the owner set is spent")
            seal = gate.boundary_seal(HOME)
            packet = self.packet()
            started = time.time()
            step, use, error = self.ask(packet)
            if error and LIMIT.search(error):
                self.record({"t": stamp(), "door": self.door or "primary", "n": number, "state": "ASLEEP", "condition": error, **use})
                return self.sleep(error)
            state, condition, output = gate.decide(HOME, step, seal) if step else (gate.INVALID, error, "")
            step = step if isinstance(step, dict) else {}
            named = None
            if state in (gate.VIOLATION, gate.NO_OUTCOME):
                named = self.refuse(step, state, condition)
            dropped, kept = gate.prune(self.facts, step.get("prune"))
            if dropped or kept:
                with LOCK, open(HOME / "hygiene/prune", "a", encoding="utf-8") as log:
                    log.write(f"- {stamp()} {self.door or 'primary'} step {number}: dropped {', '.join(dropped) or 'nothing'}{'; may not be pruned: ' + ', '.join(kept) if kept else ''}\n")
            (self.base / "CURRENT.md").write_text(
                f"# Current\n\n- step {number}: {step.get('step', '(no answer)')}\n- gate: {state}: {condition}{f' ({named})' if named else ''}\n"
                f"- now: {str(step.get('result', ''))[:900]}\n- next: {step.get('next', '')}\n" + (f"- end of the check's output:\n\n```\n{output[-1200:]}\n```\n" if state != gate.COMPLIANCE and output else ""), encoding="utf-8")
            self.record({"t": stamp(), "door": self.door or "primary", "n": number, "step": step.get("step"), "check": step.get("check"), "state": state,
                         "condition": condition, "boundary": named, "pruned": dropped, "not_prunable": kept, "launch": [x.get("door") for x in step.get("launch") or []],
                         "packet_chars": len(packet), "seconds": round(time.time() - started), **use})
            self.commit(f"{self.door or 'primary'} step {number}: {state}: {step.get('step', '')}")
            print(stamp(), self.door or "primary", number, state, f"first {use['first']} peak {use['peak']} ${use['cost']}", flush=True)
            launch = [x for x in step.get("launch") or [] if re.fullmatch(r"[\w-]{1,40}", str(x.get("door")))]
            if launch and not self.door:
                with ThreadPoolExecutor(self.args.tandems) as pool:
                    ends = list(pool.map(lambda x: (x["door"], Loop(self.args, x["door"], x["trajectory"]).run()), launch))
                with open(self.base / "CURRENT.md", "a", encoding="utf-8") as current:
                    current.write("- sub agents ended: " + "; ".join(f"{door}: {end} (tandem/{door}/CURRENT.md)" for door, end in ends) + "\n")
            elif step.get("end") and state == gate.COMPLIANCE or step.get("end") in ("waiting", "exhausted"):
                return step["end"]
        return "step bound reached"

    def sleep(self, why):
        print(stamp(), self.door or "primary", "asleep:", why, flush=True)
        return f"asleep: {why}"


def stamp():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def spent():
    ledger = HOME / "runs/ledger.jsonl"
    return sum(json.loads(line).get("cost") or 0 for line in ledger.read_text(encoding="utf-8").splitlines()) if ledger.exists() else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", default="fishifry")
    parser.add_argument("--budget", type=float, required=True, help="USD; the loop sleeps when its ledger reaches it")
    parser.add_argument("--steps", type=int, default=40)
    parser.add_argument("--turns", type=int, default=40, help="most tool rounds in one step")
    parser.add_argument("--tandems", type=int, default=3)
    parser.add_argument("--model", default="claude-fable-5-2")
    print("ended:", Loop(parser.parse_args()).run())
