// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;
use serde::{Deserialize, Serialize};
use reqwest::Client;
use regex::Regex;
use once_cell::sync::Lazy;

/// Model metadata containing context size and other details
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelMetadata {
    pub name: String,
    pub context_size: usize,
    pub parameter_count: String,
    pub family: String,
}

/// Response structure from Ollama /api/show endpoint
#[derive(Debug, Deserialize)]
struct OllamaShowResponse {
    modelfile: String,
    #[serde(default)]
    details: ModelDetails,
    #[serde(default)]
    model_info: std::collections::HashMap<String, serde_json::Value>,
}

#[derive(Debug, Deserialize, Default)]
struct ModelDetails {
    #[serde(default)]
    family: String,
    #[serde(default)]
    parameter_size: String,
}

/// Cache entry with timestamp for TTL management
struct CacheEntry {
    metadata: ModelMetadata,
    fetched_at: Instant,
}

/// Thread-safe cache for model metadata with TTL
pub struct ModelMetadataCache {
    cache: Arc<RwLock<HashMap<String, CacheEntry>>>,
    ttl: Duration,
}

impl ModelMetadataCache {
    /// Create a new metadata cache with the specified TTL
    pub fn new(ttl: Duration) -> Self {
        Self {
            cache: Arc::new(RwLock::new(HashMap::new())),
            ttl,
        }
    }

    /// Get metadata from cache or fetch from API
    ///
    /// # Arguments
    /// * `model_name` - Name of the model (e.g., "llama3.2:1b")
    /// * `endpoint` - Optional custom Ollama endpoint
    ///
    /// # Returns
    /// ModelMetadata on success, error message on failure
    pub async fn get_or_fetch(
        &self,
        model_name: &str,
        endpoint: Option<&str>,
    ) -> Result<ModelMetadata, String> {
        let cache_key = format!("{}::{}", model_name, endpoint.unwrap_or("default"));

        // Check cache first
        {
            let cache = self.cache.read().await;
            if let Some(entry) = cache.get(&cache_key) {
                // Check if entry is still valid (within TTL)
                if entry.fetched_at.elapsed() < self.ttl {
                    log::debug!("Cache hit for model {}: context_size={}",
                    model_name,
                    entry.metadata.context_size);
                    return Ok(entry.metadata.clone());
                }
            }
        }

        // Cache miss or expired - fetch from API
        log::info!("Fetching metadata for model: {}", model_name);
        let metadata = fetch_model_info(model_name, endpoint).await?;

        // Store in cache
        {
            let mut cache = self.cache.write().await;
            cache.insert(
                cache_key,
                CacheEntry {
                    metadata: metadata.clone(),
                    fetched_at: Instant::now(),
                },
            );
        }

        Ok(metadata)
    }

    /// Clear all cached entries (useful for testing or manual refresh)
    #[allow(dead_code)]
    pub async fn clear(&self) {
        let mut cache = self.cache.write().await;
        cache.clear();
        log::info!("Model metadata cache cleared");
    }
}

/// Default context sizes for common model families (fallback when API fails)
const DEFAULT_CONTEXT_SIZES: &[(&str, usize)] = &[
    ("llama", 4096),
    ("mistral", 8192),
    ("phi", 2048),
    ("qwen", 8192),
    ("gemma", 8192),
    ("codellama", 16384),
    ("deepseek", 16384),
    ("neural-chat", 4096),
];

/// Ultimate fallback context size when model family is unknown
const ULTIMATE_FALLBACK: usize = 4000;

/// Fetch model information from Ollama API
///
/// # Arguments
/// * `model_name` - Name of the model
/// * `endpoint` - Optional custom Ollama endpoint
///
/// # Returns
/// ModelMetadata on success, error string on failure
async fn fetch_model_info(
    model_name: &str,
    endpoint: Option<&str>,
) -> Result<ModelMetadata, String> {
    let client = Client::new();
    let base_url = endpoint.unwrap_or("http://localhost:11434");
    let url = format!("{}/api/show", base_url);

    let payload = serde_json::json!({
        "name": model_name,
        "verbose": true
    });

    let response = client
        .post(&url)
        .json(&payload)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                format!("Request timed out while fetching metadata for {}", model_name)
            } else if e.is_connect() {
                format!("Cannot connect to {}. Ollama server may not be running.", base_url)
            } else {
                format!("Network error: {}", e)
            }
        })?;

    if !response.status().is_success() {
        // Try fallback based on model name
        return Ok(get_fallback_metadata(model_name));
    }

    let show_response: OllamaShowResponse = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse API response: {}", e))?;

    // Try to get context size from model_info (verbose mode) first
    let mut context_size = extract_context_from_model_info(&show_response.model_info, &show_response.details.family);

    // If not found in model_info, try parsing modelfile
    if context_size == ULTIMATE_FALLBACK {
        context_size = parse_num_ctx_from_modelfile(&show_response.modelfile);
    }

    // If still not found, try family-based fallback
    if context_size == ULTIMATE_FALLBACK {
        let family = if !show_response.details.family.is_empty() {
            &show_response.details.family
        } else {
            model_name
        };

        // Check if this model family has a known context size
        if let Some((_, size)) = DEFAULT_CONTEXT_SIZES
            .iter()
            .find(|(fam, _)| family.to_lowercase().contains(fam))
        {
            log::info!("No num_ctx in modelfile for {}, using family-based default: {} tokens",
            model_name,
            size);
            context_size = *size;
        }
    }

    Ok(ModelMetadata {
        name: model_name.to_string(),
        context_size,
        parameter_count: show_response.details.parameter_size,
        family: show_response.details.family,
    })
}

