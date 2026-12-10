// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;
use chrono::{DateTime, Utc};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalyticsConfig {
    pub api_key: String,
    pub host: Option<String>,
    pub enabled: bool,
}

impl Default for AnalyticsConfig {
    fn default() -> Self {
        Self {
            api_key: String::new(),
            host: None,
            enabled: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserSession {
    pub session_id: String,
    pub user_id: String,
    pub start_time: DateTime<Utc>,
    pub last_heartbeat: DateTime<Utc>,
    pub is_active: bool,
}

impl UserSession {
    pub fn new(user_id: String) -> Self {
        let now = Utc::now();
        Self {
            session_id: uuid::Uuid::new_v4().to_string(),
            user_id,
            start_time: now,
            last_heartbeat: now,
            is_active: true,
        }
    }

    pub fn duration_seconds(&self) -> i64 {
        Utc::now().signed_duration_since(self.start_time).num_seconds()
    }
}

pub struct AnalyticsClient {
    config: AnalyticsConfig,
    current_session: Arc<Mutex<Option<UserSession>>>,
    current_user_id: Arc<Mutex<Option<String>>>,
}

impl AnalyticsClient {
    pub async fn new(config: AnalyticsConfig) -> Self {
        Self {
            config,
            current_session: Arc::new(Mutex::new(None)),
            current_user_id: Arc::new(Mutex::new(None)),
        }
    }

    pub async fn identify(&self, user_id: String, _properties: Option<HashMap<String, String>>) -> Result<(), String> {
        let mut uid = self.current_user_id.lock().await;
        *uid = Some(user_id);
        Ok(())
    }

    pub async fn track_event(&self, event_name: &str, _properties: Option<HashMap<String, String>>) -> Result<(), String> {
        log::debug!("[Analytics] Event: {}", event_name);
        Ok(())
    }

    pub async fn start_session(&self, user_id: String) -> Result<String, String> {
        let session = UserSession::new(user_id);
        let sid = session.session_id.clone();
        let mut guard = self.current_session.lock().await;
        *guard = Some(session);
        Ok(sid)
    }

    pub async fn end_session(&self) -> Result<(), String> {
        let mut guard = self.current_session.lock().await;
        *guard = None;
        Ok(())
    }

    pub async fn track_daily_active_user(&self) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_user_first_launch(&self) -> Result<(), String> {
        Ok(())
    }

    pub async fn get_current_session(&self) -> Option<UserSession> {
        let guard = self.current_session.lock().await;
        guard.clone()
    }

    pub async fn is_session_active(&self) -> bool {
        let guard = self.current_session.lock().await;
        guard.as_ref().map_or(false, |s| s.is_active)
    }

    pub async fn track_meeting_started(&self, meeting_id: &str) -> Result<(), String> {
        log::debug!("[Analytics] Meeting started: {}", meeting_id);
        Ok(())
    }

    pub async fn track_recording_started(&self, meeting_id: &str) -> Result<(), String> {
        log::debug!("[Analytics] Recording started: {}", meeting_id);
        Ok(())
    }

    pub async fn track_recording_stopped(&self, meeting_id: &str, _duration_seconds: Option<u64>) -> Result<(), String> {
        log::debug!("[Analytics] Recording stopped: {}", meeting_id);
        Ok(())
    }

    pub async fn track_meeting_deleted(&self, _meeting_id: &str) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_settings_changed(&self, _setting_type: &str, _new_value: &str) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_app_started(&self, version: &str) -> Result<(), String> {
        log::debug!("[Analytics] App started: v{}", version);
        Ok(())
    }

    pub async fn track_feature_used(&self, feature_name: &str) -> Result<(), String> {
        log::debug!("[Analytics] Feature used: {}", feature_name);
        Ok(())
    }

    pub async fn track_summary_generation_started(&self, _model_provider: &str, _model_name: &str, _transcript_length: usize) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_summary_generation_completed(&self, _model_provider: &str, _model_name: &str, _success: bool, _duration_seconds: Option<u64>, _error_message: Option<&str>) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_summary_regenerated(&self, _model_provider: &str, _model_name: &str) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_model_changed(&self, _old_provider: &str, _old_model: &str, _new_provider: &str, _new_model: &str) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_custom_prompt_used(&self, _prompt_length: usize) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_meeting_ended(
        &self,
        _transcription_provider: &str,
        _transcription_model: &str,
        _summary_provider: &str,
        _summary_model: &str,
        _total_duration_seconds: Option<f64>,
        _active_duration_seconds: f64,
        _pause_duration_seconds: f64,
        _microphone_device_type: &str,
        _system_audio_device_type: &str,
        _chunks_processed: u64,
        _transcript_segments_count: u64,
        _had_fatal_error: bool,
    ) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_analytics_enabled(&self) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_analytics_disabled(&self) -> Result<(), String> {
        Ok(())
    }

    pub async fn track_analytics_transparency_viewed(&self) -> Result<(), String> {
        Ok(())
    }

    pub fn is_enabled(&self) -> bool {
        self.config.enabled
    }

    pub async fn set_user_properties(&self, _properties: HashMap<String, String>) -> Result<(), String> {
        Ok(())
    }
}

pub async fn create_analytics_client(config: AnalyticsConfig) -> AnalyticsClient {
    AnalyticsClient::new(config).await
}

#[cfg(test)]
mod tests {
    use super::{create_analytics_client, AnalyticsClient, AnalyticsConfig, UserSession};
    use std::collections::HashMap;

    #[tokio::test]
    async fn disabled_client_keeps_session_and_tracking_operations_local() {
        let config = AnalyticsConfig::default();
        assert!(config.api_key.is_empty());
        assert!(config.host.is_none());
        assert!(!config.enabled);

        let client = create_analytics_client(config).await;
        assert!(!client.is_enabled());
        assert!(!client.is_session_active().await);
        assert!(client.get_current_session().await.is_none());

        client.identify("local-user".into(), None).await.unwrap();
        client
            .set_user_properties(HashMap::from([("tier".into(), "free".into())]))
            .await
            .unwrap();
        client.track_event("opened", None).await.unwrap();
        client.track_app_started("1.0.0").await.unwrap();
        client.track_meeting_started("meeting-1").await.unwrap();
        client.track_recording_started("meeting-1").await.unwrap();
        client.track_recording_stopped("meeting-1", Some(12)).await.unwrap();
        client.track_meeting_deleted("meeting-1").await.unwrap();
        client.track_settings_changed("theme", "dark").await.unwrap();
        client.track_feature_used("summary").await.unwrap();
        client
            .track_summary_generation_started("local", "model", 80)
            .await
            .unwrap();
        client
            .track_summary_generation_completed("local", "model", true, Some(2), None)
            .await
            .unwrap();
        client.track_summary_regenerated("local", "model").await.unwrap();
        client
            .track_model_changed("local", "old", "local", "new")
            .await
            .unwrap();
        client.track_custom_prompt_used(20).await.unwrap();
        client
            .track_meeting_ended("whisper", "tiny", "local", "model", Some(10.0), 8.0, 2.0, "built-in", "none", 1, 2, false)
            .await
            .unwrap();
        client.track_analytics_enabled().await.unwrap();
        client.track_analytics_disabled().await.unwrap();
        client.track_analytics_transparency_viewed().await.unwrap();
        client.track_daily_active_user().await.unwrap();
        client.track_user_first_launch().await.unwrap();

        let session_id = client.start_session("local-user".into()).await.unwrap();
        assert!(!session_id.is_empty());
        assert!(client.is_session_active().await);
        let session = client.get_current_session().await.unwrap();
        assert_eq!(session.user_id, "local-user");
        assert!(session.is_active);
        assert!(session.duration_seconds() >= 0);
        assert!(!UserSession::new("second-user".into()).session_id.is_empty());

        client.end_session().await.unwrap();
        assert!(!client.is_session_active().await);
        assert!(client.get_current_session().await.is_none());

        let enabled_client = AnalyticsClient::new(AnalyticsConfig {
            api_key: "test-only".into(),
            host: Some("https://analytics.invalid".into()),
            enabled: true,
        })
        .await;
        assert!(enabled_client.is_enabled());
    }
}
