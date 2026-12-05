# Example coding task

A real task the orchestrator ran against a separate web app (a study planner), kept here to show the format. The app's repo, the browser check (`checks/ui/focus-rings.mjs`) and the run logs are not part of this repo, so the paths are placeholders.

- `ui-b-focus-rings.json`: the task: which repo, the brief, read-only context files, the only files the model may write, and the checks that decide when it's done.
- `ui-b-focus-rings.md`: the brief the model gets, written as exact, checkable requirements.

Run one with `node orchestrate.mjs examples/ui-b-focus-rings.json` after filling in the paths.
