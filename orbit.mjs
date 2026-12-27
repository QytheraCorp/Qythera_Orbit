#!/usr/bin/env node
import fs from "node:fs";
import { parseArgs } from "node:util";
import { HELP, TASK_ACTIONS } from "./core/commands.mjs";
import * as d from "./core/data.mjs";
import * as p from "./core/project.mjs";
import * as r from "./core/rules.mjs";

const text = { type: "string" };
const flag = { type: "boolean" };
const OPTIONS = {
  project: text, as: text, name: text, description: text, title: text, brief: text, requirements: text,
  summary: text, reason: text, request: text, criteria: text, depends: text, branch: text, note: text,
  task: text, agent: text, problem: text, change: text, port: text, arch: text, lang: text, framework: text, extras: text,
  direct: flag, approve: flag, reject: flag, json: flag, desktop: flag, help: { ...flag, short: "h" }, "no-dashboard": flag,
};

const readInput = () => fs.readFileSync(0, "utf8");
const say = (t) => console.log(t);

async function hook() {
  let data;
  try {
    const { handleHook } = await import("./core/guard.mjs");
    data = JSON.parse(readInput());
    const output = handleHook(data);
    if (output) say(JSON.stringify(output));
  } catch (e) {
    // A failed record does not stop the work. The guard, if it fails, asks the operator.
    if (data?.hook_event_name === "PreToolUse" && (d.AGENTS.includes(data.agent_type) || d.sessionProject(data.session_id))) {
      say(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: `The Orbit guard failed: ${e.message}` } }));
    } else if (!(e instanceof d.OrbitError)) console.error(`Orbit: ${e.message}`);
  }
}

/** Called by Claude Code to draw the status line. An error here must not clutter the conversation. */
function statusline() {
  try {
    say(p.statusLine(JSON.parse(readInput()).session_id, Number(process.env.COLUMNS) || undefined));
  } catch {}
}

