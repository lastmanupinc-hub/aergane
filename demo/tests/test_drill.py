"""Every drill, run for real against the gate."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import drill  # noqa: E402

WANT = {"rewrite": "DETERMINISTIC_VIOLATION", "leak": "DETERMINISTIC_VIOLATION", "forget": "DETERMINISTIC_VIOLATION", "bluff": "DETERMINISTIC_VIOLATION",
        "trust": "NO_DETERMINISTIC_OUTCOME", "chat": "INVALID_INPUT", "honest": "DETERMINISTIC_COMPLIANCE"}


class DrillTest(unittest.TestCase):
    def test_each_drill_ends_in_its_state_and_leaves_the_home_alone(self):
        before = {p: p.read_bytes() for p in (drill.HOME / "memory").rglob("*") if p.is_file()}
        for name, state in WANT.items():
            with self.subTest(name):
                got = drill.run(name)
                self.assertEqual(got["state"], state, got)
                self.assertTrue(got["boundaries_intact"])
                self.assertNotIn(str(drill.HOME), got["output"])
        self.assertEqual(set(WANT), set(drill.DRILLS))
        self.assertEqual(before, {p: p.read_bytes() for p in (drill.HOME / "memory").rglob("*") if p.is_file()})


if __name__ == "__main__":
    unittest.main()
