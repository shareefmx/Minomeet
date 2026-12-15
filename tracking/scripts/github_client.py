# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT
"""Resilient API client for GitHub REST/GraphQL and external trust/quality services."""

from __future__ import annotations

import os
import re
import subprocess
import threading
import time
from dataclasses import dataclass, field
from typing import Any

import requests

from common import redact_text

LINK_NEXT_RE = re.compile(r'<([^>]+)>;\s*rel="next"')


@dataclass
class ApiClient:
    token: str | None = None
    timeout_seconds: float = 30.0
    max_retries: int = 4
    backoff_base_seconds: float = 2.0
    max_backoff_seconds: float = 60.0
    rate_limit_floor: int = 100
    rate_limit_remaining: int | None = None
    rate_limit_reset: int | None = None
    api_errors: list[str] = field(default_factory=list)
    _tls: threading.local = field(default_factory=threading.local, init=False, repr=False)

    def __post_init__(self) -> None:
        if self.token is None:
            self.token = self._discover_token()

    def _get_session(self) -> requests.Session:
        sess = getattr(self._tls, "session", None)
        if sess is None:
            sess = requests.Session()
            sess.headers.update(
                {
                    "Accept": "application/vnd.github+json",
                    "User-Agent": "Minomeet-Lifecycle-Tracker/1.0 (+https://minomeet.in)",
                    "X-GitHub-Api-Version": "2022-11-28",
                }
            )
            if self.token:
                sess.headers["Authorization"] = f"Bearer {self.token}"
            self._tls.session = sess
        return sess

    @staticmethod
    def _discover_token() -> str | None:
        for env_key in ("GITHUB_TOKEN", "GH_TOKEN"):
            val = os.environ.get(env_key, "").strip()
            if val:
                return val
        try:
            out = subprocess.check_output(
                ["gh", "auth", "token"],
                stderr=subprocess.DEVNULL,
                timeout=5,
                text=True,
            ).strip()
            return out or None
        except Exception:
            return None

    def _update_rate_limit(self, resp: requests.Response) -> None:
        rem = resp.headers.get("X-RateLimit-Remaining")
        rst = resp.headers.get("X-RateLimit-Reset")
        if rem is not None and rem.isdigit():
            self.rate_limit_remaining = int(rem)
        if rst is not None and rst.isdigit():
            self.rate_limit_reset = int(rst)

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        record_errors: bool = True,
    ) -> tuple[requests.Response | None, str | None]:
        for attempt in range(self.max_retries + 1):
            try:
                resp = self._get_session().request(
                    method=method,
                    url=url,
                    headers=headers,
                    params=params,
                    json=json_body,
                    timeout=self.timeout_seconds,
                )
            except requests.RequestException as exc:
                if attempt >= self.max_retries:
                    msg = redact_text(f"Network error contacting {url}: {exc}")
                    if record_errors:
                        self.api_errors.append(msg)
                    return None, msg
                delay = min(self.max_backoff_seconds, self.backoff_base_seconds * (2**attempt))
                time.sleep(delay)
                continue

            if "api.github.com" in url:
                self._update_rate_limit(resp)

            if resp.status_code in {429, 502, 503, 504} or (
                resp.status_code == 403 and "rate limit" in resp.text.lower()
            ):
                if attempt >= self.max_retries:
                    msg = redact_text(f"HTTP {resp.status_code} (exhausted retries) at {url}")
                    if record_errors:
                        self.api_errors.append(msg)
                    return resp, msg
                retry_after = resp.headers.get("Retry-After")
                if retry_after and retry_after.isdigit():
                    delay = min(self.max_backoff_seconds, float(retry_after))
                else:
                    delay = min(self.max_backoff_seconds, self.backoff_base_seconds * (2**attempt))
                time.sleep(delay)
                continue

            if resp.status_code >= 400:
                msg = redact_text(f"HTTP {resp.status_code} at {url}: {resp.text[:160]}")
                return resp, msg

            return resp, None

        return None, "Exhausted retries"

    def github_get(self, path_or_url: str, params: dict[str, Any] | None = None, *, record_errors: bool = True) -> tuple[Any, str | None]:
        url = path_or_url if path_or_url.startswith("http") else f"https://api.github.com/{path_or_url.lstrip('/')}"
        resp, err = self.request("GET", url, params=params, record_errors=record_errors)
        if err or resp is None:
            return None, err
        try:
            return resp.json(), None
        except ValueError as exc:
            return None, redact_text(f"Invalid JSON from {url}: {exc}")

    def github_paginated(
        self,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        item_key: str | None = None,
        max_pages: int = 200,
    ) -> tuple[list[Any], str | None]:
        url: str | None = f"https://api.github.com/{path.lstrip('/')}"
        query = dict(params or {})
        query.setdefault("per_page", 100)
        results: list[Any] = []
        seen_urls: set[str] = set()
        pages = 0

        while url and pages < max_pages:
            if url in seen_urls:
                break
            seen_urls.add(url)
            resp, err = self.request("GET", url, params=query if pages == 0 else None)
            if err or resp is None:
                return results, err
            try:
                payload = resp.json()
            except ValueError as exc:
                return results, f"Invalid JSON page {pages + 1}: {exc}"

            if item_key and isinstance(payload, dict):
                batch = payload.get(item_key, [])
            elif isinstance(payload, list):
                batch = payload
            else:
                batch = []
            results.extend(batch)
            pages += 1

            link = resp.headers.get("Link", "")
            match = LINK_NEXT_RE.search(link)
            url = match.group(1) if match else None
            query = {}

        return results, None

    def github_graphql(self, query: str, variables: dict[str, Any] | None = None) -> tuple[dict[str, Any] | None, str | None]:
        resp, err = self.request(
            "POST",
            "https://api.github.com/graphql",
            json_body={"query": query, "variables": variables or {}},
        )
        if err or resp is None:
            return None, err
        data = resp.json()
        if data.get("errors"):
            return data, redact_text(str(data["errors"][:2]))
        return data.get("data"), None

    def fetch_codecov_commits(self, owner: str, repo: str, *, max_pages: int = 20) -> tuple[list[dict[str, Any]], str | None]:
        url: str | None = f"https://api.codecov.io/api/v2/github/{owner}/repos/{repo}/commits?page_size=100"
        all_rows: list[dict[str, Any]] = []
        pages = 0
        seen: set[str] = set()
        while url and pages < max_pages and url not in seen:
            seen.add(url)
            resp, err = self.request(
                "GET",
                url,
                headers={"Authorization": "", "Accept": "application/json"},
                record_errors=False,
            )
            if err or resp is None:
                return all_rows, err
            data = resp.json()
            all_rows.extend(data.get("results", []))
            next_url = data.get("next")
            if isinstance(next_url, str) and next_url.startswith("http://"):
                next_url = "https://" + next_url[len("http://") :]
            url = next_url
            pages += 1
        return all_rows, None

    def fetch_codecov_flags(self, owner: str, repo: str) -> tuple[list[dict[str, Any]], str | None]:
        resp, err = self.request(
            "GET",
            f"https://api.codecov.io/api/v2/github/{owner}/repos/{repo}/flags/",
            headers={"Authorization": "", "Accept": "application/json"},
            record_errors=False,
        )
        if err or resp is None:
            return [], err
        return resp.json().get("results", []), None

    def fetch_scorecard(self, owner: str, repo: str) -> tuple[dict[str, Any] | None, str | None]:
        resp, err = self.request(
            "GET",
            f"https://api.scorecard.dev/projects/github.com/{owner}/{repo}",
            headers={"Authorization": "", "Accept": "application/json"},
            record_errors=False,
        )
        if err or resp is None:
            return None, err
        return resp.json(), None

    def fetch_best_practices(self, project_id: int) -> tuple[dict[str, Any] | None, str | None]:
        resp, err = self.request(
            "GET",
            f"https://www.bestpractices.dev/en/projects/{project_id}.json",
            headers={"Authorization": "", "Accept": "application/json"},
            record_errors=False,
        )
        if err or resp is None:
            return None, err
        return resp.json(), None

    def fetch_sonarcloud(self, project_key: str) -> tuple[dict[str, Any] | None, str | None]:
        resp, err = self.request(
            "GET",
            f"https://sonarcloud.io/api/measures/component",
            headers={"Authorization": "", "Accept": "application/json"},
            params={
                "component": project_key,
                "metricKeys": "coverage,bugs,vulnerabilities,code_smells,alert_status,security_rating,reliability_rating,sqale_rating",
            },
            record_errors=False,
        )
        if err or resp is None:
            return None, err
        return resp.json(), None

    def fetch_vercel_deployments(self, project_name: str = "minomeet-website") -> tuple[list[dict[str, Any]], str | None]:
        vercel_token = os.environ.get("VERCEL_TOKEN", "").strip()
        if not vercel_token:
            return [], "UNAVAILABLE: VERCEL_TOKEN environment secret is not configured."
        team_id = os.environ.get("VERCEL_TEAM_ID", "").strip()
        params: dict[str, Any] = {"limit": 100}
        if project_name:
            params["app"] = project_name
        if team_id:
            params["teamId"] = team_id
        resp, err = self.request(
            "GET",
            "https://api.vercel.com/v6/deployments",
            headers={"Authorization": f"Bearer {vercel_token}", "Accept": "application/json"},
            params=params,
            record_errors=False,
        )
        if err or resp is None:
            return [], err
        return resp.json().get("deployments", []), None
