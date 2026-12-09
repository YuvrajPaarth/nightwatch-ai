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
  document.querySelector("#cause-title").textContent = result.cause;
  document.querySelector("#cause-copy").textContent = result.explanation;
  document.querySelector("#confidence-label").textContent = result.confidence || "Evidence-backed";
  document.querySelector("#actions-list").innerHTML = result.actions.map((action) => `<li>${action}</li>`).join("");
  document.querySelector("#evidence-list").innerHTML = result.evidence.map((item) => `
    <article class="evidence-card">
      <p class="evidence-meta">${item.source}</p>
      <h3>${item.title}</h3>
      <p>${item.detail}</p>
    </article>`).join("");
  document.querySelector("#briefing-section").hidden = false;
  document.querySelector("#briefing-section").scrollIntoView({ behavior: "smooth", block: "start" });
}

document.querySelector("#analyze-button").addEventListener("click", async () => {
  const button = document.querySelector("#analyze-button");
  const flowMessage = document.querySelector("#flow-message");
  const log = document.querySelector("#log-input").value.trim();
  button.disabled = true;
  button.textContent = "Investigating…";
  document.querySelector("#briefing-section").hidden = true;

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

const savedCount = JSON.parse(localStorage.getItem("nightwatch-analyses") || "[]").length;
if (savedCount) document.querySelector("#storage-status").innerHTML = `<i></i> ${savedCount} saved locally`;
