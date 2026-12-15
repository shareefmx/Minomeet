# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Collectors for GitHub PRs, Issues, Actions Runs/Jobs, Releases, Security, Coverage, Compliance, and Website."""

from __future__ import annotations

import re
from typing import Any

from common import (
    classify_platform_from_text,
    duration_seconds,
    fmt_ist,
    fmt_utc,
    make_event_id,
    normalize_github_status,
    now_utc,
    redact_text,
)
from github_client import ApiClient

BUMP_RE = re.compile(r"(?i)bump\s+(?P<pkg>\S+)\s+from\s+(?P<frm>[^\s]+)\s+to\s+(?P<to>[^\s]+)")
SHA256_LINE_RE = re.compile(r"^([a-fA-F0-9]{64})\s+\*?(.+)$")


def _extract_pr_number_from_run(run: dict[str, Any]) -> str:
    prs = run.get("pull_requests") or []
    if prs and isinstance(prs, list):
        num = prs[0].get("number")
        if num:
            return str(num)
    return ""


def _parse_checksums_text(text: str) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for line in (text or "").splitlines():
        m = SHA256_LINE_RE.match(line.strip())
        if m:
            digest, fname = m.group(1).lower(), m.group(2).strip().split("/")[-1]
            mapping[fname] = digest
    return mapping


def _infer_asset_type_and_format(name: str) -> tuple[str, str]:
    low = name.lower()
    if low.endswith(".app.tar.gz.sig") or low.endswith(".nsis.zip.sig") or low.endswith(".appimage.tar.gz.sig") or (low.endswith(".sig") and ".tar" in low or low.endswith(".exe.sig") or low.endswith(".msi.sig") or low.endswith(".appimage.sig")):
        return ("updater-signature", "sig")
    if low.endswith(".sigstore.json") or low.endswith(".bundle") or "provenance" in low or low.endswith(".intoto.jsonl"):
        return ("signature-attestation", "sigstore-json" if "json" in low else "attestation")
    if low == "sha256sums.txt" or low.endswith(".sha256") or "checksums" in low:
        return ("checksums", "txt")
    if low.endswith(".cdx.json") or "cyclonedx" in low:
        return ("sbom", "cyclonedx-json")
    if low.endswith(".spdx.json") or "spdx" in low:
        return ("sbom", "spdx-json")
    if low == "latest.json":
        return ("updater-manifest", "json")
    if low.endswith(".dmg"):
        return ("installer", "dmg")
    if low.endswith(".app.tar.gz"):
        return ("updater-archive", "app.tar.gz")
    if low.endswith(".exe"):
        return ("installer", "exe")
    if low.endswith(".msi"):
        return ("installer", "msi")
    if low.endswith(".deb"):
        return ("installer", "deb")
    if low.endswith(".appimage"):
        return ("installer", "AppImage")
    return ("release-file", name.rsplit(".", 1)[-1] if "." in name else "bin")


def collect_pull_requests(client: ApiClient, owner: str, repo: str, repo_slug: str) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """Fetch all PRs with reviews via GraphQL (fallback to REST if GraphQL fails)."""
    query = """
    query($owner: String!, $repo: String!, $cursor: String) {
      repository(owner: $owner, name: $repo) {
        pullRequests(first: 100, after: $cursor, orderBy: {field: CREATED_AT, direction: ASC}) {
          pageInfo { hasNextPage endCursor }
          nodes {
            number
            title
            state
            isDraft
            baseRefName
            headRefName
            headRefOid
            createdAt
            updatedAt
            mergedAt
            closedAt
            url
            additions
            deletions
            changedFiles
            author { login }
            mergedBy { login }
            mergeCommit { oid }
            commits { totalCount }
            labels(first: 20) { nodes { name } }
            reviews(first: 30) {
              totalCount
              nodes { state author { login } }
            }
          }
        }
      }
    }
    """
    nodes: list[dict[str, Any]] = []
    cursor: str | None = None
    gql_ok = True
    for _ in range(30):
        data, err = client.github_graphql(query, {"owner": owner, "repo": repo, "cursor": cursor})
        if err or not data or not data.get("repository"):
            gql_ok = False
            break
        prs_block = data["repository"]["pullRequests"]
        nodes.extend(prs_block.get("nodes") or [])
        page_info = prs_block.get("pageInfo") or {}
        if not page_info.get("hasNextPage"):
            break
        cursor = page_info.get("endCursor")

    if not gql_ok and not nodes:
        raw_prs, _ = client.github_paginated(f"repos/{repo_slug}/pulls", params={"state": "all", "sort": "created", "direction": "asc"})
        rows: list[dict[str, Any]] = []
        by_head: dict[str, dict[str, Any]] = {}
        for pr in raw_prs:
            author = ((pr.get("user") or {}).get("login")) or "unknown"
            merged_at = fmt_utc(pr.get("merged_at"))
            state = (pr.get("state") or "").upper()
            status = "SUCCESS" if merged_at else ("CANCELLED" if state == "CLOSED" else ("PENDING" if pr.get("draft") else "IN PROGRESS"))
            row = {
                "pr_number": str(pr.get("number", "")),
                "title": redact_text(pr.get("title")),
                "author": author,
                "state": "MERGED" if merged_at else state,
                "is_draft": "true" if pr.get("draft") else "false",
                "base_branch": ((pr.get("base") or {}).get("ref")) or "",
                "head_branch": ((pr.get("head") or {}).get("ref")) or "",
                "head_sha": ((pr.get("head") or {}).get("sha")) or "",
                "merge_commit_sha": pr.get("merge_commit_sha") or "",
                "created_at_utc": fmt_utc(pr.get("created_at")),
                "created_at_ist": fmt_ist(pr.get("created_at")),
                "updated_at_utc": fmt_utc(pr.get("updated_at")),
                "merged_at_utc": merged_at,
                "closed_at_utc": fmt_utc(pr.get("closed_at")),
                "merged_by": "",
                "review_count": "",
                "approved_count": "",
                "reviewers": "",
                "labels": "; ".join(lb.get("name", "") for lb in (pr.get("labels") or [])),
                "commits_count": "",
                "changed_files": "",
                "additions": "",
                "deletions": "",
                "is_dependabot": "true" if "dependabot" in author.lower() else "false",
                "version": "",
                "status": status,
                "source_url": pr.get("html_url") or "",
                "data_confidence": "PARTIAL",
            }
            rows.append(row)
            if row["head_branch"]:
                by_head[row["head_branch"]] = {"number": row["pr_number"], "merged_at": merged_at, "state": row["state"].lower()}
        return rows, by_head

    rows = []
    by_head = {}
    for pr in nodes:
        author = ((pr.get("author") or {}).get("login")) or "unknown"
        merged_by = ((pr.get("mergedBy") or {}).get("login")) or ""
        merge_sha = ((pr.get("mergeCommit") or {}).get("oid")) or ""
        merged_at = fmt_utc(pr.get("mergedAt"))
        state = (pr.get("state") or "").upper()
        rev_nodes = ((pr.get("reviews") or {}).get("nodes")) or []
        rev_count = (pr.get("reviews") or {}).get("totalCount", len(rev_nodes))
        approved_count = sum(1 for r in rev_nodes if (r or {}).get("state") == "APPROVED")
        reviewers = sorted({((r.get("author") or {}).get("login")) for r in rev_nodes if r and (r.get("author") or {}).get("login")})
        labels = [lb["name"] for lb in ((pr.get("labels") or {}).get("nodes") or []) if lb]
        is_dep = "dependabot" in author.lower() or ((pr.get("headRefName") or "").startswith("dependabot/"))

        if merged_at:
            status = "SUCCESS"
        elif state == "CLOSED":
            status = "CANCELLED"
        elif pr.get("isDraft"):
            status = "PENDING"
        else:
            status = "IN PROGRESS"

        row = {
            "pr_number": str(pr.get("number", "")),
            "title": redact_text(pr.get("title")),
            "author": author,
            "state": state,
            "is_draft": "true" if pr.get("isDraft") else "false",
            "base_branch": pr.get("baseRefName") or "",
            "head_branch": pr.get("headRefName") or "",
            "head_sha": pr.get("headRefOid") or "",
            "merge_commit_sha": merge_sha,
            "created_at_utc": fmt_utc(pr.get("createdAt")),
            "created_at_ist": fmt_ist(pr.get("createdAt")),
            "updated_at_utc": fmt_utc(pr.get("updatedAt")),
            "merged_at_utc": merged_at,
            "closed_at_utc": fmt_utc(pr.get("closedAt")),
            "merged_by": merged_by,
            "review_count": str(rev_count),
            "approved_count": str(approved_count),
            "reviewers": "; ".join(reviewers),
            "labels": "; ".join(labels),
            "commits_count": str(((pr.get("commits") or {}).get("totalCount")) or 0),
            "changed_files": str(pr.get("changedFiles") or 0),
            "additions": str(pr.get("additions") or 0),
            "deletions": str(pr.get("deletions") or 0),
            "is_dependabot": "true" if is_dep else "false",
            "version": "",
            "status": status,
            "source_url": pr.get("url") or "",
            "data_confidence": "OBSERVED",
        }
        rows.append(row)
        if row["head_branch"]:
            by_head[row["head_branch"]] = {"number": row["pr_number"], "merged_at": merged_at, "state": state.lower()}
    return rows, by_head


