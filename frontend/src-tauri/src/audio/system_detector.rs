// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

#[cfg(target_os = "macos")]
use std::time::{Duration, Instant};

#[cfg(target_os = "macos")]
use cidre::{core_audio as ca, os};

/// Event types for system audio detection
#[derive(Debug, Clone)]
pub enum SystemAudioEvent {
    SystemAudioStarted(Vec<String>), // List of apps using system audio
    SystemAudioStopped,
}

pub type SystemAudioCallback = std::sync::Arc<dyn Fn(SystemAudioEvent) + Send + Sync + 'static>;

pub fn new_system_audio_callback<F>(f: F) -> SystemAudioCallback
where
    F: Fn(SystemAudioEvent) + Send + Sync + 'static,
{
    std::sync::Arc::new(f)
}

/// Background task manager for system audio detection
#[derive(Default)]
pub struct BackgroundTask {
    handle: Option<tokio::task::JoinHandle<()>>,
    stop_sender: Option<tokio::sync::oneshot::Sender<()>>,
}

impl BackgroundTask {
    pub fn start<F>(&mut self, task: F)
    where
        F: FnOnce(
                std::sync::Arc<std::sync::atomic::AtomicBool>,
                tokio::sync::oneshot::Receiver<()>,
            ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send>>
            + Send
            + 'static,
    {
        if self.handle.is_some() {
            return; // Already running
        }

        let (stop_tx, stop_rx) = tokio::sync::oneshot::channel();
        let running = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(true));
        let running_clone = running.clone();

        let handle = tokio::spawn(async move {
            task(running_clone, stop_rx).await;
        });

        self.handle = Some(handle);
        self.stop_sender = Some(stop_tx);
    }

    pub fn stop(&mut self) {
        if let Some(sender) = self.stop_sender.take() {
            let _ = sender.send(());
        }

        if let Some(handle) = self.handle.take() {
            handle.abort();
        }
    }
}

impl Drop for BackgroundTask {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Detects system audio usage on macOS
#[cfg(target_os = "macos")]
pub struct MacOSSystemAudioDetector {
    background: BackgroundTask,
}

#[cfg(target_os = "macos")]
impl Default for MacOSSystemAudioDetector {
    fn default() -> Self {
        Self {
            background: BackgroundTask::default(),
        }
    }
}

#[cfg(target_os = "macos")]
const DEVICE_IS_RUNNING_SOMEWHERE: ca::PropAddr = ca::PropAddr {
    selector: ca::PropSelector::DEVICE_IS_RUNNING_SOMEWHERE,
    scope: ca::PropScope::GLOBAL,
    element: ca::PropElement::MAIN,
};

#[cfg(target_os = "macos")]
struct DetectorState {
    last_state: bool,
    last_change: Instant,
    debounce_duration: Duration,
}

#[cfg(target_os = "macos")]
impl DetectorState {
    fn new() -> Self {
        Self {
            last_state: false,
            last_change: Instant::now(),
            debounce_duration: Duration::from_millis(500),
        }
    }

