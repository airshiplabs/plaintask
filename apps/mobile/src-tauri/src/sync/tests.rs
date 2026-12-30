use super::*;
use crate::{read_file, remove_file, INBOX};
use std::{os::unix::fs::symlink, process::Command};

#[test]
fn linked_entries_are_refused_even_if_dangling() {
    let dir = std::env::temp_dir().join(format!("mobile-links-{}", std::process::id()));
    let tasks = dir.join("Tasks");
    fs::create_dir_all(&tasks).unwrap();
    symlink(dir.join("missing"), tasks.join(INBOX)).unwrap();
    assert!(read_file(&tasks, INBOX).is_err());
    assert!(write_file(&tasks, INBOX, "no").is_err());
    assert!(remove_file(&tasks, INBOX).is_err());
    symlink(&tasks, dir.join("Locks")).unwrap();
    assert!(acquire(&tasks).is_err());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn share_extension_and_sync_keep_every_concurrent_capture() {
    let dir = std::env::temp_dir().join(format!("mobile-lock-{}", std::process::id()));
    let tasks = dir.join("Tasks");
    fs::create_dir_all(&tasks).unwrap();
    let exe = dir.join("share");
    let source = dir.join("main.swift");
    fs::write(
        &source,
        r#"
import Foundation
let folder = TaskFolder(url: URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true))
for i in 0..<100 {
  try TaskLock(folder: folder).withLock {
    let old = try folder.read("inbox")
    usleep(1000)
    _ = try folder.write("inbox", old + "- [ ] swift \(i)\n")
  }
}
"#,
    )
    .unwrap();
    assert!(Command::new("swiftc")
        .arg("plugins/companions/ios/Sources/Shared/TaskFolder.swift")
        .arg(source)
        .arg("-o")
        .arg(&exe)
        .status()
        .unwrap()
        .success());
    let mut share = Command::new(exe).arg(&tasks).spawn().unwrap();
    for i in 0..100 {
        let held = acquire(&tasks).unwrap();
        let old = read_file(&tasks, INBOX).unwrap().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1));
        sync_files::write_with(&tasks, INBOX, &format!("{old}- [ ] rust {i}\n"), write_file)
            .unwrap();
        write_lock::release(held);
    }
    assert!(share.wait().unwrap().success());
    let result = fs::read_to_string(tasks.join(INBOX)).unwrap();
    assert_eq!(result.lines().count(), 200);
    for i in 0..100 {
        for who in ["swift", "rust"] {
            assert!(result
                .lines()
                .any(|line| line == format!("- [ ] {who} {i}")));
        }
    }
    fs::remove_dir_all(dir).unwrap();
}
