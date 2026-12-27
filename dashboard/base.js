// Screen helpers. All text goes in as text, never as HTML: the data comes from the agents.
export function h(tag, attributes = {}, ...children) {
  const el = document.createElement(tag);
  apply(el, attributes);
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export function s(tag, attributes = {}, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  apply(el, attributes);
  el.append(...children);
  return el;
}

function apply(el, attributes) {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on")) el.addEventListener(name.slice(2), value);
    else if (name === "style") Object.assign(el.style, value);
    else el.setAttribute(name, value === true ? "" : value);
  }
}

export const NAMES = {
  operator: "You",
  executive: "Executive",
  po: "PO",
  pm: "PM",
  developer: "Developer",
  qa: "QA",
  "fine-tuning": "Fine Tuning",
};
export const nameOf = (agent) => NAMES[agent] ?? agent;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });
const full = new Intl.DateTimeFormat("en", { dateStyle: "long", timeStyle: "short", hourCycle: "h23" });
const clock = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const weekday = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" });

export const timeOf = (iso) => clock.format(new Date(iso));

export function ago(iso) {
  const seconds = Math.round((new Date(iso) - Date.now()) / 1000);
  if (seconds > -60) return "just now";
  if (seconds > -3600) return relative.format(Math.round(seconds / 60), "minute");
  if (seconds > -86400) return relative.format(Math.round(seconds / 3600), "hour");
  return relative.format(Math.round(seconds / 86400), "day");
}

export function time(iso, withClock = false) {
  return h("time", { datetime: iso, title: full.format(new Date(iso)) }, withClock ? timeOf(iso) : ago(iso));
}

export function dayOf(iso) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return weekday.format(date);
}

export function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toLocaleString("en", { maximumFractionDigits: 1 })} MB`;
}

export function duration(ms) {
  const min = Math.round(ms / 60000);
  if (min < 1) return "under 1 min";
  if (min < 60) return `${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return min % 60 ? `${hours} h ${min % 60} min` : `${hours} h`;
  const days = Math.round(hours / 24);
  return `${days} ${days > 1 ? "days" : "day"}`;
}

// ---------- Text written by the agents ----------

const sentence = (t) => (t === t.toUpperCase() ? (t[0] + t.slice(1).toLowerCase()).replace(/\bqa\b/g, "QA") : t);

// Capitalizes only ordinary words: paths, branches and code stay as they are.
const capitalize = (t) => (/^(?!(?:npm|npx|node|git)\b)\p{Ll}+[\s,.;:]/u.test(t) ? t[0].toUpperCase() + t.slice(1) : t);

/** Splits a text into sections: "Label:" at the start of a line becomes a heading; "- " becomes an item. */
export function sections(text) {
  // Some texts come in a single block, with LABELS IN CAPITALS in the middle.
  const lines = String(text ?? "").replace(/([.!?)]) (?=[A-ZÀ-Ý]{2}[A-ZÀ-Ý ]{2,40}: )/g, "$1\n").split("\n").map((l) => l.trim()).filter(Boolean);
  const out = [{ title: null, items: [] }];
  for (const line of lines) {
    const item = line.match(/^[-*•]\s+(.*)/);
    const label = !item && line.match(/^([A-ZÀ-Ý][^:.;()`/]{2,44}):(?:\s+(.*))?$/);
    if (label) out.push({ title: sentence(label[1]), items: label[2] ? [{ text: capitalize(label[2]) }] : [] });
    else out.at(-1).items.push(item ? { text: item[1], bullet: true } : { text: line });
  }
  return out.filter((x) => x.title || x.items.length);
}

const withCode = (t) => t.split(/`([^`]+)`/).map((part, i) => (i % 2 ? h("code", {}, part) : part));

function body(items) {
  const blocks = [];
  for (const i of items) {
    if (!i.bullet) blocks.push(h("p", {}, withCode(i.text)));
    else {
      if (blocks.at(-1)?.tagName !== "UL") blocks.push(h("ul", {}));
      blocks.at(-1).append(h("li", {}, ...withCode(i.text)));
    }
  }
  return blocks;
}

export const section = (x, tag = "h3") => h("section", {}, x.title && h(tag, {}, x.title), body(x.items));
export const formatted = (text) => h("div", { class: "text" }, sections(text).map((x) => section(x, "h4")));
