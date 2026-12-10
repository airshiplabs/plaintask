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
    return TaskFolder(url: url)
  }

  private func path(_ file: String) throws -> URL {
    guard let name = TaskFolder.fileNames[file] else { throw TaskFolderError("\(file) is not a file of the task folder.") }
    return url.appendingPathComponent(name)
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
