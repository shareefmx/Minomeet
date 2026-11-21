use std::process::Command;
use log::{info, warn};

const SERVICE_NAME: &str = "minomeet-ai";

/// Securely stores an API key in the macOS Keychain for a specific AI provider.
/// On non-macOS platforms or if Keychain is unavailable, returns an error to trigger DB fallback.
pub fn set_key(provider: &str, key: &str) -> Result<(), String> {
    let provider = normalize_provider_name(provider);
    if key.trim().is_empty() {
        return delete_key(&provider);
    }

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("add-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(&provider)
            .arg("-w")
            .arg(key.trim())
            .arg("-U")
            .output();

        match output {
            Ok(out) if out.status.success() => {
                info!("Securely saved API key in macOS Keychain for provider: {}", provider);
                Ok(())
            }
            Ok(out) => {
                let err = String::from_utf8_lossy(&out.stderr);
                warn!("Keychain add-generic-password failed for {}: {}", provider, err.trim());
                Err(format!("Keychain error: {}", err.trim()))
            }
            Err(e) => {
                warn!("Failed to execute security command for {}: {}", provider, e);
                Err(e.to_string())
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        Err("macOS Keychain is only supported on macOS".to_string())
    }
}

/// Securely retrieves an API key from the macOS Keychain for a specific AI provider.
pub fn get_key(provider: &str) -> Option<String> {
    let provider = normalize_provider_name(provider);

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("find-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(&provider)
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

/// Deletes an API key from the macOS Keychain.
pub fn delete_key(provider: &str) -> Result<(), String> {
    let provider = normalize_provider_name(provider);

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/security")
            .arg("delete-generic-password")
            .arg("-s")
            .arg(SERVICE_NAME)
            .arg("-a")
            .arg(&provider)
            .output();

        match output {
            Ok(out) if out.status.success() => {
                info!("Removed API key from macOS Keychain for provider: {}", provider);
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
}
