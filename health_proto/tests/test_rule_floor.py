"""Ajan kural motorundan daha hafif karar veremez; eşikler API geçidinin yedek kurallarıyla aynıdır."""

import json
from pathlib import Path

import pytest

from agent.rule_engine import evaluate_deterministic_triage
from agent.triage_agent import SEVERITY, TriageOrchestratorAgent
from agent.validator import validate_triage_payload

# Aynı tabloyu Node tarafı da sınar: test/orchestrator.test.js
CASES = json.loads((Path(__file__).parent / "fixtures" / "triage_cases.json").read_text(encoding="utf-8"))


def fixed_llm(sonuc):
    return lambda _tools: json.dumps({
        "triyaj_id": None, "analiz_id": 1, "sonuc": sonuc, "gerekce": "Ölçüm değerleri değerlendirildi.",
        "sonuc_zaman": "2026-12-25T10:00:00Z", "kaynak": "llm_agent", "tetiklenen_kurallar": [],
    })


def metrics(case):
    return {k: case[k] for k in ("nabiz", "spo2") if case[k] is not None}


@pytest.fixture
def offline_agent():
    agent = TriageOrchestratorAgent()
    agent.api_key = ""   # canlı LLM çağrılmasın
    return agent


@pytest.mark.parametrize("case", CASES, ids=str)
def test_rule_engine_matches_shared_table(case):
    assert evaluate_deterministic_triage(1, metrics(case), 1.0)["sonuc"] == case["sonuc"]


@pytest.mark.parametrize("case", CASES, ids=str)
def test_agent_is_never_milder_than_rules(case, offline_agent):
    for agent in (offline_agent, TriageOrchestratorAgent(llm_callable=fixed_llm("normal"))):
        out = agent.run(1, 1, metrics(case), 1.0)
        assert validate_triage_payload(out)[0]
        assert SEVERITY[out["sonuc"]] >= SEVERITY[case["sonuc"]]


def test_borderline_returns_watch_with_rule_source():
    out = TriageOrchestratorAgent(llm_callable=fixed_llm("normal")).run(1, 1, {"nabiz": 72, "spo2": 92}, 1.0)
    assert (out["sonuc"], out["kaynak"], out["tetiklenen_kurallar"]) == ("izle", "rule_engine", ["SPO2_BORDERLINE"])


def test_agent_may_be_stricter_than_rules():
    out = TriageOrchestratorAgent(llm_callable=fixed_llm("izle")).run(1, 1, {"nabiz": 72, "spo2": 98}, 1.0)
    assert (out["sonuc"], out["kaynak"]) == ("izle", "llm_agent")
