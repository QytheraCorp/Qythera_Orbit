import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-"));
process.env.ORBIT_DATA = dir;
// The tests may run from inside a Claude Code session.
for (const name of ["ORBIT_PROJECT", "ORBIT_NO_PROJECT", "ORBIT_DASHBOARD", "CLAUDE_CODE_SESSION_ID"]) delete process.env[name];
process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));

const ORBIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../orbit.mjs");
const ROOT = path.dirname(ORBIT);
const orbit = (...args) => execFileSync("node", [ORBIT, ...args], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
const code = (name) => path.join(dir, "work", name);
const fails = (pattern, ...args) => {
  const s = spawnSync("node", [ORBIT, ...args], { encoding: "utf8" });
  assert.equal(s.status, 1, `should fail: ${args.join(" ")}`);
  assert.match(s.stderr, pattern);
};
const readDb = (slug) => JSON.parse(fs.readFileSync(path.join(dir, "projects", slug, "db.json"), "utf8"));
const hook = (data) => {
  const s = spawnSync("node", [ORBIT, "hook"], { encoding: "utf8", input: JSON.stringify({ session_id: "s1", cwd: ROOT, ...data }) });
  assert.equal(s.status, 0, s.stderr);
  return s.stdout ? JSON.parse(s.stdout).hookSpecificOutput : null;
};
const guard = (agent_type, tool_name, tool_input) => hook({ hook_event_name: "PreToolUse", agent_type, tool_name, tool_input })?.permissionDecision ?? null;

test("full flow, with operator approvals and a return", () => {
  orbit("new", code("flow"));
  orbit("request", "new", "--as", "executive", "--title", "X", "--brief", "Y");
  const newTask = ["task", "new", "--request", "R1", "--title", "A", "--description", "B", "--criteria", "c1; c2"];
  fails(/only after the operator approves the scope/, ...newTask, "--as", "pm");
  orbit("request", "scope", "R1", "--as", "po", "--requirements", "R");
  fails(/only operator or executive/, "approval", "answer", "A1", "--approve", "--as", "po");
  orbit("approval", "answer", "A1", "--approve");
  orbit(...newTask, "--as", "pm");
  orbit(...newTask, "--as", "pm", "--depends", "T1");
  fails(/depends on: T1/, "task", "start", "T2", "--as", "developer");
  orbit("task", "start", "T1", "--as", "developer");
  orbit("task", "submit", "T1", "--as", "developer", "--note", "ready");
  fails(/only qa/, "task", "approve", "T1", "--as", "developer", "--note", "ok");
  orbit("task", "return", "T1", "--as", "qa", "--note", "failed");
  fails(/still not approved by QA: T1, T2/, "request", "deliver", "R1", "--as", "pm", "--summary", "r");
  for (const t of ["T1", "T2"]) {
    orbit("task", "start", t, "--as", "developer");
    orbit("task", "submit", t, "--as", "developer", "--note", "ready");
    orbit("task", "approve", t, "--as", "qa", "--note", "ok");
  }
  orbit("request", "deliver", "R1", "--as", "pm", "--summary", "r");
  orbit("approval", "answer", "A2", "--approve");
  const db = readDb("flow");
  assert.equal(db.requests[0].stage, "done");
  assert.equal(db.tasks[0].returns, 1);
  assert.deepEqual(db.tasks[0].criteria, ["c1", "c2"]);
});

test("on the third return the task goes back to the operator", () => {
  orbit("new", code("limit"));
  orbit("request", "new", "--direct", "--as", "executive", "--title", "X", "--brief", "Y");
  const newTask = ["task", "new", "--as", "executive", "--request", "R1", "--title", "A", "--description", "B", "--criteria", "c"];
  orbit(...newTask);
  fails(/a single task/, ...newTask);
  for (let i = 0; i < 3; i++) {
    orbit("task", "start", "T1", "--as", "developer");
    orbit("task", "submit", "T1", "--as", "developer", "--note", "n");
    orbit("task", "return", "T1", "--as", "qa", "--note", "failed");
  }
  assert.equal(readDb("limit").tasks[0].status, "blocked");
  assert.equal(readDb("limit").approvals[0].type, "block");
  orbit("approval", "answer", "A1", "--approve", "--note", "try this way");
  assert.equal(readDb("limit").tasks[0].status, "todo");
  assert.equal(readDb("limit").tasks[0].returns, 0);
});

test("canceling a request closes its tasks and pending approvals", () => {
  orbit("new", code("canceled"));
  orbit("request", "new", "--direct", "--as", "executive", "--title", "X", "--brief", "Y");
  orbit("task", "new", "--as", "executive", "--request", "R1", "--title", "A", "--description", "B", "--criteria", "c");
  orbit("task", "block", "T1", "--as", "developer", "--note", "no access");
  orbit("request", "cancel", "R1", "--as", "executive", "--reason", "not needed");
  const db = readDb("canceled");
  assert.deepEqual([db.requests[0].stage, db.tasks[0].status, db.approvals[0].status], ["canceled", "canceled", "canceled"]);
});

test("simultaneous writes are not lost", async () => {
  orbit("new", code("together"));
  const run = promisify(execFile);
  await Promise.all(Array.from({ length: 25 }, (_, i) =>
    run("node", [ORBIT, "request", "new", "--project", "together", "--as", "executive", "--title", `t${i}`, "--brief", "p"])));
  const db = readDb("together");
  assert.equal(new Set(db.requests.map((r) => r.id)).size, 25);
  assert.equal(db.revision, 25);
  assert.equal(fs.readFileSync(path.join(dir, "projects/together/events.jsonl"), "utf8").trim().split("\n").length, 25);
});

test("hooks record arrivals and departures and deliver context", () => {
  orbit("new", code("hooks"));
  fs.writeFileSync(path.join(dir, "projects/hooks/assets/ref.txt"), "x");
  const start = hook({ hook_event_name: "SubagentStart", agent_type: "developer", agent_id: "a1" });
  assert.match(start.additionalContext, /ref\.txt/);
  hook({ hook_event_name: "SubagentStart", agent_type: "developer", agent_id: "a2" });
  assert.equal(Object.keys(readDb("hooks").agents.developer.sessions).length, 2);
  hook({ hook_event_name: "SubagentStop", agent_type: "developer", agent_id: "a1", last_assistant_message: "Done" });
  assert.equal(Object.keys(readDb("hooks").agents.developer.sessions).length, 1);
  hook({ hook_event_name: "SessionEnd", reason: "other" });
  assert.equal(Object.keys(readDb("hooks").agents.developer.sessions).length, 0);
  assert.equal(hook({ hook_event_name: "SubagentStart", agent_type: "Explore", agent_id: "z" }), null);
});

test("the guard applies the limits of each agent", () => {
  const bash = (agent, command) => guard(agent, "Bash", { command });
  assert.equal(bash("developer", "git push"), "deny");
  assert.equal(bash("developer", 'git -C "/a b" push origin x'), "deny");
  assert.equal(bash("developer", 'git commit -m "fix data push"'), null);
  assert.equal(bash("developer", "node orbit.mjs task approve T1 --as qa --note ok"), "deny");
  assert.equal(bash("developer", "node orbit.mjs task start T1"), "deny");
  assert.equal(bash("developer", "node orbit.mjs task start T1 --as developer"), null);
  assert.equal(bash("developer", "node orbit.mjs now hi --as developer; node orbit.mjs request cancel R1 --reason x"), "deny");
  assert.equal(bash("developer", "node orbit.mjs status"), null);
  assert.equal(bash("pm", "node orbit.mjs approval answer A1 --approve --as pm"), "deny");
  assert.equal(bash("executive", "node orbit.mjs approval answer A1 --approve --as executive"), "ask");
  assert.equal(bash(undefined, "git push"), null);
  // The same limits apply to the `orbit` shortcut.
  assert.equal(bash("developer", "cd x && orbit task approve T1 --as qa --note ok"), "deny");
  assert.equal(bash("developer", "orbit status"), null);
  assert.equal(bash("developer", "git switch -c orbit/T1-x && cd my_orbit && ls"), null);
  assert.equal(bash("developer", "node orbit.mjs use other --as developer"), "deny");
  assert.equal(bash("executive", "node orbit.mjs new ../store --as executive"), null);

  assert.equal(guard("pm", "Agent", { subagent_type: "po" }), "deny");
  assert.equal(guard("pm", "Agent", { subagent_type: "qa" }), null);
  assert.equal(guard("developer", "Write", { file_path: path.join(dir, "projects/hooks/assets/x.md") }), "deny");
  assert.equal(guard("developer", "Edit", { file_path: path.join(ROOT, "orbit.mjs") }), "deny");
  assert.equal(guard("developer", "Edit", { file_path: path.join(dir, "work/app.js") }), null);

  const target = { file_path: path.join(ROOT, ".claude/agents/qa.md") };
  assert.equal(guard("fine-tuning", "Edit", target), "deny");
  orbit("improvement", "propose", "--as", "fine-tuning", "--agent", "qa", "--problem", "p", "--change", "m");
  assert.equal(guard("fine-tuning", "Edit", target), "deny");
  orbit("approval", "answer", "A1", "--approve");
  assert.equal(guard("fine-tuning", "Edit", target), null);
  orbit("improvement", "applied", "A1", "--as", "fine-tuning");
  assert.equal(guard("fine-tuning", "Edit", target), "deny");
});

test("the guard protects Orbit's data files, and only those", () => {
  const bash = (command) => guard("developer", "Bash", { command });
  for (const command of [
    "echo x > projects/hooks/db.json", "cat ./projects/hooks/events.jsonl", "sed -i s/a/b/ projects/*/db.json", `rm "${dir}/projects/hooks/db.json"`,
    "cat projects/hooks/code/../db.json", "cat ../projects/hooks/db.json",
  ]) assert.equal(bash(command), "deny", command);
  // "projects" is a common folder name, and a project may have its own db.json.
  for (const command of ["cat ~/projects/store/db.json", "cat projects/hooks/code/db.json", "npx json-server db.json"]) assert.equal(bash(command), null, command);
});

test("the dashboard is read-only and only answers this machine", async () => {
  orbit("demo");
  const { createServer } = await import("../core/server.mjs");
  const server = createServer();
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const request = (target, options = {}) =>
    new Promise((ok, fail) => {
      const req = http.request({ host: "127.0.0.1", port: server.address().port, path: target, ...options }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c)).on("end", () => ok({ status: res.statusCode, body }));
      });
      req.on("error", fail).end();
    });
  try {
    const { body } = await request("/api/projects/example");
    assert.equal(JSON.parse(body).db.tasks.length, 4);
    assert.equal(JSON.parse(body).assets.length, 1);
    assert.ok(!body.includes(dir), "does not expose the absolute paths of the assets");
    assert.equal((await request("/")).status, 200);
    assert.equal((await request("/api/projects/example", { headers: { host: "evil.example" } })).status, 403);
    assert.equal((await request("/", { method: "POST" })).status, 405);
    assert.equal((await request("/..%2forbit.mjs")).status, 404);
    assert.equal((await request("/%2e%2e/core/data.mjs")).status, 404);
    assert.equal((await request("/api/projects/..%2f..")).status, 404);
  } finally {
    server.close();
  }
});

