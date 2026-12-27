// How a project is born and opened: find or register the folder, scaffold the codebase and open Claude Code.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as d from "./data.mjs";

const PORT = 4173;
// Pinned major version: the scaffold does not change from one project to the next without you knowing.
const AUTO_ARCHITECTURE = "auto-architecture@1";
const windows = process.platform === "win32";

export const shorten = (target) => (target?.startsWith(os.homedir() + path.sep) ? "~" + target.slice(os.homedir().length) : target);
const absolute = (text) => path.resolve(text.replace(/^~(?=$|[\\/])/, os.homedir()));
const isDir = (p) => fs.existsSync(p) && fs.statSync(p).isDirectory();
const isEmpty = (p) => !isDir(p) || fs.readdirSync(p).every((name) => name === ".git");
const { isInside } = d;

/** Where the code lives, to show to the operator. */
export function describeLocation(target) {
  if (!target) return "no code folder";
  if (!isDir(target)) return `${shorten(target)}, folder not found`;
  return isInside(d.PROJECTS_DIR, target) ? "inside Orbit" : shorten(target);
}

function freeSlug(name) {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "") || "project";
  let slug = base;
  for (let i = 2; fs.existsSync(d.projectDir(slug)); i++) slug = `${base}-${i}`;
  return slug;
}

const ownerOf = (dir) =>
  d.listProjects().find((slug) => {
    try {
      return d.readDb(slug).project.path === dir;
    } catch {
      return false; // one broken db does not prevent opening the others
    }
  });

/** Registers the folder as a project. `create` allows a folder that does not exist yet. */
export function register(input, { name, description, create = false } = {}) {
  if (!input) throw new d.OrbitError("Give the code folder. E.g. orbit new ~/Desktop/my-store");
  const dir = absolute(input);
  if (d.belongsToOrbit(dir)) {
    throw new d.OrbitError('This folder belongs to Orbit. To create a project inside it, describe what you want: orbit "a website for a bakery"');
  }
  const owner = ownerOf(dir);
  if (owner) throw new d.OrbitError(`This folder already belongs to project "${owner}". Open it with: orbit start ${owner}`);
  if (!isDir(dir)) {
    if (!create) throw new d.OrbitError(`The folder does not exist: ${dir}. To create it, use: orbit new ${input}`);
    fs.mkdirSync(dir, { recursive: true });
  }
  const slug = freeSlug(path.basename(dir));
  d.createProject({ slug, name: name || path.basename(dir), path: dir, description });
  return slug;
}

// Requests come in the operator's language. English and Portuguese ones lose the opening words:
// "I want a website for a bakery, with a menu" -> "Website for a bakery"
// "Quero um site para a padaria do Zé, com cardápio" -> "Site para a padaria do Zé"
const OPENING = /^(?:(?:i|i'd|we|want|need|would|like|to|please|can|you|let's|me|make|create|build|develop|design|an|the|a|eu|quero|queria|gostaria|preciso|vamos|pode|por favor|de|que|criar|crie|cria|fazer|faça|faz|desenvolver|desenvolva|montar|monte|construir|construa|um|uma|o)\s+)+/i;
const TRAILING = /(?:\s+(?:a|an|the|for|to|of|with|and|or|in|on|that|which|e|ou|o|as|os|um|uma|de|do|da|dos|das|em|no|na|com|para|pra|por|que|ao|à))+$/i;
function nameFromSentence(sentence) {
  const phrase = sentence.replace(OPENING, "").split(/[,.;:!?\n]/)[0].trim() || sentence;
  let name = "";
  for (const word of phrase.split(/\s+/)) {
    if (name && name.length + word.length >= 40) break;
    name += (name && " ") + word;
  }
  name = name.slice(0, 40).replace(TRAILING, "");
  return name[0].toUpperCase() + name.slice(1);
}

/** Creates the project from a sentence, with the code in projects/<name>/code. `move` takes it elsewhere later. */
function createFromSentence(sentence) {
  const name = nameFromSentence(sentence);
  const slug = freeSlug(name);
  const code = path.join(d.projectDir(slug), "code");
  d.createProject({ slug, name, description: sentence });
  fs.mkdirSync(code);
  // Its own repository: without it, a `git` run here would land in Orbit's repository.
  const git = (...args) => spawnSync("git", args, { cwd: code, stdio: "ignore" });
  git("init", "-b", "main");
  git("commit", "--allow-empty", "--no-gpg-sign", "-m", "Initial commit");
  d.change(slug, (db) => void (db.project.path = code));
  return slug;
}

/** Accepts a project name, a folder (registered on the spot) or a sentence with what to build. */
export function resolve(target) {
  if (target) {
    if (d.listProjects().includes(target)) return { slug: target, isNew: false };
    const dir = absolute(target);
    const owner = ownerOf(dir);
    if (owner) return { slug: owner, isNew: false };
    if (!isDir(dir)) {
      const looksLikePath = /^(?:[~.\\/]|[a-z]:[\\/])/i.test(target);
      if (/\S\s+\S/.test(target) && !looksLikePath) return { slug: createFromSentence(target.trim()), isNew: true, message: target.trim() };
      const names = d.listProjects().join(", ") || "none";
      throw new d.OrbitError(`No project or folder called "${target}". Projects: ${names}. To create one, describe it in a sentence, or use: orbit new <folder>`);
    }
    return { slug: register(target), isNew: true };
  }
  return { slug: ownerOf(process.cwd()) ?? d.activeProject(), isNew: false };
}

