// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use super::defaults;
use super::types::Template;
use std::path::PathBuf;
use log::{debug, info, warn};
use once_cell::sync::Lazy;
use std::sync::RwLock;

// Global storage for the bundled templates directory path
static BUNDLED_TEMPLATES_DIR: Lazy<RwLock<Option<PathBuf>>> = Lazy::new(|| RwLock::new(None));

/// Set the bundled templates directory path (called once at app startup)
pub fn set_bundled_templates_dir(path: PathBuf) {
    info!("Bundled templates directory set to: {:?}", path);
    if let Ok(mut dir) = BUNDLED_TEMPLATES_DIR.write() {
        *dir = Some(path);
    }
}

/// Get the user's custom templates directory path
///
/// Returns the platform-specific application data directory for custom templates:
/// - macOS: ~/Library/Application Support/Minomeet/templates/
/// - Windows: %APPDATA%\Minomeet\templates\
/// - Linux: ~/.config/Minomeet/templates/
fn get_custom_templates_dir() -> Option<PathBuf> {
    let mut path = dirs::data_dir()?;
    path.push("Minomeet");
    path.push("templates");
    Some(path)
}

fn is_safe_template_id(template_id: &str) -> bool {
    !template_id.is_empty()
        && template_id.len() <= 128
        && !template_id.contains("..")
        && template_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Load a template from the bundled resources directory
///
/// # Arguments
/// * `template_id` - Template identifier (without .json extension)
///
/// # Returns
/// The template JSON content if found, None otherwise
fn load_bundled_template(template_id: &str) -> Option<String> {
    if !is_safe_template_id(template_id) {
        return None;
    }
    let bundled_dir = BUNDLED_TEMPLATES_DIR.read().ok()?.clone()?;
    let template_path = bundled_dir.join(format!("{}.json", template_id));

    debug!("Checking for bundled template at: {:?}", template_path);

    match std::fs::read_to_string(&template_path) {
        Ok(content) => {
            info!("Loaded bundled template '{}' from {:?}", template_id, template_path);
            Some(content)
        }
        Err(e) => {
            debug!("No bundled template '{}' found: {}", template_id, e);
            None
        }
    }
}

/// Load a template from the user's custom templates directory
///
/// # Arguments
/// * `template_id` - Template identifier (without .json extension)
///
/// # Returns
/// The template JSON content if found, None otherwise
fn load_custom_template(template_id: &str) -> Option<String> {
    if !is_safe_template_id(template_id) {
        return None;
    }
    let custom_dir = get_custom_templates_dir()?;
    let template_path = custom_dir.join(format!("{}.json", template_id));

    debug!("Checking for custom template at: {:?}", template_path);

    match std::fs::read_to_string(&template_path) {
        Ok(content) => {
            info!("Loaded custom template '{}' from {:?}", template_id, template_path);
            Some(content)
        }
        Err(e) => {
            debug!("No custom template '{}' found: {}", template_id, e);
            None
        }
    }
}

/// Load and parse a template by identifier
///
/// This function implements a fallback strategy:
/// 1. Check user's custom templates directory
/// 2. Check bundled resources directory (app templates)
/// 3. Fall back to built-in embedded templates
/// 4. Return error if not found in any location
///
/// # Arguments
/// * `template_id` - Template identifier (e.g., "daily_standup", "standard_meeting")
///
/// # Returns
/// Parsed and validated Template struct
pub fn normalize_template_id(raw: &str) -> String {
    let lower = raw.trim().to_lowercase();
    if lower.contains("standard") || lower.contains("mom") || lower.contains("default") || lower.is_empty() {
        return "standard_meeting".to_string();
    }
    if lower.contains("standup") || lower.contains("daily") {
        return "daily_standup".to_string();
    }
    if lower.contains("project") || lower.contains("sync") {
        return "project_sync".to_string();
    }
    if lower.contains("retro") {
        return "retrospective".to_string();
    }
    if lower.contains("sales") || lower.contains("client") {
        return "sales_marketing_client_ca".to_string();
    }
    if lower.contains("1-on-1") || lower.contains("one_on_one") || lower.contains("one on one") {
        return "1-on-1".to_string();
    }
    let sanitized: String = lower
        .replace([' ', '&', '-', '/', '\\'], "_")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .collect();
    if sanitized.is_empty() {
        "standard_meeting".to_string()
    } else {
        sanitized
    }
}

pub fn get_template(template_id: &str) -> Result<Template, String> {
    info!("Loading template: {}", template_id);
    let normalized = normalize_template_id(template_id);

    // Try custom template first, then bundled, then built-in
    let json_content = if let Some(custom_content) = load_custom_template(template_id).or_else(|| load_custom_template(&normalized)) {
        debug!("Using custom template for '{}'", template_id);
        custom_content
    } else if let Some(bundled_content) = load_bundled_template(template_id).or_else(|| load_bundled_template(&normalized)) {
        debug!("Using bundled template for '{}'", template_id);
        bundled_content
    } else if let Some(builtin_content) = defaults::get_builtin_template(template_id).or_else(|| defaults::get_builtin_template(&normalized)) {
        debug!("Using built-in template for '{}'", template_id);
        builtin_content.to_string()
    } else {
        return Err(format!(
            "Template '{}' not found. Available templates: {}",
            template_id,
            list_template_ids().join(", ")
        ));
    };

    // Parse and validate
    validate_and_parse_template(&json_content)
}

/// Validate and parse template JSON
///
/// # Arguments
/// * `json_content` - Raw JSON string
///
/// # Returns
/// Parsed and validated Template struct
pub fn validate_and_parse_template(json_content: &str) -> Result<Template, String> {
    let template: Template = serde_json::from_str(json_content)
        .map_err(|e| format!("Failed to parse template JSON: {}", e))?;

    template.validate()?;

    Ok(template)
}

/// List all available template identifiers
///
/// Returns a combined list of:
/// - Built-in template IDs
/// - Bundled template IDs (from app resources)
/// - Custom template IDs (from user's data directory)
pub fn list_template_ids() -> Vec<String> {
    let mut ids: Vec<String> = defaults::list_builtin_template_ids()
        .into_iter()
        .map(|s| s.to_string())
        .collect();

    // Add bundled templates if directory is set
    if let Ok(bundled_dir_lock) = BUNDLED_TEMPLATES_DIR.read() {
        if let Some(bundled_dir) = bundled_dir_lock.as_ref() {
            if bundled_dir.exists() {
                match std::fs::read_dir(bundled_dir) {
                    Ok(entries) => {
                        for entry in entries.flatten() {
                            if let Some(filename) = entry.file_name().to_str() {
                                if filename.ends_with(".json") {
                                    let id = filename.trim_end_matches(".json").to_string();
                                    if !ids.contains(&id) {
                                        ids.push(id);
                                    }
                                }
                            }
                        }
                    }
                    Err(e) => {
                        warn!("Failed to read bundled templates directory: {}", e);
                    }
                }
            }
        }
    }

    // Add custom templates if directory exists
    if let Some(custom_dir) = get_custom_templates_dir() {
        if custom_dir.exists() {
            match std::fs::read_dir(&custom_dir) {
                Ok(entries) => {
                    for entry in entries.flatten() {
                        if let Some(filename) = entry.file_name().to_str() {
                            if filename.ends_with(".json") {
                                let id = filename.trim_end_matches(".json").to_string();
                                if !ids.contains(&id) {
                                    ids.push(id);
                                }
                            }
                        }
                    }
                }
                Err(e) => {
                    warn!("Failed to read custom templates directory: {}", e);
                }
            }
        }
    }

    ids.sort();
    ids
}

/// List all available templates with their metadata
///
/// Returns a list of (id, name, description) tuples
pub fn list_templates() -> Vec<(String, String, String)> {
    let mut templates = Vec::new();

    for id in list_template_ids() {
        match get_template(&id) {
            Ok(template) => {
                templates.push((id, template.name, template.description));
            }
            Err(e) => {
                warn!("Failed to load template '{}': {}", id, e);
            }
        }
    }

    templates
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Mutex;

    static TEMPLATE_TEST_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn test_get_builtin_template() {
        let _guard = TEMPLATE_TEST_LOCK.lock().unwrap();
        let template = get_template("daily_standup");
        assert!(template.is_ok());

        let template = template.unwrap();
        assert_eq!(template.name, "Daily Standup");
        assert!(!template.sections.is_empty());
    }

    #[test]
    fn test_get_nonexistent_template() {
        let _guard = TEMPLATE_TEST_LOCK.lock().unwrap();
        let result = get_template("nonexistent_template");
        assert!(result.is_err());
    }

    #[test]
    fn test_list_template_ids() {
        let _guard = TEMPLATE_TEST_LOCK.lock().unwrap();
        let ids = list_template_ids();
        assert!(ids.contains(&"daily_standup".to_string()));
        assert!(ids.contains(&"standard_meeting".to_string()));
    }

    #[test]
    fn test_validate_invalid_json() {
        let _guard = TEMPLATE_TEST_LOCK.lock().unwrap();
        let result = validate_and_parse_template("invalid json");
        assert!(result.is_err());
    }

    #[test]
    fn normalizes_template_names_and_discovers_valid_bundled_resources() {
        let _guard = TEMPLATE_TEST_LOCK.lock().unwrap();
        assert_eq!(normalize_template_id("  MOM template "), "standard_meeting");
        assert_eq!(normalize_template_id("daily standup"), "daily_standup");
        assert_eq!(normalize_template_id("project/sync"), "project_sync");
        assert_eq!(normalize_template_id("retrospective"), "retrospective");
        assert_eq!(normalize_template_id("client sales"), "sales_marketing_client_ca");
        assert_eq!(normalize_template_id("one on one"), "1-on-1");
        assert_eq!(normalize_template_id("***"), "standard_meeting");
        assert_eq!(normalize_template_id("  Team & Launch  "), "team___launch");

        let directory = tempfile::tempdir().unwrap();
        fs::write(
            directory.path().join("coverage_template.json"),
            r#"{"name":"Coverage Template","description":"A bundled test template","sections":[{"title":"Summary","instruction":"Summarize the discussion","format":"paragraph"}]}"#,
        )
        .unwrap();
        fs::write(directory.path().join("broken.json"), "not json").unwrap();
        fs::write(directory.path().join("ignored.txt"), "not a template").unwrap();
        set_bundled_templates_dir(directory.path().to_path_buf());

        let bundled = get_template("coverage_template").unwrap();
        assert_eq!(bundled.name, "Coverage Template");
        let ids = list_template_ids();
        assert!(ids.contains(&"coverage_template".to_string()));
        assert!(ids.contains(&"broken".to_string()));
        assert!(!ids.contains(&"ignored".to_string()));
        assert!(get_template("broken").unwrap_err().contains("Failed to parse template JSON"));
        assert!(get_template("../outside").is_err());

        let templates = list_templates();
        assert!(templates.iter().any(|(id, name, _)| id == "coverage_template" && name == "Coverage Template"));
        assert!(!templates.iter().any(|(id, _, _)| id == "broken"));
    }
}
