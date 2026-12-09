// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use crate::database::models::{LiveSegmentationConfig, Setting, TranscriptSetting};
use crate::summary::CustomOpenAIConfig;
use sqlx::SqlitePool;

#[derive(serde::Deserialize, Debug)]
pub struct SaveModelConfigRequest {
    pub provider: String,
    pub model: String,
    #[serde(rename = "whisperModel")]
    pub whisper_model: String,
    #[serde(rename = "apiKey")]
    pub api_key: Option<String>,
    #[serde(rename = "ollamaEndpoint")]
    pub ollama_endpoint: Option<String>,
}

#[derive(serde::Deserialize, Debug)]
pub struct SaveTranscriptConfigRequest {
    pub provider: String,
    pub model: String,
    #[serde(rename = "apiKey")]
    pub api_key: Option<String>,
}

pub struct SettingsRepository;

// Transcript providers: localWhisper, deepgram, elevenLabs, groq, openai
// Summary providers: openai, claude, ollama, groq, added openrouter
// NOTE: Handle data exclusion in the higher layer as this is database abstraction layer(using SELECT *)

impl SettingsRepository {
    pub async fn get_model_config(
        pool: &SqlitePool,
    ) -> std::result::Result<Option<Setting>, sqlx::Error> {
        let setting = sqlx::query_as::<_, Setting>("SELECT * FROM settings LIMIT 1")
            .fetch_optional(pool)
            .await?;
        Ok(setting)
    }

    pub async fn save_model_config(
        pool: &SqlitePool,
        provider: &str,
        model: &str,
        whisper_model: &str,
        ollama_endpoint: Option<&str>,
    ) -> std::result::Result<(), sqlx::Error> {
        // Using id '1' for backward compatibility
        sqlx::query(
            r#"
            INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint)
            VALUES ('1', $1, $2, $3, $4)
            ON CONFLICT(id) DO UPDATE SET
                provider = excluded.provider,
                model = excluded.model,
                whisperModel = excluded.whisperModel,
                ollamaEndpoint = excluded.ollamaEndpoint
            "#,
        )
        .bind(provider)
        .bind(model)
        .bind(whisper_model)
        .bind(ollama_endpoint)
        .execute(pool)
        .await?;

