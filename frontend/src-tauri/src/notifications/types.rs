// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Notification {
    pub id: Option<String>,
    pub title: String,
    pub body: String,
    pub notification_type: NotificationType,
    pub priority: NotificationPriority,
    pub timeout: NotificationTimeout,
    pub icon: Option<String>,
    pub sound: bool,
    pub actions: Vec<NotificationAction>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum NotificationType {
    RecordingStarted,
    RecordingStopped,
    RecordingPaused,
    RecordingResumed,
    TranscriptionComplete,
    MeetingReminder(u64), // Duration in minutes
    SystemError(String),
    Test, // For testing notifications
}

impl NotificationType {
    pub fn log_label(&self) -> &'static str {
        match self {
            Self::RecordingStarted => "recording_started",
            Self::RecordingStopped => "recording_stopped",
            Self::RecordingPaused => "recording_paused",
            Self::RecordingResumed => "recording_resumed",
            Self::TranscriptionComplete => "transcription_complete",
            Self::MeetingReminder(_) => "meeting_reminder",
            Self::SystemError(_) => "system_error",
            Self::Test => "test",
        }
    }
}


#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum NotificationPriority {
    Low,
    Normal,
    High,
    Critical,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum NotificationTimeout {
    Never,
    Seconds(u64),
    Default,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationAction {
    pub id: String,
    pub title: String,
    pub action_type: NotificationActionType,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum NotificationActionType {
    Button,
    Reply,
}

impl Notification {
    pub fn new(title: impl Into<String>, body: impl Into<String>, notification_type: NotificationType) -> Self {
        Self {
            id: None,
            title: title.into(),
            body: body.into(),
            notification_type,
            priority: NotificationPriority::Normal,
            timeout: NotificationTimeout::Default,
            icon: None,
            sound: true,
            actions: vec![],
        }
    }

    pub fn with_priority(mut self, priority: NotificationPriority) -> Self {
        self.priority = priority;
        self
    }

    pub fn with_timeout(mut self, timeout: NotificationTimeout) -> Self {
        self.timeout = timeout;
        self
    }

    pub fn with_sound(mut self, sound: bool) -> Self {
        self.sound = sound;
        self
    }

    pub fn with_icon(mut self, icon: impl Into<String>) -> Self {
        self.icon = Some(icon.into());
        self
    }

    pub fn with_id(mut self, id: impl Into<String>) -> Self {
        self.id = Some(id.into());
        self
    }

    pub fn add_action(mut self, action: NotificationAction) -> Self {
        self.actions.push(action);
        self
    }
}

impl Default for NotificationPriority {
    fn default() -> Self {
        NotificationPriority::Normal
    }
}

impl Default for NotificationTimeout {
    fn default() -> Self {
        NotificationTimeout::Default
    }
}

// Helper functions for creating common notifications
impl Notification {
    pub fn recording_started(meeting_name: Option<String>) -> Self {
        let body = match meeting_name {
            Some(name) => format!("Recording started for meeting: {}", name),
            None => "Recording has started. Please inform others in the meeting that you are recording.".to_string(),
        };

        Notification::new("Minomeet", body, NotificationType::RecordingStarted)
            .with_priority(NotificationPriority::High)
            .with_timeout(NotificationTimeout::Seconds(5))
    }

    pub fn recording_stopped() -> Self {
        Notification::new(
            "Minomeet",
            "Recording has been stopped and saved",
            NotificationType::RecordingStopped
        )
        .with_priority(NotificationPriority::Normal)
        .with_timeout(NotificationTimeout::Seconds(3))
    }

    pub fn recording_paused() -> Self {
        Notification::new(
            "Minomeet",
            "Recording has been paused",
            NotificationType::RecordingPaused
        )
        .with_priority(NotificationPriority::Normal)
        .with_timeout(NotificationTimeout::Seconds(3))
    }

    pub fn recording_resumed() -> Self {
        Notification::new(
            "Minomeet",
            "Recording has been resumed",
            NotificationType::RecordingResumed
        )
        .with_priority(NotificationPriority::Normal)
        .with_timeout(NotificationTimeout::Seconds(3))
    }

    pub fn transcription_complete(file_path: Option<String>) -> Self {
        let body = match file_path {
            Some(path) => format!("Transcription completed and saved to: {}", path),
            None => "Transcription has been completed".to_string(),
        };

        Notification::new("Minomeet", body, NotificationType::TranscriptionComplete)
            .with_priority(NotificationPriority::Normal)
            .with_timeout(NotificationTimeout::Seconds(5))
    }

    pub fn meeting_reminder(minutes_until: u64, meeting_title: Option<String>) -> Self {
        let body = match meeting_title {
            Some(title) => format!("Meeting '{}' starts in {} minutes", title, minutes_until),
            None => format!("Meeting starts in {} minutes", minutes_until),
        };

        Notification::new("Minomeet", body, NotificationType::MeetingReminder(minutes_until))
            .with_priority(NotificationPriority::High)
            .with_timeout(NotificationTimeout::Seconds(10))
    }

    pub fn system_error(error: impl Into<String>) -> Self {
        let error_string = error.into();
        Notification::new(
            "Minomeet Error",
            error_string.clone(),
            NotificationType::SystemError(error_string)
        )
        .with_priority(NotificationPriority::Critical)
        .with_timeout(NotificationTimeout::Never)
    }

    pub fn test_notification() -> Self {
        Notification::new(
            "Minomeet",
            "This is a test notification to verify the system is working correctly",
            NotificationType::Test
        )
        .with_priority(NotificationPriority::Normal)
        .with_timeout(NotificationTimeout::Seconds(5))
    }
}

#[cfg(test)]
mod tests {
    use super::{
        Notification, NotificationAction, NotificationActionType, NotificationPriority,
        NotificationTimeout, NotificationType,
    };

    #[test]
    fn system_error_log_label_omits_payload() {
        assert_eq!(
            NotificationType::SystemError("SYSTEM_ERROR_SECRET".into()).log_label(),
            "system_error"
        );
    }

    #[test]
    fn notification_types_labels_builders_and_helpers_are_consistent() {
        let labels = [
            (NotificationType::RecordingStarted, "recording_started"),
            (NotificationType::RecordingStopped, "recording_stopped"),
            (NotificationType::RecordingPaused, "recording_paused"),
            (NotificationType::RecordingResumed, "recording_resumed"),
            (NotificationType::TranscriptionComplete, "transcription_complete"),
            (NotificationType::MeetingReminder(5), "meeting_reminder"),
            (NotificationType::SystemError("details".into()), "system_error"),
            (NotificationType::Test, "test"),
        ];
        for (notification_type, expected_label) in labels {
            assert_eq!(notification_type.log_label(), expected_label);
        }

        let defaults = Notification::new("Title", "Body", NotificationType::Test);
        assert!(defaults.id.is_none());
        assert_eq!(defaults.title, "Title");
        assert_eq!(defaults.body, "Body");
        assert!(defaults.sound);
        assert!(defaults.icon.is_none());
        assert!(defaults.actions.is_empty());
        assert!(matches!(defaults.priority, NotificationPriority::Normal));
        assert!(matches!(defaults.timeout, NotificationTimeout::Default));
        assert!(matches!(NotificationPriority::default(), NotificationPriority::Normal));
        assert!(matches!(NotificationTimeout::default(), NotificationTimeout::Default));

        let configured = defaults
            .with_id("notification-1")
            .with_icon("icon.png")
            .with_sound(false)
            .with_priority(NotificationPriority::Critical)
            .with_timeout(NotificationTimeout::Never)
            .add_action(NotificationAction {
                id: "reply".into(),
                title: "Reply".into(),
                action_type: NotificationActionType::Reply,
            });
        assert_eq!(configured.id.as_deref(), Some("notification-1"));
        assert_eq!(configured.icon.as_deref(), Some("icon.png"));
        assert!(!configured.sound);
        assert!(matches!(configured.priority, NotificationPriority::Critical));
        assert!(matches!(configured.timeout, NotificationTimeout::Never));
        assert_eq!(configured.actions.len(), 1);
        assert!(matches!(configured.actions[0].action_type, NotificationActionType::Reply));
        let button_action = NotificationActionType::Button;
        assert!(matches!(button_action, NotificationActionType::Button));

        let started_named = Notification::recording_started(Some("Planning".into()));
        assert!(started_named.body.contains("Planning"));
        assert!(matches!(started_named.priority, NotificationPriority::High));
        assert!(matches!(started_named.timeout, NotificationTimeout::Seconds(5)));
        let started_generic = Notification::recording_started(None);
        assert!(started_generic.body.contains("inform others"));
        assert!(Notification::recording_stopped().body.contains("stopped and saved"));
        assert!(Notification::recording_paused().body.contains("paused"));
        assert!(Notification::recording_resumed().body.contains("resumed"));
        assert!(Notification::transcription_complete(Some("/tmp/out.txt".into())).body.contains("/tmp/out.txt"));
        assert_eq!(Notification::transcription_complete(None).body, "Transcription has been completed");
        assert!(Notification::meeting_reminder(15, Some("Planning".into())).body.contains("'Planning'"));
        assert_eq!(Notification::meeting_reminder(5, None).body, "Meeting starts in 5 minutes");
        let error = Notification::system_error("disk full");
        assert_eq!(error.title, "Minomeet Error");
        assert_eq!(error.body, "disk full");
        assert!(matches!(error.priority, NotificationPriority::Critical));
        assert!(matches!(error.timeout, NotificationTimeout::Never));
        assert!(Notification::test_notification().body.contains("verify the system"));
    }
}
