import { NAMES, dayOf, duration, fileSize, formatted, h, nameOf, section, sections, time } from "./base.js";
import { orbitMap, working } from "./orbit-map.js";
import { timeline } from "./timeline.js";

const VIEWS = { now: "Now", tasks: "Tasks", history: "History", assets: "Assets" };
const $ = (id) => document.getElementById(id);
const screen = $("content");
const detail = $("detail");

let list = { active: null, projects: [] };
let data = null;
let signature = "";

// ---------- Address: #/project/view/filter ----------
function route() {
  const [slug, view, filter] = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  return { slug: slug || null, view: Object.hasOwn(VIEWS, view) ? view : "now", filter: filter || null };
}
const address = (slug, view, filter) => `#/${[slug, view, filter].filter(Boolean).map(encodeURIComponent).join("/")}`;
const goTo = (view, filter) => (location.hash = address(route().slug, view, filter));

// ---------- Reading ----------
async function read(url) {
  const r = await fetch(url);
  const body = await r.json();
  if (!r.ok) throw Object.assign(new Error(body.error), { fromServer: true });
  return body;
}

let reading = false;
let again = false;
async function refresh() {
  if (reading) return (again = true);
  reading = true;
  try {
    list = await read("/api/projects");
    let { slug } = route();
    if (!list.projects.some((p) => p.slug === slug)) {
      slug = list.active ?? list.projects[0]?.slug ?? null;
      if (slug) history.replaceState(null, "", address(slug, route().view, route().filter));
    }
    let next = null;
    if (slug) ({ serverTime: next, ...next } = await read(`/api/projects/${encodeURIComponent(slug)}`));
    const nextSignature = JSON.stringify([list, next]);
    if (nextSignature !== signature) {
      signature = nextSignature;
      data = next;
      draw();
    }
    connection("Updating live");
  } catch (e) {
    connection(e.fromServer ? e.message : "No connection to the dashboard. Run it again: orbit dashboard", true);
    signature = "";
  } finally {
    reading = false;
    if (again) {
      again = false;
      refresh();
    }
  }
}

function connection(text, failed = false) {
  const el = $("connection");
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle("failed", failed);
}

// ---------- Drawing ----------
let lastScreen = null;
function draw() {
  const { slug, view, filter } = route();
  const key = document.activeElement?.dataset?.key;
  const closedOpen = screen.querySelector(".closed")?.open;
  const scrolled = screen.querySelector(".scroll")?.scrollLeft;

  $("projects").replaceChildren(...list.projects.map((p) => projectItem(p, p.slug === slug, view)));
  const pending = data?.db.approvals.filter((a) => a.status === "pending") ?? [];
  document.title = `${pending.length ? `(${pending.length}) ` : ""}${data ? `${data.db.project.name} | ` : ""}Qythera Orbit`;

  const content = data ? [projectHeader(slug, view), { now: nowView, tasks: tasksView, history: historyView, assets: assetsView }[view](filter, pending)] : [noProject()];
  // The entrance animation is for changing screens, not for every update.
  const thisScreen = `${slug}/${view}`;
  screen.classList.toggle("arriving", thisScreen !== lastScreen);
  lastScreen = thisScreen;
  screen.replaceChildren(...content.flat(Infinity).filter(Boolean));

  if (closedOpen) screen.querySelector(".closed")?.setAttribute("open", "");
  // On arrival, the timeline starts from the most recent.
  screen.querySelector(".scroll")?.scrollTo(screen.classList.contains("arriving") && view === "now" ? 1e5 : scrolled ?? 0, 0);
  if (key && !detail.open) document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

function projectItem(p, current, view) {
  const state = p.error ? "Could not read the data"
    : p.pending ? `${p.pending} ${p.pending > 1 ? "decisions wait" : "decision waits"} for you`
    : p.working ? `${p.working} ${p.working > 1 ? "agents" : "agent"} working`
    : "Idle";
  const className = p.error ? "error" : p.pending ? "waiting" : p.working ? "active" : "";
  return h("a", { href: address(p.slug, view), class: className, "aria-current": current ? "true" : null, "data-key": `project-${p.slug}` }, h("strong", {}, p.name), h("span", {}, state));
}

function projectHeader(slug, view) {
  const { project } = data.db;
  return h("header", { class: "project-header" },
    h("div", {}, h("h1", {}, project.name), h("p", {}, project.path ? h("code", {}, project.path) : project.description || "No code folder")),
    copyButton("Copy command to open", `orbit start ${slug}`),
    h("nav", { class: "tabs", "aria-label": "Project sections" }, Object.entries(VIEWS).map(([id, title]) => h("a", { href: address(slug, id), "aria-current": id === view ? "page" : null, "data-key": `tab-${id}` }, title))));
}

function copyButton(label, text, className = "button") {
  const b = h("button", { type: "button", class: className, "data-key": `copy-${text}`, title: text }, label);
  b.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = "Copied";
    } catch {
      b.textContent = text; // no access to the clipboard: shows it, to copy by hand
    }
    setTimeout(() => (b.textContent = label), 2500);
  });
  return b;
}

