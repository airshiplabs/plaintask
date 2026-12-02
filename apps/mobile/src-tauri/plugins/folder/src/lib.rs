use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

mod error;
mod models;

pub use error::{Error, Result};

#[cfg(desktop)]
use desktop::Folder;
#[cfg(mobile)]
use mobile::Folder;

pub trait FolderExt<R: Runtime> {
    fn folder(&self) -> &Folder<R>;
}

impl<R: Runtime, T: Manager<R>> crate::FolderExt<R> for T {
    fn folder(&self) -> &Folder<R> {
        self.state::<Folder<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("folder")
        .setup(|app, api| {
            #[cfg(mobile)]
            let folder = mobile::init(app, api)?;
            #[cfg(desktop)]
            let folder = desktop::init(app, api)?;
            app.manage(folder);
            Ok(())
        })
        .build()
}
