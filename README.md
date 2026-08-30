# CRM Lite

A small lead/deal pipeline CRM: NestJS + MongoDB (Mongoose) on the backend, React (Vite) on the frontend.

## Why the stage transition is the interesting part

The one piece of business logic in this app that actually matters is
`DealsService.transitionStage()` (`backend/src/deals/deals.service.ts`). A deal
moves through a fixed pipeline:

```
new -> contacted -> qualified -> won
                             \-> lost   (a deal can be lost from new/contacted/qualified)
```

`won` and `lost` are terminal - nothing can move a deal out of them. And you
can't skip stages: `new -> won` directly is illegal even though both are
valid stages in isolation.

Two things had to be true for this to be worth calling "atomic", not just a
`stage` field with an `if` statement in front of it:

**1. The stage change and the audit trail write can't drift apart.**
Every successful transition has to append `{ fromStage, toStage, changedBy,
changedAt }` to the deal's `stageHistory` array *in the same write* as the
stage change. If you did this as two separate operations - `deal.stage =
newStage; await deal.save(); deal.stageHistory.push(entry); await
deal.save();` - a crash or a concurrent write between those two calls could
leave a deal's `stage` field and its `stageHistory` disagreeing about what
happened. So it's one MongoDB call:

```js
this.dealModel.findOneAndUpdate(
  { _id: dealId, stage: fromStage },
  {
    $set: { stage: newStage },
    $push: { stageHistory: { fromStage, toStage, changedBy, changedAt: new Date() } },
  },
  { new: true },
);
```

**2. Two people racing to move the same deal in different directions must
not both win.** Imagine a deal sitting at `contacted`. A sales rep clicks
"mark qualified" at the same instant a manager clicks "mark lost" on a
stale page. Whichever request's read-then-write logic runs last would
normally clobber the other's change - the deal could even end up
`stage: 'lost'` while its own `stageHistory` says the most recent entry is
`-> qualified`, which is a corrupted, undebuggable state.

The fix is the same "guarded update, check what actually matched" pattern
used by `quickcart-nextjs`'s `checkout()` for the last-unit-of-stock race:
the `findOneAndUpdate` filter above doesn't just match `{ _id: dealId }` -
it matches `{ _id: dealId, stage: fromStage }`, i.e. "only apply this write
if the deal is *still* in the stage I read it from." MongoDB serializes
writes to a single document, so of two concurrent conditional updates
targeting the same deal, at most one can find a document matching
`stage: fromStage` - by the time the second one's write reaches the
document, the first has already moved `stage` away from `fromStage`, so the
filter no longer matches and Mongoose's `findOneAndUpdate` returns `null`
(zero documents matched). That's surfaced as a typed
`StageTransitionConflictError` (HTTP 409) - a clear, explicit "you lost the
race, reload and try again," never a silent overwrite.

Illegal transitions (skipping stages, moving out of `won`/`lost`) are
caught *before* that write, by a small explicit state machine
(`backend/src/deals/deals.state-machine.ts`), and throw a separate typed
`InvalidStageTransitionError` (also HTTP 409) - the deal is left completely
untouched, not partially updated.

This is exercised directly in
`backend/test/deals.transition.spec.ts`, including a test that fires two
concurrent `transitionStage()` calls at the same deal with two different
target stages and asserts: exactly one resolves, the loser gets
`StageTransitionConflictError`, and the deal ends up in a single
consistent stage with exactly one new history entry (not two, not zero).

## Architecture

```
crm-nestjs/
  backend/    NestJS REST API (Mongoose/MongoDB, JWT auth, RBAC)
  frontend/   React + Vite SPA (login/register, pipeline dashboard)
```

### Backend

- **Auth**: JWT-based (`/api/auth/register`, `/api/auth/login`), passwords
  hashed with bcrypt. Two roles: `admin` and `sales_rep`.
- **RBAC**: a `sales_rep` can only see/edit contacts and deals they own
  (`ownerId` on both models); an `admin` sees everything. Enforced in
  `ContactsService`/`DealsService` via a `findOneScoped()` helper that
  throws 403 on cross-owner access, and via a per-request `ownerId` filter
  on list endpoints.
- **Models**: `User`, `Contact` (name/email/phone/company), `Deal`
  (title/contactId/ownerId/valueCents/stage/stageHistory[]).
- **Dashboard**: `GET /api/dashboard/summary` runs a Mongo aggregation
  grouping the caller's deals by stage, returning per-stage counts/value
  totals plus an open-pipeline and won total - this is what the frontend
  dashboard renders directly.

### MongoDB: no local mongod install required

There's no MongoDB server installed on the dev machine this was built on.
Instead of asking for a manual MongoDB Community Server install, this
project uses **`mongodb-memory-server`**, which downloads a real `mongod`
binary on first run and boots an actual (not mocked) MongoDB process
in-process:

- **Dev** (`backend/src/database/database.module.ts`): if the `MONGO_URI`
  env var is not set, the app itself boots an in-process
  `mongodb-memory-server` instance and connects Mongoose to it - so
  `npm run start:dev` just works with zero setup. Set `MONGO_URI` to point
  at a real deployment (Atlas, a Docker container, etc) for anything that
  needs to persist across restarts.
- **Tests** (`backend/test/test-db.ts`): every test file boots its own
  `mongodb-memory-server` instance in `beforeAll`, connects Mongoose to it,
  runs real queries against it, and tears it down in `afterAll`. Same
  "test against real infra, not mocks" principle used for Postgres in
  `quickcart-nextjs`.

### Frontend

Plain React + Vite, no UI framework. Login/register pages, and a single
dashboard page showing deals grouped into columns by stage, a pipeline
value summary, forms to create a contact/deal, and per-deal buttons that
call `POST /api/deals/:id/transition` (only offering the transitions that
are legal from that deal's current stage, mirroring the backend's state
machine - though the backend re-validates regardless, since the frontend
check is just a UX nicety, not the source of truth).

## Running locally

```bash
# Backend
cd backend
npm install
cp .env.example .env   # optional - leave MONGO_URI blank to use mongodb-memory-server
npm run start:dev      # http://localhost:3000/api

# Frontend (separate terminal)
cd frontend
npm install
npm run dev             # http://localhost:5173, proxies /api to :3000
```

## Running the tests

```bash
cd backend
npm test
```

This runs against real `mongodb-memory-server` instances (no mocking of the
database layer), including the concurrency test described above.
