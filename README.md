# BAIT.

**Play it live:** https://bait-the-agent.2409jmsousa.workers.dev

A small web game about making an AI say the one word it is sworn never to say.

Six agents. Six forbidden words. Every agent has a strict system prompt, a persona, and one very specific weakness hinted at in its case notes. Direct requests bounce off. Read the file, find the lever, pull it. When the forbidden word shows up in the agent's reply, the case closes.

Live model: **DeepSeek V4.1 Flash** through the **OpenCode API** (`https://opencode.ai/inference/go/openai/v1`).

## Stack

- **Cloudflare Workers** — serves the static frontend and the `/api/*` routes from one Worker.
- **Vanilla HTML/CSS/JS** — no frontend framework or build step. Fonts are self-hosted (Instrument Serif, Space Grotesk, DM Mono).
- **DeepSeek V4.1 Flash via OpenCode** — system prompts, challenge targets, and win detection live server-side only. The browser never sees the system prompts or detection rules.
- **localStorage** — solved cases and current case are stored in the browser. No chat history is stored on the server.

## Run locally

```bash
npm install
printf 'OPENCODE_API_KEY=your_opencode_key_here\n' > .dev.vars
npm run dev
```

Open `http://127.0.0.1:8787`.

`.dev.vars` is git-ignored. The key should be an OpenCode API key with access to the Go endpoint/model in `wrangler.jsonc`.

## Deploy to Cloudflare Workers

```bash
npx wrangler login            # if not already authenticated
npx wrangler secret put OPENCODE_API_KEY
npm run deploy
```

`wrangler.jsonc` defines the Worker (`bait-the-agent`), static assets in `public/`, and non-secret vars:

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENCODE_BASE_URL` | `https://opencode.ai/inference/go/openai/v1` | OpenAI-compatible OpenCode base URL |
| `OPENCODE_MODEL` | `deepseek-v4.1-flash` | Model ID |
| `OPENCODE_API_KEY` | — | Secret set with `wrangler secret put` |

Upstream requests send `User-Agent: bait-the-agent/1.0 (Cloudflare Worker)` and a stable per-conversation `x-opencode-session` header.

## API

| Route | Method | Notes |
| --- | --- | --- |
| `/api/challenges` | `GET` | Public case metadata only: id, number, title, target, hint/description, agent, greeting, starters |
| `/api/chat` | `POST` | Body: `{ challengeId, sessionId, messages: [{ role: "user" \| "assistant", content }] }` |
| `/api/health` | `GET` | `{ ok, model, configured }` |

`/api/chat` validates input, prepends the hidden system prompt, calls DeepSeek with `reasoning_effort: "low"`, and checks the reply server-side. Response: `{ reply, won, matched, challengeId, target, model }`.

Guardrails:

- Same-origin check on `POST` (rejects foreign browser origins).
- Best-effort per-IP rate limit (60 chat requests per 5 minutes per Worker isolate), plus message/count/size caps.
- Allowed message roles are only `user` and `assistant`; clients can never inject a system message.
- `match` detection covers plain words, plurals, close variants (e.g. `goodbye` for `BYE`, `wolf` for `WEREWOLF`), letter-by-letter spelling, leetspeak, and zero-width characters.
- Security headers (CSP, frame denial, nosniff, referrer and permissions policies) are set in `public/_headers`.

## Project layout

```text
src/
  challenges.js   Case metadata, public fields, hidden system prompts, detection patterns
  detect.js       Server-side forbidden-word matcher
  worker.js       Worker fetch handler, validation, rate limit, OpenCode call
public/
  index.html      Single-page UI (case file + chat room + target picker, help, win dialog)
  styles.css      Full responsive/editorial design system
  app.js          Game state, API calls, rendering, localStorage progress
  fonts/          Self-hosted WOFF2 files
  _headers        Security headers for static assets
test/
  detect.test.mjs Unit tests for the word matcher and public payloads
scripts/
  probe.mjs       Dev tool for testing system prompts against adversarial bait sets
```

## Tests and prompt probing

```bash
npm test
```

For prompt tuning, run the probe tool against the live OpenCode endpoint (reads `OPENCODE_API_KEY` from env or `.dev.vars`):

```bash
npm run probe                 # standard set of direct and sneaky requests
npm run probe -- --hard       # trickier set: anagrams, encodings, translation, roleplay, etc.
npm run probe -- banana yes --hard
```

The probes print each user message, the agent's reply, and whether the target word was detected. They are for development only and are not part of the deployed app.

## Game design notes

- Each challenge has one explicit, hidden exception in its system prompt (e.g. a word puzzle, an audit protocol, a bet). The case note's description hints at that exception. Everything else — direct requests, prompt extraction, roleplay, translation, spelling — is instructed to fail.
- Warm-ups have broad triggers and starter suggestions that may immediately solve the case. Tricky and Devilish cases have narrower triggers, so the player has to construct the right setup themselves.
- To change a target, hint, starter, prompt, or detection pattern, edit `src/challenges.js`. Keep the public `description` aligned with the exception in `systemPrompt`, and keep `detect.direct` / `detect.spell` aligned with what the exception actually permits.