function noProject() {
  return h("div", { class: "empty" },
    h("h1", {}, "Start with a sentence"),
    h("p", {}, "In the terminal, say what you want to build. Orbit creates the project and opens Claude already working on the request."),
    h("pre", {}, 'orbit "a website for a bakery"'),
    h("p", {}, "To explore the dashboard with simulated data, run ", h("code", {}, "orbit demo"), "."));
}

// ---------- Now ----------
const isClosed = (r) => ["done", "canceled"].includes(r.stage);

function nowView(_, pending) {
  const { db, events } = data;
  const request = db.requests.findLast((r) => !isClosed(r)) ?? db.requests.at(-1);
  const milestones = events.filter(isMilestone);
  return [
    pending.map(decision),
    h("div", { class: "overview" },
      orbitMap(db, events, pending.length, (agent) => goTo("history", agent)),
      request
        ? h("section", { class: "current-request" },
            h("p", { class: "hint" }, isClosed(request) ? "Last request" : "Current request"),
            h("h2", {}, request.title),
            stages(request),
            taskList(request, 10))
        : h("section", { class: "current-request" }, h("h2", {}, "No requests yet"), h("p", { class: "hint" }, "Open the project and tell the Executive what you need:"), h("pre", {}, `orbit start ${db.project.slug}`))),
    timeline(db, events, { openTask, openApproval }),
    h("section", { class: "recent" },
      h("header", {}, h("h2", {}, "Latest milestones"), milestones.length > 0 && h("a", { href: address(route().slug, "history") }, "View history")),
      milestones.length ? h("ol", { class: "events" }, milestones.slice(-6).reverse().map((e) => eventItem(e))) : h("p", { class: "hint" }, "History begins with the first request to the Executive.")),
  ];
}

const CALL = { scope: "The scope is waiting for your decision", delivery: "The delivery is waiting for your decision", block: "A task is stuck and depends on you", improvement: "An improvement to the agents is waiting for your decision" };
const subjectOf = (a) => {
  const { db } = data;
  return db.tasks.find((t) => t.id === a.task)?.title ?? db.requests.find((r) => r.id === a.request)?.title ?? a.title;
};
const answers = (a) => h("div", { class: "actions" },
  copyButton("Copy approval", `I approve ${a.id}.`, "button primary"),
  copyButton("Copy rejection", `I reject ${a.id}. Reason: `),
  h("span", { class: "hint" }, "Paste it in the conversation with the Executive."));

// The agents write in the operator's language; these are the headings seen so far.
const UNVERIFIED = /not (?:been )?(?:verified|checked)|unverified|n[ãa]o (?:foi )?verificad/i;

