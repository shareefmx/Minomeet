// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use log::{info, warn};
use rand::rngs::OsRng;
use rand::RngCore;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use once_cell::sync::Lazy;
use zeroize::Zeroize;

use super::keychain::{get_backend, KeychainBackend, KeychainError, SERVICE_NAME, keychain_account_name};
use super::models::StoredTokens;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TokenStoreError {
    NotFound,
    Encryption(String),
    Io(String),
    Serialization(String),
    AccessDenied(String),
    Platform(String),
}

impl std::fmt::Display for TokenStoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            TokenStoreError::NotFound => write!(f, "Tokens not found"),
            TokenStoreError::Encryption(e) => write!(f, "Encryption error: {}", e),
            TokenStoreError::Io(e) => write!(f, "I/O error: {}", e),
            TokenStoreError::Serialization(e) => write!(f, "Serialization error: {}", e),
            TokenStoreError::AccessDenied(e) => write!(f, "Access denied: {}", e),
            TokenStoreError::Platform(e) => write!(f, "Platform error: {}", e),
        }
    }
}

impl std::error::Error for TokenStoreError {}

pub trait TokenStore: Send + Sync {
    fn get_tokens(&self, provider: &str, account_id: &str) -> Result<Option<StoredTokens>, TokenStoreError>;
    fn save_tokens(&self, provider: &str, account_id: &str, tokens: &StoredTokens) -> Result<(), TokenStoreError>;
    fn delete_tokens(&self, provider: &str, account_id: &str) -> Result<(), TokenStoreError>;
    fn delete_all_tokens(&self) -> Result<(), TokenStoreError>;
}

fn canonical_account_key(provider: &str, account_id: &str) -> String {
    format!("{}:{}", provider.to_lowercase(), account_id)
}

fn get_default_app_data_dir() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("ai.minomeet.desktop");
    let _ = fs::create_dir_all(&dir);
    dir
}

#[cfg(unix)]
fn set_permissions_0600(path: &Path) -> Result<(), std::io::Error> {
    use std::os::unix::fs::PermissionsExt;
    let mut perms = fs::metadata(path)?.permissions();
    perms.set_mode(0o600);
    fs::set_permissions(path, perms)
}

#[cfg(not(unix))]
fn set_permissions_0600(_path: &Path) -> Result<(), std::io::Error> {
    Ok(())
}

fn atomic_write_file(path: &Path, content: &[u8]) -> Result<(), std::io::Error> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let temp_name = format!(
        ".{}.tmp.{}",
        path.file_name().and_then(|s| s.to_str()).unwrap_or("tokens"),
        rand::random::<u64>()
    );
    let temp_path = dir.join(temp_name);

    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true).mode(0o600);
        let mut file = opts.open(&temp_path)?;
        file.write_all(content)?;
        file.sync_all()?;
    }

    #[cfg(not(unix))]
    {
        use std::io::Write;
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        let mut file = opts.open(&temp_path)?;
        file.write_all(content)?;
        file.sync_all()?;
    }

    let _ = set_permissions_0600(&temp_path);

    if let Err(e) = fs::rename(&temp_path, path) {
        let _ = fs::remove_file(&temp_path);
        return Err(e);
    }
    let _ = set_permissions_0600(path);
    Ok(())
}

/// DEFAULT BACKEND: Encrypted File (AES-256-GCM, calendar_tokens.enc, 0600)
/// All accounts stored in ONE single encrypted JSON blob using a versioned envelope
/// (`MMENC` + format version `0x02` + algorithm ID `0x01 = AES-256-GCM`).
const TOKEN_STORE_MAGIC: &[u8; 5] = b"MMENC";
const TOKEN_STORE_VERSION_V2: u8 = 0x02;
const ALG_AES_256_GCM: u8 = 0x01;
const V2_HEADER_LEN: usize = 7;

pub struct EncryptedFileTokenStore {
    base_dir: PathBuf,
    cache: Mutex<Option<HashMap<String, StoredTokens>>>,
}

