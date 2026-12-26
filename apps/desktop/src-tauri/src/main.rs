#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod about;
mod folder;
mod headless;
mod inbox_file;
mod link;
mod settings;
mod sync_files;
mod sync_store;
mod update;
#[cfg(feature = "verify")]
mod verify;
mod write_lock;

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
#[cfg(not(feature = "verify"))]
use tauri_plugin_dialog::DialogExt;

const SHOW_ANYWAY_AFTER: Duration = Duration::from_secs(2);

#[derive(Default)]
struct TaskFolder(Mutex<Option<PathBuf>>);

#[derive(Default)]
struct WriteLock(Mutex<Option<write_lock::Held>>);

impl TaskFolder {
    fn set(&self, folder: Option<PathBuf>) -> bool {
        let mut held = self.0.lock().expect("the task folder lock was poisoned");
        let changed = *held != folder;
        *held = folder;
        changed
    }
    fn get(&self) -> Result<PathBuf, String> {
        self.0.lock().expect("the task folder lock was poisoned").clone().ok_or_else(|| "No task folder is chosen yet.".to_string())
    }
}

fn set_task_folder(app: &AppHandle, folder: Option<PathBuf>) {
    app.state::<sync_store::SyncGate>().move_on_when(|| app.state::<TaskFolder>().set(folder));
}

/// True while scripts/measure-launch.mjs is timing a launch: the app then reports its milestones on stdout.
fn measuring() -> bool {
    std::env::var_os("PLAINTASK_MEASURE_LAUNCH").is_some()
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| format!("The app has no data folder: {e}"))
}

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    link::config_dir(&app.config().identifier)
}

