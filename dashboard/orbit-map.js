// The map: Executive in the center, those who plan on the first orbit, you and those who build on the second.
import { ago, h, nameOf, s } from "./base.js";

const C = { x: 300, y: 260 };
const R1 = { x: 130, y: 118 };
const R2 = { x: 235, y: 218 };
const point = (radius, degrees) => ({
  x: C.x + radius.x * Math.cos((degrees * Math.PI) / 180),
  y: C.y + radius.y * Math.sin((degrees * Math.PI) / 180),
});

const POSITIONS = {
  operator: { ...point(R2, 180), side: "below", linksTo: "executive" },
  executive: { ...C, side: "below", linksTo: null },
  po: { ...point(R1, -120), side: "left", linksTo: "executive" },
  pm: { ...point(R1, 0), side: "right", linksTo: "executive" },
  "fine-tuning": { ...point(R1, 120), side: "left", linksTo: "executive" },
  developer: { ...point(R2, -38), side: "right", linksTo: "pm" },
  qa: { ...point(R2, 38), side: "right", linksTo: "pm" },
};

export const working = (db, agent) => Object.keys(db.agents[agent].sessions).length;

export function activity(db, agent, events = []) {
  const count = working(db, agent);
  if (!count) {
    const last = events.findLast((e) => e.agent === agent);
    return last ? `Active ${ago(last.at)}` : "Not active yet";
  }
  const { doing, task } = db.agents[agent];
  const text = doing ?? (agent === "executive" ? "Talking to you" : "Starting");
  return `${task ? `${task}: ` : ""}${text}${count > 1 ? ` (${count} in parallel)` : ""}`;
}

export function orbitMap(db, events, pending, openAgent) {
  // On phones only the names stay, and the drawing loses the margin kept for the labels.
  const narrow = matchMedia("(max-width: 760px)").matches;
  const box = narrow ? { x: 20, y: 30, w: 560, h: 460 } : { x: 0, y: 30, w: 720, h: 460 };

  const svg = s("svg", { viewBox: `${box.x} ${box.y} ${box.w} ${box.h}`, "aria-hidden": "true" });
  const gradient = s("linearGradient", { id: "nebula", x1: 0, y1: 0, x2: 1, y2: 1 });
  for (const [at, color] of [["0", "#7C3AED"], ["0.5", "#4F46E5"], ["1", "#00C2FF"]]) gradient.append(s("stop", { offset: at, "stop-color": color }));
  svg.append(s("defs", {}, gradient));
  for (const r of [R1, R2]) svg.append(s("ellipse", { class: "ring", cx: C.x, cy: C.y, rx: r.x, ry: r.y }));

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const [agent, p] of Object.entries(POSITIONS)) {
    if (!p.linksTo) continue;
    const from = POSITIONS[p.linksTo];
    const waiting = agent === "operator" && pending > 0;
    const active = agent !== "operator" && working(db, agent) > 0;
    const d = `M${from.x} ${from.y}L${p.x} ${p.y}`;
    svg.append(s("path", { class: `edge${active ? " active" : ""}${waiting ? " waiting" : ""}`, d }));
    if (active && !still) {
      const signal = s("circle", { class: "traveler", r: 3.5 });
      signal.append(s("animateMotion", { dur: "2.8s", repeatCount: "indefinite", path: d }));
      svg.append(signal);
    }
  }
  svg.append(s("circle", { class: "core", cx: C.x, cy: C.y, r: 34, "stroke-width": 8 }));

  const el = h("div", { class: "map", role: "group", "aria-label": "Project agents" }, svg);
  for (const [agent, p] of Object.entries(POSITIONS)) {
    const you = agent === "operator";
    const active = !you && working(db, agent) > 0;
    const text = you ? (pending ? `${pending} ${pending > 1 ? "decisions" : "decision"}` : "Nothing pending") : activity(db, agent, events);
    const style = { left: `${((p.x - box.x) / box.w) * 100}%`, top: `${((p.y - box.y) / box.h) * 100}%` };
    const classes = ["agent", agent === "executive" && "center", you && "you", active && "active", you && pending && "waiting"].filter(Boolean).join(" ");
    const offset = p.side !== "below" ? 0 : agent === "executive" ? 42 : 18;
    el.append(
      h("button", { class: classes, type: "button", style, "aria-label": `${nameOf(agent)}. ${text}. View history`, "data-key": `agent-${agent}`, onclick: () => openAgent(agent) }, h("span", { class: "dot" })),
      h("div", { class: `label ${p.side}${active ? " active" : ""}`, "aria-hidden": "true", style: { ...style, top: `${((p.y + offset - box.y) / box.h) * 100}%` } }, h("strong", {}, nameOf(agent)), h("span", {}, text)),
    );
  }
  return el;
}
