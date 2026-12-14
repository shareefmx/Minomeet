# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

"""Verify that a configured Google client supports the public Desktop PKCE flow."""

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


def make_request(client_id: str) -> Request:
    """Build a token request that intentionally contains no client secret."""
    body = urlencode(
        {
            "client_id": client_id,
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


def verify_desktop_client(client_id: str, transport=urlopen) -> None:
    """Accept only the expected invalid-code response from a public client."""
    if not client_id.strip():
        raise ValueError("MINOMEET_GOOGLE_CLIENT_ID is missing.")

    request = make_request(client_id.strip())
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
            "Google requires a client secret for MINOMEET_GOOGLE_CLIENT_ID. "
            "Minomeet requires a public Google Desktop app client; do not use "
            "a Web application client or embed its secret."
        )

    if error_code:
        raise ValueError(
            "Google Desktop OAuth preflight returned unexpected error code "
            f"{error_code!r}; verify the configured Desktop app client ID."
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
        assert b"client_secret" not in (request.data or b"")
        return Response(b'{"error":"invalid_grant","error_description":"Malformed auth code."}')

    verify_desktop_client("public-client-id", transport=success_transport)

    def confidential_transport(request: Request, timeout: int):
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
        verify_desktop_client("confidential-client-id", transport=confidential_transport)
    except ValueError as error:
        assert "public Google Desktop app client" in str(error)
    else:
        raise AssertionError("confidential client unexpectedly passed the public client check")

    try:
        verify_desktop_client(" ", transport=lambda *_args, **_kwargs: (_ for _ in ()).throw(AssertionError("network called")))
    except ValueError as error:
        assert "MINOMEET_GOOGLE_CLIENT_ID is missing" in str(error)
    else:
        raise AssertionError("missing client ID unexpectedly passed the check")

    print("Google Desktop OAuth preflight self-tests passed (3 cases).")


def main() -> int:
    if len(sys.argv) == 2 and sys.argv[1] == "--self-test":
        _self_test()
        return 0

    import os

    try:
        verify_desktop_client(os.environ.get("MINOMEET_GOOGLE_CLIENT_ID", ""))
    except (OSError, ValueError) as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1
    print("Google Desktop OAuth client accepts the public PKCE flow.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
