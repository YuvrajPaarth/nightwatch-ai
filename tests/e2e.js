// End-to-end tests for NightWatch AI. Run with: npm install && npm test
// Needs Google Chrome installed (or set CHROME_PATH). Uses a mock Gemini server; no real API key or network is needed.
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const PAGE = "file://" + path.join(ROOT, "dist", "index.html");
const SAMPLES = path.join(ROOT, "sample-files") + path.sep;

const AUTH_LOG = `10:01:03 ERROR auth-api redis connection refused 10.0.0.5:6379
10:01:04 ERROR auth-api redis connection refused 10.0.0.5:6379
10:01:09 WARN  auth-api login retry user=482
10:01:15 ERROR auth-api redis connection refused 10.0.0.5:6379
10:02:40 ERROR auth-api HTTP 503 POST /login`;

const CHECKOUT_LOG = `2026-12-09T21:42:12Z ERROR checkout-api request_id=5c912 payment-confirmation failed
2026-12-09T21:42:12Z ERROR checkout-api database connection timeout after 3000ms
2026-12-09T21:42:13Z WARN  checkout-api postgres pool active=50 idle=0 waiting=18
2026-12-09T21:42:15Z ERROR checkout-api HTTP 500 POST /checkout`;

let passed = 0;
let failed = 0;
function check(name, condition, detail = "") {
  if (condition) { passed += 1; console.log(`  ok   ${name}`); }
  else { failed += 1; console.log(`  FAIL ${name}${detail ? ` -> ${detail}` : ""}`); }
}

const AGENT_REPLIES = {
  TRIAGE: { service: "auth-api", symptom: "Logins fail after Redis refuses connections", severity: "SEV-2", severity_reason: "4 errors including a 503", signals: ["3x redis connection refused"] },
  ROOT_CAUSE: { cause: "auth-api cannot reach Redis", explanation: "Login fails because Redis refuses connections.", confidence: "medium", confidence_reason: "Three refusals then a 503.", supports: ["3 refusals"], uncertain: ["Redis down or blocked"] },
  COMMANDER: { title: "Login outage", severity: "SEV-2", user_impact: "Users may be unable to log in (unconfirmed).", actions: [{ step: "Check the Redis process", why: "Refusals point to it", risk: "low" }, { step: "Prepare a rollback <b>x</b>", why: "Only if a bad release is found", risk: "high" }], update: "Investigating login failures in auth-api." }
};

function mockGemini(mode, counter) {
  return async (route) => {
    const url = route.request().url();
    if (url.includes("/models?")) return route.fulfill({ json: { models: [{ name: "models/gemini-test-flash", supportedGenerationMethods: ["generateContent"] }] } });
    counter.calls.push(url);
    if (mode === "quota") return route.fulfill({ status: 429, json: { error: { message: "Quota exceeded, limit: 0" } } });
    const prompt = JSON.parse(route.request().postData()).contents[0].parts[0].text;
    const agent = (prompt.match(/^AGENT: (\w+)/) || [])[1];
    counter.agents.push(agent);
    const reply = agent === "MEMORY"
      ? { relevant: [{ id: "E1", why: "Same pool pattern" }, { id: "E1", why: "duplicate" }, { id: "E99", why: "invented" }], summary: "s" }
      : AGENT_REPLIES[agent];
    if (agent === "MEMORY") counter.memoryPrompt = prompt;
    if (agent === "ROOT_CAUSE") counter.causePrompt = prompt;
    return route.fulfill({ json: { candidates: [{ content: { parts: [{ text: "```json\n" + JSON.stringify(reply) + "\n```" }] } }] } });
  };
}

async function enableAi(page) {
  await page.fill("#ai-key", "test-key");
  await page.click("#ai-connect");
  await page.waitForFunction(() => !document.querySelector("#ai-enable").disabled);
  await page.check("#ai-enable");
}

const text = (page, selector) => page.textContent(selector);
const texts = (page, selector) => page.$$eval(selector, (nodes) => nodes.map((node) => node.textContent));

