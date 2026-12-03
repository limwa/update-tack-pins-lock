# Feature map: update-tack-pins-lock-action

One file per user-facing behavior of the action, as a workflow author sees it.

| Feature           | File                                 | Entry points                                          |
| ----------------- | ------------------------------------ | ----------------------------------------------------- |
| Change report     | [change-report.md](change-report.md) | `changed`, `summary`, `tack-dir` outputs; job summary |
| Inputs to tack    | [inputs.md](inputs.md)               | `tack-dir`, `pins`, `exclude`, `accept` inputs        |
| Tack launcher     | [launcher.md](launcher.md)           | `tack` on PATH, `tack` input via nix                  |
| Failure reporting | [failures.md](failures.md)           | `::error::` + exit 1                                  |
