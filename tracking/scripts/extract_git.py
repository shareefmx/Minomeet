# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Git repository extractor for commits, code changes, branches, tags, versions, docs, and features."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path
from typing import Any

from common import (
    classify_product_areas,
    fmt_ist,
    fmt_utc,
    make_event_id,
    redact_email_if_private,
    redact_text,
)

CONVENTIONAL_RE = re.compile(r"^(?P<ctype>[a-zA-Z]+)(?:\((?P<scope>[^)]+)\))?!?:\s*(?P<desc>.+)$")
DCO_RE = re.compile(r"^Signed-off-by:\s+[^\s<][^<]*<[^@\s]+@[^@\s]+\.[^>\s]+>$", re.MULTILINE)
SEMVER_TAG_RE = re.compile(r"^v?(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.]+)?)$")
PR_SUFFIX_RE = re.compile(r"\(#(\d+)\)$")
MERGE_PR_RE = re.compile(r"Merge pull request #(\d+)\b")


def _run_git(repo: Path, args: list[str]) -> str:
    return subprocess.check_output(["git", "-C", str(repo), *args], stderr=subprocess.DEVNULL).decode("utf-8", errors="replace")


def _parse_semver_tuple(tag: str) -> tuple[int, int, int, str]:
    raw = tag.lstrip("v")
    base, _, pre = raw.partition("-")
    parts = base.split(".")
    try:
        return (int(parts[0]), int(parts[1]), int(parts[2]), pre)
    except (ValueError, IndexError):
        return (9999, 9999, 9999, tag)


def _git_show_optional(repo: Path, rev: str, rel_path: str) -> str:
    try:
        return _run_git(repo, ["show", f"{rev}:{rel_path}"])
    except subprocess.CalledProcessError:
        return ""


def _extract_version_from_package_json(text: str) -> str:
    if not text:
        return ""
    try:
        return str(json.loads(text).get("version", "") or "")
    except ValueError:
        return ""


def _extract_version_from_cargo_toml(text: str) -> str:
    if not text:
        return ""
    m = re.search(r'^version\s*=\s*"([^"]+)"', text, re.MULTILINE)
    return m.group(1) if m else ""


