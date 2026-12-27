// Creates projects/example with a simulated story, going through the same rules as the agents.
import fs from "node:fs";
import path from "node:path";
import { change, createProject, projectDir, setClock } from "./data.mjs";
import * as r from "./rules.mjs";

export function createDemo() {
  const slug = "example";
  let minutes = -161;
  const start = Date.now();
  setClock(() => new Date(start + minutes * 60000));
  const step = (advance, fn) => {
    minutes += advance;
    return change(slug, fn);
  };
  const join = (agent, m = 1) => step(m, (db, e) => r.agentJoined(db, e, { agent, instance: `demo-${agent}`, session: "demo" }));
  const leave = (agent, text, m = 1) => step(m, (db, e) => r.agentLeft(db, e, { agent, instance: `demo-${agent}`, text }));
  const move = (action, as, id, note, m, branch) => step(m, (db, e) => r.moveTask(db, e, { action, as, id, note, branch }));
  const report = (as, text, task, m) => step(m, (db, e) => r.reportNow(db, e, { as, text, task }));

  try {
    createProject({ slug, name: "Example project", description: "Simulated data to explore the dashboard" });
    fs.writeFileSync(path.join(projectDir(slug), "assets", "newsletter-fields.md"), "# Form fields\n\n- email (required)\n- name (optional)\n");

    step(0, (db, e) => r.newRequest(db, e, { as: "executive", title: "Newsletter sign-up", brief: "I want readers to be able to subscribe to the newsletter from the site footer." }));
    join("po");
    report("po", "Reading the request and the assets", null, 1);
    step(3, (db, e) => r.useAsset(db, e, { as: "po", file: "newsletter-fields.md", slug }));
    step(6, (db, e) => r.sendScope(db, e, { as: "po", id: "R1", requirements: "The reader enters an email in the footer and receives a message to confirm it.\n\nAcceptance criteria:\n- an invalid email shows the error in the field\n- the subscription only counts after confirmation\n- the text says what the email will be used for\n\nOut of scope: sending the issues." }));
    leave("po", "Scope sent with 3 acceptance criteria.");
    step(12, (db, e) => r.answerApproval(db, e, { as: "operator", id: "A1", approve: true, response: "Go ahead" }));

    join("pm", 2);
    const task = (title, description, criteria, depends) => step(2, (db, e) => r.newTask(db, e, { as: "pm", request: "R1", title, description, criteria, depends }));
    task("Route that receives the sign-up", "POST /newsletter with validation.", "validates the email; does not reveal whether the email already exists");
    task("Form in the footer", "Field, button and messages.", "shows the error in the field; works with the keyboard alone", "T1");
    task("Confirmation email", "Link valid for 24 hours.", "an expired link explains how to ask for another", "T1");
    task("Privacy text", "Explain how the email is used.", "states the purpose; says how to leave the list");

    join("developer", 2);
    move("start", "developer", "T1", null, 1, "orbit/T1-signup-route");
    move("submit", "developer", "T1", "Route and 6 tests ready.", 26);
    join("qa", 1);
    move("return", "qa", "T1", "The response changes when the email already exists, and criterion 2 asks for it not to.", 9);
    move("start", "developer", "T1", null, 2);
    move("submit", "developer", "T1", "Same response in both cases, with a test.", 11);
    move("approve", "qa", "T1", "8 tests passed; both criteria were checked.", 8);
    move("start", "developer", "T3", null, 3, "orbit/T3-confirmation-email");
    move("submit", "developer", "T3", "Sending and link expiry ready.", 34);
    move("start", "developer", "T2", null, 2, "orbit/T2-form");
    report("qa", "Testing the expired link", "T3", 4);
    report("developer", "Adjusting keyboard focus in the form", "T2", 9);
    report("pm", "Following 2 tasks in progress", null, 2);

    join("fine-tuning", 3);
    step(8, (db, e) => r.proposeImprovement(db, e, { as: "fine-tuning", agent: "developer", problem: "QA returned T1 because one acceptance criterion had no test.", change: "Ask for one test per criterion before sending to QA." }));
    leave("fine-tuning", "One improvement proposed for the Developer.");
  } finally {
    setClock(() => new Date());
  }
}
