// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use log::{debug, info, warn};
use rand::rngs::OsRng;
use rand::RngCore;
use zeroize::Zeroize;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use once_cell::sync::Lazy;

use super::models::StoredTokens;

pub const SERVICE_NAME: &str = "minomeet-calendar";

/// Canonical account key in OS Keychain
pub fn keychain_account_name(provider: &str, account_id: &str) -> String {
    format!("minomeet.calendar.{}.{}", provider.to_lowercase(), account_id)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeychainStatus {
    Available,
    LockedOrDenied,
    NotFound,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeychainError {
    NotFound,
    AccessDenied,
    PlatformFailure(String),
}

pub trait KeychainBackend: Send + Sync {
    fn get_password(&self, service: &str, account: &str) -> Result<String, KeychainError>;
    fn set_password(&self, service: &str, account: &str, password: &str) -> Result<(), KeychainError>;
    fn delete_password(&self, service: &str, account: &str) -> Result<(), KeychainError>;
}

pub struct OsKeychainBackend;

impl KeychainBackend for OsKeychainBackend {
    fn get_password(&self, service: &str, account: &str) -> Result<String, KeychainError> {
        let entry = keyring::Entry::new(service, account)
            .map_err(|e| KeychainError::PlatformFailure(e.to_string()))?;
        match entry.get_password() {
            Ok(pass) => Ok(pass),
            Err(keyring::Error::NoEntry) => Err(KeychainError::NotFound),
            Err(keyring::Error::PlatformFailure(e)) => {
                let err_str = e.to_string();
                if err_str.contains("denied")
                    || err_str.contains("auth")
                    || err_str.contains("user canceled")
                    || err_str.contains("-128")
                    || err_str.contains("-25293")
                {
                    Err(KeychainError::AccessDenied)
                } else {
                    Err(KeychainError::PlatformFailure(err_str))
                }
            }
            Err(e) => Err(KeychainError::PlatformFailure(e.to_string())),
        }
    }

    fn set_password(&self, service: &str, account: &str, password: &str) -> Result<(), KeychainError> {
        let entry = keyring::Entry::new(service, account)
            .map_err(|e| KeychainError::PlatformFailure(e.to_string()))?;
        entry.set_password(password)
            .map_err(|e| KeychainError::PlatformFailure(e.to_string()))
    }

    fn delete_password(&self, service: &str, account: &str) -> Result<(), KeychainError> {
        let entry = keyring::Entry::new(service, account)
            .map_err(|e| KeychainError::PlatformFailure(e.to_string()))?;
        let _ = entry.delete_credential();
        Ok(())
    }
}

// Global backend holder (defaults to OsKeychainBackend, can be swapped for tests)
static ACTIVE_BACKEND: Lazy<Mutex<Option<Arc<dyn KeychainBackend>>>> =
    Lazy::new(|| Mutex::new(None));

// Global in-memory cache for loaded tokens to prevent repetitive keychain reads
static TOKEN_CACHE: Lazy<Mutex<HashMap<String, StoredTokens>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

// Global keychain status map
static KEYCHAIN_STATUS: Lazy<Mutex<HashMap<String, KeychainStatus>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

pub fn get_backend() -> Arc<dyn KeychainBackend> {
    let guard = ACTIVE_BACKEND.lock().unwrap();
    if let Some(ref b) = *guard {
        return b.clone();
    }
    Arc::new(OsKeychainBackend)
}

#[cfg(test)]
pub fn set_keychain_backend_for_test(backend: Arc<dyn KeychainBackend>) {
    let mut guard = ACTIVE_BACKEND.lock().unwrap();
    *guard = Some(backend);
}

#[cfg(test)]
pub fn reset_keychain_backend_for_test() {
    let mut guard = ACTIVE_BACKEND.lock().unwrap();
    *guard = None;
    TOKEN_CACHE.lock().unwrap().clear();
    KEYCHAIN_STATUS.lock().unwrap().clear();
}

fn get_app_data_dir() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("ai.minomeet.desktop");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn get_or_create_master_key() -> Result<[u8; 32], String> {
    let key_path = get_app_data_dir().join("calendar_tokens.key");
    if key_path.exists() {
        if let Ok(bytes) = fs::read(&key_path) {
            if bytes.len() == 32 {
                let mut key = [0u8; 32];
                key.copy_from_slice(&bytes);
                return Ok(key);
            }
        }
    }

    let mut key = [0u8; 32];
    OsRng.fill_bytes(&mut key);

    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true).mode(0o600);
        use std::io::Write;
        if let Ok(mut f) = opts.open(&key_path) {
            let _ = f.write_all(&key);
        }
    }

    #[cfg(not(unix))]
    {
        let _ = fs::write(&key_path, &key);
    }

    Ok(key)
}

