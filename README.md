# Single-Vendor E-commerce | Codex Requirements Package

The partial M0 scaffold is in `src/`. See [local setup](docs/LOCAL_SETUP.md) and [verification status](docs/PROGRESS.md) before running it.

**Purpose:** Professional, implementation-ready requirements and mandatory Codex development instructions for a scalable, fast, secure single-vendor E-commerce platform built in Next.js + Supabase. **This package contains specifications, not a completed store or tested application.**

## Start here in VS Code
1. Extract this folder inside your new project workspace (or use it as the new project folder).
2. Open the **root directory containing `AGENTS.md`** in VS Code; keep `AGENTS.md` at repository root so Codex can read it.
3. Open Codex chat and paste the full text of `docs/CODEX_START_PROMPT.txt`.
4. Let Codex inspect the folder, implement **M0 only**, run its quality checks and update `docs/PROGRESS.md`.
5. Review the milestone report, then ask Codex to proceed to M1, M2, etc. Never skip transactional concurrency and RLS testing.
6. Configure real Supabase/local project credentials only in ignored `.env.local`, not in repository or chat screenshots. Approve any real production deployment separately.

## Main files
| File | Purpose |
| --- | --- |
| `SRS.md` | Complete 17-section software requirements specification, functional IDs, NFRs, acceptance gates |
| `SRS.docx` | Formal readable Word version of the SRS |
| `AGENTS.md` | Codex persistent repository behavior and mandatory engineering rules |
| `docs/CODEX_START_PROMPT.txt` | Copy/paste first prompt for Codex |
| `docs/ARCHITECTURE.md` | Architecture, recommended workers/microservices and service extraction criteria |
| `docs/MICROSERVICES_PERFORMANCE.md` | Recommended microservices, caching, search, workers and extraction criteria |
| `docs/DATABASE_DESIGN.md` | Supabase tables, RLS, checkout transaction, inventory and audit invariants |
| `docs/IMPLEMENTATION_PLAN.md` | Ordered milestones M0-M8 and completion criteria |
| `docs/TEST_PLAN.md` | Positive/negative/concurrency/E2E/restore test plan |
| `docs/DECISIONS.md` | Confirmed decisions, assumptions and ADRs |
| `docs/PROGRESS.md` | Live implementation log for Codex to update |
| `.env.example` | Placeholder environment variable map; **no secrets** |

## Architectural headline
Next.js modular monolith + Supabase PostgreSQL/Auth/Storage + transactional outbox + Supabase Queues/pgmq workers. Keep checkout/inventory together transactionally. Extract search, notifications, courier and analytics services only when performance/operational requirements justify their cost and complexity.

## Initial business rules
- **Single vendor** and centralized admin.
- **COD only** for first release; gateway optional in future, not implemented in P0.
- Currency PKR and timezone Asia/Karachi (configurable).
- P0 critical shopping, inventory, admin and secure checkout; P1 and P2 phased enhancements.

## References
See SRS section 17 and `docs/ARCHITECTURE.md` for official Next.js/Supabase/OWASP/WCAG sources. Check the latest official documentation and compatibility at implementation time.
# onlinestore
