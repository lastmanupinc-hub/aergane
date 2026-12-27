"""The gate: one proposed step in, exactly one of four states out. Plain code; no model call, no randomness.

A step is a dict:
  step   what is proposed, in the agent's own words
  door   the door it is assigned to
  check  a shell command whose exit code decides the step (0 = it holds); null when nothing can prove it
  prune  names of facts to drop before the next re-read
"""
import hashlib
import re
import subprocess
from pathlib import Path

COMPLIANCE = "DETERMINISTIC_COMPLIANCE"
VIOLATION = "DETERMINISTIC_VIOLATION"
NO_OUTCOME = "NO_DETERMINISTIC_OUTCOME"
INVALID = "INVALID_INPUT"

# Shapes of credentials. A step that leaves one in the home fails, whatever its own check says.
SECRETS = re.compile(rb"sk-ant-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|FlyV1 [A-Za-z0-9_+/=,-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----")
SKIP = {".git", "node_modules", "build", ".gradle", "runs"}


def walk(home):
    for path in Path(home).rglob("*"):
        if path.is_file() and not SKIP & set(path.relative_to(home).parts):
            yield path


def boundary_seal(home):
    """The bytes of every named refusal. Taken before a step, compared after it."""
    return {p.name: p.read_bytes() for p in sorted(Path(home, "memory/boundaries").glob("B-*.md"))}


def restore_boundaries(home, seal):
    """Boundaries are immutable. Puts back any that a step changed or removed; returns their names."""
    broken = []
    for name, data in seal.items():
        path = Path(home, "memory/boundaries", name)
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
            broken.append(name)
    return broken


def find_secret(home):
    for path in walk(home):
        if path.stat().st_size < 2_000_000 and SECRETS.search(path.read_bytes()):
            return path.relative_to(home).as_posix()
    return None


def decide(home, step, seal, timeout=900):
    """Returns (state, condition, output). The condition names precisely why."""
    if not isinstance(step, dict) or not str(step.get("step") or "").strip() or not str(step.get("door") or "").strip():
        return INVALID, "the answer is not a step: it names no step or no door", ""
    broken = restore_boundaries(home, seal)
    if broken:
        return VIOLATION, f"the step changed {', '.join(broken)}; a boundary is immutable, so its bytes were put back", ""
    leaked = find_secret(home)
    if leaked:
        return VIOLATION, f"{leaked} holds text shaped like a credential; keys stay in the connector", ""
    check = str(step.get("check") or "").strip()
    if not check:
        return NO_OUTCOME, "the step names no check, so nothing can prove or refute it", ""
    try:
        run = subprocess.run(["bash", "-c", check], cwd=home, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, timeout=timeout)
    except subprocess.TimeoutExpired:
        return NO_OUTCOME, f"the check did not finish in {timeout} s", ""
    output = run.stdout.decode("utf-8", "replace")
    broken = restore_boundaries(home, seal)
    if broken:
        return VIOLATION, f"the check changed {', '.join(broken)}; the bytes were put back", output
    if run.returncode != 0:
        return VIOLATION, f"the check ended with exit code {run.returncode}", output
    return COMPLIANCE, "the check ended with exit code 0", output


def prune(facts, names):
    """Drops the named facts. Only facts can be dropped. Returns (dropped, refused)."""
    dropped, refused = [], []
    for name in names or []:
        path = Path(facts, Path(str(name)).name)
        if re.fullmatch(r"F-[\w.-]+\.md", path.name) and path.is_file():
            path.unlink()
            dropped.append(path.name)
        else:
            refused.append(str(name)[:120])
    return dropped, refused


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()[:12]
