// Dashboard server: read-only, only on this machine, no dependencies.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { OrbitError, ROOT, activeProject, listAssets, listProjects, now, readDb, readEvents } from "./data.mjs";
import { RETURN_LIMIT } from "./rules.mjs";

const DASHBOARD_DIR = path.join(ROOT, "dashboard");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
};
const SECURITY = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function projectData(slug) {
  return {
    returnLimit: RETURN_LIMIT,
    db: readDb(slug),
    events: readEvents(slug),
    assets: listAssets(slug).map(({ path: _, ...a }) => a),
  };
}

function projectList() {
  let active = null;
  try {
    active = activeProject();
  } catch {}
  const projects = [];
  for (const slug of listProjects()) {
    try {
      const db = readDb(slug);
      projects.push({
        slug,
        name: db.project.name,
        pending: db.approvals.filter((a) => a.status === "pending").length,
        working: Object.values(db.agents).filter((a) => Object.keys(a.sessions).length).length,
      });
    } catch (e) {
      projects.push({ slug, name: slug, pending: 0, working: 0, error: e.message });
    }
  }
  return { active, projects };
}

export function createServer() {
  return http.createServer((req, res) => {
    const respond = (status, body, type) => {
      res.writeHead(status, { ...SECURITY, "Content-Type": type, "Cache-Control": "no-cache" });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    const json = (status, value) => respond(status, JSON.stringify(value), "application/json; charset=utf-8");

    // Refuses other host names, so an outside site cannot read the data through DNS rebinding.
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost"].includes(host)) return json(403, { error: "Host not allowed." });
    if (!["GET", "HEAD"].includes(req.method)) return json(405, { error: "The dashboard is read-only." });

    try {
      const route = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      if (route === "/api/projects") return json(200, projectList());
      const m = route.match(/^\/api\/projects\/([^/]+)$/);
      if (m) {
        if (!listProjects().includes(m[1])) return json(404, { error: "Project not found." });
        return json(200, { ...projectData(m[1]), serverTime: now() });
      }
      const file = path.join(DASHBOARD_DIR, route === "/" ? "index.html" : route);
      const type = TYPES[path.extname(file)];
      if (!file.startsWith(DASHBOARD_DIR + path.sep) || !type || !fs.existsSync(file)) {
        return json(404, { error: "Not found." });
      }
      respond(200, fs.readFileSync(file), type);
    } catch (e) {
      json(e instanceof OrbitError ? 422 : e instanceof URIError ? 400 : 500, { error: e.message });
    }
  });
}

export function openDashboard(port) {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", (e) =>
      fail(e.code === "EADDRINUSE" ? new OrbitError(`Port ${port} is already in use. The dashboard may already be open; if not, use --port <another>.`) : e),
    );
    server.listen(port, "127.0.0.1", () => ok(server));
  });
}