fn save_to_encrypted_file_fallback(account: &str, payload: &str) -> Result<(), String> {
    let mut key = get_or_create_master_key()?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    key.zeroize();

    let enc_path = get_app_data_dir().join("calendar_tokens.enc");
    let mut map: HashMap<String, String> = HashMap::new();

    if enc_path.exists() {
        if let Ok(encrypted_blob) = fs::read(&enc_path) {
            if encrypted_blob.len() > 12 {
                let nonce = &Nonce::try_from(&encrypted_blob[..12])
                    .expect("nonce slice is exactly 12 bytes");
                if let Ok(mut plaintext) = cipher.decrypt(nonce, &encrypted_blob[12..]) {
                    if let Ok(existing_map) = serde_json::from_slice::<HashMap<String, String>>(&plaintext) {
                        map = existing_map;
                    }
                    plaintext.zeroize();
                }
            }
        }
    }

    map.insert(account.to_string(), payload.to_string());
    let mut serialized = serde_json::to_vec(&map).map_err(|e| e.to_string())?;

    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = &Nonce::try_from(&nonce_bytes[..]).map_err(|e| e.to_string())?;

    let ciphertext = cipher.encrypt(nonce, serialized.as_ref()).map_err(|e| e.to_string())?;
    serialized.zeroize();
    let mut final_blob = Vec::with_capacity(12 + ciphertext.len());
    final_blob.extend_from_slice(&nonce_bytes);
    final_blob.extend_from_slice(&ciphertext);

    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        use std::io::Write;
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true).mode(0o600);
        if let Ok(mut f) = opts.open(&enc_path) {
            let _ = f.write_all(&final_blob);
            return Ok(());
        }
    }

    #[cfg(not(unix))]
    {
        fs::write(&enc_path, &final_blob).map_err(|e| e.to_string())?;
    }

    Ok(())
}

fn get_from_encrypted_file_fallback(account: &str) -> Option<String> {
    let mut key = get_or_create_master_key().ok()?;
    let cipher = Aes256Gcm::new_from_slice(&key).ok()?;
    key.zeroize();
    let enc_path = get_app_data_dir().join("calendar_tokens.enc");
    if !enc_path.exists() {
        return None;
    }

    let encrypted_blob = fs::read(&enc_path).ok()?;
    if encrypted_blob.len() <= 12 {
        return None;
    }

    let nonce = &Nonce::try_from(&encrypted_blob[..12]).ok()?;
    let mut plaintext = cipher.decrypt(nonce, &encrypted_blob[12..]).ok()?;
    let map: HashMap<String, String> = serde_json::from_slice(&plaintext).ok()?;
    plaintext.zeroize();
    map.get(account).cloned()
}