def collect_issues(client: ApiClient, repo_slug: str) -> list[dict[str, Any]]:
    raw_issues, _ = client.github_paginated(f"repos/{repo_slug}/issues", params={"state": "all", "sort": "created", "direction": "asc"})
    rows: list[dict[str, Any]] = []
    for item in raw_issues:
        if "pull_request" in item:
            continue
        labels = [lb.get("name", "") for lb in (item.get("labels") or [])]
        low_labels = " ".join(labels).lower()
        is_bug = "bug" in low_labels or "regression" in low_labels
        sev = "CRITICAL" if "critical" in low_labels else ("HIGH" if "security" in low_labels or "high" in low_labels else ("LOW" if "low" in low_labels else "MEDIUM"))
        state = (item.get("state") or "").lower()
        status = "RESOLVED" if state == "closed" else "IN PROGRESS"
        rows.append(
            {
                "record_id": make_event_id("issue", item.get("number")),
                "tracker_type": "BUG" if is_bug else "ISSUE",
                "source_type": "github_issue",
                "issue_number": str(item.get("number", "")),
                "pr_number": "",
                "commit_sha": "",
                "title": redact_text(item.get("title")),
                "category": "BUG" if is_bug else "ISSUE",
                "severity": sev,
                "priority": "P0" if sev == "CRITICAL" else ("P1" if sev == "HIGH" else "P2"),
                "product_area": "; ".join(labels) or "general",
                "version_affected": "",
                "fixed_in_version": "",
                "fixed_in_commit": "",
                "reported_at_utc": fmt_utc(item.get("created_at")),
                "reported_at_ist": fmt_ist(item.get("created_at")),
                "resolved_at_utc": fmt_utc(item.get("closed_at")),
                "actor": ((item.get("user") or {}).get("login")) or "unknown",
                "root_cause": redact_text(item.get("body"), max_length=250),
                "resolution": item.get("state_reason") or ("closed" if state == "closed" else ""),
                "is_regression": "true" if "regression" in low_labels else "false",
                "status": status,
                "source_url": item.get("html_url") or "",
                "data_confidence": "OBSERVED",
                "notes": f"Labels: {', '.join(labels)}" if labels else "",
            }
        )
    return rows


def collect_workflows_and_jobs(
    client: ApiClient,
    repo_slug: str,
    existing_jobs: list[dict[str, str]],
    *,
    max_job_fetches: int = 4500,
    prioritize_recent_only: bool = False,
    checkpoint_path: Any = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], int]:
    """
    Fetch all workflow runs and attempt-level jobs incrementally without hitting API rate limits.
    Preserves previous failed attempts when run_attempt > 1 and checkpoints to disk every 200 fetches.
    """
    from common import read_csv_rows, write_csv_atomic

    raw_runs, _ = client.github_paginated(f"repos/{repo_slug}/actions/runs", item_key="workflow_runs", max_pages=100)
    run_rows: list[dict[str, Any]] = []
    run_by_key: dict[str, dict[str, Any]] = {}

    checkpoint_rows = read_csv_rows(checkpoint_path) if checkpoint_path and checkpoint_path.exists() else []
    seed_jobs = list(existing_jobs) if len(existing_jobs) >= len(checkpoint_rows) else checkpoint_rows

    # Preserve existing job rows & determine which (run_id, attempt) terminal records are already cached.
    cached_run_attempts: set[tuple[str, str]] = set()
    for jr in seed_jobs:
        if jr.get("status") not in {"IN PROGRESS", "PENDING", "RETRYING"}:
            cached_run_attempts.add((str(jr.get("run_id", "")), str(jr.get("run_attempt", "1"))))

    jobs_by_attempt: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for jr in seed_jobs:
        jobs_by_attempt.setdefault((str(jr.get("run_id", "")), str(jr.get("run_attempt", "1"))), []).append(dict(jr))

    fetches_done = 0
    job_cols = list(seed_jobs[0].keys()) if seed_jobs else [
        "job_key", "job_id", "run_id", "run_attempt", "workflow_name", "job_name",
        "runner_os", "runner_name", "platform", "architecture", "raw_status",
        "raw_conclusion", "status", "started_at_utc", "started_at_ist",
        "completed_at_utc", "duration_seconds", "steps_count", "failed_step",
        "head_sha", "source_url", "data_confidence", "notes",
    ]

    # Identify missing (run, attempt_num) work items within budget and rate-limit headroom
    ordered_runs = sorted(raw_runs, key=lambda r: r.get("created_at") or "", reverse=prioritize_recent_only)
    pending_tasks: list[tuple[dict[str, Any], int]] = []
    attempt_meta_map: dict[tuple[str, str], dict[str, Any]] = {}

    for run in ordered_runs:
        run_id = str(run.get("id", ""))
        latest_attempt = int(run.get("run_attempt") or 1)
        attempt_meta_map[(run_id, str(latest_attempt))] = run
        for attempt_num in range(1, latest_attempt + 1):
            kp = (run_id, str(attempt_num))
            if kp not in cached_run_attempts:
                pending_tasks.append((run, attempt_num))

    def _fetch_one(task: tuple[dict[str, Any], int]) -> tuple[tuple[str, str], dict[str, Any] | None, list[dict[str, Any]] | None, int]:
        run, attempt_num = task
        run_id = str(run.get("id", ""))
        latest_attempt = int(run.get("run_attempt") or 1)
        attempt_s = str(attempt_num)
        kp = (run_id, attempt_s)
        calls = 0
        att_meta: dict[str, Any] | None = None
        if attempt_num < latest_attempt:
            att_data, err = client.github_get(f"repos/{repo_slug}/actions/runs/{run_id}/attempts/{attempt_num}", record_errors=False)
            calls += 1
            if not err and isinstance(att_data, dict):
                att_meta = att_data
        jobs_path = (
            f"repos/{repo_slug}/actions/runs/{run_id}/attempts/{attempt_num}/jobs?per_page=100"
            if attempt_num < latest_attempt or latest_attempt > 1
            else f"repos/{repo_slug}/actions/runs/{run_id}/jobs?per_page=100"
        )
        jdata, jerr = client.github_get(jobs_path, record_errors=False)
        calls += 1
        if jerr or not isinstance(jdata, dict):
            return kp, att_meta, None, calls

        wf_name = run.get("name") or "Unknown Workflow"
        head_sha = run.get("head_sha") or ""
        collected_jobs: list[dict[str, Any]] = []
        for job in jdata.get("jobs") or []:
            job_id = str(job.get("id", ""))
            j_name = job.get("name") or ""
            runner_os = job.get("runner_os") or ""
            runner_name = job.get("runner_name") or ""
            plat, _, arch, _ = classify_platform_from_text(f"{j_name} {runner_os} {runner_name}")
            j_raw_status = job.get("status") or ""
            j_raw_concl = job.get("conclusion") or ""
            j_status = normalize_github_status(j_raw_status, j_raw_concl, attempt_num)
            steps = job.get("steps") or []
            failed_steps = [s.get("name", "") for s in steps if s.get("conclusion") in {"failure", "timed_out", "action_required"}]
            started = fmt_utc(job.get("started_at"))
            completed = fmt_utc(job.get("completed_at"))
            collected_jobs.append(
                {
                    "job_key": f"{job_id}:a{attempt_s}",
                    "job_id": job_id,
                    "run_id": run_id,
                    "run_attempt": attempt_s,
                    "workflow_name": wf_name,
                    "job_name": redact_text(j_name),
                    "runner_os": runner_os,
                    "runner_name": runner_name,
                    "platform": plat,
                    "architecture": arch,
                    "raw_status": j_raw_status,
                    "raw_conclusion": j_raw_concl,
                    "status": j_status,
                    "started_at_utc": started,
                    "started_at_ist": fmt_ist(job.get("started_at")),
                    "completed_at_utc": completed,
                    "duration_seconds": duration_seconds(job.get("started_at"), job.get("completed_at")),
                    "steps_count": str(len(steps)),
                    "failed_step": "; ".join(failed_steps[:3]),
                    "head_sha": head_sha,
                    "source_url": job.get("html_url") or run.get("html_url") or "",
                    "data_confidence": "OBSERVED",
                    "notes": "",
                }
            )
        return kp, att_meta, collected_jobs, calls

    if pending_tasks and max_job_fetches > 0:
        from concurrent.futures import ThreadPoolExecutor

        batch_size = 200
        tasks_to_run = pending_tasks[:max_job_fetches]
        workers = 8 if len(tasks_to_run) > 10 else 1
        for start in range(0, len(tasks_to_run), batch_size):
            if client.rate_limit_remaining is not None and client.rate_limit_remaining <= client.rate_limit_floor:
                break
            chunk = tasks_to_run[start : start + batch_size]
            if workers > 1:
                with ThreadPoolExecutor(max_workers=workers) as pool:
                    results = list(pool.map(_fetch_one, chunk))
            else:
                results = [_fetch_one(t) for t in chunk]
            for kp, att_meta, collected_jobs, calls in results:
                fetches_done += calls
                if att_meta is not None:
                    attempt_meta_map[kp] = att_meta
                if collected_jobs is not None:
                    jobs_by_attempt[kp] = collected_jobs
                    cached_run_attempts.add(kp)
            if checkpoint_path:
                all_ckpt = [j for jl in jobs_by_attempt.values() for j in jl]
                write_csv_atomic(checkpoint_path, job_cols, all_ckpt, ["started_at_utc", "run_id", "job_id"])
                print(f"    ... checkpointed {len(cached_run_attempts)} run-attempts ({fetches_done} job API calls, rate_limit_remaining={client.rate_limit_remaining})")

    for run in ordered_runs:
        run_id = str(run.get("id", ""))
        latest_attempt = int(run.get("run_attempt") or 1)
        wf_name = run.get("name") or "Unknown Workflow"
        wf_path = run.get("path") or ""
        event = run.get("event") or ""
        branch = run.get("head_branch") or ""
        head_sha = run.get("head_sha") or ""
        pr_num = _extract_pr_number_from_run(run)
        actor = ((run.get("triggering_actor") or run.get("actor") or {}).get("login")) or "unknown"

        for attempt_num in range(1, latest_attempt + 1):
            attempt_s = str(attempt_num)
            key_pair = (run_id, attempt_s)
            attempt_meta = attempt_meta_map.get(key_pair)
            att_jobs = jobs_by_attempt.get(key_pair, [])
            if attempt_meta is not None:
                raw_st = attempt_meta.get("status") or ""
                raw_con = attempt_meta.get("conclusion") or ""
                created_at = attempt_meta.get("created_at")
                started_at = attempt_meta.get("run_started_at") or created_at
                updated_at = attempt_meta.get("updated_at")
            else:
                # Reconstruct failed earlier attempt metadata cleanly from its jobs when attempt endpoint skipped
                raw_st = "completed"
                any_fail = any(j["status"] in {"FAILED", "ERROR"} for j in att_jobs)
                any_cancel = any(j["status"] == "CANCELLED" for j in att_jobs)
                raw_con = "failure" if any_fail else ("cancelled" if any_cancel else "unknown")
                created_at = min((j["started_at_utc"] for j in att_jobs if j.get("started_at_utc")), default=run.get("created_at"))
                started_at = created_at
                updated_at = max((j["completed_at_utc"] for j in att_jobs if j.get("completed_at_utc")), default=created_at)

            norm_status = normalize_github_status(raw_st, raw_con, attempt_num)
            failed_jobs_count = sum(1 for j in att_jobs if j["status"] in {"FAILED", "ERROR"})
            run_key = f"{run_id}:a{attempt_s}"
            row = {
                "run_key": run_key,
                "run_id": run_id,
                "run_attempt": attempt_s,
                "run_number": str(run.get("run_number", "")),
                "workflow_id": str(run.get("workflow_id", "")),
                "workflow_name": wf_name,
                "workflow_path": wf_path,
                "event": event,
                "branch": branch,
                "head_sha": head_sha,
                "pr_number": pr_num,
                "actor": actor,
                "raw_status": raw_st,
                "raw_conclusion": raw_con,
                "status": norm_status,
                "created_at_utc": fmt_utc(created_at),
                "created_at_ist": fmt_ist(created_at),
                "run_started_at_utc": fmt_utc(started_at),
                "updated_at_utc": fmt_utc(updated_at),
                "duration_seconds": duration_seconds(started_at, updated_at),
                "jobs_count": str(len(att_jobs)),
                "failed_jobs_count": str(failed_jobs_count),
                "is_retry": "true" if attempt_num > 1 else "false",
                "version": "",
                "source_url": run.get("html_url") or "",
                "data_confidence": "OBSERVED" if attempt_meta is not None else "PARTIAL",
                "notes": (
                    "Earlier attempt preserved before retry."
                    if attempt_num < latest_attempt
                    else ("Job details deferred by sync budget." if not att_jobs and key_pair not in cached_run_attempts else "")
                ),
            }
            run_rows.append(row)
            run_by_key[run_key] = row

    all_job_rows = [j for job_list in jobs_by_attempt.values() for j in job_list]
    return run_rows, all_job_rows, fetches_done