/// Tells every window but `except` that the task folder changed, so each shows the new one.
fn announce(app: &AppHandle, folder: &std::path::Path, except: Option<&str>) -> Result<(), String> {
    for label in app.webview_windows().keys().filter(|label| Some(label.as_str()) != except) {
        app.emit_to(label.as_str(), "folder-changed", folder.display().to_string()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Tells `plaintask link` which folder the app uses. The app works without it, so a failure is logged, not shown.
fn publish(app: &AppHandle, folder: &std::path::Path) {
    if let Err(e) = config_dir(app).and_then(|dir| link::publish(&dir, folder)) {
        eprintln!("plaintask: {e}");
    }
}

#[tauri::command]
async fn folder(app: AppHandle) -> Result<Option<String>, String> {
    let found = match std::env::var_os("PLAINTASK_ROOT") {
        Some(root) => Some(PathBuf::from(root)),
        None => {
            let recalled = folder::recall(&data_dir(&app)?)?;
            if let Some(path) = &recalled {
                publish(&app, path);
            }
            recalled
        }
    };
    set_task_folder(&app, found.clone());
    Ok(found.map(|path| path.display().to_string()))
}

/// The folder panel. A verification build is headless, so it refuses: the panel is a macOS window the page cannot hide.
#[cfg(feature = "verify")]
#[tauri::command]
fn choose_folder(app: AppHandle, window: tauri::WebviewWindow, start: Option<String>) -> Result<Option<String>, String> {
    let _ = (app, window, start);
    Err("A verification build does not open the folder panel. Use the checking-desktop-app skill.".into())
}

#[cfg(not(feature = "verify"))]
#[tauri::command]
async fn choose_folder(app: AppHandle, window: tauri::WebviewWindow, start: Option<String>) -> Result<Option<String>, String> {
    let mut panel = app.dialog().file().set_parent(&window).set_title("Choose a folder for your tasks").set_can_create_directories(true);
    if let Some(start) = start {
        panel = panel.set_directory(start);
    }
    let picked = panel.blocking_pick_folder();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    folder::remember(&data_dir(&app)?, &path)?;
    set_task_folder(&app, Some(path.clone()));
    publish(&app, &path);
    announce(&app, &path, Some(window.label()))?;
    Ok(Some(path.display().to_string()))
}

/// The `plaintask` command's saved folder, which the page offers when the app has none.
#[tauri::command]
fn cli_folder(app: AppHandle) -> Result<Option<String>, String> {
    Ok(link::cli_folder(&config_dir(&app)?).map(|path| path.display().to_string()))
}

/// The task folder as it is now, for the Settings window. Unlike `folder` it recalls nothing.
#[tauri::command]
async fn task_folder(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    Ok(state.get().ok().map(|path| path.display().to_string()))
}

/// Makes the app's task folder the `plaintask` command's saved folder, and resolves with it.
#[tauri::command]
async fn link_cli(app: AppHandle, state: State<'_, TaskFolder>) -> Result<String, String> {
    let path = state.get()?;
    link::link_cli(&config_dir(&app)?, &path)?;
    Ok(path.display().to_string())
}

/// A folder opened with the app, as `plaintask link` does with `open`, becomes its task folder. macOS gives the
/// sandboxed app access to what is opened with it, as it does for a pick in the folder panel.
fn open_folder(app: &AppHandle, path: PathBuf) -> Result<(), String> {
    folder::remember(&data_dir(app)?, &path)?;
    set_task_folder(app, Some(path.clone()));
    publish(app, &path);
    announce(app, &path, None)
}

#[tauri::command]
async fn read_inbox(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    inbox_file::read(&state.get()?)
}

#[tauri::command]
async fn write_inbox(state: State<'_, TaskFolder>, text: String) -> Result<bool, String> {
    inbox_file::write(&state.get()?, &text)
}

#[tauri::command]
async fn remove_inbox(state: State<'_, TaskFolder>) -> Result<(), String> {
    inbox_file::remove_named(&state.get()?, inbox_file::FILE_NAME)
}

#[tauri::command]
async fn read_tasks(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    inbox_file::read_named(&state.get()?, inbox_file::TASKS_FILE_NAME)
}

#[tauri::command]
async fn write_tasks(state: State<'_, TaskFolder>, text: String) -> Result<bool, String> {
    inbox_file::write_named(&state.get()?, inbox_file::TASKS_FILE_NAME, &text)
}

#[tauri::command]
async fn remove_tasks(state: State<'_, TaskFolder>) -> Result<(), String> {
    inbox_file::remove_named(&state.get()?, inbox_file::TASKS_FILE_NAME)
}

#[tauri::command]
async fn read_trash(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    inbox_file::read_named(&state.get()?, inbox_file::TRASH_FILE_NAME)
}

#[tauri::command]
async fn write_trash(state: State<'_, TaskFolder>, text: String) -> Result<bool, String> {
    inbox_file::write_named(&state.get()?, inbox_file::TRASH_FILE_NAME, &text)
}

#[tauri::command]
async fn remove_trash(state: State<'_, TaskFolder>) -> Result<(), String> {
    inbox_file::remove_named(&state.get()?, inbox_file::TRASH_FILE_NAME)
}

/// The names of the files beside Inbox.md, for the page to find conflict copies in. None when the folder is gone.
#[tauri::command]
async fn read_root(state: State<'_, TaskFolder>) -> Result<Option<inbox_file::RootFiles>, String> {
    inbox_file::read_root(&state.get()?)
}

#[tauri::command]
async fn sync_scan(state: State<'_, TaskFolder>, gate: State<'_, sync_store::SyncGate>, generation: u64) -> Result<Option<Vec<sync_files::SyncEntry>>, String> {
    gate.read(generation, || sync_files::scan(&state.get()?))
}

#[tauri::command]
async fn sync_read(state: State<'_, TaskFolder>, gate: State<'_, sync_store::SyncGate>, generation: u64, path: String) -> Result<Option<String>, String> {
    gate.read(generation, || sync_files::read(&state.get()?, &path))
}

#[tauri::command]
async fn sync_write(state: State<'_, TaskFolder>, gate: State<'_, sync_store::SyncGate>, generation: u64, path: String, text: String) -> Result<(), String> {
    gate.write_file(generation, &state.get()?, &path, &text)
}

#[tauri::command]
async fn sync_remove(state: State<'_, TaskFolder>, gate: State<'_, sync_store::SyncGate>, generation: u64, path: String) -> Result<(), String> {
    gate.remove_file(generation, &state.get()?, &path)
}

fn sync_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("sync"))
}

#[tauri::command]
async fn read_sync_record(app: AppHandle, name: String) -> Result<Option<String>, String> {
    sync_store::read_record(&sync_dir(&app)?, &name)
}

#[tauri::command]
async fn write_sync_record(app: AppHandle, gate: State<'_, sync_store::SyncGate>, generation: u64, name: String, text: String) -> Result<(), String> {
    gate.write_record(generation, &sync_dir(&app)?, &name, &text)
}

/// The sync generation now. A sync engine starts with it and names it in every write.
#[tauri::command]
fn sync_generation(gate: State<'_, sync_store::SyncGate>) -> u64 {
    gate.generation()
}

/// Signs this Mac out of Pro sync: no write from an older generation lands after this, both records go, and every
/// window hears the new status. With the reason `revoked` the status says another Mac signed this one out.
#[tauri::command]
async fn sign_out_sync(app: AppHandle, gate: State<'_, sync_store::SyncGate>, reason: Option<String>, generation: Option<u64>) -> Result<(), String> {
    let config = config_dir(&app)?;
    let dir = sync_dir(&app)?;
    match generation {
        Some(generation) => gate.sign_out_from(&dir, &config, reason.as_deref(), generation)?,
        None => gate.sign_out(&dir, &config, reason.as_deref())?,
    }
    let text = sync_store::read_status(&config)?.unwrap_or_default();
    let status: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("The sync status is not JSON: {e}"))?;
    app.emit("sync-status", status).map_err(|e| e.to_string())
}