async function main() {
  const launchOptions = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" };
  const browser = await chromium.launch({ headless: true, ...launchOptions });
  const pageErrors = [];
  const open = async () => {
    const page = await browser.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto(PAGE);
    return page;
  };

  console.log("\nLog parser and local rules");
  let page = await open();
  await page.fill("#log-input", AUTH_LOG);
  await page.click("#analyze-button");
  await page.waitForFunction(() => [...document.querySelectorAll(".agent-state")].every((el) => el.textContent === "Complete"));
  let facts = (await texts(page, "#facts-list li")).join(" ");
  check("groups repeated errors", /3× "redis connection refused <ip>" in auth-api/.test(facts), facts);
  check("finds the error window", /10:01:03 to 10:02:40/.test(facts));
  check("counts HTTP 5xx", /1 HTTP 5xx/.test(facts));
  check("unknown pattern is not forced into a known one", /No known pattern matched/.test(await text(page, "#cause-title")));
  check("all agents say local rules", (await texts(page, ".agent-source")).every((s) => s === "local rules"));
  check("local run states nothing was sent", /Nothing was sent anywhere/.test(await text(page, "#ai-note")));
  await page.click("#report-button");
  const report = await text(page, "#report-output");
  check("report records how it was produced", /How this analysis was produced/.test(report));
  check("report includes the log source", /Log source: pasted or typed/.test(report));
  check("severity is marked as a guess", /guess from log volume/.test(report));
  await page.fill("#log-input", CHECKOUT_LOG);
  await page.click("#analyze-button");
  await page.waitForFunction(() => document.querySelector("#cause-title").textContent.includes("Database"));
  check("database pattern still recognised", true);
  await page.close();

  console.log("\nUploaded evidence");
  page = await open();
  await page.setInputFiles("#evidence-input", [SAMPLES + "checkout-error.log", SAMPLES + "old-incident.md", SAMPLES + "deployments.json"]);
  await page.waitForFunction(() => document.querySelectorAll(".file-chip").length === 3);
  await page.click("#analyze-button");
  await page.waitForFunction(() => document.querySelectorAll("#evidence-list .evidence-card").length > 0);
  const evidenceText = (await texts(page, "#evidence-list .evidence-card")).join(" ");
  check("cites the uploaded incident file", /uploaded\/old-incident\.md/.test(evidenceText));
  check("cites the uploaded deployment file", /uploaded\/deployments\.json/.test(evidenceText));
  check("does not cite the log file as evidence", !/uploaded\/checkout-error\.log/.test(evidenceText));
  await page.close();

  console.log("\nGemini agents (mock server)");
  page = await open();
  let mock = { calls: [], agents: [] };
  await page.route("**/generativelanguage.googleapis.com/**", mockGemini("ok", mock));
  await page.setInputFiles("#evidence-input", [SAMPLES + "old-incident.md"]);
  await page.fill("#log-input", CHECKOUT_LOG);
  await enableAi(page);
  await page.click("#analyze-button");
  await page.waitForFunction(() => [...document.querySelectorAll(".agent-state")].every((el) => el.textContent === "Complete"), null, { timeout: 15000 });
  check("agents run in order", mock.agents.join(">") === "TRIAGE>MEMORY>ROOT_CAUSE>COMMANDER", mock.agents.join(">"));
  check("agent cards name Gemini as the source", (await texts(page, ".agent-source")).every((s) => /^Gemini/.test(s)));
  check("AI cause is shown and labelled unverified", /AI-assisted/.test(await text(page, "#confidence-label")));
  check("invented and duplicate evidence ids are rejected", (await page.$$("#evidence-list .evidence-card")).length === 1);
  check("memory result is passed to the root-cause agent", /why relevant: Same pool pattern/.test(mock.causePrompt || ""));
  check("model output is escaped (no injected HTML)", (await page.$$("#actions-list b")).length === 0);
  check("human-approval reminder is always present", /Do not change production without human approval/.test((await texts(page, "#actions-list li")).join(" ")));
  check("trace card says data went to Google", /send the parsed log facts/.test(await text(page, "#ai-note")));
  await page.close();

  console.log("\nGemini failure falls back to local rules");
  page = await open();
  mock = { calls: [], agents: [] };
  await page.route("**/generativelanguage.googleapis.com/**", mockGemini("quota", mock));
  await page.fill("#log-input", AUTH_LOG);
  await enableAi(page);
  await page.click("#analyze-button");
  await page.waitForFunction(() => [...document.querySelectorAll(".agent-state")].every((el) => el.textContent === "Complete"), null, { timeout: 15000 });
  check("stops calling Gemini after the first failure", mock.calls.length === 1, `calls=${mock.calls.length}`);
  check("trace explains the fallback", /Gemini failed/.test(await text(page, "#ai-output")));
  check("a result is still shown", (await text(page, "#cause-title")).length > 0);
  await page.close();

  console.log("\nWatch mode: simulated incident");
  page = await open();
  await page.click("#watch-sim");
  check("simulation is labelled", await page.isVisible("#watch-badge"));
  await page.waitForSelector("#alert-banner:not([hidden])", { timeout: 30000 });
  check("alert says nothing was changed", /nothing has been changed/.test(await text(page, "#alert-text")));
  await page.waitForFunction(() => [...document.querySelectorAll(".agent-state")].every((el) => el.textContent === "Complete"), null, { timeout: 30000 });
  check("investigation ran by itself", /Database/.test(await text(page, "#cause-title")));
  check("log source says simulated", /simulated stream/.test(await text(page, "#log-source")));
  await page.waitForFunction(() => /finished/.test(document.querySelector("#watch-status").textContent), null, { timeout: 30000 });
  check("stop button is disabled after the stream ends", await page.isDisabled("#watch-stop"));
  await page.close();

  console.log("\nWatch mode: URL");
  page = await open();
  let hits = 0;
  await page.route("https://logs.test/app.log", (route) => {
    hits += 1;
    const base = "10:00:01 INFO api ok\n10:00:02 INFO api ok\n10:00:03 INFO api ok\n";
    const burst = hits >= 3 ? "10:05:01 ERROR api-gw upstream timeout\n10:05:02 ERROR api-gw upstream timeout\n10:05:03 ERROR api-gw HTTP 502 GET /x\n10:05:04 ERROR api-gw upstream timeout\n" : "";
    route.fulfill({ contentType: "text/plain", body: base + burst });
  });
  await page.fill("#watch-url", "https://logs.test/app.log");
  await page.selectOption("#watch-interval", "10");
  await page.click("#watch-start");
  await page.waitForFunction(() => /Baseline set/.test(document.querySelector("#watch-status").textContent));
  check("existing lines are only a baseline", !(await page.isVisible("#alert-banner")));
  await page.waitForSelector("#alert-banner:not([hidden])", { timeout: 45000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".agent-state")].every((el) => el.textContent === "Complete"), null, { timeout: 30000 });
  check("spike on new lines starts an investigation", (await text(page, "#cause-title")).length > 0);
  check("log source names the URL", /logs\.test\/app\.log/.test(await text(page, "#log-source")));
  check("generic gateway errors are not called a payment failure", !/payment/i.test(await text(page, "#cause-title")));
  await page.click("#watch-stop");
  await page.close();

  console.log("\nWatch mode: bad URL");
  page = await open();
  await page.route("https://nope.test/x", (route) => route.abort());
  await page.fill("#watch-url", "https://nope.test/x");
  await page.click("#watch-start");
  await page.waitForFunction(() => /Could not read the URL/.test(document.querySelector("#watch-status").textContent));
  check("shows a clear error and re-enables Start", !(await page.isDisabled("#watch-start")));
  await page.close();

  check("no JavaScript errors on any page", pageErrors.length === 0, pageErrors.join(" | "));
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => { console.error(error); process.exit(1); });
