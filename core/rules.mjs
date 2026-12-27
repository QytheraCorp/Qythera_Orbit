// The rules of the flow. Every state changes here; the agents only call the commands.
import { AGENTS, OrbitError, listAssets, now } from "./data.mjs";

export const RETURN_LIMIT = 3;
const NAMES = { executive: "Executive", po: "PO", pm: "PM", developer: "Developer", qa: "QA", "fine-tuning": "Fine Tuning" };

const fail = (message) => {
  throw new OrbitError(message);
};
const requireText = (value, name) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) fail(`Missing --${name}.`);
  return text;
};
const requireRole = (as, allowed, action) => {
  if (!allowed.includes(as)) fail(`${action}: only ${allowed.join(" or ")} can do this (you are ${as}).`);
};
const find = (list, id, name) => list.find((x) => x.id === String(id ?? "").toUpperCase()) ?? fail(`Could not find ${name} ${id ?? ""}.`);
const nextId = (list, letter) => letter + (Math.max(0, ...list.map((x) => Number(x.id.slice(1)))) + 1);

function askApproval(db, record, data) {
  const approval = {
    id: nextId(db.approvals, "A"),
    status: "pending",
    createdAt: now(),
    response: null,
    answeredAt: null,
    ...data,
  };
  db.approvals.push(approval);
  record({ agent: data.requestedBy, type: "approval-requested", text: approval.title, approval: approval.id, request: data.request, task: data.task });
  return approval;
}

function setTask(task, status) {
  task.status = status;
  task.updatedAt = now();
}

// ---------- Requests ----------

export function newRequest(db, record, { as, title, brief, direct }) {
  requireRole(as, ["executive"], "request new");
  const request = {
    id: nextId(db.requests, "R"),
    title: requireText(title, "title"),
    brief: requireText(brief, "brief"),
    requirements: null,
    direct: Boolean(direct),
    stage: direct ? "execution" : "scope",
    deliverySummary: null,
    createdAt: now(),
    updatedAt: now(),
  };
  db.requests.push(request);
  record({ agent: as, type: "request", text: `Opened the request "${request.title}"${direct ? " (small request, without PO and PM)" : ""}`, request: request.id });
  return request;
}

export function sendScope(db, record, { as, id, requirements }) {
  requireRole(as, ["po"], "request scope");
  const request = find(db.requests, id, "request");
  if (request.stage !== "scope") fail(`Request ${request.id} is in "${request.stage}", not in "scope".`);
  request.requirements = requireText(requirements, "requirements");
  request.stage = "awaiting-scope";
  request.updatedAt = now();
  return askApproval(db, record, {
    type: "scope",
    requestedBy: as,
    request: request.id,
    title: `Approve the scope of "${request.title}"`,
    detail: request.requirements,
  });
}

export function deliverRequest(db, record, { as, id, summary }) {
  const request = find(db.requests, id, "request");
  requireRole(as, request.direct ? ["executive"] : ["pm"], "request deliver");
  if (request.stage !== "execution") fail(`Request ${request.id} is in "${request.stage}", not in "execution".`);
  const tasks = db.tasks.filter((t) => t.request === request.id && t.status !== "canceled");
  if (!tasks.length) fail(`Request ${request.id} has no tasks.`);
  const open = tasks.filter((t) => t.status !== "approved");
  if (open.length) fail(`Tasks still not approved by QA: ${open.map((t) => t.id).join(", ")}.`);
  request.deliverySummary = requireText(summary, "summary");
  request.stage = "awaiting-delivery";
  request.updatedAt = now();
  return askApproval(db, record, {
    type: "delivery",
    requestedBy: as,
    request: request.id,
    title: `Approve the delivery of "${request.title}"`,
    detail: request.deliverySummary,
  });
}

export function cancelRequest(db, record, { as, id, reason }) {
  requireRole(as, ["operator", "executive"], "request cancel");
  const request = find(db.requests, id, "request");
  if (["done", "canceled"].includes(request.stage)) fail(`Request ${request.id} is already closed.`);
  const text = requireText(reason, "reason");
  request.stage = "canceled";
  request.updatedAt = now();
  for (const t of db.tasks) if (t.request === request.id && t.status !== "approved") setTask(t, "canceled");
  for (const a of db.approvals) {
    if (a.request === request.id && a.status === "pending") Object.assign(a, { status: "canceled", response: text, answeredAt: now() });
  }
  record({ agent: as, type: "request", text: `Canceled the request "${request.title}": ${text}`, request: request.id });
  return request;
}

// ---------- Tasks ----------

