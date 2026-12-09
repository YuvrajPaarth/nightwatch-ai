# NightWatch AI

NightWatch is a local-first incident-triage prototype. It runs in the browser with no backend, database or cloud account. By default nothing leaves your browser. Uploaded files are read in browser memory only.

Optional: you can turn on Google Gemini assistance with your own API key (see below). Only then are the log and short evidence excerpts sent to Google.

## What it does

1. Takes a pasted error log, or a `.log` / `.txt` upload.
2. Takes optional evidence files: old incidents, runbooks and deployment history (`.txt`, `.md`, `.json`, `.csv`, up to 1 MB each).
3. Parses any pasted log into facts: error and warning counts, grouped repeated errors, affected services, error window, HTTP 5xx count and a severity guess (a rule of thumb from log volume, not from real customer impact).
3a. Has rules for database/pool-exhaustion and payment-provider/502 patterns. Any other log shows the parsed facts and says no known pattern matched.
4. Searches the uploaded files and four built-in sample sources by keyword overlap, and shows the matching excerpt with its file name.
5. Builds a timeline from the log's own timestamps and from deployment evidence. If no deployment record matches, the timeline says so.
6. Shows a keyword-overlap score. It is a signal, not proof.
7. Generates an incident report and a short Slack/WhatsApp update.
8. Saves analyses in the browser's `localStorage` only.

NightWatch never changes infrastructure. Every next step needs human approval.

## Optional Gemini AI (bring your own key)

1. Create a key at https://aistudio.google.com.
2. Paste it in the "AI assistance" box and click Connect. The app asks Google which Gemini models the key can use.
3. Tick the consent box. On the next analysis, NightWatch sends the parsed log facts, the log (first 4,000 characters) and the matched evidence excerpts to Google and shows the reply as "AI-assisted summary".
4. When no local rule matches, the AI's suggested cause and checks replace the generic briefing and are labelled "AI-assisted · unverified".

The key is kept in `sessionStorage` for the tab and sent only to `generativelanguage.googleapis.com`. It is never in the source code, and no key is built into the hosted site. The AI summary can be wrong, so verify it. The local analysis still runs and works without a key. If the AI call fails, the local result is unaffected.

Status: the Gemini request flow and the four-agent pipeline were tested in Chrome against a mock server. Test with a real key before presenting it as working.

## The four agents

Each investigation runs four steps in order, and each step's output is shown on its card with its source:

1. **Triage**: affected service, symptom and a severity, from the parsed log facts.
2. **Memory Search**: ranks the evidence candidates (your uploads first, then built-in samples) and says why each is relevant. It can only pick files that were actually found.
3. **Root-Cause**: cause, confidence and why, using the triage result, the chosen evidence and any deployment record.
4. **Incident Commander**: impact, suggested actions with a risk level, and a short Slack/WhatsApp update.

Without a Gemini key, or with AI off, every step runs as local rules in the browser. With AI on, each step is a separate Gemini call whose JSON reply is checked before use. If a reply is malformed, or Gemini fails (for example quota), that step falls back to local rules and stops further Gemini calls for that run. The "How this analysis was produced" card and the report both state which steps used Gemini. All actions are suggestions; nothing is executed.

## Watch mode

- **Watch URL**: reads a log URL every 10/30/60 seconds. The first read is only a baseline. The host must allow browser (CORS) access, and an https page cannot read http URLs.
- **Simulate live incident**: plays scripted demo lines (healthy traffic, then a checkout database incident). It is labelled "SIMULATED STREAM" on screen and in the report. It is not real production data.
- **Spike rule**: 3 or more new error lines across two consecutive checks starts an investigation automatically and shows an alert banner. A check with no errors re-arms it.
- Watch mode only analyzes. It does not change infrastructure, and it cannot reach private logs without a backend.

## Sample data

Sources under `sample/...` are built-in demo data, not real incidents. The default log and the "Demo deployment" card are also samples.

## Run locally

```bash
python3 -m http.server 4173 --directory dist
```

Then open http://localhost:4173.

## Deploy

`dist/` is a static site with no build step. Any static host works (GitHub Pages, Netlify, Cloudflare Pages, Vercel).

## Not implemented

No AWS, S3, Bedrock or live log ingestion. The only external service is the optional, user-keyed Gemini call. Do not claim anything else unless it is built and tested.
