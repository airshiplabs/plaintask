import Foundation

enum WatchStore {
  static var shared: UserDefaults {
    let group = Bundle.main.object(forInfoDictionaryKey: "PlaintaskAppGroup") as? String
    return group.flatMap(UserDefaults.init(suiteName:)) ?? .standard
  }

  static func keep(_ views: [String: [TaskRow]], in store: UserDefaults) {
    store.set(try? JSONEncoder().encode(views), forKey: "views")
  }

  static func views(in store: UserDefaults) -> [String: [TaskRow]] {
    guard let data = store.data(forKey: "views") else { return [:] }
    return (try? JSONDecoder().decode([String: [TaskRow]].self, from: data)) ?? [:]
  }

  static func count(_ view: String, in store: UserDefaults) -> Int? {
    store.data(forKey: "views") == nil ? nil : views(in: store)[view]?.count
  }
}
