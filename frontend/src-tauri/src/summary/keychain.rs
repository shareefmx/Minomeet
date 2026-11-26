use std::process::Command;
use log::{info, warn};

const SERVICE_NAME: &str = "minomeet-ai";

/// Returns the standardized keychain account name for an AI provider:
/// "minomeet.provider.<norm_provider>"
pub fn account_for_provider(provider: &str) -> String {
    let norm = normalize_provider_name(provider);
    format!("minomeet.provider.{}", norm)
}

/// Securely stores an API key in the macOS Keychain under a specific account name.
pub fn set_key_for_account(account: &str, key: &str) -> Result<(), String> {
    if key.trim().is_empty() {
        return delete_key_for_account(account);
    }

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("add-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(account)
            .arg("-w")
            .arg(key.trim())
            .arg("-U")
            .output();

        match output {
            Ok(out) if out.status.success() => {
                info!("Securely saved API key in macOS Keychain for account: {}", account);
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
        Err("macOS Keychain is only supported on macOS".to_string())
    }
}

/// Securely retrieves an API key from the macOS Keychain for a specific account name.
pub fn get_key_for_account(account: &str) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("find-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(account)
            .arg("-w")
            .output()
            .ok()?;

        if output.status.success() {
            let secret = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !secret.is_empty() {
                return Some(secret);
            }
        }
        None
    }

    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// Deletes an API key from the macOS Keychain for a specific account name.
pub fn delete_key_for_account(account: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("delete-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(account)
            .output();

        match output {
            Ok(out) if out.status.success() => {
                info!("Removed API key from macOS Keychain for account: {}", account);
                Ok(())
            }
            Ok(_) => Ok(()), // If it didn't exist, ignore
            Err(e) => Err(e.to_string()),
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        Ok(())
    }
}

/// Securely stores an API key for a provider in the macOS Keychain under "minomeet.provider.<name>".
pub fn set_key(provider: &str, key: &str) -> Result<(), String> {
    let acct = account_for_provider(provider);
    set_key_for_account(&acct, key)
}

/// Securely retrieves an API key from the macOS Keychain for a specific AI provider.
/// Automatically handles migration from legacy account name (<provider>) to unified account ("minomeet.provider.<name>").
pub fn get_key(provider: &str) -> Option<String> {
    let norm = normalize_provider_name(provider);
    let new_acct = account_for_provider(&norm);

    // 1. Try unified account name first
    if let Some(key) = get_key_for_account(&new_acct) {
        return Some(key);
    }

    // 2. Migration: check legacy account name
    if let Some(old_key) = get_key_for_account(&norm) {
        info!("Migrating legacy keychain item for provider '{}' to '{}'", norm, new_acct);
        let _ = set_key_for_account(&new_acct, &old_key);
        let _ = delete_key_for_account(&norm);
        return Some(old_key);
    }

    None
}

/// Deletes an API key for a provider, clearing both the unified and legacy account entries.
pub fn delete_key(provider: &str) -> Result<(), String> {
    let norm = normalize_provider_name(provider);
    let new_acct = account_for_provider(&norm);
    let _ = delete_key_for_account(&new_acct);
    let _ = delete_key_for_account(&norm);
    Ok(())
}

/// Normalizes provider names to prevent key fragmentation
pub fn normalize_provider_name(provider: &str) -> String {
    match provider.trim().to_lowercase().as_str() {
        "anthropic" | "claude" => "claude".to_string(),
        "google" | "gemini" => "gemini".to_string(),
        "openai" => "openai".to_string(),
        "groq" => "groq".to_string(),
        "openrouter" => "openrouter".to_string(),
        "ollama" => "ollama".to_string(),
        "custom" | "custom-openai" => "custom-openai".to_string(),
        "builtin" | "builtin-ai" => "builtin-ai".to_string(),
        other => other.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_provider_name() {
        assert_eq!(normalize_provider_name("Anthropic"), "claude");
        assert_eq!(normalize_provider_name("google"), "gemini");
        assert_eq!(normalize_provider_name("Gemini"), "gemini");
        assert_eq!(normalize_provider_name("custom"), "custom-openai");
        assert_eq!(normalize_provider_name("builtin"), "builtin-ai");
    }

    #[test]
    fn test_account_for_provider() {
        assert_eq!(account_for_provider("openai"), "minomeet.provider.openai");
        assert_eq!(account_for_provider("Claude"), "minomeet.provider.claude");
        assert_eq!(account_for_provider("google"), "minomeet.provider.gemini");
        assert_eq!(account_for_provider("custom"), "minomeet.provider.custom-openai");
    }
}
