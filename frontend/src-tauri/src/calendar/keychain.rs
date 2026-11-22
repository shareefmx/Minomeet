use std::process::Command;
use log::{info, warn};
use super::models::StoredTokens;

const SERVICE_NAME: &str = "minomeet-calendar";

fn keychain_account_name(provider: &str, account_id: &str) -> String {
    format!("minomeet.calendar.{}.{}", provider.to_lowercase(), account_id)
}

#[cfg(not(target_os = "macos"))]
use std::sync::Mutex;
#[cfg(not(target_os = "macos"))]
use std::collections::HashMap;
#[cfg(not(target_os = "macos"))]
lazy_static::lazy_static! {
    static ref FALLBACK_TOKEN_STORAGE: Mutex<HashMap<String, String>> = Mutex::new(HashMap::new());
}

/// Securely stores tokens in the OS Keychain under minomeet.calendar.<provider>.<accountId>
pub fn save_tokens(provider: &str, account_id: &str, tokens: &StoredTokens) -> Result<(), String> {
    let account = keychain_account_name(provider, account_id);
    let payload = serde_json::to_string(tokens).map_err(|e| format!("Serialization error: {}", e))?;

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("add-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(&account)
            .arg("-w")
            .arg(&payload)
            .arg("-U")
            .output();

        match output {
            Ok(out) if out.status.success() => {
                info!("Securely saved calendar tokens in macOS Keychain for {}", account);
                Ok(())
            }
            Ok(out) => {
                let err = String::from_utf8_lossy(&out.stderr);
                warn!("Keychain add-generic-password failed for {}: {}", account, err.trim());
                Err(format!("Keychain error: {}", err.trim()))
            }
            Err(e) => {
                warn!("Failed to execute security command for {}: {}", account, e);
                Err(e.to_string())
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        if let Ok(mut storage) = FALLBACK_TOKEN_STORAGE.lock() {
            storage.insert(account, payload);
            Ok(())
        } else {
            Err("Fallback token storage lock poisoned".to_string())
        }
    }
}

/// Securely retrieves tokens from the OS Keychain
pub fn get_tokens(provider: &str, account_id: &str) -> Option<StoredTokens> {
    let account = keychain_account_name(provider, account_id);

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("find-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(&account)
            .arg("-w")
            .output()
            .ok()?;

        if output.status.success() {
            let secret = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !secret.is_empty() {
                if let Ok(tokens) = serde_json::from_str::<StoredTokens>(&secret) {
                    return Some(tokens);
                }
            }
        }
        None
    }

    #[cfg(not(target_os = "macos"))]
    {
        if let Ok(storage) = FALLBACK_TOKEN_STORAGE.lock() {
            if let Some(payload) = storage.get(&account) {
                return serde_json::from_str::<StoredTokens>(payload).ok();
            }
        }
        None
    }
}

/// Deletes tokens from the OS Keychain
pub fn delete_tokens(provider: &str, account_id: &str) -> Result<(), String> {
    let account = keychain_account_name(provider, account_id);

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("delete-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(&account)
            .output();

        match output {
            Ok(out) if out.status.success() => {
                info!("Removed calendar tokens from macOS Keychain for {}", account);
                Ok(())
            }
            Ok(_) => Ok(()), // If it didn't exist in keychain, treat as deleted
            Err(e) => {
                warn!("Failed to execute security command to delete {}: {}", account, e);
                Err(e.to_string())
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        if let Ok(mut storage) = FALLBACK_TOKEN_STORAGE.lock() {
            storage.remove(&account);
            Ok(())
        } else {
            Err("Fallback token storage lock poisoned".to_string())
        }
    }
}

#[cfg(test)]
mod tests {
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
}
