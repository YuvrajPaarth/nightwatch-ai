const config = window.NIGHTWATCH_CONFIG || {};
let supabaseClient = null;
let activeResult = null;

const demoResult = {
  cause: "Database connection pool exhaustion",
  confidence: "High signal",
  explanation: "Checkout requests began timing out while the PostgreSQL pool had zero idle connections. The error spike started 12 minutes after checkout-api v2.4.1 added synchronous order-confirmation writes.",
  actions: [
    "Confirm database connection count, waiting requests, and slow queries.",
    "Compare the failure window with the checkout-api v2.4.1 change.",
    "Prepare a rollback; a human incident commander must approve it first."
  ],
  evidence: [
    { source: "incidents/march-db-pool-exhaustion.md", title: "Database pool exhaustion during checkout", detail: "The earlier incident had HTTP 500 errors, zero idle database connections, and a growing waiting queue." },
    { source: "runbooks/database-connection-runbook.md", title: "Database connection saturation runbook", detail: "Validate connection counts and slow queries before changing limits or rolling back a release." },
    { source: "deployment_history.json", title: "checkout-api v2.4.1", detail: "The release enabled order-confirmation writes inside the checkout transaction at 21:30 UTC." }
  ]
};

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function setAgentState(name, state, text) {
  const card = document.querySelector(`[data-agent="${name}"]`);
  card.classList.remove("active", "done");
  if (state) card.classList.add(state);
  card.querySelector(".agent-state").textContent = text;
}

async function runAnalysis(log) {
  if (!config.INCIDENT_API_URL) return demoResult;
  const response = await fetch(`${config.INCIDENT_API_URL.replace(/\/$/, "")}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ log })
  });
  if (!response.ok) throw new Error("AWS incident API could not analyze the alert.");
  return response.json();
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
    activeResult = await runAnalysis(log);
    renderBriefing(activeResult);
    flowMessage.textContent = config.INCIDENT_API_URL ? "AWS analysis completed." : "Demo analysis completed — connect the AWS API when ready.";
  } catch (error) {
    flowMessage.textContent = `${error.message} Showing the safe demo result instead.`;
    activeResult = demoResult;
    renderBriefing(activeResult);
  } finally {
    button.disabled = false;
    button.innerHTML = "Analyze incident <span>↗</span>";
  }
});

async function prepareSupabase() {
  const status = document.querySelector("#supabase-status");
  if (!config.SUPABASE_URL || !config.SUPABASE_ANON_KEY || !window.supabase) return;
  try {
    supabaseClient = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY);
    const { data } = await supabaseClient.auth.getSession();
    if (!data.session) await supabaseClient.auth.signInAnonymously();
    status.innerHTML = "<i></i> Supabase connected";
  } catch {
    status.textContent = "Supabase unavailable";
  }
}

document.querySelector("#save-button").addEventListener("click", async () => {
  const message = document.querySelector("#save-message");
  if (!activeResult) return;
  if (!supabaseClient) {
    message.textContent = "Add your Supabase project URL and anon key in config.js first.";
    return;
  }
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) {
    message.textContent = "Anonymous sign-in is not enabled in Supabase.";
    return;
  }
  const { error } = await supabaseClient.from("incident_analyses").insert({
    user_id: userId,
    raw_alert: document.querySelector("#log-input").value,
    analysis: activeResult
  });
  message.textContent = error ? `Could not save: ${error.message}` : "Saved to your private Supabase history.";
});

prepareSupabase();
