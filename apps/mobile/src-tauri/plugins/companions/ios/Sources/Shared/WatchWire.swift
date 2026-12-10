import Foundation

enum WatchWire {
  static let views = ["inbox", "today"]
  static let ask = "ask"
  static let capture = "capture"
  static let done = "done"
  static let view = "view"
  static let title = "title"
  static let occurrence = "occurrence"
  static let said = "said"
  static let refused = "refused"

  static func rows(_ wire: Any?) -> [TaskRow] {
    (wire as? [[String: Any]] ?? []).compactMap { row in
      guard let title = row[title] as? String, let occurrence = row[occurrence] as? Int else { return nil }
      return TaskRow(title: title, occurrence: occurrence)
    }
  }

  static func wire(_ rows: [TaskRow]) -> [[String: Any]] {
    rows.map { [title: $0.title, occurrence: $0.occurrence] }
  }
}
