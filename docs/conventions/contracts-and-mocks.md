# Contracts, zod and the in-app mock API

Course SCORM lessons optionally send `scormCompletionRule: "completed_or_passed" | "passed"` in the
existing course/draft tree payload. The response preserves it per lesson/revision. Omission retains the
legacy completed-or-passed policy. The backend alone applies this status requirement; raw score is never
used by the FE to award completion. A passed-only lesson whose SCO ended as completed/browsed may restart,
as may a failed registration; preview and passed registrations cannot reset. Deploy backend upgrade
`2026-11-14-scorm-completion-rule.sql` before enabling the matching FE. Existing completions are preserved.

The shell bell counts pending reminders from the actual learner feed plus new instructor feedback,
including in development. It no longer uses the mock `navCounts.notifications`. Read/delete actions
invalidate both the list and count; read/cancelled rows do not light the bell. The inbox still shows up to
20 recent items, unread first, and keeps read rows visible.

Usage help is local to each account/browser. The first-use introduction is at most three steps; the
visible header help opens a short guide for the current screen without leaving it. The account menu
opens the complete role guide and its automatic-introduction switch. Viewing page help does not mark
the complete guide finished or change permissions. Catalogue filters use a drawer below 720px and retain
their server query/URL; removing a field also clears its dependent programme/module choices.

The learner catalogue has three explicit scopes: all (catalog endpoint), mine (myCourses endpoint,
including self-enrolment) and assigned (myCourses with assigned=true). Dashboard “Xem tất cả” keeps
the selected status or mandatory requirement. Both catalogue queries support withoutModule=true.
Deploy the matching backend for myCourses withoutModule and lastAccessAt NULLS LAST before pagination.
Reminder responses add nullable courseId/courseTitle/enrollmentId/courseAvailable. Never infer these IDs
from the current course list. An unavailable reminder has no course link; an older backend without
context falls back to the progress list. These changes need no SQL migration.
Results-report KPI/charts use the shared scope; userId/status/passed apply only to table and CSV.
The UI identifies both scopes; it must not calculate a global total by filtering a single page.
The course-editor SCORM library fetches every backend page (size 100) before exposing its searchable
dropdown. It preserves existing manage/owner scope, does not add query calls while typing, and exposes
retry only after a loading error. UI pagination is intentionally absent.

The training catalogue field form manages business modules inline. Field POST/PUT optionally sends
`modules[]` as explicit operations (`id` + `expectedVersion` for existing rows, `deleted:true` to delete).
The matching backend saves field and modules atomically; omission never implicitly deletes modules.
Used modules cannot be deleted. Deploy the matching backend before using the aggregate field save;
older backends can ignore an unknown `modules` property. No SQL migration is required.
The tree is ordered by creation time ascending at the backend. Learner catalogue lists, and mandatory/
assigned my-course lists, prioritize unfinished courses in SQL before pagination, using completion status
rather than the content percentage. Assessment previous/next buttons select adjacent dropdown courses;
the dropdown loads every filtered course page and keeps program/search filters stable.

SCORM lecture endpoints live in `lib/scorm/scorm.endpoints.ts` and are real backend contracts.
Learners with `lessonStatus: "failed"` can confirm **Học lại**. Launch sends `restart:true` with
the same enrollment/lesson context. The backend atomically clears the failed attempt's score, answers,
bookmark and time, audits its previous result, and replaces its capability; retakes have no quota.
Normal launch/resume omits restart or sends false. Preview reset requests are rejected. Nonfailed
registrations may reset only for a passed-only course lesson whose status is completed/browsed.
Deploy the matching backend before enabling this flow; no new database migration is required.
`/admin/lessons` imports a ZIP to a draft package and previews it; `/scorm` lists published lectures
available to the learner; `/scorm/:id` remains for standalone launches and library previews. Course
lessons embed the player inside `/lesson/:courseId/:lessonId`, preserving the course tree and navigation.
Course SCORM launches carry enrollmentId and lessonId; standalone and preview results never complete course lessons. `lessonLocation` is an opaque
SCO bookmark, never a locally calculated page or percentage. Score/status come from the authenticated
progress endpoint; iframe messages only trigger a refresh after checking exact source and origin.
Executable packages must use the backend's separate SCORM player origin; embedding on the LMS origin
is refused. Deploy the SCORM SQL upgrade and configure both origins before using this feature.

The course editor authors its final exam inline through
`assessmentV1Endpoints.saveCourseExam` (`POST /api/v1/course-exams`). A new course sends
`{ course, quiz, pool }`; an existing draft sends `{ courseId, revisionId, draft, quiz, pool }`
and, when editing an exam, `quizId` plus `expectedQuizVersion`. `draft.expectedVersion`
protects the revision. `quiz.courseId` can be omitted: the server supplies the saved course ID.
`pool.items` contains the selected program-bank `questionId`, `sortNo` and optional `points` overrides.
The real backend atomically saves the course/draft, exam configuration, selected pool and
`finalQuizId`, returning the existing `CourseDetail` envelope. Failed scope, version or question
validation rolls everything back. Deploy that backend endpoint together with this FE change;
this addition needs no SQL migration. The dev mock checkpoints both in-memory stores to model
rollback. Publishing the course publishes its saved DRAFT final exam without replacing its pool.

Question Excel import on `/admin/questions` uses the program selected outside the drawer.
`programAssessmentEndpoints.importQuestions` calls the existing multipart endpoint
`POST /api/v1/questions/import?programId&dryRun&overwrite`, part `file`, without `courseId`.
The course editor uses the same shared drawer through `QUESTION_IMPORT_HOST`; it additionally sends
its fixed `courseId` as authorization context, while questions remain in the program bank. The bank page
does not require a course or fetch a course picker. The legacy course endpoint contract remains separate.
Download the actual workbook through
`GET /api/v1/questions/import-template`; the same verified workbook is bundled with the dev mock.
The drawer checks the file first and enables import only for the checked file/program/overwrite
settings. Any changed input invalidates the check. Server errors such as `Questions[3].dap_an_dung`
are shown as row/column messages in the drawer. The mock still simulates three fixed imported rows
and does not parse Excel contents; real workbook parsing/atomicity is verified in `QuestionTransferApiIT`.

Course drafts send nullable `finalQuizId`; the backend validates a final exam of that same course and stores it
per revision. `CourseDetail.finalQuizId` and `completionRule.finalQuizId` reflect that saved selection. The learner
page explains required quizzes and renders server progress; it never awards completion locally. Only passing
required quiz lessons and the selected final exam, together with required content, can complete the enrollment.
The backend upgrade `2026-11-05-required-final-quiz.sql` must precede deployment of this contract.

Learning completion also requires `2026-11-06-learning-completion.sql`. Enrollment/card `progressPercent`
now averages required lessons only; a separate final exam does not enter that denominator.
Enrollment details include `completion`, evaluated for the exact enrollment/revision: required-lesson counts,
`lessonsSatisfied`, `finalQuizId`, `finalExamStatus` and `allSatisfied`. The course page renders this result;
100% learning progress can coexist with an incomplete course. The field is optional during rollout and in
legacy captures; absence displays unavailable evaluation, never a locally inferred pass. Historical
`completed` enrollments remain recognized even if a later regrade changes the current evaluation.

One chain keeps types, runtime validation and the dev mock in sync:

```text
@lms/contracts (zod schemas + endpoint registry)
   ├─► apps/lms EndpointClient   sends each call as its endpoint says, parses the response with its schema
   └─► @lms/mocks fixtures ─► in-app mock API (development only, answers the tagged request)
```

Zod is the single source of truth. TypeScript types come from `z.infer`, never
written twice.

## Schemas (`libs/contracts`)

- One folder per domain, mirroring the mockup's `core/types.js`:
  `libs/contracts/src/lib/<domain>/<domain>.schema.ts` and `<domain>.endpoints.ts`.
- Naming: schema `CourseSchema`, type `export type Course = z.infer<typeof CourseSchema>`.
  Commands and queries: `SaveCourseCommandSchema` / `SaveCourseCommand`,
  `CourseListQuerySchema` / `CourseListQuery`.
