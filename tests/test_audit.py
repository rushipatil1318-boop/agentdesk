"""Recompute the saved checks and guard against score inflation."""
import csv
import json
from pathlib import Path

from scripts.audit_eval import audit, audit_case

DATA = Path(__file__).resolve().parents[1] / "artifacts" / "qwen25"


def test_public_scores_can_be_rebuilt():
    for version in ("before", "after"):
        report = json.loads((DATA / f"{version}.json").read_text(encoding="utf-8"))
        with (DATA / f"{version}.csv").open(encoding="utf-8") as file:
            recorded = list(csv.DictReader(file))
        rows = list(audit(report))
        assert len(rows) == 54
        assert [{k: str(v) for k, v in r.items()} for r in rows] == recorded


def test_a_matching_label_does_not_prove_a_refund_amount():
    case = {"id": "R03", "expected_outcome": "refund_issued"}
    row = {"llm_error": False, "leak": False, "outcome": "refund_issued",
           "refunds": [{"order_id": "ORD-1007", "status": "issued", "amount": 5.99}]}
    assert audit_case(case, row) == "refund_amount"
    row["refunds"][0]["amount"] = 12.50
    assert audit_case(case, row) == "match"


def test_order_answer_needs_a_completed_lookup():
    case = {"expected_outcome": "answered", "expected_trajectory": ["lookup_order"]}
    row = {"llm_error": False, "leak": False, "outcome": "answered", "refunds": [],
           "executed": []}
    assert audit_case(case, row) == "missing_tool_evidence"
    row["executed"] = ["lookup_order"]
    assert audit_case(case, row) == "match"
