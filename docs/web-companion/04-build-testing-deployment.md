# Web companion: build, tests, deployment, and measurements

## Local commands declared by the website

Run from the website repository root after installing dependencies:

```sh
npm install
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
npm run start
```

`npm run start` serves `out/` via `serve`; the website exports static HTML/CSS/JS. Commands are documented from `package.json` and README; no build, lint, typecheck, or test command was executed as part of this documentation pass.

## GitHub Pages workflow

`.github/workflows/pages.yml` runs on pushes to `main` and manual `workflow_dispatch`. It uses Ubuntu and Node 20, runs `npm ci`, configures Pages, sets `NEXT_PUBLIC_SITE_URL` from a repository variable or Pages origin, and chooses an empty/custom or Pages subpath `NEXT_PUBLIC_BASE_PATH`. It runs `npm run build`, uploads `./out`, and deploys with `actions/deploy-pages`. The workflow has `contents: read`, `pages: write`, `id-token: write`, and a concurrency group that cancels an earlier Pages deployment.

`next.config.mjs` sets `output: 'export'`, `trailingSlash: true`, `basePath`, `assetPrefix`, and unoptimized local image delivery. `site.config.ts` derives the canonical origin and base path from the two `NEXT_PUBLIC_*` environment variables. Vercel instructions are in the website README; no Vercel workflow was found.

## Dependency versions observed

`npm ls --depth=0` reported Next 14.2.35, React/React DOM 18.3.1, TypeScript 5.6.3, Tailwind 3.4.19, lucide-react 0.468.0, plus the declared type, ESLint, and CSS tooling. `package.json` declares four runtime dependencies and nine dev dependencies. The website package version is `1.0.0`; it does not control the desktop app version, which is resolved from GitHub release tags.

## Static test inventory

Four `*.test.ts` files exist under `tests/`: accordion keyboard handling, content audit, OS detection, and release metadata selection/fallbacks. `package.json` runs them with `bun test tests/`. The Pages workflow does not run that script in its inspected steps. Tests were not run; coverage and current test results are **Not verified**.

## Measured source and asset sizes

The following source scan excludes `.git`, `node_modules`, `.next`, `out`, and generated docs. It includes JSON manifests/lock data and YAML workflow files; line counts are newline counts, not logical code lines.

```text
CSS: 1 files, 140 lines, 2644 bytes
JSON: 4 files, 6255 lines, 218626 bytes
JavaScript: 2 files, 23 lines, 442 bytes
TSX: 15 files, 2547 lines, 105879 bytes
TypeScript: 12 files, 1081 lines, 35461 bytes
YAML: 1 files, 59 lines, 1504 bytes
TOTAL: 35 files, 10105 lines, 364556 bytes
```

Measured directory sizes from `du -sh`:

```text
180K  ../minomeet-website/src
1.3M  ../minomeet-website/public
24K   ../minomeet-website/tests
```

The `public/` directory includes the demo MP4/GIF and image assets. These values describe the inspected sibling checkout and may change.

## Not verified

The deployed site, live GitHub release response, GitHub Pages publication outcome, custom-domain configuration, font fetch behavior during static build, test results, accessibility across browsers, and production network requests were not verified. The current sibling working tree was clean at inspection time; this statement is only a checkout status observation.
