// Reads and writes projects. Each project is a folder in projects/ with:
//   db.json       current state (tasks, agents, approvals)
//   events.jsonl  history, one line per event, append-only
//   assets/       materials the operator leaves for the agents
//   code/         the code, when the project was born inside Orbit
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Inside a Git worktree, the original Orbit folder; otherwise, this one. */
function findOriginal() {
  try {
    // In a worktree, .git is a file pointing to <original>/.git/worktrees/<name>.
    const [, git] = fs.readFileSync(path.join(ROOT, ".git"), "utf8").match(/^gitdir: (.+)/);
    const inner = path.resolve(ROOT, git.trim());
    const common = path.resolve(inner, fs.readFileSync(path.join(inner, "commondir"), "utf8").trim());
    const original = path.dirname(common);
    if (path.basename(common) === ".git" && fs.existsSync(path.join(original, "orbit.mjs"))) return original;
  } catch {} // .git is a folder or does not exist: not a worktree
  return ROOT;
}

// projects/ and assets/ stay out of Git, so a worktree does not have them: it uses the ones in the original folder.
export const ORIGINAL_ROOT = findOriginal();
// ORBIT_DATA changes the data folder (used by the tests).
export const DATA_DIR = process.env.ORBIT_DATA ? path.resolve(process.env.ORBIT_DATA) : ORIGINAL_ROOT;
export const PROJECTS_DIR = path.join(DATA_DIR, "projects");
export const ASSETS_DIR = path.join(DATA_DIR, "assets");
const ACTIVE_FILE = path.join(PROJECTS_DIR, ".active");
const SESSIONS_DIR = path.join(PROJECTS_DIR, ".sessions");

export const AGENTS = ["executive", "po", "pm", "developer", "qa", "fine-tuning"];

export class OrbitError extends Error {}

export function isInside(dir, target) {
  const r = path.relative(dir, target);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
}
/** Does the path belong to Orbit itself, in the worktree or in the original folder? */
export const belongsToOrbit = (target) => isInside(ROOT, target) || isInside(ORIGINAL_ROOT, target);

let clock = () => new Date();
export const now = () => clock().toISOString();
export function setClock(fn) {
  clock = fn;
}

export function validateSlug(slug) {
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug ?? "")) {
    throw new OrbitError("Project names use only lowercase letters, numbers and hyphens (e.g. my-project).");
  }
  return slug;
}

export const projectDir = (slug) => path.join(PROJECTS_DIR, validateSlug(slug));
const dbFile = (slug) => path.join(projectDir(slug), "db.json");
const eventsFile = (slug) => path.join(projectDir(slug), "events.jsonl");

export function listProjects() {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  return fs
    .readdirSync(PROJECTS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[a-z0-9][a-z0-9-]*$/.test(d.name))
    .map((d) => d.name)
    .filter((slug) => fs.existsSync(dbFile(slug)))
    .sort();
}

const sessionFile = (session) => (/^[\w-]{1,80}$/.test(session ?? "") ? path.join(SESSIONS_DIR, session) : null);

/** Project linked to a Claude Code session, or null. This is what allows different projects open at the same time. */
export function sessionProject(session) {
  const file = sessionFile(session);
  return file && fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : null;
}

export function linkSession(session, slug) {
  const file = sessionFile(session);
  if (!file) return;
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  // The link outlives the session, because the session can be resumed. After 60 days it goes away.
  for (const name of fs.readdirSync(SESSIONS_DIR)) {
    const old = path.join(SESSIONS_DIR, name);
    if (Date.now() - fs.statSync(old).mtimeMs > 60 * 86400000) fs.rmSync(old, { force: true });
  }
  fs.writeFileSync(file, slug + "\n");
}

/**
 * Order: --project, project linked to the Claude Code session, ORBIT_PROJECT (set by `start`), last one used.
 * With ORBIT_NO_PROJECT (set by `orbit`), the conversation has not chosen one yet: the last one used does not count.
 */
