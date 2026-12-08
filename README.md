# DojoBlog

DojoBlog uses a React frontend in `frontend/`, an Express API in `backend/`, and MongoDB through Mongoose.

## Local setup

1. Put the MongoDB Atlas connection string in `backend/.env` as `MONGODB_URI`. Replace the password placeholder locally; do not share the URI or commit `.env`.
2. No external news API key is required. The worker discovers stories through GDELT and administrator-configured RSS feeds, then stores eligible source items in MongoDB for the homepage and automated publishing pipeline.
3. Generate a long random session secret (for example, `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) and put it in `backend/.env` as `SESSION_SECRET`. Do not commit or share the value.
4. In one terminal, run `cd frontend` and then `npm start` to start React on `http://localhost:3000`.
5. In another terminal, run `cd backend` and then `npm start` to start the API on `http://localhost:8000`.
6. In a third terminal, run `cd backend` and then `npm run worker` to start the ingestion worker.
7. Open `http://localhost:3000`.

The API starts even if MongoDB is temporarily unavailable. `GET /health` reports API and database status; database-backed requests return `503` if the database is unavailable. The homepage displays fresh headlines already ingested from GDELT and configured RSS feeds.

The homepage shows fresh headlines from GDELT and configured RSS sources across politics, AI, cybersecurity, and markets. News links open their original publishers. Configure additional publisher feeds in the administrator-only source page.

The homepage shows the latest published writer posts with pagination; `/blogs` provides the full published list with search, category filters, and pagination. Visitors can register at `/register` and sign in at `/login`; registration creates a writer account. Writers can save private drafts, preview them, publish, revise, and unpublish their own stories from `/dashboard/posts`. The backend exposes session endpoints under `/api/auth`, public reading endpoints under `/api/posts`, and writer endpoints under `/api/dashboard/posts`.

Login attempts are limited per client IP in the API process: production allows five failed attempts per 15 minutes, while non-production allows 100. Successful logins do not count toward the limit. A `429` response keeps the `error` field and includes `retryAfterSeconds` plus the `Retry-After` header; the sign-in page shows the remaining cooldown. In non-production only, loopback clients can `POST /api/auth/dev/unlock-login` with a CSRF token and `{ "email": "writer@example.com" }` to clear the local IP lockout and any legacy `loginAttempts`/`lockUntil` fields for that account. This helper is not registered in production.

Public registration creates writer accounts only. Provision an administrator locally or through the backend environment with `npm run provision-admin -- --email=admin@example.com --password=...` from `backend`, or set `ADMIN_EMAIL` and `ADMIN_PASSWORD` and run the same script. Password reset is exposed through `/forgot-password` and `/reset-password?token=...`. Production reset email uses Resend; set backend-only `RESEND_API_KEY`, a verified `EMAIL_FROM`, and the frontend origin in `PUBLIC_APP_URL` (or `CLIENT_URL`). Without these values, reset requests fail safely without revealing the token.

The ingestion worker seeds a built-in GDELT DOC API discovery source and runs eligible sources at 09:00 UTC by default. The administrator-only `/admin/sources` page lets you set the daily run time in Pakistan local time; the worker stores and schedules it as UTC. `DAILY_RUN_TIME_UTC` seeds the schedule only when automation settings are first created. Set `WORKER_CONCURRENCY` (1â€“8, default 1) to bound parallel job processing. RSS sources and recent ingestion jobs are managed through the same page and `/api/admin/sources` endpoints. The worker persists source items, groups similar stories, rejects missing, stale, and future publication timestamps, and retries transient failures using durable MongoDB jobs. Automated drafting supports a fixture/stub provider locally and a configurable Gemini provider; set `AI_PROVIDER=gemini` and `GEMINI_API_KEY` in the server environment to enable real model calls. The default model is `gemini-3.1-flash-lite`; override it with `GEMINI_MODEL`. Local development defaults to the stub generator unless a provider is explicitly configured. Because admin provisioning is deferred, source management and admin controls require an administrator account to be provisioned separately.

GDELT discovery searches English-language reporting across its worldwide coverage; it does not constrain results to a country or region. GDELT headlines in other languages are excluded so discovery matches the English-language publishing workflow. RSS sources are administrator-configured and are not filtered by language at ingestion.

Writer cover uploads use Cloudinary, not the API service filesystem. Set backend-only `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`; uploads accept PNG, JPEG, WebP, or GIF files up to 5 MB. The backend validates file signatures and sends image bytes directly to Cloudinary, which returns a secure URL. That URL is saved with the post revision in MongoDB when the writer saves or publishes; abandoning an editor after upload can leave an unused image in Cloudinary. Since image bytes are not stored on Railway, service restarts and redeploys do not remove uploaded covers. Cover uploads return `503` until all three Cloudinary variables are configured.

Automated post publication uses a MongoDB transaction to commit the post, revision, story state, and audit event together. Use Atlas or another MongoDB replica set/sharded deployment with transaction support. The admin workspace's Pipeline panel summarizes source freshness, candidate/ambiguous stories, automated publications, and failed jobs over the last 24 hours.

## Build order and release gate

The application is implemented in these four stages:

1. **Core site:** React, Express, MongoDB, open writer registration, authenticated roles, public reading pages, and direct writer draft/publish/revision flows.
2. **News pipeline:** configured GDELT/RSS adapters, admin source controls, durable jobs, timestamp freshness checks, and story deduplication.
3. **Automated publishing:** configurable AI drafting, server-side validation, admin post controls, audit events, and the automation pause.
4. **Staging acceptance:** use an isolated staging database and synthetic source content; verify the acceptance scenarios before enabling production sources or automatic publishing.

Fresh databases now create the global automation setting as **paused**. The worker does not enqueue source polls until an administrator enables it. After staging acceptance passes, enable automation from the admin settings page and then add or enable production sources. On an existing database, inspect the saved automation setting and pause it before staging or deploying this release; schema defaults do not overwrite existing settings.

Run `npm run acceptance:fixtures` and `npm test` from `backend`, then `npm test -- --watchAll=false` and `npm run build` from `frontend`. These checks validate synthetic RSS parsing, draft validation, six-story publishing, API behavior, and frontend flows. They use local fixtures and fake stores; they do not by themselves prove a deployed staging worker can reach a configured fixture feed. For that check, configure only a synthetic HTTPS RSS endpoint in the isolated staging admin, keep `AI_PROVIDER=stub`, `DEPLOYMENT_ENV=staging`, and `ALLOW_STUB_AI=true`, and inspect the resulting job history and published test posts. Do not connect production feeds until that staging run and the other acceptance scenarios pass.

## Step 4 staging and SEO checks

From `backend`, run `npm run acceptance:fixtures` to validate four fresh synthetic RSS stories and one draft result per category fixture. The automated-publishing tests also exercise six distinct fixture stories through publication and confirm thin source material is skipped and logged. These local tests do not write to MongoDB or call a paid AI provider. Run `npm test` for backend regressions and `npm test -- --watchAll=false` plus `npm run build` from `frontend` before enabling production automation.

Production deployments expose `/robots.txt` and `/sitemap.xml`. Published article routes under `/blogs/:slug` include canonical, Open Graph, Article JSON-LD and article content in the initial HTML. Unpublished and archived posts are excluded from the public API and sitemap.

## Existing JSON blog data

After setting `backend/.env`, run `npm run import-json` from `backend` to import `backend/data/db.json`. The import preserves existing IDs and skips records already present, so it can be safely rerun.

## Tests and build

- Run backend API tests with `npm test` from `backend`.
- Run frontend tests and the React production build from `frontend/` with `npm test` and `npm run build`.

## Deploy the frontend and backend to Railway

Use two Railway services from this repository: the backend API and the React frontend. The frontend service's public domain is the link users open.

1. Push the project to GitHub. `.env` files and `node_modules` are ignored; never commit secrets.
2. Keep the backend service with **Root Directory** `/backend` and start command `npm start`. It listens on Railway's `PORT`.
3. Keep `MONGODB_URI` and a strong random `SESSION_SECRET` as backend service variables. No external discovery API credential is needed; GDELT discovery is public and RSS endpoints are configured in the admin source page. The backend API domain is `https://dojoblog-api-production.up.railway.app`.
4. In the same Railway project, add a service from this GitHub repository for the frontend and set **Root Directory** to `/frontend`. `frontend/railway.json` builds the React app; `frontend/server.js` serves it and prerenders the homepage, story list, and article HTML using public API data.
5. Add or confirm the frontend service variable `REACT_APP_API_URL=https://dojoblog-api-production.up.railway.app`, then deploy. Enable **Public Networking** on the frontend service and generate a domain; that is the user-facing full-app link.
6. Copy the frontend domain's origin (for example, `https://your-frontend.up.railway.app`) into the backend service's `CLIENT_URL` variable and redeploy the backend so its CORS policy allows the Railway frontend.
7. Verify the backend's `/health` endpoint reports `"database":"connected"`, then open the frontend service's generated domain and test news and blogs.

MongoDB Atlas must allow network connections from Railway. Configure Atlas Network Access for the backend service's outbound traffic. If a broad `0.0.0.0/0` rule is temporarily required for testing, use a unique strong database password and restrict the database user to only the application's database. Keep `MONGODB_URI` and `SESSION_SECRET` in the Railway backend service's variables onlyâ€”never in frontend variables or source code.

For source ingestion, add a separate Railway service from the same repository with **Root Directory** `/backend`, start command `npm run worker`, and the same `MONGODB_URI` as the API service. Keep the web API and worker as separate processes. The worker's built-in GDELT discovery source does not require an API key; RSS feeds are added from the administrator-only source page once an admin account is available.

The backend starts listening before its initial MongoDB connection completes; database-backed blog requests return `503` when MongoDB is unavailable. Local development uses `npm start` in `backend` and `npm start` in `frontend`.


\n
`render.yaml` declares separate API and worker services. The worker uses Render's `starter` background-worker plan, which is paid; review Render's current compute pricing before deploying. Set the same replica-set-capable `MONGODB_URI` for both services, configure `SESSION_SECRET` and `CLIENT_URL` on the API, and set `GEMINI_API_KEY` on the worker before enabling automation. The blueprint cannot verify Atlas transaction support or provision secret values. After deployment, check the API `/health` response for a connected database, confirm the worker logs `DojoNews ingestion worker started.`, and run synthetic fixture acceptance in staging before enabling real sources.

Automated validation is a rule-based screening layer. It checks cited source IDs, freshness, per-sentence word overlap, copied phrasing, basic source conflicts, named attribution for politics, category rules, and unsupported numbers. It cannot establish that a source is trustworthy, infer every contradiction, or prove a claim true; keep source review and editorial oversight available for uncertain stories.

## Operations and recovery

The admin pipeline panel refreshes worker heartbeat, expired job leases, quota blocks, validation failures, and enabled sources with three or more consecutive failed or partial fetches. Keep the worker and API logs connected to the hosting provider's alerting so a stopped process or repeated startup errors are visible outside the dashboard.

Configure automated MongoDB backups and retention with the database provider. Periodically restore a backup into an isolated staging database, then verify API health, account access, public article reads, and worker job recovery before relying on the backup. Never restore over production as a test. Before connecting production feeds, use a staging deployment with synthetic RSS fixtures and `AI_PROVIDER=stub`, `DEPLOYMENT_ENV=staging`, and `ALLOW_STUB_AI=true`; keep its MongoDB and credentials separate from production. Stub generation remains disabled for production unless those staging-only settings are explicitly present.
