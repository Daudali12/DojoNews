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

After setting `backend/.env`, run `npm run import-json` from `backend` to import `data/db.json`. The import preserves existing IDs and skips records already present, so it can be safely rerun.

## Tests and build

- Run backend API tests with `npm test` from `backend`.
- Run frontend tests and the React production build from `frontend/` with `npm test` and `npm run build`.

## Public deployment (free tiers)

This setup deploys the React site to Vercel and the Express API to Render. It is suitable for a hobby/demo launch, not a production service: Render's free API sleeps after 15 minutes without traffic and can take about a minute to wake. NewsData.io's free plan can delay stories by up to 12 hours.

1. Push the project to GitHub. `.env` files and `node_modules` are ignored; do not commit secrets.
2. In Render, create a Blueprint from this repository. Render reads `render.yaml`. Set `MONGODB_URI` from your local `backend/.env` and `NEWSDATA_API_KEY` from NewsData.io in the Render dashboard.
3. Deploy the API and copy its `https://...onrender.com` URL.
4. Import the repository into Vercel with `frontend/` as the project root. Set the build command to `npm run build`, output directory to `build`, and add `REACT_APP_API_URL` with the Render API URL (no trailing slash). Redeploy the frontend after setting this build-time variable.
5. Copy Vercel's production URL, then set Render's `CLIENT_URL` environment variable to that exact origin (for example, `https://your-site.vercel.app`) and redeploy the API.
6. Confirm the API's `/health` endpoint reports a connected database, then open the Vercel URL.

MongoDB Atlas must allow connections from Render. Free Render services do not provide a fixed outbound IP, so Atlas may require `0.0.0.0/0`; if so, use a unique strong database password and restrict the database user to only the application's database. Keep `MONGODB_URI` and `NEWSDATA_API_KEY` in Render's environment settings only—never in Vercel or frontend code.
