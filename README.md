# DojoBlog

DojoBlog uses a React frontend in `frontend/`, an Express API in `backend/`, and MongoDB through Mongoose.

## Local setup

1. Put the MongoDB Atlas connection string in `backend/.env` as `MONGODB_URI`. Replace the password placeholder locally; do not share the URI or commit `.env`.
2. Create a free NewsData.io account, then add its API key to `backend/.env` as `NEWSDATA_API_KEY`. Keep the key on the server; never expose it in React or commit `.env`.
3. In one terminal, run `cd frontend` and then `npm start` to start React on `http://localhost:3000`.
4. In another terminal, run `cd backend` and then `npm start` to start the API on `http://localhost:8000`.
5. Open `http://localhost:3000`.

The API starts even if MongoDB is temporarily unavailable. `GET /health` reports API and database status; blog requests retry the database connection and return `503` if it is unavailable. NewsData.io's free plan is limited to 200 credits per day and delays news by 12 hours; successful news results are cached in memory for 15 minutes.

The homepage shows world headlines, AI and technology, business and markets, and Pakistan news. News links open their original publishers.

The `/blogs` page lists saved community posts and links to `/blogs/:id` for full posts. Use **Write a story** to add a post; after creating, editing, deleting, or bulk-uploading posts, the app returns to the blog list.

## Existing JSON blog data

After setting `backend/.env`, run `npm run import-json` from `backend` to import `backend/data/db.json`. The import preserves existing IDs and skips records already present, so it can be safely rerun.

## Tests and build

- Run backend API tests with `npm test` from `backend`.
- Run frontend tests and the React production build from `frontend/` with `npm test` and `npm run build`.

## Deploy the frontend and backend to Railway

Use two Railway services from this repository: the backend API and the React frontend. The frontend service's public domain is the link users open.

1. Push the project to GitHub. `.env` files and `node_modules` are ignored; never commit secrets.
2. Keep the backend service with **Root Directory** `/backend` and start command `npm start`. It listens on Railway's `PORT`.
3. Keep `MONGODB_URI` and `NEWSDATA_API_KEY` as backend service variables. The backend API domain is `https://dojoblog-api-production.up.railway.app`.
4. In the same Railway project, add a service from this GitHub repository for the frontend and set **Root Directory** to `/frontend`. `frontend/railway.json` builds the React app and serves its production build.
5. Add or confirm the frontend service variable `REACT_APP_API_URL=https://dojoblog-api-production.up.railway.app`, then deploy. Enable **Public Networking** on the frontend service and generate a domain; that is the user-facing full-app link.
6. Copy the frontend domain's origin (for example, `https://your-frontend.up.railway.app`) into the backend service's `CLIENT_URL` variable and redeploy the backend so its CORS policy allows the Railway frontend.
7. Verify the backend's `/health` endpoint reports `"database":"connected"`, then open the frontend service's generated domain and test news and blogs.

MongoDB Atlas must allow network connections from Railway. Configure Atlas Network Access for the backend service's outbound traffic. If a broad `0.0.0.0/0` rule is temporarily required for testing, use a unique strong database password and restrict the database user to only the application's database. Keep `MONGODB_URI` and `NEWSDATA_API_KEY` in the Railway backend service's variables only—never in frontend variables or source code.

The backend starts listening before its initial MongoDB connection completes; database-backed blog requests return `503` when MongoDB is unavailable. Local development uses `npm start` in `backend` and `npm start` in `frontend`.
