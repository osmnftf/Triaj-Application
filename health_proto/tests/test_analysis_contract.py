"""Analiz sonuç şablonu sözleşme testleri (v1.0). Şema, örnekler, belge ve kod birbirinden kayarsa kırılır."""

import json
import re
from pathlib import Path

import jsonschema
import pytest

from analysis import analyze as az

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = json.loads(az.SCHEMA_PATH.read_text(encoding="utf-8"))
EXAMPLES = sorted((az.SCHEMA_PATH.parent / "examples").glob("*.json"))
CODES = set(SCHEMA["properties"]["quality"]["properties"]["reasons"]["items"]["properties"]["code"]["enum"])


def test_schema_is_valid_and_versioned():
    jsonschema.Draft202012Validator.check_schema(SCHEMA)
    assert SCHEMA["properties"]["schema_version"]["const"] == az.SCHEMA_VERSION == "1.0"


@pytest.mark.parametrize("path", EXAMPLES, ids=lambda p: p.name)
def test_examples_follow_schema_and_gate_rule(path):
    ex = json.loads(path.read_text(encoding="utf-8"))
    jsonschema.validate(ex, SCHEMA, format_checker=jsonschema.FormatChecker())
    values = [v["value"] for v in ex["vitals"].values()]
    if ex["quality"]["status"] == "retry":
        assert all(v is None for v in values) and ex["quality"]["message"]
    else:
        assert ex["quality"]["message"] is None


def test_example_set_covers_ok_and_retry():
    assert {p.stem for p in EXAMPLES} >= {"ok", "motion", "nofinger"}


def test_reason_codes_match_code_and_doc():
    used = set(re.findall(r'reasons\.add\("([a-z_]+)"', Path(az.__file__).read_text(encoding="utf-8")))
    assert used == CODES
    doc = (ROOT / "docs" / "analysis_result.md").read_text(encoding="utf-8")
    table = doc.split("## Kalite kodları")[1].split("## ")[0]
    first_cells = [line.split("|")[1] for line in table.splitlines() if line.startswith("| `")]
    documented = {code for cell in first_cells for code in re.findall(r"`([a-z_]+)`", cell)}
    assert documented == CODES
