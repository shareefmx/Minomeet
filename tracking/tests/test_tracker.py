# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Comprehensive test suite covering backfill, incremental sync, security, workbook, and CI workflow safety."""

from __future__ import annotations

import json
import sys
import threading
import time
from pathlib import Path
from typing import Any
from unittest.mock import patch

import openpyxl
import pytest
import yaml

TESTS_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = TESTS_DIR.parent / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from collect_activity import (
    collect_releases_assets_downloads_signing,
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
    neutralize_formula,
    normalize_github_status,
    read_csv_rows,
    redact_text,
    write_csv_atomic,
)
from extract_git import extract_commits_and_changes, extract_tags
from generate_workbook import generate_workbook
from github_client import ApiClient
from sync_tracker import run_sync
from validate_tracker import validate_all


class _FakeResp:
    def __init__(self, status_code: int, payload: Any, headers: dict[str, str] | None = None, text: str = "") -> None:
        self.status_code = status_code
        self._payload = payload
        self.headers = headers or {}
        self.text = text or (json.dumps(payload) if payload is not None else "")

    def json(self) -> Any:
        return self._payload


def test_secret_redaction_and_email_hygiene() -> None:
    raw = (
        "Authorization: Bearer ghp_1234567890abcdef1234567890abcdef "
        "token=github_pat_1234567890123456789012345 "
        "client_secret=super_secret_value_xyz "
        "google=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12345 "
        "email=alice.private@example.com "
        "noreply=106791424+shareefmx@users.noreply.github.com"
    )
    redacted = redact_text(raw)
    assert "ghp_1234567890" not in redacted
    assert "github_pat_" not in redacted
    assert "super_secret_value_xyz" not in redacted
    assert "AIzaSyAbCdEfGh" not in redacted
    assert "alice.private@example.com" not in redacted
    assert "al***@example.com" in redacted
    assert "106791424+shareefmx@users.noreply.github.com" in redacted


def test_formula_injection_neutralization() -> None:
    assert neutralize_formula("=CMD|' /C calc'!A0").startswith("'=")
    assert neutralize_formula("+1+1").startswith("'+")
    assert neutralize_formula("-cmd|calc").startswith("'-")
    assert neutralize_formula("@SUM(A1:A2)").startswith("'@")
    assert neutralize_formula("\t1+1").startswith("'\t")
    assert neutralize_formula("\r=1+1").startswith("'\r")
    assert neutralize_formula("-42", allow_negative_number=True) == "-42"
    assert neutralize_formula("-42", allow_negative_number=False) == "'-42"


def test_timestamps_and_event_id_stability() -> None:
    utc = fmt_utc("2026-12-15T06:00:00Z")
    ist = fmt_ist("2026-12-15T06:00:00Z")
    assert utc == "2026-12-15T06:00:00Z"
    assert ist == "2026-12-15T11:30:00+05:30"
    assert make_event_id("WF", "12345", "a1") == "wf:12345:a1"


def test_duplicate_prevention_and_failure_preservation() -> None:
    pkeys = ["event_id"]
    existing = [
        {"event_id": "wf:100:a1", "status": "FAILED", "recorded_at": "2026-12-14T10:00:00Z"},
    ]
    incoming_retry_and_dup = [
        {"event_id": "wf:100:a1", "status": "SUCCESS", "recorded_at": "2026-12-14T11:00:00Z"},
        {"event_id": "wf:100:a2", "status": "SUCCESS", "recorded_at": "2026-12-14T11:00:00Z"},
    ]
    merged, added, updated, deduped = merge_rows_by_key(existing, incoming_retry_and_dup, pkeys, preserve_existing_terminal_failure=True)
    by_id = {r["event_id"]: r for r in merged}
    assert by_id["wf:100:a1"]["status"] == "FAILED"
    assert by_id["wf:100:a2"]["status"] == "SUCCESS"
    assert added == 1
    assert deduped == 1

    # Second identical sync produces zero new additions
    merged2, add2, upd2, ded2 = merge_rows_by_key(merged, incoming_retry_and_dup, pkeys)
    assert add2 == 0
    assert upd2 == 0
    assert ded2 == 2
    assert len(merged2) == 2


