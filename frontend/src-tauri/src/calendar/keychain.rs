use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use log::{debug, info, warn};
use rand::RngCore;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use super::models::StoredTokens;

pub const SERVICE_NAME: &str = "minomeet-calendar";

pub fn keychain_account_name(provider: &str, account_id: &str) -> String {
    format!("minomeet.calendar.{}.{}", provider.to_lowercase(), account_id)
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
    rand::thread_rng().fill_bytes(&mut key);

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
    let key = get_or_create_master_key()?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;

    let enc_path = get_app_data_dir().join("calendar_tokens.enc");
    let mut map: HashMap<String, String> = HashMap::new();

    if enc_path.exists() {
        if let Ok(encrypted_blob) = fs::read(&enc_path) {
            if encrypted_blob.len() > 12 {
                let nonce = Nonce::from_slice(&encrypted_blob[..12]);
                if let Ok(plaintext) = cipher.decrypt(nonce, &encrypted_blob[12..]) {
                    if let Ok(existing_map) = serde_json::from_slice::<HashMap<String, String>>(&plaintext) {
                        map = existing_map;
                    }
                }
            }
        }
    }

    map.insert(account.to_string(), payload.to_string());
    let serialized = serde_json::to_vec(&map).map_err(|e| e.to_string())?;

    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher.encrypt(nonce, serialized.as_ref()).map_err(|e| e.to_string())?;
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
    let key = get_or_create_master_key().ok()?;
    let cipher = Aes256Gcm::new_from_slice(&key).ok()?;
    let enc_path = get_app_data_dir().join("calendar_tokens.enc");
    if !enc_path.exists() {
        return None;
    }

    let encrypted_blob = fs::read(&enc_path).ok()?;
    if encrypted_blob.len() <= 12 {
        return None;
    }

    let nonce = Nonce::from_slice(&encrypted_blob[..12]);
    let plaintext = cipher.decrypt(nonce, &encrypted_blob[12..]).ok()?;
    let map: HashMap<String, String> = serde_json::from_slice(&plaintext).ok()?;
    map.get(account).cloned()
}

fn delete_from_encrypted_file_fallback(account: &str) -> Result<(), String> {
    let key = match get_or_create_master_key() {
        Ok(k) => k,
        Err(_) => return Ok(()),
    };
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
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

    let nonce = Nonce::from_slice(&encrypted_blob[..12]);
    let plaintext = match cipher.decrypt(nonce, &encrypted_blob[12..]) {
        Ok(p) => p,
        Err(_) => return Ok(()),
    };
    let mut map: HashMap<String, String> = serde_json::from_slice(&plaintext).unwrap_or_default();
    map.remove(account);

    let serialized = serde_json::to_vec(&map).map_err(|e| e.to_string())?;
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher.encrypt(nonce, serialized.as_ref()).map_err(|e| e.to_string())?;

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

/// Securely stores tokens in the OS Keychain with immediate read-back verification,
/// falling back to AES-256-GCM encrypted file if keychain write-back fails.
pub fn save_tokens(provider: &str, account_id: &str, tokens: &StoredTokens) -> Result<(), String> {
    let account = keychain_account_name(provider, account_id);
    let payload = serde_json::to_string(tokens).map_err(|e| format!("Serialization error: {}", e))?;

    let mut keychain_success = false;
    match keyring::Entry::new(SERVICE_NAME, &account) {
        Ok(entry) => {
            if let Ok(()) = entry.set_password(&payload) {
                // Immediate read-back verification
                if let Ok(read_back) = entry.get_password() {
                    if read_back == payload {
                        keychain_success = true;
                        debug!("Keyring write-and-read-back verified for {}", account);
                    } else {
                        warn!("Keyring read-back verification mismatch for {}", account);
                    }
                } else {
                    warn!("Keyring read-back failed for {}", account);
                }
            } else {
                warn!("Keyring set_password failed for {}", account);
            }
        }
        Err(e) => {
            warn!("Failed to initialize keyring entry for {}: {}", account, e);
        }
    }

    if keychain_success {
        // Also clean up any stale encrypted fallback entry
        let _ = delete_from_encrypted_file_fallback(&account);
        info!("Securely saved calendar credentials in OS Keychain for {}", account);
        Ok(())
    } else {
        info!("Falling back to AES-256-GCM encrypted storage for {}", account);
        save_to_encrypted_file_fallback(&account, &payload)
    }
}

/// Securely retrieves tokens from OS Keychain, falling back to encrypted file storage
pub fn get_tokens(provider: &str, account_id: &str) -> Option<StoredTokens> {
    let account = keychain_account_name(provider, account_id);

    // 1. Try OS Keychain
    if let Ok(entry) = keyring::Entry::new(SERVICE_NAME, &account) {
        if let Ok(secret) = entry.get_password() {
            if !secret.trim().is_empty() {
                if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                    debug!("Retrieved calendar tokens from OS Keychain for {}", account);
                    return Some(tokens);
                }
            }
        }
    }

    // 2. Try encrypted fallback file
    if let Some(secret) = get_from_encrypted_file_fallback(&account) {
        if !secret.trim().is_empty() {
            if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                debug!("Retrieved calendar tokens from encrypted fallback file for {}", account);
                return Some(tokens);
            }
        }
    }

    None
}

