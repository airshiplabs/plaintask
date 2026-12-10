use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_companions);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("companions")
        .setup(|_app, _api| {
            #[cfg(target_os = "ios")]
            _api.register_ios_plugin(init_plugin_companions)?;
            Ok(())
        })
        .build()
}