def test_workflow_status_and_retry_attempts() -> None:
    assert normalize_github_status("completed", "success", 1) == "SUCCESS"
    assert normalize_github_status("completed", "failure", 1) == "FAILED"
    assert normalize_github_status("completed", "cancelled", 1) == "CANCELLED"
    assert normalize_github_status("completed", "timed_out", 1) == "ERROR"
    assert normalize_github_status("completed", "skipped", 1) == "SKIPPED"
    assert normalize_github_status("in_progress", None, 1) == "IN PROGRESS"
    assert normalize_github_status("in_progress", None, 2) == "RETRYING"


def test_collect_workflows_preserves_failed_attempts_and_unsupported_platforms() -> None:
    fake_run = {
        "id": 9001,
        "run_attempt": 2,
        "run_number": 55,
        "workflow_id": 11,
        "name": "Build Test",
        "path": ".github/workflows/build-test.yml",
        "event": "push",
        "head_branch": "main",
        "head_sha": "abc1234567890",
        "actor": {"login": "shareefmx"},
        "status": "completed",
        "conclusion": "success",
        "created_at": "2026-12-15T01:00:00Z",
        "run_started_at": "2026-12-15T01:00:05Z",
        "updated_at": "2026-12-15T01:20:00Z",
        "html_url": "https://github.com/shareefmx/Minomeet/actions/runs/9001",
    }
    attempt1_meta = {
        "status": "completed",
        "conclusion": "failure",
        "created_at": "2026-12-15T00:10:00Z",
        "run_started_at": "2026-12-15T00:10:02Z",
        "updated_at": "2026-12-15T00:25:00Z",
    }
    attempt1_jobs = {
        "jobs": [
            {
                "id": 1001,
                "name": "Build (macos-latest, aarch64-apple-darwin)",
                "runner_os": "macOS",
                "runner_name": "GitHub Actions 1",
                "status": "completed",
                "conclusion": "failure",
                "started_at": "2026-12-15T00:10:02Z",
                "completed_at": "2026-12-15T00:25:00Z",
                "steps": [{"name": "Run cargo tauri build", "conclusion": "failure"}],
                "html_url": "https://github.com/shareefmx/Minomeet/actions/runs/9001/job/1001",
            }
        ]
    }
    attempt2_jobs = {
        "jobs": [
            {
                "id": 1002,
                "name": "Build (macos-latest, aarch64-apple-darwin)",
                "runner_os": "macOS",
                "runner_name": "GitHub Actions 2",
                "status": "completed",
                "conclusion": "success",
                "started_at": "2026-12-15T01:00:05Z",
                "completed_at": "2026-12-15T01:20:00Z",
                "steps": [{"name": "Run cargo tauri build", "conclusion": "success"}],
                "html_url": "https://github.com/shareefmx/Minomeet/actions/runs/9001/job/1002",
            }
        ]
    }

    class MockClient:
        rate_limit_remaining = 4000
        rate_limit_floor = 100

        def github_paginated(self, path: str, **kwargs: Any) -> tuple[list[Any], None]:
            return [fake_run], None

        def github_get(self, path: str, **kwargs: Any) -> tuple[Any, None]:
            if "/attempts/1/jobs" in path:
                return attempt1_jobs, None
            if "/attempts/1" in path:
                return attempt1_meta, None
            if "/attempts/2/jobs" in path:
                return attempt2_jobs, None
            return {}, None

    runs, jobs, _ = collect_workflows_and_jobs(MockClient(), "shareefmx/Minomeet", [], max_job_fetches=10)
    assert len(runs) == 2
    by_key = {r["run_key"]: r for r in runs}
    assert by_key["9001:a1"]["status"] == "FAILED"
    assert by_key["9001:a2"]["status"] == "SUCCESS"
    assert by_key["9001:a2"]["is_retry"] == "true"

    builds, errors, _, _ = derive_builds_errors_and_tests(runs, jobs, {})
    assert any(b["status"] == "FAILED" and b["platform"] == "macOS Apple Silicon" for b in builds)
    assert any(b["status"] == "SUCCESS" and b["platform"] == "macOS Apple Silicon" for b in builds)
    assert any(b["platform"] == "Windows ARM64" and b["status"] == "UNAVAILABLE" and b["is_supported_platform"] == "false" for b in builds)
    assert any(b["platform"] == "Linux ARM64" and b["status"] == "UNAVAILABLE" and b["is_supported_platform"] == "false" for b in builds)
    assert len(errors) == 1
    assert errors[0]["resolved_by_run_id"] == "9001"


