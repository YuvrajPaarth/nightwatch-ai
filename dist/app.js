const config = window.NIGHTWATCH_CONFIG || { mode: "offline" };
let activeResult = null;
let uploadedDocuments = [];

const evidenceLibrary = [
  {
    source: "incident-memory/march-db-pool-exhaustion.md",
    title: "Database pool exhaustion during checkout",
    keywords: ["database", "connection", "pool", "postgres", "timeout", "checkout"],
    content: "Checkout requests returned HTTP 500 while PostgreSQL had zero idle connections and a growing waiting queue.",
    detail: "The earlier incident had HTTP 500 errors, zero idle database connections, and a growing waiting queue."
  },
  {
    source: "runbooks/database-connection-runbook.md",
    title: "Database connection saturation runbook",
    keywords: ["database", "connection", "pool", "query", "timeout"],
    content: "Check connection count, waiting requests, and query duration before changing limits or rolling back a release.",
    detail: "Validate connection counts and slow queries before changing limits or rolling back a release."
  },
  {
    source: "deployment-history/checkout-api-v2.4.1.json",
    title: "checkout-api v2.4.1",
    keywords: ["checkout", "transaction", "database", "500"],
    content: "The release enabled order-confirmation writes inside the checkout transaction at 21:30 UTC.",
    detail: "The release enabled order-confirmation writes inside the checkout transaction at 21:30 UTC."
  },
  {
    source: "incident-memory/september-payment-provider-502.md",
    title: "Payment provider 502 errors",
    keywords: ["payment", "gateway", "provider", "502", "upstream"],
    content: "The payment provider outage caused upstream 502 responses. Check provider status before enabling the documented retry path.",
    detail: "A provider outage previously caused upstream payment errors; the team checked provider status before enabling the documented retry path."
  }
];

const databaseResult = {
  cause: "Database connection pool exhaustion",
  confidence: "High signal",
  explanation: "Checkout requests began timing out while the PostgreSQL pool had zero idle connections. The error spike started 12 minutes after checkout-api v2.4.1 added synchronous order-confirmation writes.",
  actions: [
    "Confirm database connection count, waiting requests, and slow queries.",
    "Compare the failure window with the checkout-api v2.4.1 change.",
    "Prepare a rollback; a human incident commander must approve it first."
  ],
  evidence: evidenceLibrary.slice(0, 3)
};

const paymentResult = {
  cause: "Upstream payment-provider failure",
  confidence: "Medium signal",
  explanation: "The alert contains payment-provider or 502 indicators. The local incident memory has a similar provider-outage pattern, but the provider status must be checked before making a change.",
  actions: [
    "Check the payment provider status page and current upstream error rate.",
    "Confirm whether the latest payment deployment changed retry or timeout settings.",
    "Use a documented retry or fallback only after human approval."
  ],
  evidence: [evidenceLibrary[3], evidenceLibrary[2]]
};

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function keywordsFrom(text) {
  return [...new Set((text.toLowerCase().match(/[a-z0-9_-]{3,}/g) || []).filter((word) => !["the", "and", "with", "from", "that", "this", "error", "warn"].includes(word)))];
}

function bestExcerpt(content, terms) {
  const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return "No readable text was found in this file.";
  return lines
    .map((line) => ({ line, score: keywordsFrom(line).filter((word) => terms.includes(word)).length }))
    .sort((a, b) => b.score - a.score)[0].line.slice(0, 260);
}

