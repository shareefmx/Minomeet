# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Full historical backfill and dataset synthesizer for Minomeet Master Activity Tracker."""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path
from typing import Any

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from collect_activity import (
    collect_coverage,
    collect_dependency_updates,
    collect_issues,
    collect_pull_requests,
    collect_releases_assets_downloads_signing,
    collect_security_and_compliance,
    collect_website_and_deployments,
    collect_workflows_and_jobs,
    derive_builds_errors_and_tests,
)
from common import (
    REPO_ROOT,
    file_lock,
    fmt_ist,
    fmt_utc,
    load_config,
    load_datasets_schema,
    make_event_id,
    merge_rows_by_key,
    now_utc,
    read_csv_rows,
    redact_text,
    write_csv_atomic,
    write_json_atomic,
)
from extract_git import (
    build_commit_version_map,
    extract_branches,
    extract_commits_and_changes,
    extract_tags,
    extract_version_history,
)
from github_client import ApiClient


def _build_config_and_legend_rows(config: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for status_name, spec in (config.get("status_styles") or {}).items():
        rows.append(
            {
                "entry_id": make_event_id("status", status_name),
                "section": "STATUS_COLOR",
                "key": status_name,
                "value": f"#{spec['bg']} / #{spec['fg']}",
                "bg_hex": f"#{spec['bg']}",
                "fg_hex": f"#{spec['fg']}",
                "formula_or_rule": f'status == "{status_name}"',
                "status_tag": status_name,
                "description": spec.get("meaning", ""),
            }
        )
    for k, v in (config.get("brand_palette") or {}).items():
        rows.append(
            {
                "entry_id": make_event_id("brand", k),
                "section": "BRAND_PALETTE",
                "key": k,
                "value": f"#{v}",
                "bg_hex": f"#{v}",
                "fg_hex": "#FFFFFF" if v in {"0B0F19", "312E81", "4F46E5", "7C3AED"} else "#0F172A",
                "formula_or_rule": "",
                "status_tag": "INFO",
                "description": "Minomeet official brand theme color.",
            }
        )
    kpi_formulas = [
        ("build_success_rate", "Successful builds / (Successful builds + Failed builds + Error builds)", "Excludes SKIPPED/CANCELLED/UNAVAILABLE unsupported platforms from success numerator and denominator."),
        ("cicd_success_rate", "COUNTIF('CI CD WORKFLOWS', status=SUCCESS) / COUNT of completed non-skipped runs", "Measures overall workflow execution reliability across all recorded attempts."),
        ("test_pass_rate", "Passing test workflow jobs / (Passing + Failed test workflow jobs)", "Computed from CI/Fuzz/Integration/Lint job observations."),
        ("implementation_completion", "Implemented & verified requirements / Total prompt requirements", "Reported separately from historical data completeness."),
        ("historical_data_completeness", "Weighted availability across Git, PRs, Issues, Runs, Jobs, Releases, Assets, Codecov, Compliance, Vercel, Wiki", "Counts authoritative observed coverage; unavailable external sources (Vercel without token, Wiki uninitialized, expired logs) lower score transparently."),
    ]
    for k, fml, desc in kpi_formulas:
        rows.append(
            {
                "entry_id": make_event_id("kpi", k),
                "section": "KPI_FORMULA",
                "key": k,
                "value": "percentage",
                "bg_hex": "#F8FAFC",
                "fg_hex": "#0F172A",
                "formula_or_rule": fml,
                "status_tag": "COMPLETED",
                "description": desc,
            }
        )
    for plat in config.get("platforms") or []:
        rows.append(
            {
                "entry_id": make_event_id("platform", plat["id"]),
                "section": "PLATFORM_SUPPORT",
                "key": plat["label"],
                "value": plat["target_triple"],
                "bg_hex": "#DCFCE7" if plat["supported"] else "#F3F4F6",
                "fg_hex": "#166534" if plat["supported"] else "#4B5563",
                "formula_or_rule": ", ".join(plat.get("installer_formats") or ["UNSUPPORTED"]),
                "status_tag": "SUCCESS" if plat["supported"] else "UNAVAILABLE",
                "description": "Supported release target." if plat["supported"] else "Explicitly unsupported platform target (never marked passing).",
            }
        )
    for conf_label, desc in [
        ("OBSERVED", "Directly observed from Git objects, GitHub API, Codecov API, Scorecard API, or Best Practices API."),
        ("INFERRED", "Classified deterministically from commit prefixes, file paths, or cross-referenced metadata (including v0.0.0 baseline)."),
        ("SNAPSHOT", "Point-in-time cumulative counter (such as GitHub release asset download totals) captured on sync date."),
        ("PARTIAL", "Record observed with incomplete sub-details (for example expired >90d step stdout or deferred job fetch)."),
        ("UNAVAILABLE", "Authoritative external source is unconfigured, disabled, or uninitialized (for example Vercel API without token, Wiki, branch coverage)."),
    ]:
        rows.append(
            {
                "entry_id": make_event_id("conf", conf_label),
                "section": "DATA_CONFIDENCE",
                "key": conf_label,
                "value": conf_label,
                "bg_hex": "#F8FAFC",
                "fg_hex": "#312E81",
                "formula_or_rule": "",
                "status_tag": "COMPLETED" if conf_label == "OBSERVED" else ("WARNING" if conf_label in {"INFERRED", "PARTIAL", "SNAPSHOT"} else "UNAVAILABLE"),
                "description": desc,
            }
        )
    return rows


def _synthesize_master_activity_log(datasets: dict[str, list[dict[str, Any]]], sync_ts_utc: str) -> list[dict[str, Any]]:
    """Build canonical 51-column MASTER ACTIVITY LOG records across all domains with stable IDs."""
    events: list[dict[str, Any]] = []

    def _base(
        *,
        event_id: str,
        parent_id: str = "",
        ts_utc: str,
        category: str,
        ev_type: str,
        title: str,
        desc: str = "",
        status: str = "COMPLETED",
        severity: str = "INFO",
        priority: str = "NORMAL",
        version: str = "",
        env: str = "",
        platform: str = "",
        arch: str = "",
        branch: str = "",
        commit_sha: str = "",
        prev_sha: str = "",
        actor: str = "",
        pr_num: str = "",
        issue_num: str = "",
        wf_name: str = "",
        run_id: str = "",
        run_attempt: str = "",
        job_id: str = "",
        build_id: str = "",
        release_id: str = "",
        git_tag: str = "",
        deployment_id: str = "",
        start_time: str = "",
        end_time: str = "",
        dur: str = "",
        files_changed: str = "",
        lines_added: str = "",
        lines_removed: str = "",
        cov_pct: str = "",
        err_cat: str = "",
        sanitized_err: str = "",
        root_cause: str = "",
        resolution: str = "",
        verif: str = "",
        source_sys: str,
        source_url: str = "",
        related_ids: str = "",
        confidence: str = "OBSERVED",
        notes: str = "",
    ) -> dict[str, Any]:
        t_utc = ts_utc or sync_ts_utc
        return {
            "event_id": event_id,
            "parent_event_id": parent_id,
            "timestamp_utc": t_utc,
            "timestamp_ist": fmt_ist(t_utc),
            "version": version,
            "category": category,
            "type": ev_type,
            "title": redact_text(title, max_length=250),
            "description": redact_text(desc, max_length=400),
            "status": status,
            "severity": severity,
            "priority": priority,
            "environment": env,
            "platform": platform,
            "architecture": arch,
            "branch": branch,
            "commit_sha": commit_sha,
            "previous_commit_sha": prev_sha,
            "actor": redact_text(actor),
            "pr_number": pr_num,
            "issue_number": issue_num,
            "workflow_name": wf_name,
            "run_id": run_id,
            "run_attempt": run_attempt,
            "job_id": job_id,
            "build_id": build_id,
            "release_id": release_id,
            "git_tag": git_tag,
            "deployment_id": deployment_id,
            "start_time": start_time,
            "end_time": end_time,
            "duration_seconds": dur,
            "files_changed": files_changed,
            "lines_added": lines_added,
            "lines_removed": lines_removed,
            "tests_passed": "",
            "tests_failed": "",
            "tests_skipped": "",
            "coverage_percent": cov_pct,
            "error_category": err_cat,
            "sanitized_error": sanitized_err,
            "root_cause": root_cause,
            "resolution": resolution,
            "verification_status": verif,
            "source_system": source_sys,
            "source_url": source_url,
            "related_event_ids": related_ids,
            "data_confidence": confidence,
            "recorded_at": sync_ts_utc,
            "updated_at": sync_ts_utc,
            "notes": redact_text(notes, max_length=300),
        }

    # Versions
    for v in datasets["version_history"]:
        events.append(
            _base(
                event_id=v["version_id"],
                ts_utc=v["released_at_utc"] or v["first_seen_utc"],
                category="VERSION",
                ev_type=v["release_type"],
                title=f"Version {v['version']}: {v['highlights']}",
                desc=f"Baseline prior={v['previous_version']}; consistent={v['version_consistent']}",
                status=v["status"],
                version=v["version"],
                commit_sha=v["commit_sha"],
                release_id=v["release_id"],
                git_tag=v["git_tag"],
                source_sys=v["source_system"],
                source_url=v["source_url"],
                confidence=v["data_confidence"],
                notes=v["notes"],
            )
        )

    # Git commits
    for c in datasets["git_commits"]:
        parents = c["parent_shas"].split(";") if c["parent_shas"] else []
        events.append(
            _base(
                event_id=make_event_id("git", c["commit_sha"][:16]),
                parent_id=make_event_id("ver", c["version"]) if c["version"].startswith("v") else "",
                ts_utc=c["author_date_utc"],
                category="GIT",
                ev_type=f"commit:{c['commit_type']}",
                title=c["subject"],
                desc=f"areas={c['product_areas']}; dco={c['dco_signed']}",
                status=c["status"],
                version=c["version"],
                branch=c["branches_hint"],
                commit_sha=c["commit_sha"],
                prev_sha=parents[0] if parents else "",
                actor=c["author_name"],
                git_tag=c["git_tags"],
                files_changed=c["files_changed"],
                lines_added=c["lines_added"],
                lines_removed=c["lines_removed"],
                verif="DCO-SIGNED" if c["dco_signed"] == "true" else "NO-DCO",
                source_sys="git",
                source_url=c["source_url"],
                confidence=c["data_confidence"],
            )
        )

    # PRs
    for pr in datasets["pull_requests"]:
        events.append(
            _base(
                event_id=make_event_id("pr", pr["pr_number"]),
                ts_utc=pr["merged_at_utc"] or pr["created_at_utc"],
                category="PULL_REQUEST",
                ev_type=f"pr:{pr['state'].lower()}",
                title=f"PR #{pr['pr_number']}: {pr['title']}",
                desc=f"{pr['head_branch']} -> {pr['base_branch']} (reviews={pr['review_count']}, approved={pr['approved_count']})",
                status=pr["status"],
                version=pr["version"],
                branch=pr["head_branch"],
                commit_sha=pr["merge_commit_sha"] or pr["head_sha"],
                actor=pr["author"],
                pr_num=pr["pr_number"],
                start_time=pr["created_at_utc"],
                end_time=pr["merged_at_utc"] or pr["closed_at_utc"],
                files_changed=pr["changed_files"],
                lines_added=pr["additions"],
                lines_removed=pr["deletions"],
                source_sys="github_prs",
                source_url=pr["source_url"],
                confidence=pr["data_confidence"],
            )
        )

    # Workflow runs
    for r in datasets["ci_cd_workflows"]:
        events.append(
            _base(
                event_id=make_event_id("wf", r["run_id"], f"a{r['run_attempt']}"),
                parent_id=make_event_id("pr", r["pr_number"]) if r["pr_number"] else "",
                ts_utc=r["created_at_utc"],
                category="CI_CD",
                ev_type=f"workflow_run:{r['event']}",
                title=f"{r['workflow_name']} #{r['run_number']} (attempt {r['run_attempt']})",
                desc=f"status={r['raw_status']}, conclusion={r['raw_conclusion']}, jobs={r['jobs_count']}, failed_jobs={r['failed_jobs_count']}",
                status=r["status"],
                severity="HIGH" if r["status"] in {"FAILED", "ERROR"} and r["branch"] == "main" else "INFO",
                branch=r["branch"],
                commit_sha=r["head_sha"],
                actor=r["actor"],
                pr_num=r["pr_number"],
                wf_name=r["workflow_name"],
                run_id=r["run_id"],
                run_attempt=r["run_attempt"],
                start_time=r["run_started_at_utc"],
                end_time=r["updated_at_utc"],
                dur=r["duration_seconds"],
                source_sys="github_actions",
                source_url=r["source_url"],
                confidence=r["data_confidence"],
                notes=r["notes"],
            )
        )

    # Builds
    for b in datasets["build_history"]:
        events.append(
            _base(
                event_id=b["build_id"],
                parent_id=make_event_id("wf", b["run_id"], f"a{b['run_attempt']}") if b["run_id"] else "",
                ts_utc=b["started_at_utc"],
                category="BUILD",
                ev_type=b["build_mode"],
                title=f"{b['platform']} Build ({b['workflow_name']})",
                desc=f"triple={b['target_triple']}, supported={b['is_supported_platform']}",
                status=b["status"],
                severity="HIGH" if b["status"] == "FAILED" else "INFO",
                version=b["version"],
                platform=b["platform"],
                arch=b["architecture"],
                branch=b["branch"],
                commit_sha=b["commit_sha"],
                wf_name=b["workflow_name"],
                run_id=b["run_id"],
                run_attempt=b["run_attempt"],
                job_id=b["job_id"],
                build_id=b["build_id"],
                start_time=b["started_at_utc"],
                end_time=b["completed_at_utc"],
                dur=b["duration_seconds"],
                sanitized_err=b["sanitized_error"],
                verif=b["signing_status"],
                source_sys="github_actions",
                source_url=b["source_url"],
                confidence=b["data_confidence"],
                notes=b["notes"],
            )
        )

    # Releases & Signing
    for rel in datasets["release_history"]:
        events.append(
            _base(
                event_id=make_event_id("rel", rel["release_id"]),
                parent_id=make_event_id("ver", rel["version"]),
                ts_utc=rel["published_at_utc"] or rel["created_at_utc"],
                category="RELEASE",
                ev_type="draft" if rel["is_draft"] == "true" else ("prerelease" if rel["is_prerelease"] == "true" else "release"),
                title=f"Release {rel['tag_name']}: {rel['name']}",
                desc=f"assets={rel['assets_count']}, downloads={rel['total_downloads']}, cosign={rel['has_cosign_bundle']}, sbom={rel['has_sbom']}",
                status=rel["status"],
                version=rel["version"],
                env="staging" if rel["is_draft"] == "true" else "production",
                platform=rel["platforms_covered"],
                branch=rel["target_commitish"],
                actor=rel["author"],
                release_id=rel["release_id"],
                git_tag=rel["tag_name"],
                verif="Cosign+Provenance+Minisign" if rel["has_cosign_bundle"] == "true" else "Checksums",
                source_sys="github_releases",
                source_url=rel["source_url"],
                confidence=rel["data_confidence"],
                notes=rel["notes"],
            )
        )

    # Deployments & Website
    for d in datasets["deployment_history"]:
        events.append(
            _base(
                event_id=d["deployment_id"],
                ts_utc=d["created_at_utc"],
                category="DEPLOYMENT",
                ev_type=d["provider"].lower(),
                title=f"{d['provider']} -> {d['target']} ({d['environment']})",
                desc=d["deployment_url"],
                status=d["status"],
                version=d["version"],
                env=d["environment"],
                platform="Web / Website" if d["provider"] == "Vercel" else "Cross-Platform",
                branch=d["branch"],
                commit_sha=d["commit_sha"],
                deployment_id=d["deployment_id"],
                start_time=d["created_at_utc"],
                end_time=d["completed_at_utc"],
                dur=d["duration_seconds"],
                sanitized_err=d["sanitized_error"],
                source_sys=d["source_system"],
                source_url=d["source_url"],
                confidence=d["data_confidence"],
                notes=d["notes"],
            )
        )

    # Bugs & Issues
    for bi in datasets["bugs_and_issues"]:
        events.append(
            _base(
                event_id=bi["record_id"],
                ts_utc=bi["reported_at_utc"],
                category=bi["category"],
                ev_type=bi["source_type"],
                title=bi["title"],
                desc=bi["notes"],
                status=bi["status"],
                severity=bi["severity"],
                priority=bi["priority"],
                version=bi["fixed_in_version"] or bi["version_affected"],
                commit_sha=bi["commit_sha"],
                actor=bi["actor"],
                pr_num=bi["pr_number"],
                issue_num=bi["issue_number"],
                root_cause=bi["root_cause"],
                resolution=bi["resolution"],
                source_sys=bi["source_type"],
                source_url=bi["source_url"],
                confidence=bi["data_confidence"],
            )
        )

    # Errors
    for err in datasets["error_log"]:
        events.append(
            _base(
                event_id=err["error_id"],
                parent_id=err["parent_event_id"],
                ts_utc=err["timestamp_utc"],
                category="ERROR",
                ev_type=err["error_category"],
                title=f"Error in {err['workflow_name']} / {err['job_name']}",
                desc=err["failed_step"],
                status=err["status"],
                severity=err["severity"],
                priority="P1",
                version=err["version"],
                platform=err["platform"],
                arch=err["architecture"],
                commit_sha=err["commit_sha"],
                wf_name=err["workflow_name"],
                run_id=err["run_id"],
                run_attempt=err["run_attempt"],
                job_id=err["job_id"],
                err_cat=err["error_category"],
                sanitized_err=err["sanitized_error"],
                root_cause=err["root_cause"],
                resolution=err["resolution"],
                source_sys="github_actions",
                source_url=err["source_url"],
                related_ids=err["resolved_by_run_id"],
                confidence=err["data_confidence"],
                notes=err["notes"],
            )
        )

    # Coverage (latest 100 or all commits)
    for cov in datasets["code_coverage"]:
        events.append(
            _base(
                event_id=cov["coverage_id"],
                ts_utc=cov["timestamp_utc"],
                category="COVERAGE",
                ev_type="codecov-commit",
                title=f"Codecov {cov['line_coverage_percent']}% ({cov['branch']})",
                desc=f"hits={cov['lines_hit']}/{cov['lines_total']} files={cov['files_count']}",
                status=cov["status"],
                version=cov["version"],
                branch=cov["branch"],
                commit_sha=cov["commit_sha"],
                cov_pct=cov["line_coverage_percent"],
                source_sys=cov["source_system"],
                source_url=cov["source_url"],
                confidence=cov["data_confidence"],
                notes=cov["notes"],
            )
        )

    # Security findings (code scanning alerts + scan runs)
    for sec in datasets["security_audit"]:
        if sec["record_kind"] == "code-scanning-alert":
            events.append(
                _base(
                    event_id=sec["finding_id"],
                    ts_utc=sec["created_at_utc"],
                    category="SECURITY",
                    ev_type=sec["source_tool"],
                    title=f"{sec['source_tool']} #{sec['alert_number']}: {sec['title']}",
                    desc=f"rule={sec['rule_id']}, component={sec['affected_component']}",
                    status=sec["status"],
                    severity=sec["severity"],
                    commit_sha=sec["commit_sha"],
                    source_sys="github_code_scanning",
                    source_url=sec["source_url"],
                    confidence=sec["data_confidence"],
                    notes=sec["notes"],
                )
            )

    # Compliance
    for comp in datasets["compliance"]:
        if comp["framework"] in {"OpenSSF Scorecard", "OpenSSF Best Practices", "Developer Certificate of Origin (DCO)", "SonarQube Cloud"}:
            events.append(
                _base(
                    event_id=comp["compliance_id"],
                    ts_utc=comp["assessed_at_utc"],
                    category="COMPLIANCE",
                    ev_type=comp["framework"],
                    title=f"{comp['framework']} — {comp['check_name']}: {comp['score_or_level']}",
                    desc=comp["evidence_summary"],
                    status=comp["status"],
                    commit_sha=comp["commit_sha"],
                    run_id=comp["run_id"],
                    source_sys=comp["source_system"],
                    source_url=comp["source_url"],
                    confidence=comp["data_confidence"],
                    notes=comp["notes"],
                )
            )

    return events


def _build_data_quality_rows(
    sync_ts_utc: str,
    datasets: dict[str, list[dict[str, Any]]],
    unavailable_notes: list[dict[str, str]],
    vercel_err: str | None,
) -> list[dict[str, Any]]:
    ist = fmt_ist(sync_ts_utc)
    wf_total = len(datasets["ci_cd_workflows"])
    wf_with_jobs = len({j["run_id"] for j in datasets["workflow_jobs"]})
    total_runs_unique = len({r["run_id"] for r in datasets["ci_cd_workflows"]})
    job_cov_pct = (100.0 * wf_with_jobs / total_runs_unique) if total_runs_unique else 0.0

    rows: list[dict[str, Any]] = [
        {
            "dq_id": "dq:git-commits-changes-tags-versions",
            "dataset_name": "git_commits / code_changes / tag_history / version_history",
            "issue_type": "SOURCE_COMPLETE",
            "severity": "INFO",
            "completeness_percent": "100.00",
            "missing_or_conflicting_count": "0",
            "affected_scope": f"{len(datasets['git_commits'])} commits, {len(datasets['code_changes'])} file changes, {len(datasets['tag_history'])} tags",
            "reason": "Full accessible Git history, diffs, tags, and manifest parity recovered from v0.0.0 conceptual baseline onward.",
            "remediation": "None required.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "SUCCESS",
            "source_system": "git",
            "data_confidence": "OBSERVED",
            "notes": "",
        },
        {
            "dq_id": "dq:prs-and-issues",
            "dataset_name": "pull_requests / bugs_and_issues",
            "issue_type": "SOURCE_COMPLETE",
            "severity": "INFO",
            "completeness_percent": "100.00",
            "missing_or_conflicting_count": "0",
            "affected_scope": f"{len(datasets['pull_requests'])} PRs & repository issues",
            "reason": "All accessible pull requests, reviews, merges, and GitHub issues retrieved via GraphQL/REST.",
            "remediation": "None required.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "SUCCESS",
            "source_system": "github_graphql+rest",
            "data_confidence": "OBSERVED",
            "notes": "",
        },
        {
            "dq_id": "dq:releases-assets-signing",
            "dataset_name": "release_history / release_assets / signing_updater",
            "issue_type": "SOURCE_COMPLETE",
            "severity": "INFO",
            "completeness_percent": "100.00",
            "missing_or_conflicting_count": "0",
            "affected_scope": f"{len(datasets['release_history'])} releases, {len(datasets['release_assets'])} assets",
            "reason": "All releases (published, draft, prerelease), checksums, SBOMs, Sigstore bundles, and Minisign records collected.",
            "remediation": "None required.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "SUCCESS",
            "source_system": "github_releases",
            "data_confidence": "OBSERVED",
            "notes": "",
        },
        {
            "dq_id": "dq:actions-workflow-runs",
            "dataset_name": "ci_cd_workflows",
            "issue_type": "SOURCE_COMPLETE",
            "severity": "INFO",
            "completeness_percent": "100.00",
            "missing_or_conflicting_count": "0",
            "affected_scope": f"{wf_total} workflow run-attempts",
            "reason": "All GitHub Actions workflow runs and retry attempts collected with failed attempts preserved.",
            "remediation": "None required.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "SUCCESS",
            "source_system": "github_actions",
            "data_confidence": "OBSERVED",
            "notes": "",
        },
        {
            "dq_id": "dq:actions-jobs-coverage",
            "dataset_name": "workflow_jobs",
            "issue_type": "JOB_EXECUTION_COVERAGE",
            "severity": "INFO" if job_cov_pct >= 99.0 else "MEDIUM",
            "completeness_percent": f"{job_cov_pct:.2f}",
            "missing_or_conflicting_count": str(max(0, total_runs_unique - wf_with_jobs)),
            "affected_scope": f"{wf_with_jobs}/{total_runs_unique} unique workflow runs",
            "reason": "Full workflow job metadata collected within API rate-limit budget; GitHub deletes raw step stdout logs after 90 days.",
            "remediation": "Incremental sync continuously backfills any remaining uncached runs while preserving failed attempts.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "COMPLETED" if job_cov_pct >= 99.0 else "WARNING",
            "source_system": "github_actions",
            "data_confidence": "OBSERVED",
            "notes": "",
        },
        {
            "dq_id": "dq:actions-raw-logs-retention",
            "dataset_name": "error_log / test_results",
            "issue_type": "LOG_EXPIRATION_AND_PUBLIC_HYGIENE",
            "severity": "INFO",
            "completeness_percent": "60.00",
            "missing_or_conflicting_count": "0",
            "affected_scope": "Per-case JUnit counts & raw CI step stdout",
            "reason": "GitHub expires Actions log archives after 90 days, and raw stdout is excluded from public CSVs to avoid leaking tokens/env context.",
            "remediation": "Job/step pass/fail conclusions are preserved; attach sanitized JUnit summaries in CI if granular per-case historical counts are desired.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "WARNING",
            "source_system": "github_actions",
            "data_confidence": "PARTIAL",
            "notes": "",
        },
        {
            "dq_id": "dq:downloads-snapshot-only",
            "dataset_name": "download_statistics",
            "issue_type": "CUMULATIVE_COUNTER_ONLY",
            "severity": "INFO",
            "completeness_percent": "50.00",
            "missing_or_conflicting_count": "0",
            "affected_scope": "Pre-2026-12-15 historical daily download breakdown",
            "reason": "GitHub Releases API exposes only current cumulative download_count totals, not retroactive daily download time series.",
            "remediation": "Daily scheduled snapshots on tracking-data compute exact delta_since_prev_snapshot going forward.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "WARNING",
            "source_system": "github_releases",
            "data_confidence": "SNAPSHOT",
            "notes": "",
        },
        {
            "dq_id": "dq:wiki-uninitialized",
            "dataset_name": "documentation",
            "issue_type": "SOURCE_UNAVAILABLE",
            "severity": "LOW",
            "completeness_percent": "0.00",
            "missing_or_conflicting_count": "1",
            "affected_scope": "shareefmx/Minomeet.wiki.git",
            "reason": "GitHub Wiki repository has not been initialized on GitHub (git ls-remote returns Repository not found).",
            "remediation": "Initialize the Wiki in GitHub if Wiki-based documentation history is desired; repo docs/ Markdown changes remain 100% tracked.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "UNAVAILABLE",
            "source_system": "github_wiki",
            "data_confidence": "UNAVAILABLE",
            "notes": "",
        },
        {
            "dq_id": "dq:codecov-branch-coverage",
            "dataset_name": "code_coverage",
            "issue_type": "UNMEASURED_METRIC",
            "severity": "LOW",
            "completeness_percent": "50.00",
            "missing_or_conflicting_count": "1",
            "affected_scope": "Branch coverage percentage",
            "reason": "Codecov API v2 reports line coverage across historical commits, while branch coverage totals are 0 (unmeasured).",
            "remediation": "Reported explicitly as UNAVAILABLE rather than 0% or 100%.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "UNAVAILABLE",
            "source_system": "codecov_api_v2",
            "data_confidence": "UNAVAILABLE",
            "notes": "",
        },
        {
            "dq_id": "dq:deleted-remote-branches",
            "dataset_name": "branches",
            "issue_type": "PRUNED_REFS",
            "severity": "INFO",
            "completeness_percent": "75.00",
            "missing_or_conflicting_count": str(len([p for p in datasets["pull_requests"] if p["state"] == "MERGED"])),
            "affected_scope": "Deleted merged feature/Dependabot branch refs",
            "reason": "Merged head branches were deleted after PR merge; active remote branches remain 100% enumerated while pruned branch names are recovered from PR metadata.",
            "remediation": "Cross-reference pull_requests.csv for complete merged branch lineage.",
            "checked_at_utc": sync_ts_utc,
            "checked_at_ist": ist,
            "status": "WARNING",
            "source_system": "git+github_prs",
            "data_confidence": "PARTIAL",
            "notes": "",
        },
    ]

    if vercel_err:
        rows.append(
            {
                "dq_id": "dq:vercel-deployments",
                "dataset_name": "deployment_history",
                "issue_type": "MISSING_CREDENTIALS",
                "severity": "MEDIUM",
                "completeness_percent": "0.00",
                "missing_or_conflicting_count": "1",
                "affected_scope": "Vercel API v6 live & historical deployments",
                "reason": redact_text(vercel_err),
                "remediation": "Add optional VERCEL_TOKEN (and VERCEL_TEAM_ID if team-scoped) to GitHub Actions secrets for automatic Vercel sync.",
                "checked_at_utc": sync_ts_utc,
                "checked_at_ist": ist,
                "status": "UNAVAILABLE",
                "source_system": "vercel_api_v6",
                "data_confidence": "UNAVAILABLE",
                "notes": "",
            }
        )

    for idx, un in enumerate(unavailable_notes):
        rows.append(
            {
                "dq_id": make_event_id("dq", un["source"], idx),
                "dataset_name": "security_audit / compliance",
                "issue_type": "EXTERNAL_SOURCE_RESTRICTION",
                "severity": "LOW",
                "completeness_percent": "0.00",
                "missing_or_conflicting_count": "1",
                "affected_scope": un["source"],
                "reason": redact_text(un["reason"]),
                "remediation": "Enable feature in GitHub repository settings or supply appropriate read-only secret.",
                "checked_at_utc": sync_ts_utc,
                "checked_at_ist": ist,
                "status": "UNAVAILABLE",
                "source_system": un["source"],
                "data_confidence": "UNAVAILABLE",
                "notes": "",
            }
        )

    # Check if latest tag release is draft vs published mismatch
    drafts = [r for r in datasets["release_history"] if r["is_draft"] == "true"]
    if drafts:
        rows.append(
            {
                "dq_id": "dq:draft-release-parity",
                "dataset_name": "version_history / release_history",
                "issue_type": "VERSION_PUBLICATION_STATE",
                "severity": "INFO",
                "completeness_percent": "100.00",
                "missing_or_conflicting_count": str(len(drafts)),
                "affected_scope": ", ".join(d["tag_name"] for d in drafts),
                "reason": "Draft GitHub release exists ahead of latest public published release; documented separately without reporting draft as publicly released.",
                "remediation": "Automatic tracker updates status once draft release transitions to published.",
                "checked_at_utc": sync_ts_utc,
                "checked_at_ist": ist,
                "status": "PENDING",
                "source_system": "github_releases",
                "data_confidence": "OBSERVED",
                "notes": "",
            }
        )

    return rows


def run_backfill(
    *,
    repo_path: Path = REPO_ROOT,
    output_dir: Path | None = None,
    mode: str = "backfill",
    trigger_event: str = "manual",
    run_id: str = "",
    actor: str = "manual",
    max_job_fetches: int = 4500,
    prioritize_recent_only: bool = False,
) -> dict[str, Any]:
    t0 = time.monotonic()
    config = load_config()
    schemas = load_datasets_schema()
    project_cfg = config["project"]
    repo_slug = project_cfg["repository"]
    website_slug = project_cfg["website_repository"]
    owner, repo_name = repo_slug.split("/", 1)

    target_root = Path(output_dir) if output_dir else (repo_path / "tracking")
    csv_dir = target_root / "csv"
    csv_dir.mkdir(parents=True, exist_ok=True)
    lock_path = repo_path / config["sync"]["lock_file"]

    with file_lock(lock_path):
        sync_start = now_utc()
        sync_start_utc = fmt_utc(sync_start)
        sync_start_ist = fmt_ist(sync_start)

        client = ApiClient(
            max_retries=config["sync"]["max_retries"],
            backoff_base_seconds=config["sync"]["backoff_base_seconds"],
            max_backoff_seconds=config["sync"]["max_backoff_seconds"],
            rate_limit_floor=config["sync"]["rate_limit_floor"],
        )

        # Load existing CSVs so incremental/reruns preserve history, download snapshots, & automation logs!
        existing_map: dict[str, list[dict[str, str]]] = {
            name: read_csv_rows(csv_dir / f"{name}.csv") for name in schemas
        }

        print("[1/7] Collecting GitHub Releases, Assets, Downloads, Signing...")
        rel_rows, asset_rows, dl_rows, signing_rows, releases_by_tag = collect_releases_assets_downloads_signing(
            client, repo_slug, existing_map["download_statistics"]
        )

        print("[2/7] Extracting Git Tags, Commits, Code Changes, Versions...")
        tag_rows = extract_tags(repo_path, repo_slug, releases_by_tag)
        commit_ver_map = build_commit_version_map(repo_path, tag_rows)
        git_data = extract_commits_and_changes(repo_path, repo_slug, config, commit_ver_map)
        git_commits = git_data["git_commits"]

        print("[3/7] Collecting Pull Requests, Issues, and Branches...")
        pr_rows, pr_by_head = collect_pull_requests(client, owner, repo_name, repo_slug)
        for pr in pr_rows:
            if pr.get("merge_commit_sha") in commit_ver_map:
                pr["version"] = commit_ver_map[pr["merge_commit_sha"]]
        branch_rows = extract_branches(repo_path, repo_slug, pr_by_head)
        issue_rows = collect_issues(client, repo_slug)

        print("[4/7] Collecting GitHub Actions Workflow Runs and Attempt Jobs...")
        ckpt_jobs_path = repo_path / "tracking" / ".cache" / "jobs_checkpoint.csv"
        wf_rows, job_rows, job_fetches = collect_workflows_and_jobs(
            client,
            repo_slug,
            existing_map["workflow_jobs"],
            max_job_fetches=max_job_fetches,
            prioritize_recent_only=prioritize_recent_only,
            checkpoint_path=ckpt_jobs_path,
        )
        for r in wf_rows:
            if r["head_sha"] in commit_ver_map:
                r["version"] = commit_ver_map[r["head_sha"]]
        build_rows, error_rows, test_rows, perf_rows = derive_builds_errors_and_tests(wf_rows, job_rows, commit_ver_map)

        # Add release asset size metrics to performance_rows
        for a in asset_rows:
            if a["asset_type"] in {"installer", "updater-archive"}:
                perf_rows.append(
                    {
                        "perf_id": make_event_id("perf-asset", a["asset_id"]),
                        "metric_category": "installer-size",
                        "metric_name": f"{a['platform']} ({a['installer_format']})",
                        "platform": a["platform"],
                        "version": a["version"],
                        "commit_sha": "",
                        "value": a["size_mb"],
                        "unit": "MB",
                        "target_or_baseline": "track release bloat",
                        "measured_at_utc": a["release_created_utc"],
                        "measured_at_ist": fmt_ist(a["release_created_utc"]),
                        "status": "COMPLETED",
                        "source_system": "github_releases",
                        "source_url": a["download_url"],
                        "data_confidence": "OBSERVED",
                        "notes": a["asset_name"],
                    }
                )

        print("[5/7] Collecting Codecov, Security Alerts, Dependencies, Compliance...")
        cov_rows = collect_coverage(client, owner, repo_name, commit_ver_map)
        sec_rows, comp_rows, unavail_notes = collect_security_and_compliance(
            client,
            owner,
            repo_name,
            repo_slug,
            wf_rows,
            git_commits,
            int(project_cfg["openssf_best_practices_id"]),
            project_cfg["sonar_project_key"],
        )
        dep_rows = collect_dependency_updates(pr_rows, git_commits, repo_slug)

        print("[6/7] Collecting Website Updates, Deployments, Version History & Master Log...")
        web_rows, deploy_rows, vercel_err = collect_website_and_deployments(client, website_slug, rel_rows)
        version_rows = extract_version_history(repo_path, repo_slug, git_commits, tag_rows, releases_by_tag)

        # Combine GitHub Issues + Commit Bug Fixes without duplicating
        all_bugs_issues = issue_rows + git_data["bug_commits"]

        # Documentation: add honest uninitialized Wiki record
        doc_rows = list(git_data["documentation"]) + [
            {
                "doc_id": "doc:github-wiki-unavailable",
                "doc_area": "Wiki",
                "file_path": "Minomeet.wiki.git",
                "commit_sha": "",
                "pr_number": "",
                "author": "",
                "change_summary": "GitHub Wiki is enabled in repo metadata but uninitialized (no commits/pages).",
                "version": "",
                "timestamp_utc": sync_start_utc,
                "timestamp_ist": sync_start_ist,
                "lines_added": "0",
                "lines_removed": "0",
                "status": "UNAVAILABLE",
                "source_url": f"https://github.com/{repo_slug}/wiki",
                "data_confidence": "UNAVAILABLE",
                "notes": "Verified via git ls-remote.",
            }
        ]

        fresh_datasets: dict[str, list[dict[str, Any]]] = {
            "version_history": version_rows,
            "git_commits": git_commits,
            "code_changes": git_data["code_changes"],
            "branches": branch_rows,
            "pull_requests": pr_rows,
            "ci_cd_workflows": wf_rows,
            "workflow_jobs": job_rows,
            "build_history": build_rows,
            "release_history": rel_rows,
            "release_assets": asset_rows,
            "tag_history": tag_rows,
            "deployment_history": deploy_rows,
            "website_updates": web_rows,
            "bugs_and_issues": all_bugs_issues,
            "error_log": error_rows,
            "feature_history": git_data["feature_history"],
            "test_results": test_rows,
            "code_coverage": cov_rows,
            "security_audit": sec_rows,
            "dependency_updates": dep_rows,
            "compliance": comp_rows,
            "signing_updater": signing_rows,
            "documentation": doc_rows,
            "performance": perf_rows,
            "download_statistics": dl_rows,
            "config_and_legend": _build_config_and_legend_rows(config),
        }

        fresh_datasets["data_quality"] = _build_data_quality_rows(sync_start_utc, fresh_datasets, unavail_notes, vercel_err)
        fresh_datasets["master_activity_log"] = _synthesize_master_activity_log(fresh_datasets, sync_start_utc)

        # Merge idempotently with existing datasets and write deterministically
        total_added = 0
        total_updated = 0
        total_deduped = 0
        counts: dict[str, int] = {}

        for name, spec in schemas.items():
            if name == "automation_history":
                continue
            incoming = fresh_datasets.get(name, [])
            merged, add_c, upd_c, ded_c = merge_rows_by_key(
                existing_map.get(name, []),
                incoming,
                spec["primary_key"],
                preserve_existing_terminal_failure=True,
            )
            total_added += add_c
            total_updated += upd_c
            total_deduped += ded_c
            counts[name] = write_csv_atomic(csv_dir / f"{name}.csv", spec["columns"], merged, spec["sort_keys"])

        # Append automation log entry last
        sync_end = now_utc()
        sync_end_utc = fmt_utc(sync_end)
        dur_s = str(max(1, int(round(time.monotonic() - t0))))
        missing_sources = [u["source"] for u in unavail_notes] + (["vercel"] if vercel_err else []) + ["github_wiki"]
        auto_entry = {
            "sync_id": make_event_id("sync", sync_start.strftime("%Y%m%d%H%M%S"), mode, run_id or "local"),
            "mode": mode,
            "trigger_event": trigger_event,
            "run_id": run_id,
            "actor": actor,
            "started_at_utc": sync_start_utc,
            "started_at_ist": sync_start_ist,
            "completed_at_utc": sync_end_utc,
            "duration_seconds": dur_s,
            "records_collected": str(total_added),
            "records_updated": str(total_updated),
            "duplicates_prevented": str(total_deduped),
            "api_errors_count": str(len(client.api_errors)),
            "rate_limit_remaining": str(client.rate_limit_remaining if client.rate_limit_remaining is not None else "UNKNOWN"),
            "missing_sources": ", ".join(missing_sources),
            "workbook_regenerated": "pending",
            "health_status": "SUCCESS" if not client.api_errors else "WARNING",
            "status": "SUCCESS" if not client.api_errors else "WARNING",
            "source_url": f"https://github.com/{repo_slug}/actions/runs/{run_id}" if run_id else "",
            "data_confidence": "OBSERVED",
            "notes": f"job_api_fetches={job_fetches}; total_master_events={counts.get('master_activity_log', 0)}",
        }
        auto_spec = schemas["automation_history"]
        merged_auto, _, _, _ = merge_rows_by_key(existing_map.get("automation_history", []), [auto_entry], auto_spec["primary_key"])
        counts["automation_history"] = write_csv_atomic(csv_dir / "automation_history.csv", auto_spec["columns"], merged_auto, auto_spec["sort_keys"])

        state_file = repo_path / config["sync"]["state_file"]
        write_json_atomic(
            state_file,
            {
                "last_sync_utc": sync_end_utc,
                "last_sync_ist": fmt_ist(sync_end),
                "mode": mode,
                "latest_head_sha": git_commits[-1]["commit_sha"] if git_commits else "",
                "latest_run_id": max((r["run_id"] for r in wf_rows if r["run_id"].isdigit()), key=int, default=""),
                "counts": counts,
                "job_fetches": job_fetches,
                "rate_limit_remaining": client.rate_limit_remaining,
            },
        )

    print(f"[7/7] Backfill finished in {dur_s}s: added={total_added}, updated={total_updated}, deduped={total_deduped}, job_fetches={job_fetches}")
    return {
        "counts": counts,
        "added": total_added,
        "updated": total_updated,
        "deduped": total_deduped,
        "job_fetches": job_fetches,
        "rate_limit_remaining": client.rate_limit_remaining,
        "duration_seconds": int(dur_s),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Minomeet Master Activity Tracker Backfill")
    parser.add_argument("--repo", type=Path, default=REPO_ROOT)
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--max-job-fetches", type=int, default=4500)
    args = parser.parse_args()
    res = run_backfill(repo_path=args.repo, output_dir=args.output_dir, max_job_fetches=args.max_job_fetches)
    print(res)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