test("a project name cannot leave the projects folder", () => {
  fails(/only lowercase letters/, "status", "--project", "../..");
});

test("a project is born from the code folder, without repeating or overwriting", () => {
  orbit("new", code("Peças & Co"), "--name", "Parts");
  assert.equal(readDb("pecas-co").project.path, code("Peças & Co"));
  fails(/already belongs to project "pecas-co"/, "new", code("Peças & Co"));
  orbit("new", code("other/pecas-co"));
  assert.equal(readDb("pecas-co-2").project.path, code("other/pecas-co"));
  fails(/belongs to Orbit/, "new", path.join(ROOT, "x"));
  fails(/No project or folder called/, "start", "does-not-exist");
  fs.writeFileSync(path.join(code("Peças & Co"), "a.txt"), "x");
  fails(/is not empty/, "scaffold", "--arch", "clean", "--project", "pecas-co");
});

// A fake `claude` in the PATH, which only records how it was called.
const fakeClaude = (name) => {
  const bin = path.join(dir, `bin-${name}`);
  const log = path.join(bin, "calls.txt");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nfor a in "$ORBIT_PROJECT" "$@"; do printf '%s|' "$a"; done >> "${log}"\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  return { run: (...args) => spawnSync("node", [ORBIT, ...args, "--no-dashboard"], { encoding: "utf8", env }), calls: () => fs.readFileSync(log, "utf8") };
};