    fn should_trigger(&mut self, new_state: bool) -> bool {
        let now = Instant::now();

        if new_state == self.last_state {
            return false;
        }
        if now.duration_since(self.last_change) < self.debounce_duration {
            return false;
        }

        self.last_state = new_state;
        self.last_change = now;
        true
    }
}

#[cfg(target_os = "macos")]
impl MacOSSystemAudioDetector {
    pub fn start(&mut self, callback: SystemAudioCallback) {
        self.background.start(|running, mut stop_rx| {
            Box::pin(async move {
                let (tx, mut notify_rx) = tokio::sync::mpsc::channel(1);

                std::thread::spawn(move || {
                    let callback = std::sync::Arc::new(std::sync::Mutex::new(callback));
                    let current_device = std::sync::Arc::new(std::sync::Mutex::new(None::<ca::Device>));
                    let detector_state = std::sync::Arc::new(std::sync::Mutex::new(DetectorState::new()));

                    let callback_for_device = callback.clone();
                    let current_device_for_device = current_device.clone();
                    let detector_state_for_device = detector_state.clone();

                    extern "C-unwind" fn device_listener(
                        _obj_id: ca::Obj,
                        number_addresses: u32,
                        addresses: *const ca::PropAddr,
                        client_data: *mut (),
                    ) -> os::Status {
                        if client_data.is_null() {
                            return os::Status::NO_ERR;
                        }
                        // SAFETY: `client_data` points to the heap-allocated listener context tuple
                        // that remains valid until the property listener is unregistered.
                        let data = unsafe {
                            &*(client_data as *const (
                                std::sync::Arc<std::sync::Mutex<SystemAudioCallback>>,
                                std::sync::Arc<std::sync::Mutex<Option<ca::Device>>>,
                                std::sync::Arc<std::sync::Mutex<DetectorState>>,
                            ))
                        };
                        let callback = &data.0;
                        let state = &data.2;

                        if addresses.is_null() || number_addresses == 0 {
                            return os::Status::NO_ERR;
                        }
                        // SAFETY: CoreAudio supplies a valid non-null `addresses` buffer of `number_addresses` elements.
                        let addresses = unsafe { std::slice::from_raw_parts(addresses, number_addresses as usize) };

                        for addr in addresses {
                            if addr.selector == ca::PropSelector::DEVICE_IS_RUNNING_SOMEWHERE {
                                if let Ok(device) = ca::System::default_output_device() {
                                    if let Ok(is_running) = device.prop::<u32>(&DEVICE_IS_RUNNING_SOMEWHERE) {
                                        let system_audio_active = is_running != 0;

                                        if let Ok(mut state_guard) = state.lock() {
                                            if state_guard.should_trigger(system_audio_active) {
                                                if system_audio_active {
                                                    let cb = callback.clone();
                                                    std::thread::spawn(move || {
                                                        let apps = list_system_audio_using_apps();

                                                        if let Ok(guard) = cb.lock() {
                                                            let event = SystemAudioEvent::SystemAudioStarted(apps);
                                                            (*guard)(event);
                                                        }
                                                    });
                                                } else {
                                                    if let Ok(guard) = callback.lock() {
                                                        let event = SystemAudioEvent::SystemAudioStopped;
                                                        (*guard)(event);
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        os::Status::NO_ERR
                    }

                    extern "C-unwind" fn system_listener(
                        _obj_id: ca::Obj,
                        number_addresses: u32,
                        addresses: *const ca::PropAddr,
                        client_data: *mut (),
                    ) -> os::Status {
                        if client_data.is_null() {
                            return os::Status::NO_ERR;
                        }
                        // SAFETY: `client_data` points to the live listener tuple while registered with CoreAudio.
                        let data = unsafe {
                            &*(client_data as *const (
                                std::sync::Arc<std::sync::Mutex<SystemAudioCallback>>,
                                std::sync::Arc<std::sync::Mutex<Option<ca::Device>>>,
                                std::sync::Arc<std::sync::Mutex<DetectorState>>,
                                *mut (),
                            ))
                        };
                        let current_device = &data.1;
                        let state = &data.2;
                        let device_listener_data = data.3;

                        if addresses.is_null() || number_addresses == 0 {
                            return os::Status::NO_ERR;
                        }
                        // SAFETY: CoreAudio guarantees `addresses` points to `number_addresses` initialized `ca::PropAddr` items.
                        let addresses = unsafe { std::slice::from_raw_parts(addresses, number_addresses as usize) };

                        for addr in addresses {
                            if addr.selector == ca::PropSelector::HW_DEFAULT_OUTPUT_DEVICE {
                                if let Ok(mut device_guard) = current_device.lock() {
                                    if let Some(old_device) = device_guard.take() {
                                        let _ = old_device.remove_prop_listener(
                                            &DEVICE_IS_RUNNING_SOMEWHERE,
                                            device_listener,
                                            device_listener_data,
                                        );
                                    }

                                    if let Ok(new_device) = ca::System::default_output_device() {
                                        let system_audio_active = if let Ok(is_running) = new_device.prop::<u32>(&DEVICE_IS_RUNNING_SOMEWHERE) {
                                            is_running != 0
                                        } else {
                                            false
                                        };

                                        if new_device
                                            .add_prop_listener(
                                                &DEVICE_IS_RUNNING_SOMEWHERE,
                                                device_listener,
                                                device_listener_data,
                                            )
                                            .is_ok()
                                        {
                                            *device_guard = Some(new_device);

                                            if let Ok(mut state_guard) = state.lock() {
                                                if state_guard.should_trigger(system_audio_active) {
                                                    if system_audio_active {
                                                        let cb = data.0.clone();
                                                        std::thread::spawn(move || {
                                                            let apps = list_system_audio_using_apps();

                                                            if let Ok(callback_guard) = cb.lock() {
                                                                (*callback_guard)(SystemAudioEvent::SystemAudioStarted(apps));
                                                            }
                                                        });
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        os::Status::NO_ERR
                    }

                    let device_listener_data = Box::new((
                        callback_for_device.clone(),
                        current_device_for_device.clone(),
                        detector_state_for_device.clone(),
                    ));
                    let device_listener_ptr = Box::into_raw(device_listener_data) as *mut ();

                    let system_listener_data = Box::new((
                        callback.clone(),
                        current_device.clone(),
                        detector_state.clone(),
                        device_listener_ptr,
                    ));
                    let system_listener_ptr = Box::into_raw(system_listener_data) as *mut ();

                    if let Err(e) = ca::System::OBJ.add_prop_listener(
                        &ca::PropSelector::HW_DEFAULT_OUTPUT_DEVICE.global_addr(),
                        system_listener,
                        system_listener_ptr,
                    ) {
                        log::error!("adding_system_listener_failed: {:?}", e);
                    } else {
                        log::info!("adding_system_listener_success");
                    }

                    if let Ok(device) = ca::System::default_output_device() {
                        let system_audio_active = if let Ok(is_running) = device.prop::<u32>(&DEVICE_IS_RUNNING_SOMEWHERE) {
                            is_running != 0
                        } else {
                            false
                        };

                        if device
                            .add_prop_listener(
                                &DEVICE_IS_RUNNING_SOMEWHERE,
                                device_listener,
                                device_listener_ptr,
                            )
                            .is_ok()
                        {
                            log::info!("adding_device_listener_success");

                            if let Ok(mut device_guard) = current_device.lock() {
                                *device_guard = Some(device);
                            }

                            if let Ok(mut state_guard) = detector_state.lock() {
                                state_guard.last_state = system_audio_active;
                            }
                        } else {
                            log::error!("adding_device_listener_failed");
                        }
                    } else {
                        log::warn!("no_default_output_device_found");
                    }

                    let _ = tx.blocking_send(());

                    loop {
                        std::thread::park();
                    }
                });

                let _ = notify_rx.recv().await;

                loop {
                    tokio::select! {
                        _ = &mut stop_rx => {
                            break;
                        }
                        _ = tokio::time::sleep(tokio::time::Duration::from_millis(500)) => {
                            if !running.load(std::sync::atomic::Ordering::SeqCst) {
                                break;
                            }
                        }
                    }
                }
            })
        });
    }

    pub fn stop(&mut self) {
        self.background.stop();
    }
}

#[cfg(target_os = "macos")]
fn list_system_audio_using_apps() -> Vec<String> {
    match ca::System::processes() {
        Ok(processes) => {
            let mut apps = Vec::new();
            for process in processes {
                if process.is_running_output().unwrap_or(false) {
                    if let Ok(pid) = process.pid() {
                        if let Some(running_app) = cidre::ns::RunningApp::with_pid(pid) {
                            let name = running_app
                                .localized_name()
                                .map(|s| s.to_string())
                                .unwrap_or_else(|| format!("Process {}", pid));
                            apps.push(name);
                        }
                    }
                }
            }
            apps
        }
        Err(_) => Vec::new(),
    }
}

// Stub implementation for non-macOS platforms
#[cfg(not(target_os = "macos"))]
pub struct MacOSSystemAudioDetector;

#[cfg(not(target_os = "macos"))]
impl Default for MacOSSystemAudioDetector {
    fn default() -> Self {
        Self
    }
}

#[cfg(not(target_os = "macos"))]
impl MacOSSystemAudioDetector {
    pub fn start(&mut self, _callback: SystemAudioCallback) {
        log::warn!("System audio detection is only supported on macOS");
    }

    pub fn stop(&mut self) {}
}

/// Public interface for system audio detection
#[derive(Default)]
pub struct SystemAudioDetector {
    inner: MacOSSystemAudioDetector,
}

impl SystemAudioDetector {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn start(&mut self, callback: SystemAudioCallback) {
        self.inner.start(callback);
    }

    pub fn stop(&mut self) {
        self.inner.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{atomic::{AtomicUsize, Ordering}, Arc};

    #[tokio::test]
    async fn background_task_starts_once_and_stop_clears_its_handles() {
        let mut background = BackgroundTask::default();
        let starts = Arc::new(AtomicUsize::new(0));
        let first_starts = Arc::clone(&starts);
        background.start(move |_running, _stop_rx| {
            Box::pin(async move {
                first_starts.fetch_add(1, Ordering::SeqCst);
                std::future::pending::<()>().await;
            })
        });
        let handle_id = background.handle.as_ref().unwrap().id();

        let second_starts = Arc::clone(&starts);
        background.start(move |_running, _stop_rx| {
            Box::pin(async move {
                second_starts.fetch_add(1, Ordering::SeqCst);
            })
        });
        tokio::task::yield_now().await;
        assert_eq!(starts.load(Ordering::SeqCst), 1);
        assert_eq!(background.handle.as_ref().unwrap().id(), handle_id);

        background.stop();
        assert!(background.handle.is_none());
        assert!(background.stop_sender.is_none());
        background.stop();
    }

    #[test]
    fn callback_receives_system_audio_events() {
        let events = Arc::new(std::sync::Mutex::new(Vec::new()));
        let observed = Arc::clone(&events);
        let callback = new_system_audio_callback(move |event| {
            observed.lock().unwrap().push(event);
        });

        callback(SystemAudioEvent::SystemAudioStarted(vec!["browser".into()]));
        callback(SystemAudioEvent::SystemAudioStopped);
        let events = events.lock().unwrap();
        assert!(matches!(&events[0], SystemAudioEvent::SystemAudioStarted(apps) if apps == &["browser"]));
        assert!(matches!(events[1], SystemAudioEvent::SystemAudioStopped));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn detector_state_debounces_output_activity_changes() {
        let mut state = DetectorState::new();
        assert!(!state.should_trigger(false));

        state.last_change -= Duration::from_secs(1);
        assert!(state.should_trigger(true));
        assert!(!state.should_trigger(true));

        state.last_change -= Duration::from_secs(1);
        assert!(state.should_trigger(false));
        assert!(!state.should_trigger(false));
    }

    #[tokio::test]
    #[ignore] // Only run manually as it requires audio hardware
    async fn test_system_audio_detector() {
        let mut detector = SystemAudioDetector::new();
        detector.start(new_system_audio_callback(|event| {
            println!("System audio event: {:?}", event);
        }));

        tokio::time::sleep(tokio::time::Duration::from_secs(30)).await;
        detector.stop();
    }
}
