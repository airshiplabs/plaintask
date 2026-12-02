use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Runtime};

pub fn init<R: Runtime, C: DeserializeOwned>(app: &AppHandle<R>, _api: PluginApi<R, C>) -> crate::Result<Folder<R>> {
    Ok(Folder(app.clone()))
}

pub struct Folder<R: Runtime>(#[allow(dead_code)] AppHandle<R>);

impl<R: Runtime> Folder<R> {
    pub fn pick(&self) -> crate::Result<Option<String>> {
        Ok(None)
    }

    pub fn recall(&self) -> crate::Result<Option<String>> {
        Ok(None)
    }
}