function searchEvidence(log) {
  const logTerms = keywordsFrom(log);
  return [...evidenceLibrary, ...uploadedDocuments]
    .map((item) => {
      const score = (item.keywords || []).filter((word) => logTerms.includes(word)).length;
      return { ...item, score, detail: bestExcerpt(item.content, logTerms) };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

function firstTime(log) {
  const match = log.match(/T(\d{2}:\d{2})/) || log.match(/\b(\d{2}:\d{2})\b/);
  return match ? match[1] : "21:42";
}

function addMinutes(time, minutes) {
  const [hour, minute] = time.split(":").map(Number);
  const date = new Date(2026, 0, 1, hour, minute + minutes);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function overlapPercent(log, evidence) {
  if (!evidence?.keywords?.length) return 0;
  const logTerms = keywordsFrom(log);
  return Math.round((evidence.keywords.filter((word) => logTerms.includes(word)).length / evidence.keywords.length) * 100);
}

function scenarioOf(result) {
  if (result.cause.includes("Database")) return "database";
  if (result.cause.includes("payment")) return "payment";
  return "unknown";
}

function buildTimeline(result, log) {
  const alertTime = firstTime(log);
  const scenario = scenarioOf(result);
  const historical = result.evidence[0]?.title || "closest incident-memory source";
  if (scenario === "database") {
    return [
      { time: "21:30", title: "checkout-api v2.4.1 deployed", detail: "Order-confirmation writes moved into the checkout transaction." },
      { time: alertTime, title: "Checkout errors begin", detail: "Connection timeouts and HTTP 500 responses appear in the alert." },
      { time: addMinutes(alertTime, 1), title: "Connection pool saturates", detail: "The alert reports zero idle connections and a waiting queue." },
      { time: addMinutes(alertTime, 2), title: "Historical match found", detail: `NightWatch linked ${historical} as the closest evidence source.` }
    ];
  }
  if (scenario === "payment") {
    return [
      { time: "21:30", title: "Recent service context loaded", detail: "NightWatch checks the latest local deployment record." },
      { time: alertTime, title: "Payment provider errors begin", detail: "The alert includes upstream or HTTP 502 signals." },
      { time: addMinutes(alertTime, 1), title: "Provider path isolated", detail: "The payment integration is identified as the likely failing boundary." },
      { time: addMinutes(alertTime, 2), title: "Historical match found", detail: `NightWatch linked ${historical} as the closest evidence source.` }
    ];
  }
  return [
    { time: alertTime, title: "New alert received", detail: "NightWatch extracted the earliest timestamp from the supplied log." },
    { time: addMinutes(alertTime, 1), title: "Error pattern triaged", detail: "No confident known-pattern match was found." },
    { time: addMinutes(alertTime, 2), title: "Closest evidence reviewed", detail: `The top available source is ${historical}.` },
    { time: addMinutes(alertTime, 3), title: "Human review requested", detail: "A human must validate the diagnosis before any production action." }
  ];
}

function buildReasoning(result, log) {
  const errors = log.split(/\r?\n/).filter((line) => /error|timeout|500|502|failed/i.test(line)).length;
  const deployment = result.evidence.find((item) => /deployment/i.test(item.source)) || result.evidence.find((item) => /v\d+\.\d+/i.test(item.title));
  const historical = result.evidence.find((item) => /incident-memory|uploaded/i.test(item.source)) || result.evidence[0];
  const match = overlapPercent(log, historical);
  const confidence = result.confidence.includes("High") ? "High confidence" : result.confidence.includes("Medium") ? "Medium confidence" : "Partial confidence";
  const headline = match ? `${confidence}: ${errors || 1} error signal${errors === 1 ? "" : "s"}, deployment context, and a ${match}% keyword match agree.` : `${confidence}: the diagnosis is based on the available alert and evidence sources.`;
  return {
    headline,
    items: [
      { label: "Log evidence", text: `${errors || 1} error-related line${errors === 1 ? "" : "s"} in the supplied alert support this incident pattern.` },
      { label: "Deployment evidence", text: deployment ? `${deployment.title}: ${deployment.detail}` : "No matching deployment file was supplied; treat deployment correlation as unconfirmed." },
      { label: "Incident-memory evidence", text: historical ? `${historical.title}: ${historical.detail}` : "No historical evidence source matched this alert." },
      { label: "Confidence", text: match ? `${match}% keyword overlap with the top matching source. This is an evidence signal, not proof.` : "No similarity percentage is available for this evidence set." }
    ]
  };
}

function setAgentState(name, state, text) {
  const card = document.querySelector(`[data-agent="${name}"]`);
  card.classList.remove("active", "done");
  if (state) card.classList.add(state);
  card.querySelector(".agent-state").textContent = text;
}

function runAnalysis(log) {
  const text = log.toLowerCase();
  const matches = searchEvidence(log);

  if (/(database|postgres|connection|pool)/.test(text)) {
    return { ...databaseResult, evidence: matches.length ? matches.slice(0, 3) : databaseResult.evidence };
  }
  if (/(payment|gateway|provider|502|upstream)/.test(text)) {
    return { ...paymentResult, evidence: matches.length ? matches.slice(0, 3) : paymentResult.evidence };
  }
  return {
    cause: "New error pattern — manual investigation needed",
    confidence: "Partial signal",
    explanation: "NightWatch could not confidently match this alert to a known pattern. The engineer should inspect the affected service, recent changes, and the closest incident-memory source before acting.",
    actions: [
      "Identify the affected service and the first error timestamp.",
      "Compare the error window with the latest deployment or configuration change.",
      "Escalate with the raw log and evidence; do not change production without approval."
    ],
    evidence: matches.length ? matches.slice(0, 3) : evidenceLibrary.slice(0, 2)
  };
}

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

function renderUploadedFiles() {
  const list = document.querySelector("#upload-list");
  const status = document.querySelector("#upload-status");
  status.textContent = uploadedDocuments.length ? `${uploadedDocuments.length} local file${uploadedDocuments.length === 1 ? "" : "s"} ready` : "No files loaded";
  list.innerHTML = uploadedDocuments.map((document, index) => `<span class="file-chip">${escapeHtml(document.fileName)}<button type="button" aria-label="Remove ${escapeHtml(document.fileName)}" data-file-index="${index}">×</button></span>`).join("");
}

async function addUploadedFiles(fileList) {
  const files = [...fileList];
  const allowed = /\.(txt|log|md|json|csv)$/i;
  const accepted = files.filter((file) => allowed.test(file.name) && file.size <= 1024 * 1024);
  const ignored = files.length - accepted.length;
  const documents = await Promise.all(accepted.map(async (file) => {
    const content = await file.text();
    return {
      fileName: file.name,
      source: `uploaded/${file.name}`,
      title: `Uploaded: ${file.name}`,
      keywords: keywordsFrom(content),
      content,
      detail: bestExcerpt(content, [])
    };
  }));
  uploadedDocuments = [...documents, ...uploadedDocuments].slice(0, 12);
  const logFile = documents.find((document) => /\.(log|txt)$/i.test(document.fileName) || /error|exception|traceback/i.test(document.content));
  if (logFile) document.querySelector("#log-input").value = logFile.content.slice(0, 12000);
  renderUploadedFiles();
  if (ignored) document.querySelector("#flow-message").textContent = "Only text, log, markdown, JSON, and CSV files up to 1 MB were loaded.";
}

function renderBriefing(result) {
  const log = document.querySelector("#log-input").value;
  const reasoning = buildReasoning(result, log);
  document.querySelector("#cause-title").textContent = result.cause;
  document.querySelector("#cause-copy").textContent = result.explanation;
  document.querySelector("#confidence-label").textContent = result.confidence || "Evidence-backed";
  document.querySelector("#actions-list").innerHTML = result.actions.map((action) => `<li>${action}</li>`).join("");
  document.querySelector("#evidence-list").innerHTML = result.evidence.map((item) => `
    <article class="evidence-card">
      <p class="evidence-meta">${escapeHtml(item.source)}</p>
      <h3>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.detail)}</p>
    </article>`).join("");
  document.querySelector("#why-headline").textContent = reasoning.headline;
  document.querySelector("#signal-list").innerHTML = reasoning.items.map((item) => `<li><strong>${escapeHtml(item.label)}</strong>${escapeHtml(item.text)}</li>`).join("");
  document.querySelector("#timeline-list").innerHTML = buildTimeline(result, log).map((item) => `<li class="timeline-item"><span class="timeline-time">${escapeHtml(item.time)}</span><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.detail)}</p></li>`).join("");
  document.querySelector("#timeline-section").hidden = false;
  document.querySelector("#briefing-section").hidden = false;
  document.querySelector("#timeline-section").scrollIntoView({ behavior: "smooth", block: "start" });
}

document.querySelector("#analyze-button").addEventListener("click", async () => {
  const button = document.querySelector("#analyze-button");
  const flowMessage = document.querySelector("#flow-message");
  const log = document.querySelector("#log-input").value.trim();
  button.disabled = true;
  button.textContent = "Investigating…";
  document.querySelector("#briefing-section").hidden = true;
  document.querySelector("#timeline-section").hidden = true;
  document.querySelector("#report-section").hidden = true;

  for (const agent of ["triage", "memory", "cause", "commander"]) setAgentState(agent, "", "Waiting");
  const flow = [
    ["triage", "Reading checkout errors"],
    ["memory", "Searching incidents and runbooks"],
    ["cause", "Checking deployment correlation"],
    ["commander", "Writing human briefing"]
  ];
  try {
    for (const [agent, text] of flow) {
      setAgentState(agent, "active", text);
      flowMessage.textContent = text;
      await sleep(430);
      setAgentState(agent, "done", "Complete");
    }
    activeResult = runAnalysis(log);
    renderBriefing(activeResult);
    flowMessage.textContent = "Local analysis completed using the built-in evidence library.";
  } catch (error) {
    flowMessage.textContent = `${error.message} Showing the safe database example instead.`;
    activeResult = databaseResult;
    renderBriefing(activeResult);
  } finally {
    button.disabled = false;
    button.innerHTML = "Analyze incident <span>↗</span>";
  }
});

const uploadZone = document.querySelector("#upload-zone");
const evidenceInput = document.querySelector("#evidence-input");

evidenceInput.addEventListener("change", async () => {
  await addUploadedFiles(evidenceInput.files);
  evidenceInput.value = "";
});

["dragenter", "dragover"].forEach((eventName) => uploadZone.addEventListener(eventName, (event) => {
  event.preventDefault();
  uploadZone.classList.add("is-dragging");
}));

["dragleave", "drop"].forEach((eventName) => uploadZone.addEventListener(eventName, (event) => {
  event.preventDefault();
  uploadZone.classList.remove("is-dragging");
}));

uploadZone.addEventListener("drop", async (event) => addUploadedFiles(event.dataTransfer.files));

document.querySelector("#upload-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-file-index]");
  if (!button) return;
  uploadedDocuments.splice(Number(button.dataset.fileIndex), 1);
  renderUploadedFiles();
});

document.querySelector("#save-button").addEventListener("click", () => {
  const message = document.querySelector("#save-message");
  if (!activeResult) return;
  const history = JSON.parse(localStorage.getItem("nightwatch-analyses") || "[]");
  history.unshift({ savedAt: new Date().toISOString(), log: document.querySelector("#log-input").value, analysis: activeResult });
  localStorage.setItem("nightwatch-analyses", JSON.stringify(history.slice(0, 10)));
  document.querySelector("#storage-status").innerHTML = `<i></i> ${Math.min(history.length, 10)} saved locally`;
  message.textContent = "Saved in this browser only.";
});

document.querySelector("#report-button").addEventListener("click", () => {
  if (!activeResult) return;
  const log = document.querySelector("#log-input").value;
  const reasoning = buildReasoning(activeResult, log);
  const severity = scenarioOf(activeResult) === "unknown" ? "SEV-3 / Investigating" : scenarioOf(activeResult) === "database" ? "SEV-2 / Checkout degradation" : "SEV-2 / Payment degradation";
  const impact = scenarioOf(activeResult) === "database" ? "Checkout and payment-confirmation requests may fail or become slow for customers." : scenarioOf(activeResult) === "payment" ? "Customers may be unable to complete payments while the upstream provider path fails." : "Customer impact is not confirmed; the alert needs engineer review.";
  const evidence = activeResult.evidence.map((item) => `- ${item.title} (${item.source}): ${item.detail}`).join("\n");
  const actions = activeResult.actions.map((action, index) => `${index + 1}. ${action}`).join("\n");
  document.querySelector("#report-output").textContent = `INCIDENT REPORT\n\nTitle: ${activeResult.cause}\nSeverity: ${severity}\nUser impact: ${impact}\n\nRoot-cause hypothesis\n${activeResult.explanation}\n\nWhy this is likely\n${reasoning.headline}\n\nEvidence\n${evidence}\n\nSafe next actions\n${actions}\n\nSlack / WhatsApp update\n🚨 Investigating ${activeResult.cause}. ${impact} Current hypothesis: ${activeResult.explanation} No production changes have been made; a human incident commander must approve the next action.`;
  document.querySelector("#report-section").hidden = false;
  document.querySelector("#report-section").scrollIntoView({ behavior: "smooth", block: "start" });
});

const savedCount = JSON.parse(localStorage.getItem("nightwatch-analyses") || "[]").length;
if (savedCount) document.querySelector("#storage-status").innerHTML = `<i></i> ${savedCount} saved locally`;
