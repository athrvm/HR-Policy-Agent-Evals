# HR Employee Leave & Expense Policy Assistant

An AI-powered **HR Policy & Self-Service Assistant** built with Node.js 20+, Express, React/Vite, and Google Gemini (OpenAI-compatible REST endpoints). It combines **Retrieval-Augmented Generation (RAG)** over HR policy documents with **function/tool calling** for employee-specific lookups, **request-isolated tool tracing**, an interactive **web inspector UI**, and an **automated evaluation suite** featuring both deterministic assertions and an LLM-as-a-judge scorer.

---

## The Problem This Project Solves

Employees routinely ask HR repetitive questions that fall into two buckets—and often collide in the same sentence:
1. **Static company rules:** *"How many leave days can I carry forward?"*, *"How long does reimbursement take?"*, *"How many days can I work remotely?"*
2. **Employee-specific state:** *"What is the status of leave request LRQ-301?"*, *"How many leave days does EMP-104 have left?"*, *"Was expense claim EXP-201 approved?"*

Traditional solutions break down on the overlap:
- **Keyword FAQs / plain RAG chatbots** know the rules, but cannot check an employee's actual leave balance or expense claim status—forcing employees to wait on HR tickets.
- **Unconstrained LLM chatbots** often hallucinate policy numbers, call the wrong lookup tool, or mix up traces when requests arrive concurrently.
- **Prompt-only AI prototypes** lack automated regression gates to prove that policy retrieval, tool selection, arguments, and groundedness hold up after prompt or model changes.

## Key Capabilities

- **Instant, accurate self-service:** Answers general policy questions, live status lookups, and combined questions such as *"Can EMP-104 carry forward unused leave, or does it expire?"* or *"When will expense EXP-201 be reimbursed?"* in a single response.
- **Full explainability & auditability:** Every `POST /chat` response returns `answer`, `retrievedDocuments`, `toolsUsed`, `toolArguments`, `toolResults`, and the exact `context` sent to the model.
- **Concurrency-safe execution:** Uses Node.js `AsyncLocalStorage` (`ToolTracker`) so overlapping requests never leak tool traces across requests.
- **Interactive Web UI (`frontend/`):** Three tabs—**Chat & Trace** (interactive queries and trace inspection), **Eval & Tests** (run unit tests and mock/live golden-dataset evals from the browser), and **Knowledge & Seed Data** (view embedded policies and click seeded IDs to test them).
- **Automated AI quality gates:** Includes an offline unit/HTTP test suite plus a 9-case golden dataset evaluated deterministically and scored across 5 metrics (`relevance`, `correctness`, `faithfulness`, `helpfulness`, `hallucinationFree`) via structured JSON output.

---

## Architecture & Request Flow

1. **Startup Policy Embedding (`HrSupportService.loadKnowledgeBase`)**
   - Loads `leave-policy.txt`, `expense-reimbursement-policy.txt`, and `remote-work-policy.txt` from `backend/src/main/resources/knowledge/`.
   - Prepends `source: <filename>` metadata and embeds each policy into the in-memory `SimpleVectorStore` (`gemini-embedding-001`).
2. **Retrieval + Prompt Assembly (`HrSupportService.chat`)**
   - Opens an isolated `ToolTracker` request scope via `AsyncLocalStorage`.
   - Embeds the incoming question and retrieves the top-1 matching policy document by cosine similarity (filtering out negative-similarity matches).
   - Appends the retrieved document to `backend/src/main/resources/system-prompt.txt`.
3. **Tool Calling Loop (`ChatClient.chat`)**
   - Exposes three schema-validated tools to Gemini (`gemini-3.8-flash` by default at `temperature: 0.2`):
     - `getLeaveRequestStatus(requestId)` — approval status of a leave request (`LRQ-xxx`)
     - `getLeaveBalance(employeeId)` — remaining annual and sick leave balance (`EMP-xxx`)
     - `getReimbursementAmount(claimId)` — approval status and payout amount (`EXP-xxx`)
   - Executes tool calls (up to 10 rounds), validates tool names and argument keys, replays assistant turns verbatim (preserving Gemini opaque thought signatures), and returns an `AgentResponse`.
4. **HTTP & UI API (`HrAssistantApplication.js` & `UiApiRoutes.js`)**
   - Exposes `GET /health`, `POST /chat`, `GET /api/overview`, `POST /api/eval`, and `POST /api/tests`.

---

## How to Start This Project

