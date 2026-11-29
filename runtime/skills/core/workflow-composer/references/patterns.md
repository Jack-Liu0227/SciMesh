# Hybrid Workflow Patterns

## 1. Fetch -> Python Clean -> Quality Gate -> Conditional Branch -> AnySettled Join
- `tool` / `http` fetches raw records deterministically.
- `code` (`python`) validates and writes `SCIMESH_OUTPUT_JSON` with `{ "valid": true, "rows": 120 }`.
- `if_else` checks `nodes.clean.outputs.valid == true && nodes.clean.outputs.rows > 0`.
- `pass` branch runs `agent` (`data-analyst`) for deep interpretation.
- `fail` branch runs `human_gate` asking the operator to supply clean data.
- Final `template` (`join`, `joinMode: "any_settled"`) merges whichever branch ran.

## 2. Parallel Research + Deterministic Formatting
- Two `agent` branches with distinct `viewpoint` values investigate in parallel.
- `template` (`join`, `joinMode: "all"`) waits for both.
- `template` (`jinja`) compiles a standardized Markdown brief from `{{#nodes.join.handoff.summary#}}`.