fn delete_from_encrypted_file_fallback(account: &str) -> Result<(), String> {
    let mut key = match get_or_create_master_key() {
        Ok(k) => k,
        Err(_) => return Ok(()),
    };
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    key.zeroize();
    let enc_path = get_app_data_dir().join("calendar_tokens.enc");
    if !enc_path.exists() {
        return Ok(());
    }

    let encrypted_blob = match fs::read(&enc_path) {
        Ok(b) => b,
        Err(_) => return Ok(()),
    };
    if encrypted_blob.len() <= 12 {
        return Ok(());
    }

    let nonce = &Nonce::try_from(&encrypted_blob[..12])
        .map_err(|e| e.to_string())?;
    let mut plaintext = match cipher.decrypt(nonce, &encrypted_blob[12..]) {
        Ok(p) => p,
        Err(_) => return Ok(()),
    };
    let mut map: HashMap<String, String> = serde_json::from_slice(&plaintext).unwrap_or_default();
    plaintext.zeroize();
    map.remove(account);

    let mut serialized = serde_json::to_vec(&map).map_err(|e| e.to_string())?;
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = &Nonce::try_from(&nonce_bytes[..]).map_err(|e| e.to_string())?;
    let ciphertext = cipher.encrypt(nonce, serialized.as_ref()).map_err(|e| e.to_string())?;
    serialized.zeroize();

    let mut final_blob = Vec::with_capacity(12 + ciphertext.len());
    final_blob.extend_from_slice(&nonce_bytes);
    final_blob.extend_from_slice(&ciphertext);

    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        use std::io::Write;
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true).mode(0o600);
        if let Ok(mut f) = opts.open(&enc_path) {
            let _ = f.write_all(&final_blob);
        }
    }
    #[cfg(not(unix))]
    {
        let _ = fs::write(&enc_path, &final_blob);
    }
    Ok(())
}

/// Checks if an item exists under legacy services or old key conventions.
/// Migrates to the canonical service/key, verifies read-back, and only deletes
/// the legacy entry once the new write is verified.
pub fn migrate_legacy_keychain_items_if_needed(provider: &str, account_id: &str) {
    let canonical_key = keychain_account_name(provider, account_id);
    let backend = get_backend();

    // If canonical item already exists, no migration needed
    if let Ok(existing) = backend.get_password(SERVICE_NAME, &canonical_key) {
        if !existing.trim().is_empty() {
            return;
        }
    }

    let legacy_services = ["minomeet", "minomeet_calendar", "minomeet-ai"];
    let legacy_accounts = [
        format!("{}_{}", provider, account_id),
        format!("calendar_{}_{}", provider, account_id),
        format!("minomeet_{}_{}", provider, account_id),
        format!("minomeet.calendar.{}", account_id),
    ];

    for srv in &legacy_services {
        for old_acc in &legacy_accounts {
            if let Ok(secret) = backend.get_password(srv, old_acc) {
                if !secret.trim().is_empty() {
                    // Found legacy item. Try to save under new canonical name
                    if let Ok(()) = backend.set_password(SERVICE_NAME, &canonical_key, &secret) {
                        // Verify write-back
                        if let Ok(read_back) = backend.get_password(SERVICE_NAME, &canonical_key) {
                            if read_back == secret {
                                info!("Migrated legacy keychain item from {}/{} to {}/{}", srv, old_acc, SERVICE_NAME, canonical_key);
                                // Delete old item only after verified new write
                                let _ = backend.delete_password(srv, old_acc);
                                return;
                            }
                        }
                    }
                }
            }
        }
    }
}