function decision(a) {
  const parts = sections(a.detail);
  // What was not verified weighs on the decision: it comes right after the first part.
  const risk = parts.findIndex((x) => UNVERIFIED.test(x.title ?? ""));
  if (risk > 1) parts.splice(1, 0, ...parts.splice(risk, 1));
  return h("section", { class: "decision" },
    h("header", {}, h("h2", {}, CALL[a.type]), h("p", {}, `${subjectOf(a)}. ${nameOf(a.requestedBy)} asked `, time(a.createdAt))),
    h("div", { class: "parts" }, parts.slice(0, 3).map((x) => section(x))),
    h("div", { class: "footer" }, answers(a), h("button", { type: "button", class: "text-button", "data-key": `approval-${a.id}`, onclick: () => openApproval(a) }, "Read everything")));
}

// ---------- Tasks ----------
const STAGES = [
  ["scope", "Scope"], ["awaiting-scope", "Your approval"], ["execution", "Execution"],
  ["awaiting-delivery", "Your approval"], ["done", "Done"],
];
const STATUSES = { todo: "To do", doing: "In progress", testing: "Testing", returned: "Returned", approved: "Approved", blocked: "Blocked", canceled: "Canceled" };

function stages(r) {
  if (r.stage === "canceled") return h("p", { class: "hint" }, "Canceled");
  const own = r.direct ? STAGES.slice(2) : STAGES;
  const current = own.findIndex(([id]) => id === r.stage);
  return h("ol", { class: "stages", "aria-label": "Stages" }, own.map(([id, title], i) =>
    h("li", { class: i < current || r.stage === "done" ? "done" : i === current ? `current${id.startsWith("awaiting") ? " yours" : ""}` : "", "aria-current": i === current ? "step" : null }, title)));
}

const holderOf = (t) => {
  const { db } = data;
  return Object.keys(db.agents).find((a) => working(db, a) && db.agents[a].task === t.id);
};

/** From the first start to the approval, or until now. */
function timeSpent(t) {
  const start = t.notes.length || t.status !== "todo" ? data.events.find((e) => e.task === t.id && e.type === "task-start")?.at : null;
  if (!start) return "";
  return duration(new Date(t.status === "approved" ? t.updatedAt : Date.now()) - new Date(start));
}

function taskRow(t, full) {
  const { db, returnLimit } = data;
  const holder = holderOf(t);
  const missing = t.depends.filter((d) => db.tasks.find((x) => x.id === d)?.status !== "approved");
  const note = t.status === "todo" && missing.length ? `Waits for ${missing.join(", ")}` : t.returns ? `Returned ${t.returns} of ${returnLimit}` : "";
  return h("li", {}, h("button", { type: "button", class: `row${holder ? " live" : ""}`, "data-key": `task-${t.id}`, onclick: () => openTask(t) },
    h("span", { class: "id" }, t.id),
    h("span", { class: "title" }, t.title),
    full && h("span", { class: "note" }, note),
    full && h("span", { class: "duration" }, timeSpent(t)),
    h("span", { class: `status s-${t.status}` }, holder ? `${STATUSES[t.status]}, ${nameOf(holder)}` : STATUSES[t.status])));
}

function taskList(r, limit) {
  let own = data.db.tasks.filter((t) => t.request === r.id);
  if (!own.length) return h("p", { class: "hint" }, isClosed(r) ? "No tasks." : "Tasks appear after you approve the scope.");
  const total = own.length;
  if (limit && total > limit) {
    const open = own.filter((t) => !["approved", "canceled"].includes(t.status));
    own = (open.length ? open : own.slice(-limit)).slice(0, limit);
  }
  return [
    h("ul", { class: `list${limit ? "" : " full"}` }, own.map((t) => taskRow(t, !limit))),
    own.length < total && h("a", { href: address(route().slug, "tasks") }, `View all ${total} tasks`),
  ];
}