test("a sentence creates the project inside Orbit, with its own Git, and starts on the request", { skip: process.platform === "win32" }, () => {
  const { run, calls } = fakeClaude("sentence");
  const sentence = 'I want a website for "Joe\'s" bakery, with a menu and $HOME';
  const s = run(sentence);
  assert.equal(s.status, 0, s.stderr);
  const slug = "website-for-joe-s-bakery";
  const { project } = readDb(slug);
  assert.equal(project.name, 'Website for "Joe\'s" bakery');
  assert.equal(project.description, sentence);
  assert.equal(project.path, path.join(dir, "projects", slug, "code"));
  assert.ok(fs.existsSync(path.join(project.path, ".git")));
  assert.equal(calls(), `${slug}|--agent|executive|--settings|${path.join(dir, "projects/.terminal.json")}|--add-dir|${project.path}|--|${sentence}|`);
  // Opening again does not repeat the request.
  run("start", slug);
  assert.ok(calls().endsWith(`--add-dir|${project.path}|`));
  fails(/Unknown command/, "build another website", "--as", "developer");
  fails(/No project or folder called/, "start", "~/folder that does not exist");
  // Requests in Portuguese get a good name too.
  run("Quero um site para a padaria do Zé, com cardápio");
  assert.equal(readDb("site-para-a-padaria-do-ze").project.name, "Site para a padaria do Zé");
});