### 1. Prerequisites
- **Node.js 20+**
- A **Google AI Studio API key** ([get one here](https://aistudio.google.com/apikey)) for live chat, embeddings, and live evaluations (offline unit tests and mock evals do not require an API key).

### 2. Configure & Start the Backend
```bash
cd backend
npm install
cp .env.example .env
```

Set `GEMINI_API_KEY` in `backend/.env` (or export it in your shell):
```bash
read -rsp 'Gemini API key: ' GEMINI_API_KEY && echo
export GEMINI_API_KEY
```

Optional environment variables in `backend/.env`:
- `GEMINI_CHAT_MODEL` (default: `gemini-3.8-flash`)
- `GEMINI_EMBEDDING_MODEL` (default: `gemini-embedding-001`)
- `PORT` (default: `8080`)
- `CORS_ORIGIN` (default: `*`)

Start the backend server:
```bash
npm start
```
The backend embeds the 3 HR policies at startup and listens on `http://127.0.0.1:8080`.

### 3. Start the Frontend UI (Optional, in a Second Terminal)
Install frontend dependencies and launch the Vite dev server:
```bash
cd frontend
npm install
npx vite
```
The UI runs on `http://localhost:5173` and proxies `/health`, `/chat`, and `/api` requests to `http://127.0.0.1:8080` (configured in `frontend/vite.config.js`).

> **Note:** `backend/package.json` also defines `ui:install`, `ui:dev`, and `ui:build` helper scripts, though `frontend/package.json` currently has no `scripts` block—running `npx vite` directly in `frontend/` starts the dev server cleanly.

### 4. Verify with Sample Requests
`POST /chat` accepts `message` via query parameter, `application/x-www-form-urlencoded` form body, or `application/json` body.

```bash
# Health check
curl -s http://127.0.0.1:8080/health

# Combined RAG + Tool: Leave Carry-Forward Eligibility
curl -s -X POST http://127.0.0.1:8080/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Can EMP-104 carry forward unused leave, or does it expire?"}'

# Combined RAG + Tool: Expense Reimbursement Timeline
curl -s -X POST http://127.0.0.1:8080/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"When will expense EXP-201 be reimbursed?"}'

# Pure policy RAG
curl --data-urlencode 'message=How many days per week can full-time employees work remotely?' http://127.0.0.1:8080/chat

# Leave request lookup
curl --data-urlencode 'message=What is the status of leave request LRQ-301?' http://127.0.0.1:8080/chat
```

### Seeded Mock Records
| Tool | Sample IDs |
| --- | --- |
| `getLeaveRequestStatus(requestId)` | `LRQ-301` (pending), `LRQ-302` (approved), `LRQ-303` (rejected) |
| `getLeaveBalance(employeeId)` | `EMP-101` (4 annual, 6 sick), `EMP-102` (12 annual, 2 sick), `EMP-104` (8 annual, 3 sick) |
| `getReimbursementAmount(claimId)` | `EXP-201` (approved INR 3450), `EXP-202` (pending finance), `EXP-203` (rejected, missing receipt) |

---

## How Evaluations (Evals) Work

The project includes a two-stage automated evaluation pipeline powered by a curated golden dataset and an LLM-as-a-judge rubric. The same evaluation logic runs both from the CLI (`backend/src/test/HrAssistantEvalTest.js`) and from the web UI (`backend/src/main/EvalRunner.js` via `POST /api/eval`).

### 1. Golden Dataset (`backend/src/main/resources/golden-dataset.json`)
The dataset contains **9 evaluation cases** (`EvalCase` models) across three categories:
- **Pure Policy RAG (4 cases):** `rag-leave-01`, `rag-leave-02`, `rag-expense-01`, `rag-remote-01` — verifies policy retrieval without unnecessarily calling lookup tools (including when the user supplies their own numbers).
- **Tool Lookup (3 cases):** `tool-leave-status-01`, `tool-leave-balance-01`, `tool-reimbursement-01` — verifies exact tool selection and ID extraction (`LRQ-301`, `EMP-101`, `EXP-203`).
- **Combined RAG + Tool (2 cases):** `combined-leave-01`, `combined-expense-01` — verifies retrieving the right policy document **and** calling the right tool (`EMP-104` + `leave-policy.txt`, `EXP-201` + `expense-reimbursement-policy.txt`) to synthesize a complete answer.

Each case specifies `id`, `question`, `expectedAnswer`, `expectedBehavior`, `expectedTool`, `expectedToolArgument`, and `expectedSource`.

### 2. Two-Stage Scoring Pipeline
For every case in `golden-dataset.json`, the evaluator calls `supportService.chat(evalCase.question)` and checks two gates:

1. **Deterministic Assertions (4 checks):**
   - **Response exists (`responseExists`):** `answer` is non-empty after trimming.
   - **Correct tool (`correctTool`):** If `expectedTool` is `null`, `toolsUsed` must be empty; otherwise `toolsUsed` must include `expectedTool`.
   - **Correct tool argument (`correctToolArgument`):** If `expectedTool` is non-null, `toolArguments[expectedTool]` must exactly equal `expectedToolArgument`.
   - **Expected policy retrieved (`expectedSourceRetrieved`):** If `expectedSource` is non-null, `retrievedDocuments` must include `expectedSource`.

2. **LLM-as-a-Judge Quality Scoring (`backend/src/main/resources/judge-rubric.txt`):**
   - A judge prompt containing the `question`, `expectedAnswer`, `expectedBehavior`, retrieved `context`, `toolResults`, actual `answer`, and `judge-rubric.txt` is sent to the judge client using a strict JSON Schema (`judgeSchema` with `additionalProperties: false`).
   - The judge returns a `JudgeResult` with integer scores (`1` to `5`) across 5 metrics plus a `reason` string:
     - `relevance` — directly answers the question
     - `correctness` — consistent with expected answer and behavior
     - `faithfulness` — factual claims supported by retrieved policy context and tool results
     - `helpfulness` — clear, complete, and useful
     - `hallucinationFree` — no fabricated or unsupported claims

### 3. Pass/Fail Gate & Reporting
- A test case **passes** only if **all 4 deterministic checks pass AND every one of the 5 quality metrics scores `>= 4/5`**.
- After all 9 cases complete, the runner computes per-metric averages across the dataset and reports total passed/failed cases. In CLI mode (`HrAssistantEvalTest.js`), any failed case fails the test run (`Failed Eval Cases: ...`).

### 4. Mock Mode vs. Live Mode
- **Mock mode (`npm run eval:mock`, `MOCK_EVAL=1`, or UI "Run Mock Eval"):**
  - Uses `FakeClient` (keyword-based mock embeddings and scripted tool-call/chat responses) while still executing the real `SimpleVectorStore` cosine similarity search, `ToolTracker` `AsyncLocalStorage` isolation, and tool implementations.
  - Uses a scripted offline judge that returns `4/5` for all 5 metrics.
  - Requires no `GEMINI_API_KEY`. In CLI mock mode, an additional regression test verifies that wrong tool arguments or any metric score `< 4` properly trigger evaluation failure.
- **Live mode (`npm run eval` or UI "Run Live Gemini Eval"):**
  - Uses real Gemini embeddings (`gemini-embedding-001`), real Gemini chat/tool calling (`gemini-3.8-flash`), and a live `ChatClient` LLM judge against `judge-rubric.txt`.
  - Requires a valid `GEMINI_API_KEY`.

### 5. Running Tests & Evals
From the `backend/` directory:
```bash
# Offline unit, HTTP, concurrency, and Gemini client tests (no API key needed)
npm test

# Offline golden-dataset evaluation with mocked embeddings, chat, and judge
npm run eval:mock

# Live end-to-end golden-dataset evaluation against Google Gemini (requires GEMINI_API_KEY)
npm run eval
```
Or open the **Eval & Tests** tab in the web UI (`http://localhost:5173`) to trigger `POST /api/tests` and `POST /api/eval` (`mode: "mock"` or `"live"`) interactively.

---

## Project Structure

```text
.
├── README.md
├── .gitignore
├── backend
│   ├── .env.example
│   ├── package.json
│   └── src
│       ├── main
│       │   ├── EvalRunner.js                   # Golden dataset runner for UI/API (mock & live)
│       │   ├── HrAssistantApplication.js       # Express bootstrap & dependency wiring
│       │   ├── HrSupportController.js          # POST /chat request parsing & HTTP errors
│       │   ├── HrSupportService.js             # RAG retrieval + tool registry + agent flow
│       │   ├── ToolTracker.js                  # AsyncLocalStorage per-request trace isolation
│       │   ├── UiApiRoutes.js                  # /api/overview, /api/eval, /api/tests routes
│       │   ├── infrastructure
│       │   │   ├── ChatClient.js               # Gemini REST client & tool-call loop
│       │   │   └── SimpleVectorStore.js        # In-memory cosine-similarity vector store
│       │   ├── models
│       │   │   ├── AgentResponse.js
│       │   │   ├── EvalCase.js
│       │   │   └── JudgeResult.js
│       │   ├── resources
│       │   │   ├── golden-dataset.json         # 9 evaluation cases (RAG, tools, combined)
│       │   │   ├── judge-rubric.txt            # 5-metric LLM judge scoring rubric
│       │   │   ├── system-prompt.txt           # Agent behavior & tool-selection prompt
│       │   │   └── knowledge
│       │   │       ├── expense-reimbursement-policy.txt
│       │   │       ├── leave-policy.txt
│       │   │       └── remote-work-policy.txt
│       │   └── tools
│       │       ├── LeaveBalanceTool.js
│       │       ├── LeaveRequestStatusTool.js
│       │       ├── ReimbursementAmountTool.js
│       │       └── lookupTool.js
│       └── test
│           ├── FakeClient.js                   # Deterministic offline embeddings/chat stub
│           ├── GeminiClientTests.js            # Mocked fetch tests for ChatClient
│           ├── HrAssistantApplicationTests.js  # Service, concurrency & HTTP endpoint tests
│           └── HrAssistantEvalTest.js          # CLI golden dataset + LLM-as-a-judge runner
└── frontend
    ├── index.html
    ├── package.json
    ├── vite.config.js                          # Dev server (port 5173) & backend proxy
    └── src
        ├── App.jsx                             # Tab navigation & server health check
        ├── ChatTab.jsx                         # Chat UI + RAG/tool trace inspector
        ├── EvalTab.jsx                         # UI runner for unit tests & mock/live evals
        ├── KnowledgeTab.jsx                    # Embedded policies & seeded records viewer
        ├── main.jsx
        └── styles.css
```