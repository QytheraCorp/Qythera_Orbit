<img src="dashboard/brand/symbol.svg" width="72" alt="">

# Qythera Orbit

**A team of AI agents for Claude Code, with a live dashboard. You make the decisions.**

You talk to a single agent, the Executive. It calls the right people: a product owner writes the scope, a project manager splits the work, a developer builds it, and QA checks every criterion. The work comes back to you to approve or reject.

[![Watch the 50-second tutorial](docs/tutorial.jpg)](docs/tutorial.mp4)

*[Tutorial, 50 seconds, no sound](docs/tutorial.mp4). Terminal scenes are re-enacted from real sessions; the dashboard shows the demo project.*

## Contents

- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [The dashboard](#the-dashboard)
- [Commands](#commands)
- [Claude Desktop](#claude-desktop)
- [Giving materials to the agents](#giving-materials-to-the-agents)
- [Extras](#extras)
- [Safety](#safety)
- [Known limits](#known-limits)
- [Development](#development)
- [License](#license)

## Quick start

You need [Claude Code](https://code.claude.com), signed in to your account, [Node.js](https://nodejs.org) 22.12 or later, and Git. There are no dependencies to install.

```bash
git clone https://github.com/QytheraCorp/Qythera_Orbit.git
cd Qythera_Orbit
npm link
```

`npm link` creates the `orbit` command, once. Then, from any folder:

```bash
orbit
```

The first time, Claude Code asks whether you trust the Orbit folder. The agents' limits depend on hooks that only run after you accept.

Claude opens and asks what you want to do. Answer with a sentence ("a website for a bakery"), the name of a project, or the folder of code you already have. Claude replies in your language.

To see the dashboard without spending anything, run `orbit demo` and then `orbit dashboard`.

## How it works

```mermaid
flowchart LR
  you([You]) <--> executive[Executive]
  executive --> po[PO] -->|scope| a1{You approve}
  a1 --> pm[PM] --> dev[Developer] --> qa[QA]
  qa -->|returned| dev
  qa -->|approved| a2{You approve}
```

1. You make a request to the Executive.
2. The PO writes the scope, with acceptance criteria. **You approve or reject it.**
3. The PM creates the tasks. The Developer builds, on a separate branch, and QA checks.
4. The PM closes the delivery. **You approve or reject it.**

A small request skips the PO and the PM: one task, Developer, QA, and your approval at the end. If QA returns the same task three times, it stops and the decision comes to you.

| Agent | What it does | Edits files? | Model |
|---|---|---|---|
| Executive | Talks to you, calls the others, brings you the decisions | No | session model |
| PO | Turns the request into a scope with acceptance criteria | No | sonnet |
| PM | Splits the work and coordinates Developer and QA | No | sonnet |
| Developer | Builds on a separate branch | Only the project code | opus |
| QA | Checks each criterion, then approves or returns | No | sonnet |
| Fine Tuning | Proposes improvements to the agents' instructions | Only an agent with an approved improvement | opus |

To change a model, edit `model:` in the agent's file, in `.claude/agents/`.

## The dashboard

It opens in the browser as soon as a project is chosen, and Claude's status line always shows its address, who is working and how many decisions are waiting for you.

- **Now:** what needs your decision, who is working, and a timeline of each agent.
- **Tasks:** every request with its tasks, returns and duration. Click one to see criteria and notes.
- **History:** what happened, by day and by agent.
- **Assets:** what you left for the agents, and who used it.

The dashboard is read-only and answers only on your machine. You decide in the conversation with the Executive.

## Commands

| Command | What it does |
|---|---|
| `orbit` | Opens Claude, which asks what to do |
| `orbit "a website for a bakery"` | Creates the project and starts on it |
| `orbit start <project or folder>` | Opens a project, or brings in code you already have |
| `orbit move [project] <destination>` | Moves the code to another folder |
| `orbit projects` | Lists the projects |
| `orbit status` | Shows where the project stands |
| `orbit dashboard` | Opens only the dashboard |
| `orbit agents release` | Clears agents left stuck by a crash |
| `orbit help` | Lists everything, including what the agents use |

Without `npm link`, use `node orbit.mjs` in the Orbit folder instead of `orbit`.

New projects live in `projects/<name>/code`, inside the Orbit folder, each with its own Git repository. **Deleting the Orbit folder deletes them**: use `orbit move` for the ones you want elsewhere. If you move a folder by hand, `orbit move <project> <new folder>` links it again.

## Claude Desktop

Open the Orbit folder in the app's **Code** tab and send:

```
/orbit a website for a bakery
```

`/orbit` alone asks what to do, and `/orbit <project>` opens a project. From the terminal, `orbit start <project> --desktop` opens the app and allows the project folder in `.claude/settings.local.json`.

## Giving materials to the agents

Put logos, brand guides, texts and references in `assets/` (every project) or `projects/<project>/assets/` (one project). The agents receive the list and record what they used.

Whatever they read is sent to the AI model: do not put passwords, keys or personal data there.

## Extras

**Web skills.** `web-design`, `web-motion` and `web-review` guide the agents on visual direction, animation and checking. The last one photographs the page at several widths and needs Chrome or Chromium.

**auto-architecture.** Starts a Node.js project in Clean Architecture or MVC, using [Qythera's package](https://www.npmjs.com/package/auto-architecture):

```bash
orbit "an orders API" --arch clean --lang ts --framework fastify
```

It suits APIs and server-rendered sites, not Next.js, single-page apps or static sites.

## Safety

The flow is enforced by `orbit.mjs`, not only by prompts: no task without an approved scope, no delivery without QA. The hooks in `.claude/settings.json` add that:

- each agent acts only in its own role;
- recording an approval always asks for your confirmation in Claude Code;
- `git push` and publishing with `gh` are refused;
- editing tools cannot change your assets or Orbit itself.

**What this does not cover.** The guard reads the text of the commands. An agent with Bash could still get around it with a script. It prevents common slips; it is not a sandbox. Review the branch before you publish.

When a project's code is outside the Orbit folder, Claude Code asks for permission: on opening, with `orbit start <project>`, or when an agent first needs it, with `orbit` alone.

Found a vulnerability? Report it privately in the repository's **Security** tab instead of opening an issue.

## Known limits

- Only tested on Linux. There is code for Windows and macOS, but nobody has tried it yet.
- The agents run on your Claude account. The full path uses several of them and costs more than an ordinary conversation.
- The commands, the dashboard and the code are in English. Claude, and what the agents write, follow your language.
- The dashboard loads the Geist font from Google Fonts. Offline, it uses the system font.
- With two Orbit conversations open, the dashboard belongs to the first. If that one closes, run `orbit dashboard`.

## Development

```bash
npm test
```

| Path | Role |
|---|---|
| `orbit.mjs` | the command line |
| `core/commands.mjs` | command names and help |
| `core/project.mjs` | creating, moving and opening projects |
| `core/data.mjs` | reading and writing the data |
| `core/rules.mjs` | the flow |
| `core/guard.mjs` | the hooks and the limits |
| `core/server.mjs` | serves the dashboard |
| `core/demo.mjs` | the simulated project of `orbit demo` |
| `dashboard/` | the dashboard, in plain HTML, CSS and JavaScript |
| `.claude/` | agents, skills and hooks |
| `tests/` | the tests |

Each project keeps its state in `projects/<project>/`: `db.json` (current state), `events.jsonl` (history, one line per event) and `assets/`. All of it stays out of Git.

Contributions are welcome. Open an issue before a large change, and include a test for changes to the flow or the guard.

## License

[MIT](LICENSE), by Qythera. The Qythera name and logo are not covered by the license.

Orbit is an independent project, not affiliated with Anthropic. Claude is a trademark of Anthropic.
