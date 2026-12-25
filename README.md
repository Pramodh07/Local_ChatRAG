<div align="center">

# Atlas

### Turn documents into a searchable knowledge base — with answers that cite their sources.

Owner-scoped retrieval-augmented generation (RAG), durable document ingestion, multi-provider streaming chat, and built-in AI cost optimization in one Next.js application.

<p>
  <a href="https://nextjs.org"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=next.js&logoColor=white"></a>
  <a href="https://react.dev"><img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white"></a>
  <a href="https://www.typescriptlang.org"><img alt="TypeScript 5" src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white"></a>
  <a href="https://tailwindcss.com"><img alt="Tailwind CSS 4" src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white"></a>
  <a href="https://supabase.com"><img alt="Supabase" src="https://img.shields.io/badge/Supabase-Postgres_%2B_RLS-3FCF8E?style=flat-square&logo=supabase&logoColor=white"></a>
  <img alt="Node &gt;=24" src="https://img.shields.io/badge/Node-%3E%3D24-339933?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Status: Pre-release" src="https://img.shields.io/badge/Status-Pre--release-F59E0B?style=flat-square">
  <a href="./LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square"></a>
</p>

<p>
  <a href="#quick-start">Quick Start</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#ai-cost-optimization">Cost Controls</a> •
  <a href="#configuration">Configuration</a> •
  <a href="#supabase-setup">Supabase Setup</a> •
  <a href="#commands">Commands</a> •
  <a href="#security">Security</a>
</p>

</div>

---

