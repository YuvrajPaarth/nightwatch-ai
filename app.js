const config = window.NIGHTWATCH_CONFIG || { mode: "offline" };
let activeResult = null;

const evidenceLibrary = [
  {
    source: "incident-memory/march-db-pool-exhaustion.md",
    title: "Database pool exhaustion during checkout",
    keywords: ["database", "connection", "pool", "postgres", "timeout", "checkout"],
    detail: "The earlier incident had HTTP 500 errors, zero idle database connections, and a growing waiting queue."
  },
  {
    source: "runbooks/database-connection-runbook.md",
    title: "Database connection saturation runbook",
    keywords: ["database", "connection", "pool", "query", "timeout"],
    detail: "Validate connection counts and slow queries before changing limits or rolling back a release."
  },
  {
    source: "deployment-history/checkout-api-v2.4.1.json",
    title: "checkout-api v2.4.1",
    keywords: ["checkout", "transaction", "database", "500"],
    detail: "The release enabled order-confirmation writes inside the checkout transaction at 21:30 UTC."
  },
  {
    source: "incident-memory/september-payment-provider-502.md",
    title: "Payment provider 502 errors",
    keywords: ["payment", "gateway", "provider", "502", "upstream"],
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

function setAgentState(name, state, text) {
  const card = document.querySelector(`[data-agent="${name}"]`);
  card.classList.remove("active", "done");
  if (state) card.classList.add(state);
  card.querySelector(".agent-state").textContent = text;
}

function runAnalysis(log) {
  const text = log.toLowerCase();
  const matches = evidenceLibrary
    .map((item) => ({ item, score: item.keywords.filter((word) => text.includes(word)).length }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);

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