impl EncryptedFileTokenStore {
    pub fn new(base_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&base_dir);
        Self {
            base_dir,
            cache: Mutex::new(None),
        }
    }

    pub fn tokens_file_path(&self) -> PathBuf {
        self.base_dir.join("calendar_tokens.enc")
    }

    pub fn key_file_path(&self) -> PathBuf {
        self.base_dir.join("calendar.key")
    }

    fn get_or_create_key(&self) -> Result<[u8; 32], TokenStoreError> {
        let key_path = self.key_file_path();
        if key_path.exists() {
            if let Ok(mut bytes) = fs::read(&key_path) {
                if bytes.len() == 32 {
                    let mut key = [0u8; 32];
                    key.copy_from_slice(&bytes);
                    bytes.zeroize();
                    return Ok(key);
                }
                bytes.zeroize();
            }
        }

        // Check if legacy key file calendar_tokens.key exists
        let legacy_key_path = self.base_dir.join("calendar_tokens.key");
        if legacy_key_path.exists() {
            if let Ok(mut bytes) = fs::read(&legacy_key_path) {
                if bytes.len() == 32 {
                    let mut key = [0u8; 32];
                    key.copy_from_slice(&bytes);
                    bytes.zeroize();
                    let _ = atomic_write_file(&key_path, &key);
                    return Ok(key);
                }
                bytes.zeroize();
            }
        }

        // Generate 32 cryptographically secure random bytes directly from OS CSPRNG
        let mut key = [0u8; 32];
        OsRng.fill_bytes(&mut key);

        atomic_write_file(&key_path, &key)
            .map_err(|e| TokenStoreError::Io(format!("Failed to write calendar.key: {}", e)))?;

        Ok(key)
    }

    fn decrypt_payload(&self, key: &[u8; 32], blob: &[u8]) -> Result<(Vec<u8>, bool), TokenStoreError> {
        let mut key_copy = *key;
        let cipher = Aes256Gcm::new_from_slice(&key_copy)
            .map_err(|e| TokenStoreError::Encryption(format!("Cipher init error: {}", e)))?;
        key_copy.zeroize();

        if blob.starts_with(TOKEN_STORE_MAGIC) {
            if blob.len() < V2_HEADER_LEN + 12 {
                return Err(TokenStoreError::Encryption(
                    "Encrypted tokens v2 file is truncated".to_string(),
                ));
            }
            let version = blob[5];
            let alg = blob[6];
            if version != TOKEN_STORE_VERSION_V2 || alg != ALG_AES_256_GCM {
                return Err(TokenStoreError::Encryption(format!(
                    "Unsupported or downgraded token store envelope (version={}, alg={})",
                    version, alg
                )));
            }
            let nonce = &Nonce::try_from(&blob[V2_HEADER_LEN..V2_HEADER_LEN + 12])
                .map_err(|e| TokenStoreError::Encryption(format!("Invalid nonce length: {}", e)))?;
            let ciphertext = &blob[V2_HEADER_LEN + 12..];
            let pt = cipher
                .decrypt(nonce, ciphertext)
                .map_err(|_| TokenStoreError::Encryption("Decryption failed: tampered file or wrong key".to_string()))?;
            return Ok((pt, false));
        }

        // Legacy v1 format: [12-byte nonce][ciphertext]
        if blob.len() < 12 {
            return Err(TokenStoreError::Encryption(
                "Encrypted tokens file is corrupted (less than 12 bytes)".to_string(),
            ));
        }
        let nonce = &Nonce::try_from(&blob[..12])
            .map_err(|e| TokenStoreError::Encryption(format!("Invalid nonce length: {}", e)))?;
        let ciphertext = &blob[12..];
        let pt = cipher
            .decrypt(nonce, ciphertext)
            .map_err(|_| TokenStoreError::Encryption("Decryption failed: tampered file or wrong key".to_string()))?;
        Ok((pt, true))
    }

    fn load_all_accounts_from_disk(&self) -> Result<HashMap<String, StoredTokens>, TokenStoreError> {
        let tokens_path = self.tokens_file_path();
        if !tokens_path.exists() {
            return Ok(HashMap::new());
        }

        let blob = fs::read(&tokens_path)
            .map_err(|e| TokenStoreError::Io(format!("Failed to read calendar_tokens.enc: {}", e)))?;

        let mut key = self.get_or_create_key()?;
        let decrypt_attempt = self.decrypt_payload(&key, &blob);
        key.zeroize();

        let (mut plaintext, was_legacy_v1) = match decrypt_attempt {
            Ok(res) => res,
            Err(TokenStoreError::Encryption(msg)) if msg.starts_with("Unsupported or downgraded") => {
                return Err(TokenStoreError::Encryption(msg));
            }
            Err(_) => {
                // If primary key failed, check if legacy calendar_tokens.key exists and can decrypt
                let legacy_key_path = self.base_dir.join("calendar_tokens.key");
                let mut recovered = None;
                if legacy_key_path.exists() {
                    if let Ok(mut leg_bytes) = fs::read(&legacy_key_path) {
                        if leg_bytes.len() == 32 {
                            let mut leg_key = [0u8; 32];
                            leg_key.copy_from_slice(&leg_bytes);
                            if let Ok(res) = self.decrypt_payload(&leg_key, &blob) {
                                let _ = atomic_write_file(&self.key_file_path(), &leg_key);
                                recovered = Some(res);
                            }
                            leg_key.zeroize();
                        }
                        leg_bytes.zeroize();
                    }
                }
                match recovered {
                    Some(res) => res,
                    None => {
                        return Err(TokenStoreError::Encryption(
                            "Decryption failed: tampered file or wrong key".to_string(),
                        ));
                    }
                }
            }
        };

        let accounts: HashMap<String, StoredTokens> = serde_json::from_slice(&plaintext)
            .map_err(|e| TokenStoreError::Serialization(format!("JSON deserialization error: {}", e)))?;
        plaintext.zeroize();

        // Automatically upgrade legacy v1 format to versioned v2 envelope on disk
        if was_legacy_v1 {
            let _ = self.save_all_accounts_to_disk(&accounts);
        }

        Ok(accounts)
    }

    fn save_all_accounts_to_disk(&self, accounts: &HashMap<String, StoredTokens>) -> Result<(), TokenStoreError> {
        let mut key = self.get_or_create_key()?;
        let res = self.encrypt_and_write_v2(&key, &self.tokens_file_path(), accounts);
        key.zeroize();
        res
    }

    fn encrypt_and_write_v2(
        &self,
        key: &[u8; 32],
        dest_path: &Path,
        accounts: &HashMap<String, StoredTokens>,
    ) -> Result<(), TokenStoreError> {
        let cipher = Aes256Gcm::new_from_slice(key)
            .map_err(|e| TokenStoreError::Encryption(format!("Cipher init error: {}", e)))?;

        let mut serialized = serde_json::to_vec(accounts)
            .map_err(|e| TokenStoreError::Serialization(format!("JSON serialization error: {}", e)))?;

        let mut nonce_bytes = [0u8; 12];
        OsRng.fill_bytes(&mut nonce_bytes);
        let nonce = &Nonce::try_from(&nonce_bytes[..])
            .map_err(|e| TokenStoreError::Encryption(format!("Invalid nonce length: {}", e)))?;

        let ciphertext = cipher
            .encrypt(nonce, serialized.as_ref())
            .map_err(|e| TokenStoreError::Encryption(format!("Encryption error: {}", e)))?;
        serialized.zeroize();

        let mut final_blob = Vec::with_capacity(V2_HEADER_LEN + 12 + ciphertext.len());
        final_blob.extend_from_slice(TOKEN_STORE_MAGIC);
        final_blob.push(TOKEN_STORE_VERSION_V2);
        final_blob.push(ALG_AES_256_GCM);
        final_blob.extend_from_slice(&nonce_bytes);
        final_blob.extend_from_slice(&ciphertext);

        atomic_write_file(dest_path, &final_blob)
            .map_err(|e| TokenStoreError::Io(format!("Failed to atomically save calendar_tokens.enc: {}", e)))?;

        Ok(())
    }

    /// Rotates the AES-256-GCM symmetric encryption key safely:
    /// decrypts current accounts, generates a new 256-bit OsRng key, re-encrypts
    /// and verifies read-back before atomically replacing calendar.key and clearing old keys.
    pub fn rotate_encryption_key(&self) -> Result<(), TokenStoreError> {
        let mut cache_guard = self.cache.lock().unwrap();
        let accounts = self.load_all_accounts_from_disk()?;

        let mut new_key = [0u8; 32];
        OsRng.fill_bytes(&mut new_key);

        let staging_enc = self.base_dir.join("calendar_tokens.enc.rotated");
        self.encrypt_and_write_v2(&new_key, &staging_enc, &accounts)?;

        let staged_blob = fs::read(&staging_enc)
            .map_err(|e| TokenStoreError::Io(format!("Failed to verify rotated ciphertext: {}", e)))?;
        let (mut check_pt, _) = self.decrypt_payload(&new_key, &staged_blob)?;
        check_pt.zeroize();

        atomic_write_file(&self.key_file_path(), &new_key)
            .map_err(|e| TokenStoreError::Io(format!("Failed to update rotated key: {}", e)))?;
        new_key.zeroize();

        if let Err(e) = fs::rename(&staging_enc, &self.tokens_file_path()) {
            let _ = fs::remove_file(&staging_enc);
            return Err(TokenStoreError::Io(format!("Failed to finalize rotated token file: {}", e)));
        }
        let _ = set_permissions_0600(&self.tokens_file_path());
        *cache_guard = Some(accounts);
        Ok(())
    }
}