def test_pagination_and_rate_limit_backoff() -> None:
    client = ApiClient(token="dummy_for_unit_test", max_retries=2, backoff_base_seconds=0.01)
    calls = 0

    def fake_request(method: str, url: str, **kwargs: Any) -> _FakeResp:
        nonlocal calls
        calls += 1
        if calls == 1:
            return _FakeResp(429, {"message": "rate limit"}, headers={"Retry-After": "0"})
        if calls == 2:
            return _FakeResp(
                200,
                [{"id": 1}],
                headers={"Link": '<https://api.github.com/items?page=2>; rel="next"', "X-RateLimit-Remaining": "4500"},
            )
        return _FakeResp(200, [{"id": 2}], headers={"X-RateLimit-Remaining": "4499"})

    with patch.object(client._get_session(), "request", side_effect=fake_request):
        items, err = client.github_paginated("items")
    assert err is None
    assert [i["id"] for i in items] == [1, 2]
    assert client.rate_limit_remaining == 4499


def test_missing_vercel_credentials_and_vercel_deployments() -> None:
    rel_rows = [
        {
            "release_id": "1", "tag_name": "v0.1.33", "version": "v0.1.33", "is_draft": "false",
            "is_prerelease": "false", "commit_sha": "abc", "target_commitish": "main",
            "source_url": "https://github.com/shareefmx/Minomeet/releases/tag/v0.1.33",
            "created_at_utc": "2026-12-13T10:00:00Z", "created_at_ist": "2026-12-13T15:30:00+05:30",
            "published_at_utc": "2026-12-13T11:00:00Z", "assets_count": "20", "platforms_covered": "macOS Apple Silicon",
        }
    ]

    class SiteClient:
        def github_paginated(self, path: str, **kwargs: Any) -> tuple[list[Any], None]:
            return [], None

        def fetch_vercel_deployments(self) -> tuple[list[dict[str, Any]], str | None]:
            return [], "UNAVAILABLE: VERCEL_TOKEN not configured"

    _, deps, verr = collect_website_and_deployments(SiteClient(), "shareefmx/minomeet-website", rel_rows)
    assert verr is not None
    assert any(d["provider"] == "Vercel" and d["status"] == "UNAVAILABLE" for d in deps)
    assert any(d["provider"] == "GitHub Releases" and d["status"] == "SUCCESS" for d in deps)

    class VercelOkClient(SiteClient):
        def fetch_vercel_deployments(self) -> tuple[list[dict[str, Any]], None]:
            return [
                {
                    "uid": "dpl_123",
                    "state": "READY",
                    "target": "production",
                    "url": "minomeet.in",
                    "createdAt": 1765700000000,
                    "ready": 1765700030000,
                    "meta": {"githubCommitSha": "def456", "githubCommitRef": "main"},
                }
            ], None

    _, deps_ok, verr_ok = collect_website_and_deployments(VercelOkClient(), "shareefmx/minomeet-website", rel_rows)
    assert verr_ok is None
    assert any(d["deployment_id"] == "vercel:dpl_123" and d["status"] == "SUCCESS" for d in deps_ok)


