// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use std::sync::Arc;
use std::collections::HashMap;
use tauri::command;
use crate::analytics::{AnalyticsClient, AnalyticsConfig};

// Global analytics client
static ANALYTICS_CLIENT: std::sync::Mutex<Option<Arc<AnalyticsClient>>> = std::sync::Mutex::new(None);

#[command]
pub async fn init_analytics() -> Result<(), String> {
    let config = AnalyticsConfig {
        api_key: String::new(),
        host: None,
        enabled: false, // Default to false in Minomeet for user privacy
    };
    
    let client = Arc::new(AnalyticsClient::new(config).await);
    
    let mut guard = ANALYTICS_CLIENT.lock().unwrap();
    *guard = Some(client);
    
    Ok(())
}

#[command]
pub async fn disable_analytics() -> Result<(), String> {
    let mut guard = ANALYTICS_CLIENT.lock().unwrap();
    *guard = None;
    Ok(())
}

#[command]
pub async fn track_event(event_name: String, properties: Option<HashMap<String, String>>) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_event(&event_name, properties).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn identify_user(user_id: String, properties: Option<HashMap<String, String>>) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.identify(user_id, properties).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_meeting_started(meeting_id: String) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_meeting_started(&meeting_id).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_recording_started(meeting_id: String) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_recording_started(&meeting_id).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_recording_stopped(meeting_id: String, duration_seconds: Option<u64>) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_recording_stopped(&meeting_id, duration_seconds).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_meeting_deleted(meeting_id: String) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_meeting_deleted(&meeting_id).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_settings_changed(setting_type: String, new_value: String) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_settings_changed(&setting_type, &new_value).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_feature_used(feature_name: String) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_feature_used(&feature_name).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn is_analytics_enabled() -> bool {
    let guard = ANALYTICS_CLIENT.lock().unwrap();
    guard.as_ref().map_or(false, |client| client.is_enabled())
}

// Enhanced analytics commands
#[command]
pub async fn start_analytics_session(user_id: String) -> Result<String, String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.start_session(user_id).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn end_analytics_session() -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.end_session().await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_daily_active_user() -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_daily_active_user().await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_user_first_launch() -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_user_first_launch().await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