/// Extract context size from model_info (verbose mode)
///
/// # Arguments
/// * `model_info` - The model_info HashMap from /api/show with verbose=true
/// * `family` - The model family name
///
/// # Returns
/// Context size in tokens, or ULTIMATE_FALLBACK if not found
fn extract_context_from_model_info(
    model_info: &std::collections::HashMap<String, serde_json::Value>,
    family: &str,
) -> usize {
    // Try to find context_length key with family prefix
    // Examples: "gemma3.context_length", "llama.context_length", etc.
    let possible_keys = vec![
        format!("{}.context_length", family),
        format!("{}.context_size", family),
        "context_length".to_string(),
        "context_size".to_string(),
    ];

    for key in possible_keys {
        if let Some(value) = model_info.get(&key) {
            if let Some(ctx) = value.as_u64() {
                log::info!("Found context size in model_info[{}]: {} tokens", key, ctx);
                return ctx as usize;
            }
        }
    }

    ULTIMATE_FALLBACK
}

/// Parse num_ctx parameter from Ollama modelfile
///
/// # Arguments
/// * `modelfile` - The modelfile string from /api/show response
///
/// # Returns
/// Context size in tokens, defaults to 4000 if not found
fn parse_num_ctx_from_modelfile(modelfile: &str) -> usize {
    // Regex to match: PARAMETER num_ctx <number>
    static RE: Lazy<Regex> = Lazy::new(|| {
        Regex::new(r"PARAMETER\s+num_ctx\s+(\d+)").expect("Invalid regex pattern")
    });

    RE.captures(modelfile)
        .and_then(|caps| caps.get(1))
        .and_then(|m| m.as_str().parse::<usize>().ok())
        .unwrap_or_else(|| {
            log::debug!("num_ctx not found in modelfile, using default {}",
            ULTIMATE_FALLBACK);
            ULTIMATE_FALLBACK
        })
}

