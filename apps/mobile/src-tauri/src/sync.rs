use super::{check_link, write_file, TaskFolder};
use plaintask_sync::{
    sync_files,
    sync_store::{self, SyncGate},
    write_lock::{self, Held},
};
use std::{
    fs,
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{AppHandle, Manager, State};

static HELD: Mutex<Option<Held>> = Mutex::new(None);
static PAGE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static EXPIRED: AtomicBool = AtomicBool::new(false);

// The Swift expiration handler must unlock even if WebKit is already suspended.
#[no_mangle]
pub extern "C" fn plaintask_expire_lock() {
    EXPIRED.store(true, Ordering::SeqCst);
    reset_page();
}

pub fn reset_page() {
    PAGE.fetch_add(1, Ordering::SeqCst);
    release_write_lock();
}

#[no_mangle]
pub extern "C" fn plaintask_foreground() {
    EXPIRED.store(false, Ordering::SeqCst);
}

#[cfg(target_os = "ios")]
extern "C" {
    fn plaintask_exclude_backup(path: *const libc::c_char) -> bool;
    fn plaintask_is_ipad() -> bool;
    fn plaintask_begin_flush() -> u64;
    fn plaintask_end_flush(ticket: u64);
    fn plaintask_reload();
}

fn sync_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("sync");
    check_link(&dir)?;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&dir)
        .map_err(|e| e.to_string())?;
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    #[cfg(target_os = "ios")]
    {
        let path = std::ffi::CString::new(dir.as_os_str().as_encoded_bytes())
            .map_err(|e| e.to_string())?;
        if !unsafe { plaintask_exclude_backup(path.as_ptr()) } {
            return Err("Could not exclude Sync from backups.".into());
        }
    }
    Ok(dir)
}

fn acquire(folder: &Path) -> Result<Held, String> {
    let locks = folder
        .parent()
        .ok_or("Missing shared storage.")?
        .join("Locks");
    check_link(&locks)?;
    let path = locks.join("write.lock");
    check_link(&path)?;
    write_lock::acquire_at(&path, "app", 2000)
}

#[tauri::command]
pub async fn acquire_write_lock(state: State<'_, TaskFolder>) -> Result<(), String> {
    let page = PAGE.load(Ordering::SeqCst);
    check_active(page)?;
    let folder = state.get()?;
    tauri::async_runtime::spawn_blocking(move || {
        check_active(page)?;
        let held = acquire(&folder)?;
        let mut slot = HELD.lock().map_err(|e| e.to_string())?;
        check_active(page)?;
        *slot = Some(held);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn check_active(page: u64) -> Result<(), String> {
    if EXPIRED.load(Ordering::SeqCst) || page != PAGE.load(Ordering::SeqCst) {
        return Err("Open Plaintask to save changes.".into());
    }
    Ok(())
}

pub fn locked<T>(body: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let slot = HELD.lock().map_err(|e| e.to_string())?;
    if slot.is_none() {
        return Err("The task lock expired. Try again.".into());
    }
    body()
}

#[tauri::command]
pub fn release_write_lock() {
    write_lock::release_held(&HELD);
}

#[tauri::command]
pub fn read_root(state: State<'_, TaskFolder>) -> Result<Option<sync_files::RootFiles>, String> {
    sync_files::read_root(&state.get()?)
}

#[tauri::command]
pub fn sync_generation(gate: State<'_, SyncGate>) -> u64 {
    gate.generation()
}

#[tauri::command]
pub fn read_sync_record(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let dir = sync_dir(&app)?;
    if matches!(name.as_str(), "device.json" | "state.json") {
        check_link(&dir.join(&name))?;
    }
    sync_store::read_record(&dir, &name)
}

#[tauri::command]
pub fn write_sync_record(
    app: AppHandle,
    gate: State<'_, SyncGate>,
    generation: u64,
    name: String,
    text: String,
) -> Result<(), String> {
    gate.write_record(generation, &sync_dir(&app)?, &name, &text)
}

#[tauri::command]
pub fn publish_sync_status(
    app: AppHandle,
    gate: State<'_, SyncGate>,
    generation: u64,
    text: String,
) -> Result<(), String> {
    gate.publish_status(generation, &sync_dir(&app)?, &text)
}

#[tauri::command]
pub fn sign_out_sync(
    app: AppHandle,
    gate: State<'_, SyncGate>,
    reason: Option<String>,
    generation: Option<u64>,
) -> Result<(), String> {
    let dir = sync_dir(&app)?;
    match generation {
        Some(g) => gate.sign_out_from(&dir, &dir, reason.as_deref(), g),
        None => gate.sign_out(&dir, &dir, reason.as_deref()),
    }
}

#[tauri::command]
pub fn sync_scan(
    state: State<'_, TaskFolder>,
    gate: State<'_, SyncGate>,
    generation: u64,
) -> Result<Option<Vec<sync_files::SyncEntry>>, String> {
    gate.read(generation, || sync_files::scan(&state.get()?))
}

#[tauri::command]
pub fn sync_read(
    state: State<'_, TaskFolder>,
    gate: State<'_, SyncGate>,
    generation: u64,
    path: String,
) -> Result<Option<String>, String> {
    gate.read(generation, || sync_files::read(&state.get()?, &path))
}

#[tauri::command]
pub fn sync_write(
    state: State<'_, TaskFolder>,
    gate: State<'_, SyncGate>,
    generation: u64,
    path: String,
    text: String,
) -> Result<(), String> {
    locked(|| gate.write_file(generation, &state.get()?, &path, &text, write_file))
}

#[tauri::command]
pub fn sync_remove(
    state: State<'_, TaskFolder>,
    gate: State<'_, SyncGate>,
    generation: u64,
    path: String,
) -> Result<(), String> {
    locked(|| gate.remove_file(generation, &state.get()?, &path))
}

#[tauri::command]
pub fn device_name() -> &'static str {
    #[cfg(target_os = "ios")]
    if unsafe { plaintask_is_ipad() } {
        return "iPad";
    }
    "iPhone"
}

#[tauri::command]
pub fn begin_background_flush() -> u64 {
    #[cfg(not(target_os = "ios"))]
    {
        0
    }
    #[cfg(target_os = "ios")]
    unsafe {
        plaintask_begin_flush()
    }
}

#[tauri::command]
pub fn end_background_flush(ticket: u64) {
    #[cfg(not(target_os = "ios"))]
    let _ = ticket;
    #[cfg(target_os = "ios")]
    unsafe {
        plaintask_end_flush(ticket)
    }
}

#[tauri::command]
pub fn reload_companions() {
    #[cfg(target_os = "ios")]
    unsafe {
        plaintask_reload()
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests;
