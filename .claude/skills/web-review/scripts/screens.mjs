#!/usr/bin/env node
// Photographs a page at several widths and points out common problems. No dependencies: it talks to Chrome through its own protocol.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: o, positionals: [url] } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" }, widths: { type: "string", default: "375,768,1440" }, wait: { type: "string", default: "500" },
    dark: { type: "boolean" }, "reduced-motion": { type: "boolean" },
  },
});
const quit = (m) => {
  console.error(m);
  process.exit(1);
};
if (!/^https?:\/\//.test(url ?? "")) quit("Usage: screens.mjs <http://...> [--out folder] [--widths 375,768,1440] [--wait ms] [--dark] [--reduced-motion]");
const widths = o.widths.split(",").map(Number);
if (widths.some((w) => !(w >= 200 && w <= 4000))) quit("--widths: use numbers between 200 and 4000, separated by commas.");
const dir = path.resolve(o.out ?? fs.mkdtempSync(path.join(os.tmpdir(), "screens-")));
fs.mkdirSync(dir, { recursive: true });

const inPath = (name) => (process.env.PATH ?? "").split(path.delimiter).map((p) => path.join(p, name));
const chrome = [
  process.env.CHROME_PATH, ...["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].flatMap(inPath),
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].find((p) => p && fs.existsSync(p));
if (!chrome) quit("Could not find Chrome or Chromium. Set CHROME_PATH.");

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-"));
const child = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--mute-audio",
  // Without this, the tabs that are not in front run in slow motion.
  "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const timeout = setTimeout(() => {
  child.kill();
  quit("It took more than 60 seconds. Did the page load?");
}, 60000);

const address = await new Promise((ok) => {
  let text = "";
  child.stderr.on("data", (d) => {
    text += d;
    const m = text.match(/DevTools listening on (ws:\S+)/);
    if (m) ok(m[1]);
  });
  child.on("exit", () => quit(`Chrome did not open.\n${text.slice(-600)}`));
});
const ws = new WebSocket(address);
await new Promise((ok) => ws.addEventListener("open", ok));
let lastId = 0;
const waiting = new Map();
const listeners = new Map();
ws.addEventListener("message", ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) {
    const { ok, fail } = waiting.get(m.id);
    waiting.delete(m.id);
    m.error ? fail(new Error(m.error.message)) : ok(m.result);
  } else listeners.get(m.sessionId)?.(m.method, m.params);
});
const send = (method, params = {}, sessionId) =>
  new Promise((ok, fail) => {
    waiting.set(++lastId, { ok, fail });
    ws.send(JSON.stringify({ id: lastId, method, params, sessionId }));
  });

// Runs inside the page.
function inspect() {
  const describe = (el) => `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}>`;
  const isVisible = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
  const all = [...document.body.querySelectorAll("*")].filter(isVisible);
  const width = document.documentElement.clientWidth;
  const scrolls = document.documentElement.scrollWidth > width + 1;

  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (color) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const blend = (c, bg) => [0, 1, 2].map((i) => c[i] * c[3] + bg[i] * (1 - c[3])).concat(1);
  const luminance = (c) => c.slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const backgroundOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== "none") return null;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((bg, c) => blend(c, bg), matchMedia("(prefers-color-scheme: dark)").matches && getComputedStyle(document.documentElement).colorScheme.includes("dark") ? [18, 18, 18, 1] : [255, 255, 255, 1]);
  };
  const contrast = [];
  for (const el of all) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || el.closest("[disabled], [aria-disabled=true], svg")) continue;
    const s = getComputedStyle(el);
    const bg = backgroundOf(el);
    if (!bg) continue;
    const [a, b] = [luminance(blend(rgba(s.color), bg)), luminance(bg)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const px = parseFloat(s.fontSize);
    const minimum = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < minimum) contrast.push(`${describe(el)} "${el.textContent.trim().slice(0, 30)}" ${ratio.toFixed(1)}:1 (minimum ${minimum}:1)`);
  }
  const unnamed = all.filter((el) => el.matches("button, a[href], input:not([type=hidden]), select, textarea") &&
    !(el.innerText?.trim() || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.title || el.labels?.length || el.querySelector("img[alt]:not([alt='']), svg title") || (el.matches("[type=submit], [type=button]") && el.value)));
  return {
    height: document.documentElement.scrollHeight,
    findings: {
      "Phone": document.querySelector("meta[name=viewport]") ? [] : ["missing <meta name=\"viewport\">: on phones the page appears shrunk"],
      "Sideways scrolling": scrolls ? all.filter((el) => el.getBoundingClientRect().right > width + 1).slice(-5).map((el) => `${describe(el)} reaches ${Math.round(el.getBoundingClientRect().right)} px`) : [],
      "Low contrast": [...new Set(contrast)],
      "Image without alt": all.filter((el) => el.matches("img:not([alt])")).map((el) => `${describe(el)} ${el.src.slice(-50)}`),
      "Control without a name": unnamed.map(describe),
      "Main title": document.querySelectorAll("h1").length === 1 ? [] : [`the page has ${document.querySelectorAll("h1").length} <h1>`],
    },
  };
}

