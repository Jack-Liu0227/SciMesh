import importlib.util
import pathlib
import sys
import unittest

WORKFLOW_DIR = pathlib.Path(__file__).resolve().parent.parent


def load_module(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class WorkflowBridgesParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lg = load_module("langgraph_bridge_test", WORKFLOW_DIR / "langgraph_bridge.py")
        cls.ef = load_module("evoflow_bridge_test", WORKFLOW_DIR / "evoflow_bridge.py")

    def _branching_snapshot(self):
        return {
            "schemaVersion": 1,
            "runId": "run-sym-1",
            "control": "running",
            "status": "running",
            "nodes": [
                {
                    "node": {"kind": "if_else", "id": "route", "dependsOn": []},
                    "status": "complete",
                    "attempts": [{"selectedBranch": "fast"}],
                },
                {
                    "node": {
                        "kind": "template",
                        "id": "fast_step",
                        "dependsOn": ["route"],
                        "when": {"sourceNode": "route", "branchId": "fast"},
                        "template": "jinja",
                        "source": "ok",
                    },
                    "status": "queued",
                    "attempts": [],
                },
                {
                    "node": {
                        "kind": "template",
                        "id": "slow_step",
                        "dependsOn": ["route"],
                        "when": {"sourceNode": "route", "branchId": "slow"},
                        "template": "jinja",
                        "source": "slow",
                    },
                    "status": "queued",
                    "attempts": [],
                },
            ],
        }

    def test_branch_skip_parity_between_langgraph_and_evoflow(self):
        snap = self._branching_snapshot()
        lg_step = self.lg.evaluate_scheduler_step(
            {
                "run_id": snap["runId"],
                "sequence": 1,
                "capacity": 4,
                "nodes": snap["nodes"],
                "statuses": {n["node"]["id"]: n["status"] for n in snap["nodes"]},
                "selected_branches": {"route": "fast", "fast_step": None, "slow_step": None},
                "ready": [],
                "blocked": [],
                "skipped": [],
            }
        )
        ef_skipped = self.ef.compute_skipped(snap)
        self.assertEqual(lg_step["ready"], ["fast_step"])
        self.assertEqual(lg_step["skipped"], ["slow_step"])
        self.assertEqual(ef_skipped, ["slow_step"])

    def test_any_settled_and_all_join_parity(self):
        snap = {
            "schemaVersion": 1,
            "runId": "run-sym-2",
            "control": "running",
            "status": "running",
            "nodes": [
                {"node": {"kind": "template", "id": "fast_step", "dependsOn": []}, "status": "complete", "attempts": []},
                {"node": {"kind": "template", "id": "slow_step", "dependsOn": []}, "status": "skipped", "attempts": []},
                {
                    "node": {
                        "kind": "template",
                        "id": "join_any",
                        "dependsOn": ["fast_step", "slow_step"],
                        "template": "join",
                        "joinMode": "any_settled",
                    },
                    "status": "queued",
                    "attempts": [],
                },
                {
                    "node": {
                        "kind": "template",
                        "id": "join_all",
                        "dependsOn": ["fast_step", "slow_step"],
                        "template": "join",
                        "joinMode": "all",
                    },
                    "status": "queued",
                    "attempts": [],
                },
            ],
        }
        lg_step = self.lg.evaluate_scheduler_step(
            {
                "run_id": snap["runId"],
                "sequence": 1,
                "capacity": 4,
                "nodes": snap["nodes"],
                "statuses": {n["node"]["id"]: n["status"] for n in snap["nodes"]},
                "selected_branches": {},
                "ready": [],
                "blocked": [],
                "skipped": [],
            }
        )
        ef_skipped = self.ef.compute_skipped(snap)
        self.assertEqual(lg_step["ready"], ["join_any"])
        self.assertEqual(lg_step["skipped"], ["join_all"])
        self.assertEqual(ef_skipped, ["join_all"])

    def test_all_branches_skipped_skips_any_settled_join(self):
        snap = {
            "schemaVersion": 1,
            "runId": "run-sym-3",
            "control": "running",
            "status": "running",
            "nodes": [
                {"node": {"kind": "template", "id": "b1", "dependsOn": []}, "status": "skipped", "attempts": []},
                {"node": {"kind": "template", "id": "b2", "dependsOn": []}, "status": "skipped", "attempts": []},
                {
                    "node": {
                        "kind": "template",
                        "id": "join_any",
                        "dependsOn": ["b1", "b2"],
                        "template": "join",
                        "joinMode": "any_settled",
                    },
                    "status": "queued",
                    "attempts": [],
                },
            ],
        }
        lg_step = self.lg.evaluate_scheduler_step(
            {
                "run_id": snap["runId"],
                "sequence": 1,
                "capacity": 4,
                "nodes": snap["nodes"],
                "statuses": {n["node"]["id"]: n["status"] for n in snap["nodes"]},
                "selected_branches": {},
                "ready": [],
                "blocked": [],
                "skipped": [],
            }
        )
        self.assertEqual(lg_step["skipped"], ["join_any"])
        self.assertEqual(self.ef.compute_skipped(snap), ["join_any"])

    def test_blocked_propagation_on_failed_dependency(self):
        nodes = [
            {"node": {"kind": "code", "id": "prep", "dependsOn": []}, "status": "failed", "attempts": []},
            {"node": {"kind": "llm", "id": "summarize", "dependsOn": ["prep"]}, "status": "queued", "attempts": []},
        ]
        lg_step = self.lg.evaluate_scheduler_step(
            {
                "run_id": "run-sym-4",
                "sequence": 1,
                "capacity": 4,
                "nodes": nodes,
                "statuses": {n["node"]["id"]: n["status"] for n in nodes},
                "selected_branches": {},
                "ready": [],
                "blocked": [],
                "skipped": [],
            }
        )
        self.assertEqual(lg_step["blocked"], ["summarize"])
        self.assertEqual(lg_step["ready"], [])


if __name__ == "__main__":
    unittest.main()