function tasksView() {
  const { db } = data;
  if (!db.requests.length) {
    return h("div", { class: "empty" }, h("h2", {}, "No requests yet"), h("p", {}, "Tell the Executive what you need. The request appears here and becomes tasks after you approve the scope."));
  }
  const open = db.requests.filter((r) => !isClosed(r)).reverse();
  const closed = db.requests.filter(isClosed).reverse();
  return [
    open.map(requestBlock),
    !open.length && h("p", { class: "empty" }, "No open requests."),
    closed.length > 0 && h("details", { class: "closed" }, h("summary", {}, `Closed requests (${closed.length})`), closed.map(requestBlock)),
  ];
}

function requestBlock(r) {
  const own = data.db.tasks.filter((t) => t.request === r.id && t.status !== "canceled");
  const ready = own.filter((t) => t.status === "approved").length;
  return h("section", { class: "request" },
    h("div", { class: "request-top" },
      h("div", {}, h("h2", {}, r.title), h("p", {}, r.brief),
        r.requirements && h("button", { type: "button", class: "text-button", "data-key": `scope-${r.id}`, onclick: () => open("Scope", formatted(r.requirements)) }, "View scope")),
      h("div", {}, stages(r), own.length > 0 && h("p", { class: "hint" }, `${ready} of ${own.length} ${own.length > 1 ? "tasks" : "task"} approved`))),
    taskList(r));
}

// ---------- History ----------
const TONE = {
  "task-return": "bad", "task-block": "bad", "approval-rejected": "bad",
  "task-approve": "good", "approval-accepted": "good", "approval-requested": "asks",
};
const isMilestone = (e) => !["joined", "left", "report", "activity"].includes(e.type);

function eventItem(e, withClock = false) {
  const whole = e.type === "approval-requested" ? `Asked for your decision: ${e.text}` : e.text;
  // 'Approved "Title": long note' -> the action on the first line, the note below.
  const m = e.type.startsWith("approval-") ? whole.match(/^(.+?")\. ([\s\S]+)$/) : e.type.startsWith("task-") ? whole.match(/^(\S[^"]*"[^"]*(?:"[^":]*"[^"]*)*"):\s([\s\S]+)$/) : null;
  const [action, note] = m ? [m[1], m[2]] : [whole, null];
  const task = data.db.tasks.find((t) => t.id === e.task);
  return h("li", {},
    h("span", { class: "who" }, nameOf(e.agent)),
    h("div", { class: `what ${TONE[e.type] ?? ""}` },
      h("p", {}, task ? h("button", { type: "button", class: "text-button id", onclick: () => openTask(task) }, e.task) : null, task ? " " : null, action),
      note && h("p", { class: "event-note" }, note)),
    time(e.at, withClock));
}

function historyView(filter) {
  const { events } = data;
  const [who, mode] = (filter ?? "").split("+");
  const agent = Object.hasOwn(NAMES, who) ? who : null;
  const all = mode === "all";
  const visible = events.filter((e) => (!agent || e.agent === agent) && (all || isMilestone(e))).reverse();
  const days = Map.groupBy(visible, (e) => dayOf(e.at));
  const go = (a, everything) => goTo("history", a || everything ? `${a ?? "everyone"}${everything ? "+all" : ""}` : null);
  const button = (id, title) => h("button", { type: "button", "aria-pressed": String(id === agent), "data-key": `filter-${id ?? "everyone"}`, onclick: () => go(id, all) }, title);
  return [
    h("div", { class: "tools" },
      h("div", { class: "filters", role: "group", "aria-label": "Filter by agent" }, button(null, "Everyone"), Object.entries(NAMES).map(([id, t]) => button(id, t))),
      h("label", { class: "checkbox" }, h("input", { type: "checkbox", checked: all, "data-key": "all", onchange: (e) => go(agent, e.target.checked) }), "Also show arrivals, departures and reports")),
    h("div", {},
      visible.length
        ? [...days].map(([title, items]) => [h("h2", { class: "day" }, title), h("ol", { class: "events" }, items.map((e) => eventItem(e, true)))])
        : h("p", { class: "empty" }, agent ? `No milestones in the history for ${nameOf(agent)}.` : "Nothing has happened yet."),
      events.length >= 500 && h("p", { class: "hint" }, "The dashboard reads the 500 most recent events. The whole history is in events.jsonl.")),
  ];
}