/** Takes the project code to another folder. Like `mv`: if the destination exists, it goes inside it. */
export function move(slug, input) {
  if (!input) throw new d.OrbitError("Give the destination. E.g. orbit move ~/Desktop");
  const { project, agents } = d.readDb(slug);
  const source = project.path;
  if (!source) throw new d.OrbitError(`Project "${slug}" has no code folder.`);
  // The Executive may be the one moving it, when the operator asks.
  const busy = Object.keys(agents).filter((a) => a !== "executive" && Object.keys(agents[a].sessions).length);
  if (busy.length) throw new d.OrbitError(`Agents are working on this project (${busy.join(", ")}). Move it when they finish.`);

  let destination = absolute(input);
  if (d.belongsToOrbit(destination)) throw new d.OrbitError("Choose a destination outside the Orbit folder.");
  if (isDir(source)) {
    if (isDir(destination)) destination = path.join(destination, isInside(d.PROJECTS_DIR, source) ? slug : path.basename(source));
    if (fs.existsSync(destination)) throw new d.OrbitError(`Already exists: ${destination}`);
    if (isInside(source, destination)) throw new d.OrbitError("The destination is inside the project folder itself.");
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    try {
      fs.renameSync(source, destination);
    } catch (e) {
      if (e.code !== "EXDEV") throw e;
      // Another disk: copy everything and only then delete the source.
      fs.cpSync(source, destination, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true, errorOnExist: true, force: false });
      fs.rmSync(source, { recursive: true });
    }
  } else if (!isDir(destination)) {
    throw new d.OrbitError(`The code folder is not at ${source}. Give its current location.`);
  } else {
    const owner = ownerOf(destination);
    if (owner) throw new d.OrbitError(`This folder already belongs to project "${owner}".`);
  }
  d.change(slug, (db) => void (db.project.path = destination));
  return destination;
}

// On Windows, `claude` and `npx` are .cmd files and go through the shell, which does not separate the arguments by itself.
const forShell = (arg) => (/^[\w.,=@/\\:-]+$/.test(arg) ? arg : `"${arg.replace(/["%\r\n]/g, " ")}"`);

const run = (command, args, options) =>
  new Promise((ok, fail) => {
    const p = spawn(command, options.shell ? args.map(forShell) : args, { stdio: "inherit", ...options });
    p.on("error", fail).on("exit", (code) => ok(code ?? 1));
  });

/** Creates the codebase with auto-architecture. Only in an empty folder; without `arch`, it asks. */
export async function scaffold(slug, { arch, lang, framework, extras }) {
  const { path: code } = d.readDb(slug).project;
  if (!code) throw new d.OrbitError("This project has no code folder.");
  if (!isEmpty(code)) throw new d.OrbitError(`The folder ${code} is not empty. auto-architecture only scaffolds into an empty folder.`);
  const args = ["--yes", AUTO_ARCHITECTURE, ".", "--no-update-check"];
  if (arch) {
    args.push("--arch", arch, "--lang", lang ?? "ts", "--framework", framework ?? (arch === "mvc" ? "express" : "fastify"));
    args.push("--extras", extras ?? "eslint,env,ai", "--ai", "claude", "-y");
  }
  const exitCode = await run("npx", args, { cwd: code, shell: windows });
  if (exitCode) throw new d.OrbitError(`auto-architecture exited with code ${exitCode}. The folder is still registered as a project.`);
}

// ---------- Opening ----------

async function dashboardIsUp(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/projects`, { signal: AbortSignal.timeout(1500) });
    return Array.isArray((await r.json()).projects);
  } catch {
    return false;
  }
}

/** Starts the dashboard, or reuses the one already open. When no port is asked for, skips those taken by other programs. */
async function ensureDashboard(requested) {
  const { openDashboard } = await import("./server.mjs");
  for (let port = requested ?? PORT; port < (requested ?? PORT) + (requested ? 1 : 10); port++) {
    try {
      return { server: await openDashboard(port), url: `http://localhost:${port}/` };
    } catch (e) {
      if (!(e instanceof d.OrbitError)) throw e;
      if (await dashboardIsUp(port)) return { server: null, url: `http://localhost:${port}/` };
    }
  }
  if (requested) throw new d.OrbitError(`Port ${requested} is in use by another program. Drop --port or choose another.`);
  return { server: null }; // without a dashboard, the work goes on
}

