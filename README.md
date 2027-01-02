# ImpactLens

**Multi-language code change impact analysis and dependency visualization.** Import a public GitHub repository, explore its symbol graph, edit a source file using the integrated StackBlitz browser editor, then trace the potential impact on direct callers and transitive dependents.

## Live demo

**[Open ImpactLens](https://gitimpact.vercel.app/)** · [Import this project's full development branch directly](https://gitimpact.vercel.app/SarabuddulaDhamodharReddy/ImpactLens?ref=develop)

The application is hosted on the Vercel Hobby plan with a Render free web service as its origin. A public GitHub repository, branch, commit or standard file URL opens the corresponding source snapshot. No GitHub write permission is required. The original Render URL remains available as a fallback. Allow extra startup time if the free Render service has been idle.

### Two-minute demo

1. Open the live app and select **Load demo**.
2. Allow StackBlitz to open the temporary workspace. Select **Apply example change**, then **Analyze changes**.
3. Follow the changed `discount(price, rate)` contract to its direct caller `cartTotal()` and indirect caller `checkout()`. The unrelated formatter stays unaffected.
4. Select **Generate AI impact review** to see advisory mitigation and regression-test suggestions. The static graph and risk estimates work independently of Gemini.

## Quick start

Requirements: Node.js 22+ and npm.

```bash
npm ci
npm test
npm run build
npm start
```

Open **http://localhost:3001**. The bundled demonstration runs without external credentials. Click **Load demo**, approve the prompt to open StackBlitz, wait for the editor to connect, click **Apply example change**, then **Analyze changes**. The report should identify the changed `discount()` signature, direct impact `cartTotal()`, and indirect impact `checkout()`, with evidence paths. The unrelated formatter should not be affected.

For frontend development, run `npm start` and `npm run dev` in separate terminals. Open the Vite URL.

## Supported source languages

| Language                           | Analysis                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| JavaScript / JSX, TypeScript / TSX | TypeScript Compiler API symbol, alias and module resolution; calls, references, inheritance and instantiation                   |
| Python                             | Tree-sitter syntax, local declarations, uniquely resolved explicit module imports/aliases and calls                             |
| Java                               | Tree-sitter declarations, unique explicit class imports, package and static/local calls; conservative resolution                |
| C / C++                            | Experimental Tree-sitter declarations and unique local calls; does not infer cross-translation-unit linkage or virtual dispatch |
| Go, Rust, Ruby, PHP, C#            | On-demand Tree-sitter structural declarations and unique local calls; cross-module semantic resolution is not yet guaranteed    |

Other text-based languages and config files can be imported and edited using conservative file-level path analysis. Coverage is explicitly reported. The adapter registry makes further languages possible. StackBlitz is used as a text editor; running every language in its browser runtime is not supported. We do not claim complete semantic analysis for all languages. Dynamic calls, runtime dependency injection, compiler-specific features, overloaded Java methods, C/C++ pointers and cross-language bindings may be unresolved. Ambiguous matches are omitted, rather than guessed.

## Architecture

```text
GitHub URL -> immutable baseline -> language adapters -> symbol graph
                                -> edited workspace  -> new graph
                                      |
                         symbol diff + reverse BFS
                                      |
                    evidence paths / risk / test guidance
                                      |
       React + StackBlitz SDK + React Flow visualization
```

The Express API accepts in-memory source snapshots; ImpactLens never executes imported code. The embedded StackBlitz workspace receives source only after user consent, in a separate workspace directory with an inert root and no imported runtime scripts. StackBlitz is a third-party service and may require a supported browser/network; do not send confidential source or credentials. The StackBlitz SDK returns edited snapshots for analysis. Switching repositories automatically closes an unchanged workspace; if edits exist, the user may keep working, download the snapshot, or switch. The project uses an explicit Analyze button, rather than parsing every keystroke. The risk score is a transparent heuristic, not a measured probability. Module criticality includes downstream reach and recognizable application entry points; the report gives migration and regression-test suggestions. It does not claim an application will collapse without runtime evidence.

## Optional configuration

Copy `.env.example` to `.env`. Do not add actual secrets to Git.

- No GitHub token required for normal use: the public ZIP archive endpoint imports a snapshot and captures the commit SHA. Optional `GITHUB_TOKEN` enables a REST fallback; private repositories are rejected.
- `MONGODB_URI`: persists report summaries and evidence. Without it, the analyzer still works.
- `GEMINI_API_KEY`: optional AI-generated explanation of graph evidence; defaults to rule-based guidance without a key or if the provider fails. The UI offers an explicit opt-in to send bounded changed source excerpts for more concrete suggestions. The model does not replace the graph analysis.
- `GEMINI_MODEL`: configurable Gemini model (default `gemini-3.5-flash-lite`).
- `GEMINI_DAILY_LIMIT`: process-local shared AI request allowance per rolling 24 hours (default 10, maximum 20), with at most two attempts per minute and one simultaneous request. Repeated evidence-only reviews are cached for one hour. Limits reset on process restart; keep Google billing disabled and use the provider's free-tier quota as the hard limit. No paid fallback is configured.

After analyzing edits, use **Generate AI impact review** at the top of the impact report. Gemini receives bounded dependency evidence, including symbol and file paths, static risk assessments, contract changes, entry points and uncertainties. The review separates possible failure, mitigation and regression tests; AI cannot change the static graph or risk scores. Changed source excerpts are sent only if explicitly selected. Common credential patterns are redacted, but this is not comprehensive; never include confidential source or secrets. Google may use free-tier data to improve its products. Reports can be exported with AI findings. No API key is included in the browser bundle.

- `PORT`: server port (default 3001).

Never deploy the shared report-history API with sensitive repositories or credentials without implementing user authentication and report access controls.

## API

| Method | Route                    | Purpose                                            |
| ------ | ------------------------ | -------------------------------------------------- |
| GET    | /api/health              | Health and optional database status                |
| GET    | /api/demo                | Example files and patch                            |
| POST   | /api/repositories/import | Import a public GitHub URL and optional branch/ref |
| POST   | /api/graph               | Build the graph from a source snapshot             |
| POST   | /api/analyze             | Compare baseline and workspace                     |
| POST   | /api/explain             | Explain evidence and recommend tests               |
| GET    | /api/reports             | List persisted summaries when enabled              |

Direct link: replace the GitHub hostname with `gitimpact.vercel.app` and leave the owner/repository path unchanged. Example: `https://gitimpact.vercel.app/owner/repository` (optional `?ref=develop` for a branch). It automatically imports the public repository; no separate import click is needed. GitHub-style `/commit/<sha>`, `/tree/<branch>`, and `/blob/<branch>/<file>` links also load the corresponding repository snapshot. For branch names containing a slash use an encoded branch or the explicit `?ref=feature%2Fname` parameter. A successful import updates the browser address, and **Copy direct link** lets you share it. The same route works on a verified custom domain without code changes. The exact `github.com` to `gitimpact.com` replacement requires owning and configuring `gitimpact.com`.

## Verification

`npm test` covers cross-file aliases, direct/transitive impact, deleted files, formatting-only changes, cycles, multi-language adapters, module criticality, unfamiliar-language file fallback, API behavior, GitHub URL validation, and archive extraction limits, rule-based explanations, and mocked AI request/response and provider-failure behavior. A live AI call requires a configured key and is not part of automated tests. The deployed app's real Gemini response was separately verified through the Vercel address. StackBlitz adapter tests validate consent-safe project creation, snapshot mapping, and sensitive path rejection. The real external editor connection and SDK-applied change-to-analysis flow were verified in a browser; continued connectivity depends on the external service. `npm run build` generates the production frontend.

## Scope and next milestones

This is a working prototype, not a production-ready static analysis service. Current GitHub imports limit compressed archive size to 20 MB, total source to 4 MB, individual file size to 150 KB, and count to 200 files, and flag partial imports. Archives are inspected in memory; files are not extracted onto the filesystem. More advanced work includes full cross-language resolution, incremental parsing, large-project graph clustering, proper per-user accounts and saved workspaces, Git commit comparisons, and broader deployment scalability.

## Free demo deployment

The included Render blueprint targets the free web-service plan, serving the frontend and API on the same origin. A custom domain is optional. To use the literal "replace hub with impact" URL (for example, a domain shaped like gitimpact.com), the team must obtain and configure that domain; the repository route itself is already implemented. Domain registration is not provisioned by this repository. The live demonstration uses the free Vercel subdomain instead.

## Visual navigation

Inspired by the architecture-first grouping and ELK layout described in the [GitDiagram repository](https://github.com/ahmedkhaleel2004/gitdiagram), ImpactLens uses an independent, evidence-based hierarchy:

- Files grouped into real repository folders and components; each file name is an interactive link to its symbol graph.
- File → functions, classes, methods and top-level declarations → parameters and local variables, with resolved symbol links where available.
- GitHub-style collapsible source tree; select a source file to open the connected StackBlitz editor.
- Optional full file map, module and symbol views, zoom-to-fit, expanded view, and Mermaid text export.

The grouping and local variable metadata are determined without an AI call. No GitDiagram source code is copied; its public architecture is a design reference.

### Clean Vercel URL

The live `deploy/vercel` project is a static Vercel gateway. Its catch-all rewrite forwards the original repository path, assets, query string and API requests to the existing Render service. Deploy this directory as an Other/static project on a Hobby plan. No Gemini credentials or additional server are needed on Vercel. Keep Render available as the origin. API responses are not cacheable.