test("the CLI speaks English and the agents, the operator's language", () => {
  const session = (...args) => execFileSync("node", [ORBIT, ...args], { encoding: "utf8", env: { ...process.env, CLAUDE_CODE_SESSION_ID: "en-1" } });
  assert.match(session("connect", "I want to build a website for a bakery, with a menu", "--as", "executive"), /Language: write .* in the language the operator used/);
  const inProject = (...args) => orbit(...args, "--project", "website-for-a-bakery");
  inProject("request", "new", "--as", "executive", "--title", "Bakery", "--brief", "b", "--direct");
  assert.equal(inProject("task", "new", "--as", "executive", "--request", "R1", "--title", "Page", "--description", "d", "--criteria", "c"), "T1: todo (Page)\n");
  assert.match(inProject("status"), /Open requests:\n- R1 \[execution, direct\] Bakery\n {2}- T1 \[todo\] Page/);
});

test("orbit alone opens the conversation without a project, and the answer chooses or changes it", () => {
  orbit("new", code("store-a"));
  orbit("use", "store-a");
  const env = { ...process.env, ORBIT_NO_PROJECT: "1", CLAUDE_CODE_SESSION_ID: "free-1" };
  const run = (args, input) => execFileSync("node", [ORBIT, ...args], { encoding: "utf8", env, input });
  const event = (hook_event_name) => run(["hook"], JSON.stringify({ hook_event_name, session_id: "free-1", agent_type: "executive", cwd: ROOT }));
  const active = (slug) => Object.keys(readDb(slug).agents.executive.sessions).length;

  assert.match(event("SessionStart"), /No project is open[\s\S]*store-a/);
  assert.equal(event("UserPromptSubmit"), "");
  assert.equal(event("Stop"), "");
  assert.equal(active("store-a"), 0, "the last project used does not enter the conversation");
  assert.throws(() => run(["status"]), /No project is open/);

  const output = run(["connect", "a recipe blog", "--as", "executive"]);
  assert.match(output, /Description: a recipe blog/);
  assert.doesNotMatch(output, /You are the \*\*Executive/, "with --agent, the instructions are already in the session");
  event("UserPromptSubmit");
  assert.equal(active("recipe-blog"), 1);
  run(["connect", "store-a", "--as", "executive"]);
  assert.deepEqual([active("recipe-blog"), active("store-a")], [0, 1]);
  assert.match(run(["status"]), /store-a/);
});