> [!IMPORTANT]
> **Pre-release software.** Automated checks (`typecheck`, `lint`, `db:types:check`, `test`, `build`) are green, and the dated reports in [`audits/`](./audits/) carry per-finding remediation appendices. Review [Known Limitations](#known-limitations) before deploying publicly.

## Why Atlas

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>📚 Durable Knowledge Base</h4>
      Upload PDF, TXT, and Markdown files (up to 4&nbsp;MB / 200 pages / 250k chars). Originals live in private Supabase Storage while a leased worker extracts, chunks, and embeds passages with retries and backoff.
    </td>
    <td width="33%" valign="top">
      <h4>💬 Grounded Streaming Chat</h4>
      Token-by-token NDJSON streaming with inline citations, a responsive source panel (docked on desktop, modal on mobile), incremental message upserts for multi-tab safety, and search/archive/regenerate.
    </td>
    <td width="33%" valign="top">
      <h4>💸 Built-in Cost &amp; Security Controls</h4>
      Server-only provider keys, owner-scoped Postgres RLS, DB-backed rate limits, Anthropic prompt caching, cache-aware cost estimates, economy query routing, and OpenAI Batch API embedding helpers.
    </td>
  </tr>
</table>

---

## Architecture

### Runtime Modes

`AUTH_PROVIDER` and `DATABASE_PROVIDER` pick the runtime. Unsupported combinations fail closed so identities are never mixed.

| `AUTH_PROVIDER` | `DATABASE_PROVIDER` | Purpose | Persistence |
| :---: | :---: | :--- | :--- |
| `local` | `local` | Zero-infrastructure UI, account & model dev | JSON files in `.local-data/` |
| `local` | `postgres` | Dev against a real SQL engine | Embedded PGlite (`.local-data/pglite/`) |
| `supabase` | `supabase` | Full RAG, ingestion worker & hosted chat | Supabase Postgres, Storage & Auth |

> [!NOTE]
> Local mode is model-only — document indexing, citations, and vector retrieval require Supabase mode.

### RAG & Ingestion Flow

```mermaid
flowchart LR
  subgraph Client["Browser (React 19)"]
    UI["Chat & Knowledge Base"]
  end

  subgraph Server["Next.js 16 Server"]
    API["Route Handlers"]
    Worker["POST /api/internal/ingestion-worker"]
    Stream["NDJSON Model Stream"]
  end

  subgraph Data["Supabase (Owner-Scoped RLS)"]
    Bucket["document-uploads (private)"]
    DB[("Postgres + pgvector")]
  end

  subgraph Providers["AI Providers (Server Env Keys)"]
    Embed["OpenAI Embeddings\ntext-embedding-3-small"]
    LLM["OpenAI · Anthropic · Gemini · Ollama"]
  end

  UI -->|"Upload PDF/TXT/MD"| API
  API -->|"Store raw bytes"| Bucket
  API -->|"Create job"| DB
  Worker -->|"Claim + renew lease (15s)"| DB
  Worker -->|"Download"| Bucket
  Worker -->|"Embed chunks"| Embed
  Worker -->|"Upsert vectors"| DB
  UI -->|"Ask question"| API
  API -->|"match_documents RPC"| DB
  API --> Stream
  Stream --> LLM
  Stream -->|"Tokens + citations"| UI
```

- **Ingestion worker:** Bearer-authenticated (`ATLAS_INGESTION_WORKER_SECRET`, ≥32 chars, constant-time compare), processes one job per invocation within a 60s budget, renews its lease every 15s, and drains the storage cleanup queue.
- **Incremental chat persistence:** Changed messages are batched into `upsert_conversation_messages` (idempotent by ID). Display ordering uses `(created_at_ms, id)`.

---

## AI Cost Optimization

Atlas minimizes spend on **both** runtime LLM calls and coding-agent/CI workflows:

| Optimization | Where | Effect |
| :--- | :--- | :--- |
| **Anthropic prompt caching** | `model-stream.ts`, `local-model-runtime.ts` | Sends system prompts with `cache_control: { type: "ephemeral" }` (up to **90% off** cached input tokens on repeat turns). |
| **Cache-aware cost accounting** | `model-catalogue.ts`, `/api/chat/stream` | Tracks `cacheReadInputTokens` (`0.1×`) and `cacheCreationInputTokens` (`1.25×`) in `estimateModelCostUsd`. |
| **Zero-cost model routing** | `model-catalogue.ts` | `classifyQueryTask` + `routeModelForTask` route lightweight/classification queries to `gpt-6-luna` or `claude-haiku-5-5` (up to **20× cheaper**) without an extra LLM call. |
| **Batch API embeddings** | `embedding-batch.ts` | `buildEmbeddingBatchJsonl`, `parseEmbeddingBatchOutput`, and `submitEmbeddingBatch` target OpenAI's async `/v1/embeddings` Batch API (**50% off**). |
| **Compact agent tooling** | `scripts/agent/` | `pnpm verify:agent` prints compact summaries with logs on disk; `pnpm agent:map` prints a minimal symbol map instead of broad directory scans. |

---

## Quick Start

**Requirements:** Node.js ≥24 · pnpm ≥11 (Supabase + OpenAI keys only required for RAG).

### Option A — Local Development (no infrastructure)

```bash
pnpm install
cp .env.example .env.local   # PowerShell: Copy-Item .env.example .env.local
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000), create a local account, and pick a provider under **Account → Models**.

### Option B — Docker Compose

```bash
docker compose up --build -d
docker compose ps
```

Stop without deleting local data: `docker compose down` (add `--volumes` to wipe volumes). If Ollama runs on your host, set `OLLAMA_BASE_URL=http://host.docker.internal:11434` in `.env.local`.

### Option C — Embedded PostgreSQL (PGlite)

```bash
pnpm local:import:dry   # validate .local-data/*.json
pnpm local:import       # copy into .local-data/pglite
```

Then set `AUTH_PROVIDER=local` and `DATABASE_PROVIDER=postgres` in `.env.local` and restart `pnpm dev`. PGlite is single-process only.

---

## Configuration

Provider keys are read from **server environment variables only** — never stored in the browser or prefixed with `NEXT_PUBLIC_`.

> [!WARNING]
> Never prefix `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, or other secrets with `NEXT_PUBLIC_`. Next.js bundles public variables into client JavaScript at build time.

| Provider | Env Variable | Notes |
| :--- | :--- | :--- |
| **OpenAI** | `OPENAI_API_KEY` | Required for Supabase RAG embeddings (`text-embedding-3-small`) and OpenAI chat |
| **Anthropic** | `ANTHROPIC_API_KEY` | Claude models with prompt caching enabled |
| **Google Gemini** | `GOOGLE_API_KEY` or `GEMINI_API_KEY` | Either variable is accepted |
| **Ollama** | `OLLAMA_BASE_URL` *(optional)* | Defaults to `http://localhost:11434`; no API key required |

<details>
<summary><strong>All environment variables</strong></summary>

| Variable | Values / Default | Purpose |
| :--- | :--- | :--- |
| `AUTH_PROVIDER` | `local`, `supabase` | Selects local sign-in or Supabase Auth |
| `DATABASE_PROVIDER` | `local`, `postgres`, `supabase` | Selects JSON stores, embedded PGlite, or Supabase Postgres |
| `AUTH_MODE` | `local`, `supabase` | Deprecated shorthand; explicit providers take precedence |
| `PGLITE_DATA_DIR` | `.local-data/pglite` | Embedded PGlite data directory |
| `OPENAI_API_KEY` | empty | OpenAI chat, embeddings, and ingestion worker |
| `ANTHROPIC_API_KEY` | empty | Anthropic chat |
| `GOOGLE_API_KEY` / `GEMINI_API_KEY` | empty | Google Gemini chat |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama server endpoint |
| `NEXT_PUBLIC_SUPABASE_URL` | empty | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | empty | Browser-safe Supabase key |
| `SUPABASE_SERVICE_ROLE_KEY` | empty | Server-only key for the ingestion worker |
| `ATLAS_INGESTION_WORKER_SECRET` | empty | Bearer secret for the worker (≥32 chars) |

</details>

---

## Supabase Setup

1. **Create a Supabase project** and collect its URL, publishable key, and service-role key.
2. **Apply migrations** (`0001`–`0013`) in order via the SQL Editor, CLI (`pnpm exec supabase link --project-ref <ref>` then `pnpm db:push`), or [`.github/workflows/migrations.yml`](./.github/workflows/migrations.yml).
3. **Configure Auth:** set your Site URL and add `<origin>/auth/callback` (e.g., `http://localhost:3000/auth/callback`) to allowed redirect URLs.
4. **Storage:** migration `0007` creates the private `document-uploads` bucket (name is hardcoded by RLS policies); migration `0010` enforces privacy.
5. **Set server env vars** in `.env.local` (or deployment environment):
   ```dotenv
   AUTH_PROVIDER=supabase
   DATABASE_PROVIDER=supabase
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
   ATLAS_INGESTION_WORKER_SECRET=a-random-secret-of-at-least-32-characters
   OPENAI_API_KEY=your-openai-key
   ```
6. **Schedule the ingestion worker:** add `atlas_ingestion_worker_url` and `atlas_ingestion_worker_secret` to Supabase Vault, then run [`supabase/schedules/ingestion-worker.sql`](./supabase/schedules/ingestion-worker.sql) in the SQL Editor (safe to re-run).
7. **Verify:** upload a PDF/TXT/MD in Knowledge Base, confirm status transitions `queued → ready`, then ask a question and inspect its citations.

<details>
<summary><strong>Migration reference (0001–0013)</strong></summary>

| Migration | Purpose |
| :--- | :--- |
| [`0001_init_rag.sql`](./supabase/migrations/0001_init_rag.sql) | Core RAG schema: `documents`, `document_chunks`, vector index, RLS |
| [`0002_secure_user_access.sql`](./supabase/migrations/0002_secure_user_access.sql) | Owner-scoped access and ownership guard |
| [`0003_add_avatar_url.sql`](./supabase/migrations/0003_add_avatar_url.sql) | Adds `avatar_url` to profiles |
| [`0004_api_rate_limits.sql`](./supabase/migrations/0004_api_rate_limits.sql) | Database-backed API rate limits |
| [`0005_phase0_profile_updates_and_owner_index.sql`](./supabase/migrations/0005_phase0_profile_updates_and_owner_index.sql) | Scoped profile updates and owner index |
| [`0006_conversations_and_messages.sql`](./supabase/migrations/0006_conversations_and_messages.sql) | Conversations & messages with owner-scoped RLS |
| [`0007_durable_ingestion.sql`](./supabase/migrations/0007_durable_ingestion.sql) | Versions, ingestion jobs, cleanup queue, Storage bucket & RPCs |
| [`0008_retrieval_performance.sql`](./supabase/migrations/0008_retrieval_performance.sql) | Retrieval indexes & updated `match_documents` |
| [`0009_incremental_chat_and_worker.sql`](./supabase/migrations/0009_incremental_chat_and_worker.sql) | Incremental message upserts & service-role worker grants |
| [`0010_worker_grants_and_bucket_privacy.sql`](./supabase/migrations/0010_worker_grants_and_bucket_privacy.sql) | Explicit worker grants & private upload bucket |
| [`0011_ingestion_lease_heartbeat.sql`](./supabase/migrations/0011_ingestion_lease_heartbeat.sql) | Service-role lease renewal RPC |
| [`0012_ingestion_worker_schedule.sql`](./supabase/migrations/0012_ingestion_worker_schedule.sql) | Original `pg_cron` schedule attempt (superseded by `0013`) |
| [`0013_ingestion_worker_schedule_fix.sql`](./supabase/migrations/0013_ingestion_worker_schedule_fix.sql) | Effective Vault-guarded schedule installer |

> If `0001` is already applied with existing rows, assign verified owners before running `0002`.

</details>

---

## Commands

| Command | Purpose |
| :--- | :--- |
| `pnpm dev` | Start dev server (Next.js Turbopack) |
| `pnpm build` / `pnpm start` | Build and run production server |
| `pnpm typecheck` | TypeScript strict check |
| `pnpm lint` | ESLint across `src/` |
| `pnpm test` | Run Vitest suite (unit, route, component & PGlite DB tests) |
| `pnpm test:db` | Run only database migration & RLS tests |
| `pnpm db:types` / `pnpm db:types:check` | Regenerate or verify Supabase generated types |
| `pnpm db:push` | Push migrations to linked Supabase project |
| `pnpm local:import:dry` / `pnpm local:import` | Validate or import `.local-data` into PGlite |
| `pnpm check` | Full CI check (`typecheck`, `lint`, `db:types:check`, `test`, `build`) |
| `pnpm verify:agent` | Compact agent-friendly runner (full logs in `.agent-logs/`) |
| `pnpm verify:fast` | Quick `typecheck` + `lint` + `db:types:check` |
| `pnpm verify:json` | Machine-readable JSON summary |
| `pnpm agent:map` | Compact repository route & module export map (`--module <name>`) |

GitHub Actions runs `pnpm check` on every push and pull request ([`ci.yml`](./.github/workflows/ci.yml)). Shell wrappers live at `scripts/verify.ps1` and `scripts/verify.sh`.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Framework & UI** | Next.js 16 (App Router, `proxy.ts`) · React 19 · Tailwind CSS 4 · `react-markdown` + `remark-gfm` |
| **Language** | TypeScript 5 (strict) |
| **Database & Auth** | Supabase (Postgres, RLS, pgvector, Storage, Auth) · PGlite (local SQL dev) |
| **AI Providers** | OpenAI SDK · Anthropic · Google Gemini · Ollama |
| **Testing & Tooling** | Vitest · React Testing Library · Playwright · ESLint · pnpm 11 · GitHub Actions |

<details>
<summary><strong>Project structure</strong></summary>

```text
src/
├── app/                      # App Router pages & API route handlers
│   ├── api/                  # auth, chat, conversations, documents, account, worker, health
│   ├── account/              # Profile & preferences
│   ├── knowledge/            # Knowledge Base UI
│   ├── models/               # Model selection UI
│   ├── settings/             # Chat & retrieval settings
│   └── usage/                # Usage & cost estimates
├── modules/                  # Domain modules (business logic & data seams)
│   ├── account/              # Preferences, catalogue, routing, providers, usage
│   ├── auth/                 # Supabase & local scrypt auth
│   ├── chat/                 # Services, schemas, outbox, streaming UI
│   ├── rag/                  # Upload, chunking, ingestion, retrieval, Batch API, Storage
│   └── shared/               # Errors, API responses, guards, integrations
└── proxy.ts                  # Supabase session refresh

supabase/
├── migrations/               # Shared Postgres migrations (0001–0013)
└── schedules/                # pg_cron/pg_net ingestion worker schedule

db/local-migrations/          # Local-only embedded PostgreSQL migrations
scripts/agent/                # Compact verification runner & repo map generator
tests/                        # Unit, route, component & PGlite DB tests
e2e/                          # Playwright end-to-end specs
audits/                       # Historical production-readiness audit reports
```

</details>

---

## Security & Operational Limits

- **Owner isolation:** RLS scopes profiles, documents, versions, chunks, jobs, conversations, and messages to `auth.uid()`. Storage paths follow `{ownerId}/{documentId}/{versionId}`.
- **Server-only secrets & credentials:** Local passwords use salted `scrypt` hashes; session tokens are stored SHA-256 hashed; worker auth uses constant-time `timingSafeEqual`.
- **Safe uploads:** Dotless extensions and spoofed PDFs without the `%PDF-` header are rejected before parsing.
- **No-store responses:** Local auth endpoints return `Cache-Control: private, no-store` on both success and error responses.

| Limit | Value |
| :--- | :--- |
| Upload size | 4 MB per file |
| PDF pages | 200 per file |
| Extracted text | 250,000 characters per file |
| Chat rate limit | 20 requests / account / minute (Postgres) |
| Upload rate limit | 5 uploads / account / hour (Postgres) |
| Worker budget | 1 job per run · 60s timeout · 15s lease renewal |

---

## Known Limitations

- Local auth, JSON storage, and PGlite are **development-only** and do not provide RAG, indexing, or citations.
- RAG embeddings are fixed to `text-embedding-3-small` for vector compatibility; scanned PDFs require OCR before upload.
- Changing chunk size applies only to new uploads; existing documents are not automatically re-chunked.
- RLS tests run against in-process PGlite — verify against a staging Supabase project before production.
- Account deletion/export, external metrics/tracing, and an in-app migration runner are not yet implemented.

---

## Further Reading

- [`PROJECT_CONTEXT.md`](./PROJECT_CONTEXT.md) — architecture handoff and open issue register
- [`scripts/agent/README.md`](./scripts/agent/README.md) — verification runner options and `summary.json` schema
- [`audits/phase-1-audit-2026-11-24.md`](./audits/phase-1-audit-2026-11-24.md) — security, ingestion, and ops audit
- [`audits/phase-2-audit-2026-11-24.md`](./audits/phase-2-audit-2026-11-24.md) — performance, testing, and accessibility audit
- [`audits/production-readiness-2027-2026-11-27.md`](./audits/production-readiness-2027-2026-11-27.md) — readiness scorecard and gap register
