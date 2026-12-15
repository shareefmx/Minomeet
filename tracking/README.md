<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet AI — Centralized Software Lifecycle & CI/CD Audit Tracker

A deterministic, auditable tracking architecture covering Minomeet's development timeline from its earliest conceptual baseline (`v0.0.0`, first Git commit) through the latest verified release tags, builds, pull requests, workflow executions, quality metrics, and deployments.

---

## 1. System Architecture

- **Canonical Machine Source of Truth (`tracking-data` branch):** Normalized UTF-8 CSV files under `tracking/csv/`, sorted deterministically with strict column ordering and unique primary keys.
- **Human-Readable Audit Workbook (`tracking-data` branch):** `tracking/Minomeet_Master_Activity_Tracker.xlsx`, generated deterministically from the CSV datasets via `openpyxl` (`tracking/scripts/generate_workbook.py`).
- **Engine, Schemas & Automation (`main` branch):** Python scripts, JSON Schemas, configuration, tests, and `.github/workflows/activity-tracker.yml` reside on `main` so automated data commits never clutter `main` or recursively re-trigger application build/release pipelines.

```text
main branch                           tracking-data branch
├── .github/workflows/                ├── tracking/
│   └── activity-tracker.yml          │   ├── Minomeet_Master_Activity_Tracker.xlsx
└── tracking/                         │   └── csv/
    ├── README.md                     │       ├── master_activity_log.csv
    ├── tracking-config.yml           │       ├── version_history.csv
    ├── requirements.txt              │       ├── ... (29 normalized CSV datasets)
    ├── schemas/
    ├── scripts/
    └── tests/
```

---

## 2. Authoritative Data Sources

| Source | Coverage | Access Method |
|---|---|---|
| **Git Repository History** | All accessible commits, file deltas, renames, branches, tags, DCO trailers | `git` CLI (`fetch-depth: 0`) |
| **GitHub Pull Requests & Issues** | PR reviews, labels, merges, Dependabot bumps, issue lifecycle | GitHub GraphQL & REST APIs |
| **GitHub Actions** | All workflows, run attempts (preserving failed retries), jobs, steps, errors | GitHub Actions REST API |
| **GitHub Releases & Assets** | Releases, drafts, prereleases, installers, `SHA256SUMS.txt`, Sigstore bundles, SBOMs, cumulative downloads | GitHub Releases REST API |
| **GitHub Code Scanning** | CodeQL / Semgrep findings and resolution timestamps | GitHub Code Scanning API |
| **Codecov** | Historical line coverage timeline + `frontend` and `backend` flag metrics | Codecov Public API v2 |
| **OpenSSF Scorecard & Best Practices** | Scorecard 18 checks + OpenSSF Best Practices Project `17654` (`Gold`) | `api.scorecard.dev` & `bestpractices.dev` |
| **Website Repository & Vercel** | `shareefmx/minomeet-website` commits, PRs, `Validate Website` runs; optional live Vercel v6 deployments | GitHub REST API + optional `VERCEL_TOKEN` |

---

## 3. Directory & Schema Structure

- [tracking-config.yml](tracking-config.yml): Repository metadata, Minomeet brand palette (`#0B0F19`, `#312E81`, `#4F46E5`, `#7C3AED`, `#FACC15`), 17-status conditional colour system, platform matrix, product area matchers, sync budgets, and security redaction config.
- [schemas/master_activity_log.schema.json](schemas/master_activity_log.schema.json): JSON Schema enforcing the canonical 51-column `MASTER ACTIVITY LOG` record contract.
- [schemas/datasets.schema.json](schemas/datasets.schema.json): Canonical column ordering, primary keys, and deterministic sort keys for all 29 CSV files backing worksheets `02` through `31`.

---

## 4. Workbook Guide (31 Worksheets)

1. `01 MASTER DASHBOARD` — Executive KPI cards, formula-backed project/build/CI/quality/security/download metrics, Automation Health monitor, and 12 live charts.
2. `02 MASTER ACTIVITY LOG` — Unified 51-column chronological audit ledger.
3. `03 VERSION HISTORY` through `31 CONFIG AND LEGEND` — Normalized domain worksheets strictly ordered per `tracking-config.yml`.
4. Unsupported platforms (**Windows ARM64**, **Linux ARM64**) are tracked explicitly as `UNAVAILABLE` (`is_supported_platform=false`) and never reported as successful builds.
5. `BUG` and `ISSUE` remain distinct classification categories with independent `status` (`RESOLVED`, `IN PROGRESS`, etc.) and `severity` (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `INFO`).

---

## 5. Status & Data Confidence Definitions

Every status uses both explicit text and colour cues (never colour alone), and every record declares provenance via `data_confidence`:
- `OBSERVED`: Directly extracted from Git objects, GitHub APIs, Codecov API, Scorecard API, or Best Practices API.
- `INFERRED`: Deterministic classification from commit conventions, file paths, or baseline anchors (such as conceptual `v0.0.0` at first commit).
- `SNAPSHOT`: Point-in-time cumulative metrics (for example GitHub Release download counters; daily deltas accrue forward).
- `PARTIAL`: Observed record with incomplete sub-detail (such as expired 90-day job logs or deferred sync budget runs).
- `UNAVAILABLE`: Authoritative upstream unavailable, unconfigured, or uninitialized (documented explicitly in `DATA QUALITY`).

