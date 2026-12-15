# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Shared utilities for Minomeet lifecycle tracking: timestamps, redaction, CSV I/O, locking."""

from __future__ import annotations

import contextlib
import csv
import fcntl
import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator
from zoneinfo import ZoneInfo

import yaml

TRACKING_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = TRACKING_ROOT.parent
CONFIG_PATH = TRACKING_ROOT / "tracking-config.yml"
SCHEMAS_PATH = TRACKING_ROOT / "schemas" / "datasets.schema.json"
MASTER_SCHEMA_PATH = TRACKING_ROOT / "schemas" / "master_activity_log.schema.json"

IST_TZ = ZoneInfo("Asia/Kolkata")
UTC_TZ = timezone.utc

FORMULA_DANGEROUS_PREFIXES = ("=", "+", "-", "@", "\t", "\r")

SECRET_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----"), "[REDACTED_PRIVATE_KEY]"),
    (re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}\b"), "[REDACTED_GH_TOKEN]"),
    (re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"), "[REDACTED_GH_PAT]"),
    (re.compile(r"\bAIza[0-9A-Za-z\-_]{25,}\b"), "[REDACTED_GOOGLE_KEY]"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[REDACTED_AWS_KEY]"),
    (re.compile(r"\bsk-(?:proj-|live-|test-)?[A-Za-z0-9\-_]{16,}\b"), "[REDACTED_API_KEY]"),
    (re.compile(r"(?i)(Authorization\s*[:=]\s*(?:Bearer|Basic|token)\s+)[^\s,;\"']+"), r"\1[REDACTED]"),
    (re.compile(r"(?i)((?:client_secret|access_token|refresh_token|id_token|api_key|apikey|password|passwd|secret|vercel_token|codecov_token|sonar_token)\s*[=:]\s*[\"']?)([^\s&\"',;]+)"), r"\1[REDACTED]"),
    (re.compile(r"(?i)([?&](?:code|token|client_secret|access_token|refresh_token|key)=)([^&\s]+)"), r"\1[REDACTED]"),
]

EMAIL_RE = re.compile(r"\b([A-Za-z0-9._%+\-]+)@([A-Za-z0-9.\-]+\.[A-Za-z]{2,})\b")
NUMERIC_RE = re.compile(r"^-?\d+(?:\.\d+)?$")


def load_config(config_path: Path = CONFIG_PATH) -> dict[str, Any]:
    with config_path.open("r", encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def load_datasets_schema(schema_path: Path = SCHEMAS_PATH) -> dict[str, Any]:
    with schema_path.open("r", encoding="utf-8") as fh:
        return json.load(fh)["datasets"]


def load_master_schema(schema_path: Path = MASTER_SCHEMA_PATH) -> dict[str, Any]:
    with schema_path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def now_utc() -> datetime:
    return datetime.now(tz=UTC_TZ)


def parse_iso_dt(value: str | None) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC_TZ)
        return dt.astimezone(UTC_TZ)
    except ValueError:
        return None


def fmt_utc(value: str | datetime | None) -> str:
    if isinstance(value, datetime):
        dt = value.astimezone(UTC_TZ)
    else:
        dt = parse_iso_dt(value)
    if dt is None:
        return ""
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def fmt_ist(value: str | datetime | None) -> str:
    if isinstance(value, datetime):
        dt = value.astimezone(IST_TZ)
    else:
        parsed = parse_iso_dt(value)
        if parsed is None:
            return ""
        dt = parsed.astimezone(IST_TZ)
    return dt.strftime("%Y-%m-%dT%H:%M:%S+05:30")


def duration_seconds(start: str | None, end: str | None) -> str:
    s = parse_iso_dt(start)
    e = parse_iso_dt(end)
    if s is None or e is None:
        return ""
    diff = int(round((e - s).total_seconds()))
    return str(max(0, diff))


def redact_email_if_private(email: str) -> str:
    email = (email or "").strip()
    if not email or "@" not in email:
        return email
    lower = email.lower()
    if lower.endswith("@users.noreply.github.com"):
        return email
    if lower.endswith("@dependabot[bot]") or "noreply@" in lower:
        return email
    local, _, domain = email.partition("@")
    masked = (local[:2] + "***") if len(local) > 2 else "***"
    return f"{masked}@{domain}"


def redact_text(value: Any, *, redact_emails: bool = True, max_length: int | None = None) -> str:
    if value is None:
        return ""
    text = str(value).replace("\r\n", "\n").replace("\r", "\n")
    for pattern, repl in SECRET_PATTERNS:
        text = pattern.sub(repl, text)
    if redact_emails:
        def _mask_email(m: re.Match[str]) -> str:
            full = m.group(0)
            return redact_email_if_private(full)
        text = EMAIL_RE.sub(_mask_email, text)
    text = " ".join(text.split())
    if max_length and len(text) > max_length:
        text = text[: max_length - 3].rstrip() + "..."
    return text


def neutralize_formula(value: Any, *, allow_negative_number: bool = True) -> str:
    if value is None:
        return ""
    s = str(value)
    if not s:
        return ""
    if s.startswith("'") and len(s) > 1 and s[1] in FORMULA_DANGEROUS_PREFIXES:
        return s
    if allow_negative_number and s[0] == "-" and NUMERIC_RE.match(s):
        return s
    if s[0] in FORMULA_DANGEROUS_PREFIXES:
        return "'" + s
    return s


def sanitize_csv_value(value: Any, *, redact_emails: bool = True, max_length: int | None = None, allow_negative_number: bool = True) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    text = redact_text(str(value), redact_emails=redact_emails, max_length=max_length)
    return neutralize_formula(text, allow_negative_number=allow_negative_number)


def make_event_id(*parts: Any) -> str:
    tokens: list[str] = []
    for p in parts:
        raw = str(p or "").strip().lower()
        cleaned = re.sub(r"[^a-z0-9._:-]+", "-", raw).strip("-")
        if cleaned:
            tokens.append(cleaned)
    joined = ":".join(tokens) or "unknown"
    return joined[:120]


def normalize_github_status(raw_status: str | None, raw_conclusion: str | None, run_attempt: int | str = 1) -> str:
    status = (raw_status or "").strip().lower()
    conclusion = (raw_conclusion or "").strip().lower()
    try:
        attempt_num = int(run_attempt or 1)
    except (ValueError, TypeError):
        attempt_num = 1

    if status in {"queued", "waiting", "pending", "requested"}:
        return "PENDING"
    if status == "in_progress":
        return "RETRYING" if attempt_num > 1 else "IN PROGRESS"
    if conclusion in {"success"}:
        return "SUCCESS"
    if conclusion in {"failure", "startup_failure"}:
        return "FAILED"
    if conclusion in {"timed_out", "action_required", "stale"}:
        return "ERROR"
    if conclusion == "cancelled":
        return "CANCELLED"
    if conclusion in {"skipped", "neutral"}:
        return "SKIPPED"
    if status == "completed" and not conclusion:
        return "COMPLETED"
    if not status and not conclusion:
        return "UNKNOWN"
    return "UNKNOWN"


def classify_product_areas(texts_and_paths: list[str], config: dict[str, Any] | None = None) -> list[str]:
    cfg = config or load_config()
    area_rules: dict[str, list[str]] = cfg.get("product_areas", {})
    haystack = "\n".join(texts_and_paths).lower()
    matched: list[str] = []
    for area, patterns in area_rules.items():
        if any(pat.lower() in haystack for pat in patterns):
            matched.append(area)
    return matched or ["general"]


def classify_platform_from_text(text: str) -> tuple[str, str, str, str]:
    """Returns (platform_label, os_name, arch, target_triple)."""
    low = (text or "").lower()
    if "aarch64-apple-darwin" in low or "apple silicon" in low or "macos arm64" in low or "aarch64" in low and ("dmg" in low or "mac" in low or "darwin" in low):
        return ("macOS Apple Silicon", "macOS", "aarch64", "aarch64-apple-darwin")
    if "x86_64-apple-darwin" in low or "macos intel" in low or "macos-15-intel" in low or ("x86_64" in low or "x64" in low) and ("dmg" in low or "mac" in low or "darwin" in low):
        return ("macOS Intel", "macOS", "x86_64", "x86_64-apple-darwin")
    if "macos" in low or "darwin" in low:
        return ("macOS Apple Silicon", "macOS", "aarch64", "aarch64-apple-darwin")
    if "aarch64-pc-windows" in low or "windows arm64" in low:
        return ("Windows ARM64", "Windows", "aarch64", "aarch64-pc-windows-msvc")
    if "windows" in low or "pc-windows-msvc" in low or ".msi" in low or ".exe" in low or "nsis" in low:
        return ("Windows x64", "Windows", "x86_64", "x86_64-pc-windows-msvc")
    if "aarch64-unknown-linux" in low or "linux arm64" in low:
        return ("Linux ARM64", "Linux", "aarch64", "aarch64-unknown-linux-gnu")
    if "ubuntu" in low or "linux" in low or "appimage" in low or ".deb" in low:
        return ("Linux x64", "Linux", "x86_64", "x86_64-unknown-linux-gnu")
    if "website" in low or "vercel" in low or "minomeet.in" in low or "next.js" in low or "frontend" in low:
        return ("Web / Website", "Web", "multi", "nextjs-static-site")
    return ("Cross-Platform / CI", "Linux", "x86_64", "ubuntu-latest")


@contextlib.contextmanager
def file_lock(lock_path: Path) -> Iterator[None]:
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with lock_path.open("a+", encoding="utf-8") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def read_csv_rows(csv_path: Path) -> list[dict[str, str]]:
    if not csv_path.exists():
        return []
    with csv_path.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        return [dict(row) for row in reader]


def write_csv_atomic(csv_path: Path, columns: list[str], rows: list[dict[str, Any]], sort_keys: list[str] | None = None) -> int:
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    normalized: list[dict[str, str]] = []
    for row in rows:
        item = {}
        for col in columns:
            val = row.get(col, "")
            allow_neg = col in {"duration_seconds", "lines_added", "lines_removed", "files_changed", "delta_since_prev_snapshot"}
            item[col] = sanitize_csv_value(val, allow_negative_number=allow_neg)
        normalized.append(item)

    if sort_keys:
        normalized.sort(key=lambda r: tuple((r.get(k, "") or "") for k in sort_keys))

    fd, tmp_name = tempfile.mkstemp(prefix=f".{csv_path.stem}_", suffix=".csv.tmp", dir=str(csv_path.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=columns, extrasaction="ignore", lineterminator="\n")
            writer.writeheader()
            writer.writerows(normalized)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, csv_path)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
    return len(normalized)


def merge_rows_by_key(
    existing: list[dict[str, str]],
    incoming: list[dict[str, Any]],
    primary_key: list[str],
    *,
    preserve_existing_terminal_failure: bool = True,
) -> tuple[list[dict[str, Any]], int, int, int]:
    """
    Merge incoming records with existing records idempotently.
    Returns (merged_rows, added_count, updated_count, deduped_count).
    """
    index: dict[tuple[str, ...], dict[str, Any]] = {}
    for row in existing:
        key = tuple(str(row.get(k, "")) for k in primary_key)
        index[key] = dict(row)

    added = 0
    updated = 0
    deduped = 0

    for row in incoming:
        key = tuple(str(row.get(k, "")) for k in primary_key)
        if key not in index:
            index[key] = dict(row)
            added += 1
            continue

        cur = index[key]
        if preserve_existing_terminal_failure and cur.get("status") in {"FAILED", "ERROR", "CANCELLED"} and row.get("status") in {"SUCCESS", "COMPLETED"}:
            # Never overwrite an earlier failed record if an attempt number was accidentally reused; keep distinct attempts or preserve status.
            deduped += 1
            continue

        # Skip metadata-only timestamp churn when no substantive fields changed
        metadata_only = {"recorded_at", "updated_at", "checked_at_utc", "checked_at_ist", "started_at_utc", "started_at_ist"}
        has_substantive_change = False
        for k, v in row.items():
            if k in metadata_only:
                continue
            v_str = sanitize_csv_value(v)
            if v_str != "" and v_str != cur.get(k, ""):
                has_substantive_change = True
                break

        if not has_substantive_change:
            deduped += 1
            continue

        for k, v in row.items():
            v_str = sanitize_csv_value(v)
            if v_str != "" and v_str != cur.get(k, ""):
                if k == "recorded_at" and cur.get(k):
                    continue
                cur[k] = v_str
        updated += 1

    return list(index.values()), added, updated, deduped


def write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.stem}_", suffix=".json.tmp", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2, sort_keys=True)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, path)
    finally:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