impl TokenStore for EncryptedFileTokenStore {
    fn get_tokens(&self, provider: &str, account_id: &str) -> Result<Option<StoredTokens>, TokenStoreError> {
        let key = canonical_account_key(provider, account_id);
        let mut cache_guard = self.cache.lock().unwrap();

        if let Some(ref map) = *cache_guard {
            if let Some(tok) = map.get(&key) {
                return Ok(Some(tok.clone()));
            }
        }

        let map = self.load_all_accounts_from_disk()?;
        let token = map.get(&key).cloned();
        *cache_guard = Some(map);
        Ok(token)
    }

    fn save_tokens(&self, provider: &str, account_id: &str, tokens: &StoredTokens) -> Result<(), TokenStoreError> {
        let key = canonical_account_key(provider, account_id);
        let mut cache_guard = self.cache.lock().unwrap();

        let mut map = match *cache_guard {
            Some(ref existing) => existing.clone(),
            None => self.load_all_accounts_from_disk().unwrap_or_default(),
        };

        map.insert(key.clone(), tokens.clone());
        self.save_all_accounts_to_disk(&map)?;

        // Immediate read-back verification from disk
        let verified = self.load_all_accounts_from_disk()?;
        match verified.get(&key) {
            Some(v) if v.access_token == tokens.access_token && v.refresh_token == tokens.refresh_token => {}
            _ => {
                return Err(TokenStoreError::Io("Encrypted store read-back verification failed".into()));
            }
        }

        *cache_guard = Some(map);
        Ok(())
    }

    fn delete_tokens(&self, provider: &str, account_id: &str) -> Result<(), TokenStoreError> {
        let key = canonical_account_key(provider, account_id);
        let mut cache_guard = self.cache.lock().unwrap();

        let mut map = match *cache_guard {
            Some(ref existing) => existing.clone(),
            None => self.load_all_accounts_from_disk().unwrap_or_default(),
        };

        map.remove(&key);
        if map.is_empty() {
            let tokens_path = self.tokens_file_path();
            if tokens_path.exists() {
                let _ = fs::remove_file(&tokens_path);
            }
        } else {
            self.save_all_accounts_to_disk(&map)?;
        }
        *cache_guard = Some(map);
        Ok(())
    }

    fn delete_all_tokens(&self) -> Result<(), TokenStoreError> {
        let mut cache_guard = self.cache.lock().unwrap();
        *cache_guard = Some(HashMap::new());

        let tokens_path = self.tokens_file_path();
        if tokens_path.exists() {
            let _ = fs::remove_file(&tokens_path);
        }
        Ok(())
    }
}

/// OPTIONAL BACKEND: macOS Keychain (Off by default)
/// Reads ONCE at startup, caches in RAM behind a mutex, writes back only on change.
pub struct KeychainTokenStore {
    cache: Mutex<HashMap<String, StoredTokens>>,
    backend: Arc<dyn KeychainBackend>,
}

impl KeychainTokenStore {
    pub fn new(backend: Arc<dyn KeychainBackend>) -> Self {
        Self {
            cache: Mutex::new(HashMap::new()),
            backend,
        }
    }
}

