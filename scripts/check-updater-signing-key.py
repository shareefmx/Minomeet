# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

"""Check that the release signing secret matches Tauri's embedded updater key."""

from __future__ import annotations

import base64
import json
import os
import pathlib
import subprocess
import sys
import tempfile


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

    runner_temp = os.environ.get("RUNNER_TEMP")
    temp_parent = pathlib.Path(runner_temp) if runner_temp else None
    with tempfile.TemporaryDirectory(dir=temp_parent) as temp_dir:
        private_key_path = pathlib.Path(temp_dir) / "updater.key"
        public_key_path = pathlib.Path(temp_dir) / "updater.pub"
        private_key_path.write_text(
            private_key.rstrip("\r\n") + "\n", encoding="utf-8"
        )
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
            input=password + "\n",
            text=True,
            capture_output=True,
            check=False,
        )
        if result.returncode != 0:
            print("::error::Could not derive the updater public key from the configured signing secret.")
            return 1

        if public_key_path.read_bytes().strip() != expected_public_key:
            print(
                "::error::TAURI_SIGNING_PRIVATE_KEY does not match the updater public key "
                "embedded in tauri.conf.json."
            )
            return 1

    print("Updater signing key matches the embedded public key.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
