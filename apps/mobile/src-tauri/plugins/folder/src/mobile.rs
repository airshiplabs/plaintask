use serde::de::DeserializeOwned;
use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Runtime,
};

use crate::models::FolderResponse;

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_folder);

pub fn init<R: Runtime, C: DeserializeOwned>(_app: &AppHandle<R>, api: PluginApi<R, C>) -> crate::Result<Folder<R>> {
    #[cfg(target_os = "ios")]
    let handle = api.register_ios_plugin(init_plugin_folder)?;
    #[cfg(target_os = "android")]
    let handle = api.register_android_plugin("", "FolderPlugin")?;
    Ok(Folder(handle))
}

pub struct Folder<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> Folder<R> {
    pub fn pick(&self) -> crate::Result<Option<String>> {
        Ok(self.0.run_mobile_plugin::<FolderResponse>("pick", ())?.path)
    }

    pub fn recall(&self) -> crate::Result<Option<String>> {
        Ok(self.0.run_mobile_plugin::<FolderResponse>("recall", ())?.path)
    }
}