/// Reads the keychain ONCE per account, caches the result in memory (behind a mutex),
/// and marks the keychain status (Available vs LockedOrDenied).
pub fn load_account_tokens_once(provider: &str, account_id: &str) -> Option<StoredTokens> {
    let account_key = keychain_account_name(provider, account_id);

    // 1. Check in-memory cache first
    {
        let cache = TOKEN_CACHE.lock().unwrap();
        if let Some(tokens) = cache.get(&account_key) {
            return Some(tokens.clone());
        }
    }

    let backend = get_backend();

    // 2. Try reading from canonical OS Keychain item
    match backend.get_password(SERVICE_NAME, &account_key) {
        Ok(secret) => {
            if !secret.trim().is_empty() {
                if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                    let mut cache = TOKEN_CACHE.lock().unwrap();
                    cache.insert(account_key.clone(), tokens.clone());
                    let mut status = KEYCHAIN_STATUS.lock().unwrap();
                    status.insert(account_key, KeychainStatus::Available);
                    debug!("Loaded and cached calendar tokens from OS Keychain for {}", provider);
                    return Some(tokens);
                }
            }
        }
        Err(KeychainError::NotFound) => {
            // 3. Not found under canonical name: check if legacy items need migration
            migrate_legacy_keychain_items_if_needed(provider, account_id);

            // If migration wrote to canonical name, it may now exist
            if let Ok(secret) = backend.get_password(SERVICE_NAME, &account_key) {
                if !secret.trim().is_empty() {
                    if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                        let mut cache = TOKEN_CACHE.lock().unwrap();
                        cache.insert(account_key.clone(), tokens.clone());
                        let mut status = KEYCHAIN_STATUS.lock().unwrap();
                        status.insert(account_key, KeychainStatus::Available);
                        return Some(tokens);
                    }
                }
            }

            // Check encrypted fallback file
            if let Some(secret) = get_from_encrypted_file_fallback(&account_key) {
                if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                    let mut cache = TOKEN_CACHE.lock().unwrap();
                    cache.insert(account_key.clone(), tokens.clone());
                    let mut status = KEYCHAIN_STATUS.lock().unwrap();
                    status.insert(account_key, KeychainStatus::Available);
                    return Some(tokens);
                }
            }
            let mut status = KEYCHAIN_STATUS.lock().unwrap();
            status.insert(account_key, KeychainStatus::NotFound);
            return None;
        }
        Err(KeychainError::AccessDenied) => {
            warn!("Keychain access was denied or locked for {}", account_key);
            let mut status = KEYCHAIN_STATUS.lock().unwrap();
            status.insert(account_key.clone(), KeychainStatus::LockedOrDenied);

            // Attempt fallback file if user clicked deny but encrypted file exists
            if let Some(secret) = get_from_encrypted_file_fallback(&account_key) {
                if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                    let mut cache = TOKEN_CACHE.lock().unwrap();
                    cache.insert(account_key, tokens.clone());
                    return Some(tokens);
                }
            }
            return None;
        }
        Err(KeychainError::PlatformFailure(err)) => {
            warn!("Keychain platform error for {}: {}", account_key, err);
            if let Some(secret) = get_from_encrypted_file_fallback(&account_key) {
                if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                    let mut cache = TOKEN_CACHE.lock().unwrap();
                    cache.insert(account_key.clone(), tokens.clone());
                    let mut status = KEYCHAIN_STATUS.lock().unwrap();
                    status.insert(account_key, KeychainStatus::Available);
                    return Some(tokens);
                }
            }
            let mut status = KEYCHAIN_STATUS.lock().unwrap();
            status.insert(account_key, KeychainStatus::LockedOrDenied);
            return None;
        }
    }

    None
}

/// Retrieves tokens. Uses in-memory cache if loaded; otherwise loads once and caches.
/// Ensures NO keychain read happens on repeated API calls!
pub fn get_tokens(provider: &str, account_id: &str) -> Option<StoredTokens> {
    let account_key = keychain_account_name(provider, account_id);
    {
        let cache = TOKEN_CACHE.lock().unwrap();
        if let Some(tokens) = cache.get(&account_key) {
            return Some(tokens.clone());
        }
    }

    load_account_tokens_once(provider, account_id)
}