/// Deletes tokens from both OS Keychain and encrypted fallback file
pub fn delete_tokens(provider: &str, account_id: &str) -> Result<(), String> {
    let account = keychain_account_name(provider, account_id);

    if let Ok(entry) = keyring::Entry::new(SERVICE_NAME, &account) {
        let _ = entry.delete_credential();
    }
    let _ = delete_from_encrypted_file_fallback(&account);
    info!("Deleted calendar credentials for {}", account);
    Ok(())
}

#[cfg(test)]
pub mod tests {
    use super::*;

    #[test]
    fn test_keychain_storage_lifecycle() {
        let tokens = StoredTokens {
            access_token: "test_access_token_123".to_string(),
            refresh_token: Some("test_refresh_token_456".to_string()),
            expires_at: 1999999999,
        };

        let res = save_tokens("google", "test-account-id", &tokens);
        assert!(res.is_ok());

        let retrieved = get_tokens("google", "test-account-id");
        assert!(retrieved.is_some());
        let r = retrieved.unwrap();
        assert_eq!(r.access_token, "test_access_token_123");
        assert_eq!(r.refresh_token, Some("test_refresh_token_456".to_string()));
        assert_eq!(r.expires_at, 1999999999);

        let del_res = delete_tokens("google", "test-account-id");
        assert!(del_res.is_ok());
    }

    #[test]
    fn test_rotated_refresh_token_is_saved() {
        let original = StoredTokens {
            access_token: "tok_1".to_string(),
            refresh_token: Some("rt_old".to_string()),
            expires_at: 1000,
        };
        save_tokens("microsoft", "acc-rot", &original).unwrap();

        let rotated = StoredTokens {
            access_token: "tok_2".to_string(),
            refresh_token: Some("rt_new_rotated".to_string()),
            expires_at: 2000,
        };
        save_tokens("microsoft", "acc-rot", &rotated).unwrap();

        let fetched = get_tokens("microsoft", "acc-rot").unwrap();
        assert_eq!(fetched.refresh_token, Some("rt_new_rotated".to_string()));
        assert_eq!(fetched.access_token, "tok_2");

        delete_tokens("microsoft", "acc-rot").unwrap();
        assert!(get_tokens("microsoft", "acc-rot").is_none());
    }

    #[test]
    fn test_sign_out_removes_everything() {
        let tokens = StoredTokens {
            access_token: "tok_signout".to_string(),
            refresh_token: Some("rt_signout".to_string()),
            expires_at: 3000,
        };
        save_tokens("google", "acc-signout", &tokens).unwrap();
        assert!(get_tokens("google", "acc-signout").is_some());

        delete_tokens("google", "acc-signout").unwrap();
        assert!(get_tokens("google", "acc-signout").is_none());
    }

    #[test]
    fn test_encrypted_file_fallback_roundtrip() {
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