export function newTask(db, record, { as, request: requestId, title, description, criteria, depends }) {
  const request = find(db.requests, requestId, "request");
  requireRole(as, request.direct ? ["executive"] : ["pm"], "task new");
  if (request.stage !== "execution") fail(`Request ${request.id} is in "${request.stage}". Tasks come only after the operator approves the scope.`);
  if (request.direct && db.tasks.some((t) => t.request === request.id && t.status !== "canceled")) {
    fail("A direct request has a single task. For something bigger, open a request without --direct.");
  }
  const list = requireText(criteria, "criteria").split(/\n|;/).map((c) => c.replace(/^\s*[-*]\s*/, "").trim()).filter(Boolean);
  const dependencies = String(depends ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => find(db.tasks, x, "task").id);
  const task = {
    id: nextId(db.tasks, "T"),
    request: request.id,
    title: requireText(title, "title"),
    description: requireText(description, "description"),
    criteria: list,
    depends: dependencies,
    status: "todo",
    returns: 0,
    branch: null,
    notes: [],
    createdAt: now(),
    updatedAt: now(),
  };
  db.tasks.push(task);
  record({ agent: as, type: "task", text: `Created the task "${task.title}"`, task: task.id, request: request.id });
  return task;
}

const TRANSITIONS = {
  start: { roles: ["developer"], from: ["todo", "returned"], to: "doing", verb: "Started" },
  submit: { roles: ["developer"], from: ["doing"], to: "testing", verb: "Sent for testing", note: true },
  approve: { roles: ["qa"], from: ["testing"], to: "approved", verb: "Approved", note: true },
  return: { roles: ["qa"], from: ["testing"], to: "returned", verb: "Returned", note: true },
  block: { roles: ["developer", "qa", "pm"], from: ["todo", "doing", "testing", "returned"], to: "blocked", verb: "Blocked", note: true },
};

export function moveTask(db, record, { action, as, id, note, branch }) {
  const rule = TRANSITIONS[action] ?? fail(`Unknown task action: ${action}.`);
  requireRole(as, rule.roles, `task ${action}`);
  const task = find(db.tasks, id, "task");
  if (!rule.from.includes(task.status)) fail(`Task ${task.id} is in "${task.status}". For "${action}" it must be in: ${rule.from.join(", ")}.`);
  const request = find(db.requests, task.request, "request");
  if (request.stage !== "execution") fail(`Request ${request.id} is in "${request.stage}".`);
  if (action === "start") {
    const missing = task.depends.filter((d) => db.tasks.find((t) => t.id === d)?.status !== "approved");
    if (missing.length) fail(`Task ${task.id} depends on: ${missing.join(", ")}.`);
  }
  const text = rule.note ? requireText(note, "note") : (note ?? "").trim();
  if (branch) task.branch = branch;
  if (text) task.notes.push({ at: now(), agent: as, action, text });
  setTask(task, rule.to);
  if (action === "return") task.returns += 1;
  record({ agent: as, type: `task-${action}`, text: `${rule.verb} "${task.title}"${text ? `: ${text}` : ""}`, task: task.id, request: request.id });

  const agent = db.agents[as];
  if (agent && action === "start") Object.assign(agent, { task: task.id, doing: task.title });

  const overLimit = action === "return" && task.returns >= RETURN_LIMIT;
  if (overLimit) setTask(task, "blocked");
  if (overLimit || action === "block") {
    askApproval(db, record, {
      type: "block",
      requestedBy: as,
      request: request.id,
      task: task.id,
      title: overLimit ? `QA returned "${task.title}" ${task.returns} times` : `"${task.title}" is blocked`,
      detail: text,
    });
  }
  return task;
}

// ---------- Operator approvals ----------

export function answerApproval(db, record, { as, id, approve, reject, response }) {
  requireRole(as, ["operator", "executive"], "approval answer");
  if (Boolean(approve) === Boolean(reject)) fail("Use --approve or --reject.");
  const approval = find(db.approvals, id, "approval");
  if (approval.status !== "pending") fail(`Approval ${approval.id} was already answered.`);
  const text = reject || approval.type === "block" ? requireText(response, "note") : (response ?? "").trim();
  Object.assign(approval, { status: approve ? "approved" : "rejected", response: text || null, answeredAt: now() });

  const request = db.requests.find((d) => d.id === approval.request);
  const task = db.tasks.find((t) => t.id === approval.task);
  if (approval.type === "scope") request.stage = approve ? "execution" : "scope";
  if (approval.type === "delivery") request.stage = approve ? "done" : "execution";
  if (approval.type === "block") {
    task.notes.push({ at: now(), agent: "operator", action: approve ? "release" : "cancel", text });
    task.returns = approve ? 0 : task.returns;
    setTask(task, approve ? "todo" : "canceled");
  }
  if (request) request.updatedAt = now();
  record({
    agent: "operator",
    type: approve ? "approval-accepted" : "approval-rejected",
    text: `${approve ? "Approved" : "Rejected"}: ${approval.title}${text ? `. ${text}` : ""}`,
    approval: approval.id,
    request: approval.request,
    task: approval.task,
  });
  return approval;
}

// ---------- Agent improvements (Fine Tuning) ----------

