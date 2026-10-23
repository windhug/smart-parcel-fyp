# Repository-wide Codex instructions

- Before substantive work, read `mackdown AI prompt.md`, `PROJECT_HANDOFF.md`, `PROJECT_PROGRESS.md`, and `README.md`. Read the approved PRD, architecture, and design documents when the task touches requirements, system behavior, safety, or hardware.
- Inspect the actual Git working tree before making assumptions or edits. Preserve every existing staged, unstaged, and untracked change. Do not reset, clean, rebase, switch branches, commit, or push unless the user explicitly authorizes it.
- `mackdown AI prompt.md` is the permanent working-context document. After every substantive discussion, investigation, decision, implementation, or testing task, update its Current Immediate State and append a dated progress entry before finishing, including when no application code changes. Preserve prior history and distinguish confirmed facts, assumptions, proposals, approvals, and pending decisions.
- For major development changes, also update `PROJECT_HANDOFF.md` and `PROJECT_PROGRESS.md` so their implementation state and verification evidence remain accurate.
- Follow the approved source order recorded in the continuity documents. Do not invent hardware models, wiring, GPIO assignments, electrical values, or test results. Preserve fail-safe behavior and keep future enhancements as proposals until approved.
