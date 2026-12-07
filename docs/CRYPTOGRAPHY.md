# Cryptography & Data Protection

Minomeet AI uses standard, audited open-source cryptographic libraries and platform security facilities. It does not implement custom cryptographic primitives or protocols.

## Cryptographic Primitives & Libraries (FLOSS)

| Purpose | Implementation | Crate / Mechanism | Location |
|---|---|---|---|
| **Local Calendar Token Encryption** | **AES-256-GCM** authenticated encryption with random 96-bit nonces (`OsRng` / `thread_rng`), key buffers cleared with `zeroize`, atomic file writes, `0600` Unix permissions | `aes-gcm = "0.10.3"`, `rand = "0.8.5"`, `zeroize = "1.9.2"` | `frontend/src-tauri/src/calendar/token_store.rs` |
| **OAuth 2.0 PKCE & CSRF State** | 32-byte random `code_verifier`, **SHA-256** (`S256`) `code_challenge`, 24-byte random `state` token | `sha2 = "0.10.8"`, `rand`, `base64` | `frontend/src-tauri/src/calendar/oauth.rs` |
| **Transport Security (HTTPS / TLS)** | TLS 1.2 / 1.3 with forward secrecy and standard certificate validation | `rustls` / native OS TLS via `reqwest` and system WebView | `frontend/src-tauri/Cargo.toml`, network clients |
| **Release & Binary Integrity** | **SHA-256** installer checksums (`SHA256SUMS.txt`), **Minisign** Tauri updater signatures, optional **PGP/GPG** detached signatures (`SHA256SUMS.txt.asc`) | Tauri updater plugin (`ed25519`/Minisign), `gpg`, `sha256sum` | `.github/workflows/release.yml`, `scripts/fetch-ffmpeg.mjs` |
| **Credential Storage** | macOS Keychain via `/usr/bin/security -i` (`stdin`); `keyring` crate dependencies present per OS | System Keychain / `keyring` | `frontend/src-tauri/src/summary/keychain.rs` |

## Password Storage Clarification (`crypto_password_storage`)

Minomeet AI is a desktop client and does **not** maintain its own external user password authentication database. User authentication to calendars uses external OAuth 2.0 + PKCE (no user passwords stored by Minomeet).

## Limitations & Platform Notes

- **Encrypted Calendar Store Key Co-Location:** By default (`USE_SYSTEM_KEYCHAIN = false`), `EncryptedFileTokenStore` writes the AES-256-GCM key file alongside ciphertext in `$APPDATA` (`0600` mode on Unix; no explicit Windows ACL restriction implemented on `#[cfg(not(unix))]` yet). Users can opt into OS Keychain storage in **Settings → Meetings** where supported.
- **SQLite Meetings Database:** Local meeting recordings, SQLite databases (`meeting_minutes.sqlite`), and downloaded model weights are stored unencrypted on disk; local device security relies on OS user accounts and full-disk encryption (FileVault / BitLocker / LUKS).
- **Windows & Linux AI Key Storage:** `src/summary/keychain.rs` returns unsupported on non-macOS targets, causing legacy SQLite settings columns to hold provider keys on Windows/Linux. Unifying cross-platform secret storage via the `keyring` crate is tracked for future hardening.