// Summary generation analytics commands
#[command]
pub async fn track_summary_generation_started(model_provider: String, model_name: String, transcript_length: usize) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_summary_generation_started(&model_provider, &model_name, transcript_length).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_summary_generation_completed(model_provider: String, model_name: String, success: bool, duration_seconds: Option<u64>, error_message: Option<String>) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_summary_generation_completed(&model_provider, &model_name, success, duration_seconds, error_message.as_deref()).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_summary_regenerated(model_provider: String, model_name: String) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_summary_regenerated(&model_provider, &model_name).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_model_changed(old_provider: String, old_model: String, new_provider: String, new_model: String) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.track_model_changed(&old_provider, &old_model, &new_provider, &new_model).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_custom_prompt_used(prompt_length: usize) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(client) = client {
        client.track_custom_prompt_used(prompt_length).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_meeting_ended(
    transcription_provider: String,
    transcription_model: String,
    summary_provider: String,
    summary_model: String,
    total_duration_seconds: Option<f64>,
    active_duration_seconds: f64,
    pause_duration_seconds: f64,
    microphone_device_type: String,
    system_audio_device_type: String,
    chunks_processed: u64,
    transcript_segments_count: u64,
    had_fatal_error: bool,
) -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(client) = client {
        client.track_meeting_ended(
            &transcription_provider,
            &transcription_model,
            &summary_provider,
            &summary_model,
            total_duration_seconds,
            active_duration_seconds,
            pause_duration_seconds,
            &microphone_device_type,
            &system_audio_device_type,
            chunks_processed,
            transcript_segments_count,
            had_fatal_error,
        ).await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

// Analytics consent tracking commands
#[command]
pub async fn track_analytics_enabled() -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(client) = client {
        client.track_analytics_enabled().await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_analytics_disabled() -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(client) = client {
        client.track_analytics_disabled().await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn track_analytics_transparency_viewed() -> Result<(), String> {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(client) = client {
        client.track_analytics_transparency_viewed().await
    } else {
        Err("Analytics client not initialized".to_string())
    }
}

#[command]
pub async fn is_analytics_session_active() -> bool {
    let client = {
        let guard = ANALYTICS_CLIENT.lock().unwrap();
        guard.as_ref().cloned()
    };
    
    if let Some(client) = client {
        client.is_session_active().await
    } else {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn analytics_commands_handle_uninitialized_and_initialized_client() {
        disable_analytics().await.unwrap();
        assert!(!is_analytics_enabled().await);
        assert!(!is_analytics_session_active().await);

        assert!(track_event("event".into(), None).await.is_err());
        assert!(identify_user("user".into(), None).await.is_err());
        assert!(track_meeting_started("meeting".into()).await.is_err());
        assert!(track_recording_started("meeting".into()).await.is_err());
        assert!(track_recording_stopped("meeting".into(), None).await.is_err());
        assert!(track_meeting_deleted("meeting".into()).await.is_err());
        assert!(track_settings_changed("theme".into(), "dark".into()).await.is_err());
        assert!(track_feature_used("summary".into()).await.is_err());
        assert!(start_analytics_session("user".into()).await.is_err());
        assert!(end_analytics_session().await.is_err());
        assert!(track_daily_active_user().await.is_err());
        assert!(track_user_first_launch().await.is_err());
        assert!(track_summary_generation_started("local".into(), "model".into(), 10).await.is_err());
        assert!(track_summary_generation_completed("local".into(), "model".into(), false, None, Some("offline".into())).await.is_err());
        assert!(track_summary_regenerated("local".into(), "model".into()).await.is_err());
        assert!(track_model_changed("local".into(), "old".into(), "local".into(), "new".into()).await.is_err());
        assert!(track_custom_prompt_used(20).await.is_err());
        assert!(track_meeting_ended(
            "whisper".into(), "tiny".into(), "local".into(), "model".into(), Some(10.0),
            8.0, 2.0, "built-in".into(), "none".into(), 1, 2, false,
        ).await.is_err());
        assert!(track_analytics_enabled().await.is_err());
        assert!(track_analytics_disabled().await.is_err());
        assert!(track_analytics_transparency_viewed().await.is_err());

        init_analytics().await.unwrap();
        assert!(!is_analytics_enabled().await, "analytics defaults to disabled for privacy");
        track_event("event".into(), Some(HashMap::from([("source".into(), "test".into())]))).await.unwrap();
        identify_user("user".into(), None).await.unwrap();
        track_meeting_started("meeting".into()).await.unwrap();
        track_recording_started("meeting".into()).await.unwrap();
        track_recording_stopped("meeting".into(), Some(10)).await.unwrap();
        track_meeting_deleted("meeting".into()).await.unwrap();
        track_settings_changed("theme".into(), "dark".into()).await.unwrap();
        track_feature_used("summary".into()).await.unwrap();
        let session_id = start_analytics_session("user".into()).await.unwrap();
        assert!(!session_id.is_empty());
        assert!(is_analytics_session_active().await);
        end_analytics_session().await.unwrap();
        assert!(!is_analytics_session_active().await);
        track_daily_active_user().await.unwrap();
        track_user_first_launch().await.unwrap();
        track_summary_generation_started("local".into(), "model".into(), 10).await.unwrap();
        track_summary_generation_completed("local".into(), "model".into(), true, Some(1), None).await.unwrap();
        track_summary_regenerated("local".into(), "model".into()).await.unwrap();
        track_model_changed("local".into(), "old".into(), "local".into(), "new".into()).await.unwrap();
        track_custom_prompt_used(20).await.unwrap();
        track_meeting_ended(
            "whisper".into(), "tiny".into(), "local".into(), "model".into(), Some(10.0),
            8.0, 2.0, "built-in".into(), "none".into(), 1, 2, false,
        ).await.unwrap();
        track_analytics_enabled().await.unwrap();
        track_analytics_disabled().await.unwrap();
        track_analytics_transparency_viewed().await.unwrap();
        disable_analytics().await.unwrap();
        assert!(track_event("after-disable".into(), None).await.is_err());
    }
}