export function openInBrowser(url) {
  const [command, ...args] = process.platform === "darwin" ? ["open", url] : windows ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

/** Desktop does not take --add-dir: the code folder goes into Orbit's local permissions. */
function allowDir(dir) {
  const file = path.join(d.ROOT, ".claude", "settings.local.json");
  let config = {};
  if (fs.existsSync(file)) {
    try {
      config = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      throw new d.OrbitError(".claude/settings.local.json is not valid JSON. Fix the file and try again.");
    }
  }
  const dirs = config.permissions?.additionalDirectories ?? [];
  if (dirs.includes(dir)) return false;
  config.permissions = { ...config.permissions, additionalDirectories: [...dirs, dir] };
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  return true;
}

/** Opens Claude Code as the Executive. Without `slug`, the Executive asks what to do and links the conversation to a project. */
export async function start(slug, { desktop = false, dashboard = true, port, message } = {}) {
  const project = slug ? d.readDb(slug).project : null;
  // Only the chosen project's folder: Claude Code asks whether to trust each outside folder, every time it opens.
  const external = project?.path && isDir(project.path) && !isInside(d.ROOT, project.path) ? project.path : null;
  if (project) d.useProject(slug);
  const { server = null, url } = dashboard ? await ensureDashboard(port) : {};
  // Without a project, the browser opens when the conversation chooses one (in `connect`).
  if (url && project && process.stdout.isTTY) openInBrowser(`${url}#/${slug}`);

  const claudeFailed = (e) => {
    server?.close();
    throw e.code === "ENOENT" ? new d.OrbitError("The `claude` command was not found. Install Claude Code first.") : e;
  };

  if (desktop) {
    const command = project ? `/orbit ${slug}` : "/orbit";
    if (url) console.log(`Dashboard  ${url}${project ? `#/${slug}` : ""}`);
    if (external && allowDir(project.path)) console.log("Access     code folder allowed in .claude/settings.local.json");
    // ORBIT_PROJECT does not reach the app; there, the project comes from `connect`.
    const exitCode = await run("claude", ["--desktop"], { cwd: d.ROOT, shell: windows }).catch(claudeFailed);
    if (exitCode) {
      server?.close();
      throw new d.OrbitError(`Claude Desktop did not open. Open the app, choose the Orbit folder in the Code tab and send: ${command}`);
    }
    console.log(`\nIn Claude Desktop, send:\n\n  ${command}\n`);
    if (server) console.log("Keep this terminal open so the dashboard stays up. Ctrl+C closes it.");
    return;
  }

  // Claude Code clears the screen when it opens: what the operator needs to see goes in its status line, not printed here.
  const settings = path.join(d.PROJECTS_DIR, ".terminal.json");
  const orbit = path.join(d.ROOT, "orbit.mjs").replaceAll("\\", "/");
  fs.mkdirSync(d.PROJECTS_DIR, { recursive: true });
  fs.writeFileSync(settings, JSON.stringify({ statusLine: { type: "command", command: `node "${orbit}" statusline`, refreshInterval: 5 } }, null, 2) + "\n");

  // The "--" separates the message from the folders: --add-dir takes several.
  const first = project ? message : "orbit";
  const args = ["--agent", "executive", "--settings", settings, ...(external ? ["--add-dir", external] : []), ...(first ? ["--", first] : [])];
  const env = { ...process.env, ORBIT_PROJECT: slug ?? "", ORBIT_NO_PROJECT: slug ? "" : "1", ORBIT_DASHBOARD: url ?? "" };
  // Ctrl+C belongs to Claude Code while it is open.
  const ignore = () => {};
  process.on("SIGINT", ignore);
  const exitCode = await run("claude", args, { cwd: d.ROOT, shell: windows, env }).catch(claudeFailed);
  process.off("SIGINT", ignore);
  server?.closeAllConnections();
  server?.close();
  process.exitCode = exitCode;
}

const NAMES = { executive: "Executive", po: "PO", pm: "PM", developer: "Developer", qa: "QA", "fine-tuning": "Fine Tuning" };

/** Claude Code's status line: dashboard, project, who is working and what waits for the operator. */
export function statusLine(session, width = 80) {
  let slug = null;
  try {
    slug = d.activeProject(null, session);
  } catch {} // the conversation has not chosen a project yet
  const url = process.env.ORBIT_DASHBOARD ? `${process.env.ORBIT_DASHBOARD}${slug ? `#/${slug}` : ""}` : "";
  // Each part: [text, color]. The width is measured without the color codes.
  const link = url ? [[`Dashboard ${url}`, "0"]] : [];
  const rest = [];
  if (slug) {
    const { project, agents, approvals } = d.readDb(slug);
    rest.push([project.name, "1"]);
    const active = Object.keys(agents).filter((a) => a !== "executive" && Object.keys(agents[a].sessions).length).map((a) => NAMES[a]);
    if (active.length) rest.push([`${active.join(" and ")} working`, "36"]);
    const n = approvals.filter((a) => a.status === "pending").length;
    if (n) rest.push([n === 1 ? "1 decision waiting for you" : `${n} decisions waiting for you`, "33"]);
    if (project.path && !isDir(project.path)) rest.push(["code folder not found", "31"]);
  }
  const line = (list) => list.map(([text, color]) => `\x1b[${color}m${text}\x1b[0m`).join("   ");
  const all = [...link, ...rest];
  const fits = all.map(([text]) => text).join("   ").length <= width - 4;
  return fits ? line(all) : [line(link), line(rest)].filter(Boolean).join("\n");
}
