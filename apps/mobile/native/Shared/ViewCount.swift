import SwiftUI
import WidgetKit

struct CountedView {
  let id: String
  let title: String
  let kind: String
  let about: String

  static let inbox = CountedView(id: "inbox", title: "Inbox", kind: "InboxCount", about: "How many tasks are in your Inbox.")
  static let today = CountedView(id: "today", title: "Today", kind: "TodayCount", about: "How many tasks are in Today.")

  var link: URL { URL(string: "plaintask://view/\(id)")! }
}

struct ViewCount: TimelineEntry {
  let date: Date
  let count: Int?
}

struct ViewCountProvider: TimelineProvider {
  let view: CountedView
  let read: (String) -> Int?

  func placeholder(in context: Context) -> ViewCount { ViewCount(date: .now, count: 0) }

  func getSnapshot(in context: Context, completion: @escaping (ViewCount) -> Void) {
    completion(now())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<ViewCount>) -> Void) {
    let nextMidnight = Calendar.current.nextDate(after: .now, matching: DateComponents(hour: 0, minute: 0), matchingPolicy: .nextTime) ?? .now.addingTimeInterval(3600)
    completion(Timeline(entries: [now()], policy: .after(nextMidnight)))
  }

  private func now() -> ViewCount { ViewCount(date: .now, count: read(view.id)) }
}

struct ViewCountFace: View {
  let view: CountedView
  let entry: ViewCount
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme

  private var count: String { entry.count.map(String.init) ?? "–" }
  private var spoken: String { entry.count.map { "\(view.title) \($0)" } ?? "\(view.title): could not read your tasks" }

  var body: some View {
    face
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(spoken)
      .widgetURL(view.link)
      .containerBackground(for: .widget) { PlaintaskTokens.surface.color(for: scheme) }
  }

  @ViewBuilder private var face: some View {
    switch family {
    case .accessoryInline:
      Text("\(view.title) \(count)")
    case .accessoryCircular:
      VStack(spacing: 0) {
        Text(count).plaintaskFont(PlaintaskTokens.textTitle).bold()
        Text(view.title).plaintaskFont(PlaintaskTokens.textTabLabel)
      }
    case .accessoryRectangular:
      HStack(spacing: PlaintaskTokens.space2) {
        Text(count).plaintaskFont(PlaintaskTokens.textTitle).bold()
        Text(view.title).plaintaskFont(PlaintaskTokens.textHeadline)
        Spacer(minLength: 0)
      }
    #if os(watchOS)
    case .accessoryCorner:
      Text(count).plaintaskFont(PlaintaskTokens.textTitle).bold().widgetLabel(view.title)
    #endif
    default:
      VStack(alignment: .leading, spacing: PlaintaskTokens.space1) {
        Text(view.title).plaintaskFont(PlaintaskTokens.textHeadline).foregroundStyle(PlaintaskTokens.muted.color(for: scheme))
        Spacer(minLength: 0)
        Text(count).plaintaskFont(PlaintaskTokens.textLargeTitle).bold().foregroundStyle(PlaintaskTokens.ink.color(for: scheme))
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  }
}