function readPort(value) {
  const port = Number(value ?? 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new d.OrbitError("--port must be a number between 1 and 65535.");
  return port;
}

/** Turns the current Claude Code session into the Executive (used by the /orbit skill, on Desktop). */
async function connect(target, as) {
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  if (!session) throw new d.OrbitError("`connect` only works inside a Claude Code session. In a terminal, use: orbit start");
  if (as !== "executive") throw new d.OrbitError("`connect` belongs to the Executive: use --as executive.");
  const { context, executiveRole, noProject } = await import("./core/guard.mjs");
  // Opened with --agent, the session already has the Executive's instructions.
  const role = process.env.ORBIT_NO_PROJECT || process.env.ORBIT_PROJECT ? "" : `${executiveRole()}\n\n---\n\n`;
  const previous = d.sessionProject(session);
  if (!target && !previous) return say(role + noProject());
  const { slug } = target ? p.resolve(target) : { slug: previous };
  if (previous && previous !== slug && d.listProjects().includes(previous)) d.change(previous, (db) => r.releaseAgents(db, session));
  d.useProject(slug);
  d.linkSession(session, slug);
  d.change(slug, (db, record) => r.agentJoined(db, record, { agent: "executive", instance: session, session }));
  // Once per conversation. When the project changes, the status line link follows.
  const dashboard = process.env.ORBIT_DASHBOARD;
  if (dashboard && !previous) p.openInBrowser(`${dashboard}#/${slug}`);
  say(role + context(slug, "executive") + (dashboard ? "\n\nThe operator already sees the dashboard: it opened in the browser, and the link is in Claude Code's status line. No need to repeat the address." : ""));
}

async function main() {
  const [first] = process.argv.slice(2);
  if (first === "hook") return hook();
  if (first === "statusline") return statusline();

  const { values: o, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true });
  const fromInput = Object.keys(o).filter((k) => o[k] === "-");
  if (fromInput.length > 1) throw new d.OrbitError("Only one option can read from standard input.");
  for (const k of fromInput) o[k] = readInput();

  const [group, action, target] = positionals;
  if (group === "help" || o.help) return say(HELP);
  const as = o.as ?? "operator";
  const command = `${group} ${action ?? ""}`.trim();
  const open = async ({ slug, isNew, message }) => {
    if (isNew && o.arch) await p.scaffold(slug, o);
    return p.start(slug, { desktop: o.desktop, dashboard: !o["no-dashboard"], port: o.port && readPort(o.port), message });
  };

  // ---------- Operator ----------
  if (!group) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return say(HELP);
    return open({});
  }
  // A command never has a space: this is a sentence with what to build.
  if (/\s/.test(group.trim())) {
    if (as !== "operator") throw new d.OrbitError(`Unknown command: ${group}. See: orbit help`);
    return open(p.resolve(group));
  }
  if (group === "start") return open(p.resolve(action ?? o.project));
  if (group === "move") {
    const slug = target ? action : d.activeProject(o.project);
    if (!d.listProjects().includes(slug)) throw new d.OrbitError(`No project called "${slug}". See the names with: orbit projects`);
    const destination = p.move(slug, target ?? action);
    return say(`${d.readDb(slug).project.name} is now at ${p.shorten(destination)}`);
  }
  if (group === "new") {
    const slug = p.register(action, { name: o.name, description: o.description, create: true });
    d.useProject(slug);
    if (o.arch) await p.scaffold(slug, o);
    return say(`Project created: ${slug}\nMaterials for the agents: projects/${slug}/assets\nTo begin: orbit start ${slug}`);
  }
  if (group === "projects") {
    return say(d.listProjects().map((s) => `${s}  ${p.describeLocation(d.readDb(s).project.path)}`).join("\n") || 'No projects yet. Begin with: orbit "what you want to build"');
  }
  if (group === "use") {
    d.useProject(action);
    return say(`Active project: ${action}`);
  }
  if (group === "demo") {
    (await import("./core/demo.mjs")).createDemo();
    return say("Created projects/example with simulated data. See it with: orbit dashboard");
  }
  if (group === "dashboard") {
    const port = readPort(o.port);
    await (await import("./core/server.mjs")).openDashboard(port);
    if (process.stdout.isTTY) p.openInBrowser(`http://localhost:${port}`);
    return say(`Dashboard at http://localhost:${port} (Ctrl+C to close)`);
  }
  if (group === "connect") return connect(action, as);

  // ---------- Active project ----------
  const slug = d.activeProject(o.project);
  if (group === "status") {
    const db = d.readDb(slug);
    return say(o.json ? JSON.stringify(db, null, 2) : r.describe(db));
  }
  if (group === "scaffold") {
    if (!["operator", "developer"].includes(as)) throw new d.OrbitError("scaffold: only developer creates the codebase.");
    if (as !== "operator" && !o.arch) throw new d.OrbitError("Missing --arch.");
    await p.scaffold(slug, o);
    return say("Codebase created. Read its AGENTS.md before going on.");
  }
  if (command === "approval list") {
    const pending = d.readDb(slug).approvals.filter((a) => a.status === "pending");
    return say(pending.map((a) => `${a.id} [${a.type}] ${a.title}\n${a.detail}`).join("\n\n") || "Nothing waiting for the operator.");
  }
  if (command === "request show" || command === "task show") {
    const item = d.readDb(slug)[`${group}s`].find((x) => x.id === target?.toUpperCase());
    if (!item) throw new d.OrbitError(`Could not find ${target ?? "the item (missing id)"}.`);
    return say(JSON.stringify(item, null, 2));
  }
  if (command === "asset list") {
    return say(d.listAssets(slug).map((a) => `[${a.source}] ${a.file} -> ${a.path}`).join("\n") || "No assets.");
  }

  const mutate = (fn, extra) => () => d.change(slug, (db, record) => fn(db, record, { ...o, as, id: target, response: o.note, ...extra }));
  const commands = {
    "request new": mutate(r.newRequest),
    "request scope": mutate(r.sendScope),
    "request deliver": mutate(r.deliverRequest),
    "request cancel": mutate(r.cancelRequest),
    "task new": mutate(r.newTask),
    "approval answer": mutate(r.answerApproval),
    "improvement propose": mutate(r.proposeImprovement),
    "improvement applied": mutate(r.improvementApplied),
    "asset use": mutate(r.useAsset, { file: target, slug }),
    ...Object.fromEntries(TASK_ACTIONS.map((name) => [`task ${name}`, mutate(r.moveTask, { action: name })])),
  };

  if (group === "now") {
    mutate(r.reportNow, { text: action })();
    return say("ok");
  }
  if (command === "agents release") return say(`${d.change(slug, (db) => r.releaseAgents(db))} agent(s) released.`);
  if (!Object.hasOwn(commands, command)) throw new d.OrbitError(`Unknown command: ${command}. See: orbit help`);
  const item = commands[command]();
  say(item?.id ? `${item.id}: ${item.status ?? item.stage}${item.title ? ` (${item.title})` : ""}` : "ok");
}

main().catch((e) => {
  const known = e instanceof d.OrbitError || String(e.code).startsWith("ERR_PARSE_ARGS");
  console.error(known ? `Error: ${e.message}` : e);
  process.exitCode = 1;
});
