# Cryptography, Algorithm Agility & Data Protection (`crypto_weaknesses` & `crypto_algorithm_agility`)

Minomeet AI uses standard, audited open-source cryptographic libraries and platform security facilities. It never implements custom cryptographic primitives, ciphers, or random number generators.

---

## 1. Cryptographic Inventory

| Purpose | Implementation | Crate / Mechanism | Location |
|---|---|---|---|
| **Local Calendar Token Encryption** | **AES-256-GCM** authenticated encryption inside a versioned envelope (`MMENC`, format version `0x02`, algorithm ID `0x01`), 96-bit `OsRng` random nonces per write, `zeroize` cleanup of keys & plaintext buffers, atomic writes (`0600` Unix perms), explicit `rotate_encryption_key()` | `aes-gcm = "0.10.3"`, `rand = "0.8.5"` (`OsRng`), `zeroize = "1.9.2"` | [`frontend/src-tauri/src/calendar/token_store.rs`](../frontend/src-tauri/src/calendar/token_store.rs) |
| **OAuth 2.0 PKCE & CSRF State** | 32-byte random `code_verifier`, **SHA-256** (`S256`) `code_challenge`, 24-byte random `state` | `sha2 = "0.10.8"`, `rand`, `base64` | [`frontend/src-tauri/src/calendar/oauth.rs`](../frontend/src-tauri/src/calendar/oauth.rs) |
| **Transport Security (HTTPS / TLS)** | TLS 1.2 / 1.3 via OS native TLS (`native-tls` -> SecureTransport/SChannel/OpenSSL) and `rustls` (`tauri-plugin-updater`); strict `.min_tls_version(TLS_1_2)` & anti-downgrade redirect policy in `build_hardened_http_client` | `reqwest 0.11`, `native-tls 0.2`, `rustls 0.23` (`ring 0.17`) | [`frontend/src-tauri/src/utils.rs`](../frontend/src-tauri/src/utils.rs) |
| **Release & Sidecar Integrity** | **SHA-256** digests (`SHA256SUMS.txt`, FFmpeg download pin check), **Minisign** (Ed25519) updater signatures, **Sigstore Cosign** keyless OIDC signature bundles, SLSA Build Provenance, optional offline **GPG** detached signatures (`SHA256SUMS.txt.asc`) | `sha2`, `minisign`, `cosign`, `gpg` | [`.github/workflows/release.yml`](../.github/workflows/release.yml), [`scripts/fetch-ffmpeg.mjs`](../scripts/fetch-ffmpeg.mjs) |
| **Credential Storage** | macOS Keychain (`/usr/bin/security -i` stdin), Windows Credential Manager (`keyring` `windows-native`), Linux Secret Service (`keyring` `sync-secret-service`) | `keyring = "3.1.1"`, OS Keychain | [`frontend/src-tauri/src/summary/keychain.rs`](../frontend/src-tauri/src/summary/keychain.rs) |

*(Note: Transitive `md-5` / `sha1` crates appear in `Cargo.lock` solely via unused `sqlx-mysql` / `sqlx-postgres` sub-features inside `sqlx`; Minomeet compiles SQLite only and invokes **zero** MD5, SHA-1, DES, 3DES, RC4, or ECB modes in first-party code.)*

---

## 2. Algorithm Agility & Envelope Versioning

`EncryptedFileTokenStore` (`calendar/token_store.rs`) implements versioned cipher envelopes to support future algorithm migrations cleanly without breaking existing users:

```text
+---------------+-------------+--------------+---------------+------------------------+
| Magic (5 B)   | Version (1B)| Alg ID (1 B) | Nonce (12 B)  | AEAD Ciphertext + Tag  |
| "MMENC"       | 0x02        | 0x01         | OsRng random  | AES-256-GCM JSON map   |
+---------------+-------------+--------------+---------------+------------------------+
```

- **Downgrade Rejection:** Any `MMENC` header with an unrecognized version or algorithm ID (for example `version != 0x02` or `alg != 0x01`) is immediately rejected (`Unsupported or downgraded token store envelope`), preventing silent algorithm-downgrade attacks.
- **Zero-Loss Legacy Migration:** Legacy unversioned `v1` blobs (`[12-byte nonce][ciphertext]`) are decrypted once, re-encrypted automatically under `MMENC` v2 on disk, and all key/plaintext buffers are zeroized after use.
- **Key Rotation:** `EncryptedFileTokenStore::rotate_encryption_key()` decrypts all entries, generates a fresh 256-bit `OsRng` symmetric key, writes and verifies read-back of a new v2 blob before atomically swapping `calendar.key` and `calendar_tokens.enc`.

---

## 3. Password Storage Clarification & Current Limitations

- **Password Storage (`crypto_password_storage` -> N/A):** Minomeet AI does not store local user login passwords; calendar sign-in uses OAuth 2.0 + PKCE and AI integrations use provider API keys.
- **Key/Ciphertext Co-Location Fallback:** When OS Keychain integration is disabled (`USE_SYSTEM_KEYCHAIN = false` default to avoid ad-hoc macOS Keychain prompts on non-notarized builds), `calendar.key` (`0600` on Unix) resides alongside `calendar_tokens.enc` in `$APPDATA`. Users can enable OS Keychain storage or rely on OS full-disk encryption (FileVault / BitLocker / LUKS).
- **SQLite Recordings & Model Weights:** Meeting transcripts, SQLite records (`meeting_minutes.sqlite`), audio files, and GGML/ONNX model weights are stored unencrypted as user-owned files; GGML/Parakeet weight integrity currently checks file magic headers/byte sizes rather than full SHA-256 manifests.
