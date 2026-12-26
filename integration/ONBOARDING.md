# LTD integration onboarding prompt

Paste this into the coding agent working in the project repository:

The kit's files are served by your LTD site at `<server>/integration/` and `<server>` is the
origin shown on the Maintain page: `export.py`, `validate.py` (keep it beside `export.py`),
`manifest.toml`, `AGENT.md` and `ltd.yml` (goes in `.github/workflows/`). Download only these.

> Add the minimal LTD maintainer integration to this repository. First inspect the existing `AGENTS.md`, `CONTRIBUTING` guidance, and documented build scripts, then reuse their conventions and the established objdiff report path. Add `.ltd/manifest.toml`, `.ltd/export.py`, and suitable agent instructions (or a small reference from the existing instructions). Do not change compile behavior or unrelated project files. Do not run repository build scripts until you have inspected them because build scripts run untrusted code. If a GitHub Actions workflow is appropriate, base it on the maintainer-provided LTD integration kit and configure the existing documented report-generation command. Validate the manifest and exporter configuration. Ask the maintainer how agents should push and open pull requests and record the answer under PR rules; if they have no preference, leave LTD's default. Open a pull request for the maintainer to review; do not merge it.
