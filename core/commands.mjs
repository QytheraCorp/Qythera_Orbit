// Command names. The CLI and the guard read from here, so they never disagree.

/** Only read: any agent can use them, without --as. */
export const READ_ONLY = new Set(["status", "projects", "help", "request show", "task show", "approval list", "asset list"]);

/** Belong to the operator. Among the agents, only the Executive can use them, when asked to. */
export const OPERATOR_ONLY = new Set(["start", "new", "use", "move", "connect", "demo", "dashboard", "agents"]);

export const TASK_ACTIONS = ["start", "submit", "approve", "return", "block"];

export const HELP = `Qythera Orbit

For you
  orbit                                 opens Claude, which asks what to do
  orbit "a website for a bakery"        creates the project and starts on it
  orbit start [project | folder]        opens a project
        --desktop                       uses the Claude Desktop app
        --no-dashboard                  does not open the dashboard
        --port 4173                     dashboard port
        --arch mvc|clean --lang js|ts --framework express|fastify|nest
                                        new project scaffolded by auto-architecture
  orbit move [project] <destination>    moves the code to another folder
  orbit new <folder> [--name "..."] [--description "..."]
                                        only registers a folder, without opening it
  orbit projects                        lists the projects
  orbit use <project>                   changes the active project
  orbit status [--json]                 where the project stands
  orbit dashboard [--port 4173]         only the dashboard
  orbit demo                            project with simulated data
  orbit agents release                  clears agents left stuck by a crash

Without the \`orbit\` shortcut, use \`node orbit.mjs\` in the Orbit folder.

For the agents (always with --as <agent>)
  now "text" [--task T1]
  connect [project | folder | "what to build" --name "..."]     executive
  request new --title --brief [--direct]                        executive
  request scope R1 --requirements                               po
  request deliver R1 --summary                                  pm (or executive, if direct)
  request cancel R1 --reason                                    executive
  request show R1
  scaffold --arch --lang --framework [--extras]                 developer (empty folder)
  task new --request R1 --title --description --criteria "a; b" [--depends T1,T2]
                                                                pm (or executive, if direct)
  task start T1 [--branch name]                                 developer
  task submit T1 --note                                         developer
  task approve T1 --note | task return T1 --note                qa
  task block T1 --note                                          developer, qa, pm
  task show T1
  approval list
  approval answer A1 --approve|--reject [--note]                operator, through executive
  asset list | asset use <file> [--task T1]
  improvement propose --agent --problem --change                fine-tuning
  improvement applied A1                                        fine-tuning

Long text: pass "-" as the option value and the text through standard input.
--project <name> picks another project.`;
