# PulseBoard Foundation Implementation Plan

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task.

**Goal:** Add a locally testable monolith foundation without breaking the existing MVP.

**Architecture:** Keep the existing Vite frontend working while introducing an `apps/api` Fastify service, shared contracts, and a testable health endpoint. The first slice has no database or external provider; it establishes boundaries and verification before persistence and authentication.

**Tech Stack:** TypeScript, React/Vite, Node.js, Fastify, Vitest, TypeScript project references.

---

### Task 1: Add the API workspace and health endpoint

**Objective:** Create a Fastify API in `apps/api` with `/health/live` and `/health/ready`, strict configuration, and a testable app factory.

**Files:**

Create: `apps/api/src/app.ts`
Create: `apps/api/src/server.ts`
Create: `apps/api/src/config.ts`
Create: `apps/api/src/app.test.ts`
Create: `apps/api/tsconfig.json`
Modify: `package.json`
Modify: `tsconfig.json`

**Requirements:**

1. Export an app factory from `apps/api/src/app.ts` so tests do not bind a port.
2. `GET /health/live` returns HTTP 200 and `{ "status": "ok" }`.
3. `GET /health/ready` returns HTTP 200 and `{ "status": "ready" }` for this local foundation.
4. `server.ts` binds to `HOST` and `PORT` environment variables with loopback defaults.
5. Do not log secrets or environment values.
6. Keep the existing root Vite scripts working.
7. Add scripts for `api:dev`, `api:test`, and `api:typecheck`.
8. Add only the required dependencies and keep the lockfile synchronized.

**TDD:** Write the health endpoint tests first, run them failing, implement, then run tests and typecheck.

**Verification:**

```text
npm run api:test
npm run api:typecheck
npm run build
```

Expected: all tests pass, API typecheck passes, existing frontend build passes.

### Task 2: Add shared API error and contract primitives

**Objective:** Create stable shared response types without introducing business persistence.

**Files:**

Create: `packages/contracts/src/health.ts`
Create: `packages/contracts/src/errors.ts`
Create: `packages/contracts/tsconfig.json`
Modify: `apps/api/src/app.ts`

**Requirements:**

1. Keep response shapes stable and serializable.
2. Do not duplicate domain models in the frontend.
3. Test the error envelope and health response shape.

**Verification:**

```text
npm run api:test
npm run api:typecheck
npm run build
```

### Task 3: Add local environment documentation

**Objective:** Document safe local startup without secrets or external services.

**Files:**

Create: `.env.example`
Create: `apps/api/README.md`
Modify: `README.md` if present

**Requirements:**

1. Document loopback-only defaults.
2. Document that database and authentication are not yet enabled in this slice.
3. Never include a real token or password.

**Verification:**

Read the documentation and run the commands exactly as written.

### Task 5: Harden the initial PostgreSQL migration

**Objective:** Ensure workspace-scoped actors are members and make identity and invitation invariants database-enforced before adding API writes.

**Requirements:**

1. Target PostgreSQL 13+ with `pgcrypto` enabled for `gen_random_uuid()`.
2. Use composite foreign keys to `memberships (workspace_id, user_id)` for workspace-scoped actors; the API must still require `status = 'active'`.
3. Enforce local password and OIDC subject invariants, case-insensitive email uniqueness, and invitation timestamp bounds.
4. Invitation acceptance must use an atomic transaction with `accepted_at IS NULL AND expires_at > now()`; the migration alone does not prevent reuse.
5. Retain revoked vote rows; the API must not delete vote history.
6. Keep pg-mem tests as a fast approximation and run a real PostgreSQL smoke test before staging.

**Verification:**

```text
npx vitest run packages/db/src/migrations.test.ts
npm run api:test
npm run build
npm audit --audit-level=high
```

No external PostgreSQL server is available in the local environment, so the real-database smoke test remains a staging prerequisite.

### Foundation review

**Objective:** Verify the implementation against this plan and check regressions.

**Checks:**

1. Existing frontend still builds.
2. API tests and typecheck pass.
3. No secrets or external URLs were added.
4. No existing localStorage data path was removed.
5. The API binds only to loopback by default.
6. Files follow the planned boundaries.