async function photograph(width) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const cdp = (m, p) => send(m, p, sessionId);
  const errors = [];
  let loaded;
  const load = new Promise((ok) => (loaded = () => ((loaded = null), ok())));
  listeners.set(sessionId, (method, p) => {
    if (method === "Page.loadEventFired") loaded?.();
    if (method === "Runtime.exceptionThrown") errors.push(p.exceptionDetails.exception?.description?.split("\n")[0] ?? p.exceptionDetails.text);
    if (method === "Runtime.consoleAPICalled" && p.type === "error") errors.push(p.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
    if (method === "Network.responseReceived" && p.response.status >= 400) errors.push(`${p.response.status} ${p.response.url}`);
  });
  await Promise.all([cdp("Page.enable"), cdp("Runtime.enable"), cdp("Network.enable")]);
  const viewport = width < 600 ? 812 : 900;
  await Promise.all([
    cdp("Emulation.setDeviceMetricsOverride", { width, height: viewport, deviceScaleFactor: 1, mobile: width < 600 }),
    cdp("Emulation.setFocusEmulationEnabled", { enabled: true }),
  ]);
  await cdp("Emulation.setEmulatedMedia", { features: [
    { name: "prefers-color-scheme", value: o.dark ? "dark" : "light" },
    { name: "prefers-reduced-motion", value: o["reduced-motion"] ? "reduce" : "no-preference" },
  ] });
  const { errorText } = await cdp("Page.navigate", { url });
  if (errorText) throw new Error(`${url}: ${errorText}`);
  await Promise.race([load, new Promise((ok) => setTimeout(ok, 10000)).then(() => loaded && errors.push("the page did not finish loading in 10 s"))]);
  const evaluate = async (expression) => (await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
  // Goes through the page to load late images and trigger whatever depends on scrolling.
  await evaluate(`(async () => { await document.fonts.ready; for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 12000); y += innerHeight * 0.8) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, ${Number(o.wait) || 0})); })()`);
  const { height, findings } = await evaluate(`(${inspect})()`);
  const { data } = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(height, 6000), scale: 1 } });
  const file = path.join(dir, `screen-${width}${o.dark ? "-dark" : ""}${o["reduced-motion"] ? "-reduced" : ""}.png`);
  fs.writeFileSync(file, Buffer.from(data, "base64"));
  return { width, file, cut: height > 6000, findings: { ...findings, "Errors and requests": [...new Set(errors)] } };
}

let exitCode = 0;
try {
  for (const { width, file, cut, findings } of await Promise.all(widths.map(photograph))) {
    console.log(`\n${width} px  ${file}${cut ? "  (only the first 6000 px)" : ""}`);
    const found = Object.entries(findings).filter(([, l]) => l.length);
    for (const [title, list] of found) {
      console.log(`  ${title}: ${list.length}`);
      for (const x of list.slice(0, 8)) console.log(`    ${x}`);
      if (list.length > 8) console.log(`    and ${list.length - 8} more`);
    }
    if (!found.length) console.log("  Nothing found by the automatic checks. You still need to look at the image.");
  }
} catch (e) {
  console.error(`Failed: ${e.message}`);
  exitCode = 1;
}
clearTimeout(timeout);
child.removeAllListeners("exit");
child.kill();
await Promise.race([new Promise((ok) => child.once("exit", ok)), new Promise((ok) => setTimeout(ok, 3000))]);
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
process.exit(exitCode);
