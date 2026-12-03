# DojoBlog

DojoBlog uses a React frontend in `frontend/`, an Express API in `backend/`, and MongoDB through Mongoose.

## Local setup

1. Put the MongoDB Atlas connection string in `backend/.env` as `MONGODB_URI`. Replace the password placeholder locally; do not share the URI or commit `.env`.
2. Create a free NewsData.io account, then add its API key to `backend/.env` as `NEWSDATA_API_KEY`. Keep the key on the server; never expose it in React or commit `.env`.
3. In one terminal, run `cd frontend` and then `npm start` to start React on `http://localhost:3000`.
4. In another terminal, run `cd backend` and then `npm start` to start the API on `http://localhost:8000`.
5. Open `http://localhost:3000`.

The API starts only after it connects to MongoDB. `GET /health` reports API and database status. NewsData.io's free plan is limited to 200 credits per day and delays news by 12 hours; successful news results are cached in memory for 15 minutes.

The homepage shows world headlines, AI and technology, business and markets, and Pakistan news. News links open their original publishers.

The `/blogs` page lists saved community posts and links to `/blogs/:id` for full posts. Use **Write a story** to add a post; after creating, editing, deleting, or bulk-uploading posts, the app returns to the blog list.

## Existing JSON blog data

After setting `backend/.env`, run `npm run import-json` from `backend` to import `backend/data/db.json`. The import preserves existing IDs and skips records already present, so it can be safely rerun.

## Tests and build

- Run backend API tests with `npm test` from `backend`.
- Run frontend tests and the React production build from `frontend/` with `npm test` and `npm run build`.

## Deploy frontend and backend to Vercel

Create two Vercel projects from the same GitHub repository:

1. Push the project to GitHub. `.env` files and `node_modules` are ignored; never commit secrets.
2. Create the backend Vercel project with **Root Directory** set to `backend`. Vercel detects the exported Express app in `server.js`. Add `MONGODB_URI` and `NEWSDATA_API_KEY` as backend project environment variables, then deploy.
3. Copy the backend deployment URL and verify its `/health` endpoint reports `"database":"connected"`.
4. Create the frontend Vercel project with **Root Directory** set to `frontend`. The production API URL defaults to `https://dojo-news.vercel.app`; if your backend domain differs, set `REACT_APP_API_URL` to its base URL (no trailing slash) and redeploy.
5. The backend allows the current frontend origin `https://dojo-news-xjt6.vercel.app` by default. If your frontend domain differs, set the backend project's `CLIENT_URL` to that exact origin and redeploy the backend.
6. Open the frontend deployment and confirm news and blog requests go to the backend Vercel domain, not `localhost`.

MongoDB Atlas must allow network connections from Vercel. Configure Atlas Network Access for the Vercel backend's outbound traffic. If a broad `0.0.0.0/0` rule is temporarily required for testing, use a unique strong database password and restrict the database user to only the application's database. Keep `MONGODB_URI` and `NEWSDATA_API_KEY` in the backend Vercel project's environment settings only—never in frontend variables or source code.

The backend's `/health` endpoint and API routes connect to MongoDB on demand, reusing the connection while a Vercel function instance remains warm. Local development still connects before listening.
