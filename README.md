# NightWatch AI Web Dashboard

NightWatch is a self-contained incident-investigation demo. It runs entirely in the browser—there is no Streamlit server, cloud account, API key, or database to configure.

## What it does

1. Accepts a pasted error log.
2. Accepts drag-and-drop text, log, Markdown, JSON, and CSV evidence files (up to 1 MB each).
3. Detects common database-connection and payment-provider incident patterns.
4. Searches both uploaded files and a built-in evidence library of incident reports, runbooks, and deployment context.
5. Turns the evidence into an incident timeline and an explainable confidence breakdown.
6. Generates a shareable incident report, including a short Slack/WhatsApp update.
7. Saves completed analyses only in the visitor's browser using `localStorage`.

## Run locally

Serve `dist/` with any static web server, then open the displayed local URL.

```bash
cd nightwatch-web
python3 -m http.server 4173 --directory dist
```

## Honest demo description

Use this in the presentation:

> “NightWatch turns a raw incident alert into a structured investigation. It matches the error against a curated incident-memory library, compares recent deployments, and gives the on-call engineer evidence-backed next steps. This hackathon build runs locally in the browser so the demo remains reliable.”

Do not claim that a cloud service or external data source is connected unless it is actually configured and tested.