def extract_tags(repo: Path, repo_slug: str, releases_by_tag: dict[str, dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    raw = _run_git(
        repo,
        [
            "for-each-ref",
            "--sort=creatordate",
            "--format=%(refname:short)|%(objecttype)|%(creatordate:iso8601)|%(*objectname)|%(objectname)|%(taggername)|%(subject)",
            "refs/tags",
        ],
    )
    rows: list[dict[str, Any]] = []
    rel_map = releases_by_tag or {}
    for line in raw.splitlines():
        if not line.strip():
            continue
        parts = line.split("|", 6)
        if len(parts) < 7:
            continue
        tag_name, obj_type, tag_date, peeled_sha, obj_sha, tagger_name, subject = parts
        commit_sha = peeled_sha or obj_sha
        if tag_name.startswith("tags/"):
            norm_tag = tag_name[len("tags/"):]
        else:
            norm_tag = tag_name
        is_semver = bool(SEMVER_TAG_RE.match(norm_tag))
        version = norm_tag if is_semver else ""
        if version and not version.startswith("v"):
            version = "v" + version
        rel = rel_map.get(tag_name) or rel_map.get(norm_tag) or {}
        rel_id = str(rel.get("id", "")) if rel else ""
        rows.append(
            {
                "tag_name": tag_name,
                "tag_type": "annotated" if obj_type == "tag" else "lightweight",
                "version": version,
                "commit_sha": commit_sha,
                "tagger_name": redact_text(tagger_name) or "unknown",
                "tag_date_utc": fmt_utc(tag_date),
                "tag_date_ist": fmt_ist(tag_date),
                "subject": redact_text(subject),
                "has_github_release": "true" if rel else "false",
                "release_id": rel_id,
                "is_semver_release": "true" if is_semver else "false",
                "status": "COMPLETED" if (rel and not rel.get("draft")) else ("PENDING" if rel and rel.get("draft") else "COMPLETED"),
                "source_url": f"https://github.com/{repo_slug}/releases/tag/{tag_name}" if is_semver else f"https://github.com/{repo_slug}/commit/{commit_sha}",
                "data_confidence": "OBSERVED",
            }
        )
    return rows


def build_commit_version_map(repo: Path, tag_rows: list[dict[str, Any]]) -> dict[str, str]:
    """Assign each reachable commit the earliest semver release tag that contains it (else HEAD tauri version or v0.0.0)."""
    semver_tags = [t for t in tag_rows if t["is_semver_release"] == "true" and not t["tag_name"].startswith("backup")]
    semver_tags.sort(key=lambda t: _parse_semver_tuple(t["version"]))
    commit_version: dict[str, str] = {}
    for t in semver_tags:
        tag_ref = t["tag_name"]
        try:
            shas = _run_git(repo, ["rev-list", tag_ref]).splitlines()
        except subprocess.CalledProcessError:
            continue
        for sha in shas:
            if sha and sha not in commit_version:
                commit_version[sha] = t["version"]
    return commit_version


def extract_commits_and_changes(
    repo: Path,
    repo_slug: str,
    config: dict[str, Any],
    commit_version_map: dict[str, str],
) -> dict[str, list[dict[str, Any]]]:
    """Extract git_commits, code_changes, feature_history, documentation, and bug-fix commit records."""
    record_sep = "\x1e"
    field_sep = "\x1f"
    fmt = f"{record_sep}%H{field_sep}%h{field_sep}%P{field_sep}%aI{field_sep}%cI{field_sep}%an{field_sep}%ae{field_sep}%D{field_sep}%s{field_sep}%B{field_sep}"
    raw_meta = _run_git(repo, ["log", "--all", "--reverse", f"--format={fmt}"])

    # Parse --name-status and --numstat across all commits separately so renames & line counts both align cleanly.
    raw_numstat = _run_git(repo, ["log", "--all", "--reverse", "--numstat", "--format=@@COMMIT@@%H"])
    numstat_by_sha: dict[str, list[tuple[str, str, str, bool]]] = {}
    cur_sha = ""
    for line in raw_numstat.splitlines():
        if line.startswith("@@COMMIT@@"):
            cur_sha = line[len("@@COMMIT@@"):].strip()
            numstat_by_sha.setdefault(cur_sha, [])
        elif cur_sha and "\t" in line:
            parts = line.split("\t", 2)
            if len(parts) == 3:
                add_s, del_s, path_s = parts
                is_bin = add_s == "-" or del_s == "-"
                numstat_by_sha[cur_sha].append(
                    ("0" if add_s == "-" else add_s, "0" if del_s == "-" else del_s, path_s, is_bin)
                )

    raw_status = _run_git(repo, ["log", "--all", "--reverse", "--name-status", "-M", "--format=@@COMMIT@@%H"])
    status_by_sha: dict[str, dict[str, tuple[str, str]]] = {}
    cur_sha = ""
    for line in raw_status.splitlines():
        if line.startswith("@@COMMIT@@"):
            cur_sha = line[len("@@COMMIT@@"):].strip()
            status_by_sha.setdefault(cur_sha, {})
        elif cur_sha and "\t" in line:
            cols = line.split("\t")
            code = cols[0][0]
            if code in {"R", "C"} and len(cols) >= 3:
                prev_path, new_path = cols[1], cols[2]
                status_by_sha[cur_sha][new_path] = (code, prev_path)
            elif len(cols) >= 2:
                status_by_sha[cur_sha][cols[1]] = (code, "")

    main_shas = set(_run_git(repo, ["rev-list", "origin/main"]).splitlines()) if _has_ref(repo, "origin/main") else set()

    git_commits: list[dict[str, Any]] = []
    code_changes: list[dict[str, Any]] = []
    features: list[dict[str, Any]] = []
    docs_rows: list[dict[str, Any]] = []
    bug_commits: list[dict[str, Any]] = []

    seen_commits: set[str] = set()
    for block in raw_meta.split(record_sep):
        block = block.strip("\r\n")
        if not block:
            continue
        fields = block.split(field_sep)
        if len(fields) < 10:
            continue
        sha, short_sha, parents, a_iso, c_iso, aname, aemail, refs, subject, body = fields[:10]
        if sha in seen_commits:
            continue
        seen_commits.add(sha)

        a_utc = fmt_utc(a_iso)
        a_ist = fmt_ist(a_iso)
        c_utc = fmt_utc(c_iso)
        parent_list = [p for p in parents.split() if p]
        is_merge = len(parent_list) > 1
        dco_signed = bool(DCO_RE.search(body))

        cm = CONVENTIONAL_RE.match(subject.strip())
        commit_type = cm.group("ctype").lower() if cm else ("merge" if is_merge else "other")
        scope = (cm.group("scope") or "").strip() if cm else ""

        tag_tokens = [r.strip()[len("tag: "):] for r in refs.split(",") if r.strip().startswith("tag: ")]
        branch_tokens = [r.strip() for r in refs.split(",") if r.strip() and not r.strip().startswith("tag: ")]

        version = commit_version_map.get(sha)
        if not version:
            version = "v0.0.0" if a_utc < "2026-09-29T15:00:00Z" else "untagged-post-v0.1.34"

        pr_match = PR_SUFFIX_RE.search(subject.strip()) or MERGE_PR_RE.search(subject.strip())
        pr_number = pr_match.group(1) if pr_match else ""

        file_entries = numstat_by_sha.get(sha, [])
        st_map = status_by_sha.get(sha, {})
        total_added = 0
        total_removed = 0
        file_paths: list[str] = []
        doc_added = 0
        doc_removed = 0
        doc_files: list[str] = []

        for add_s, del_s, raw_path_s, is_bin in file_entries:
            norm_path = raw_path_s
            prev_path = ""
            change_type = "M"
            if " => " in raw_path_s:
                # numstat rename display like dir/{old => new}/file
                cleaned = re.sub(r"\{[^{}]*?\s=>\s([^{}]*?)\}", r"\1", raw_path_s)
                if " => " in cleaned:
                    prev_path, norm_path = [p.strip() for p in cleaned.split(" => ", 1)]
                else:
                    norm_path = cleaned
                change_type = "R"
            if norm_path in st_map:
                change_type, p2 = st_map[norm_path]
                if p2:
                    prev_path = p2

            add_i = int(add_s)
            del_i = int(del_s)
            total_added += add_i
            total_removed += del_i
            file_paths.append(norm_path)
            ext = Path(norm_path).suffix.lower()
            area = classify_product_areas([norm_path], config)[0]

            code_changes.append(
                {
                    "change_id": make_event_id("code", sha[:12], norm_path),
                    "commit_sha": sha,
                    "commit_date_utc": a_utc,
                    "version": version,
                    "change_type": change_type,
                    "file_path": norm_path,
                    "previous_path": prev_path,
                    "file_extension": ext,
                    "product_area": area,
                    "lines_added": str(add_i),
                    "lines_removed": str(del_i),
                    "is_binary": "true" if is_bin else "false",
                    "status": "COMPLETED",
                    "data_confidence": "OBSERVED",
                }
            )

            if norm_path.endswith(".md") or norm_path.startswith("docs/"):
                doc_added += add_i
                doc_removed += del_i
                doc_files.append(norm_path)

        areas = classify_product_areas([subject, *file_paths], config)
        areas_str = ", ".join(areas)
        safe_email = redact_email_if_private(aemail)

        git_commits.append(
            {
                "commit_sha": sha,
                "short_sha": short_sha,
                "parent_shas": ";".join(parent_list),
                "author_date_utc": a_utc,
                "author_date_ist": a_ist,
                "committer_date_utc": c_utc,
                "author_name": redact_text(aname),
                "author_email": safe_email,
                "branches_hint": ";".join(branch_tokens[:5]) or ("origin/main" if sha in main_shas else ""),
                "git_tags": ";".join(tag_tokens),
                "version": version,
                "commit_type": commit_type,
                "scope": scope,
                "subject": redact_text(subject),
                "files_changed": str(len(file_entries)),
                "lines_added": str(total_added),
                "lines_removed": str(total_removed),
                "product_areas": areas_str,
                "is_merge": "true" if is_merge else "false",
                "dco_signed": "true" if dco_signed else "false",
                "status": "SUCCESS" if sha in main_shas else "COMPLETED",
                "source_url": f"https://github.com/{repo_slug}/commit/{sha}",
                "data_confidence": "OBSERVED",
            }
        )

        if commit_type in {"feat", "perf", "refactor"}:
            features.append(
                {
                    "feature_id": make_event_id("feat", sha[:12]),
                    "version": version,
                    "product_area": areas_str,
                    "commit_sha": sha,
                    "pr_number": pr_number,
                    "title": redact_text(subject),
                    "description": redact_text(body, max_length=350),
                    "author": redact_text(aname),
                    "implemented_at_utc": a_utc,
                    "implemented_at_ist": a_ist,
                    "files_touched": str(len(file_entries)),
                    "lines_added": str(total_added),
                    "lines_removed": str(total_removed),
                    "status": "COMPLETED" if sha in main_shas else "IN PROGRESS",
                    "source_url": f"https://github.com/{repo_slug}/commit/{sha}",
                    "data_confidence": "INFERRED",
                }
            )

        low_sub = subject.lower()
        if commit_type == "fix" or any(tok in low_sub for tok in ("bug", "regression", "crash", "race", "flake")):
            is_reg = "regression" in low_sub or "revert" in low_sub or "restore" in low_sub
            bug_commits.append(
                {
                    "record_id": make_event_id("bug-commit", sha[:12]),
                    "tracker_type": "BUG",
                    "source_type": "git_commit",
                    "issue_number": "",
                    "pr_number": pr_number,
                    "commit_sha": sha,
                    "title": redact_text(subject),
                    "category": "BUG",
                    "severity": "HIGH" if any(k in low_sub for k in ("crash", "security", "leak", "secret", "data loss")) else "MEDIUM",
                    "priority": "P1" if "crash" in low_sub or "security" in low_sub else "P2",
                    "product_area": areas_str,
                    "version_affected": version,
                    "fixed_in_version": version,
                    "fixed_in_commit": sha,
                    "reported_at_utc": a_utc,
                    "reported_at_ist": a_ist,
                    "resolved_at_utc": a_utc if sha in main_shas else "",
                    "actor": redact_text(aname),
                    "root_cause": redact_text(body, max_length=250),
                    "resolution": f"Fixed in commit {short_sha}",
                    "is_regression": "true" if is_reg else "false",
                    "status": "RESOLVED" if sha in main_shas else "IN PROGRESS",
                    "source_url": f"https://github.com/{repo_slug}/commit/{sha}",
                    "data_confidence": "INFERRED",
                    "notes": "Classified from conventional commit prefix or defect keywords.",
                }
            )

        if doc_files:
            docs_rows.append(
                {
                    "doc_id": make_event_id("doc", sha[:12]),
                    "doc_area": "README" if any(f.endswith("README.md") for f in doc_files) else ("CHANGELOG" if any(f.endswith("CHANGELOG.md") for f in doc_files) else "docs"),
                    "file_path": "; ".join(doc_files[:10]),
                    "commit_sha": sha,
                    "pr_number": pr_number,
                    "author": redact_text(aname),
                    "change_summary": redact_text(subject),
                    "version": version,
                    "timestamp_utc": a_utc,
                    "timestamp_ist": a_ist,
                    "lines_added": str(doc_added),
                    "lines_removed": str(doc_removed),
                    "status": "COMPLETED",
                    "source_url": f"https://github.com/{repo_slug}/commit/{sha}",
                    "data_confidence": "OBSERVED",
                    "notes": f"{len(doc_files)} markdown/doc file(s) changed.",
                }
            )

    return {
        "git_commits": git_commits,
        "code_changes": code_changes,
        "feature_history": features,
        "documentation": docs_rows,
        "bug_commits": bug_commits,
    }


def _has_ref(repo: Path, ref: str) -> bool:
    try:
        _run_git(repo, ["rev-parse", "--verify", ref])
        return True
    except subprocess.CalledProcessError:
        return False


def extract_branches(
    repo: Path,
    repo_slug: str,
    pr_by_head: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    pr_map = pr_by_head or {}
    merged_main = set()
    if _has_ref(repo, "origin/main"):
        merged_main = set(_run_git(repo, ["branch", "-r", "--merged", "origin/main"]).split())

    raw = _run_git(
        repo,
        [
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)|%(objectname)|%(committerdate:iso8601)|%(authorname)",
            "refs/remotes/origin",
        ],
    )
    rows: list[dict[str, Any]] = []
    for line in raw.splitlines():
        if not line.strip():
            continue
        full_ref, sha, cdate, author = line.split("|", 3)
        if full_ref == "origin/HEAD":
            continue
        bname = full_ref[len("origin/"):] if full_ref.startswith("origin/") else full_ref
        ahead = behind = ""
        if _has_ref(repo, "origin/main"):
            try:
                counts = _run_git(repo, ["rev-list", "--left-right", "--count", f"origin/main...{full_ref}"]).strip().split()
                if len(counts) == 2:
                    behind, ahead = counts[0], counts[1]
            except subprocess.CalledProcessError:
                pass
        pr = pr_map.get(bname, {})
        is_merged = full_ref in merged_main or bool(pr.get("merged_at"))
        is_default = bname == "main"
        status = "SUCCESS" if is_default else ("COMPLETED" if is_merged else ("IN PROGRESS" if pr.get("state") == "open" else "COMPLETED"))
        rows.append(
            {
                "branch_id": make_event_id("branch", bname),
                "branch_name": bname,
                "location": "remote",
                "head_sha": sha,
                "last_commit_utc": fmt_utc(cdate),
                "last_commit_ist": fmt_ist(cdate),
                "last_commit_author": redact_text(author),
                "commits_ahead_main": ahead,
                "commits_behind_main": behind,
                "associated_pr_number": str(pr.get("number", "")) if pr else "",
                "merged_into_main": "true" if is_merged else "false",
                "is_default": "true" if is_default else "false",
                "is_protected": "true" if is_default else "false",
                "status": status,
                "source_url": f"https://github.com/{repo_slug}/tree/{bname}",
                "data_confidence": "OBSERVED",
                "notes": "Active ruleset protection on main." if is_default else "",
            }
        )
    return rows


def extract_version_history(
    repo: Path,
    repo_slug: str,
    git_commits: list[dict[str, Any]],
    tag_rows: list[dict[str, Any]],
    releases_by_tag: dict[str, dict[str, Any]],
    website_version: str = "",
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if git_commits:
        first = git_commits[0]
        rows.append(
            {
                "version_id": "ver:v0.0.0",
                "version": "v0.0.0",
                "previous_version": "",
                "is_conceptual_baseline": "true",
                "release_type": "conceptual-baseline",
                "git_tag": "",
                "commit_sha": first["commit_sha"],
                "release_id": "",
                "first_seen_utc": first["author_date_utc"],
                "first_seen_ist": first["author_date_ist"],
                "released_at_utc": "",
                "released_at_ist": "",
                "package_json_version": _extract_version_from_package_json(_git_show_optional(repo, first["commit_sha"], "frontend/package.json")) or _extract_version_from_package_json(_git_show_optional(repo, first["commit_sha"], "package.json")),
                "tauri_conf_version": _extract_version_from_package_json(_git_show_optional(repo, first["commit_sha"], "frontend/src-tauri/tauri.conf.json")),
                "cargo_toml_version": _extract_version_from_cargo_toml(_git_show_optional(repo, first["commit_sha"], "frontend/src-tauri/Cargo.toml")),
                "changelog_version": "",
                "website_version": "",
                "readme_version": "",
                "version_consistent": "true",
                "highlights": "Conceptual initial development baseline at earliest repository commit.",
                "status": "COMPLETED",
                "source_system": "git",
                "source_url": first["source_url"],
                "data_confidence": "INFERRED",
                "notes": "v0.0.0 was never a published GitHub Release; conceptual baseline anchor at first Git commit.",
            }
        )

    semver_tags = [t for t in tag_rows if t["is_semver_release"] == "true" and not t["tag_name"].startswith("backup")]
    semver_tags.sort(key=lambda t: _parse_semver_tuple(t["version"]))
    changelog_text = (repo / "CHANGELOG.md").read_text(encoding="utf-8", errors="replace") if (repo / "CHANGELOG.md").exists() else ""

    prev_ver = "v0.0.0"
    for idx, t in enumerate(semver_tags):
        ver = t["version"]
        bare_ver = ver.lstrip("v")
        sha = t["commit_sha"]
        tag_name = t["tag_name"]
        pkg_v = _extract_version_from_package_json(_git_show_optional(repo, sha, "frontend/package.json"))
        tauri_v = _extract_version_from_package_json(_git_show_optional(repo, sha, "frontend/src-tauri/tauri.conf.json"))
        cargo_v = _extract_version_from_cargo_toml(_git_show_optional(repo, sha, "frontend/src-tauri/Cargo.toml"))
        has_cl = bare_ver if f"## [{bare_ver}]" in changelog_text else ""
        manifest_vals = {v for v in (pkg_v, tauri_v, cargo_v) if v}
        consistent = len(manifest_vals) <= 1 and (not manifest_vals or bare_ver in manifest_vals)

        rel = releases_by_tag.get(tag_name) or releases_by_tag.get(ver) or {}
        rel_id = str(rel.get("id", "")) if rel else ""
        is_draft = bool(rel.get("draft")) if rel else False
        is_pre = bool(rel.get("prerelease")) if rel else False
        pub_at = fmt_utc(rel.get("published_at") or rel.get("created_at")) if rel else ""

        if rel and not is_draft:
            status = "SUCCESS" if consistent else "WARNING"
            rel_type = "prerelease" if is_pre else "release"
        elif rel and is_draft:
            status = "PENDING"
            rel_type = "draft-release"
        else:
            status = "COMPLETED" if consistent else "WARNING"
            rel_type = "tag-only"

        is_latest = idx == len(semver_tags) - 1
        rows.append(
            {
                "version_id": make_event_id("ver", ver),
                "version": ver,
                "previous_version": prev_ver,
                "is_conceptual_baseline": "false",
                "release_type": rel_type,
                "git_tag": tag_name,
                "commit_sha": sha,
                "release_id": rel_id,
                "first_seen_utc": t["tag_date_utc"],
                "first_seen_ist": t["tag_date_ist"],
                "released_at_utc": pub_at,
                "released_at_ist": fmt_ist(pub_at) if pub_at else "",
                "package_json_version": pkg_v,
                "tauri_conf_version": tauri_v,
                "cargo_toml_version": cargo_v,
                "changelog_version": has_cl,
                "website_version": website_version if is_latest else "",
                "readme_version": bare_ver if is_latest else "",
                "version_consistent": "true" if consistent else "false",
                "highlights": t["subject"],
                "status": status,
                "source_system": "git+github_releases",
                "source_url": rel.get("html_url", t["source_url"]) if rel else t["source_url"],
                "data_confidence": "OBSERVED",
                "notes": (
                    "Latest tagged release is currently a GitHub draft release; public latest remains previous published release."
                    if is_draft
                    else ("" if consistent else f"Manifest mismatch: pkg={pkg_v}, tauri={tauri_v}, cargo={cargo_v} vs tag={bare_ver}")
                ),
            }
        )
        prev_ver = ver

    return rows