export function proposeImprovement(db, record, { as, agent, problem, change }) {
  requireRole(as, ["fine-tuning"], "improvement propose");
  if (!AGENTS.includes(agent)) fail(`--agent must be one of: ${AGENTS.join(", ")}.`);
  return askApproval(db, record, {
    type: "improvement",
    requestedBy: as,
    agent,
    applied: false,
    title: `Adjust the ${NAMES[agent]} instructions`,
    detail: `Problem: ${requireText(problem, "problem")}\n\nChange: ${requireText(change, "change")}`,
  });
}

export function improvementApplied(db, record, { as, id }) {
  requireRole(as, ["fine-tuning"], "improvement applied");
  const m = find(db.approvals, id, "improvement");
  if (m.type !== "improvement" || m.status !== "approved") fail(`${m.id} is not an approved improvement.`);
  if (m.applied) fail(`${m.id} was already applied.`);
  m.applied = true;
  record({ agent: as, type: "improvement", text: `Applied the improvement to ${NAMES[m.agent]}`, approval: m.id });
  return m;
}

export const canEditAgent = (db, agent) =>
  db.approvals.some((a) => a.type === "improvement" && a.status === "approved" && !a.applied && a.agent === agent);

// ---------- Activity ----------

export function reportNow(db, record, { as, text, task }) {
  requireRole(as, AGENTS, "now");
  const content = requireText(text, "text").slice(0, 200);
  const id = task ? find(db.tasks, task, "task").id : db.agents[as].task;
  Object.assign(db.agents[as], { doing: content, task: id });
  record({ agent: as, type: "activity", text: content, task: id ?? undefined });
}

export function useAsset(db, record, { as, file, task, slug }) {
  requireRole(as, AGENTS, "asset use");
  const asset = listAssets(slug).find((a) => a.file === file) ?? fail(`"${file}" is not in the assets. See \`asset list\`.`);
  const id = task ? find(db.tasks, task, "task").id : null;
  db.assetsUsed.push({ source: asset.source, file, agent: as, task: id, at: now() });
  record({ agent: as, type: "asset", text: `Used the asset ${file}`, task: id ?? undefined });
}

export function agentJoined(db, record, { agent, instance, session }) {
  const a = db.agents[agent];
  const alreadyActive = Object.keys(a.sessions).length > 0;
  a.sessions[instance] = { since: now(), session };
  if (!alreadyActive) Object.assign(a, { doing: null, task: null });
  if (agent !== "executive") record({ agent, type: "joined", text: "Started working" });
}

export function agentLeft(db, record, { agent, instance, text }) {
  const a = db.agents[agent];
  if (!a.sessions[instance]) return;
  delete a.sessions[instance];
  if (!Object.keys(a.sessions).length) Object.assign(a, { doing: null, task: null });
  if (agent !== "executive") record({ agent, type: "left", text: text ? summarize(text) : "Finished working" });
}

/** Releases stuck agents (from an ended session or, without `session`, all of them). */
export function releaseAgents(db, session) {
  let total = 0;
  for (const a of Object.values(db.agents)) {
    for (const [id, s] of Object.entries(a.sessions)) {
      if (!session || s.session === session) {
        delete a.sessions[id];
        total += 1;
      }
    }
    if (!Object.keys(a.sessions).length) Object.assign(a, { doing: null, task: null });
  }
  return total;
}

export function summarize(text, limit = 280) {
  const clean = String(text).replace(/[#*`>|]+/g, " ").replace(/\s+/g, " ").trim();
  return clean.length > limit ? clean.slice(0, limit - 1).trimEnd() + "…" : clean;
}

/** Short text summary, for the agents to read. */
export function describe(db) {
  const { project } = db;
  const lines = [`Project: ${project.name} (${project.slug})`, `Code: ${project.path ?? "no folder"}`];
  if (project.description) lines.push(`Description: ${project.description}`);
  const open = db.requests.filter((d) => !["done", "canceled"].includes(d.stage));
  lines.push("", open.length ? "Open requests:" : "No open requests.");
  for (const d of open) {
    lines.push(`- ${d.id} [${d.stage}${d.direct ? ", direct" : ""}] ${d.title}`);
    for (const t of db.tasks.filter((x) => x.request === d.id)) {
      const extras = [t.depends.length && `depends on ${t.depends.join(", ")}`, t.returns && `returned ${t.returns}x`, t.branch && `branch ${t.branch}`].filter(Boolean);
      lines.push(`  - ${t.id} [${t.status}] ${t.title}${extras.length ? ` (${extras.join("; ")})` : ""}`);
    }
  }
  const pending = db.approvals.filter((a) => a.status === "pending");
  if (pending.length) lines.push("", "Waiting for the operator:", ...pending.map((a) => `- ${a.id} [${a.type}] ${a.title}`));
  const improvements = db.approvals.filter((a) => a.type === "improvement" && a.status === "approved" && !a.applied);
  if (improvements.length) lines.push("", "Improvements approved but not applied yet:", ...improvements.map((a) => `- ${a.id} agent ${a.agent}`));
  return lines.join("\n");
}
