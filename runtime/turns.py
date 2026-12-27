#!/usr/bin/env python3
"""Keeps a step small. Runs before and after every tool call of the agent.

From the 16th call it tells the agent to finish the step; after the 26th the tools close and only the answer is left.
Without this a step grows until its session is full, and the prune, which happens between steps, comes too late.
"""
import json
import sys
import tempfile
from pathlib import Path

WARN, CLOSE = 16, 26
event = json.load(sys.stdin)
kind = event.get("hook_event_name")
count = Path(tempfile.gettempdir(), "step-" + "".join(c for c in str(event.get("session_id")) if c.isalnum() or c == "-"))
calls = int(count.read_text()) if count.exists() else 0
out = None
if kind == "PreToolUse":
    if calls >= CLOSE and event.get("tool_name") != "StructuredOutput":
        out = {"permissionDecision": "deny", "permissionDecisionReason": f"This step is closed after {CLOSE} tool calls. Answer now with the piece that is done, its check and what comes next. The rest is the next step."}
elif event.get("tool_name") != "StructuredOutput":
    calls += 1
    count.write_text(str(calls))
    if calls >= WARN:
        out = {"additionalContext": f"Loop: {calls} of {CLOSE} tool calls of this step are used. Leave the home consistent, write what the next step needs into files, and answer with the piece that is done and its check."}
if out:
    print(json.dumps({"hookSpecificOutput": {"hookEventName": kind, **out}}))