#[tauri::command]
async fn read_sync_status(app: AppHandle) -> Result<Option<String>, String> {
    sync_store::read_status(&config_dir(&app)?)
}

/// This Mac's host name without `.local`, which names the conflict copies of its text.
#[tauri::command]
fn device_name() -> String {
    let mut name = [0 as libc::c_char; 256];
    // SAFETY: gethostname writes at most name.len() bytes into the buffer it is given.
    if unsafe { libc::gethostname(name.as_mut_ptr(), name.len()) } != 0 {
        return String::new();
    }
    // SAFETY: the buffer is zeroed, and gethostname leaves it ending with a nul.
    let host = unsafe { std::ffi::CStr::from_ptr(name.as_ptr()) }.to_string_lossy().into_owned();
    host.strip_suffix(".local").unwrap_or(&host).to_string()
}

/// Writes the status file, then tells every window the new status.
#[tauri::command]
async fn publish_sync_status(app: AppHandle, gate: State<'_, sync_store::SyncGate>, generation: u64, text: String) -> Result<(), String> {
    let status: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("The sync status is not JSON: {e}"))?;
    gate.publish_status(generation, &config_dir(&app)?, &text)?;
    app.emit("sync-status", status).map_err(|e| e.to_string())
}

/// Takes the folder's write lock and keeps it until `release_write_lock`. The wait runs off the UI thread: a holder
/// can keep this command for up to 30 seconds, and a sync command would freeze the window for that long.
#[tauri::command]
async fn acquire_write_lock(state: State<'_, TaskFolder>, locks: State<'_, WriteLock>, agent: String) -> Result<(), String> {
    let folder = state.get()?;
    let held = tauri::async_runtime::spawn_blocking(move || write_lock::acquire(&folder, &agent))
        .await
        .map_err(|e| format!("Could not lock tasks.md: {e}"))??;
    let mut slot = locks.0.lock().expect("the write lock was poisoned");
    if let Some(previous) = slot.take() {
        write_lock::release(previous);
    }
    *slot = Some(held);
    Ok(())
}

/// Drops a lock the page still holds. A reload or a dead webview never sends `release_write_lock`, and the flock
/// would then block the command until the app quit.
fn release_held_lock(locks: &WriteLock) {
    if let Some(held) = locks.0.lock().expect("the write lock was poisoned").take() {
        write_lock::release(held);
    }
}

/// Drops the write lock `acquire_write_lock` took. A second call, with none held, does nothing.
#[tauri::command]
fn release_write_lock(locks: State<'_, WriteLock>) {
    release_held_lock(&locks);
}

#[tauri::command]
fn ready(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    if measuring() {
        println!("ready");
    } else {
        update::schedule_checks(&app);
    }
    window.show().map_err(|e| e.to_string())
}

#[tauri::command]
fn first_frame(app: AppHandle) {
    if measuring() {
        println!("first-frame");
        app.exit(0);
    }
}