/// Stores all tokens of one account as ONE single JSON blob in OS Keychain
/// and updates the in-memory cache.
pub fn save_tokens(provider: &str, account_id: &str, tokens: &StoredTokens) -> Result<(), String> {
    let account_key = keychain_account_name(provider, account_id);

    // Skip redundant writes if cached tokens are identical
    {
        let cache = TOKEN_CACHE.lock().unwrap();
        if let Some(cached) = cache.get(&account_key) {
            if cached.access_token == tokens.access_token
                && cached.refresh_token == tokens.refresh_token
                && cached.expires_at == tokens.expires_at
            {
                return Ok(());
            }
        }
    }

    let payload = serde_json::to_string(tokens).map_err(|e| format!("Serialization error: {}", e))?;
    let backend = get_backend();

    let mut keychain_success = false;
    if let Ok(()) = backend.set_password(SERVICE_NAME, &account_key, &payload) {
        if let Ok(read_back) = backend.get_password(SERVICE_NAME, &account_key) {
            if read_back == payload {
                keychain_success = true;
                debug!("Keyring write-and-read-back verified for {}", account_key);
            }
        }
    }

    // Always update in-memory cache
    {
        let mut cache = TOKEN_CACHE.lock().unwrap();
        cache.insert(account_key.clone(), tokens.clone());
        let mut status = KEYCHAIN_STATUS.lock().unwrap();
        status.insert(account_key.clone(), KeychainStatus::Available);
    }

    if keychain_success {
        let _ = delete_from_encrypted_file_fallback(&account_key);
        info!("Securely saved calendar credentials in OS Keychain for {}", account_key);
        Ok(())
    } else {
        info!("Falling back to AES-256-GCM encrypted storage for {}", account_key);
        save_to_encrypted_file_fallback(&account_key, &payload)
    }
}

/// Deletes tokens from memory cache, OS Keychain, and encrypted fallback file
pub fn delete_tokens(provider: &str, account_id: &str) -> Result<(), String> {
    let account_key = keychain_account_name(provider, account_id);

    {
        let mut cache = TOKEN_CACHE.lock().unwrap();
        cache.remove(&account_key);
        let mut status = KEYCHAIN_STATUS.lock().unwrap();
        status.remove(&account_key);
    }

    let backend = get_backend();
    let _ = backend.delete_password(SERVICE_NAME, &account_key);
    let _ = delete_from_encrypted_file_fallback(&account_key);
    info!("Deleted calendar credentials for {}", account_key);
    Ok(())
}

/// Returns current keychain status for account
pub fn get_keychain_status(provider: &str, account_id: &str) -> KeychainStatus {
    let account_key = keychain_account_name(provider, account_id);
    let status = KEYCHAIN_STATUS.lock().unwrap();
    status.get(&account_key).copied().unwrap_or(KeychainStatus::Available)
}

