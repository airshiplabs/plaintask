import Foundation
import JavaScriptCore

struct TaskRulesError: LocalizedError, Equatable {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

final class TaskRules {
  private let lock: TaskLock
  private let context: JSContext
  private let rules: JSValue
  private let files: JSValue

  static func onThisDevice() throws -> TaskRules {
    guard let script = Bundle.main.url(forResource: "rules", withExtension: "js") else {
      throw TaskRulesError("This build of Plaintask has no task rules.")
    }
    return try TaskRules(folder: TaskFolder.onThisDevice(), script: script)
  }

  init(folder: TaskFolder, script: URL) throws {
    guard let context = JSContext() else { throw TaskRulesError("The task rules could not start.") }
    lock = TaskLock(folder: folder)
    self.context = context
    context.evaluateScript(try String(contentsOf: script, encoding: .utf8))
    guard let rules = context.objectForKeyedSubscript("PlaintaskRules"), rules.isObject else {
      throw TaskRulesError("The task rules could not start: \(context.exception?.toString() ?? "no PlaintaskRules")")
    }
    self.rules = rules

    func refuse(_ error: Error) {
      JSContext.current().exception = JSValue(newErrorFromMessage: error.localizedDescription, in: JSContext.current())
    }
    let read: @convention(block) (String) -> String? = { file in
      do { return try folder.read(file) } catch { refuse(error); return nil }
    }
    let write: @convention(block) (String, String) -> Bool = { file, text in
      do { return try folder.write(file, text) } catch { refuse(error); return false }
    }
    let remove: @convention(block) (String) -> Void = { file in
      do { try folder.remove(file) } catch { refuse(error) }
    }
    files = JSValue(newObjectIn: context)
    files.setObject(read, forKeyedSubscript: "read" as NSString)
    files.setObject(write, forKeyedSubscript: "write" as NSString)
    files.setObject(remove, forKeyedSubscript: "remove" as NSString)
  }

  func view(_ view: String) throws -> [TaskRow] {
    let rows = try settled(rules.invokeMethod("view", withArguments: [files, view]))
    return (rows.toArray() as? [[String: Any]] ?? []).compactMap { row in
      guard let title = row["title"] as? String, let occurrence = row["occurrence"] as? Int else { return nil }
      return TaskRow(title: title, occurrence: occurrence)
    }
  }

  func capture(_ title: String) throws -> String {
    try lock.withLock { try settled(rules.invokeMethod("capture", withArguments: [files, title])).toString() }
  }

  func done(_ row: TaskRow, in view: String) throws -> String {
    try lock.withLock { try settled(rules.invokeMethod("done", withArguments: [files, view, row.title, row.occurrence])).toString() }
  }

  private func settled(_ promise: JSValue?) throws -> JSValue {
    var kept: JSValue?, broken: String?
    let keep: @convention(block) (JSValue) -> Void = { kept = $0 }
    let breakIt: @convention(block) (JSValue) -> Void = { broken = $0.forProperty("message")?.toString() ?? $0.toString() }
    promise?.invokeMethod("then", withArguments: [unsafeBitCast(keep, to: AnyObject.self), unsafeBitCast(breakIt, to: AnyObject.self)])
    if let broken { throw TaskRulesError(broken) }
    guard let kept else { throw TaskRulesError(context.exception?.toString() ?? "The task rules did not answer.") }
    return kept
  }
}