#[tauri::command]
fn set_badge(window: tauri::WebviewWindow, count: u32) -> Result<(), String> {
    window.set_badge_count((count > 0).then_some(i64::from(count))).map_err(|e| e.to_string())
}

const TASK_MENU: &str = "task-menu:";

#[derive(serde::Deserialize)]
struct MenuChoice {
    id: String,
    label: String,
}

/// Shows a task's menu at the pointer. A choice the person picks reaches the page as a `task-menu` event with its id;
/// a null choice is a separator.
#[tauri::command]
fn task_menu(window: tauri::Window, choices: Vec<Option<MenuChoice>>) -> Result<(), String> {
    let menu = Menu::new(&window).map_err(|e| e.to_string())?;
    for choice in choices {
        match choice {
            Some(choice) => menu.append(&MenuItem::with_id(&window, format!("{TASK_MENU}{}", choice.id), choice.label, true, None::<&str>).map_err(|e| e.to_string())?),
            None => menu.append(&PredefinedMenuItem::separator(&window).map_err(|e| e.to_string())?),
        }
        .map_err(|e| e.to_string())?;
    }
    window.popup_menu(&menu).map_err(|e| e.to_string())
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(TaskFolder::default())
        .manage(WriteLock::default())
        .manage(sync_store::SyncGate::default())
        // A page whose script failed never calls `ready`. Show its window anyway, so the failure is a visible
        // broken page and not an app with no window.
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started && webview.label() == "main" {
                release_held_lock(&webview.state::<WriteLock>());
            }
            if payload.event() == PageLoadEvent::Finished {
                let window = webview.window();
                std::thread::spawn(move || {
                    std::thread::sleep(SHOW_ANYWAY_AFTER);
                    if !window.is_visible().unwrap_or(false) {
                        window.show().expect("the main window could not be shown");
                    }
                });
            }
        })
        .setup(|app| {
            app.set_menu(about::menu(app.handle())?)?;
            update::start(app.handle());
            #[cfg(feature = "verify")]
            verify::start(app.handle());
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref().strip_prefix(TASK_MENU) {
            Some(choice) => {
                if let Err(e) = app.emit_to("main", "task-menu", choice) {
                    eprintln!("plaintask: {e}");
                }
            }
            None => about::on_menu_event(app, event.id()),
        })
        .invoke_handler(tauri::generate_handler![folder, choose_folder, read_inbox, write_inbox, remove_inbox, read_tasks, write_tasks, remove_tasks, read_trash, write_trash, remove_trash, read_root, acquire_write_lock, release_write_lock, set_badge, task_menu, task_folder, cli_folder, link_cli, sync_scan, sync_read, sync_write, sync_remove, read_sync_record, write_sync_record, sync_generation, sign_out_sync, read_sync_status, publish_sync_status, device_name, ready, first_frame, about::app_version, update::check_for_updates, update::restart_for_update])
        .build(tauri::generate_context!())
        .expect("Plaintask could not start");
    let app = if measuring() { headless::run_unseen(app, |_| {}) } else { app };
    #[cfg(feature = "verify")]
    let app = verify::headless(app);
    app.run(|app, event| {
        if let RunEvent::Opened { urls } = event {
            // A folder's URL ends in "/", which collecting its components drops.
            let Some(path) = urls.iter().filter_map(|url| url.to_file_path().ok()).find(|path| path.is_dir()).map(|path| path.components().collect::<PathBuf>()) else { return };
            if let Err(e) = open_folder(app, path) {
                eprintln!("plaintask: {e}");
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    /// The path `on_page_load` runs for `PageLoadEvent::Started`: a lock the old page still holds is dropped,
    /// so the next writer does not wait until the app quits.
    #[test]
    fn a_new_page_releases_a_lock_the_previous_page_held() {
        let dir = std::env::temp_dir().join(format!("plaintask-reload-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let held = super::write_lock::acquire(&dir, "app").unwrap();
        let locks = super::WriteLock(Mutex::new(Some(held)));
        super::release_held_lock(&locks);
        let again = super::write_lock::acquire(&dir, "cli").unwrap();
        super::write_lock::release(again);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
