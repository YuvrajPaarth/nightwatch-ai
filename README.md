# NightWatch AI

NightWatch is a local-first incident-triage prototype. It runs entirely in the browser. There is no backend, database, cloud account, API key or external AI model. Uploaded files are read in browser memory and are never sent anywhere.

## What it does

1. Takes a pasted error log, or a `.log` / `.txt` upload.
2. Takes optional evidence files: old incidents, runbooks and deployment history (`.txt`, `.md`, `.json`, `.csv`, up to 1 MB each).
3. Detects database connection/pool-exhaustion and payment-provider/502 patterns, with a generic fallback.
4. Searches the uploaded files and four built-in sample sources by keyword overlap, and shows the matching excerpt with its file name.
5. Builds a timeline from timestamps in the log and from deployment evidence. If no deployment record matches, the timeline says so.
6. Shows a keyword-overlap score. It is a signal, not proof.
7. Generates an incident report and a short Slack/WhatsApp update.
8. Saves analyses in the browser's `localStorage` only.

NightWatch never changes infrastructure. Every next step needs human approval.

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

No AWS, S3, Bedrock, live log ingestion or external model. Do not claim any of these unless they are built and tested.
