// The timeline: one lane per agent. Shows who worked when, on what, and how long the work waited for you.
import { duration, h, nameOf, timeOf } from "./base.js";

const GAP = 4 * 60000; // with nobody working for longer than this, the axis is shortened
const WINDOW = 3 * 3600000; // working time shown
const GAP_WIDTH = 2.4; // % of the axis for each gap
const ms = (iso) => new Date(iso).getTime();

/** Work periods, from "joined" to "left". */
function periods(db, events, now) {
  const open = {};
  const out = [];
  for (const e of events) {
    if (e.type === "joined") (open[e.agent] ??= []).push({ agent: e.agent, from: ms(e.at), task: null, result: null });
    const own = open[e.agent];
    if (!own?.length) continue;
    let current = own.at(-1);
    // One session can go through several tasks: each one is a stretch.
    if (e.task && current.task && (e.task !== current.task || current.result || (e.type === "task-start" && current.submitted))) {
      out.push({ ...current, to: current.last });
      current = { agent: e.agent, from: ms(e.at), task: null, result: null };
      own[own.length - 1] = current;
    }
    if (e.task) {
      current.task = e.task;
      current.last = ms(e.at);
    }
    if (e.type === "task-submit") current.submitted = true;
    if (e.type === "task-approve") current.result = "approved";
    if (e.type === "task-return") current.result = "returned";
    if (e.type === "task-block") current.result = "blocked";
    if (e.type === "left") out.push({ ...own.shift(), to: ms(e.at) });
  }
  // Without "left": working right now, or the session crashed and does not count as a period.
  for (const [agent, list] of Object.entries(open)) {
    const live = Object.keys(db.agents[agent]?.sessions ?? {}).length;
    for (const p of live ? list.slice(-live) : []) out.push({ ...p, to: now, live: true, task: p.task ?? db.agents[agent].task });
  }
  return out;
}

/** Joins the periods into continuous blocks and returns the function time -> position in %. */
function buildAxis(items) {
  let blocks = [];
  for (const p of items.toSorted((a, b) => a.from - b.from)) {
    const last = blocks.at(-1);
    if (last && p.from - last.to <= GAP) last.to = Math.max(last.to, p.to);
    else blocks.push({ from: p.from, to: Math.max(p.to, p.from + 1000) });
  }
  let total = 0;
  let first = blocks.length;
  while (first > 0 && total < WINDOW) total += blocks[--first].to - blocks[first].from;
  const cut = first > 0;
  blocks = blocks.slice(first);
  total = blocks.reduce((sum, b) => sum + b.to - b.from, 0);
  const gap = blocks.length > 1 ? Math.min(GAP_WIDTH, 30 / (blocks.length - 1)) : 0;
  const usable = 100 - gap * (blocks.length - 1);
  let x = 0;
  for (const b of blocks) {
    b.x = x;
    b.w = ((b.to - b.from) / total) * usable;
    x += b.w + gap;
  }
  const position = (t) => {
    for (const [i, b] of blocks.entries()) {
      if (t <= b.to) return t < b.from ? (i ? b.x - gap / 2 : 0) : b.x + ((t - b.from) / (b.to - b.from)) * b.w;
    }
    return 100;
  };
  return { blocks, position, gap, cut, total };
}

function ticks({ blocks, total }) {
  const step = [60000, 2 * 60000, 5 * 60000, 10 * 60000, 15 * 60000, 30 * 60000, 3600000].find((p) => total / p <= 9) ?? 3600000;
  const out = [];
  for (const b of blocks) {
    for (let t = Math.ceil(b.from / step) * step; t <= b.to; t += step) out.push(t);
  }
  return out;
}

export function timeline(db, events, { openTask, openApproval }) {
  const now = Date.now();
  const items = periods(db, events, now);
  if (!items.length) return null;
  const axis = buildAxis(items);
  const { position, blocks } = axis;
  const start = blocks[0].from;
  const bar = (from, to, className, tip, text, onclick) => {
    const x = position(from);
    return h("span", { class: `bar ${className}${onclick ? " clickable" : ""}`, title: tip, onclick, style: { left: `${x}%`, width: `${Math.max(position(to) - x, 0)}%` } }, text && h("i", {}, text));
  };

  const lanes = [];
  const waits = db.approvals.filter((a) => a.status !== "canceled" && ms(a.answeredAt ?? now) >= start);
  if (waits.length) {
    lanes.push(["operator", waits.map((a) => {
      const from = Math.max(ms(a.createdAt), start);
      const to = a.answeredAt ? ms(a.answeredAt) : now;
      const verb = a.status === "pending" ? "waiting for you for" : "waited";
      return bar(from, to, "waiting", `${a.title}\n${verb} ${duration(to - ms(a.createdAt))}`, null, () => openApproval(a));
    })]);
  }
  for (const agent of ["po", "pm", "developer", "qa", "fine-tuning"]) {
    const own = items.filter((p) => p.agent === agent && p.to >= start);
    if (!own.length) continue;
    lanes.push([agent, own.map((p) => {
      const task = db.tasks.find((t) => t.id === p.task);
      const labeled = ["developer", "qa"].includes(agent);
      const tip = [task ? `${task.id} ${task.title}` : nameOf(agent), `${timeOf(p.from)} to ${p.live ? "now" : timeOf(p.to)}, ${duration(p.to - p.from)}`, p.result && `${nameOf(agent)} ${p.result}`].filter(Boolean).join("\n");
      return bar(p.from, p.to, [agent, p.result, p.live && "live"].filter(Boolean).join(" "), tip, labeled && task ? task.id : null, task && (() => openTask(task)));
    })]);
  }

  const totalOf = (agent) => items.filter((p) => p.agent === agent).reduce((sum, p) => sum + p.to - p.from, 0);
  const spoken = ["po", "pm", "developer", "qa", "fine-tuning"].filter(totalOf).map((a) => `${nameOf(a)} ${duration(totalOf(a))}`).join(", ");
  return h("section", { class: "timeline", "aria-label": "Timeline" },
    h("header", {},
      h("h2", {}, "Timeline"),
      h("ul", { class: "legend", "aria-hidden": "true" },
        [items.some((p) => p.live) && ["live", "Now"], ["developer", "Building"], ["qa approved", "QA approved"], ["qa returned", "QA returned"], ["waiting", "Waiting for you"]].filter(Boolean).map(([c, t]) => h("li", {}, h("i", { class: c }), t)))),
    h("p", { class: "sr-only" }, `Working time: ${spoken}. The details are in Tasks and History.`),
    h("div", { class: "scroll", "aria-hidden": "true" },
      h("div", { class: "axis" },
        h("div", { class: "names" }, lanes.map(([a]) => h("span", {}, nameOf(a)))),
        h("div", { class: "track" },
          blocks.slice(1).map((b, i) => h("span", { class: "gap", title: `${duration(b.from - blocks[i].to)} with no agent working`, style: { left: `${blocks[i].x + blocks[i].w}%`, width: `${axis.gap}%` } })),
          ticks(axis).map((t) => h("span", { class: "tick", style: { left: `${position(t)}%` } }, h("small", {}, timeOf(t)))),
          lanes.map(([, bars]) => h("div", { class: "lane" }, bars))))),
    axis.cut && h("p", { class: "hint" }, "Showing the last 3 hours of work."));
}
