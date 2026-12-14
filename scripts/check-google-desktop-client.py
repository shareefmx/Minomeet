# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

"""Verify that matching Google Desktop credentials reach the token endpoint."""

from __future__ import annotations

import json
import sys
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
PREFLIGHT_CODE = "minomeet-preflight-invalid-authorization-code"
PREFLIGHT_VERIFIER = "minomeet-preflight-verifier-0123456789012345678901234567890123456789"
PREFLIGHT_REDIRECT_URI = "http://127.0.0.1:49173"


def make_request(client_id: str, client_secret: str) -> Request:
    """Build a masked token probe using a fake code and the PKCE verifier."""
    body = urlencode(
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "code": PREFLIGHT_CODE,
            "code_verifier": PREFLIGHT_VERIFIER,
            "grant_type": "authorization_code",
            "redirect_uri": PREFLIGHT_REDIRECT_URI,
        }
    ).encode()
    return Request(
        TOKEN_ENDPOINT,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )


def parse_response(raw: bytes) -> dict[str, object]:
    try:
        payload = json.loads(raw)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return {}
    return payload if isinstance(payload, dict) else {}


def verify_desktop_client(client_id: str, client_secret: str, transport=urlopen) -> None:
    """Accept only the expected invalid-code response from a Desktop client."""
    if not client_id.strip():
        raise ValueError("MINOMEET_GOOGLE_CLIENT_ID is missing.")
    if not client_secret.strip():
        raise ValueError("MINOMEET_GOOGLE_CLIENT_SECRET is missing.")

    request = make_request(client_id.strip(), client_secret.strip())
    try:
        response = transport(request, timeout=15)
        with response:
            raw = response.read()
    except HTTPError as error:
        raw = error.read()

    payload = parse_response(raw)
    error_code = payload.get("error")
    if error_code == "invalid_grant":
        return

    if error_code == "invalid_request" and "client_secret is missing" in str(
        payload.get("error_description", "")
    ).lower():
        raise ValueError(
            "Google rejected the configured Desktop OAuth credentials. Verify "
            "MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET are "
            "the matching generated credentials for the same Desktop app."
        )

    if error_code:
        raise ValueError(
            "Google Desktop OAuth preflight returned unexpected error code "
            f"{error_code!r}; verify the matching Desktop app credentials."
        )
    raise ValueError("Google Desktop OAuth preflight returned an unreadable response.")


def _self_test() -> None:
    from io import BytesIO

    class Response:
        def __init__(self, body: bytes) -> None:
            self.body = body

        def __enter__(self):
            return self

        def __exit__(self, *_args) -> None:
            return None

        def read(self) -> bytes:
            return self.body

    def success_transport(request: Request, timeout: int):
        assert timeout == 15
        assert b"client_id=public-client-id" in (request.data or b"")
        assert b"client_secret=desktop-client-secret" in (request.data or b"")
        assert b"code_verifier=" in (request.data or b"")
        return Response(b'{"error":"invalid_grant","error_description":"Malformed auth code."}')

    verify_desktop_client(
        "public-client-id", "desktop-client-secret", transport=success_transport
    )

    def rejected_transport(request: Request, timeout: int):
        assert b"client_secret=desktop-client-secret" in (request.data or b"")
        raise HTTPError(
            request.full_url,
            400,
            "Bad Request",
            hdrs=None,
            fp=BytesIO(
                b'{"error":"invalid_client","error_description":"Client authentication failed."}'
            ),
        )

    try:
        verify_desktop_client(
            "desktop-client-id", "desktop-client-secret", transport=rejected_transport
        )
    except ValueError as error:
        assert "invalid_client" in str(error)
        assert "desktop-client-secret" not in str(error)
    else:
        raise AssertionError("rejected Desktop credentials unexpectedly passed the check")

    def missing_secret_transport(request: Request, timeout: int):
        assert b"client_secret=desktop-client-secret" in (request.data or b"")
        raise HTTPError(
            request.full_url,
            400,
            "Bad Request",
            hdrs=None,
            fp=BytesIO(
                b'{"error":"invalid_request","error_description":"client_secret is missing"}'
            ),
        )

    try:
        verify_desktop_client(
            "desktop-client-id", "desktop-client-secret", transport=missing_secret_transport
        )
    except ValueError as error:
        assert "matching generated credentials" in str(error)
    else:
        raise AssertionError("missing-secret response unexpectedly passed the check")

    try:
        verify_desktop_client(
            " ",
            "desktop-client-secret",
            transport=lambda *_args, **_kwargs: (_ for _ in ()).throw(
                AssertionError("network called")
            ),
        )
    except ValueError as error:
        assert "MINOMEET_GOOGLE_CLIENT_ID is missing" in str(error)
    else:
        raise AssertionError("missing client ID unexpectedly passed the check")

    try:
        verify_desktop_client(
            "desktop-client-id",
            " ",
            transport=lambda *_args, **_kwargs: (_ for _ in ()).throw(
                AssertionError("network called")
            ),
        )
    except ValueError as error:
        assert "MINOMEET_GOOGLE_CLIENT_SECRET is missing" in str(error)
    else:
        raise AssertionError("missing client secret unexpectedly passed the check")

    print("Google Desktop OAuth preflight self-tests passed (5 cases).")


def main() -> int:
    if len(sys.argv) == 2 and sys.argv[1] == "--self-test":
        _self_test()
        return 0

    import os

    try:
        verify_desktop_client(
            os.environ.get("MINOMEET_GOOGLE_CLIENT_ID", ""),
            os.environ.get("MINOMEET_GOOGLE_CLIENT_SECRET", ""),
        )
    except (OSError, ValueError) as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1
    print("Matching Google Desktop OAuth credentials accept the PKCE token request.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
