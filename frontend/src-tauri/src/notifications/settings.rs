// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};
use anyhow::{Result, anyhow};
use log::info as log_info;
use std::path::PathBuf;
use tauri::{AppHandle, Runtime};
use dirs;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationSettings {
    /// Enable recording lifecycle notifications (start/stop/pause/resume)
    pub recording_notifications: bool,

    /// Enable time-based meeting reminders
    pub time_based_reminders: bool,

    /// Enable meeting reminders based on calendar events
    pub meeting_reminders: bool,

    /// Respect system Do Not Disturb settings
    pub respect_do_not_disturb: bool,

    /// Enable notification sounds
    pub notification_sound: bool,

    /// System notification permission has been granted
    pub system_permission_granted: bool,

    /// User has completed the initial notification setup
    pub consent_given: bool,

    /// Manual DND mode (user-controlled)
    pub manual_dnd_mode: bool,

    /// Notification preferences for different types
    pub notification_preferences: NotificationPreferences,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationPreferences {
    /// Show recording started notifications
    pub show_recording_started: bool,

    /// Show recording stopped notifications
    pub show_recording_stopped: bool,

    /// Show recording paused notifications
    pub show_recording_paused: bool,

    /// Show recording resumed notifications
    pub show_recording_resumed: bool,

    /// Show transcription complete notifications
    pub show_transcription_complete: bool,

    /// Show meeting reminder notifications
    pub show_meeting_reminders: bool,

    /// Show system error notifications
    pub show_system_errors: bool,

    /// Minutes before meeting to show reminder (0 = disabled)
    pub meeting_reminder_minutes: Vec<u64>,
}

impl Default for NotificationSettings {
    fn default() -> Self {
        Self {
            recording_notifications: true,
            time_based_reminders: true,
            meeting_reminders: true,
            respect_do_not_disturb: true,
            notification_sound: true,
            system_permission_granted: false,
            consent_given: false,
            manual_dnd_mode: false,
            notification_preferences: NotificationPreferences::default(),
        }
    }
}

impl Default for NotificationPreferences {
    fn default() -> Self {
        Self {
            show_recording_started: false,
            show_recording_stopped: false,
            show_recording_paused: true,
            show_recording_resumed: true,
            show_transcription_complete: true,
            show_meeting_reminders: true,
            show_system_errors: true,
            meeting_reminder_minutes: vec![15, 5], // 15 minutes and 5 minutes before
        }
    }
}

/// Manages notification consent and user preferences
pub struct ConsentManager<R: Runtime> {
    #[allow(dead_code)] // Reserved for future functionality
    app_handle: AppHandle<R>,
    settings_path: PathBuf,
}

impl<R: Runtime> ConsentManager<R> {
    pub fn new(app_handle: AppHandle<R>) -> Result<Self> {
        let settings_path = Self::get_settings_path()?;

        Ok(Self {
            app_handle,
            settings_path,
        })
    }

    #[cfg(test)]
    pub(super) fn with_settings_path(app_handle: AppHandle<R>, settings_path: PathBuf) -> Self {
        Self {
            app_handle,
            settings_path,
        }
    }

    /// Get the path where notification settings are stored
    fn get_settings_path() -> Result<PathBuf> {
        let mut path = dirs::config_dir()
            .ok_or_else(|| anyhow!("Could not find config directory"))?;

        path.push("minomeet");
        path.push("notifications.json");

        // Ensure parent directory exists
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        Ok(path)
    }

    /// Load notification settings from disk
    pub async fn load_settings(&self) -> Result<NotificationSettings> {
        if !self.settings_path.exists() {
            log_info!("No notification settings file found, using defaults");
            return Ok(NotificationSettings::default());
        }

        let content = tokio::fs::read_to_string(&self.settings_path).await?;
        let settings: NotificationSettings = serde_json::from_str(&content)?;

        log_info!("Loaded notification settings from disk");
        Ok(settings)
    }

    /// Save notification settings to disk
    pub async fn save_settings(&self, settings: &NotificationSettings) -> Result<()> {
        let content = serde_json::to_string_pretty(settings)?;
        tokio::fs::write(&self.settings_path, content).await?;

        log_info!("Saved notification settings to disk");
        Ok(())
    }

    /// Check if the user has given consent for notifications
    pub async fn has_consent(&self) -> bool {
        match self.load_settings().await {
            Ok(settings) => settings.consent_given,
            Err(_) => false,
        }
    }

    /// Check if system notification permission has been granted
    pub async fn has_system_permission(&self) -> bool {
        match self.load_settings().await {
            Ok(settings) => settings.system_permission_granted,
            Err(_) => false,
        }
    }

    /// Set user consent for notifications
    pub async fn set_consent(&self, consent: bool) -> Result<()> {
        let mut settings = self.load_settings().await.unwrap_or_default();
        settings.consent_given = consent;
        self.save_settings(&settings).await?;

        log_info!("Updated notification consent: {}", consent);
        Ok(())
    }

    /// Set system permission status
    pub async fn set_system_permission(&self, granted: bool) -> Result<()> {
        let mut settings = self.load_settings().await.unwrap_or_default();
        settings.system_permission_granted = granted;
        self.save_settings(&settings).await?;

        log_info!("Updated system notification permission: {}", granted);
        Ok(())
    }

    /// Update specific notification preferences
    pub async fn update_preferences(&self, preferences: NotificationPreferences) -> Result<()> {
        let mut settings = self.load_settings().await.unwrap_or_default();
        settings.notification_preferences = preferences;
        self.save_settings(&settings).await?;

        log_info!("Updated notification preferences");
        Ok(())
    }

    /// Enable or disable Do Not Disturb mode
    pub async fn set_dnd_mode(&self, enabled: bool) -> Result<()> {
        let mut settings = self.load_settings().await.unwrap_or_default();
        settings.manual_dnd_mode = enabled;
        self.save_settings(&settings).await?;

        log_info!("Set manual DND mode: {}", enabled);
        Ok(())
    }

    /// Check if notifications should be shown (considering consent, permissions, and DND)
    pub async fn should_show_notifications(&self) -> bool {
        match self.load_settings().await {
            Ok(settings) => {
                settings.consent_given
                    && settings.system_permission_granted
                    && !settings.manual_dnd_mode
            }
            Err(_) => false,
        }
    }

    /// Initialize notification settings on first app launch
    pub async fn initialize_on_first_launch(&self) -> Result<NotificationSettings> {
        if self.settings_path.exists() {
            return self.load_settings().await;
        }

        log_info!("First launch detected, initializing notification settings");
        let default_settings = NotificationSettings::default();
        self.save_settings(&default_settings).await?;

        Ok(default_settings)
    }

    /// Get settings with migration if needed
    pub async fn get_settings_with_migration(&self) -> Result<NotificationSettings> {
        let settings = self.load_settings().await.unwrap_or_default();

        // Perform any necessary migrations here
        // For example, if we add new settings in the future

        self.save_settings(&settings).await?;
        Ok(settings)
    }
}

/// Get default notification settings
pub fn get_default_settings() -> NotificationSettings {
    NotificationSettings::default()
}

/// Validate notification settings
pub fn validate_settings(settings: &NotificationSettings) -> Result<()> {
    // Validate meeting reminder minutes
    for &minutes in &settings.notification_preferences.meeting_reminder_minutes {
        if minutes > 1440 { // More than 24 hours
            return Err(anyhow!("Meeting reminder cannot be more than 24 hours (1440 minutes)"));
        }
    }

    Ok(())
}

/// Merge settings with defaults (for handling partial updates)
pub fn merge_with_defaults(partial: NotificationSettings) -> NotificationSettings {
    let _defaults = NotificationSettings::default();

    NotificationSettings {
        recording_notifications: partial.recording_notifications,
        time_based_reminders: partial.time_based_reminders,
        meeting_reminders: partial.meeting_reminders,
        respect_do_not_disturb: partial.respect_do_not_disturb,
        notification_sound: partial.notification_sound,
        system_permission_granted: partial.system_permission_granted,
        consent_given: partial.consent_given,
        manual_dnd_mode: partial.manual_dnd_mode,
        notification_preferences: partial.notification_preferences,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        get_default_settings, merge_with_defaults, validate_settings, ConsentManager,
        NotificationPreferences, NotificationSettings,
    };

    fn temporary_settings_path() -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "minomeet-notification-settings-{}-{}.json",
            std::process::id(),
            uuid::Uuid::new_v4()
        ))
    }

    #[test]
    fn default_settings_validate_and_invalid_reminder_is_rejected() {
        let defaults = get_default_settings();
        assert!(defaults.recording_notifications);
        assert!(defaults.time_based_reminders);
        assert!(defaults.meeting_reminders);
        assert!(defaults.respect_do_not_disturb);
        assert!(defaults.notification_sound);
        assert!(!defaults.system_permission_granted);
        assert!(!defaults.consent_given);
        assert!(!defaults.manual_dnd_mode);
        assert_eq!(defaults.notification_preferences.meeting_reminder_minutes, [15, 5]);
        validate_settings(&defaults).unwrap();

        let mut invalid = defaults;
        invalid.notification_preferences.meeting_reminder_minutes = vec![1441];
        assert!(validate_settings(&invalid).unwrap_err().to_string().contains("1440 minutes"));
    }

    #[test]
    fn merge_preserves_all_supplied_notification_preferences() {
        let partial = NotificationSettings {
            recording_notifications: false,
            time_based_reminders: false,
            meeting_reminders: false,
            respect_do_not_disturb: false,
            notification_sound: false,
            system_permission_granted: true,
            consent_given: true,
            manual_dnd_mode: true,
            notification_preferences: NotificationPreferences {
                show_recording_started: true,
                show_recording_stopped: true,
                show_recording_paused: false,
                show_recording_resumed: false,
                show_transcription_complete: false,
                show_meeting_reminders: false,
                show_system_errors: false,
                meeting_reminder_minutes: vec![30],
            },
        };

        let merged = merge_with_defaults(partial);
        assert!(!merged.recording_notifications);
        assert!(!merged.time_based_reminders);
        assert!(!merged.meeting_reminders);
        assert!(!merged.respect_do_not_disturb);
        assert!(!merged.notification_sound);
        assert!(merged.system_permission_granted);
        assert!(merged.consent_given);
        assert!(merged.manual_dnd_mode);
        assert_eq!(merged.notification_preferences.meeting_reminder_minutes, [30]);
    }

    #[tokio::test]
    async fn consent_manager_loads_saves_and_falls_back_safely() {
        let app = tauri::test::mock_app();
        let path = temporary_settings_path();
        let manager = ConsentManager {
            app_handle: app.handle().clone(),
            settings_path: path.clone(),
        };

        assert!(!manager.has_consent().await);
        assert!(!manager.has_system_permission().await);
        assert!(!manager.should_show_notifications().await);
        let initialized = manager.initialize_on_first_launch().await.unwrap();
        assert!(!initialized.consent_given);
        assert_eq!(manager.load_settings().await.unwrap().notification_preferences.meeting_reminder_minutes, [15, 5]);

        manager.set_consent(true).await.unwrap();
        manager.set_system_permission(true).await.unwrap();
        assert!(manager.has_consent().await);
        assert!(manager.has_system_permission().await);
        assert!(manager.should_show_notifications().await);

        manager.set_dnd_mode(true).await.unwrap();
        assert!(!manager.should_show_notifications().await);
        manager.set_dnd_mode(false).await.unwrap();
        manager
            .update_preferences(NotificationPreferences {
                show_recording_started: true,
                ..NotificationPreferences::default()
            })
            .await
            .unwrap();
        let migrated = manager.get_settings_with_migration().await.unwrap();
        assert!(migrated.consent_given);
        assert!(migrated.system_permission_granted);
        assert!(migrated.notification_preferences.show_recording_started);
        assert_eq!(manager.initialize_on_first_launch().await.unwrap().consent_given, true);

        tokio::fs::write(&path, "not valid json").await.unwrap();
        assert!(manager.load_settings().await.is_err());
        assert!(!manager.has_consent().await);
        assert!(!manager.should_show_notifications().await);
        manager.set_consent(true).await.unwrap();
        assert!(manager.has_consent().await);

        tokio::fs::remove_file(path).await.unwrap();
    }
}