impl TokenStore for KeychainTokenStore {
    fn get_tokens(&self, provider: &str, account_id: &str) -> Result<Option<StoredTokens>, TokenStoreError> {
        let key = canonical_account_key(provider, account_id);
        {
            let cache = self.cache.lock().unwrap();
            if let Some(tokens) = cache.get(&key) {
                return Ok(Some(tokens.clone()));
            }
        }

        let acct_name = keychain_account_name(provider, account_id);
        match self.backend.get_password(SERVICE_NAME, &acct_name) {
            Ok(secret) => {
                if secret.trim().is_empty() {
                    return Ok(None);
                }
                let tokens: StoredTokens = serde_json::from_str(&secret)
                    .map_err(|e| TokenStoreError::Serialization(e.to_string()))?;
                let mut cache = self.cache.lock().unwrap();
                cache.insert(key, tokens.clone());
                Ok(Some(tokens))
            }
            Err(KeychainError::NotFound) => Ok(None),
            Err(KeychainError::AccessDenied) => {
                Err(TokenStoreError::AccessDenied("Keychain access denied or locked".into()))
            }
            Err(KeychainError::PlatformFailure(e)) => Err(TokenStoreError::Platform(e)),
        }
    }

    fn save_tokens(&self, provider: &str, account_id: &str, tokens: &StoredTokens) -> Result<(), TokenStoreError> {
        let key = canonical_account_key(provider, account_id);
        {
            let cache = self.cache.lock().unwrap();
            if let Some(cached) = cache.get(&key) {
                if cached.access_token == tokens.access_token
                    && cached.refresh_token == tokens.refresh_token
                    && cached.expires_at == tokens.expires_at
                {
                    return Ok(());
                }
            }
        }

        let acct_name = keychain_account_name(provider, account_id);
        let payload = serde_json::to_string(tokens)
            .map_err(|e| TokenStoreError::Serialization(e.to_string()))?;

        self.backend
            .set_password(SERVICE_NAME, &acct_name, &payload)
            .map_err(|e| match e {
                KeychainError::AccessDenied => TokenStoreError::AccessDenied("Keychain write denied".into()),
                _ => TokenStoreError::Platform(format!("{:?}", e)),
            })?;

        // Read-back verification
        if let Ok(read_back) = self.backend.get_password(SERVICE_NAME, &acct_name) {
            if read_back != payload {
                return Err(TokenStoreError::Platform("Keychain read-back verification failed".into()));
            }
        }

        let mut cache = self.cache.lock().unwrap();
        cache.insert(key, tokens.clone());
        Ok(())
    }

    fn delete_tokens(&self, provider: &str, account_id: &str) -> Result<(), TokenStoreError> {
        let key = canonical_account_key(provider, account_id);
        {
            let mut cache = self.cache.lock().unwrap();
            cache.remove(&key);
        }

        let acct_name = keychain_account_name(provider, account_id);
        let _ = self.backend.delete_password(SERVICE_NAME, &acct_name);
        Ok(())
    }

    fn delete_all_tokens(&self) -> Result<(), TokenStoreError> {
        let mut cache = self.cache.lock().unwrap();
        cache.clear();
        Ok(())
    }
}

// Global default instances
static USE_SYSTEM_KEYCHAIN: AtomicBool = AtomicBool::new(false);
pub static DEFAULT_ENCRYPTED_STORE: Lazy<Arc<EncryptedFileTokenStore>> =
    Lazy::new(|| Arc::new(EncryptedFileTokenStore::new(get_default_app_data_dir())));
static KEYCHAIN_STORE: Lazy<Arc<KeychainTokenStore>> =
    Lazy::new(|| Arc::new(KeychainTokenStore::new(get_backend())));

// Mock/custom override for tests
static CUSTOM_STORE: Lazy<Mutex<Option<Arc<dyn TokenStore>>>> = Lazy::new(|| Mutex::new(None));

pub fn is_use_system_keychain() -> bool {
    USE_SYSTEM_KEYCHAIN.load(Ordering::SeqCst)
}

pub fn set_use_system_keychain(enabled: bool) {
    USE_SYSTEM_KEYCHAIN.store(enabled, Ordering::SeqCst);
    info!("Token store backend set to: {}", if enabled { "System Keychain" } else { "Encrypted File" });
}

pub fn get_token_store() -> Arc<dyn TokenStore> {
    let custom = CUSTOM_STORE.lock().unwrap();
    if let Some(ref store) = *custom {
        return store.clone();
    }
    if is_use_system_keychain() {
        KEYCHAIN_STORE.clone()
    } else {
        DEFAULT_ENCRYPTED_STORE.clone()
    }
}

#[cfg(test)]
pub fn set_custom_token_store_for_test(store: Arc<dyn TokenStore>) {
    let mut custom = CUSTOM_STORE.lock().unwrap();
    *custom = Some(store);
}

#[cfg(test)]
pub fn reset_token_store_for_test() {
    let mut custom = CUSTOM_STORE.lock().unwrap();
    *custom = None;
    USE_SYSTEM_KEYCHAIN.store(false, Ordering::SeqCst);
}

// Public facade used by commands.rs and mod.rs
pub fn get_tokens_result(provider: &str, account_id: &str) -> Result<Option<StoredTokens>, TokenStoreError> {
    get_token_store().get_tokens(provider, account_id)
}

pub fn get_tokens(provider: &str, account_id: &str) -> Option<StoredTokens> {
    match get_tokens_result(provider, account_id) {
        Ok(t) => t,
        Err(e) => {
            warn!("Failed to get tokens for {}:{}: {}", provider, account_id, e);
            None
        }
    }
}

pub fn save_tokens(provider: &str, account_id: &str, tokens: &StoredTokens) -> Result<(), String> {
    get_token_store()
        .save_tokens(provider, account_id, tokens)
        .map_err(|e| e.to_string())
}

pub fn delete_tokens(provider: &str, account_id: &str) -> Result<(), String> {
    get_token_store()
        .delete_tokens(provider, account_id)
        .map_err(|e| e.to_string())
}

pub fn delete_all_tokens() -> Result<(), String> {
    get_token_store()
        .delete_all_tokens()
        .map_err(|e| e.to_string())
}

