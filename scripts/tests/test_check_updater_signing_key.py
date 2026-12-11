# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

from __future__ import annotations

import base64
import importlib.util
import pathlib
import unittest


SCRIPT_PATH = pathlib.Path(__file__).resolve().parents[1] / "check-updater-signing-key.py"
SPEC = importlib.util.spec_from_file_location("check_updater_signing_key", SCRIPT_PATH)
assert SPEC is not None and SPEC.loader is not None
CHECKER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CHECKER)


class DecodeTauriPrivateKeyTests(unittest.TestCase):
    def test_decodes_wrapped_tauri_key_and_normalizes_line_endings(self) -> None:
        key_file = b"untrusted comment: rsign encrypted secret key\nfixture-key-data"
        encoded = base64.b64encode(key_file).decode("ascii")

        self.assertEqual(CHECKER.decode_tauri_private_key(f"\r\n{encoded}\r\n"), key_file + b"\n")

    def test_accepts_unwrapped_minisign_key_contents(self) -> None:
        key_file = b"untrusted comment: minisign encrypted secret key\nfixture-key-data\n"

        self.assertEqual(CHECKER.decode_tauri_private_key(key_file.decode("ascii")), key_file)

    def test_rejects_non_key_secret_without_echoing_it(self) -> None:
        with self.assertRaisesRegex(ValueError, "invalid Base64 Tauri private key"):
            CHECKER.decode_tauri_private_key("local/path/to/release.key")


class ParseMinisignPublicKeyTests(unittest.TestCase):
    def test_normalizes_minisign_comment_punctuation(self) -> None:
        key_id = "0123456789ABCDEF"
        key_bytes = b"Ed" + bytes.fromhex(key_id) + bytes(range(32))
        material = base64.b64encode(key_bytes)
        embedded = b"untrusted comment: minisign public key: " + key_id.encode() + b"\n" + material
        derived = b"untrusted comment: minisign public key " + key_id.encode() + b"\n" + material

        self.assertEqual(
            CHECKER.parse_minisign_public_key(embedded),
            CHECKER.parse_minisign_public_key(derived),
        )

    def test_detects_changed_key_material(self) -> None:
        key_id = "0123456789ABCDEF"
        first = b"Ed" + bytes.fromhex(key_id) + bytes(range(32))
        second = b"Ed" + bytes.fromhex(key_id) + bytes(reversed(range(32)))
        first_file = (
            b"untrusted comment: minisign public key: "
            + key_id.encode()
            + b"\n"
            + base64.b64encode(first)
        )
        second_file = (
            b"untrusted comment: minisign public key "
            + key_id.encode()
            + b"\n"
            + base64.b64encode(second)
        )

        self.assertNotEqual(
            CHECKER.parse_minisign_public_key(first_file),
            CHECKER.parse_minisign_public_key(second_file),
        )

    def test_rejects_invalid_key_id(self) -> None:
        with self.assertRaisesRegex(ValueError, "invalid format"):
            CHECKER.parse_minisign_public_key(b"untrusted comment: minisign public key: BAD\nAAAA")


if __name__ == "__main__":
    unittest.main()
