//! Pro sync file access shared by the desktop and mobile apps.
pub mod sync_files;
pub mod sync_store;
pub mod write_lock;

#[cfg(test)]
fn write_text(folder: &std::path::Path, rel: &str, text: &str) -> Result<(), String> {
    std::fs::write(folder.join(rel), text).map_err(|e| e.to_string())
}