def test_release_assets_and_download_delta_snapshot() -> None:
    fake_release = {
        "id": 555,
        "tag_name": "v0.1.33",
        "name": "Minomeet v0.1.33",
        "draft": False,
        "prerelease": False,
        "target_commitish": "main",
        "created_at": "2026-12-13T10:00:00Z",
        "published_at": "2026-12-13T11:00:00Z",
        "author": {"login": "shareefmx"},
        "html_url": "https://github.com/shareefmx/Minomeet/releases/tag/v0.1.33",
        "assets": [
            {
                "id": 99,
                "name": "Minomeet_0.1.33_aarch64.dmg",
                "content_type": "application/x-apple-diskimage",
                "size": 104857600,
                "download_count": 25,
                "updated_at": "2026-12-13T11:00:00Z",
                "browser_download_url": "https://github.com/shareefmx/Minomeet/releases/download/v0.1.33/Minomeet_0.1.33_aarch64.dmg",
            },
            {
                "id": 100,
                "name": "SHA256SUMS.txt",
                "content_type": "text/plain",
                "size": 512,
                "download_count": 10,
                "updated_at": "2026-12-13T11:00:00Z",
                "browser_download_url": "https://example.invalid/SHA256SUMS.txt",
            },
        ],
    }

    class RelClient:
        def github_paginated(self, path: str, **kwargs: Any) -> tuple[list[Any], None]:
            return [fake_release], None

        def request(self, method: str, url: str, **kwargs: Any) -> tuple[_FakeResp, None]:
            sha_a = "a" * 64
            return _FakeResp(200, None, text=f"{sha_a}  Minomeet_0.1.33_aarch64.dmg\n"), None

    prev_dl = [{"snapshot_date_utc": "2026-12-14", "tag_name": "v0.1.33", "asset_name": "Minomeet_0.1.33_aarch64.dmg", "cumulative_downloads": "18"}]
    rels, assets, dls, signing, _ = collect_releases_assets_downloads_signing(RelClient(), "shareefmx/Minomeet", prev_dl)
    assert len(rels) == 1
    dmg = next(a for a in assets if a["asset_name"] == "Minomeet_0.1.33_aarch64.dmg")
    assert dmg["sha256_checksum"] == "a" * 64
    assert dmg["platform"] == "macOS Apple Silicon"
    dmg_dl = next(d for d in dls if d["asset_name"] == "Minomeet_0.1.33_aarch64.dmg")
    assert dmg_dl["delta_since_prev_snapshot"] == "7"
    assert signing[0]["os_notarized"] == "false"


def test_file_lock_protects_concurrent_writes(tmp_path: Path) -> None:
    lock_file = tmp_path / ".lock"
    events: list[str] = []

    def worker(tag: str) -> None:
        with file_lock(lock_file):
            events.append(f"enter:{tag}")
            time.sleep(0.03)
            events.append(f"exit:{tag}")

    t1 = threading.Thread(target=worker, args=("A",))
    t2 = threading.Thread(target=worker, args=("B",))
    t1.start()
    t2.start()
    t1.join()
    t2.join()
    assert events in (["enter:A", "exit:A", "enter:B", "exit:B"], ["enter:B", "exit:B", "enter:A", "exit:A"])


def test_recovery_preserves_last_valid_tracker_on_failure(tmp_path: Path) -> None:
    data_dir = tmp_path / "tracking"
    csv_dir = data_dir / "csv"
    schemas = load_datasets_schema()
    for ds_name, spec in schemas.items():
        write_csv_atomic(csv_dir / f"{ds_name}.csv", spec["columns"], [])
    xlsx_path = generate_workbook(csv_dir=csv_dir, output_xlsx=data_dir / "Minomeet_Master_Activity_Tracker.xlsx")
    original_bytes = xlsx_path.read_bytes()

    with patch("sync_tracker.run_backfill", side_effect=RuntimeError("simulated crash")):
        with pytest.raises(RuntimeError, match="preserved previous valid tracker state"):
            run_sync(repo_path=REPO_ROOT, data_dir=data_dir, mode="incremental")

    assert xlsx_path.read_bytes() == original_bytes
    ok, errs, _ = validate_all(csv_dir=csv_dir, workbook_path=xlsx_path)
    assert ok, errs


