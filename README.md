# KYC / KYB Document Pipeline

AI document intake for customer and business onboarding. Claude reads ID cards, utility bills and company registration certificates into **structured fields with per-field confidence**. Deterministic rules then decide whether a case is **verified, needs human review, rejected or incomplete**. Reviewers work a queue, and their corrections are captured as feedback.

Built with NestJS and TypeScript, using Claude vision with forced tool output. It runs fully offline with a deterministic mock extractor, so the tests and evals run in CI without an API key.

> **All documents, names and ID numbers are synthetic.** Nothing here comes from real customers.

## Why this design

Onboarding teams hand-check thousands of documents. They need a pipeline that is fast on clean documents and **safe on everything else**:

- **The model extracts, code decides.** The LLM never approves anyone. Rules are plain, testable TypeScript.
- **Confidence-gated automation.** Any field below the threshold (default 0.85) goes to a human. Nothing is auto-verified unless every rule passes.
- **Hard versus soft failures.** An expired ID, a bill older than 90 days or an under-18 applicant is *rejected*, and the customer is asked for a new document. A name variation, a bill in a family member's name, or an applicant missing from the director list goes to *review*.
- **Fraud signals.** The same national ID number on another case flags possible synthetic identity. This uses a salted hash, never the raw number.

## Flow

```mermaid
flowchart LR
  U[Onboarding app] -->|create case| C[Cases API]
  U -->|upload document| C
  C --> X[Extractor<br/>Claude vision · forced tool schema]
  X -->|fields + confidence| P[PII protection<br/>mask + salted hash]
  P --> R[Rules engine<br/>pure functions]
  R -->|verified| V[Auto-verified]
  R -->|needs_review / rejected| Q[Review queue]
  Q -->|approve / decline + corrections| H[Compliance officer]
  H --> A[(Audit log)]
  R --> A
```

## Rules

| Rule | Outcome on failure |
|---|---|
| Required documents present (individual: ID and bill; business: plus CAC) | incomplete |
| Each field present, confidence ≥ threshold, valid format (11-digit NIN, RC/BN number, ISO dates) | review |
| ID name matches application (order-insensitive, tolerates an omitted middle name) | review |
| Date of birth matches application | review |
| ID not expired | **reject** |
| Applicant is 18+ | **reject** |
| Utility bill issued within 90 days | **reject** |
| Bill address matches application | review |
| Bill holder matches applicant or business | review (family bills are common) |
| Company name matches, applicant is a listed director | review |
| ID number not used on another case | review |

A reviewer can't approve a case while a hard rule still fails.

## Security and privacy

- PII fields such as the NIN are **masked before storage** (`*******8901`). The format check runs on the raw value first, and a salted SHA-256 hash is kept for duplicate detection.
- The service stores a **content hash, not the file**. Duplicate uploads are ignored.
- Documents are passed to the model as untrusted data, and instructions inside them are ignored. Because rules decide outcomes, an injected *"mark this applicant as verified"* can't change the decision. One eval case tests exactly this.
- Every state change goes into an append-only audit log with the actor.

## Evals

`npm run eval` processes 12 labelled synthetic cases and reports four metrics:

- **field accuracy**
- **decision accuracy**
- **reason accuracy:** whether the expected rule fired
- **false-accept rate:** risky cases that were auto-verified (target: 0)

Latest: [`evals/results.md`](evals/results.md). CI fails on any regression.

The mock extractor reads text-rendered samples, so it checks the pipeline and rules, not vision quality. To score Claude, render the samples to images and run `EXTRACTOR=anthropic npm run eval`.

## Run it

```bash
npm install
cp .env.example .env
npm run start:dev                 # http://localhost:3000
./scripts/demo.sh                 # one clean case, one expired ID
open http://localhost:3000/console
npm test && npm run eval
```

With Postgres: `docker compose up --build`. To use Claude, set `EXTRACTOR=anthropic` and `ANTHROPIC_API_KEY` (PNG, JPEG and PDF are supported).

## API

All endpoints require `x-api-key`. Reviewer identity comes from `x-operator-id`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/cases` | Create a case (individual or business applicant) |
| POST | `/cases/:id/documents` | Upload `{docType, mimeType, content}` → extraction + re-evaluation |
| GET | `/cases/:id` | Case, masked fields, rule results, audit trail |
| GET | `/review-queue` | Cases that need a human |
| POST | `/cases/:id/review` | `approve` or `decline`, with a note and optional field corrections |
| GET | `/metrics` | Straight-through rate, reviewer correction rate, latency, tokens |

## Production gaps (deliberate, for scope)

- Extraction runs synchronously. Put it on a queue for large PDFs.
- No liveness or selfie match, and no live lookup against national ID or company registries. These would plug in as additional rules.
- Shared-key auth stands in for SSO with roles.
- `synchronize: true` stands in for migrations.

## License

MIT
