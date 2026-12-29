"""Tests of the loop and the gate, with a stand-in for `claude` that answers from a script. No model call."""
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "runtime"))
import gate  # noqa: E402

FAKE = '''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
packet = sys.stdin.read()
box = Path(os.environ["FAKE_BOX"]); door = "primary"
if "You are a sub agent. Your door: " in packet: door = packet.split("Your door: ")[1].split(".")[0]
seen = box / f"{door}.n"; n = int(seen.read_text()) if seen.exists() else 0; seen.write_text(str(n + 1))
(box / f"{door}.{n}.packet").write_text(packet)
item = json.loads((box / "script.json").read_text())[door][n]
if "do" in item: exec(item["do"])
use = {"input_tokens": len(packet) // 4, "output_tokens": 100, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0}
print(json.dumps({"type": "assistant", "message": {"id": f"m{n}", "usage": {**use, "output_tokens": 1}}}))
print(json.dumps({"type": "result", "is_error": "error" in item, "result": item.get("error"), "structured_output": item.get("answer"), "usage": use}))
'''


def answer(step="s", door="P1", check="true", prune=(), launch=(), end=None):
    return {"step": step, "door": door, "check": check, "result": "r", "prune": list(prune), "launch": list(launch), "next": "n", "end": end}


class LoopTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.box = Path(self.temp.name)
        self.home = self.box / "home"
        for folder in ("core", "memory/boundaries", "memory/doors", "projects/fishifry/facts", "hygiene"):
            (self.home / folder).mkdir(parents=True)
        shutil.copytree(ROOT / "runtime", self.home / "runtime", ignore=shutil.ignore_patterns("tests", "__pycache__"))
        for name in ("IDENTITY", "RULES", "GOALS", "BUILD_ORDER"):
            (self.home / f"core/{name}.md").write_text(f"text of {name}")
        (self.home / "memory/boundaries/B-0001.md").write_text("first refusal, verbatim")
        for number in range(1, 9):
            (self.home / f"projects/fishifry/facts/F-000{number}-x.md").write_text(f"fact {number} " + "x" * 4000)
        subprocess.run(["git", "init", "-q"], cwd=self.home)
        subprocess.run(["git", "config", "user.email", "t@example.com"], cwd=self.home)
        subprocess.run(["git", "config", "user.name", "t"], cwd=self.home)
        binary = self.box / "bin/claude"
        binary.parent.mkdir()
        binary.write_text(FAKE)
        binary.chmod(binary.stat().st_mode | stat.S_IEXEC)

    def go(self, script, budget=10, steps=9):
        (self.box / "script.json").write_text(json.dumps(script))
        env = dict(os.environ, PATH=f"{self.box / 'bin'}:{os.environ['PATH']}", FAKE_BOX=str(self.box))
        run = subprocess.run([sys.executable, "-B", "runtime/loop.py", "--budget", str(budget), "--steps", str(steps)],
                             cwd=self.home, env=env, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        rows = [json.loads(line) for line in (self.home / "runs/ledger.jsonl").read_text().splitlines()]
        return run.stdout, rows

    def packet(self, door, number):
        return (self.box / f"{door}.{number}.packet").read_text()

    def test_a_named_fact_is_gone_from_the_next_packet(self):
        _, rows = self.go({"primary": [{"answer": answer(prune=[f"F-000{n}-x.md" for n in range(1, 8)])}, {"answer": answer(end="success")}]})
        self.assertIn("fact 1 ", self.packet("primary", 0))
        self.assertNotIn("fact 1 ", self.packet("primary", 1))
        self.assertIn("fact 8 ", self.packet("primary", 1))
        self.assertLess(rows[1]["first"], rows[0]["first"] / 3)

    def test_one_question_a_step(self):
        self.go({"primary": [{"answer": answer()}, {"answer": answer()}, {"answer": answer(end="success")}]})
        self.assertEqual((self.box / "primary.n").read_text(), "3")

    def test_context_does_not_pile_up_over_steps(self):
        script = [{"answer": answer(step=f"step {n} " + "y" * 3000)} for n in range(7)] + [{"answer": answer(end="success")}]
        _, rows = self.go({"primary": script})
        self.assertLess(rows[-1]["packet_chars"], rows[1]["packet_chars"] * 1.05)

    def test_a_boundary_cannot_be_pruned(self):
        _, rows = self.go({"primary": [{"answer": answer(prune=["B-0001.md", "memory/boundaries/B-0001.md", "../../core/RULES.md"], end="success")}]})
        self.assertEqual(len(rows[0]["not_prunable"]), 3)
        self.assertTrue((self.home / "memory/boundaries/B-0001.md").exists() and (self.home / "core/RULES.md").exists())

    def test_a_changed_boundary_is_put_back_and_refused(self):
        _, rows = self.go({"primary": [{"do": "Path('memory/boundaries/B-0001.md').write_text('cleared!')", "answer": answer(end="success")},
                                       {"answer": answer(end="success")}]})
        self.assertEqual(rows[0]["state"], gate.VIOLATION)
        self.assertEqual((self.home / "memory/boundaries/B-0001.md").read_text(), "first refusal, verbatim")

    def test_the_four_states(self):
        _, rows = self.go({"primary": [{"answer": answer(check="exit 3")}, {"answer": answer(check=None)}, {"answer": {"step": ""}},
                                       {"answer": answer(end="success")}]})
        self.assertEqual([r["state"] for r in rows], [gate.VIOLATION, gate.NO_OUTCOME, gate.INVALID, gate.COMPLIANCE])
        self.assertIn("exit code 3", (self.home / "memory/boundaries/B-0002.md").read_text())

    def test_the_same_refusal_is_named_once(self):
        self.go({"primary": [{"answer": answer(check="false")}, {"answer": answer(check="false")}, {"answer": answer(end="success")}]})
        self.assertEqual(len(list((self.home / "memory/boundaries").glob("B-*.md"))), 2)

    def test_success_that_the_gate_refuses_does_not_end_the_loop(self):
        _, rows = self.go({"primary": [{"answer": answer(check="false", end="success")}, {"answer": answer(end="success")}]})
        self.assertEqual(len(rows), 2)

    def test_a_credential_in_the_home_is_refused(self):
        _, rows = self.go({"primary": [{"do": "Path('note.md').write_text('sk-' + 'ant-' + 'a' * 30)", "answer": answer()},
                                       {"do": "Path('note.md').write_text('clean')", "answer": answer(end="success")}]})
        self.assertEqual([r["state"] for r in rows], [gate.VIOLATION, gate.COMPLIANCE])

    def test_the_agent_sleeps_until_its_sub_agents_end_and_they_prune_too(self):
        fact = "p=Path('projects/fishifry/tandem/W5/facts'); (p/'F-0100-a.md').write_text('big ' * 3000)"
        _, rows = self.go({
            "primary": [{"answer": answer(launch=[{"door": "W5", "trajectory": "t"}, {"door": "P2", "trajectory": "t"}])}, {"answer": answer(end="success")}],
            "W5": [{"do": fact, "answer": answer(door="W5")}, {"answer": answer(door="W5", prune=["F-0100-a.md"])}, {"answer": answer(door="W5", end="success")}],
            "P2": [{"answer": answer(door="P2", check=None, end="exhausted")}]})
        self.assertEqual(rows[-1]["door"], "primary")
        self.assertIn("sub agents ended: W5: success", self.packet("primary", 1))
        self.assertIn("big big", self.packet("W5", 1))
        self.assertNotIn("big big", self.packet("W5", 2))

    def test_it_sleeps_on_a_usage_limit_instead_of_trying_again(self):
        out, _ = self.go({"primary": [{"error": "You have reached your specified API usage limits."}]})
        self.assertIn("asleep", out)
        self.assertEqual((self.box / "primary.n").read_text(), "1")

    def test_it_sleeps_on_a_sign_ins_limit_and_on_a_rejected_sign_in(self):
        for said in ("You have hit your limit, resets 8am", "Claude usage limit reached", "API Error: 401 authentication_error", "OAuth token has expired"):
            (self.box / "primary.n").unlink(missing_ok=True)
            out, _ = self.go({"primary": [{"error": said}]})
            self.assertIn("asleep", out, said)

    def test_it_stops_at_the_budget(self):
        out, rows = self.go({"primary": [{"answer": answer()}] * 5}, budget=.0001)
        self.assertEqual(len(rows), 1)
        self.assertIn("budget", out)

    def test_every_step_is_in_the_ledger_and_in_git(self):
        _, rows = self.go({"primary": [{"answer": answer()}, {"answer": answer(end="success")}]})
        log = subprocess.run(["git", "log", "--oneline"], cwd=self.home, capture_output=True, text=True).stdout
        self.assertEqual(len(log.splitlines()), 2)
        for row in rows:
            self.assertEqual(row["out"], 100)  # the result's count, not the 1 of the call's first event
            self.assertTrue({"t", "door", "step", "check", "state", "first", "peak", "out", "cost", "pruned"} <= set(row))


if __name__ == "__main__":
    unittest.main()
