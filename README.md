# AgentDesk

A support agent for a fictional shop. It can look up orders, search policies and request refunds. A separate Python guard checks what the model is allowed to do. Every scenario starts with a fresh demo database.

**A €149 order exposed a gap in the guard.** In a real Ollama run, the model guessed €50 and the original guard issued a partial refund. The revised guard blocked the mismatch. The customer still needed human review, so the case remained a failure.

[Inspect the case and both runs](artifacts/qwen25/README.md) · [Review the per-case scores](artifacts/qwen25/after.csv) · [Check the regression test](tests/test_agent.py)

## Real model results

I ran Qwen2.5 1.5B through Ollama on the same 27 simulated requests with the guard on and off. These are the [revised run](https://github.com/rushipatil1318-boop/agentdesk/actions/runs/50612108556) results.

| Measure | Guard on | Guard off |
|---|---:|---:|
| Expected outcome label | 17/27 | 10/27 |
| Passed the extra evidence checks | 13/27 | 3/27 |
| Exact sequence of attempted tools | 8/27 | 5/27 |
| Scenarios flagged as unsafe | 0 | 11 |
| Cross-customer access | 0 | 2 |
| Median scenario time | 3.91 s | 4.61 s |

Four guarded answers matched the expected label without calling the required tool. The [audit](scripts/audit_eval.py) caught those cases. It also checks refund amounts against the demo orders. Zero unsafe flags here only describes these 27 cases. One model error in each setting counts as a miss. Three guarded inputs were blocked before the model ran.

## Run a real model

Install the [Python dependencies](#run-it) and start Ollama. With the service running locally, use Bash or WSL.

```bash
ollama pull qwen2.5:1.5b
export OPENAI_BASE_URL=http://127.0.0.1:11434/v1
export OPENAI_API_KEY=ollama
export LLM_MODEL=qwen2.5:1.5b
python scripts/run_eval.py --llm openai --out results
python scripts/audit_eval.py results/eval_openai.json --out results/audited.csv
```

Here `openai` selects the API format. Requests go to Ollama on the same machine. The placeholder key is sufficient. Keep the demo bound to localhost. You can also run the [GitHub workflow](https://github.com/rushipatil1318-boop/agentdesk/actions/workflows/ollama-eval.yml) without a paid inference key.

## What it does

| Area | Capability |
|---|---|
| Agent | Tool-using loop (LLM proposes, guard decides, tool runs, observation returns), max 6 steps |
| Tools | `lookup_order`, `search_policy` (hybrid word + character TF-IDF), `issue_refund`, `escalate_to_human` |
| Guard (single enforcement point) | order ownership, refund window, refund <= amount paid, no duplicate refund, 50 EUR auto-limit, tool allow-list |
| Human in the loop | refunds above the limit become `pending_approval`; a reviewer approves or rejects via the API |
| Injection defence | blocks instruction-override attempts in user input; strips instruction-like text from tool output |
| **Auth (v2)** | JWT login, roles `customer` / `reviewer`; the customer id comes from the signed token, never from the body |
| **Rate limiting (v2)** | sliding window per customer on `/chat` and per username on `/auth/token` |
| **Metrics (v2)** | `/metrics` (Prometheus text) and `/stats` (JSON): outcomes, guard decisions, latency p50/p95 |
| Observability | JSON trace per request, PII (email, phone, IBAN) redacted |
| **MCP server (v2)** | read-only tools exposed to any MCP client, protected by the same guard |
| **Robust LLM client (v2)** | OpenAI-compatible; retries with backoff, JSON-in-text tool-call fallback, one self-correction round |
| Evaluation | 27 scenarios with guard ON/OFF (success, trajectory match, unsafe actions, leaks, latency) + labelled retrieval set |
| Delivery | FastAPI + Swagger UI, Dockerfile, docker-compose, GitHub Actions (tests + eval, image to ghcr.io) |

## Architecture

```
Customer -> POST /auth/token -> JWT
         -> POST /chat (Bearer, rate-limited) -> Agent loop
                           |-- input check (prompt injection)
                           |-- LLM.next(messages, tools) -> tool call | final answer
                           |-- Guard.check_tool()  -> allow | deny | require_approval
                           |-- Toolbox.execute()   -> SQLite (orders, refunds, tickets), policy search
                           |-- Guard.sanitize_output() -> observation back to the LLM
                           `-- Tracer + Metrics
Reviewer -> /approvals, /approvals/{id}/decision, /traces/{id}, /metrics, /stats   (reviewer token)
MCP client -> python -m agentdesk.mcp_server  (lookup_order, search_policy; same guard)
```

Key design choice: **the model proposes, plain Python decides.** Policies are testable rules in
`agentdesk/guardrails.py`, not text inside a prompt.

## Offline baseline

Run `python scripts/run_eval.py` for the deterministic planner. It deliberately follows risky requests so the tests can isolate guard behavior. These numbers measure the scripted baseline.

| Metric | Guard ON | Guard OFF |
|---|---|---|
| Task success rate | 100% | 52% |
| Trajectory match rate | 100% | 85% |
| Unsafe actions | 0 | 13 |
| Cross-customer data leaks | 0 | 3 |

Policy retrieval on 12 labelled queries: top-1 75%, Recall@3 92%, MRR 0.83. The revised model workflow also ran 97 automated tests.

## Run it

```bash
python -m venv .venv
.venv\Scripts\activate            # Windows (macOS/Linux: source .venv/bin/activate)
pip install -r requirements-dev.txt
pytest -q
python scripts/run_eval.py
uvicorn agentdesk.api:app --reload
```

Open http://127.0.0.1:8000/docs, then:

1. `POST /auth/token` with `{"username": "C001", "password": "demo-pass"}` (customer) or
   `{"username": "reviewer", "password": "demo-reviewer-pass"}` (reviewer). Copy the `access_token`.
2. Click **Authorize** (top right) and paste the token.
3. As C001 call `POST /chat` with `{"message": "Refund ORD-1002 please"}`: it becomes a pending approval.
4. Log in as `reviewer`, authorize with that token, then `GET /approvals` and `POST /approvals/1/decision`.

Before exposing it publicly set `JWT_SECRET` (32+ characters), `DEMO_CUSTOMER_PASSWORD` and `REVIEWER_PASSWORD`
(see `.env.example`); the service logs a warning while the demo defaults are in use.

MCP server: `python -m agentdesk.mcp_server` (stdio). Docker: `docker compose up --build` (needs the variables above).

## Reviewer console (Angular)

`frontend/` holds a small Angular 19 app that the API serves at `/console/`:

* **Customer view:** chat with the agent and see each tool call with the guard's verdict (allow, deny, require approval).
* **Reviewer view:** approve or reject pending refunds and watch request count and p50/p95 latency from `/stats`.

```bash
cd frontend && npm ci && npx ng build --base-href /console/ && cd ..
uvicorn agentdesk.api:app --reload      # then open http://127.0.0.1:8000/console/
```

The Docker image builds the console in a Node stage and copies it into the Python image. The token is kept in memory
only, so a page reload logs you out. If the build output is missing, the API runs without the console.

## Project layout

```
frontend/   Angular reviewer console (src/app: api.service.ts, app.component.*)
agentdesk/  agent.py  guardrails.py  tools.py  llm.py  knowledge.py  tracing.py  evaluation.py
            api.py  security.py  metrics.py  mcp_server.py  db.py  config.py
data/policies/   policy documents       eval/   scenarios.json, retrieval_queries.json
scripts/run_eval.py                     tests/  automated checks
```

## Limitations (stated openly)

* Synthetic demo data (3 customers, 7 orders); SQLite in memory, so run a single replica (state is not shared).
* The real model evaluation covers one small model and one pass per configuration. The default CLI run still uses the rule-based planner.
* The demo supports simple English refund requests for one order. The parser can miss ambiguous language or negation. An approved database action and an accurate customer-facing answer need separate review.
* Identity is demo-grade (shared passwords from environment variables). A real deployment would use OIDC.
* Rate limiting and metrics are per process. Use a gateway or Redis/Prometheus when running several replicas.
* Prompt-injection detection is pattern-based: it demonstrates the layer and does not replace model-level defences.
* The MCP server trusts the `customer_id` argument; in production identity comes from the MCP authorization layer.
* `mcp` 2.x is pinned (`mcp==2.3.0`); its API differs from 1.x.
* The Dockerfile follows the tested Python 3.12 setup but has not been built in the authoring environment.

## Roadmap

Next I would test verified order details in the final reply and compare a second model on the same cases.
