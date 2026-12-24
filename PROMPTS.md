# Prompts log

Prompts used during development, in order, shortened to their main request. AI tool: Claude Code
(Claude Opus 5.6).

Arcedia builds on Mercadia, an open-source marketplace under the MIT license. See
[LICENSE](LICENSE).

## 2026-12-24

| # | Prompt (summary) | Result |
|---|---|---|
| 1 | Analyse the project guidelines and find a GitHub repository that fits them, to build on | Compared open-source stores and chose Mercadia |
| 2 | Download Mercadia and plan the setup, missing features and headline feature | Project downloaded, first plan written |
| 3 | Install the required tools and run the project | Runs on Windows without Docker through `scripts/local.mjs` |
| 4 | Turn it into a marketplace for game accounts, with escrow that pays only when buyer and seller are both satisfied. Write the architecture and build pipeline. Remove references to Mercadia | `docs/ARCHITECTURE.md` and `PLAN.md` written, project renamed to Arcedia, license notice kept |
| 5 | Remove the license and the README credit. Make a slide deck covering the summary, architecture, features, headline feature and pipeline | README credit removed, license notice kept, 12-slide deck made |
| 6 | Shorten this log and push the project to the team repository | This version |