/// Retries reading the keychain for an account (e.g. after user clicks "Grant access")
pub fn retry_keychain_access(provider: &str, account_id: &str) -> Result<Option<StoredTokens>, String> {
    let account_key = keychain_account_name(provider, account_id);
    {
        let mut status = KEYCHAIN_STATUS.lock().unwrap();
        status.remove(&account_key);
        let mut cache = TOKEN_CACHE.lock().unwrap();
        cache.remove(&account_key);
    }

    Ok(load_account_tokens_once(provider, account_id))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    static TEST_MUTEX: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

    pub struct MockKeychainBackend {
        pub read_count: AtomicUsize,
        pub write_count: AtomicUsize,
        pub delete_count: AtomicUsize,
        pub store: Mutex<HashMap<(String, String), String>>,
        pub fail_on_read: AtomicBool,
        pub fail_on_write: AtomicBool,
    }

    impl MockKeychainBackend {
        pub fn new() -> Self {
            Self {
                read_count: AtomicUsize::new(0),
                write_count: AtomicUsize::new(0),
                delete_count: AtomicUsize::new(0),
                store: Mutex::new(HashMap::new()),
                fail_on_read: AtomicBool::new(false),
                fail_on_write: AtomicBool::new(false),
            }
        }
    }

    impl KeychainBackend for MockKeychainBackend {
        fn get_password(&self, service: &str, account: &str) -> Result<String, KeychainError> {
            self.read_count.fetch_add(1, Ordering::SeqCst);
            if self.fail_on_read.load(Ordering::SeqCst) {
                return Err(KeychainError::AccessDenied);
            }
            let store = self.store.lock().unwrap();
            match store.get(&(service.to_string(), account.to_string())) {
                Some(val) => Ok(val.clone()),
                None => Err(KeychainError::NotFound),
            }
        }

        fn set_password(&self, service: &str, account: &str, password: &str) -> Result<(), KeychainError> {
            self.write_count.fetch_add(1, Ordering::SeqCst);
            if self.fail_on_write.load(Ordering::SeqCst) {
                return Err(KeychainError::PlatformFailure("Disk full".to_string()));
            }
            let mut store = self.store.lock().unwrap();
            store.insert((service.to_string(), account.to_string()), password.to_string());
            Ok(())
        }

        fn delete_password(&self, service: &str, account: &str) -> Result<(), KeychainError> {
            self.delete_count.fetch_add(1, Ordering::SeqCst);
            let mut store = self.store.lock().unwrap();
            store.remove(&(service.to_string(), account.to_string()));
            Ok(())
        }
    }

    #[test]
    fn test_one_read_at_startup_cached_afterwards() {
        let _test_lock = TEST_MUTEX.lock().unwrap();
        let mock = Arc::new(MockKeychainBackend::new());
        set_keychain_backend_for_test(mock.clone());

        let tokens = StoredTokens {
            access_token: "startup_tok".to_string(),
            refresh_token: Some("startup_rt".to_string()),
            expires_at: 5000,
        };
        let payload = serde_json::to_string(&tokens).unwrap();
        mock.store.lock().unwrap().insert(
            (SERVICE_NAME.to_string(), keychain_account_name("google", "user1")),
            payload,
        );

        // 1. Startup load
        let loaded = load_account_tokens_once("google", "user1");
        assert!(loaded.is_some());
        assert_eq!(mock.read_count.load(Ordering::SeqCst), 1);

        // 2. Perform 10 subsequent API token reads
        for _ in 0..10 {
            let tok = get_tokens("google", "user1");
            assert!(tok.is_some());
            assert_eq!(tok.unwrap().access_token, "startup_tok");
        }

        // Must still have read the keychain exactly ONCE!
        assert_eq!(mock.read_count.load(Ordering::SeqCst), 1);

        reset_keychain_backend_for_test();
    }

    #[test]
    fn test_one_item_per_account_holds_all_tokens() {
        let _test_lock = TEST_MUTEX.lock().unwrap();
        let mock = Arc::new(MockKeychainBackend::new());
        set_keychain_backend_for_test(mock.clone());

        let tokens = StoredTokens {
            access_token: "all_in_one_access".to_string(),
            refresh_token: Some("all_in_one_refresh".to_string()),
            expires_at: 9999,
        };

        save_tokens("microsoft", "ms_user_1", &tokens).unwrap();

        let store = mock.store.lock().unwrap();
        // Assert exactly one keychain item was created for this account
        assert_eq!(store.len(), 1);

        let key = (SERVICE_NAME.to_string(), keychain_account_name("microsoft", "ms_user_1"));
        let saved_json = store.get(&key).expect("Single item must exist in keychain");
        let parsed: StoredTokens = serde_json::from_str(saved_json).unwrap();
        assert_eq!(parsed.access_token, "all_in_one_access");
        assert_eq!(parsed.refresh_token, Some("all_in_one_refresh".to_string()));
        assert_eq!(parsed.expires_at, 9999);

        reset_keychain_backend_for_test();
    }

    #[test]
    fn test_denied_read_keeps_account_and_does_not_sign_out() {
        let _test_lock = TEST_MUTEX.lock().unwrap();
        let mock = Arc::new(MockKeychainBackend::new());
        mock.fail_on_read.store(true, Ordering::SeqCst);
        set_keychain_backend_for_test(mock.clone());

        let result = load_account_tokens_once("google", "denied_user");
        assert!(result.is_none());

        // Status is marked LockedOrDenied, not deleted
        let status = get_keychain_status("google", "denied_user");
        assert_eq!(status, KeychainStatus::LockedOrDenied);

        // Crucial: no deletion occurred
        assert_eq!(mock.delete_count.load(Ordering::SeqCst), 0);

        reset_keychain_backend_for_test();
    }

    #[test]
    fn test_migration_moves_old_items_and_deletes_only_after_verified_write() {
        let _test_lock = TEST_MUTEX.lock().unwrap();
        let mock = Arc::new(MockKeychainBackend::new());
        set_keychain_backend_for_test(mock.clone());

        let legacy_tokens = StoredTokens {
            access_token: "legacy_tok".to_string(),
            refresh_token: Some("legacy_rt".to_string()),
            expires_at: 1234,
        };
        let legacy_json = serde_json::to_string(&legacy_tokens).unwrap();

        // Place token under old service name "minomeet" and old key "google_old_acc"
        mock.store.lock().unwrap().insert(
            ("minomeet".to_string(), "google_old_acc".to_string()),
            legacy_json.clone(),
        );

        // Run load for account "old_acc"
        let loaded = load_account_tokens_once("google", "old_acc");
        assert!(loaded.is_some());
        assert_eq!(loaded.unwrap().access_token, "legacy_tok");

        // Verify:
        // 1. New item exists under SERVICE_NAME with canonical key
        let canonical_key = (SERVICE_NAME.to_string(), keychain_account_name("google", "old_acc"));
        assert!(mock.store.lock().unwrap().contains_key(&canonical_key));

        // 2. Old item was deleted
        let old_key = ("minomeet".to_string(), "google_old_acc".to_string());
        assert!(!mock.store.lock().unwrap().contains_key(&old_key));
        assert_eq!(mock.delete_count.load(Ordering::SeqCst), 1);

        reset_keychain_backend_for_test();
    }

    #[test]
    fn test_migration_aborts_without_deleting_if_new_write_fails() {
        let _test_lock = TEST_MUTEX.lock().unwrap();
        let mock = Arc::new(MockKeychainBackend::new());
        set_keychain_backend_for_test(mock.clone());

        let legacy_tokens = StoredTokens {
            access_token: "legacy_tok_2".to_string(),
            refresh_token: Some("legacy_rt_2".to_string()),
            expires_at: 1234,
        };
        let legacy_json = serde_json::to_string(&legacy_tokens).unwrap();

        mock.store.lock().unwrap().insert(
            ("minomeet".to_string(), "microsoft_old_acc_2".to_string()),
            legacy_json,
        );

        // Simulate write failure on new item
        mock.fail_on_write.store(true, Ordering::SeqCst);

        // Run migration
        migrate_legacy_keychain_items_if_needed("microsoft", "old_acc_2");

        // Crucial: Old item MUST NOT be deleted if write failed!
        let old_key = ("minomeet".to_string(), "microsoft_old_acc_2".to_string());
        assert!(mock.store.lock().unwrap().contains_key(&old_key));
        assert_eq!(mock.delete_count.load(Ordering::SeqCst), 0);

        reset_keychain_backend_for_test();
    }

    #[test]
    fn test_encrypted_file_fallback_roundtrip() {
        let _test_lock = TEST_MUTEX.lock().unwrap();
        let account = "test.fallback.account";
        let payload = r#"{"access_token":"fallback_abc","expires_at":123456789}"#;

        let save_res = save_to_encrypted_file_fallback(account, payload);
        assert!(save_res.is_ok());

        let retrieved = get_from_encrypted_file_fallback(account);
        assert_eq!(retrieved, Some(payload.to_string()));

        let del_res = delete_from_encrypted_file_fallback(account);
        assert!(del_res.is_ok());

        let after_del = get_from_encrypted_file_fallback(account);
        assert_eq!(after_del, None);
    }
}
