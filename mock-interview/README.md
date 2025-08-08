# AI Mock Interview (No-deps Node)

A lightweight mock interview website with optional AI. Runs on a tiny Node HTTP server and serves a static frontend.

- If `OPENAI_API_KEY` is set, questions and evaluations use OpenAI (model defaults to `gpt-4o-mini`).
- If not, it falls back to a local heuristic with a built-in question bank.

## Run

```bash
cd mock-interview
npm start
```

Open http://localhost:3000

## Configure AI

```bash
export OPENAI_API_KEY=sk-...
# optional
export OPENAI_MODEL=gpt-4o-mini
npm start
```

## Project Structure

- `server.js`: Node HTTP server with `/api/start` and `/api/answer`
- `public/index.html`: UI
- `public/app.js`: client logic
- `public/styles.css`: styles

## Notes

- This project avoids dependencies to run anywhere quickly. You can swap the server for Express/Next.js later if desired.
- All state is client-side. Do not use this for real candidate data without adding auth and secure storage.