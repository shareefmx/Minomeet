# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

"""Check that the release signing secret matches Tauri's embedded updater key."""

from __future__ import annotations

import base64
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile


def decode_tauri_private_key(value: str) -> bytes:
    """Decode the Base64 wrapper written by `tauri signer generate`."""
    if value.lstrip().startswith("untrusted comment:"):
        key_bytes = value.encode("utf-8")
    else:
        encoded = "".join(value.split())
        try:
            key_bytes = base64.b64decode(encoded, validate=True)
        except ValueError as exc:
            raise ValueError("invalid Base64 Tauri private key") from exc

    if not key_bytes.lstrip().startswith(b"untrusted comment:"):
        raise ValueError("not a Tauri Minisign private key")

    return key_bytes.rstrip(b"\r\n") + b"\n"


def parse_minisign_public_key(value: bytes) -> tuple[str, bytes]:
    """Return the key ID and opaque public-key bytes from a Minisign key file."""
    try:
        lines = [line.strip() for line in value.decode("ascii").splitlines() if line.strip()]
    except UnicodeDecodeError as exc:
        raise ValueError("public key is not ASCII") from exc

    if len(lines) != 2:
        raise ValueError("public key must contain a comment and one key line")

    match = re.fullmatch(
        r"untrusted comment:\s*minisign public key:?\s*([0-9a-fA-F]{16})",
        lines[0],
        flags=re.IGNORECASE,
    )
    if match is None:
        raise ValueError("public key comment has an invalid format")

    try:
        public_key_bytes = base64.b64decode(lines[1], validate=True)
    except ValueError as exc:
        raise ValueError("public key bytes are not valid Base64") from exc

    if len(public_key_bytes) < 10:
        raise ValueError("public key bytes are incomplete")

    return match.group(1).upper(), public_key_bytes


def main() -> int:
    workspace = pathlib.Path(os.environ.get("GITHUB_WORKSPACE", "."))
    config_path = workspace / "frontend/src-tauri/tauri.conf.json"
    private_key = os.environ.get("TAURI_SIGNING_PRIVATE_KEY", "")
    password = os.environ.get("TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "")
    if not private_key.strip():
        print("::error::TAURI_SIGNING_PRIVATE_KEY is missing or empty.")
        return 1

    try:
        config = json.loads(config_path.read_text(encoding="utf-8"))
        expected_public_key = base64.b64decode(
            config["plugins"]["updater"]["pubkey"], validate=True
        ).strip()
    except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError):
        print("::error::Could not read the embedded updater public key.")
        return 1

    try:
        expected_identity = parse_minisign_public_key(expected_public_key)
    except ValueError:
        print("::error::The embedded updater public key has an invalid Minisign format.")
        return 1

    try:
        private_key_bytes = decode_tauri_private_key(private_key)
    except ValueError:
        print(
            "::error::TAURI_SIGNING_PRIVATE_KEY must contain the complete Tauri key file contents, not a file path."
        )
        return 1

    runner_temp = os.environ.get("RUNNER_TEMP")
    temp_parent = pathlib.Path(runner_temp) if runner_temp else None
    with tempfile.TemporaryDirectory(dir=temp_parent) as temp_dir:
        private_key_path = pathlib.Path(temp_dir) / "updater.key"
        public_key_path = pathlib.Path(temp_dir) / "updater.pub"
        private_key_path.write_bytes(private_key_bytes)
        private_key_path.chmod(0o600)

        result = subprocess.run(
            [
                "minisign",
                "-R",
                "-s",
                str(private_key_path),
                "-p",
                str(public_key_path),
            ],
            input=password.rstrip("\r\n") + "\n",
            text=True,
            capture_output=True,
            check=False,
        )
        if result.returncode != 0:
            detail = f"{result.stdout}\n{result.stderr}".lower()
            if "password" in detail or "decrypt" in detail:
                print("::error::Could not unlock the configured Tauri private key; the password was rejected.")
            else:
                print("::error::Could not read the configured Tauri private key.")
            return 1

        try:
            derived_identity = parse_minisign_public_key(public_key_path.read_bytes())
        except (OSError, ValueError):
            print("::error::Could not parse the public key derived from the Tauri private key.")
            return 1

        if derived_identity != expected_identity:
            print("::error::TAURI_SIGNING_PRIVATE_KEY does not match the embedded updater public key.")
            return 1

    print("Updater signing key matches the embedded public key.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
