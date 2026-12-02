use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct FolderResponse {
    pub path: Option<String>,
}