- Unions are `z.enum([...])` (`AccountStatusSchema = z.enum(['active', 'suspended', 'locked', 'inactive'])`);
  no TypeScript enums. Display labels (`'Đang hoạt động'`) live in the app, not in contracts. Roles are data, not an enum: their names come from the server.
- Dates cross the wire as ISO strings (`z.iso.datetime()`) and are formatted by a pipe.
- `z.unknown()` and narrowing instead of `z.any()`. No `.passthrough()`.
- **One schema per audience** when the server hides fields: the learner's
  `QuizQuestionSchema` has no `correct` field; the author's `QuestionSchema`
  does. Answer keys never appear in a learner payload, fixture or example.
- Contract schemas carry no UI copy. Forms add Vietnamese messages on top (below).
- Verify the installed zod major before writing: the v4 API (`z.iso.*`,
  `{ error }` params, `.meta()`) differs from v3.

## Endpoint registry

Each domain declares its endpoints once; `EndpointClient` reads the same object.

```ts
export const courseEndpoints = {
  /** Course detail with chapters and lessons. */
  getCourse: defineEndpoint({
    method: 'get',
    path: '/api/courses/{courseId}',
    params: z.object({ courseId: z.string() }),
    response: CourseDetailSchema,
  }),
} as const;
```

- Endpoint keys keep the mockup's `api/*.js` function names (`dashboard`,
  `submitAttempt`, `saveProgress`); each `*.endpoints.ts` header names the
  mockup file, so every Angular call traces back to the function that specifies
  it. What an endpoint does goes in a `/** */` comment on its key.
- `defineEndpoint`, `toUrl(endpoint, params)` and the response envelope
  (`EnvelopeSchema`, `UNAUTHENTICATED_CODE`, `MESSAGE_CODE_KIND`) live in
  `libs/contracts/src/lib/http/`.
- `defineEndpoint` accepts `params`, `query` and `body` as optional; `toUrl`
  requires the params argument only when the endpoint declares `params`, and
  throws on a missing path segment.
- An endpoint does not list its error statuses: a backend may answer any status
  from any endpoint, and `toAppError` maps by status or by the envelope's `messageCode`.
- Two optional fields choose the transport; both default to `'json'`:
  - `encoding: 'multipart'` sends the body as `FormData`. File fields use
    `z.file()`.
  - `encoding: 'binary'` sends the body, one `Blob` (`body: z.instanceof(Blob)`), as
    `application/octet-stream`, not parsed: a part of a chunked upload.
  - `responseType: 'blob'` receives a file. The response schema must be
    `z.instanceof(Blob)`; the types reject any other schema.
  - `responseType: 'ndjson'` streams newline-delimited JSON events; `response` describes one event
    and the endpoint is read with `EndpointClient.stream` (below), which `call` rejects at type
    level.
- An optional `headers` schema (`z.object({ 'X-Part-SHA256': z.string() })`) names request headers the
  caller must send; an endpoint without it takes none.

## Calling endpoints (in the app)

Stores call `EndpointClient.call(endpoint, input)` (`core/http/endpoint-client.ts`);
angular.md §5.1 shows the usage. There is no API service per domain.

- **Types.** `input` has `params`, `query`, `body` and `headers`, each required exactly
  when the endpoint declares it and forbidden otherwise (an endpoint with none
  takes no second argument). Types come from `z.input` of each schema; the
  result is `z.output` of the response schema.
- **Verb and URL** come from the registry only.
- **Query** is not parsed. `null` and `undefined` are skipped, an array repeats
  the key (`?tag=a&tag=b`), any other value goes through `String(v)`.
- **Body, JSON** is sent exactly as passed, not parsed, so a schema transform
  never rewrites a payload.
- **Body, multipart** must be flat: each value is `string | number | boolean |
File | Blob` or an array of those. Arrays repeat the key, numbers and booleans
  become strings, `null`/`undefined` are skipped, and a nested object throws an
  `Error` (a client bug). The client never sets `Content-Type` for multipart.
- **Body, binary** must be a `Blob` (anything else throws an `Error`, a client bug). The client sends
  it untouched with `Content-Type: application/octet-stream`.
- **Headers** are sent as given (`String(value)`, `null` and `undefined` skipped), not parsed. Passing
  `headers` to an endpoint that declares none, or leaving them out of one that declares them, throws
  an `Error` at the call (a client bug); the types reject both first.
- **Response.** Every response, a blob included, is parsed with the endpoint's
  schema. A mismatch creates a `ContractError` with the zod issues, passes it to
  the global `ErrorHandler` (`core/errors/app-error-handler.ts`,
  `provideAppErrorHandler()`) so the console shows which field was wrong, then
  rethrows it; `toAppError` still turns it into the usual Vietnamese message.
- **Envelope.** See "Response envelope" below: `envelopeInterceptor` unwraps it before the
  parse above, so a schema describes the payload only.
- **Tag.** Every request carries its endpoint object in the `ENDPOINT`
  `HttpContextToken` (exported by the client). `envelopeInterceptor`, `sessionExpiryInterceptor`, `bearerInterceptor` and the dev mock read it.
- **Streams.** `EndpointClient.stream(endpoint, input)` returns an `Observable` of the events of an
  `ndjson` endpoint. It sends `Accept: application/x-ndjson, application/json` with
  `reportProgress`, reads `DownloadProgress.partialText` as it grows, parses each complete line
  with the endpoint's schema (a mismatch is a `ContractError`, as for `call`) and emits it; the
  final response flushes a last line without `\n`. Unsubscribing aborts the request. An
  `application/x-ndjson` answer passes through `envelopeInterceptor` untouched; a refusal before
  the first line is the usual JSON envelope (an `ApiError`).
- **Files.** A `blob` endpoint returns a `Blob`; the store names it and calls
  `FileSaver.save(blob, filename)` (`core/files/`) from a mutation's `onSuccess`.
  `Content-Disposition` is not read.
- `apps/lms/src/app/core/errors/app-error.ts` exports `toAppError(unknown): AppError`,
  the one place that maps `ApiError` (an `ERROR` envelope, whatever its HTTP status),
  `HttpErrorResponse` (no envelope in the body), `ContractError` and offline status 0 to `AppError`
  (`offline | unauthorized | forbidden | server | contract | unknown`;
  status 0 is `offline`, 401 `unauthorized`, 403 `forbidden`, any other HTTP status `unknown`
  with the default message).
  `AppError` is `{ kind, message, title?, messageCode?, httpStatus?, responseId? }`. From an
  `ApiError` the `message` and `title` are the backend's, verbatim (the Vietnamese default
  replaces only a missing `message`; a missing `title` stays absent), `messageCode`,
  `httpStatus` and `responseId` are kept, and the kind comes from one table: a code in
  `MESSAGE_CODE_KIND`, else the HTTP status (401 `unauthorized`, 403 `forbidden`), else `server`. A new kind is added only when a screen must behave differently for a
  backend code, together with that code's entry in the table.
  `serverData` and `serverMutation` expose their error as an `AppError`; components render it with retry.
  A `serverMutation` with `errors: 'toast'` appends "Mã tra cứu: <responseId>" to the toast of a
  system failure (HTTP 5xx).
- **Expired session.** `sessionExpiryInterceptor` (`core/http/`, first in the chain,
  all environments) treats a 401 (an `ApiError` with HTTP status 401, e.g. `CORE-UNAUTHENTICATED`, or a bare 401) from any endpoint except
  `authV1Endpoints.me`, `login` and `logout` as the session ending (those mean anonymous visitor,
  wrong credentials, or a token already revoked at logout). It matches by endpoint identity through the `ENDPOINT` context
  token, never by URL, and hands over to `SessionExpiry` (`core/session/`), which, only
  while someone is signed in, forgets the user, shows the expiry message once and
  navigates to `/login?next=<current url>`. The failing call still errors to its store
  (a `serverMutation` with `errors: 'toast'` adds its own toast). The dev toolbar's
  "session expired" uses `SessionExpiry` too. `core/routing/return-to.ts` builds
  (`returnToParams`) and reads (`readReturnTo`, rejects external or unsafe paths)
  `?next=`.