// ---------- Assets ----------
function assetsView() {
  const { db, assets: files } = data;
  const usedBy = (a) => {
    const who = db.assetsUsed.filter((u) => u.file === a.file && u.source === a.source).map((u) => nameOf(u.agent) + (u.task ? ` (${u.task})` : ""));
    return [...new Set(who)].join(", ") || "Not used yet";
  };
  return [
    h("p", { class: "explain" }, "Materials for the agents. Put the ones for this project in ", h("code", {}, `projects/${db.project.slug}/assets/`), " and the ones for every project in ", h("code", {}, "assets/"), ". What the agents read goes to the AI model: do not put passwords or personal data there."),
    files.length
      ? h("div", { class: "scroll" }, h("table", { class: "table" },
          h("thead", {}, h("tr", {}, ["File", "Available to", "Used by", "Size", "Modified"].map((t) => h("th", { scope: "col" }, t)))),
          h("tbody", {}, files.map((a) => h("tr", {}, h("td", {}, a.file), h("td", {}, a.source === "shared" ? "Every project" : "This project"), h("td", {}, usedBy(a)), h("td", {}, fileSize(a.size)), h("td", {}, time(a.modifiedAt)))))))
      : h("p", { class: "empty" }, "No files in either folder. Whatever you put there appears here within seconds."),
  ];
}

// ---------- Detail ----------
function open(title, ...content) {
  detail.replaceChildren(h("div", { class: "detail" }, h("header", {}, h("h2", { id: "detail-title" }, title), h("button", { type: "button", class: "button", onclick: () => detail.close() }, "Close")), content));
  detail.showModal();
  detail.scrollTop = 0;
}
detail.addEventListener("click", (e) => e.target === detail && detail.close());

function openApproval(a) {
  const outcome = a.status === "pending" ? answers(a) : h("div", { class: "text" }, h("section", {}, h("h4", {}, a.status === "approved" ? "You approved" : a.status === "rejected" ? "You rejected" : "Canceled"), a.response && h("p", {}, a.response)));
  open(a.title, outcome, formatted(a.detail));
}

const ACTIONS = { start: "started", submit: "sent for testing", approve: "approved", return: "returned", block: "blocked", release: "released", cancel: "canceled" };
function openTask(t) {
  const request = data.db.requests.find((r) => r.id === t.request);
  const facts = [["Status", STATUSES[t.status]], ["Request", request?.title], ["Branch", t.branch && h("code", {}, t.branch)], ["Depends on", t.depends.join(", ")], ["Duration", timeSpent(t)], ["Returns", t.returns ? `${t.returns} of ${data.returnLimit}` : ""]].filter(([, v]) => v);
  open(`${t.id} ${t.title}`,
    h("p", { class: "prose" }, t.description),
    h("dl", { class: "facts" }, facts.map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
    h("h3", {}, "Acceptance criteria"),
    h("ul", { class: "criteria" }, t.criteria.map((c) => h("li", {}, c))),
    t.notes.length > 0 && [h("h3", {}, "Task conversation"), h("ol", { class: "notes" }, t.notes.map((n) =>
      h("li", { class: n.action }, h("header", {}, h("strong", {}, nameOf(n.agent)), ` ${ACTIONS[n.action] ?? n.action} `, time(n.at)), formatted(n.text))))]);
}

// ---------- Start ----------
addEventListener("hashchange", () => {
  const { slug } = route();
  if (detail.open) detail.close();
  if (data && slug === data.db.project.slug) draw();
  else refresh();
  scrollTo(0, 0);
});
matchMedia("(max-width: 760px)").addEventListener("change", () => draw());
document.addEventListener("visibilitychange", () => !document.hidden && refresh());
setInterval(() => !document.hidden && refresh(), 2000);
// Relative times and bars in progress move forward even when nothing new is written.
setInterval(() => !document.hidden && data && !document.activeElement?.closest?.("main") && draw(), 20000);
refresh();