def derive_builds_errors_and_tests(
    workflow_runs: list[dict[str, Any]],
    workflow_jobs: list[dict[str, Any]],
    commit_version_map: dict[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Derive build_history, error_log, test_results, and workflow-duration performance records cleanly."""
    run_lookup = {r["run_key"]: r for r in workflow_runs}
    latest_success_by_wf: dict[str, str] = {}
    for r in sorted(workflow_runs, key=lambda x: (x["created_at_utc"], x["run_id"], x["run_attempt"])):
        if r["status"] == "SUCCESS":
            latest_success_by_wf[r["workflow_name"]] = r["run_id"]

    builds: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    tests: list[dict[str, Any]] = []
    perf_rows: list[dict[str, Any]] = []

    build_wf_names = {"Build", "Build Test", "Release", "Build and Test - macOS (Ad-hoc)", "Build and Test - Windows", "Build and Test - Linux"}

    for j in workflow_jobs:
        wf = j["workflow_name"]
        jname = j["job_name"]
        low_j = f"{wf} {jname}".lower()
        rkey = f"{j['run_id']}:a{j['run_attempt']}"
        parent_run = run_lookup.get(rkey, {})
        ver = commit_version_map.get(j["head_sha"], "") or parent_run.get("version", "")

        # 1. Builds
        if wf in build_wf_names or jname.startswith("Build ") or "build (" in low_j:
            plat, os_name, arch, triple = classify_platform_from_text(f"{jname} {j['runner_os']} {j['runner_name']}")
            is_supported = plat not in {"Windows ARM64", "Linux ARM64"}
            installer_fmt = ", ".join(
                ["dmg", "app.tar.gz"] if os_name == "macOS"
                else (["exe", "msi"] if os_name == "Windows" else (["deb", "AppImage"] if os_name == "Linux" else []))
            )
            builds.append(
                {
                    "build_id": make_event_id("build", j["run_id"], f"a{j['run_attempt']}", j["job_id"]),
                    "run_id": j["run_id"],
                    "run_attempt": j["run_attempt"],
                    "job_id": j["job_id"],
                    "workflow_name": wf,
                    "job_name": jname,
                    "version": ver,
                    "commit_sha": j["head_sha"],
                    "branch": parent_run.get("branch", ""),
                    "platform": plat,
                    "os": os_name,
                    "architecture": arch,
                    "target_triple": triple,
                    "is_supported_platform": "true" if is_supported else "false",
                    "installer_formats": installer_fmt,
                    "build_mode": "release" if wf == "Release" else "ci-validation",
                    "started_at_utc": j["started_at_utc"],
                    "started_at_ist": j["started_at_ist"],
                    "completed_at_utc": j["completed_at_utc"],
                    "duration_seconds": j["duration_seconds"],
                    "signing_status": "ad-hoc+sigstore" if wf == "Release" and os_name == "macOS" else ("sigstore+provenance" if wf == "Release" else "ci-unsigned"),
                    "updater_verification": "minisign" if wf == "Release" else "not-applicable",
                    "sanitized_error": redact_text(j["failed_step"], max_length=300) if j["status"] in {"FAILED", "ERROR"} else "",
                    "status": j["status"],
                    "source_url": j["source_url"],
                    "data_confidence": j["data_confidence"],
                    "notes": j["notes"],
                }
            )

            if j["status"] == "SUCCESS" and j["duration_seconds"]:
                perf_rows.append(
                    {
                        "perf_id": make_event_id("perf-build", j["job_id"], f"a{j['run_attempt']}"),
                        "metric_category": "build-duration",
                        "metric_name": f"{plat} Build Duration ({wf})",
                        "platform": plat,
                        "version": ver,
                        "commit_sha": j["head_sha"],
                        "value": j["duration_seconds"],
                        "unit": "seconds",
                        "target_or_baseline": "< 2700s",
                        "measured_at_utc": j["completed_at_utc"] or j["started_at_utc"],
                        "measured_at_ist": j["started_at_ist"],
                        "status": "SUCCESS",
                        "source_system": "github_actions",
                        "source_url": j["source_url"],
                        "data_confidence": "OBSERVED",
                        "notes": "",
                    }
                )

        # 2. Errors from failed / timed-out jobs
        if j["status"] in {"FAILED", "ERROR"}:
            err_cat = (
                "security" if any(k in low_j for k in ("codeql", "semgrep", "gitleaks", "audit", "security", "fuzz"))
                else ("test" if any(k in low_j for k in ("test", "clippy", "typecheck", "lint"))
                      else ("release" if any(k in low_j for k in ("release", "sign", "preflight", "dmg", "msi"))
                            else "build"))
            )
            errors.append(
                {
                    "error_id": make_event_id("err-job", j["job_id"], f"a{j['run_attempt']}"),
                    "parent_event_id": make_event_id("wf", j["run_id"], f"a{j['run_attempt']}"),
                    "timestamp_utc": j["completed_at_utc"] or j["started_at_utc"],
                    "timestamp_ist": j["started_at_ist"],
                    "error_category": err_cat,
                    "severity": "HIGH" if wf in {"Release", "CI Quality & Tests"} else "MEDIUM",
                    "workflow_name": wf,
                    "run_id": j["run_id"],
                    "run_attempt": j["run_attempt"],
                    "job_id": j["job_id"],
                    "job_name": jname,
                    "platform": j["platform"],
                    "architecture": j["architecture"],
                    "version": ver,
                    "commit_sha": j["head_sha"],
                    "failed_step": j["failed_step"] or "Unknown step (log unavailable or setup failure)",
                    "sanitized_error": f"Job '{jname}' ended with conclusion={j['raw_conclusion']} at step '{j['failed_step'] or 'unknown'}'",
                    "root_cause": "See linked GitHub Actions job log; raw stdout excluded for public repo hygiene.",
                    "resolution": f"Later workflow run {latest_success_by_wf[wf]} passed on {wf}" if wf in latest_success_by_wf else "",
                    "resolved_by_run_id": latest_success_by_wf.get(wf, ""),
                    "status": "FAILED",
                    "source_url": j["source_url"],
                    "data_confidence": "OBSERVED",
                    "notes": "Original failed execution preserved unconditionally.",
                }
            )

        # 3. Test / Lint / Verification / Fuzz Jobs
        if any(k in low_j for k in ("test", "typecheck", "clippy", "fuzz", "reuse", "dco", "portability", "validation")):
            suite_type = (
                "frontend" if "frontend" in low_j
                else ("rust" if "rust" in low_j
                      else ("fuzz" if "fuzz" in low_j
                            else ("compliance" if any(k in low_j for k in ("reuse", "dco"))
                                  else "integration-scripts")))
            )
            framework = (
                "Vitest/Bun + TypeScript + ESLint" if suite_type == "frontend"
                else ("cargo test + clippy + rustfmt" if suite_type == "rust"
                      else ("cargo-fuzz + ASan" if suite_type == "fuzz" else "node/bash/python"))
            )
            tests.append(
                {
                    "test_run_id": make_event_id("test-job", j["job_id"], f"a{j['run_attempt']}"),
                    "run_id": j["run_id"],
                    "run_attempt": j["run_attempt"],
                    "job_id": j["job_id"],
                    "suite_name": jname,
                    "suite_type": suite_type,
                    "framework": framework,
                    "platform": j["platform"],
                    "version": ver,
                    "commit_sha": j["head_sha"],
                    "branch": parent_run.get("branch", ""),
                    "timestamp_utc": j["completed_at_utc"] or j["started_at_utc"],
                    "timestamp_ist": j["started_at_ist"],
                    "duration_seconds": j["duration_seconds"],
                    "tests_total": "",
                    "tests_passed": "",
                    "tests_failed": "",
                    "tests_skipped": "",
                    "pass_rate_percent": "100.0" if j["status"] == "SUCCESS" else ("0.0" if j["status"] == "FAILED" else ""),
                    "status": j["status"],
                    "source_url": j["source_url"],
                    "data_confidence": "OBSERVED",
                    "notes": "Job-level result observed; per-case numeric counts require downloaded JUnit/log parsing.",
                }
            )

    # Document explicitly unsupported platforms in build_history so they are never omitted or reported as SUCCESS
    for unsupported_plat, os_name, arch, triple in [
        ("Windows ARM64", "Windows", "aarch64", "aarch64-pc-windows-msvc"),
        ("Linux ARM64", "Linux", "aarch64", "aarch64-unknown-linux-gnu"),
    ]:
        builds.append(
            {
                "build_id": make_event_id("build-unsupported", triple),
                "run_id": "",
                "run_attempt": "",
                "job_id": "",
                "workflow_name": "Release / Build Matrix",
                "job_name": f"Unsupported target ({triple})",
                "version": "v0.1.34",
                "commit_sha": "",
                "branch": "main",
                "platform": unsupported_plat,
                "os": os_name,
                "architecture": arch,
                "target_triple": triple,
                "is_supported_platform": "false",
                "installer_formats": "NONE",
                "build_mode": "unsupported",
                "started_at_utc": fmt_utc(now_utc()),
                "started_at_ist": fmt_ist(now_utc()),
                "completed_at_utc": "",
                "duration_seconds": "",
                "signing_status": "UNAVAILABLE",
                "updater_verification": "UNAVAILABLE",
                "sanitized_error": "",
                "status": "UNAVAILABLE",
                "source_url": "https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/release.yml",
                "data_confidence": "OBSERVED",
                "notes": f"{unsupported_plat} ({triple}) is not built or shipped in Minomeet release/CI workflows.",
            }
        )

    return builds, errors, tests, perf_rows


def collect_releases_assets_downloads_signing(
    client: ApiClient,
    repo_slug: str,
    existing_downloads: list[dict[str, str]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], dict[str, dict[str, Any]]]:
    raw_releases, _ = client.github_paginated(f"repos/{repo_slug}/releases", max_pages=20)
    raw_releases.sort(key=lambda r: r.get("created_at") or "")

    snap_dt = now_utc()
    snap_date = snap_dt.strftime("%Y-%m-%d")
    snap_utc = fmt_utc(snap_dt)
    snap_ist = fmt_ist(snap_dt)

    # Index previous snapshot by (asset_name, tag_name) latest before today for delta computation
    prev_dl_by_asset: dict[tuple[str, str], int] = {}
    for row in existing_downloads:
        if row.get("snapshot_date_utc", "") < snap_date:
            key = (row.get("tag_name", ""), row.get("asset_name", ""))
            try:
                prev_dl_by_asset[key] = max(prev_dl_by_asset.get(key, 0), int(row.get("cumulative_downloads") or 0))
            except ValueError:
                pass

    rel_rows: list[dict[str, Any]] = []
    asset_rows: list[dict[str, Any]] = []
    dl_rows: list[dict[str, Any]] = []
    signing_rows: list[dict[str, Any]] = []
    releases_by_tag: dict[str, dict[str, Any]] = {}

    prev_ver = "v0.0.0"
    for rel in raw_releases:
        rel_id = str(rel.get("id", ""))
        tag_name = rel.get("tag_name") or ""
        version = tag_name if tag_name.startswith("v") else f"v{tag_name}"
        if tag_name:
            releases_by_tag[tag_name] = rel

        is_draft = bool(rel.get("draft"))
        is_pre = bool(rel.get("prerelease"))
        assets = rel.get("assets") or []

        # Attempt to download SHA256SUMS.txt plain text checksums if present and rate-limit healthy
        checksum_map: dict[str, str] = {}
        for a in assets:
            aname = a.get("name") or ""
            if aname == "SHA256SUMS.txt" and a.get("browser_download_url"):
                resp, err = client.request("GET", a["browser_download_url"], headers={"Authorization": ""}, record_errors=False)
                if not err and resp is not None and len(resp.text) < 200_000:
                    checksum_map.update(_parse_checksums_text(resp.text))

        asset_names = [a.get("name", "") for a in assets]
        has_checksums = any("sha256sums" in n.lower() for n in asset_names)
        has_cosign = any(".sigstore.json" in n.lower() or n.lower().endswith(".bundle") for n in asset_names)
        has_prov = any("provenance" in n.lower() or ".intoto" in n.lower() for n in asset_names)
        has_sbom = any(".cdx.json" in n.lower() or ".spdx.json" in n.lower() for n in asset_names)
        has_minisign = any(n.lower().endswith(".sig") or n.lower() == "latest.json" for n in asset_names)
        total_dl = sum(int(a.get("download_count") or 0) for a in assets)

        plats_seen: list[str] = []
        for a in assets:
            aname = a.get("name") or ""
            asset_id = str(a.get("id", ""))
            atype, afmt = _infer_asset_type_and_format(aname)
            plat, os_name, arch, _ = classify_platform_from_text(aname)
            if atype in {"installer", "updater-archive"} and plat not in plats_seen:
                plats_seen.append(plat)
            size_b = int(a.get("size") or 0)
            dl_count = int(a.get("download_count") or 0)
            sha256 = checksum_map.get(aname, "")

            asset_rows.append(
                {
                    "asset_id": asset_id,
                    "release_id": rel_id,
                    "tag_name": tag_name,
                    "version": version,
                    "asset_name": aname,
                    "asset_type": atype,
                    "platform": plat if atype in {"installer", "updater-archive", "updater-signature"} else "Cross-Platform",
                    "architecture": arch if atype in {"installer", "updater-archive", "updater-signature"} else "all",
                    "installer_format": afmt,
                    "content_type": a.get("content_type") or "",
                    "size_bytes": str(size_b),
                    "size_mb": f"{size_b / (1024 * 1024):.2f}",
                    "sha256_checksum": sha256,
                    "download_count": str(dl_count),
                    "signing_status": "ad-hoc+sigstore" if os_name == "macOS" and has_cosign else ("sigstore+provenance" if has_cosign or has_prov else ("checksum-only" if has_checksums else "unsigned")),
                    "updater_verified": "true" if (aname.endswith(".sig") or (aname.endswith(".tar.gz") and f"{aname}.sig" in asset_names) or (aname.endswith(".exe") and f"{aname}.sig" in asset_names) or (aname.endswith(".AppImage") and f"{aname}.sig" in asset_names)) else "false",
                    "release_created_utc": fmt_utc(rel.get("created_at")),
                    "updated_at_utc": fmt_utc(a.get("updated_at")),
                    "status": "PENDING" if is_draft else "SUCCESS",
                    "download_url": a.get("browser_download_url") or "",
                    "data_confidence": "OBSERVED",
                    "notes": "",
                }
            )

            prev_val = prev_dl_by_asset.get((tag_name, aname))
            delta = str(dl_count - prev_val) if prev_val is not None else "0"
            dl_rows.append(
                {
                    "dl_id": make_event_id("dl", snap_date, tag_name, asset_id),
                    "snapshot_date_utc": snap_date,
                    "snapshot_at_utc": snap_utc,
                    "snapshot_at_ist": snap_ist,
                    "release_id": rel_id,
                    "tag_name": tag_name,
                    "version": version,
                    "asset_id": asset_id,
                    "asset_name": aname,
                    "platform": plat if atype in {"installer", "updater-archive", "updater-signature"} else "Cross-Platform",
                    "installer_format": afmt,
                    "cumulative_downloads": str(dl_count),
                    "delta_since_prev_snapshot": delta,
                    "status": "COMPLETED",
                    "source_url": rel.get("html_url") or "",
                    "data_confidence": "SNAPSHOT",
                }
            )

        rel_status = "PENDING" if is_draft else ("WARNING" if is_pre else "SUCCESS")
        rel_rows.append(
            {
                "release_id": rel_id,
                "tag_name": tag_name,
                "version": version,
                "previous_version": prev_ver,
                "name": redact_text(rel.get("name") or tag_name),
                "author": ((rel.get("author") or {}).get("login")) or "unknown",
                "is_draft": "true" if is_draft else "false",
                "is_prerelease": "true" if is_pre else "false",
                "target_commitish": rel.get("target_commitish") or "",
                "commit_sha": "",
                "created_at_utc": fmt_utc(rel.get("created_at")),
                "created_at_ist": fmt_ist(rel.get("created_at")),
                "published_at_utc": fmt_utc(rel.get("published_at")),
                "assets_count": str(len(assets)),
                "total_downloads": str(total_dl),
                "has_checksums": "true" if has_checksums else "false",
                "has_cosign_bundle": "true" if has_cosign else "false",
                "has_provenance": "true" if has_prov else "false",
                "has_sbom": "true" if has_sbom else "false",
                "has_minisign_sig": "true" if has_minisign else "false",
                "platforms_covered": "; ".join(plats_seen),
                "website_synced": "false" if is_draft else "PARTIAL",
                "readme_synced": "true",
                "status": rel_status,
                "source_url": rel.get("html_url") or "",
                "data_confidence": "OBSERVED",
                "notes": "Draft release awaiting publication." if is_draft else "",
            }
        )

        # Release-level signing & updater record clearly separating integrity from OS signing/notarization
        signing_rows.append(
            {
                "sign_id": make_event_id("sign", tag_name or rel_id),
                "version": version,
                "tag_name": tag_name,
                "platform": "Cross-Platform Release Bundle",
                "architecture": "multi",
                "mechanism": "Cosign Keyless + GitHub Provenance + Minisign Updater" if (has_cosign or has_minisign) else "SHA256 Checksums",
                "cosign_verified": "true" if has_cosign else "false",
                "provenance_verified": "true" if has_prov else "false",
                "minisign_verified": "true" if has_minisign else "false",
                "os_code_signed": "ad-hoc (macOS); unsigned (Windows/Linux)",
                "os_notarized": "false",
                "checksum_sha256_present": "true" if has_checksums else "false",
                "updater_key_fingerprint": "4A2116F4E71DB7E9" if version >= "v0.1.31" else "legacy-key",
                "timestamp_utc": fmt_utc(rel.get("published_at") or rel.get("created_at")),
                "timestamp_ist": fmt_ist(rel.get("published_at") or rel.get("created_at")),
                "status": "PENDING" if is_draft else ("SUCCESS" if has_cosign and has_prov and has_minisign else "WARNING"),
                "source_url": rel.get("html_url") or "",
                "data_confidence": "OBSERVED",
                "notes": "Release integrity verification (Sigstore/provenance/Minisign) is active; Apple Developer ID notarization & Windows Authenticode are not enabled.",
            }
        )
        if not is_draft:
            prev_ver = version

    return rel_rows, asset_rows, dl_rows, signing_rows, releases_by_tag


def collect_coverage(client: ApiClient, owner: str, repo: str, commit_version_map: dict[str, str]) -> list[dict[str, Any]]:
    commits, err = client.fetch_codecov_commits(owner, repo)
    flags, _ = client.fetch_codecov_flags(owner, repo)
    flag_map = {f.get("flag_name"): f.get("coverage") for f in flags if isinstance(f, dict)}
    fe_latest = f"{float(flag_map['frontend']):.2f}" if "frontend" in flag_map and flag_map["frontend"] is not None else ""
    be_latest = f"{float(flag_map['backend']):.2f}" if "backend" in flag_map and flag_map["backend"] is not None else ""

    rows: list[dict[str, Any]] = []
    for idx, c in enumerate(commits):
        totals = c.get("totals") or {}
        sha = c.get("commitid") or ""
        cov = totals.get("coverage")
        cov_s = f"{float(cov):.2f}" if cov is not None else ""
        ci_passed = c.get("ci_passed")
        status = "SUCCESS" if (cov is not None and float(cov) >= 80.0) else ("WARNING" if cov is not None else "UNAVAILABLE")
        rows.append(
            {
                "coverage_id": make_event_id("codecov", sha[:12], c.get("branch") or "all"),
                "commit_sha": sha,
                "branch": c.get("branch") or "",
                "version": commit_version_map.get(sha, ""),
                "timestamp_utc": fmt_utc(c.get("timestamp")),
                "timestamp_ist": fmt_ist(c.get("timestamp")),
                "scope": "combined",
                "files_count": str(totals.get("files") or 0),
                "lines_total": str(totals.get("lines") or 0),
                "lines_hit": str(totals.get("hits") or 0),
                "lines_missed": str(totals.get("misses") or 0),
                "line_coverage_percent": cov_s,
                "branch_coverage_percent": "UNAVAILABLE",
                "frontend_coverage_percent": fe_latest if idx == 0 else "",
                "backend_coverage_percent": be_latest if idx == 0 else "",
                "ci_passed": "true" if ci_passed else "false",
                "status": status,
                "source_system": "codecov_api_v2",
                "source_url": f"https://app.codecov.io/gh/{owner}/{repo}/commit/{sha}",
                "data_confidence": "OBSERVED",
                "notes": "Codecov API reports branches=0 (unmeasured)." if idx == 0 else "",
            }
        )
    if not rows and err:
        rows.append(
            {
                "coverage_id": "codecov:unavailable",
                "commit_sha": "",
                "branch": "main",
                "version": "",
                "timestamp_utc": fmt_utc(now_utc()),
                "timestamp_ist": fmt_ist(now_utc()),
                "scope": "combined",
                "files_count": "",
                "lines_total": "",
                "lines_hit": "",
                "lines_missed": "",
                "line_coverage_percent": "",
                "branch_coverage_percent": "UNAVAILABLE",
                "frontend_coverage_percent": "",
                "backend_coverage_percent": "",
                "ci_passed": "",
                "status": "UNAVAILABLE",
                "source_system": "codecov_api_v2",
                "source_url": f"https://app.codecov.io/gh/{owner}/{repo}",
                "data_confidence": "UNAVAILABLE",
                "notes": redact_text(err),
            }
        )
    return rows


def collect_security_and_compliance(
    client: ApiClient,
    owner: str,
    repo: str,
    repo_slug: str,
    workflow_runs: list[dict[str, Any]],
    git_commits: list[dict[str, Any]],
    best_practices_id: int,
    sonar_key: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, str]]]:
    """Collect security alerts + scan runs, and compliance checks (Scorecard, Best Practices, REUSE, DCO, Sonar)."""
    sec_rows: list[dict[str, Any]] = []
    comp_rows: list[dict[str, Any]] = []
    unavailable_notes: list[dict[str, str]] = []

    # 1. GitHub Code Scanning Alerts (CodeQL / Semgrep)
    cs_alerts, cs_err = client.github_paginated(f"repos/{repo_slug}/code-scanning/alerts", params={"state": "all"}, max_pages=20)
    if cs_err and not cs_alerts:
        unavailable_notes.append({"source": "code-scanning-alerts", "reason": redact_text(cs_err)})
    for al in cs_alerts:
        num = str(al.get("number", ""))
        rule = al.get("rule") or {}
        tool = (al.get("tool") or {}).get("name") or "CodeScanning"
        state = (al.get("state") or "").lower()
        sev = (rule.get("security_severity_level") or rule.get("severity") or "medium").upper()
        if sev not in {"CRITICAL", "HIGH", "MEDIUM", "LOW"}:
            sev = "MEDIUM" if sev == "WARNING" else "LOW"
        loc = (al.get("most_recent_instance") or {}).get("location") or {}
        comp_path = loc.get("path") or ""
        sha = (al.get("most_recent_instance") or {}).get("commit_sha") or ""
        status = "RESOLVED" if state in {"fixed", "dismissed"} else ("WARNING" if sev in {"MEDIUM", "LOW"} else "FAILED")
        sec_rows.append(
            {
                "finding_id": make_event_id("cs-alert", tool, num),
                "source_tool": tool,
                "record_kind": "code-scanning-alert",
                "alert_number": num,
                "rule_id": rule.get("id") or "",
                "severity": sev,
                "title": redact_text(rule.get("description") or rule.get("name") or rule.get("id")),
                "affected_component": comp_path,
                "commit_sha": sha,
                "run_id": "",
                "created_at_utc": fmt_utc(al.get("created_at")),
                "created_at_ist": fmt_ist(al.get("created_at")),
                "resolved_at_utc": fmt_utc(al.get("fixed_at") or al.get("dismissed_at")),
                "dismissed_reason": al.get("dismissed_reason") or "",
                "status": status,
                "source_url": al.get("html_url") or "",
                "data_confidence": "OBSERVED",
                "notes": f"state={state}",
            }
        )

    # 2. Check Dependabot / Secret Scanning availability (read-only)
    _, dep_err = client.github_get(f"repos/{repo_slug}/dependabot/alerts?per_page=1", record_errors=False)
    if dep_err:
        unavailable_notes.append({"source": "dependabot-alerts", "reason": redact_text(dep_err)})
    _, sec_err = client.github_get(f"repos/{repo_slug}/secret-scanning/alerts?per_page=1", record_errors=False)
    if sec_err:
        unavailable_notes.append({"source": "secret-scanning-alerts", "reason": redact_text(sec_err)})

    # 3. Security & Fuzz & CodeQL workflow runs
    sec_wf_set = {
        "Security Scanning (Semgrep, Secrets & Dependencies)",
        "CodeQL Static Analysis",
        "Dynamic Security & Fuzz Testing",
        "Scorecard supply-chain security",
    }
    for r in workflow_runs:
        if r["workflow_name"] in sec_wf_set:
            sec_rows.append(
                {
                    "finding_id": make_event_id("sec-run", r["run_id"], f"a{r['run_attempt']}"),
                    "source_tool": r["workflow_name"],
                    "record_kind": "security-scan-run",
                    "alert_number": "",
                    "rule_id": r["event"],
                    "severity": "HIGH" if r["status"] in {"FAILED", "ERROR"} else "INFO",
                    "title": f"{r['workflow_name']} ({r['branch']})",
                    "affected_component": r["workflow_path"],
                    "commit_sha": r["head_sha"],
                    "run_id": r["run_id"],
                    "created_at_utc": r["created_at_utc"],
                    "created_at_ist": r["created_at_ist"],
                    "resolved_at_utc": r["updated_at_utc"],
                    "dismissed_reason": "",
                    "status": r["status"],
                    "source_url": r["source_url"],
                    "data_confidence": "OBSERVED",
                    "notes": f"attempt={r['run_attempt']}",
                }
            )

    # 4. Compliance: OpenSSF Scorecard
    sc_data, sc_err = client.fetch_scorecard(owner, repo)
    if sc_data:
        sc_date = fmt_utc(sc_data.get("date"))
        sc_sha = ((sc_data.get("repo") or {}).get("commit")) or ""
        score = sc_data.get("score")
        comp_rows.append(
            {
                "compliance_id": make_event_id("scorecard-overall", sc_date[:10]),
                "framework": "OpenSSF Scorecard",
                "check_name": "Overall Score",
                "score_or_level": str(score),
                "max_score": "10",
                "status": "SUCCESS" if (score is not None and float(score) >= 7.0) else "WARNING",
                "assessed_at_utc": sc_date,
                "assessed_at_ist": fmt_ist(sc_data.get("date")),
                "commit_sha": sc_sha,
                "run_id": "",
                "evidence_summary": f"Overall {score}/10 across {len(sc_data.get('checks') or [])} checks.",
                "source_system": "api.scorecard.dev",
                "source_url": f"https://scorecard.dev/viewer/?uri=github.com/{repo_slug}",
                "data_confidence": "OBSERVED",
                "notes": "",
            }
        )
        for chk in sc_data.get("checks") or []:
            cname = chk.get("name") or ""
            cscore = chk.get("score")
            if cscore is None or int(cscore) < 0:
                cst = "UNKNOWN"
            elif int(cscore) >= 7:
                cst = "SUCCESS"
            elif int(cscore) >= 4:
                cst = "WARNING"
            else:
                cst = "FAILED"
            comp_rows.append(
                {
                    "compliance_id": make_event_id("scorecard", cname, sc_date[:10]),
                    "framework": "OpenSSF Scorecard",
                    "check_name": cname,
                    "score_or_level": str(cscore),
                    "max_score": "10",
                    "status": cst,
                    "assessed_at_utc": sc_date,
                    "assessed_at_ist": fmt_ist(sc_data.get("date")),
                    "commit_sha": sc_sha,
                    "run_id": "",
                    "evidence_summary": redact_text(chk.get("reason") or "", max_length=250),
                    "source_system": "api.scorecard.dev",
                    "source_url": f"https://scorecard.dev/viewer/?uri=github.com/{repo_slug}",
                    "data_confidence": "OBSERVED",
                    "notes": "",
                }
            )
    elif sc_err:
        unavailable_notes.append({"source": "openssf-scorecard", "reason": redact_text(sc_err)})

    # 5. OpenSSF Best Practices (17654)
    bp_data, bp_err = client.fetch_best_practices(best_practices_id)
    if bp_data:
        upd = fmt_utc(bp_data.get("updated_at") or now_utc())
        for tier_label, pct_key, at_key in [
            ("Passing Tier", "badge_percentage_0", "achieved_passing_at"),
            ("Silver Tier", "badge_percentage_1", "achieved_silver_at"),
            ("Gold Tier", "badge_percentage_2", "achieved_gold_at"),
        ]:
            pct = bp_data.get(pct_key, 0)
            at_val = fmt_utc(bp_data.get(at_key)) or upd
            comp_rows.append(
                {
                    "compliance_id": make_event_id("bestpractices", best_practices_id, tier_label),
                    "framework": "OpenSSF Best Practices",
                    "check_name": tier_label,
                    "score_or_level": f"{pct}%",
                    "max_score": "100%",
                    "status": "SUCCESS" if int(pct or 0) == 100 else "IN PROGRESS",
                    "assessed_at_utc": at_val,
                    "assessed_at_ist": fmt_ist(at_val),
                    "commit_sha": "",
                    "run_id": "",
                    "evidence_summary": f"Tier completion {pct}% (achieved_at={at_val or 'pending'}).",
                    "source_system": "bestpractices.dev",
                    "source_url": f"https://www.bestpractices.dev/en/projects/{best_practices_id}",
                    "data_confidence": "OBSERVED",
                    "notes": "Self-assessment badge status.",
                }
            )
    elif bp_err:
        unavailable_notes.append({"source": "openssf-best-practices", "reason": redact_text(bp_err)})

    # 6. REUSE & DCO Aggregate + SonarCloud check
    total_commits = len(git_commits)
    dco_count = sum(1 for c in git_commits if c.get("dco_signed") == "true")
    comp_rows.append(
        {
            "compliance_id": "dco:commit-history",
            "framework": "Developer Certificate of Origin (DCO)",
            "check_name": "Signed-off-by trailer coverage",
            "score_or_level": f"{dco_count}/{total_commits}",
            "max_score": str(total_commits),
            "status": "SUCCESS" if dco_count == total_commits else "WARNING",
            "assessed_at_utc": fmt_utc(now_utc()),
            "assessed_at_ist": fmt_ist(now_utc()),
            "commit_sha": git_commits[-1]["commit_sha"] if git_commits else "",
            "run_id": "",
            "evidence_summary": f"{dco_count} of {total_commits} commits carry valid Signed-off-by trailer (enforced on PRs by dco.yml).",
            "source_system": "git+github_actions",
            "source_url": f"https://github.com/{repo_slug}/actions/workflows/dco.yml",
            "data_confidence": "OBSERVED",
            "notes": "",
        }
    )

    for r in workflow_runs:
        if r["workflow_name"] in {"REUSE & SPDX Licensing Compliance", "DCO Check"}:
            comp_rows.append(
                {
                    "compliance_id": make_event_id("comp-run", r["run_id"], f"a{r['run_attempt']}"),
                    "framework": "REUSE / SPDX" if "REUSE" in r["workflow_name"] else "DCO Check",
                    "check_name": r["workflow_name"],
                    "score_or_level": r["status"],
                    "max_score": "PASS",
                    "status": r["status"],
                    "assessed_at_utc": r["updated_at_utc"] or r["created_at_utc"],
                    "assessed_at_ist": r["created_at_ist"],
                    "commit_sha": r["head_sha"],
                    "run_id": r["run_id"],
                    "evidence_summary": f"Branch={r['branch']}, attempt={r['run_attempt']}",
                    "source_system": "github_actions",
                    "source_url": r["source_url"],
                    "data_confidence": "OBSERVED",
                    "notes": "",
                }
            )

    sonar_data, sonar_err = client.fetch_sonarcloud(sonar_key)
    if sonar_data and sonar_data.get("component"):
        measures = {m["metric"]: m.get("value") for m in sonar_data["component"].get("measures", [])}
        comp_rows.append(
            {
                "compliance_id": make_event_id("sonar", sonar_key),
                "framework": "SonarQube Cloud",
                "check_name": "Quality Gate & Measures",
                "score_or_level": str(measures.get("alert_status", "UNKNOWN")),
                "max_score": "OK",
                "status": "SUCCESS" if measures.get("alert_status") == "OK" else "WARNING",
                "assessed_at_utc": fmt_utc(now_utc()),
                "assessed_at_ist": fmt_ist(now_utc()),
                "commit_sha": "",
                "run_id": "",
                "evidence_summary": str(measures),
                "source_system": "sonarcloud.io",
                "source_url": f"https://sonarcloud.io/project/overview?id={sonar_key}",
                "data_confidence": "OBSERVED",
                "notes": "",
            }
        )
    else:
        comp_rows.append(
            {
                "compliance_id": make_event_id("sonar", sonar_key),
                "framework": "SonarQube Cloud",
                "check_name": "Quality Gate & Measures",
                "score_or_level": "UNAVAILABLE",
                "max_score": "OK",
                "status": "UNAVAILABLE",
                "assessed_at_utc": fmt_utc(now_utc()),
                "assessed_at_ist": fmt_ist(now_utc()),
                "commit_sha": "",
                "run_id": "",
                "evidence_summary": redact_text(sonar_err or "Project not yet registered/activated on SonarCloud."),
                "source_system": "sonarcloud.io",
                "source_url": f"https://sonarcloud.io/project/overview?id={sonar_key}",
                "data_confidence": "UNAVAILABLE",
                "notes": "Requires SonarCloud project import & SONAR_TOKEN repository secret.",
            }
        )

    return sec_rows, comp_rows, unavailable_notes


def collect_dependency_updates(
    pr_rows: list[dict[str, Any]],
    git_commits: list[dict[str, Any]],
    repo_slug: str,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    seen_prs: set[str] = set()
    for pr in pr_rows:
        if pr.get("is_dependabot") == "true" or "deps" in pr.get("title", "").lower():
            seen_prs.add(pr["pr_number"])
            m = BUMP_RE.search(pr.get("title", ""))
            pkg = m.group("pkg") if m else pr.get("head_branch", "")
            frm = m.group("frm") if m else ""
            to = m.group("to") if m else ""
            hb = pr.get("head_branch", "")
            eco = "cargo" if "cargo" in hb else ("npm" if "npm" in hb or "frontend" in hb else ("github-actions" if "github_actions" in hb else "mixed"))
            rows.append(
                {
                    "dep_event_id": make_event_id("dep-pr", pr["pr_number"]),
                    "ecosystem": eco,
                    "package_name": pkg,
                    "from_version": frm,
                    "to_version": to,
                    "manifest_path": "frontend/src-tauri/Cargo.toml" if eco == "cargo" else ("frontend/package.json" if eco == "npm" else ".github/workflows"),
                    "pr_number": pr["pr_number"],
                    "commit_sha": pr.get("merge_commit_sha") or pr.get("head_sha") or "",
                    "is_dependabot": pr.get("is_dependabot", "false"),
                    "actor": pr.get("author", ""),
                    "timestamp_utc": pr.get("created_at_utc", ""),
                    "timestamp_ist": pr.get("created_at_ist", ""),
                    "merged_at_utc": pr.get("merged_at_utc", ""),
                    "audit_status": "PASSED" if pr.get("state") == "MERGED" else "PENDING",
                    "status": pr.get("status", "UNKNOWN"),
                    "source_url": pr.get("source_url", ""),
                    "data_confidence": "OBSERVED",
                    "notes": redact_text(pr.get("title"), max_length=200),
                }
            )

    for c in git_commits:
        if "(deps)" in c.get("subject", "").lower() or "dependabot" in c.get("subject", "").lower():
            m = BUMP_RE.search(c["subject"])
            rows.append(
                {
                    "dep_event_id": make_event_id("dep-commit", c["short_sha"]),
                    "ecosystem": "cargo/npm/actions",
                    "package_name": m.group("pkg") if m else c["subject"],
                    "from_version": m.group("frm") if m else "",
                    "to_version": m.group("to") if m else "",
                    "manifest_path": "",
                    "pr_number": "",
                    "commit_sha": c["commit_sha"],
                    "is_dependabot": "true" if "dependabot" in c.get("author_name", "").lower() else "false",
                    "actor": c["author_name"],
                    "timestamp_utc": c["author_date_utc"],
                    "timestamp_ist": c["author_date_ist"],
                    "merged_at_utc": c["author_date_utc"],
                    "audit_status": "MERGED",
                    "status": c["status"],
                    "source_url": c["source_url"],
                    "data_confidence": "OBSERVED",
                    "notes": c["subject"],
                }
            )
    return rows


def collect_website_and_deployments(
    client: ApiClient,
    website_repo_slug: str,
    release_rows: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], str | None]:
    """Collect website commits/PRs/CI from shareefmx/minomeet-website + optional Vercel deployments + release deployments."""
    web_rows: list[dict[str, Any]] = []
    dep_rows: list[dict[str, Any]] = []

    latest_pub = next((r["version"] for r in reversed(release_rows) if r["is_draft"] == "false"), "")

    # 1. Website repository commits, PRs, and Validate Website runs
    site_commits, _ = client.github_paginated(f"repos/{website_repo_slug}/commits", max_pages=10)
    for c in site_commits:
        sha = c.get("sha") or ""
        ci = c.get("commit") or {}
        au = ci.get("author") or {}
        msg = (ci.get("message") or "").splitlines()[0]
        web_rows.append(
            {
                "update_id": make_event_id("site-commit", sha[:12]),
                "record_type": "commit",
                "repo": website_repo_slug,
                "commit_sha": sha,
                "pr_number": "",
                "run_id": "",
                "branch": "main",
                "author": redact_text(au.get("name") or "unknown"),
                "title": redact_text(msg),
                "files_changed": "",
                "website_version": "",
                "app_version_parity": "PARTIAL",
                "timestamp_utc": fmt_utc(au.get("date")),
                "timestamp_ist": fmt_ist(au.get("date")),
                "duration_seconds": "",
                "status": "COMPLETED",
                "source_url": c.get("html_url") or "",
                "data_confidence": "OBSERVED",
                "notes": "",
            }
        )

    site_prs, _ = client.github_paginated(f"repos/{website_repo_slug}/pulls", params={"state": "all"}, max_pages=5)
    for pr in site_prs:
        merged = fmt_utc(pr.get("merged_at"))
        state = (pr.get("state") or "").upper()
        web_rows.append(
            {
                "update_id": make_event_id("site-pr", pr.get("number")),
                "record_type": "pull_request",
                "repo": website_repo_slug,
                "commit_sha": pr.get("merge_commit_sha") or "",
                "pr_number": str(pr.get("number", "")),
                "run_id": "",
                "branch": ((pr.get("head") or {}).get("ref")) or "",
                "author": ((pr.get("user") or {}).get("login")) or "unknown",
                "title": redact_text(pr.get("title")),
                "files_changed": "",
                "website_version": "",
                "app_version_parity": "PARTIAL",
                "timestamp_utc": fmt_utc(pr.get("created_at")),
                "timestamp_ist": fmt_ist(pr.get("created_at")),
                "duration_seconds": duration_seconds(pr.get("created_at"), pr.get("merged_at") or pr.get("closed_at")),
                "status": "SUCCESS" if merged else ("CANCELLED" if state == "CLOSED" else "IN PROGRESS"),
                "source_url": pr.get("html_url") or "",
                "data_confidence": "OBSERVED",
                "notes": f"PR #{pr.get('number')} ({'MERGED' if merged else state})",
            }
        )

    site_runs, _ = client.github_paginated(f"repos/{website_repo_slug}/actions/runs", item_key="workflow_runs", max_pages=5)
    for run in site_runs:
        st = normalize_github_status(run.get("status"), run.get("conclusion"), run.get("run_attempt") or 1)
        web_rows.append(
            {
                "update_id": make_event_id("site-run", run.get("id"), f"a{run.get('run_attempt', 1)}"),
                "record_type": "ci_validation",
                "repo": website_repo_slug,
                "commit_sha": run.get("head_sha") or "",
                "pr_number": _extract_pr_number_from_run(run),
                "run_id": str(run.get("id", "")),
                "branch": run.get("head_branch") or "",
                "author": ((run.get("actor") or {}).get("login")) or "unknown",
                "title": f"{run.get('name')} ({run.get('head_branch')})",
                "files_changed": "",
                "website_version": "",
                "app_version_parity": "PARTIAL",
                "timestamp_utc": fmt_utc(run.get("created_at")),
                "timestamp_ist": fmt_ist(run.get("created_at")),
                "duration_seconds": duration_seconds(run.get("run_started_at") or run.get("created_at"), run.get("updated_at")),
                "status": st,
                "source_url": run.get("html_url") or "",
                "data_confidence": "OBSERVED",
                "notes": f"conclusion={run.get('conclusion')}",
            }
        )

    # 2. Vercel deployments (if VERCEL_TOKEN is configured; otherwise honest UNAVAILABLE record)
    vercel_deps, vercel_err = client.fetch_vercel_deployments()
    if vercel_deps:
        for d in vercel_deps:
            uid = d.get("uid") or ""
            state = (d.get("state") or "").upper()
            st = "SUCCESS" if state == "READY" else ("FAILED" if state == "ERROR" else ("CANCELLED" if state == "CANCELED" else "IN PROGRESS"))
            created = d.get("createdAt") or d.get("created")
            ready = d.get("ready")
            c_iso = fmt_utc(now_utc()) if not created else _epoch_ms_to_iso(created)
            r_iso = _epoch_ms_to_iso(ready) if ready else ""
            meta = d.get("meta") or {}
            dep_rows.append(
                {
                    "deployment_id": make_event_id("vercel", uid),
                    "target": "minomeet.in",
                    "environment": d.get("target") or "preview",
                    "provider": "Vercel",
                    "version": latest_pub,
                    "commit_sha": meta.get("githubCommitSha") or "",
                    "branch": meta.get("githubCommitRef") or "",
                    "deployment_url": f"https://{d['url']}" if d.get("url") else "https://minomeet.in",
                    "created_at_utc": c_iso,
                    "created_at_ist": fmt_ist(c_iso),
                    "completed_at_utc": r_iso,
                    "duration_seconds": duration_seconds(c_iso, r_iso),
                    "website_links_verified": "PARTIAL",
                    "sanitized_error": "",
                    "status": st,
                    "source_system": "vercel_api_v6",
                    "source_url": d.get("inspectorUrl") or "https://minomeet.in",
                    "data_confidence": "OBSERVED",
                    "notes": f"state={state}",
                }
            )
    else:
        dep_rows.append(
            {
                "deployment_id": "vercel:unavailable",
                "target": "minomeet.in",
                "environment": "production",
                "provider": "Vercel",
                "version": latest_pub,
                "commit_sha": "",
                "branch": "main",
                "deployment_url": "https://minomeet.in",
                "created_at_utc": fmt_utc(now_utc()),
                "created_at_ist": fmt_ist(now_utc()),
                "completed_at_utc": "",
                "duration_seconds": "",
                "website_links_verified": "UNKNOWN",
                "sanitized_error": redact_text(vercel_err or "VERCEL_TOKEN not configured"),
                "status": "UNAVAILABLE",
                "source_system": "vercel_api_v6",
                "source_url": "https://minomeet.in",
                "data_confidence": "UNAVAILABLE",
                "notes": "Live Vercel deployment history unavailable without VERCEL_TOKEN; configure repository secret to track Vercel deployments automatically.",
            }
        )

    # 3. GitHub Release publication as Desktop Distribution Deployment Events
    for rel in release_rows:
        if rel["is_draft"] == "true":
            continue
        dep_rows.append(
            {
                "deployment_id": make_event_id("gh-release-dist", rel["tag_name"]),
                "target": "GitHub Releases Desktop Distribution",
                "environment": "prerelease" if rel["is_prerelease"] == "true" else "production",
                "provider": "GitHub Releases",
                "version": rel["version"],
                "commit_sha": rel["commit_sha"],
                "branch": rel["target_commitish"],
                "deployment_url": rel["source_url"],
                "created_at_utc": rel["created_at_utc"],
                "created_at_ist": rel["created_at_ist"],
                "completed_at_utc": rel["published_at_utc"] or rel["created_at_utc"],
                "duration_seconds": duration_seconds(rel["created_at_utc"], rel["published_at_utc"] or rel["created_at_utc"]),
                "website_links_verified": "true" if rel["version"] == latest_pub else "PARTIAL",
                "sanitized_error": "",
                "status": "SUCCESS" if rel["assets_count"] != "0" else "WARNING",
                "source_system": "github_releases",
                "source_url": rel["source_url"],
                "data_confidence": "OBSERVED",
                "notes": f"Published {rel['assets_count']} release assets across [{rel['platforms_covered']}].",
            }
        )

    return web_rows, dep_rows, vercel_err


def _epoch_ms_to_iso(val: Any) -> str:
    try:
        from datetime import datetime, timezone
        ts = float(val)
        if ts > 1e12:
            ts /= 1000.0
        return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (ValueError, TypeError):
        return ""