def test_workbook_generation_all_31_sheets_charts_and_formulas(tmp_path: Path) -> None:
    data_dir = tmp_path / "tracking"
    csv_dir = data_dir / "csv"
    schemas = load_datasets_schema()
    for ds_name, spec in schemas.items():
        sample = []
        if ds_name == "master_activity_log":
            sample = [{
                "event_id": "git:abc123", "parent_event_id": "", "timestamp_utc": "2026-12-15T00:00:00Z",
                "timestamp_ist": "2026-12-15T05:30:00+05:30", "version": "v0.1.34", "category": "GIT",
                "type": "commit:feat", "title": "Safe Title", "description": "desc", "status": "SUCCESS",
                "severity": "INFO", "priority": "NORMAL", "environment": "", "platform": "", "architecture": "",
                "branch": "main", "commit_sha": "abc123", "previous_commit_sha": "", "actor": "shareefmx",
                "pr_number": "", "issue_number": "", "workflow_name": "", "run_id": "", "run_attempt": "",
                "job_id": "", "build_id": "", "release_id": "", "git_tag": "", "deployment_id": "",
                "start_time": "", "end_time": "", "duration_seconds": "10", "files_changed": "1",
                "lines_added": "5", "lines_removed": "0", "tests_passed": "", "tests_failed": "",
                "tests_skipped": "", "coverage_percent": "", "error_category": "", "sanitized_error": "",
                "root_cause": "", "resolution": "", "verification_status": "", "source_system": "git",
                "source_url": "https://github.com/shareefmx/Minomeet/commit/abc123", "related_event_ids": "",
                "data_confidence": "OBSERVED", "recorded_at": "2026-12-15T00:00:00Z",
                "updated_at": "2026-12-15T00:00:00Z", "notes": "",
            }]
        elif ds_name == "bugs_and_issues":
            sample = [
                {"record_id": "bug:1", "tracker_type": "BUG", "source_type": "git_commit", "status": "RESOLVED", "reported_at_utc": "2026-12-15T00:00:00Z", "resolved_at_utc": "2026-12-15T00:00:00Z"},
                {"record_id": "issue:1", "tracker_type": "ISSUE", "source_type": "github_issue", "status": "IN PROGRESS", "reported_at_utc": "2026-12-15T00:00:00Z"},
            ]
        elif ds_name == "git_commits":
            sample = [{"commit_sha": "abc123", "author_date_utc": "2026-12-15T00:00:00Z", "author_name": "shareefmx", "status": "SUCCESS"}]
        write_csv_atomic(csv_dir / f"{ds_name}.csv", spec["columns"], sample)

    xlsx_path = generate_workbook(csv_dir=csv_dir, output_xlsx=data_dir / "Minomeet_Master_Activity_Tracker.xlsx")
    ok, errs, _ = validate_all(csv_dir=csv_dir, workbook_path=xlsx_path)
    assert ok, errs

    wb = openpyxl.load_workbook(xlsx_path, data_only=False)
    assert len(wb.sheetnames) == 31
    assert len(wb["MASTER DASHBOARD"]._charts) == 12
    assert len(wb["BUG TRACKER"].conditional_formatting) > 0
    assert wb["MASTER ACTIVITY LOG"]["AT5"].hyperlink is not None


def test_real_git_history_extracts_baseline_commits() -> None:
    cfg = load_config()
    tags = extract_tags(REPO_ROOT, cfg["project"]["repository"])
    assert any(t["tag_name"] == "v0.1.0" for t in tags)
    assert any(t["tag_name"] == "v0.1.33" for t in tags)
    git_res = extract_commits_and_changes(REPO_ROOT, cfg["project"]["repository"], cfg, {})
    assert len(git_res["git_commits"]) > 500
    assert git_res["git_commits"][0]["commit_sha"].startswith("b78aa51")


def test_activity_tracker_workflow_security_and_no_recursion() -> None:
    wf_path = REPO_ROOT / ".github" / "workflows" / "activity-tracker.yml"
    wf = yaml.safe_load(wf_path.read_text(encoding="utf-8"))
    # PyYAML 1.1 parses bare `on:` as boolean True
    on_block = wf.get("on", wf.get(True, {}))
    assert wf["permissions"] == "read-all"
    assert wf["name"] not in on_block["workflow_run"]["workflows"]
    assert on_block["push"]["branches"] == ["main"]
    assert "tracking-data" not in on_block["push"]["branches"]
    assert wf["concurrency"]["cancel-in-progress"] is False
    assert "pull_request" in wf["jobs"]["sync-and-publish"]["if"]
    text = wf_path.read_text(encoding="utf-8")
    # Ensure untrusted PR text / event titles are never interpolated into shell blocks
    assert "${{ github.event.pull_request." not in text
    assert "${{ github.event.issue." not in text
    # Every `uses:` action must be SHA-pinned
    for line in text.splitlines():
        if "uses:" in line:
            ref = line.split("uses:", 1)[1].strip().split("#")[0].strip()
            assert "@" in ref
            sha = ref.split("@", 1)[1]
            assert len(sha) == 40
