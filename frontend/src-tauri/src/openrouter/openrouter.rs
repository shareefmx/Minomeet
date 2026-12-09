// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};
use tauri::command;
use reqwest::blocking::Client;

#[derive(Debug, Serialize, Deserialize)]
pub struct OpenRouterModel {
    pub id: String,
    pub name: String,
    pub context_length: Option<u32>,
    pub prompt_price: Option<String>,
    pub completion_price: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OpenRouterApiModel {
    id: String,
    name: Option<String>,
    context_length: Option<u32>,
    #[serde(default)]
    top_provider: Option<TopProvider>,
    #[serde(default)]
    pricing: Option<Pricing>,
}

#[derive(Debug, Deserialize, Default)]
struct TopProvider {
    context_length: Option<u32>,
}

#[derive(Debug, Deserialize, Default)]
struct Pricing {
    prompt: Option<String>,
    completion: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OpenRouterResponse {
    data: Vec<OpenRouterApiModel>,
}

#[command]
pub fn get_openrouter_models() -> Result<Vec<OpenRouterModel>, String> {
    get_openrouter_models_from("https://openrouter.ai/api/v1/models")
}

fn get_openrouter_models_from(endpoint: &str) -> Result<Vec<OpenRouterModel>, String> {
    let client = Client::new();
    let response = client
        .get(endpoint)
        .send()
        .map_err(|e| format!("Failed to make HTTP request: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("HTTP request failed with status: {}", response.status()));
    }

    let api_response: OpenRouterResponse = response
        .json()
        .map_err(|e| format!("Failed to parse JSON response: {}", e))?;

    let models = api_response
        .data
        .into_iter()
        .map(|m| OpenRouterModel {
            id: m.id,
            name: m.name.unwrap_or_else(|| "Unknown".to_string()),
            context_length: m.top_provider
                .as_ref()
                .and_then(|tp| tp.context_length)
                .or(m.context_length),
            prompt_price: m.pricing.as_ref().and_then(|p| p.prompt.clone()),
            completion_price: m.pricing.as_ref().and_then(|p| p.completion.clone()),
        })
        .collect();

    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::get_openrouter_models_from;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    fn serve_once(status: &str, body: &str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let status = status.to_string();
        let body = body.to_string();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0_u8; 2048];
            let _ = stream.read(&mut request);
            let response = format!(
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).unwrap();
        });
        format!("http://{address}")
    }

    #[test]
    fn parses_model_catalog_and_uses_available_metadata_fallbacks() {
        let endpoint = serve_once(
            "200 OK",
            r#"{"data":[
                {"id":"vendor/model-a","name":"Model A","context_length":8000,"top_provider":{"context_length":12000},"pricing":{"prompt":"0.1","completion":"0.2"}},
                {"id":"vendor/model-b","context_length":4096,"top_provider":{},"pricing":{}}
            ]}"#,
        );
        let models = get_openrouter_models_from(&endpoint).unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "vendor/model-a");
        assert_eq!(models[0].name, "Model A");
        assert_eq!(models[0].context_length, Some(12_000));
        assert_eq!(models[0].prompt_price.as_deref(), Some("0.1"));
        assert_eq!(models[0].completion_price.as_deref(), Some("0.2"));
        assert_eq!(models[1].name, "Unknown");
        assert_eq!(models[1].context_length, Some(4_096));
        assert_eq!(models[1].prompt_price, None);
        assert_eq!(models[1].completion_price, None);
    }

    #[test]
    fn reports_http_parse_and_connection_failures() {
        let endpoint = serve_once("503 Service Unavailable", r#"{"error":"offline"}"#);
        assert!(get_openrouter_models_from(&endpoint).unwrap_err().contains("status: 503"));

        let endpoint = serve_once("200 OK", "not json");
        assert!(get_openrouter_models_from(&endpoint).unwrap_err().contains("Failed to parse JSON response"));

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        assert!(get_openrouter_models_from(&format!("http://{address}"))
            .unwrap_err()
            .contains("Failed to make HTTP request"));
    }
}
