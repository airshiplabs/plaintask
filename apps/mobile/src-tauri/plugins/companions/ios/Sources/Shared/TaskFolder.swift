import Foundation

struct TaskFolderError: LocalizedError, Equatable {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

struct TaskFolder {
  static let fileNames = ["inbox": "Inbox.md", "tasks": "Tasks.md", "trash": "Trash.md"]
  let url: URL

  static func onThisDevice(bundle: Bundle = .main, files: FileManager = .default) throws -> TaskFolder {
    guard let group = bundle.object(forInfoDictionaryKey: "PlaintaskAppGroup") as? String else {
      throw TaskFolderError("This build of Plaintask does not name its shared storage.")
    }
    guard let container = files.containerURL(forSecurityApplicationGroupIdentifier: group) else {
      throw TaskFolderError("iOS gave Plaintask no shared storage for \(group), so it cannot keep tasks on this device.")
    }
    let url = container.appendingPathComponent("Tasks", isDirectory: true)
    try files.createDirectory(at: url, withIntermediateDirectories: true)
    try refuseLink(url)
    return TaskFolder(url: url)
  }

  private func path(_ file: String) throws -> URL {
    guard let name = TaskFolder.fileNames[file] else { throw TaskFolderError("\(file) is not a file of the task folder.") }
    try refuseLink(url)
    let path = url.appendingPathComponent(name)
    try refuseLink(path)
    return path
  }

  func read(_ file: String) throws -> String {
    let path = try path(file)
    guard FileManager.default.fileExists(atPath: path.path) else { return "" }
    return try String(contentsOf: path, encoding: .utf8)
  }

  func write(_ file: String, _ text: String) throws -> Bool {
    let path = try path(file)
    let existed = FileManager.default.fileExists(atPath: path.path)
    if existed && !FileManager.default.isWritableFile(atPath: path.path) {
      throw TaskFolderError("\(path.lastPathComponent) is read-only or locked, so Plaintask will not change it.")
    }
    try Data(text.utf8).write(to: path, options: .atomic)
    return !existed
  }

  func remove(_ file: String) throws {
    let path = try path(file)
    guard FileManager.default.fileExists(atPath: path.path) else { return }
    try FileManager.default.removeItem(at: path)
  }
}

// fileExists follows links and misses a dangling one. Inspect the entry itself.
private func refuseLink(_ url: URL) throws {
  var info = stat()
  if lstat(url.path, &info) != 0 {
    if errno == ENOENT { return }
    throw TaskFolderError("Could not inspect shared storage.")
  }
  if info.st_mode & S_IFMT == S_IFLNK || (info.st_mode & S_IFMT != S_IFDIR && (info.st_mode & S_IFMT != S_IFREG || info.st_nlink > 1)) {
    throw TaskFolderError("Plaintask cannot use linked files.")
  }
}

struct TaskLock {
  let folder: TaskFolder

  func withLock<T>(_ edit: () throws -> T) throws -> T {
    try refuseLink(folder.url)
    let locks = folder.url.deletingLastPathComponent().appendingPathComponent("Locks", isDirectory: true)
    try refuseLink(locks)
    try FileManager.default.createDirectory(at: locks, withIntermediateDirectories: true)
    let path = locks.appendingPathComponent("write.lock")
    try refuseLink(path)
    let fd = open(path.path, O_RDWR | O_CREAT | O_NOFOLLOW | O_CLOEXEC, 0o600)
    guard fd >= 0 else { throw TaskFolderError("Could not lock the task folder.") }
    defer { close(fd) }
    let deadline = ProcessInfo.processInfo.systemUptime + 2
    while flock(fd, LOCK_EX | LOCK_NB) != 0 {
      guard errno == EWOULDBLOCK, ProcessInfo.processInfo.systemUptime < deadline else {
        throw TaskFolderError("The task folder is busy. Try again.")
      }
      usleep(10_000)
    }
    defer { flock(fd, LOCK_UN) }
    return try edit()
  }
}
