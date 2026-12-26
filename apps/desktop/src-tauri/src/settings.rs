//! The Settings window, which the app menu's "Settings…" opens: a small window of its own with its own page
//! (settings.html). The page shows the task folder and the `plaintask` command's folder, and changes them through
//! the commands in main.rs. It also shows the config that connects an agent app.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const WINDOW: &str = "settings";

/// Shows the Settings window, opening it if it is not open.
pub fn open(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(WINDOW) {
        window.show()?;
        return window.set_focus();
    }
    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("settings.html".into()))
        .title("Settings")
        // macOS counts the 32-point title bar in this height: the page gets 520 by 688.
        .inner_size(520.0, 720.0)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        .build()?;
    Ok(())
}
