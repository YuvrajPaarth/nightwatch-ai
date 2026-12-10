# NightWatch AI

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Live demo](https://img.shields.io/badge/live%20demo-GitHub%20Pages-brightgreen)](https://yuvrajpaarth.github.io/nightwatch-ai/)

**Explainable incident command center.** Paste an error log, add your own runbooks and past incidents, and get a likely cause, a timeline, cited evidence and a shareable report. A human approves every action.

**Live demo:** https://yuvrajpaarth.github.io/nightwatch-ai/

![Watch mode raising an alert during a simulated incident](docs/screenshots/02-watch-mode-alert.png)

NightWatch is a local-first prototype. It is a static web page: no backend, no database, no cloud account. By default nothing leaves your browser. Gemini AI is optional and uses your own API key.

## Try it in 30 seconds

1. Open the [live demo](https://yuvrajpaarth.github.io/nightwatch-ai/).
2. Click **Simulate live incident**. The page plays scripted demo log lines (clearly labelled as simulated, not real production data).
3. When errors start, a red alert appears and four agents investigate on their own.
4. Scroll down for the timeline, cited evidence and next steps, then click **Generate incident report**.

To test your own data, paste a log or upload files. Sample files are in [`sample-files/`](sample-files/).

## What it does

| Step | What happens |
|---|---|
| **Parse** | Turns any log into facts: error and warning counts, grouped repeated errors, affected services, the error time window, HTTP 5xx count and a severity guess. No AI involved. |
| **Four agents** | **Triage** (service, symptom, severity), **Memory Search** (relevant past incidents and runbooks, with reasons), **Root-Cause** (likely cause, confidence and why), **Incident Commander** (impact, risk-labelled actions, Slack/WhatsApp update). Each agent's output feeds the next. |
| **Explain** | Shows the facts, a timeline built from the log's own timestamps, cited evidence with the matching text, and a confidence reason. |
| **Report** | Generates an incident report and a short update you can copy or open in WhatsApp. The report states which steps used AI. |
| **Watch mode** | Polls a log URL every 10, 30 or 60 seconds, or plays a simulated incident. 3 or more new error lines across two consecutive checks starts an investigation automatically. |

## Screenshots

| | |
|---|---|
| ![Dashboard](docs/screenshots/01-dashboard.png) **Dashboard** | ![Four agents](docs/screenshots/03-four-agents.png) **Four agents, each with its own output and source** |
| ![Timeline](docs/screenshots/04-timeline.png) **Timeline from the log's timestamps** | ![Briefing and evidence](docs/screenshots/05-briefing-evidence.png) **Briefing, log facts and cited evidence** |

![Incident report](docs/screenshots/06-incident-report.png)

## How it works

```mermaid
flowchart LR
    A[Pasted log or upload] --> P[Log parser<br/>facts, groups, window, severity guess]
    E[Evidence files<br/>runbooks, incidents, deployments] --> S[Evidence search]
    W[Watch mode<br/>URL poll or simulation] -->|error spike| P
    P --> T[1 Triage]
    S --> M[2 Memory Search]
    T --> M --> R[3 Root-Cause] --> C[4 Incident Commander]
    C --> O[Briefing, timeline, evidence, report]
    G[(Gemini API<br/>optional, your key)] -.-> T
    G -.-> M
    G -.-> R
    G -.-> C
```

- **Local mode (default):** all four agents run as rules in the browser. Rules cover database/pool exhaustion and payment-provider failures. Any other log shows the parsed facts and says no known pattern matched.
- **AI mode (optional):** each agent becomes a separate Gemini call that must return JSON. The reply is validated, and the Memory agent can only cite files that were actually found. If a reply is malformed, or Gemini fails (for example a quota error), that agent falls back to local rules and the remaining Gemini calls for that run are skipped.
- **Transparency:** each agent card shows its source ("Gemini · model" or "local rules"), and the report includes a "How this analysis was produced" section.

## Privacy and safety

- Files and logs are read in browser memory. In local mode nothing is sent anywhere.
- With AI on, the parsed facts, a log excerpt (up to 4,000 characters) and evidence excerpts go to Google's Gemini API, only after you tick the consent box.
- Your API key is kept in the tab's `sessionStorage` and sent only to `generativelanguage.googleapis.com`. It is never in the source code. Do not commit a key.
- Logs, files and model output are treated as untrusted data and escaped before display. Prompts tell the model to ignore instructions found inside them.
- NightWatch has no way to run commands or change infrastructure. Every action is a text suggestion that a human must approve. Severity is a rule of thumb from log volume, not a measure of customer impact.

## Run locally

No build step.

```bash
git clone https://github.com/YuvrajPaarth/nightwatch-ai.git
cd nightwatch-ai
python3 -m http.server 4173 --directory dist
```

Open http://localhost:4173.

### Use Gemini (optional)

1. Create a key at https://aistudio.google.com.
2. Paste it into "AI assistance", click **Connect**, tick the consent box, and run an analysis.

## Project structure

```
dist/                 the whole app (index.html, app.js, styles.css)
tests/e2e.js          end-to-end tests (Playwright, mock Gemini server)
sample-files/         example log, past incident and deployment file for testing
docs/screenshots/     images used in this README
LICENSE               MIT
```

The live site is served by GitHub Pages from the `gh-pages` branch, which contains the contents of `dist/`. To redeploy after a change:

```bash
git subtree split --prefix dist -b gh-new
git push -f origin gh-new:gh-pages
git branch -D gh-new
```

## Status and limitations

- **Tested:** `npm test` runs 35 end-to-end checks in headless Chrome: log parsing, uploaded evidence, the four agents against a mock Gemini server (including a quota failure and invalid or duplicate replies), the simulated incident, a mocked growing log URL and a bad URL. They pass, but they cover behavior, not the accuracy of suggested causes.
- **Not yet tested with a real Gemini key.** The request flow follows Google's documented REST API, but check it with your own key before relying on it.
- **No live ingestion.** A browser cannot read private logs by itself. Watch mode works only with a URL that allows browser (CORS) access, or the simulation.
- **Not a benchmark.** Accuracy of the suggested causes has not been measured.
- Supported uploads: `.txt`, `.log`, `.md`, `.json`, `.csv`, up to 1 MB each. No PDF, Word or images.
- The built-in evidence under `sample/` and the "Demo deployment" card are demo data, not real incidents.
- No AWS, S3, Bedrock or other cloud service is used.

## Run the tests

Needs Node.js and Google Chrome. No API key or internet connection is required, because Gemini is mocked.

```bash
npm install
npm test
```

Set `CHROME_PATH` if Chrome is not found automatically. The run takes about 45 seconds.

## License

[MIT](LICENSE) © 2026 Yuvraj Paarth

## Roadmap

- A small backend to ingest logs from CloudWatch, Datadog or Loki.
- Incident history and grouping of similar incidents.
- Approve/reject checklist for suggested actions.
- A real test set of logs to measure accuracy.