export function activeProject(explicit, session = process.env.CLAUDE_CODE_SESSION_ID) {
  const slug =
    explicit ||
    sessionProject(session) ||
    process.env.ORBIT_PROJECT ||
    (!process.env.ORBIT_NO_PROJECT && fs.existsSync(ACTIVE_FILE) ? fs.readFileSync(ACTIVE_FILE, "utf8").trim() : "");
  if (!slug) throw new OrbitError('No project is open. In a terminal, run: orbit. In a conversation, use: connect "<project, folder or what to build>" --as executive');
  if (!fs.existsSync(dbFile(slug))) throw new OrbitError(`Project "${slug}" does not exist in projects/.`);
  return slug;
}

export function useProject(slug) {
  if (!fs.existsSync(dbFile(validateSlug(slug)))) throw new OrbitError(`Project "${slug}" does not exist in projects/.`);
  fs.writeFileSync(ACTIVE_FILE, slug + "\n");
}

function emptyDb(project) {
  return {
    version: 2,
    revision: 0,
    project,
    agents: Object.fromEntries(AGENTS.map((a) => [a, { doing: null, task: null, sessions: {} }])),
    requests: [],
    tasks: [],
    approvals: [],
    assetsUsed: [],
  };
}

export function createProject({ slug, name, path: codePath, description }) {
  const dir = projectDir(slug);
  if (fs.existsSync(dir)) throw new OrbitError(`The folder projects/${slug} already exists.`);
  let code = null;
  if (codePath) {
    code = path.resolve(codePath);
    if (!fs.existsSync(code) || !fs.statSync(code).isDirectory()) {
      throw new OrbitError(`The code folder does not exist: ${code}`);
    }
  }
  fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
  const db = emptyDb({
    slug,
    name: name || slug,
    description: description || "",
    path: code,
    createdAt: now(),
  });
  writeAtomic(dbFile(slug), JSON.stringify(db, null, 2) + "\n");
  fs.writeFileSync(eventsFile(slug), "");
  return db;
}

export function readDb(slug) {
  try {
    return JSON.parse(fs.readFileSync(dbFile(slug), "utf8"));
  } catch (e) {
    if (e instanceof SyntaxError) throw new OrbitError(`projects/${slug}/db.json is not valid JSON: ${e.message}`);
    throw e;
  }
}

function writeAtomic(file, text) {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, text);
  fs.renameSync(temporary, file);
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function withLock(slug, fn) {
  const lock = path.join(projectDir(slug), ".lock");
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      // Lock left behind by a process that died: released after 15 s.
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 15000) fs.rmdirSync(lock);
      } catch {}
      if (Date.now() > deadline) throw new OrbitError("The project data is busy. Try again.");
      pause(20);
    }
  }
  try {
    return fn();
  } finally {
    try {
      fs.rmdirSync(lock);
    } catch {}
  }
}

/**
 * The only way to write. `fn` receives the db and the function `record(event)`.
 * If `fn` throws, nothing is written.
 */
export function change(slug, fn) {
  return withLock(slug, () => {
    const db = readDb(slug);
    const events = [];
    const record = (event) => events.push({ at: now(), ...event });
    const result = fn(db, record);
    db.revision += 1;
    writeAtomic(dbFile(slug), JSON.stringify(db, null, 2) + "\n");
    if (events.length) {
      fs.appendFileSync(eventsFile(slug), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
    }
    return result;
  });
}

export function readEvents(slug, limit = 500) {
  const file = eventsFile(slug);
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).slice(-limit);
  const events = [];
  for (const line of lines) {
    try {
      events.push(JSON.parse(line));
    } catch {} // one broken line does not take the history down
  }
  return events;
}

function scan(dir, base, source, out) {
  if (!fs.existsSync(dir)) return;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name.startsWith(".") || out.length >= 1000) continue;
    const full = path.join(dir, item.name);
    if (item.isDirectory()) scan(full, base, source, out);
    else if (item.isFile()) {
      const relative = path.relative(base, full).split(path.sep).join("/");
      if (source === "shared" && relative === "README.md") continue; // Orbit's own explanation of the folder
      const { size, mtime } = fs.statSync(full);
      out.push({ source, file: relative, size, modifiedAt: mtime.toISOString(), path: full });
    }
  }
}

/** Project assets first, then the shared ones. Symbolic links are ignored. */
export function listAssets(slug) {
  const out = [];
  const own = path.join(projectDir(slug), "assets");
  scan(own, own, "project", out);
  scan(ASSETS_DIR, ASSETS_DIR, "shared", out);
  return out;
}
