# DojoBlog

DojoBlog uses a React frontend in `frontend/`, an Express API in `backend/`, and MongoDB through Mongoose.

## Local setup

1. Put the MongoDB Atlas connection string in `backend/.env` as `MONGODB_URI`. Replace the password placeholder locally; do not share the URI or commit `.env`.
2. Create a NewsData.io account, then add its API key to `backend/.env` as `NEWSDATA_API_KEY`. The backend uses `https://newsdata.io/api/2/news` by default; override it with backend-only `NEWS_API_URL` if needed. Keep the key on the server; never expose it in React or commit `.env`.
3. Generate a long random session secret (for example, `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) and put it in `backend/.env` as `SESSION_SECRET`. Do not commit or share the value.
4. In one terminal, run `cd frontend` and then `npm start` to start React on `http://localhost:3000`.
5. In another terminal, run `cd backend` and then `npm start` to start the API on `http://localhost:8000`.
6. In a third terminal, run `cd backend` and then `npm run worker` to start the ingestion worker.
7. Open `http://localhost:3000`.

The API starts even if MongoDB is temporarily unavailable. `GET /health` reports API and database status; blog requests retry the database connection and return `503` if it is unavailable. NewsData.io's free plan is limited to 200 credits per day and delays news by 12 hours; successful news results are cached in memory for 15 minutes.

The homepage shows world headlines, AI and technology, business and markets, and Pakistan news. News links open their original publishers.

The `/blogs` page lists published community posts, with search, category filters, and pagination. Visitors can register at `/register` and sign in at `/login`; registration creates a writer account. Writers can save private drafts, preview them, publish, revise, and unpublish their own stories from `/dashboard/posts`. The backend exposes session endpoints under `/api/auth`, public reading endpoints under `/api/posts`, and writer endpoints under `/api/dashboard/posts`.

Public registration creates writer accounts only. Provision an administrator locally or through the backend environment with `npm run provision-admin -- --email=admin@example.com --password=...` from `backend`, or set `ADMIN_EMAIL` and `ADMIN_PASSWORD` and run the same script. Password reset is exposed through `/forgot-password` and `/reset-password?token=...`. Production reset email uses Resend; set backend-only `RESEND_API_KEY`, a verified `EMAIL_FROM`, and the frontend origin in `PUBLIC_APP_URL` (or `CLIENT_URL`). Without these values, reset requests fail safely without revealing the token.

The ingestion worker seeds a built-in GDELT DOC API discovery source and runs eligible sources at 09:00 UTC by default. Set `DAILY_RUN_TIME_UTC` to a 24-hour `HH:mm` value to change that time. Set `WORKER_CONCURRENCY` (1–8, default 1) to bound parallel job processing. RSS sources and recent ingestion jobs are managed through the administrator-only `/admin/sources` page and `/api/admin/sources` endpoints. The worker persists source items, groups similar stories, rejects missing, stale, and future publication timestamps, and retries transient failures using durable MongoDB jobs. Automated drafting supports a fixture/stub provider locally and a configurable Gemini provider; set `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, and optionally `GEMINI_MODEL` only in the server environment to enable real model calls. Because admin provisioning is deferred, source management and admin controls require an administrator account to be provisioned separately.

Writer cover uploads use Cloudinary. Set backend-only `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`; uploads accept PNG, JPEG, WebP, or GIF files up to 5 MB. The backend validates file signatures and sends image bytes directly to Cloudinary.

Automated post publication uses a MongoDB transaction to commit the post, revision, story state, and audit event together. Use Atlas or another MongoDB replica set/sharded deployment with transaction support. The admin workspace's Pipeline panel summarizes source freshness, candidate/ambiguous stories, automated publications, and failed jobs over the last 24 hours.

## Step 4 staging and SEO checks

From `backend`, run `npm run acceptance:fixtures` to validate three fresh synthetic RSS stories and one draft result per category fixture. The runner does not write to MongoDB or call an AI provider. Run `npm test` for backend regressions and `npm test -- --watchAll=false` plus `npm run build` from `frontend` before enabling production automation.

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
3. Keep `MONGODB_URI`, `NEWSDATA_API_KEY`, and a strong random `SESSION_SECRET` as backend service variables. The API uses NewsData.io V2 (`https://newsdata.io/api/2/news`); set `NEWS_API_URL` only if using a different NewsData.io endpoint. The backend API domain is `https://dojoblog-api-production.up.railway.app`.
4. In the same Railway project, add a service from this GitHub repository for the frontend and set **Root Directory** to `/frontend`. `frontend/railway.json` builds the React app; `frontend/server.js` serves it and prerenders the homepage, story list, and article HTML using public API data.
5. Add or confirm the frontend service variable `REACT_APP_API_URL=https://dojoblog-api-production.up.railway.app`, then deploy. Enable **Public Networking** on the frontend service and generate a domain; that is the user-facing full-app link.
6. Copy the frontend domain's origin (for example, `https://your-frontend.up.railway.app`) into the backend service's `CLIENT_URL` variable and redeploy the backend so its CORS policy allows the Railway frontend.
7. Verify the backend's `/health` endpoint reports `"database":"connected"`, then open the frontend service's generated domain and test news and blogs.

MongoDB Atlas must allow network connections from Railway. Configure Atlas Network Access for the backend service's outbound traffic. If a broad `0.0.0.0/0` rule is temporarily required for testing, use a unique strong database password and restrict the database user to only the application's database. Keep `MONGODB_URI`, `NEWSDATA_API_KEY`, and `SESSION_SECRET` in the Railway backend service's variables only—never in frontend variables or source code.

For source ingestion, add a separate Railway service from the same repository with **Root Directory** `/backend`, start command `npm run worker`, and the same `MONGODB_URI` as the API service. Keep the web API and worker as separate processes. The worker's built-in GDELT discovery source does not require an API key; RSS feeds are added from the administrator-only source page once an admin account is available.

The backend starts listening before its initial MongoDB connection completes; database-backed blog requests return `503` when MongoDB is unavailable. Local development uses `npm start` in `backend` and `npm start` in `frontend`.