---

## 6. Historical Data Limitations

- **GitHub Actions Raw Logs Retention:** GitHub expires workflow log archives after **90 days**; additionally, raw stdout logs are intentionally excluded from public CSVs to prevent secret/token disclosure.
- **Download Trends:** GitHub Releases API exposes current cumulative download totals only; time-series deltas accrue forward from the first snapshot recorded on `tracking-data`.
- **Deleted Branches:** Pruned remote feature/Dependabot branch refs are recovered from `pull_requests.csv` metadata (`head_branch`) where Git refs no longer exist.
- **GitHub Wiki:** `shareefmx/Minomeet.wiki.git` is uninitialized (`Repository not found`) and marked `UNAVAILABLE`.
- **Dependabot Alerts & Secret Scanning:** Disabled / restricted on repository API without extra admin scope; Gitleaks/Semgrep/Cargo/pnpm audit runs remain tracked in `SECURITY AUDIT`.
- **Vercel & SonarCloud:** Live Vercel v6 deployments require optional `VERCEL_TOKEN`; live SonarCloud measures (`shareefmx_Minomeet`) require project activation on SonarCloud (`HTTP 404` otherwise).
- **Codecov Branch Coverage:** Codecov reports line coverage (`frontend` and `backend` flags) with `branches=0` unmeasured, reported honestly as `UNAVAILABLE`.

---

## 7. Required Permissions & Optional Secrets

| Mechanism | Scope | Purpose |
|---|---|---|
| `GITHUB_TOKEN` (Workflow default) | `contents: read` (top-level / PR validation); `contents: write` (`sync-and-publish` only on `tracking-data`) | Read PRs, Issues, Releases, Actions, Security; publish CSV/workbook updates to `tracking-data` |
| `VERCEL_TOKEN` *(Optional Secret)* | Read-only deployments scope | Fetch live & historical Vercel deployments for `minomeet.in` |
| `VERCEL_TEAM_ID` *(Optional Secret)* | Team ID string | Scope Vercel API requests if hosted under a Vercel team |

---

## 8. Manual & Automated Synchronization

### Local Manual Execution

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r tracking/requirements.txt

# Full historical backfill + CSV + workbook into local staging dir
python3 tracking/scripts/sync_tracker.py --mode backfill --data-dir tracking/.state/data --max-job-fetches 4500

# Validate datasets & workbook
python3 tracking/scripts/validate_tracker.py --csv-dir tracking/.state/data/csv --workbook tracking/.state/data/Minomeet_Master_Activity_Tracker.xlsx

# Run automated pytest verification
pytest -v tracking/tests
```

### Automated GitHub Actions Behavior

[`.github/workflows/activity-tracker.yml`](../.github/workflows/activity-tracker.yml) executes safely across:
- `workflow_run` (`completed`) for all 14 existing Minomeet workflows (excluding the tracker workflow itself)
- `push` (`branches-ignore: [tracking-data]`, plus tags `v*`)
- `pull_request` (runs read-only tests only; never runs untrusted PR code with write permissions or secrets)
- `issues`, `release`, `deployment_status`
- Scheduled cron reconciliation: hourly (`15 * * * *`), daily (`0 3 * * *`), weekly (`0 4 * * 0`), monthly (`0 5 1 * *`)
- Manual `workflow_dispatch` (`incremental`, `full`, or `backfill`)

Note: GitHub may disable scheduled workflows in public repositories after 60 days of repository inactivity; `workflow_dispatch` and event triggers continue working normally.

---

## 9. Security, Privacy & Data Retention Policy

- **Public-Safe Only:** Raw audio, meeting transcripts, user emails (other than public `@users.noreply.github.com` / GitHub handles), API tokens (`ghp_`, `github_pat_`, `AIza`, `AKIA`, `sk-`), OAuth client secrets, private keys, and authorization headers are scrubbed prior to disk writes.
- **Spreadsheet Formula Injection Protection:** Text cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are neutralized with a leading `'` before CSV/XLSX output.
- **Atomic Writes & Crash Recovery:** Temp-file `fsync` + `os.replace`, `fcntl.flock` concurrency locking, and pre-sync snapshot backups guarantee corrupted partial states never overwrite valid tracker artifacts.
- **Failure Preservation:** Failed workflow attempts (`run_attempt` 1, 2, ...) are never overwritten when subsequent retries succeed.
- **Retention:** Persistent CSVs and latest workbook reside permanently in Git history on `tracking-data`; downloadable workflow artifacts retain builds/workbooks for 90 days.

---

## 10. Troubleshooting

- **Rate-limit ceiling reached during backfill:** `collect_workflows_and_jobs` caches completed `(run_id, run_attempt)` rows in CSV checkpoints and resumes cleanly on the next run without losing prior progress.
- **Rebuilding workbook only:** Run `python3 tracking/scripts/generate_workbook.py --csv-dir <csv_dir> --output <xlsx_path>`.
- **Validation fails on formula prefix or schema header:** Inspect the reported row/column from `validate_tracker.py` and re-run `sync_tracker.py` so `sanitize_csv_value` normalizes the cell cleanly.