        Ok(())
    }

    pub async fn save_api_key(
        pool: &SqlitePool,
        provider: &str,
        api_key: &str,
    ) -> std::result::Result<(), sqlx::Error> {
        let norm = crate::summary::keychain::normalize_provider_name(provider);

        // Guard: Never overwrite real Keychain secret with a masked placeholder key
        if api_key.contains("...") {
            return Ok(());
        }

        // Store in OS credential storage (macOS Keychain, Windows Credential Manager, Linux Secret Service).
        // When OS credential storage succeeds, scrub any legacy plaintext value from SQLite.
        let stored_in_keychain = crate::summary::keychain::set_key(&norm, api_key).is_ok();

        if norm == "builtin-ai" {
            return Ok(());
        }

        // Custom OpenAI uses JSON config (customOpenAIConfig) instead of a separate API key column
        if norm == "custom-openai" {
            return Ok(());
        }

        let api_key_column: &'static str = match norm.as_str() {
            "openai" => "openaiApiKey",
            "claude" => "anthropicApiKey",
            "ollama" => "ollamaApiKey",
            "groq" => "groqApiKey",
            "openrouter" => "openRouterApiKey",
            "gemini" => "geminiApiKey",
            _ => {
                return Ok(());
            }
        };

        let sqlite_value: Option<&str> = if stored_in_keychain {
            None
        } else {
            Some(api_key)
        };
        let query = format!(
            r#"
            INSERT INTO settings (id, provider, model, whisperModel, "{}")
            VALUES ('1', 'openai', 'gpt-4o-2024-11-20', 'large-v3', $1)
            ON CONFLICT(id) DO UPDATE SET
                "{}" = $1
            "#,
            api_key_column, api_key_column
        );
        // The interpolated column is selected exclusively from the static whitelist above; API values remain bound.
        sqlx::query(sqlx::AssertSqlSafe(query))
            .bind(sqlite_value)
            .execute(pool)
            .await?;

        Ok(())
    }

    pub async fn get_api_key(
        pool: &SqlitePool,
        provider: &str,
    ) -> std::result::Result<Option<String>, sqlx::Error> {
        let norm = crate::summary::keychain::normalize_provider_name(provider);

        // Check macOS Keychain first
        if let Some(key) = crate::summary::keychain::get_key(&norm) {
            if !key.trim().is_empty() {
                return Ok(Some(key));
            }
        }

        // Custom OpenAI uses JSON config - extract API key from there
        if norm == "custom-openai" {
            let config = Self::get_custom_openai_config(pool).await?;
            return Ok(config.and_then(|c| c.api_key));
        }

        let api_key_column = match norm.as_str() {
            "openai" => "openaiApiKey",
            "ollama" => "ollamaApiKey",
            "groq" => "groqApiKey",
            "claude" => "anthropicApiKey",
            "openrouter" => "openRouterApiKey",
            "gemini" => "geminiApiKey",
            "builtin-ai" => return Ok(None), // No API key needed
            _ => {
                return Ok(None);
            }
        };

        let query = format!(
            "SELECT {} FROM settings WHERE id = '1' LIMIT 1",
            api_key_column
        );
        // api_key_column is a static identifier selected by the provider whitelist above.
        let api_key = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
            .fetch_optional(pool)
            .await?;
        Ok(api_key)
    }

    pub async fn get_live_timing_settings(
        pool: &SqlitePool,
    ) -> std::result::Result<LiveSegmentationConfig, sqlx::Error> {
        let row =
            sqlx::query_as::<_, TranscriptSetting>("SELECT * FROM transcript_settings LIMIT 1")
                .fetch_optional(pool)
                .await?;

        Ok(match row {
            Some(ts) => LiveSegmentationConfig {
                pause_ms: ts.live_pause_ms.unwrap_or(2000) as u32,
                max_seg_ms: ts.live_max_segment_ms.unwrap_or(15000) as u32,
                speaker_change_cut: ts.live_speaker_change_cut.unwrap_or(true),
            }
            .sanitized(),
            None => LiveSegmentationConfig::default(),
        })
    }

    pub async fn save_live_timing_settings(
        pool: &SqlitePool,
        config: LiveSegmentationConfig,
    ) -> std::result::Result<LiveSegmentationConfig, sqlx::Error> {
        let sanitized = config.sanitized();
        sqlx::query(
            r#"
            INSERT INTO transcript_settings (id, provider, model, live_pause_ms, live_max_segment_ms, live_speaker_change_cut)
            VALUES ('1', 'parakeet', $1, $2, $3, $4)
            ON CONFLICT(id) DO UPDATE SET
                live_pause_ms = excluded.live_pause_ms,
                live_max_segment_ms = excluded.live_max_segment_ms,
                live_speaker_change_cut = excluded.live_speaker_change_cut
            "#,
        )
        .bind(crate::config::DEFAULT_PARAKEET_MODEL)
        .bind(sanitized.pause_ms as i64)
        .bind(sanitized.max_seg_ms as i64)
        .bind(if sanitized.speaker_change_cut { 1_i64 } else { 0_i64 })
        .execute(pool)
        .await?;

        Ok(sanitized)
    }

    pub async fn get_transcript_config(
        pool: &SqlitePool,
    ) -> std::result::Result<Option<TranscriptSetting>, sqlx::Error> {
        let setting =
            sqlx::query_as::<_, TranscriptSetting>("SELECT * FROM transcript_settings LIMIT 1")
                .fetch_optional(pool)
                .await?;
        Ok(setting)
    }

    pub async fn save_transcript_config(
        pool: &SqlitePool,
        provider: &str,
        model: &str,
    ) -> std::result::Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            INSERT INTO transcript_settings (id, provider, model)
            VALUES ('1', $1, $2)
            ON CONFLICT(id) DO UPDATE SET
                provider = excluded.provider,
                model = excluded.model
            "#,
        )
        .bind(provider)
        .bind(model)
        .execute(pool)
        .await?;

        Ok(())
    }

    pub async fn save_transcript_api_key(
        pool: &SqlitePool,
        provider: &str,
        api_key: &str,
    ) -> std::result::Result<(), sqlx::Error> {
        let api_key_column: &'static str = match provider {
            "localWhisper" => "whisperApiKey",
            "parakeet" => return Ok(()), // Parakeet doesn't need an API key, return early
            "deepgram" => "deepgramApiKey",
            "elevenLabs" => "elevenLabsApiKey",
            "groq" => "groqApiKey",
            "openai" => "openaiApiKey",
            _ => {
                return Err(sqlx::Error::Protocol(
                    format!("Invalid provider: {}", provider).into(),
                ))
            }
        };

        let stored_in_keychain =
            crate::summary::keychain::set_transcript_key(provider, api_key).is_ok();
        let sqlite_value: Option<&str> = if stored_in_keychain {
            None
        } else {
            Some(api_key)
        };

        let query = format!(
            r#"
            INSERT INTO transcript_settings (id, provider, model, "{}")
            VALUES ('1', 'parakeet', '{}', $1)
            ON CONFLICT(id) DO UPDATE SET
                "{}" = $1
            "#,
            api_key_column,
            crate::config::DEFAULT_PARAKEET_MODEL,
            api_key_column
        );
        // The interpolated column is selected exclusively from the static provider whitelist above; API values remain bound.
        sqlx::query(sqlx::AssertSqlSafe(query))
            .bind(sqlite_value)
            .execute(pool)
            .await?;

        Ok(())
    }

    pub async fn get_transcript_api_key(
        pool: &SqlitePool,
        provider: &str,
    ) -> std::result::Result<Option<String>, sqlx::Error> {
        let api_key_column: &'static str = match provider {
            "localWhisper" => "whisperApiKey",
            "parakeet" => return Ok(None), // Parakeet doesn't need an API key
            "deepgram" => "deepgramApiKey",
            "elevenLabs" => "elevenLabsApiKey",
            "groq" => "groqApiKey",
            "openai" => "openaiApiKey",
            _ => {
                return Err(sqlx::Error::Protocol(
                    format!("Invalid provider: {}", provider).into(),
                ))
            }
        };

        if let Some(kc_key) = crate::summary::keychain::get_transcript_key(provider) {
            if !kc_key.trim().is_empty() {
                return Ok(Some(kc_key));
            }
        }

        let query = format!(
            "SELECT {} FROM transcript_settings WHERE id = '1' LIMIT 1",
            api_key_column
        );
        // api_key_column is a static identifier selected by the provider whitelist above.
        let legacy_key: Option<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
            .fetch_optional(pool)
            .await?;
        if let Some(ref raw) = legacy_key {
            if !raw.trim().is_empty()
                && crate::summary::keychain::set_transcript_key(provider, raw).is_ok()
            {
                let clear_q = format!(
                    "UPDATE transcript_settings SET {} = NULL WHERE id = '1'",
                    api_key_column
                );
                // api_key_column remains the whitelisted static identifier selected above.
                let _ = sqlx::query(sqlx::AssertSqlSafe(clear_q))
                    .execute(pool)
                    .await;
            }
        }
        Ok(legacy_key)
    }

    pub async fn delete_api_key(
        pool: &SqlitePool,
        provider: &str,
    ) -> std::result::Result<(), sqlx::Error> {
        let norm = crate::summary::keychain::normalize_provider_name(provider);
        let _ = crate::summary::keychain::delete_key(&norm);

        // Custom OpenAI uses JSON config - clear the entire config
        if norm == "custom-openai" {
            sqlx::query("UPDATE settings SET customOpenAIConfig = NULL WHERE id = '1'")
                .execute(pool)
                .await?;
            return Ok(());
        }

        let api_key_column: &'static str = match norm.as_str() {
            "openai" => "openaiApiKey",
            "ollama" => "ollamaApiKey",
            "groq" => "groqApiKey",
            "claude" => "anthropicApiKey",
            "openrouter" => "openRouterApiKey",
            "gemini" => "geminiApiKey",
            "builtin-ai" => return Ok(()), // No API key needed
            _ => {
                return Err(sqlx::Error::Protocol(
                    format!("Invalid provider: {}", provider).into(),
                ))
            }
        };

        let query = format!(
            "UPDATE settings SET {} = NULL WHERE id = '1'",
            api_key_column
        );
        // api_key_column is a static identifier selected by the provider whitelist above.
        sqlx::query(sqlx::AssertSqlSafe(query))
            .execute(pool)
            .await?;

        Ok(())
    }

    // ===== CUSTOM OPENAI CONFIG METHODS =====

    /// Gets the custom OpenAI configuration from JSON
    ///
    /// # Returns
    /// * `Ok(Some(CustomOpenAIConfig))` - Config exists and is valid JSON
    /// * `Ok(None)` - No config stored
    /// * `Err(sqlx::Error)` - Database error
    pub async fn get_custom_openai_config(
        pool: &SqlitePool,
    ) -> std::result::Result<Option<CustomOpenAIConfig>, sqlx::Error> {
        use sqlx::Row;

        let row = sqlx::query(
            r#"
            SELECT customOpenAIConfig
            FROM settings
            WHERE id = '1'
            LIMIT 1
            "#,
        )
        .fetch_optional(pool)
        .await?;

        match row {
            Some(record) => {
                let config_json: Option<String> = record.get("customOpenAIConfig");

                if let Some(json) = config_json {
                    // Parse JSON into CustomOpenAIConfig
                    let mut config: CustomOpenAIConfig =
                        serde_json::from_str(&json).map_err(|e| {
                            sqlx::Error::Protocol(
                                format!("Invalid JSON in customOpenAIConfig: {}", e).into(),
                            )
                        })?;

                    if let Some(kc_key) = crate::summary::keychain::get_key("custom-openai") {
                        if !kc_key.trim().is_empty() {
                            config.api_key = Some(kc_key);
                        }
                    } else if let Some(ref legacy_key) = config.api_key {
                        if !legacy_key.trim().is_empty()
                            && crate::summary::keychain::set_key("custom-openai", legacy_key)
                                .is_ok()
                        {
                            let mut scrubbed = config.clone();
                            scrubbed.api_key = None;
                            if let Ok(scrubbed_json) = serde_json::to_string(&scrubbed) {
                                let _ = sqlx::query(
                                    "UPDATE settings SET customOpenAIConfig = $1 WHERE id = '1'",
                                )
                                .bind(scrubbed_json)
                                .execute(pool)
                                .await;
                            }
                        }
                    }

                    Ok(Some(config))
                } else {
                    Ok(None)
                }
            }
            None => Ok(None),
        }
    }

    /// Saves the custom OpenAI configuration as JSON
    ///
    /// # Arguments
    /// * `pool` - Database connection pool
    /// * `config` - CustomOpenAIConfig to save (includes endpoint, apiKey, model, maxTokens, temperature, topP)
    ///
    /// # Returns
    /// * `Ok(())` - Config saved successfully
    /// * `Err(sqlx::Error)` - Database or JSON serialization error
    pub async fn save_custom_openai_config(
        pool: &SqlitePool,
        config: &CustomOpenAIConfig,
    ) -> std::result::Result<(), sqlx::Error> {
        let mut stored_config = config.clone();
        if let Some(ref api_key) = config.api_key {
            if !api_key.trim().is_empty() && !api_key.contains("...") {
                if crate::summary::keychain::set_key("custom-openai", api_key).is_ok() {
                    stored_config.api_key = None;
                }
            } else if api_key.trim().is_empty() {
                let _ = crate::summary::keychain::delete_key("custom-openai");
                stored_config.api_key = None;
            }
        }

        // Serialize scrubbed config to JSON
        let config_json = serde_json::to_string(&stored_config).map_err(|e| {
            sqlx::Error::Protocol(format!("Failed to serialize config to JSON: {}", e).into())
        })?;

        // Upsert into settings table
        sqlx::query(
            r#"
            INSERT INTO settings (id, provider, model, whisperModel, customOpenAIConfig)
            VALUES ('1', 'custom-openai', $1, 'large-v3', $2)
            ON CONFLICT(id) DO UPDATE SET
                customOpenAIConfig = excluded.customOpenAIConfig
            "#,
        )
        .bind(&config.model)
        .bind(config_json)
        .execute(pool)
        .await?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        crate::database::manager::MIGRATOR.run(&pool).await.unwrap();
        pool
    }

    #[tokio::test]
    async fn model_configuration_reads_empty_and_upserts_values() {
        let pool = test_pool().await;
        assert!(SettingsRepository::get_model_config(&pool)
            .await
            .unwrap()
            .is_none());

        SettingsRepository::save_model_config(
            &pool,
            "ollama",
            "qwen3.5:4b",
            "large-v3",
            Some("http://localhost:11434"),
        )
        .await
        .unwrap();
        let first = SettingsRepository::get_model_config(&pool)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(first.provider, "ollama");
        assert_eq!(first.model, "qwen3.5:4b");
        assert_eq!(first.whisper_model, "large-v3");
        assert_eq!(
            first.ollama_endpoint.as_deref(),
            Some("http://localhost:11434")
        );
        assert!(first.get_custom_openai_config().is_none());

        SettingsRepository::save_model_config(&pool, "openai", "gpt-4o", "base", None)
            .await
            .unwrap();
        let updated = SettingsRepository::get_model_config(&pool)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(updated.provider, "openai");
        assert_eq!(updated.model, "gpt-4o");
        assert_eq!(updated.whisper_model, "base");
        assert!(updated.ollama_endpoint.is_none());
    }

    #[tokio::test]
    async fn live_timing_defaults_and_saved_values_are_sanitized() {
        let pool = test_pool().await;
        assert_eq!(
            SettingsRepository::get_live_timing_settings(&pool)
                .await
                .unwrap(),
            LiveSegmentationConfig::default()
        );

        let saved = SettingsRepository::save_live_timing_settings(
            &pool,
            LiveSegmentationConfig {
                pause_ms: 100,
                max_seg_ms: 40_000,
                speaker_change_cut: false,
            },
        )
        .await
        .unwrap();
        assert_eq!(saved.pause_ms, 1000);
        assert_eq!(saved.max_seg_ms, 30_000);
        assert!(!saved.speaker_change_cut);
        assert_eq!(
            SettingsRepository::get_live_timing_settings(&pool)
                .await
                .unwrap(),
            saved
        );
    }

    #[tokio::test]
    async fn transcript_configuration_upserts_and_validates_provider_keys() {
        let pool = test_pool().await;
        assert!(SettingsRepository::get_transcript_config(&pool)
            .await
            .unwrap()
            .is_none());

        SettingsRepository::save_transcript_config(&pool, "deepgram", "nova-3")
            .await
            .unwrap();
        let first = SettingsRepository::get_transcript_config(&pool)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(first.provider, "deepgram");
        assert_eq!(first.model, "nova-3");

        SettingsRepository::save_transcript_config(&pool, "localWhisper", "large-v3")
            .await
            .unwrap();
        let updated = SettingsRepository::get_transcript_config(&pool)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(updated.provider, "localWhisper");
        assert_eq!(updated.model, "large-v3");

        SettingsRepository::save_transcript_api_key(&pool, "parakeet", "unused")
            .await
            .unwrap();
        assert!(
            SettingsRepository::get_transcript_api_key(&pool, "parakeet")
                .await
                .unwrap()
                .is_none()
        );
        assert!(matches!(
            SettingsRepository::save_transcript_api_key(&pool, "unknown", "unused").await,
            Err(sqlx::Error::Protocol(_))
        ));
        assert!(matches!(
            SettingsRepository::get_transcript_api_key(&pool, "unknown").await,
            Err(sqlx::Error::Protocol(_))
        ));
    }

    #[tokio::test]
    async fn custom_openai_configuration_reports_missing_and_invalid_json() {
        let pool = test_pool().await;
        assert!(SettingsRepository::get_custom_openai_config(&pool)
            .await
            .unwrap()
            .is_none());

        SettingsRepository::save_model_config(&pool, "openai", "gpt-4o", "base", None)
            .await
            .unwrap();
        sqlx::query("UPDATE settings SET customOpenAIConfig = ? WHERE id = '1'")
            .bind("not-json")
            .execute(&pool)
            .await
            .unwrap();
        assert!(matches!(
            SettingsRepository::get_custom_openai_config(&pool).await,
            Err(sqlx::Error::Protocol(_))
        ));
    }
}
