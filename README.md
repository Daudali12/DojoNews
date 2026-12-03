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

## Deploy the backend to Railway and frontend to Vercel

Deploy the backend as a Railway service and keep the React frontend on Vercel:

1. Push the project to GitHub. `.env` files and `node_modules` are ignored; never commit secrets.
2. Create or use the Railway backend service with **Root Directory** set to `/backend` and start command `npm start`. The backend listens on Railway's `PORT`.
3. Add `MONGODB_URI` and `NEWSDATA_API_KEY` as Railway service variables. `CLIENT_URL` is optional for the current frontend; set it to the exact frontend origin if that domain changes.
4. In Railway, enable **Public Networking** and generate a domain. Verify `<railway-domain>/health` responds with an API/database status. A `503` with `"database":"disconnected"` means the API is reachable but its MongoDB connection still needs configuration.
5. In the Vercel frontend project (Root Directory `frontend`), the production API URL defaults to `https://dojoblog-api-production.up.railway.app`. If the Railway domain differs, set `REACT_APP_API_URL` to its public base URL, without a trailing slash, then redeploy the frontend.
6. Confirm news and blog requests go to the Railway domain, not `localhost` or the previous Vercel backend.

MongoDB Atlas must allow network connections from Railway. Configure Atlas Network Access for the Railway service's outbound traffic. If a broad `0.0.0.0/0` rule is temporarily required for testing, use a unique strong database password and restrict the database user to only the application's database. Keep `MONGODB_URI` and `NEWSDATA_API_KEY` in the Railway backend service's variables only—never in frontend variables or source code.

The backend's `/health` endpoint and API routes connect to MongoDB on demand, reusing the connection while a Vercel function instance remains warm. Local development still connects before listening.