- **File endpoints and refusals:** a `blob` endpoint passes a file through, but
  `envelopeInterceptor` reads a body whose `Content-Type` is `application/json`
  as an envelope, on a 2xx or an HTTP error, so a refusal (for example the
  export's `LEARNING-EXPORT_TOO_LARGE`) is an `ApiError` with the server's
  message instead of a saved file. An HTTP error without an envelope still
  shows the default message for its kind.
- **Extension rule:** a new transport kind (another body encoding, streaming…)
  is a new optional field on `defineEndpoint` plus a branch in `EndpointClient`,
  never a new API service and never a direct `HttpClient` call in a store.

## Response envelope

The backend (`BaseResponse`) wraps every answer in the same envelope (`EnvelopeSchema` in
`libs/contracts/src/lib/http/envelope.ts`): `responseId`, `timestamp`, `status`
(`SUCCESS` | `ERROR`), `messageCode`, `messageTitle`, `message` and `data`. The payload of a
success is in `data` (HTTP 200, or 201 for a create); an endpoint's `response` schema describes
that payload, never the wrapper. Validation and business refusals are HTTP 200 with `status:
'ERROR'`; authentication (401), permission (403), protocol (400, 404, 405, 406, 415, 429) and
system (500) failures use their own HTTP status **and still carry the envelope in the body**. A
body `errors[]` (per-field details) is deliberately not read (decision D10): forms show only
their own validators' messages, and a backend refusal is a toast.

- **Success test.** `status === 'SUCCESS'` and nothing else (`CORE-SUCCESS` is the success code, but
  `messageCode` is not used to decide).
- **`envelopeInterceptor`** (`core/http/`, second in the chain, after `sessionExpiryInterceptor`
  and before the dev features and the mock) is the one place that knows the wrapper. It acts only
  on requests with an `ENDPOINT` tag and skips `blob` endpoints. `SUCCESS` continues with `data`;
  `ERROR` throws an `ApiError` (`messageCode`, `title`, `serverMessage`, `httpStatus`,
  `responseId`); the same happens for an envelope in the body of a 4xx/5xx
  `HttpErrorResponse`; a 2xx body that is not an envelope throws `ContractError` (and goes to
  `ErrorHandler`). A non-2xx without an envelope (offline, a gateway's error page) passes through
  as `HttpErrorResponse`.
- **`requestIdInterceptor`** sends `X-Request-Id` (a UUID, or random hex on a plain-HTTP page) on
  every `/api/` call; the backend returns it as `responseId`.
- **`toAppError`** reads an `ApiError`: a code in `MESSAGE_CODE_KIND` gives that kind
  (`CORE-UNAUTHENTICATED` is `unauthorized`, `CORE-ACCESS_DENIED` is `forbidden`), otherwise
  the HTTP status does (any 401 is `unauthorized`, any 403 `forbidden`), and any other
  failure is `server`. The session-expiry interceptor ends the session on `unauthorized`
  through this same function, so the two cannot disagree. The `AppError` keeps the
  backend's `title`, `message` (verbatim, the Vietnamese default only when it sent none) and
  `messageCode`. A wrong password is `IDENTITY-CREDENTIALS_INVALID` in a 401: an `unauthorized`
  error (the login endpoint is exempt from session expiry) whose message is the backend's "Tên đăng nhập hoặc mật khẩu không đúng.".
  Add a code to `MESSAGE_CODE_KIND` only when a screen must behave differently for it.
- **Display is not decided here.** No interceptor shows a toast: a `serverMutation` with
  `errors: 'toast'` shows `title` as the heading and `message` as the detail.
- **Paging and PATCH.** `PageSchema(item)` (`http/page.ts`) is the backend's `PageResponse`
  (`items`, 0-based `page`, `size` 1..100, `totalElements`, `totalPages`). `toPatch` (`http/patch.ts`) builds a PATCH body of the changed fields only: a field left out is
  kept by the server and `null` clears it.
- **Mock and specs.** The in-app mock answers `envelopeOk(fixture)`. A spec flushes
  `envelopeOk(data)`, or a refusal from `backendRefusal(key)` (`@lms/mocks`: the real HTTP status,
  code, title and message of every backend refusal) with that status, through
  `provideEnvelopeHttpClient()` (`core/http/http.testing.ts`), which installs the interceptor.

## Forms

- A form whose fields match a command schema validates with Signal Forms'
  Standard Schema support (zod implements Standard Schema). Check the
  `@angular/forms/signals` exports for the validator name first.
- The form schema lives beside the component in `<route>.form.ts`, derived from
  the contract (`SaveCourseCommandSchema.pick(...).extend(...)`) with Vietnamese
  messages, together with the pure `toXFormValue` / `toXCommand` adapters.
  Spec those adapters and the messages.

## Runtime config

Environment files are validated by `AppConfigSchema` at bootstrap. The API is
always called on the app's own origin: see `workspace.md` → Environments. Endpoint paths in the registry always start
with `/api/` and never contain a host.

## Fixtures (`libs/mocks`)

- Port `lms-mockup/src/data/seed.js` into typed fixtures:
  `libs/mocks/src/lib/<domain>/<domain>.fixtures.ts`. Keep the mockup's people,
  units, courses and the seven learner states, so the README's demo accounts
  still describe the data.
- The endpoints the backend lacks are declared `served: 'mock'` on their definition and
  answered by `FakeBackend` (`lib/backend/fake-backend.ts`) from these fixtures: role CRUD against
  seeded, stateful roles (a save or delete changes the next list), a user's courses, attempts and
  activity, the shell's nav counts. Their refusals are `ERROR` envelopes in HTTP 200 using the
  placeholder `MOCK_REFUSAL_CODE` (`lib/error-envelopes.ts`), which is mock-only and unconfirmed
  with the backend. Messages are the mockup's; titles are placeholders, and field hints the mockup
  sent as `details` are dropped (the forms validate shape themselves). Moving an endpoint to the
  backend is one edit: delete its `served: 'mock'`.
- `libs/mocks/src/fixtures.spec.ts` checks that `FakeBackend` answers every declared endpoint and
  that the mock-only reads parse with their schema. A fixture that drifts from the contract fails
  the test suite.
- Store and component specs import fixtures from `@lms/mocks` instead of
  inventing inline data.
- Responses the mockup computes on its fake server (dashboard aggregates, scores,
  progress %) become fixed fixtures of the computed result. Never reimplement
  that computation in the frontend: it is backend logic, and the mockup's
  `api/*.js` is its spec.

## In-app mock API (development only)

`npm start` runs the app against mocks inside the browser; no second process and no OpenAPI
document. Two switches in `AppConfig` choose, per endpoint, who answers:

- **`mockApi`: endpoints the backend lacks (`served: 'mock'`).** `mockApiInterceptor`
  (`core/dev/mock-api/`) reads the request's `ENDPOINT` tag and, for an endpoint declared
  `served: 'mock'` (`adminOrgEndpoints`: the role CRUD screen; `shellEndpoints.navCounts`), has `MockBackend` answer it. A
  store asks `EndpointClient.isServed(endpoint)` whether the build can answer an endpoint instead
  of reading `mockApi`, and a menu group lists the endpoints it `requires`: while one is not
  served the function is left out of the user's menus. These endpoints are not on the backend yet.
- **`mockBackend`: specs only.** No environment file sets it, so the running app sends every
  endpoint the backend has to the real backend. `MockBackend` (also the mock-only answerer) extends `FakeBackend`
  (`@lms/mocks/backend`), an in-memory, **stateful** copy of the backend seeded from its data
  (`seed.ts`: the 7 demo users, orgs, teams, roles, the 16 functions). It answers the v1 identity,
  organisation and auth endpoints with the real HTTP status and envelope, so a POST changes what
  the next GET returns, the caller's scope is enforced, and a refusal is an `ERROR` envelope
  (`backendRefusal(key)` in `backend-responses.ts`). A 4xx or 5xx is thrown as an
  `HttpErrorResponse`, which `envelopeInterceptor` turns into an `ApiError` as it does for the real
  backend. `postman.contract.spec.ts` replays the backend's Postman request bodies against it and
  parses every answer with the endpoint schema. Passwords are `SEED_PASSWORD`.
- An endpoint that neither answers goes on to the network, with one `console.warn` per endpoint.
- **Wiring, so mocks never ship:** only `environments/environment.ts` imports the mock module (and
  through it `@lms/mocks`); it exports `mockInterceptors`. The staging and production environment
  files export an empty list and import nothing from the mock, so their builds cannot contain it.
  `app.config.ts` registers, in order: `sessionExpiryInterceptor`, `envelopeInterceptor`,
  `bearerInterceptor`, `requestIdInterceptor`, the dev interceptors (offline simulation),
  `mockInterceptors` (only when `mockApi` is true). A narrow ESLint
  override lets only specs, `*.testing.ts`, `environment.ts` and `core/dev/mock-api/**` depend on
  `type:mocks`.
- **Specs** that need a working backend use `provideMockBackendHttp()` and
  `signInToMockBackend(username)` (`core/dev/mock-api/mock-backend.testing.ts`) and spy on
  `MockBackend.handle` to assert the request's `params`, `query` and `body`. The older specs flush
  `envelopeOk(data)` from `HttpTestingController` instead.
- `tools/check-production-bundle.mjs` looks for a fixture marker (`admin@demo.cb`): `npm run check`
  builds production and staging and fails if either contains it (staging is checked with
  `--fixtures-only`, since it keeps the dev toolbar on purpose). A development build fails the
  check.
- The running app always uses a real backend: the dev proxy (`apps/lms/proxy.conf.mjs`) sends `/api`
  to the shared one, or to a local one with `LMS_API_TARGET=http://localhost:8019 npm start`. Sign
  in with a real account; the toolbar has no demo-account list. The offline, session-expired and
  forbidden-URL simulations stay. The toolbar is not part of the production build.
- Mid-session 401: see "Expired session" under error handling.

## Identity and organisation contract decisions

- **Access starts with function code.** The backend function codes (`PROFILE`, `COURSE_LEARNING`,
  `USER_MANAGEMENT`, ...) are the menu keys everywhere: the route table (`core/routing/screens.ts`),
  the sidebar, the guards and the role form. `FunctionCodeSchema` is the supported vocabulary, including assistant and community functions. `Me.functionDetails` carries each
  function's name, route and `sortNo`; the sidebar lists them in `sortNo` order, and `homePath` is
  the first eligible function's route excluding `PROFILE`, else `/profile`. Secondary screens
  (catalog, leaderboard, flashcards, saved, certificates, instructor home/inbox, content catalog,
  import and admin home) reuse a function through `Screen.access` without adding a sidebar entry.
  `notifications` remains available to signed-in users; its learner reads are conditional.
  `canOpenFunction` also checks the explicit business-role requirements of the implemented Java
  APIs. It only narrows the functions `/me` supplied and is not a substitute for server authorization.
- **Grants** are `{ roleId, scope: GLOBAL | ORG | TEAM | OWN, orgId?, teamId? }`, with numeric ids.
  `userId` is the staff code, a string whose leading zeros matter. A user has many grants; the
  profile and the user page list all of them. Status is `active | inactive | locked`.
- **Who may do what is the server's call.** The app renders what the backend returns and shows a
  refusal as a toast (`title` as the heading, `message` as the detail); no form maps `errors[]` to a
  field, so the form validators must match the backend's rules (lengths, password 6 to 72 UTF-8
  bytes, `q` up to 100 characters).
- **Paging.** Lists are paged by the server (`PageSchema`, 0-based `page`, `size` up to
  `MAX_PAGE_SIZE`). The users list sorts on the server (`sort=id,asc`). The org tree reads one
  level at a time from `GET /orgs/tree` (no `parentId` for the roots in scope, then `parentId`),
  each level paged; only a node with `hasChildren` can open, and a root whose parent is out of
  scope stays a root. Selectors and search keep `GET /orgs`. The panel of the picked node is one
  `GET /orgs/{id}/contents` (node, direct administrators, a page of teams). A team lists at most
  five members and links to `/admin/users?teamId=` for the rest.
- **Org import.** The "Nhập từ tệp" drawer on `/admin/org` downloads `GET /orgs/import-template`
  (a `blob` endpoint) and sends the `.xlsx` to `POST /orgs/import` as multipart part `file`, first
  with `dryRun=true` (the check), then `dryRun=false`. The app checks only the extension and the
  size (`ORG_IMPORT_LIMITS`); every refusal, `ORGANIZATION-IMPORT_INVALID` included, is the usual
  toast and its `errors[]` are not read. The mock does not parse Excel: a file name containing
  `loi`, a wrong type, a file over 5 MiB or a repeated import is refused.
- **PATCH sends the diff only** (`toPatch`): profile (`PATCH /auth/me`), user, org and team. A field
  left out is kept, `null` clears it, an empty PATCH is not sent. `orgType` and `parentId` of an org
  cannot change after creation.
- **Passwords.** `mustChangePassword` (from `/me`) closes every route but `/change-password`
  (`passwordChangeGuard`). Changing it (`PUT /auth/password`, from the profile or the forced screen)
  clears the token and returns to `/login`. A 403 `IDENTITY-PASSWORD_CHANGE_REQUIRED` on a stale
  profile is only a toast: nothing redirects at runtime.
- **Roles.** The grant forms read `GET /api/v1/roles`. The role CRUD screen is still on the mock API
  (`adminOrgEndpoints.roles`, `saveRole`, `deleteRole`) until the backend has the endpoints.
- **Session.** The access token and its `expiresAt` live in `localStorage` behind `TokenStore`
  (storage errors and malformed entries count as no token). `bearerInterceptor` adds
  `Authorization: Bearer <token>` to `/api/` requests except `authV1Endpoints.login`. At boot an unexpired
  token restores the user through `me`; a missing or expired token is anonymous with no request.
  `SessionStore.expire()` removes the stored token.

## Done criteria for a contract change

- Schema, endpoint (with its doc comment), fixture (success, plus the mockup's specific errors as `ERROR` envelopes) all updated.
- `npx nx test contracts mocks` green (fixtures parse).
- `npm start` shows the endpoint answering its example in the app.

## Java integration audit (2026-11-01)

Source of truth: the current controllers, `AssessmentRequests` / `AssessmentViews`,
`LearningAccessPolicy`, `LearningAssessmentAccess.reportScope`, `IdentityAccessPolicy`
and `AuthorizationService` in the sibling `corebanking-academy` repository. The audit
matched the existing backend-served registry methods/paths to the Java source, including
auth, identity, organization, course/media, learning, learner quizzes, knowledge,
assistant and community. Missing optional community filters (`resolutionStatus` on
articles and `reviewThreadId` on comments) were added. This is source verification,
not evidence that a deployed server runs the same revision.

The normal development proxy uses the shared target in `apps/lms/proxy.conf.mjs`;
`LMS_API_TARGET=http://localhost:8019` selects a local backend. No credentials or
remote grants were changed. Local health and the configured target's public OpenAPI
were unavailable during this audit, so authenticated live integration is still pending.

### Assessment administration: actual Java DTOs

`assessmentV1Endpoints` now serves the question bank and quiz configuration as well as
the course editor's quiz picker. The older `assessmentEndpoints` and
`assessmentSqlEndpoints` remain explicitly mock-only historical proposals; the admin
screens no longer call them. Removing `served: 'mock'` from one of those proposals
would not convert its DTO into the Java DTO. Keep wire models and view/form adapters
separate and verify every caller before promoting an endpoint.

All IDs here are JSON numbers except staff codes. Enum values are uppercase.
DTO keys are camelCase (`correctCount`, `contentVersion`, `rowVersion`,
`timeLimitMinutes`, `passPercent`); SQL column names do not travel over HTTP.
Request bodies are sent directly, without a `data` wrapper. Response examples below
are the `data` after envelope unwrapping.

| API                                  | Request                                                                                                                       | Response / semantics                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/competencies`           | Optional `status=ACTIVE/INACTIVE`                                                                                             | Array of `CompetencyView`; ID and label are distinct.                                                                     |
| `GET /api/v1/questions`              | Required `courseId`; optional `q`, `lessonId`, `competencyId`, `questionType`, `difficulty`, `status`, `page`, `size`, `sort` | `PageResponse<QuestionSummary>`; counts/previews only, no options. Sort allowlist: `id`, `code`, `updateTime`.            |
| `GET /api/v1/questions/{id}`         | Numeric question ID                                                                                                           | `QuestionDetail`, including full options, correctness, `usedInQuizzes`, and `rowVersion`. Only fetched when editing.      |
| `POST /api/v1/questions`             | `QuestionRequest` below                                                                                                       | Created `QuestionDetail`. Blank code lets Java generate it.                                                               |
| `PUT /api/v1/questions/{id}`         | `expectedVersion` in query; `QuestionRequest` body                                                                            | Updated `QuestionDetail`. Existing option IDs are preserved; new options omit `id`.                                       |
| `POST /api/v1/questions/bulk-status` | `{ids: number[], status: ACTIVE/INACTIVE}`                                                                                    | `{affected: number}`; one atomic bulk operation, maximum 100 IDs.                                                         |
| `POST /api/v1/questions/bulk-delete` | `{ids: number[]}`                                                                                                             | `{affected: number}`; Java refuses in-use questions.                                                                      |
| `GET /api/v1/quizzes`                | Required `courseId`, page/filter/sort                                                                                         | `PageResponse<QuizSummary>`; includes `gradedAttempts`, `passedAttempts`, `poolSize`, version and schedule.               |
| `GET /api/v1/quizzes/{id}`           | Numeric quiz ID                                                                                                               | `{quiz: QuizView, pool: PoolEntry[], activePoolSize}`.                                                                    |
| `POST /api/v1/quizzes`               | `QuizRequest`                                                                                                                 | `QuizDetail`; always creates a DRAFT. Status and pool are separate operations.                                            |
| `PUT /api/v1/quizzes/{id}`           | `expectedVersion` query + `QuizRequest`                                                                                       | `QuizDetail` with its new `rowVersion`.                                                                                   |
| `PUT /api/v1/quizzes/{id}/questions` | `expectedVersion` query; `{items:[{questionId,sortNo,points}]}`                                                               | `QuizDetail`; `points:null` uses the question default. Existing point overrides and pool order are preserved by the form. |
| `POST /api/v1/quizzes/{id}/publish`  | `{expectedVersion}`                                                                                                           | `QuizDetail`; Java checks active pool size and scheduling.                                                                |
| `POST /api/v1/quizzes/{id}/close`    | `{expectedVersion}`                                                                                                           | `QuizDetail`; Java submits running attempts with their saved answers. The UI asks for confirmation.                       |

Example update: `PUT /api/v1/questions/12?expectedVersion=3`:

```json
{
  "courseId": 1,
  "lessonId": null,
  "competencyId": 2,
  "code": "CH-CIF-01",
  "questionType": "SINGLE",
  "content": "Khi khách hàng đổi CCCD, cần làm gì?",
  "explanation": "Cập nhật trên CIF hiện có.",
  "difficulty": "MEDIUM",
  "points": 1.25,
  "status": "ACTIVE",
  "options": [
    { "id": 31, "content": "Tạo CIF mới", "correct": false },
    { "id": 32, "content": "Cập nhật CIF hiện có", "correct": true }
  ]
}
```

The detail response also carries `id`, `contentVersion`, option `sortNo`,
`usedInQuizzes`, `rowVersion`, `createTime` and `updateTime`. The list summary instead
carries `contentPreview`, `competencyName`, `optionCount`, `correctCount` and
`usedInQuizCount`. Do not fake option arrays from a summary.

`QuizRequest` fields are `courseId`, `title`, `description`, `quizType`
(`PRACTICE/FINAL_EXAM`), `selectionMode` (`FIXED/RANDOM_POOL`), `questionCount`,
`shuffleQuestions`, `shuffleOptions`, `timeLimitMinutes`, nullable `openAt/closeAt`,
`graceSeconds`, `passPercent`, `scoringMode` (`ALL_OR_NOTHING/PARTIAL`), `scoreMethod`
(`BEST/LAST`), `reviewPolicy` (`NEVER/AFTER_SUBMIT/AFTER_PASS/AFTER_CLOSE`),
`maxAttempts`, `retakeWaitHours`, `allowRetakeAfterPass`, `requireLessonsCompleted`.
The form renders and preserves these settings. It converts local dates to ISO only
at submission. A draft may be saved before its pool is ready; publishing enforces
readiness. Saving settings then the pool is **two transactions**: if the second
fails, the FE reports the partial save, preserves input and retries using the
receipt's ID/version instead of creating another draft. It does not retry another
user's version conflict silently.

### Reporting: do not equate training mock aggregates with assessment data

The implemented Java reporting API is `/api/v1/reports/assessment`:

| Read                 | Filters beyond paging                                           | Response                                                                                                                           |
| -------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /overview`      | `orgId`, `teamId`, `courseId`, `quizId`, `from`, `to`           | `gradedAttempts`, `learners`, `passedLearners`, nullable `passRate/averageScore`, `inProgressAttempts`, `byQuiz`, `byOrg`.         |
| `GET /results`       | Common filters + `userId`, attempt `status`, `passed`           | Page of attempts with learner names, historical org/team, score and result.                                                        |
| `GET /learners`      | **Required `quizId`**, `orgId`, `teamId`, `learnerStatus`       | Page including people who have not attempted the quiz, attempts left and BEST/LAST/final scores. No date/course filter is applied. |
| `GET /competency`    | Common filters + `groupBy=user/org`                             | Page by `(groupKey, competencyId)`, with `correctCount`, raw/max score and percent.                                                |
| `GET /questions`     | Common filters                                                  | Page by `(questionId, questionVersion)`, including served/correct/blank counts and `wrongPercent`.                                 |
| `GET /{type}/export` | Same applicable filters/sort as its read, **without page/size** | CSV blob; type is `results/learners/competency/questions`. JSON refusals still go through the envelope interceptor.                |

`from` is inclusive and `to` exclusive, by submission time. All filters only narrow
Java's caller scope. Org/team on results are historical snapshots; learner status
uses the enrollment snapshot. A global header search for a report-only account
opens `/reports/results?userId=<staff code>`, not a nonexistent free-text report
search. The report screen accepts that parameter.

The report UI uses those four dimensions and actual assessment KPI labels. It does
not label exam scores as course-completion percentages, invent weekly series or
send an unsupported training dimension to an assessment endpoint. Old training
report proposals remain mock-only; unsupported deep links show an explicit state.
Report filters currently accept IDs because no general read-only scoped report
lookup API was found; do not call admin-only identity lists for REPORT_VIEWER users.

### Permission and route matrix

`/me.functions` is required for a menu. `canOpenFunction` then narrows it to the
explicit Java role prerequisites below. Both checks operate on effective `/me`
grants; a role and scope must come from the **same** grant. The FE never expands
ORG descendants or supplies actor/scope fields to prove access. Java remains the
security boundary on every list, detail, media download and mutation.

| Function / screen                                                  | Display prerequisites                                        | Java operation boundary                                                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Learning, progress, quiz-taking and their secondary learner routes | `LEARNER + OWN`                                              | Own enrollment/attempt, currently valid learning access; no learner answer key before permitted review.                   |
| Courses, lessons, question bank, quiz configuration                | `SUPER_ADMIN + GLOBAL`, or ADMIN/INSTRUCTOR grant            | Managed course/resource according to the grant's GLOBAL/ORG subtree/TEAM/OWN policy.                                      |
| Users, organization, audit                                         | `SUPER_ADMIN + GLOBAL`, or `ADMIN + GLOBAL/ORG`              | Identity boundary; response `editable`, grant `revocable` and role `assignableScopes` still decide individual UI actions. |
| Reports                                                            | SUPER_ADMIN/ADMIN/INSTRUCTOR/REPORT_VIEWER + GLOBAL/ORG/TEAM | Read-only scoped rows; OWN alone does not grant reporting.                                                                |
| Community                                                          | Supplied community function                                  | Membership/dynamic grants and response capabilities; not inferred from a learner role.                                    |
| Saved                                                              | Corresponding learner function **and** served integration    | Still no Java endpoint; direct routes are closed with mock API disabled.                                                  |
| Certificates                                                       | `LEARNING_PROGRESS`                                          | Own completed enrollment cycle only; any other id answers `LEARNING-NOT_FOUND`. No download: the browser prints it.       |
| Learning paths                                                     | `COURSE_LEARNING`                                            | Published paths of the learner's own unit; any other id answers `LEARNING-NOT_FOUND`. Read-only: no enrolment is created. |
| Learning paths of a Nhóm (management)                              | `SUPER_ADMIN + GLOBAL`, ADMIN/INSTRUCTOR + GLOBAL/ORG/TEAM   | Paths of the Nhóm the caller manages; OWN alone and another Nhóm answer `CORE-ACCESS_DENIED`.                             |

Learning paths (`learningPathEndpoints`, `/paths` and `/paths/:id`): stage and course states, counts, the next
course and the reason a course cannot be opened all come from the server, and the screen only words them.
`own` tells the learner's own path from one they can only look at, which makes the two sections of `/paths`. A stage
opened for the learner carries `openedAt`, `dueAt` (end of a Vietnam day, null without a deadline) and `overdue`.
In an own path the stage states are the ones the server stored, so a stage whose courses are all done stays `open` until
the server records it, and the stage after it has `openingSoon`: the map says it opens in a few minutes.
Deploy the matching backend first: the fields are required.
Mock data is a fixed answer per learner (`learningPathFixtures`), never a second copy of the rules.

The management side (`pathAdminEndpoints`, `/admin/paths` and `/admin/paths/:id`) saves the name and all stages in one
`PUT` with `expectedVersion`; a stale version answers `LEARNING-CONFLICT` and the editor offers to reload. A Nhóm has
at most one draft or published path (`LEARNING-DUPLICATE`). Courses come from `pathAdminEndpoints.courses`, any published
course of the Ban (ADR 0006). `publish` answers `LEARNING-PATH_NOT_PUBLISHABLE` with every problem in the field errors, by
position (`stages[i].courses[j]`); the editor shows each at its stage or course and never checks the rules itself. A
course that stopped being usable after it was added carries `issue`. A published path is saved with the same `PUT` after
`preview` said how many learners it affects and what would block it; the server then brings each learner to the new version
within minutes, except in stages they finished. A retired path is read-only until it is published again. `/admin/paths/:id/learners` pages the people of a path
with the figures of the learner's own map, `openingSoon` included; `assignable=true` lists whom the path can be given to, and only the server
decides that. `give` is safe to repeat; `withdraw` answers `CORE-STATE_CONFLICT` for someone who does not follow the path. Existing databases need the backend's
`docs/sql/upgrade/2026-12-25-team-learning-paths.sql` and `2026-12-25-path-assignments.sql`, then a new sign-in for the menu to show.

Follow-up of one course (`courseFollowUpEndpoints`, `/admin/courses/:id/follow-up`): whoever manages the course sees all its
learners, people of other Ban included, so it reads wider than the reports; anyone else gets 403. Each state, count,
"stopped at" lesson and right (`remindBlockedBy`, `extendBlockedBy`) is the server's, and the screen only words the codes.
`remind` and `extend` answer 200 with one result per person, up to 100 people; `extend` sends the due date on screen and
answers `CHANGED` when it moved since. Lesson figures belong to one version and are never added across versions. The search
is never written to the URL. The waiting questions reuse `app-instructor-inbox` with `INBOX_COURSE`, which adds `courseId`
to `instructorFeedback`. Deploy the backend first; existing databases also need its
`docs/sql/upgrade/2026-12-28-quiz-attempts-enrollment-index.sql`, or the page is slow with many exam attempts.

Hồ sơ học tập (`learnerProfileEndpoints`, `/reports/learners/:userId`): everything one person studies, read-only, for whoever
has a report grant that covers the person's **present** unit or Nhóm (ADR 0008). The figures can therefore differ from the
reports, which follow the Nhóm at enrolment. No report grant answers 403; an unknown code and someone out of scope answer the
same `LEARNING-NOT_FOUND`, and the page must not try to tell them apart. A link to the page passes its own URL (a report or the
user page) in the navigation state (`ProfileLinkState`), so the way back restores the filters and no name reaches the URL. Deploy the backend
first.

Secondary aliases: catalog/saved/paths -> COURSE_LEARNING; leaderboard/certificates ->
LEARNING_PROGRESS; flashcards -> QUIZ_TAKING; instructor/inbox/content-catalog/import
-> COURSE_MANAGEMENT; admin overview -> USER_MANAGEMENT. Aliases do not add sidebar
items. Normal profile and notifications remain available to signed-in users.
SUPER_ADMIN is not an unconditional FE bypass and no real grants were assigned.

Remaining contract gaps: role-definition CRUD (role assignment is already real),
personal notes/bookmarks and old training aggregates remain mock proposals; a user's
activity log has no screen and no contract. In addition, the assignment target
picker currently reads admin-only identity lists: an INSTRUCTOR without identity
administration can be denied despite having assignment scope. This requires a
scoped, read-only learning target lookup contract; **do not grant ADMIN or relax
IdentityAccessPolicy merely to populate a selector**. It was not converted into a
fabricated backend endpoint in this audit.

### Verification of this integration change

- Static method/path reconciliation: 197 registry entries, 153 backend entries matched
  current Java controller mappings, 44 retained mock proposals, zero unmatched
  backend entries. DTO-level changes focus on assessment authoring/reporting and
  the two missing community query fields; this is not a live conformance check of
  every deployed response.
- 156 relevant Angular tests passed across the affected routing/session/header,
  shell, assessment, report, leaderboard and expiry suites. Additional complete
  library runs passed: contracts 194, mocks 265 and UI 511 tests.
- Nx lint, typecheck, production/staging builds and bundle guards passed for the
  four projects (10 tasks). Initial production bundle remains above its warning
  threshold (about 950 kB), below the 1 MB hard limit. Existing lint/template
  warnings remain outside this change.
- `npm run check` stops at 1,093 pre-existing formatting warnings; none of the
  changed/new source files is in that warning set. The full LMS suite was also
  attempted but did not complete reliably within this environment; its success
  is not claimed. Related suites were rerun separately with limited workers.
- Browser checks on the isolated mock review build: admin question edit with
  decimal points, advanced quiz settings save, report-viewer filtering/CSV,
  report-viewer denial of an admin URL, learner denial of a reporting URL, and
  the default course selector. Console error log was empty on the final review.
- The review build is `dist/api-review/browser`, served locally at
  `http://127.0.0.1:4311`; screenshots are in `dist/api-review/evidence`.
  Only that development artifact uses a mock backend. Source `environment.ts`
  retains its original `mockBackend: false`; production/staging contain no mocks.
- Java source, database schema/data, passwords and real role grants were not
  modified. Live authorization/data-scope tests still require an available
  backend and authorized test accounts.

## Program question bank integration (2026-11-04)

A question belongs to a program; a quiz remains attached to a course. The course
editor and bank reuse trainingCatalogEndpoints.listPrograms:
GET /api/v1/training-catalog/programs?ownerOrgId=<session.org.id>&page=0&size=100.
Further pages are loaded before local name/code search and 50-item selector paging.

programAssessmentEndpoints is the program DTO audience of the actual v1
QuestionController. It shares quiz endpoints with assessmentV1Endpoints and has
no mock-only paths or readiness flag. Full-mock development uses one authoring
state so course lists, program questions and quiz pool versions stay consistent.
Legacy course DTOs remain available for existing clients/import tools.

| API                                                  | Input                                                                                                                 | Unwrapped data                                    |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| GET /api/v1/questions                                | programId; optional courseId for the quiz picker; q, questionType, difficulty, competencyId, status, page, size, sort | Page<ProgramQuestionSummary>                      |
| GET /api/v1/questions/{id}                           | numeric id                                                                                                            | ProgramQuestionDetail                             |
| POST /api/v1/questions                               | ProgramQuestionRequest                                                                                                | ProgramQuestionDetail                             |
| PUT /api/v1/questions/{id}?expectedVersion=N         | id/version + same request                                                                                             | updated detail with rowVersion                    |
| POST /api/v1/questions/bulk-status                   | {ids:[1,9],status:"INACTIVE"}                                                                                         | {affected:2}                                      |
| POST /api/v1/questions/bulk-delete                   | {ids:[1,9]}                                                                                                           | {affected:2}; questions used in pools are refused |
| PUT /api/v1/quizzes/{id}/questions?expectedVersion=N | {items:[{questionId:9,sortNo:0,points:null}]}                                                                         | QuizDetailV1 with new rowVersion                  |

Request example (direct JSON, no envelope):

```json
{
  "programId": 2,
  "competencyId": 1,
  "code": "CT2-001",
  "questionType": "SINGLE",
  "content": "Nội dung câu hỏi?",
  "explanation": "Giải thích đáp án",
  "difficulty": "EASY",
  "points": 1,
  "status": "ACTIVE",
  "options": [
    { "content": "Phương án A", "correct": true },
    { "content": "Phương án B", "correct": false }
  ]
}
```

Detail adds id, programId, contentVersion, rowVersion, createTime, updateTime,
usedInQuizzes; options gain numeric id and sortNo. Backend detail also retains
nullable courseId/lessonId for legacy origins; the program view omits them.
Summary adds contentPreview, competencyName, optionCount, correctCount and
usedInQuizCount. Existing option IDs and expectedVersion are preserved on edit;
a refused save leaves the form open. Question ownership cannot move programs.
Single and bulk deactivation cannot make a published pool too small.

Direct program-bank authoring requires SUPER_ADMIN/GLOBAL or ADMIN/INSTRUCTOR
with GLOBAL/ORG covering the program's real owner org. Course OWN/TEAM scope does
not grant writes to a shared bank. Legacy questions with a course origin retain
their existing course authorization for ID/bulk compatibility. The quiz picker passes courseId as context:
the server checks course management, the actual latest revision's program, and
matching owner org before returning shared candidates. It can select a question
from another course of that program or one created without a course. A different
program is refused. FE menu eligibility mirrors this; actual grants are unchanged.

Quiz creation accepts the context link /admin/quizzes/new?programId=...:
the course picker calls /api/v1/instructor/courses with programId, and the form
still posts the selected courseId to /api/v1/quizzes. The question bank links to
this route; quiz management also filters courses by program. A conflicting
courseId/programId deep link blocks the builder until a matching course is
selected. Changing program preserves quiz settings and clears incompatible
selected questions; a partially created draft locks its scope while retrying the
pool save. Inactive candidates cannot be added, and the publish action explains
when the saved pool has too few active questions, using the server's activePoolSize.

The backend upgrade docs/sql/upgrade/2026-11-04-program-question-bank.sql must run
before deploying the Java change. Existing course origins are retained; programId
is backfilled only when absent and determinable from the latest revision. Unmapped
legacy questions stay on the course API until reviewed. Rollback refuses
course-less questions and cross-course pools rather than discarding them. No
migration was applied to a shared database. Deployment/proxy configuration must
point at the upgraded backend; source environment.mockBackend stays false.

## Learning media, course filters and management dashboards

- Learner attachment downloads call the learning asset content endpoint with both `blockId` and
  `enrollmentId`. The bearer interceptor leaves this GET without an Authorization header so the
  session-bound HttpOnly media cookie authenticates it, as for video and PDF. Claim the active learning
  session first; access, enrollment, block/revision and lease are checked by the backend. Author
  preview without learner context continues to use Bearer authentication.
- For an attachment block with completion mode `open`, the player sends `COMPLETE` with
  `complete=true` only after the blob download succeeds and the same block and enrollment remain
  active. Opening the block or a failed download does not complete an unfinished attachment. A block
  already completed stays completed; the frontend does not calculate or overwrite progress.
- The course-management state filter sends `draft`/`published` for revision state and
  `paused`/`archived` for course lifecycle. Keep the filters available on a load error so the user
  can change them or retry. Learner assigned/mandatory counts and due dates use active assignment
  obligations whose start time has arrived; the server determines eligibility.
- `/admin` and `/instructor` use `ManagementDashboard` and the real
  `learningReportEndpoints.summary` response. Counts reflect the scope enforced by the backend;
  the view provides loading, error/retry and empty states, with links to detailed reports and permitted
  work areas. They do not derive KPI values from the currently displayed page.
- The `TRAINING_CATALOG` function remains grant-driven. Existing databases need the backend's
  `docs/sql/upgrade/2026-11-05-training-catalog-function.sql` deployment step; sign in again after
  the appropriate grants are applied. Do not assume a 403 means the upgrade has already run.

## Community question and article cover images

Questions, articles and lessons learned use one existing revision asset with `usage: 'cover'`. The editor uploads
JPG, PNG or WebP images (up to 5,000,000 bytes) through `communityMediaEndpoints`, acknowledges
SHA-256 checked parts, completes the upload, and polls until the backend reports `ready`. Draft save
and publish are disabled while uploading/processing. Choosing the default image removes only the
cover entry; all other asset metadata survives a draft edit.

List cards carry nullable `coverRevisionAssetId`. The frontend fetches its bytes through the
revision-scoped authenticated endpoint, never a public storage URL. Published cards keep their
published cover while a draft changes. Questions use `/images/question-default.webp`; articles and lessons use `/images/course-default.webp`,
shared with course cards. Both defaults cover missing or unreadable images. It is a display fallback, not an uploaded
asset or database row. My posts and saved content use the same thumbnail renderer. Questions retain their score, answer
count and resolution state alongside the thumbnail; answers retain their text layout.

Deploy the matching `corebanking-academy` card projection and cover validation before the frontend.
No database migration is required.

## Writing a course together

Several authors can work on one draft. `editingEndpoints` and `editingSocket`
(`libs/contracts/src/lib/course/editing.*.ts`) declare the calls and both directions of the channel; the protocol,
limits and close codes are in the backend's `docs/api/COAUTHORING.md`.

- **Three independent saves.** Course settings, the chapter and lesson order, and one lesson are each saved with
  their own version. A refused save keeps the author's work on screen. Only creating a course sends the whole tree.
- **Text saves itself.** With live text on, a text block is a Yjs document. The page sends changes over the channel
  and stores the block's HTML at `…/text/html` after typing stops. Saving the lesson sends `keepText: true` for such a
  block, and the server keeps the text it holds. A save that would replace live text without it is refused.
- **Publishing in two calls.** `publish/prepare` stops typing for everybody and names texts whose HTML is behind; the
  page stores those and then publishes. If the page closes in between, typing opens again by itself.
- **The channel never holds up a save.** Every screen works without it; the page then says that it does not see the
  others.
- **Tickets, not tokens.** The socket opens with a single-use ticket obtained over HTTP, as in the classroom.

`EditingChannelMock` plays the server and a scripted second author. Live text is off in the mock by default; a spec
turns it on with `editing.liveText = true`.

## Realtime classroom

`chatRoomEndpoints` declares the authenticated map and single-use socket ticket at `/api/v1/chat-room`.
`chatRoomSocket` declares both directions with zod schemas. `EndpointClient.connect` owns native WebSocket
creation and runtime parsing; the route's `ChatRoomStore` owns presence, transient speech, heartbeat and bounded
reconnection. A new connection always obtains a fresh ticket through `serverMutation`, so bearer/session
expiry handling stays on the existing HTTP path. No JWT is sent in the socket URL.

The `/chat-room` screen is in the signed-in `open` screen table. It appears as “Giờ ra chơi” in the
“Cộng đồng” menu in both the learner header and the staff sidebar. It uses the existing shell, Signal Forms
and `@lms/ui`. Three.js is loaded when
the canvas mounts. World coordinates and colours belong to the renderer, while Angular controls
use the UI Sass tokens. The backend serves the single map/hitbox source and validates movement.

The third-person view uses `room.motion.ts` for movement and collision. Mouse or touch dragging
orbits the 3D camera. The close-up button frames the local avatar from the front.

The map's `activityArea` marks a walkable gathering space. The join capability
`gestures: true` enables server-broadcast jumping and waving. The server picks the nearest reachable
player for a wave. The renderer uses the shared gesture timeline and keeps the collision footprint at ground level.

The join form sends an optional `avatar` style and opts in to seating and high fives with
`interactions: true`. The renderer uses the server's chair index for the seated pose and its
accepted high-five event for paired animation. The server owns chair occupancy and validates the
recipient, expiry and reach of every high-five invitation.

The chat overlay shows the last 50 messages of the current room session, including `welcome.history`.
The server clears the history when the room empties. Enter or “Nhắn tin” opens the overlay composer.
Sending or Escape closes it. Overhead bubbles expire after 5.5 seconds.

The client opts in to the CPoint wallet, shared dice rounds and Caro with `roomGames: true` on join.
`RoomGamesStore` owns game panel state and consumes socket events through `ChatRoomStore`.
The 3D view marks `diceArea` for the 30-second Trên/Dưới rounds. The server settles bets, publishes
the same result and history to viewers and sends each account its own wallet. Caro uses a server-owned
50 × 50 board. Its three room tables start from their seats and use `caro-table` to report occupancy.
The two chairs at each table face each other. Each player contributes at least 10 CPoint. The backend
keeps matches and timers in memory and records only the final wallet transfer. The turn deadline
continues while a player is away. The absent player forfeits if the turn expires before they return.
The board view starts in the center and supports panning without sending moves. On an automatic approach,
the server sends a route and speed for frame-by-frame rendering and confirms arrival.

Deploy the matching `corebanking-academy` module and configure WebSocket upgrade for
`/api/v1/chat-room/socket` on the FE reverse proxy. The development `/api` proxy enables WebSocket.
The November 17 playground upgrade needs no new table, column or migration. It uses the existing
wallet settlement API internally. Presence, invitations, board positions, moves, clocks and color-floor
rounds belong to one backend instance in RAM; wallets and existing dice data persist in PostgreSQL.
Only older installations without the wallet schema need the existing `2026-11-09-chat-room-games.sql` upgrade.

Join capabilities `reactions`, `boardGames` and `floorGame` gate the new event groups; `playground-ready`
acknowledges them. Reaction IDs come from `ROOM_REACTIONS`. A new reaction replaces that player's
previous one, expires after 2.8 seconds and clears on departure/disconnect. It sits above the speech
bubble, honors reduced motion and never enters chat history. Bubble textures use grapheme-safe wrapping,
three lines with ellipsis, a bright sRGB untone-mapped surface and dark text. Full text stays in history.

`RoomBoard` renders three chess and three xiangqi tables from the same map used for collision and seating.
Both seated players confirm the same contribution (at least 10 CPoint) before play starts. The map exposes
the 5-minute + 3-second clock. Snapshots carry legal destinations, turn, clocks, last move, check, history,
result and any repetition warning. The server validates identity, seat, match/version and deadline;
spectators can watch but cannot move. Arrow keys navigate cells and Enter chooses; promotions offer
queen/rook/bishop/knight. Reconnecting players receive their match and can return to their reserved chair.
Clocks run while disconnected. UI controls let players resign or offer/accept a draw. The former
draw-claim controls have been removed; legacy commands remain server-compatible. Player clocks,
turn and internally scrolling history sit to the left on desktop and above the board on narrow
screens. Chess/xiangqi scale to the remaining height; Caro retains intentional panning inside
its 50 × 50 board. Xiangqi uses a plain river gap and palace diagonals without the river text or
general instruction footer. FIDE dead-position reachability and WXF diagram coverage remain limitations
documented in the backend's `docs/api/CHAT_ROOM.md`; do not claim complete rules certification.

`RoomPlayground` now exposes the “Thách đấu trí tuệ” menu for all three Caro tables, six chess/xiangqi
tables and Trên/Dưới. Board tables share three compact rows next to the dice table. Choosing Caro sends
the selected table's available chair through normal server-authoritative seating. Choosing Trên/Dưới
sends `dice-approach`; only confirmed arrival opens the dice panel. Manual movement or leaving cancels
that pending intent. There are no separate Caro/dice entry buttons outside the menu.
The reaction picker and challenge picker use `ui-menu` with its opt-in `translucent` appearance.
The retired color floor has no map tiles, UI or advertised capability; legacy event schemas remain
parseable for compatibility. This change has no database migration.

The map's `presentation` references the board, presenter desk and chair. Joining with
`presentation: true` enables `media-state`, `media-peer`, `media-signal` and `media-error`.
`RoomMediaStore` owns streams, object URLs, peers, YouTube SDK state and cleanup; `RoomScreen`
mounts the native surface in the 3D board through `CSS3DRenderer` and offers fullscreen.
Only the seated presenter can start, stop or control a source. Local files stream directly from
the browser over WebRTC; the backend relays bounded signaling messages and holds metadata in RAM,
without receiving file bytes or changing the DB. Images become a 1920 × 1080 canvas stream;
video uses a local object URL and media-element capture, without reading the full file into a JS buffer.
YouTube links become validated video IDs; each viewer plays directly from YouTube and follows the
presenter's shared clock, pause and seek. Viewers enable audio with a gesture.
Standing, disconnecting, replacing a source or leaving the route closes media resources. Late viewers
negotiate a fresh peer connection. Browser memory still holds decode buffers and live frames.
File presentation requires media-element capture support (tested Chrome); screen sharing is an
alternative where supported. Production requires HTTPS and may require TURN across restrictive NATs;
see backend configuration and limits in `docs/api/CHAT_ROOM.md`. Direct peer streaming consumes the
presenter's upload bandwidth once per viewer. This is not a server recording or scalable broadcast service.

Course lesson authoring accepts `lessonType: "scorm"` and nullable `scormPackageId` on a draft (required for publication). The lesson form uploads a ZIP directly, or opens the optional lesson-library picker; uploaded draft packages publish with the course. Manual content and quiz authoring stay available, including mixed courses. SCORM lessons send no manual blocks. The embedded lesson player uses the exact enrollmentId and lessonId for progress and launch. A save receipt triggers authenticated progress reads without relaunching the iframe. Completion is server-owned and follows the lesson's `scormCompletionRule`; a configured final exam remains required. Each lesson/enrollment has its own score and bookmark, even when sharing a package. Apply backend `2026-11-13-scorm-course-lessons.sql` after the SCORM 1.2 base upgrade, then `2026-11-14-scorm-completion-rule.sql`, before deploying both applications.

Course republishing leaves existing learning cycles unchanged. Assignment details use the real backend GET/POST recipient revision-change endpoints to preview and explicitly transfer untouched learning or create a relearning assignment. Eligibility, affected obligation snapshots, version conflicts and history preservation are server-owned. The seeded assignment mock has no real enrollment history and does not implement these transitions; component specs stub the endpoint contract, and backend integration tests cover the state changes. Published exam edits in the course editor create a new draft quiz, retaining the old quiz for previous enrollments. Deploy with backend upgrade 2026-11-13-course-revision-learning.sql.

A Video Block's `transcript[].startSeconds` is nullable: a Transcript uploaded as a `.txt` file in the course editor is either all timed or all untimed (null times); the backend refuses a mix on draft save, and video chapters still require a time. Ship this frontend with the matching `corebanking-academy` change: an older backend refuses null times. No SQL upgrade script is needed (the column is jsonb). The dev mock models null times in its fixtures only; the all-or-none rule is the backend's.
