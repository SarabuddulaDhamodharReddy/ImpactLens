# ImpactLens

A JavaScript symbol-level code change impact analysis and dependency visualization platform.

## Development status

- Static analysis with TypeScript 5 compiler API, cross-file symbol resolution and reverse BFS.
- Baseline and edited workspace comparison: modified, added and deleted symbols.
- GitHub public repository import, optional read-only token for rate limits.
- Optional MongoDB report storage and Gemini explanations. No source code execution.
- React workspace, editor and dependency graph are in development.

## Run

Requires Node.js 22+ and npm.

```bash
npm ci
npm test
npm run start
# In a second terminal:
npm run dev
```

Open the URL printed by Vite. The API listens on port 3001 by default.
Copy the example environment file to `.env` for optional integrations.
Never commit credentials.

## Analysis boundary

The output is potential impact, not proven runtime breakage. Computed calls, runtime dependency injection, dynamic imports, bundler aliases and unsupported patterns may be incomplete. The GitHub importer limits the number of files and explicitly flags truncated imports.