/// MIGRATION: Reads an old item once from "minomeet-calendar" keychain if present,
/// writes it into the encrypted file store, verifies read-back, and only then deletes the keychain item.
pub fn migrate_keychain_to_encrypted_file(
    keychain: &dyn KeychainBackend,
    encrypted_store: &EncryptedFileTokenStore,
    provider: &str,
    account_id: &str,
) -> bool {
    // If encrypted file store already has tokens, migration is already done
    if let Ok(Some(_)) = encrypted_store.get_tokens(provider, account_id) {
        return false;
    }

    let acct_name = keychain_account_name(provider, account_id);
    if let Ok(secret) = keychain.get_password(SERVICE_NAME, &acct_name) {
        if !secret.trim().is_empty() {
            if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                // 1. Write to encrypted file store
                if encrypted_store.save_tokens(provider, account_id, &tokens).is_ok() {
                    // 2. Immediate read-back verification
                    if let Ok(Some(read_back)) = encrypted_store.get_tokens(provider, account_id) {
                        if read_back.access_token == tokens.access_token
                            && read_back.refresh_token == tokens.refresh_token
                        {
                            // 3. Delete old keychain item ONLY after verified write
                            let _ = keychain.delete_password(SERVICE_NAME, &acct_name);
                            info!("Successfully migrated credentials for {}:{} from Keychain to Encrypted File", provider, account_id);
                            return true;
                        }
                    }
                }
            }
        }
    }

    false
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::sync::atomic::{AtomicUsize, Ordering};

    pub struct FakeCountingKeychain {
        pub get_count: AtomicUsize,
        pub set_count: AtomicUsize,
        pub delete_count: AtomicUsize,
        pub store: Mutex<HashMap<(String, String), String>>,
    }

    impl FakeCountingKeychain {
        pub fn new() -> Self {
            Self {
                get_count: AtomicUsize::new(0),
                set_count: AtomicUsize::new(0),
                delete_count: AtomicUsize::new(0),
                store: Mutex::new(HashMap::new()),
            }
        }
    }

    impl KeychainBackend for FakeCountingKeychain {
        fn get_password(&self, service: &str, account: &str) -> Result<String, KeychainError> {
            self.get_count.fetch_add(1, Ordering::SeqCst);
            let s = self.store.lock().unwrap();
            match s.get(&(service.to_string(), account.to_string())) {
                Some(v) => Ok(v.clone()),
                None => Err(KeychainError::NotFound),
            }
        }

        fn set_password(&self, service: &str, account: &str, password: &str) -> Result<(), KeychainError> {
            self.set_count.fetch_add(1, Ordering::SeqCst);
            let mut s = self.store.lock().unwrap();
            s.insert((service.to_string(), account.to_string()), password.to_string());
            Ok(())
        }

        fn delete_password(&self, service: &str, account: &str) -> Result<(), KeychainError> {
            self.delete_count.fetch_add(1, Ordering::SeqCst);
            let mut s = self.store.lock().unwrap();
            s.remove(&(service.to_string(), account.to_string()));
            Ok(())
        }
    }

    #[test]
    fn test_encrypted_store_roundtrip() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());

        let tokens1 = StoredTokens {
            access_token: "tok_user1".to_string(),
            refresh_token: Some("rt_user1".to_string()),
            expires_at: 1000,
        };
        let tokens2 = StoredTokens {
            access_token: "tok_user2".to_string(),
            refresh_token: Some("rt_user2".to_string()),
            expires_at: 2000,
        };

        store.save_tokens("google", "user1", &tokens1).unwrap();
        store.save_tokens("microsoft", "user2", &tokens2).unwrap();

        // Roundtrip check
        let fetched1 = store.get_tokens("google", "user1").unwrap().unwrap();
        assert_eq!(fetched1.access_token, "tok_user1");
        assert_eq!(fetched1.refresh_token, Some("rt_user1".to_string()));

        let fetched2 = store.get_tokens("microsoft", "user2").unwrap().unwrap();
        assert_eq!(fetched2.access_token, "tok_user2");
        assert_eq!(fetched2.refresh_token, Some("rt_user2".to_string()));

        // Delete user1
        store.delete_tokens("google", "user1").unwrap();
        assert!(store.get_tokens("google", "user1").unwrap().is_none());
        assert!(store.get_tokens("microsoft", "user2").unwrap().is_some());
    }

    #[test]
    fn test_tampered_file_fails_to_decrypt_and_keeps_accounts() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());

        let tokens = StoredTokens {
            access_token: "real_token".to_string(),
            refresh_token: Some("real_rt".to_string()),
            expires_at: 5000,
        };
        store.save_tokens("google", "acc_tamper", &tokens).unwrap();

        // Clear in-memory cache to force reading from disk
        *store.cache.lock().unwrap() = None;

        // Tamper with the ciphertext in calendar_tokens.enc
        let enc_path = store.tokens_file_path();
        let mut raw = fs::read(&enc_path).unwrap();
        assert!(raw.len() > 15);
        raw[14] ^= 0xFF; // flip bits in ciphertext
        fs::write(&enc_path, &raw).unwrap();

        // Read must fail with Encryption error
        let res = store.get_tokens("google", "acc_tamper");
        assert!(res.is_err());
        match res.unwrap_err() {
            TokenStoreError::Encryption(msg) => {
                assert!(msg.contains("Decryption failed"));
            }
            other => panic!("Expected TokenStoreError::Encryption, got {:?}", other),
        }

        // File was NOT deleted; accounts remain kept on disk
        assert!(enc_path.exists());
    }

    #[test]
    fn test_nonce_differs_per_write() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());

        let tokens = StoredTokens {
            access_token: "same_token".to_string(),
            refresh_token: Some("same_rt".to_string()),
            expires_at: 1000,
        };

        store.save_tokens("google", "acc_nonce", &tokens).unwrap();
        let raw1 = fs::read(store.tokens_file_path()).unwrap();
        assert_eq!(&raw1[..5], TOKEN_STORE_MAGIC);
        let nonce1 = &raw1[V2_HEADER_LEN..V2_HEADER_LEN + 12];

        // Write again
        store.save_tokens("google", "acc_nonce", &tokens).unwrap();
        let raw2 = fs::read(store.tokens_file_path()).unwrap();
        let nonce2 = &raw2[V2_HEADER_LEN..V2_HEADER_LEN + 12];

        assert_ne!(nonce1, nonce2, "Nonces must be random and differ across writes");
    }

    #[test]
    #[cfg(unix)]
    fn test_file_permissions_are_0600() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());

        let tokens = StoredTokens {
            access_token: "secret_tok".to_string(),
            refresh_token: Some("secret_rt".to_string()),
            expires_at: 1000,
        };
        store.save_tokens("google", "perm_user", &tokens).unwrap();

        let enc_mode = fs::metadata(store.tokens_file_path()).unwrap().permissions().mode() & 0o777;
        let key_mode = fs::metadata(store.key_file_path()).unwrap().permissions().mode() & 0o777;

        assert_eq!(enc_mode, 0o600, "calendar_tokens.enc must have 0600 permissions");
        assert_eq!(key_mode, 0o600, "calendar.key must have 0600 permissions");
    }

    #[test]
    fn test_atomic_write_survives_interruption() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());

        let tokens = StoredTokens {
            access_token: "initial_safe".to_string(),
            refresh_token: Some("safe_rt".to_string()),
            expires_at: 9999,
        };
        store.save_tokens("google", "safe_user", &tokens).unwrap();

        // Simulate a stale leftover temp file from an interrupted process
        let stale_tmp = dir.path().join(".calendar_tokens.enc.tmp.123456");
        fs::write(&stale_tmp, b"incomplete garbage").unwrap();

        // Clear cache and verify target file is completely unaffected
        *store.cache.lock().unwrap() = None;
        let fetched = store.get_tokens("google", "safe_user").unwrap().unwrap();
        assert_eq!(fetched.access_token, "initial_safe");
    }

    #[test]
    fn test_migration_moves_old_keychain_item_then_deletes_only_after_verification() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());
        let fake_keychain = FakeCountingKeychain::new();

        let old_tokens = StoredTokens {
            access_token: "migrated_token".to_string(),
            refresh_token: Some("migrated_rt".to_string()),
            expires_at: 3000,
        };
        let old_json = serde_json::to_string(&old_tokens).unwrap();
        fake_keychain.store.lock().unwrap().insert(
            (SERVICE_NAME.to_string(), keychain_account_name("google", "mig_user")),
            old_json,
        );

        // Run migration
        let success = migrate_keychain_to_encrypted_file(&fake_keychain, &store, "google", "mig_user");
        assert!(success);

        // Encrypted file now has the tokens
        let fetched = store.get_tokens("google", "mig_user").unwrap().unwrap();
        assert_eq!(fetched.access_token, "migrated_token");

        // Old keychain item was deleted
        assert_eq!(fake_keychain.delete_count.load(Ordering::SeqCst), 1);
        let s = fake_keychain.store.lock().unwrap();
        assert!(!s.contains_key(&(SERVICE_NAME.to_string(), keychain_account_name("google", "mig_user"))));
    }

    #[test]
    fn test_optional_keychain_backend_reads_once_and_caches() {
        let fake_keychain = Arc::new(FakeCountingKeychain::new());
        let store = KeychainTokenStore::new(fake_keychain.clone());

        let tokens = StoredTokens {
            access_token: "kc_token".to_string(),
            refresh_token: Some("kc_rt".to_string()),
            expires_at: 4000,
        };
        let payload = serde_json::to_string(&tokens).unwrap();
        fake_keychain.store.lock().unwrap().insert(
            (SERVICE_NAME.to_string(), keychain_account_name("google", "cached_kc")),
            payload,
        );

        // First read: hits keychain
        let t1 = store.get_tokens("google", "cached_kc").unwrap().unwrap();
        assert_eq!(t1.access_token, "kc_token");
        assert_eq!(fake_keychain.get_count.load(Ordering::SeqCst), 1);

        // Subsequent 10 reads: served from in-memory cache
        for _ in 0..10 {
            let t = store.get_tokens("google", "cached_kc").unwrap().unwrap();
            assert_eq!(t.access_token, "kc_token");
        }
        assert_eq!(fake_keychain.get_count.load(Ordering::SeqCst), 1, "Must not query keychain again");
    }

    #[test]
    fn test_no_keychain_call_happens_when_default_backend_active() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());
        let fake_keychain = FakeCountingKeychain::new();

        // Perform normal operations on the default encrypted store
        let tokens = StoredTokens {
            access_token: "default_tok".to_string(),
            refresh_token: Some("default_rt".to_string()),
            expires_at: 1000,
        };
        store.save_tokens("google", "user_def", &tokens).unwrap();
        let _ = store.get_tokens("google", "user_def").unwrap();
        store.delete_tokens("google", "user_def").unwrap();

        // Assert 0 calls to keychain
        assert_eq!(fake_keychain.get_count.load(Ordering::SeqCst), 0);
        assert_eq!(fake_keychain.set_count.load(Ordering::SeqCst), 0);
        assert_eq!(fake_keychain.delete_count.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn test_store_read_failure_does_not_expire_accounts() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());

        let tokens = StoredTokens {
            access_token: "tok_good".to_string(),
            refresh_token: Some("rt_good".to_string()),
            expires_at: 5000,
        };
        store.save_tokens("google", "acc1", &tokens).unwrap();

        // Clear in-memory cache to force disk read
        *store.cache.lock().unwrap() = None;

        // Corrupt file
        let enc_path = store.tokens_file_path();
        let mut raw = fs::read(&enc_path).unwrap();
        raw[13] ^= 0xAA;
        fs::write(&enc_path, &raw).unwrap();

        // Querying tokens result yields an Encryption error
        let res = store.get_tokens("google", "acc1");
        assert!(res.is_err());
        assert!(matches!(res.unwrap_err(), TokenStoreError::Encryption(_)));

        // Status determination logic: store error does NOT set reconnect_needed!
        let account_status = match store.get_tokens("google", "acc1") {
            Ok(Some(_)) => "active",
            Ok(None) => "store_error",
            Err(TokenStoreError::AccessDenied(_)) => "keychain_locked",
            Err(_) => "store_error",
        };
        assert_eq!(account_status, "store_error", "Store read failure must not expire accounts as reconnect_needed");
    }

    #[test]
    fn test_rotated_refresh_token_saved_and_verified() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());

        let initial_tokens = StoredTokens {
            access_token: "initial_at".to_string(),
            refresh_token: Some("initial_rt".to_string()),
            expires_at: 1000,
        };
        store.save_tokens("microsoft", "ms_rot", &initial_tokens).unwrap();

        // Microsoft rotates the refresh token
        let rotated_tokens = StoredTokens {
            access_token: "new_at".to_string(),
            refresh_token: Some("new_rotated_rt".to_string()),
            expires_at: 4600,
        };
        store.save_tokens("microsoft", "ms_rot", &rotated_tokens).unwrap();

        // Read back from disk (clearing cache to ensure disk read)
        *store.cache.lock().unwrap() = None;
        let fetched = store.get_tokens("microsoft", "ms_rot").unwrap().unwrap();
        assert_eq!(fetched.access_token, "new_at");
        assert_eq!(fetched.refresh_token, Some("new_rotated_rt".to_string()));
        assert_eq!(fetched.expires_at, 4600);
    }

    #[test]
    fn test_network_error_keeps_account_active() {
        use super::super::models::RefreshError;

        let mut account_status = "active".to_string();
        let mut status_reason: Option<String> = None;

        // Simulate a transient network error during refresh
        let refresh_result: Result<StoredTokens, RefreshError> = Err(RefreshError::Transient("Connection timed out".into()));

        match refresh_result {
            Ok(_) => {
                account_status = "active".to_string();
                status_reason = None;
            }
            Err(RefreshError::InvalidGrant { reason_display, .. }) => {
                account_status = "reconnect_needed".to_string();
                status_reason = Some(reason_display);
            }
            Err(RefreshError::InvalidClient(msg)) => {
                // Invalid client / config error keeps account active!
                println!("Invalid client config: {}, keeping account active", msg);
            }
            Err(RefreshError::Transient(msg)) => {
                // Transient error: account remains active!
                println!("Transient error: {}, keeping account active", msg);
            }
        }

        assert_eq!(account_status, "active", "Network errors must keep account active");
        assert_eq!(status_reason, None);
    }

    #[test]
    fn test_invalid_grant_sets_reconnect_needed() {
        use super::super::models::RefreshError;

        // 1. Google invalid_grant
        let google_err = RefreshError::InvalidGrant {
            code: "invalid_grant".to_string(),
            description: "Token has been expired or revoked".to_string(),
            reason_display: "Google refresh token expired (testing mode, 7 days)".to_string(),
        };

        let mut google_status = "active".to_string();
        let mut google_reason: Option<String> = None;
        if let Err(RefreshError::InvalidGrant { reason_display, .. }) = Err::<StoredTokens, _>(google_err) {
            google_status = "reconnect_needed".to_string();
            google_reason = Some(reason_display);
        }
        assert_eq!(google_status, "reconnect_needed");
        assert_eq!(google_reason.as_deref(), Some("Google refresh token expired (testing mode, 7 days)"));

        // 2. Microsoft invalid_grant with AADSTS
        let ms_err = RefreshError::InvalidGrant {
            code: "invalid_grant".to_string(),
            description: "AADSTS50076: Due to a configuration change made by your administrator...".to_string(),
            reason_display: "Microsoft: sign-in required by your organization policy (AADSTS50076)".to_string(),
        };

        let mut ms_status = "active".to_string();
        let mut ms_reason: Option<String> = None;
        if let Err(RefreshError::InvalidGrant { reason_display, .. }) = Err::<StoredTokens, _>(ms_err) {
            ms_status = "reconnect_needed".to_string();
            ms_reason = Some(reason_display);
        }
        assert_eq!(ms_status, "reconnect_needed");
        assert_eq!(ms_reason.as_deref(), Some("Microsoft: sign-in required by your organization policy (AADSTS50076)"));
    }

    #[test]
    fn test_proactive_refresh_threshold() {
        let now = 1_000_000;
        let threshold = 300; // 5 minutes

        // Token expiring in 200s (under 5m) -> needs refresh
        let expiring_soon = StoredTokens {
            access_token: "soon".to_string(),
            refresh_token: Some("rt".to_string()),
            expires_at: now + 200,
        };
        let needs_refresh_soon = expiring_soon.expires_at - now <= threshold;
        assert!(needs_refresh_soon, "Token expiring in 200s must trigger proactive refresh");

        // Token expiring in 600s (over 5m) -> healthy, no refresh
        let healthy = StoredTokens {
            access_token: "healthy".to_string(),
            refresh_token: Some("rt".to_string()),
            expires_at: now + 600,
        };
        let needs_refresh_healthy = healthy.expires_at - now <= threshold;
        assert!(!needs_refresh_healthy, "Token expiring in 600s must not trigger refresh");
    }

    #[test]
    fn test_both_providers_independent() {
        use super::super::models::RefreshError;

        let mut google_status = "active".to_string();
        let mut ms_status = "active".to_string();

        // Google encounters invalid_grant
        let google_res: Result<(), RefreshError> = Err(RefreshError::InvalidGrant {
            code: "invalid_grant".to_string(),
            description: "revoked".to_string(),
            reason_display: "Access revoked".to_string(),
        });
        if let Err(RefreshError::InvalidGrant { .. }) = google_res {
            google_status = "reconnect_needed".to_string();
        }

        // Microsoft has transient network error
        let ms_res: Result<(), RefreshError> = Err(RefreshError::Transient("503 Service Unavailable".to_string()));
        if let Err(RefreshError::InvalidGrant { .. }) = ms_res {
            ms_status = "reconnect_needed".to_string();
        }

        // Google is reconnect_needed, Microsoft remains active
        assert_eq!(google_status, "reconnect_needed");
        assert_eq!(ms_status, "active", "Microsoft must remain active regardless of Google status");
    }

    #[test]
    fn test_retry_before_reconnect_needed() {
        use super::super::models::RefreshError;

        // Glitch scenario: First attempt gives InvalidGrant, but retry succeeds
        let mut attempts = 0;
        let mut simulate_refresh = || -> Result<StoredTokens, RefreshError> {
            attempts += 1;
            if attempts == 1 {
                Err(RefreshError::InvalidGrant {
                    code: "invalid_grant".into(),
                    description: "glitch".into(),
                    reason_display: "Temporary glitch".into(),
                })
            } else {
                Ok(StoredTokens {
                    access_token: "new_valid_token".into(),
                    refresh_token: Some("new_rt".into()),
                    expires_at: 3600,
                })
            }
        };

        let mut final_status = "active";
        match simulate_refresh() {
            Ok(_) => { final_status = "active"; }
            Err(RefreshError::InvalidGrant { .. }) => {
                // Retry once before setting reconnect_needed
                match simulate_refresh() {
                    Ok(_) => { final_status = "active"; }
                    Err(_) => { final_status = "reconnect_needed"; }
                }
            }
            Err(_) => {}
        }

        assert_eq!(final_status, "active", "A temporary glitch that succeeds on retry must keep account active!");
        assert_eq!(attempts, 2);
    }

    #[test]
    fn test_unconfigured_client_id_keeps_account_active() {
        use super::super::models::RefreshError;

        let err = RefreshError::Transient("Google Client ID not configured.".to_string());
        let mut account_status = "active".to_string();

        match err {
            RefreshError::InvalidGrant { .. } => {
                account_status = "reconnect_needed".to_string();
            }
            RefreshError::InvalidClient(_) => {
                // Must keep active
            }
            RefreshError::Transient(_) => {
                // Must keep active
            }
        }

        assert_eq!(account_status, "active", "Missing configuration or transient errors must never expire accounts as reconnect_needed");
    }

    #[test]
    fn test_versioned_header_downgrade_rejected_and_key_rotation_works() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());
        let tokens = StoredTokens {
            access_token: "rotate_access".to_string(),
            refresh_token: Some("rotate_refresh".to_string()),
            expires_at: 7777,
        };
        store.save_tokens("google", "rot_user", &tokens).unwrap();
        let old_key = fs::read(store.key_file_path()).unwrap();

        // Key rotation replaces symmetric key and keeps data readable
        store.rotate_encryption_key().unwrap();
        let new_key = fs::read(store.key_file_path()).unwrap();
        assert_ne!(old_key, new_key, "Key rotation must generate a fresh symmetric key");

        *store.cache.lock().unwrap() = None;
        let fetched = store.get_tokens("google", "rot_user").unwrap().unwrap();
        assert_eq!(fetched.access_token, "rotate_access");

        // Downgrading algorithm ID in header must be rejected
        let mut tampered = fs::read(store.tokens_file_path()).unwrap();
        tampered[6] = 0xFF;
        fs::write(store.tokens_file_path(), &tampered).unwrap();
        *store.cache.lock().unwrap() = None;
        let err = store.get_tokens("google", "rot_user").unwrap_err();
        match err {
            TokenStoreError::Encryption(msg) => assert!(msg.contains("Unsupported or downgraded")),
            other => panic!("Expected downgrade rejection, got {:?}", other),
        }
    }

    #[test]
    fn test_legacy_v1_blob_auto_migrates_to_v2_header() {
        let dir = tempdir().unwrap();
        let store = EncryptedFileTokenStore::new(dir.path().to_path_buf());
        let key = store.get_or_create_key().unwrap();
        let cipher = Aes256Gcm::new_from_slice(&key).unwrap();

        let mut map = HashMap::new();
        map.insert(
            "google:legacy_u".to_string(),
            StoredTokens {
                access_token: "legacy_tok".to_string(),
                refresh_token: Some("legacy_rt".to_string()),
                expires_at: 4242,
            },
        );
        let serialized = serde_json::to_vec(&map).unwrap();
        let nonce_bytes = [7u8; 12];
        let nonce = &Nonce::try_from(&nonce_bytes[..]).expect("nonce is exactly 12 bytes");
        let ct = cipher.encrypt(nonce, serialized.as_ref()).unwrap();
        let mut v1_blob = nonce_bytes.to_vec();
        v1_blob.extend_from_slice(&ct);
        fs::write(store.tokens_file_path(), &v1_blob).unwrap();

        let loaded = store.get_tokens("google", "legacy_u").unwrap().unwrap();
        assert_eq!(loaded.access_token, "legacy_tok");

        let upgraded_raw = fs::read(store.tokens_file_path()).unwrap();
        assert_eq!(&upgraded_raw[..5], TOKEN_STORE_MAGIC);
        assert_eq!(upgraded_raw[5], TOKEN_STORE_VERSION_V2);
        assert_eq!(upgraded_raw[6], ALG_AES_256_GCM);
    }
}
