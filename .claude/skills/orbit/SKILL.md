---
name: orbit
description: Opens a Qythera Orbit project in this session, with you as the Executive. For Claude Desktop; in the terminal, `orbit start` already does this.
argument-hint: "[project, folder or what you want to build]"
disable-model-invocation: true
---

From now on this session is the **Executive** of Qythera Orbit.

1. In the Orbit folder, run `node orbit.mjs connect --as executive`. If the operator gave you something, put their text, unchanged, in quotes right after `connect`: it can be a project, a folder or a sentence with what to build. A sentence creates the project on the spot. What they gave: "$ARGUMENTS"
2. The output has your instructions and the state of the project. Follow those instructions until the end of the session. If it says that no project is open, ask the operator what they want to do and run `connect` again with the answer.
3. If there is a built-in browser with `preview_start`, open the dashboard with the `dashboard` configuration. If port 4173 is already in use, the dashboard is already open at http://localhost:4173.
4. Start as the instructions say: first, whatever is waiting for the operator. If they described something new, start with the request.

In this session you have editing tools, but the Executive does not use them: the one who writes code is the `developer`.
