use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, State};
use tauri_plugin_folder::FolderExt;

const INBOX: &str = "Inbox.md";
const TASKS: &str = "Tasks.md";
const TRASH: &str = "Trash.md";

#[derive(Default)]
struct TaskFolder(Mutex<Option<PathBuf>>);

impl TaskFolder {
    fn set(&self, folder: Option<PathBuf>) {
        *self.0.lock().expect("the task folder lock was poisoned") = folder;
    }
    fn get(&self) -> Result<PathBuf, String> {
        self.0.lock().expect("the task folder lock was poisoned").clone().ok_or_else(|| "No task folder is chosen yet.".to_string())
    }
}

fn read_file(folder: PathBuf, name: &str) -> Result<Option<String>, String> {
    if !folder.is_dir() {
        return Ok(None);
    }
    match fs::read_to_string(folder.join(name)) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Some(String::new())),
        Err(e) => Err(format!("Could not open {name}: {e}")),
    }
}

fn write_file(folder: PathBuf, name: &str, text: &str) -> Result<(), String> {
    let temp = folder.join(format!(".{name}.plaintask-tmp"));
    fs::write(&temp, text).and_then(|()| fs::rename(&temp, folder.join(name))).map_err(|e| format!("Could not save {name}: {e}"))
}

#[tauri::command]
async fn folder(app: AppHandle, state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    let recalled = app.folder().recall().map_err(|e| e.to_string())?;
    state.set(recalled.as_ref().map(PathBuf::from));
    Ok(recalled)
}

#[tauri::command]
async fn choose_folder(app: AppHandle, state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    let picked = app.folder().pick().map_err(|e| e.to_string())?;
    if picked.is_some() {
        state.set(picked.as_ref().map(PathBuf::from));
    }
    Ok(picked)
}

#[tauri::command]
async fn read_inbox(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    read_file(state.get()?, INBOX)
}

#[tauri::command]
async fn write_inbox(state: State<'_, TaskFolder>, text: String) -> Result<(), String> {
    write_file(state.get()?, INBOX, &text)
}

#[tauri::command]
async fn read_tasks(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    read_file(state.get()?, TASKS)
}

#[tauri::command]
async fn write_tasks(state: State<'_, TaskFolder>, text: String) -> Result<(), String> {
    write_file(state.get()?, TASKS, &text)
}

#[tauri::command]
async fn read_trash(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    read_file(state.get()?, TRASH)
}

#[tauri::command]
async fn write_trash(state: State<'_, TaskFolder>, text: String) -> Result<(), String> {
    write_file(state.get()?, TRASH, &text)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_folder::init())
        .plugin(tauri_plugin_screen::init())
        .manage(TaskFolder::default())
        .invoke_handler(tauri::generate_handler![folder, choose_folder, read_inbox, write_inbox, read_tasks, write_tasks, read_trash, write_trash])
        .run(tauri::generate_context!())
        .expect("Plaintask could not start");
}