test("the status line shows the dashboard, the project and what waits for the operator", () => {
  const env = { ...process.env, ORBIT_NO_PROJECT: "1", ORBIT_DASHBOARD: "http://localhost:4173/", CLAUDE_CODE_SESSION_ID: "line-1", COLUMNS: "160" };
  const statusLine = (extra) => {
    const s = spawnSync("node", [ORBIT, "statusline"], { encoding: "utf8", env: { ...env, ...extra }, input: JSON.stringify({ session_id: "line-1" }) });
    assert.equal(s.stderr, "");
    return s.stdout.replace(/\x1b\[\d+m/g, "").trim();
  };
  assert.equal(statusLine(), "Dashboard http://localhost:4173/");
  // Without ORBIT_DASHBOARD, so the test does not open the browser.
  execFileSync("node", [ORBIT, "connect", "a simple calendar", "--as", "executive"], { env: { ...env, ORBIT_DASHBOARD: "" } });
  const inProject = (...args) => orbit(...args, "--project", "simple-calendar");
  inProject("request", "new", "--as", "executive", "--title", "X", "--brief", "Y");
  inProject("request", "scope", "R1", "--as", "po", "--requirements", "R");
  hook({ hook_event_name: "SubagentStart", session_id: "line-1", agent_type: "po", agent_id: "p9" });
  assert.equal(statusLine(), "Dashboard http://localhost:4173/#/simple-calendar   Simple calendar   PO working   1 decision waiting for you");
  assert.equal(statusLine({ COLUMNS: "70" }).split("\n").length, 2, "narrow screen: two lines");
  fs.renameSync(path.join(dir, "projects/simple-calendar/code"), code("gone"));
  assert.match(statusLine(), /code folder not found/);
});

test("move takes the code, protects the destination and relinks a folder moved by hand", () => {
  const session = (...args) => execFileSync("node", [ORBIT, ...args], { encoding: "utf8", env: { ...process.env, CLAUDE_CODE_SESSION_ID: "mv-1" } });
  session("connect", "to-do list app", "--as", "executive");
  const slug = "to-do-list-app";
  const source = readDb(slug).project.path;
  fs.writeFileSync(path.join(source, "a.txt"), "hi");
  fails(/outside the Orbit folder/, "move", slug, path.join(ROOT, "x"));
  fails(/inside the project folder itself/, "move", slug, path.join(source, "x"));
  hook({ hook_event_name: "SubagentStart", session_id: "mv-1", agent_type: "developer", agent_id: "d1" });
  fails(/Agents are working/, "move", slug, code("taken"));
  hook({ hook_event_name: "SubagentStop", session_id: "mv-1", agent_type: "developer", agent_id: "d1" });

  fs.mkdirSync(code("taken"), { recursive: true });
  orbit("move", slug, code("taken"));
  const destination = code(`taken/${slug}`);
  assert.equal(readDb(slug).project.path, destination);
  assert.equal(fs.readFileSync(path.join(destination, "a.txt"), "utf8"), "hi");
  assert.ok(fs.existsSync(path.join(destination, ".git")) && !fs.existsSync(source));
  fs.mkdirSync(code(`full/${slug}`), { recursive: true });
  fails(/Already exists/, "move", slug, code("full"));

  fs.renameSync(destination, code("moved"));
  fails(/Give its current location/, "move", slug, code("does-not-exist"));
  orbit("move", slug, code("moved"));
  assert.equal(readDb(slug).project.path, code("moved"));
});

test("the developer edits only the project code inside Orbit", async () => {
  const { evaluate } = await import("../core/guard.mjs");
  const { PROJECTS_DIR } = await import("../core/data.mjs");
  const check = (codePath, file_path) => evaluate({ agent: "developer", tool: "Edit", input: { file_path }, cwd: ROOT }, () => ({ project: { path: codePath } }))?.permissionDecision ?? null;
  assert.equal(check(path.join(PROJECTS_DIR, "a/code"), path.join(PROJECTS_DIR, "a/code/index.html")), null);
  assert.equal(check(path.join(PROJECTS_DIR, "a/code"), path.join(PROJECTS_DIR, "a/assets/logo.svg")), "deny");
  // Even if the project's code folder contains Orbit.
  assert.equal(check(path.dirname(ROOT), path.join(ROOT, "orbit.mjs")), "deny");
  // Options do not hide the command from the guard.
  assert.equal(guard("developer", "Bash", { command: "node orbit.mjs --project a approval answer A1 --approve" }), "deny");
  assert.equal(guard("developer", "Bash", { command: 'orbit "build another website"' }), "deny");
  // Nor does shell punctuation stuck to the command.
  assert.equal(guard("executive", "Bash", { command: "node orbit.mjs status; node orbit.mjs request cancel R1 --reason x --as executive; node orbit.mjs status" }), null);
  assert.equal(guard("developer", "Bash", { command: "node orbit.mjs dashboard; node orbit.mjs now x --as developer --as developer" }), "deny");
  assert.equal(guard("developer", "Bash", { command: "node orbit.mjs projects&&node orbit.mjs status|head" }), null);
  assert.equal(guard("developer", "Bash", { command: "cat orbit.mjs | head -5" }), null);
});

test("start opens Claude Code in the terminal, in the right project", { skip: process.platform === "win32" }, async () => {
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const log = path.join(dir, "claude.txt");
  fs.writeFileSync(path.join(bin, "claude"), `#!/bin/sh\necho "$ORBIT_PROJECT|$*" >> "${log}"\nexit 3\n`, { mode: 0o755 });
  fs.mkdirSync(code("existing"), { recursive: true });
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const s = spawnSync("node", [ORBIT, "start", code("existing"), "--no-dashboard"], { encoding: "utf8", env });
  assert.equal(s.status, 3, "passes on Claude Code's exit code");
  assert.equal(fs.readFileSync(log, "utf8").trim(), `existing|--agent executive --settings ${path.join(dir, "projects/.terminal.json")} --add-dir ${code("existing")}`);
  // From the folder already registered, opens the same project.
  spawnSync("node", [ORBIT, "start", "--no-dashboard"], { encoding: "utf8", env, cwd: code("existing") });
  assert.equal(fs.readFileSync(log, "utf8").trim().split("\n")[1], fs.readFileSync(log, "utf8").trim().split("\n")[0]);
});

test("in a worktree, Orbit uses the projects of the original folder and protects both", () => {
  const original = path.join(fs.realpathSync(dir), "original");
  const worktree = path.join(original, ".claude/worktrees/test");
  for (const item of ["orbit.mjs", "package.json", ".gitignore", "core", ".claude/agents"]) fs.cpSync(path.join(ROOT, item), path.join(original, item), { recursive: true });
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: original, stdio: "ignore" });
  git("init", "-b", "main");
  git("add", "-A");
  git("commit", "--no-gpg-sign", "-m", "a");
  git("worktree", "add", worktree);

  const { ORBIT_DATA, ...clean } = process.env;
  const env = { ...clean, CLAUDE_CODE_SESSION_ID: "wt-1" };
  const run = (where, args, input) => execFileSync("node", [path.join(where, "orbit.mjs"), ...args], { encoding: "utf8", env, input });
  run(worktree, ["connect", "website for a bakery", "--as", "executive"]);
  assert.match(run(original, ["projects"]), /website-for-a-bakery  inside Orbit/);
  assert.ok(!fs.existsSync(path.join(worktree, "projects")));

  const edit = (agent_type, file_path) => {
    const s = run(worktree, ["hook"], JSON.stringify({ hook_event_name: "PreToolUse", session_id: "wt-1", cwd: worktree, agent_type, tool_name: "Edit", tool_input: { file_path } }));
    return s ? JSON.parse(s).hookSpecificOutput : null;
  };
  assert.equal(edit("developer", path.join(original, "projects/website-for-a-bakery/code/index.html")), null);
  assert.equal(edit("developer", path.join(original, "orbit.mjs")).permissionDecision, "deny");
  assert.equal(edit("developer", path.join(worktree, "orbit.mjs")).permissionDecision, "deny");
  assert.match(edit("fine-tuning", path.join(worktree, ".claude/agents/qa.md")).permissionDecisionReason, /only edits the files in/);
  assert.match(edit("fine-tuning", path.join(original, ".claude/agents/qa.md")).permissionDecisionReason, /has not approved an improvement/);
});

