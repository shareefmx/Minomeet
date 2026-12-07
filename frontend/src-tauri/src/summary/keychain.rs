// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

#[cfg(target_os = "macos")]
use std::io::Write;
#[cfg(target_os = "macos")]
use std::process::{Command, Stdio};
use log::{info, warn};

const SERVICE_NAME: &str = "minomeet-ai";

/// Returns the standardized keychain account name for an AI provider:
/// "minomeet.provider.<norm_provider>"
pub fn account_for_provider(provider: &str) -> String {
    let norm = normalize_provider_name(provider);
    format!("minomeet.provider.{}", norm)
}

#[cfg(any(target_os = "macos", test))]
fn format_security_add_command(service: &str, account: &str, key: &str) -> Result<String, String> {
    let trimmed = key.trim();
    for (label, value) in [("service", service), ("account", account), ("key", trimmed)] {
        if value.chars().any(|c| c == '\n' || c == '\r' || c == '\0') {
            return Err(format!("Invalid control character in keychain {}", label));
        }
    }
    let esc = |s: &str| {
        let mut out = String::with_capacity(s.len() + 2);
        out.push('"');
        for ch in s.chars() {
            match ch {
                '\\' | '"' => {
                    out.push('\\');
                    out.push(ch);
                }
                _ => out.push(ch),
            }
        }
        out.push('"');
        out
    };
    Ok(format!(
        "add-generic-password -s {} -a {} -w {} -U\n",
        esc(service),
        esc(account),
        esc(trimmed)
    ))
}

/// Returns the standardized keychain account name for a transcription provider:
/// "minomeet.transcript.<norm_provider>"
pub fn account_for_transcript_provider(provider: &str) -> String {
    let norm = provider.trim().to_lowercase();
    format!("minomeet.transcript.{}", norm)
}

/// Validates input to reject NUL or newline control characters across OS credential stores.
fn validate_keychain_field(label: &str, value: &str) -> Result<(), String> {
    if value.chars().any(|c| c == '\n' || c == '\r' || c == '\0') {
        return Err(format!("Invalid control character in keychain {}", label));
    }
    Ok(())
}

/// Stores an API key in the OS credential store (macOS Keychain, Windows Credential Manager,
/// or Linux Secret Service) under a specific account name.
pub fn set_key_for_account(account: &str, key: &str) -> Result<(), String> {
    if key.trim().is_empty() {
        return delete_key_for_account(account);
    }
    validate_keychain_field("account", account)?;
    validate_keychain_field("key", key.trim())?;

    #[cfg(target_os = "macos")]
    {
        let script = format_security_add_command(SERVICE_NAME, account, key)?;
        let mut child = Command::new("/usr/bin/security")
            .arg("-i")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| {
                warn!("Failed to spawn security command for {}: {}", account, e);
                e.to_string()
            })?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(script.as_bytes()).map_err(|e| {
                warn!("Failed to send keychain payload for {}: {}", account, e);
                e.to_string()
            })?;
        }

        let output = child.wait_with_output();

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
        let entry = keyring::Entry::new(SERVICE_NAME, account)
            .map_err(|e| format!("OS credential store init error for {}: {}", account, e))?;
        entry.set_password(key.trim()).map_err(|e| {
            warn!("OS credential store save failed for {}: {}", account, e);
            format!("OS credential store error: {}", e)
        })?;
        info!("Securely saved API key in OS credential store for account: {}", account);
        Ok(())
    }
}

/// Securely retrieves an API key from the OS credential store for a specific account name.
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
        let entry = keyring::Entry::new(SERVICE_NAME, account).ok()?;
        match entry.get_password() {
            Ok(secret) if !secret.trim().is_empty() => Some(secret.trim().to_string()),
            _ => None,
        }
    }
}

/// Deletes an API key from the OS credential store for a specific account name.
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
        let entry = keyring::Entry::new(SERVICE_NAME, account)
            .map_err(|e| format!("OS credential store init error: {}", e))?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("OS credential store delete error: {}", e)),
        }
    }
}

pub fn set_transcript_key(provider: &str, key: &str) -> Result<(), String> {
    let acct = account_for_transcript_provider(provider);
    set_key_for_account(&acct, key)
}

pub fn get_transcript_key(provider: &str) -> Option<String> {
    let acct = account_for_transcript_provider(provider);
    get_key_for_account(&acct)
}

pub fn delete_transcript_key(provider: &str) -> Result<(), String> {
    let acct = account_for_transcript_provider(provider);
    delete_key_for_account(&acct)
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

    #[test]
    fn test_format_security_add_command_escapes_and_blocks_newlines() {
        let cmd = format_security_add_command("minomeet-ai", "minomeet.provider.openai", r#"sk-"test"\key"#).unwrap();
        assert!(cmd.starts_with("add-generic-password -s \"minomeet-ai\" "));
        assert!(cmd.contains(r#""sk-\"test\"\\key""#));
        assert!(format_security_add_command("minomeet-ai", "acct", "bad\nline").is_err());
        assert!(format_security_add_command("minomeet-ai", "acct", "bad\0null").is_err());
    }
}