/// Get fallback metadata based on model name pattern matching
///
/// # Arguments
/// * `model_name` - Name of the model
///
/// # Returns
/// ModelMetadata with estimated context size
fn get_fallback_metadata(model_name: &str) -> ModelMetadata {
    let model_lower = model_name.to_lowercase();

    // Try to match against known model families
    let context_size = DEFAULT_CONTEXT_SIZES
        .iter()
        .find(|(family, _)| model_lower.contains(family))
        .map(|(_, size)| *size)
        .unwrap_or(ULTIMATE_FALLBACK);

    // Extract family name from model name (first part before colon or hyphen)
    let family = model_name
        .split(':')
        .next()
        .or_else(|| model_name.split('-').next())
        .unwrap_or("unknown")
        .to_string();

    log::warn!("Using fallback metadata for {}: context_size={}",
    model_name,
    context_size);

    ModelMetadata {
        name: model_name.to_string(),
        context_size,
        parameter_count: "unknown".to_string(),
        family,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn serve_once(status: &str, body: &str) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let body = body.to_owned();
        let status = status.to_owned();
        tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = [0_u8; 2048];
            let _ = stream.read(&mut request).await;
            let response = format!(
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
        });
        format!("http://{address}")
    }

    #[test]
    fn test_parse_num_ctx_standard() {
        let modelfile = "FROM /path/to/model\nPARAMETER num_ctx 8192\nPARAMETER temperature 0.7";
        assert_eq!(parse_num_ctx_from_modelfile(modelfile), 8192);
    }

    #[test]
    fn test_parse_num_ctx_with_spaces() {
        let modelfile = "PARAMETER   num_ctx   16384";
        assert_eq!(parse_num_ctx_from_modelfile(modelfile), 16384);
    }

    #[test]
    fn test_parse_num_ctx_missing() {
        let modelfile = "PARAMETER temperature 0.7\nPARAMETER top_p 0.9";
        assert_eq!(parse_num_ctx_from_modelfile(modelfile), ULTIMATE_FALLBACK);
    }

    #[test]
    fn test_parse_num_ctx_multiple_params() {
        let modelfile = "PARAMETER temperature 0.7\nPARAMETER num_ctx 32768\nPARAMETER top_k 40";
        assert_eq!(parse_num_ctx_from_modelfile(modelfile), 32768);
    }

    #[test]
    fn test_fallback_metadata_llama() {
        let metadata = get_fallback_metadata("llama3.2:1b");
        assert_eq!(metadata.context_size, 4096);
        assert_eq!(metadata.name, "llama3.2:1b");
    }

    #[test]
    fn test_fallback_metadata_mistral() {
        let metadata = get_fallback_metadata("mistral:7b");
        assert_eq!(metadata.context_size, 8192);
    }

    #[test]
    fn test_fallback_metadata_unknown() {
        let metadata = get_fallback_metadata("unknown-model:latest");
        assert_eq!(metadata.context_size, ULTIMATE_FALLBACK);
    }

    #[test]
    fn test_fallback_metadata_phi() {
        let metadata = get_fallback_metadata("phi4:latest");
        assert_eq!(metadata.context_size, 2048);
    }

    #[test]
    fn context_extraction_uses_family_then_generic_keys_and_ignores_invalid_values() {
        let model_info = HashMap::from([
            ("llama.context_length".into(), serde_json::Value::String("invalid".into())),
            ("llama.context_size".into(), serde_json::json!(12_288)),
            ("context_length".into(), serde_json::json!(16_384)),
        ]);
        assert_eq!(extract_context_from_model_info(&model_info, "llama"), 12_288);

        let generic = HashMap::from([("context_length".into(), serde_json::json!(6_144))]);
        assert_eq!(extract_context_from_model_info(&generic, "unknown"), 6_144);
        assert_eq!(extract_context_from_model_info(&HashMap::new(), "unknown"), ULTIMATE_FALLBACK);
    }

    #[tokio::test]
    async fn fetches_verbose_metadata_and_uses_modelfile_and_family_fallbacks() {
        let endpoint = serve_once(
            "200 OK",
            r#"{"modelfile":"FROM llama\nPARAMETER num_ctx 8192\n","details":{"family":"llama","parameter_size":"8B"},"model_info":{"llama.context_length":32768}}"#,
        )
        .await;
        let metadata = fetch_model_info("llama3:8b", Some(&endpoint)).await.unwrap();
        assert_eq!(metadata.context_size, 32_768);
        assert_eq!(metadata.parameter_count, "8B");
        assert_eq!(metadata.family, "llama");

        let endpoint = serve_once(
            "200 OK",
            r#"{"modelfile":"FROM qwen\nPARAMETER num_ctx 12288\n","details":{"family":"","parameter_size":"4B"},"model_info":{}}"#,
        )
        .await;
        let from_modelfile = fetch_model_info("qwen3:4b", Some(&endpoint)).await.unwrap();
        assert_eq!(from_modelfile.context_size, 12_288);
        assert_eq!(from_modelfile.family, "");

        let endpoint = serve_once(
            "200 OK",
            r#"{"modelfile":"FROM qwen\n","details":{"family":"qwen","parameter_size":"7B"},"model_info":{}}"#,
        )
        .await;
        assert_eq!(fetch_model_info("qwen:7b", Some(&endpoint)).await.unwrap().context_size, 8_192);

        let endpoint = serve_once(
            "404 Not Found",
            r#"{"error":"model missing"}"#,
        )
        .await;
        let fallback = fetch_model_info("mistral:7b", Some(&endpoint)).await.unwrap();
        assert_eq!(fallback.context_size, 8_192);
        assert_eq!(fallback.parameter_count, "unknown");
    }

    #[tokio::test]
    async fn metadata_fetch_errors_are_reported_and_cache_clear_refetches() {
        let endpoint = serve_once("200 OK", "not json").await;
        assert!(fetch_model_info("model", Some(&endpoint)).await.unwrap_err().contains("Failed to parse API response"));

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let closed_address = listener.local_addr().unwrap();
        drop(listener);
        let error = fetch_model_info("model", Some(&format!("http://{closed_address}"))).await.unwrap_err();
        assert!(error.contains("Cannot connect"));

        let cache = ModelMetadataCache::new(Duration::from_secs(30));
        let endpoint = serve_once(
            "200 OK",
            r#"{"modelfile":"","details":{"family":"phi","parameter_size":"3B"},"model_info":{"phi.context_length":4096}}"#,
        )
        .await;
        let first = cache.get_or_fetch("phi3:mini", Some(&endpoint)).await.unwrap();
        let cached = cache.get_or_fetch("phi3:mini", Some(&endpoint)).await.unwrap();
        assert_eq!(first.context_size, 4_096);
        assert_eq!(cached.name, first.name);
        cache.clear().await;
        assert!(cache.cache.read().await.is_empty());

        let refetch_endpoint = serve_once(
            "200 OK",
            r#"{"modelfile":"PARAMETER num_ctx 6144","details":{"family":"phi","parameter_size":"3B"},"model_info":{}}"#,
        )
        .await;
        let refetched = cache.get_or_fetch("phi3:mini", Some(&refetch_endpoint)).await.unwrap();
        assert_eq!(refetched.context_size, 6_144);
    }
}