test("on Desktop, connect links the session to the project and applies the Executive's limits", () => {
  orbit("new", code("app-a"));
  orbit("new", code("app-b"));
  const session = (id, ...args) => execFileSync("node", [ORBIT, ...args], { encoding: "utf8", env: { ...process.env, CLAUDE_CODE_SESSION_ID: id } });
  const pre = (session_id, tool_name, tool_input, extra) => hook({ hook_event_name: "PreToolUse", session_id, tool_name, tool_input, ...extra })?.permissionDecision ?? null;

  fails(/only works inside a Claude Code session/, "connect", "app-a", "--as", "executive");
  assert.match(session("desk-1", "connect", "--as", "executive"), /You are the \*\*Executive[\s\S]*No project is open[\s\S]*- app-b: app-b/);
  assert.equal(pre("desk-1", "Edit", { file_path: "/x/a.js" }), null, "a session that is not linked stays free");
  assert.match(session("desk-1", "connect", "app-a", "--as", "executive"), /You are the \*\*Executive\*\*[\s\S]*app-a/);
  session("desk-2", "connect", "app-b", "--as", "executive");
  assert.equal(Object.keys(readDb("app-a").agents.executive.sessions).length, 1);

  // Two sessions, two projects: each write goes to its own.
  session("desk-1", "request", "new", "--as", "executive", "--title", "A", "--brief", "p");
  assert.equal(readDb("app-a").requests.length, 1);
  assert.equal(readDb("app-b").requests.length, 0);
  hook({ hook_event_name: "SubagentStart", session_id: "desk-1", agent_type: "po", agent_id: "p1" });
  assert.equal(Object.keys(readDb("app-a").agents.po.sessions).length, 1);

  assert.equal(pre("desk-1", "Edit", { file_path: "/x/a.js" }), "deny");
  assert.equal(pre("desk-1", "Bash", { command: "node orbit.mjs approval answer A1 --approve --as executive" }), "ask");
  assert.equal(pre("desk-1", "Edit", { file_path: "/x/a.js" }, { agent_type: "Explore", agent_id: "e1" }), null);
  // Resuming the session after closing it brings back role and context.
  hook({ hook_event_name: "SessionEnd", session_id: "desk-1" });
  assert.match(hook({ hook_event_name: "SessionStart", session_id: "desk-1", source: "resume" }).additionalContext, /You are the \*\*Executive/);
});
