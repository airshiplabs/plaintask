import SwiftUI
import WidgetKit

private func countOnThisDevice(_ view: String) -> Int? {
  try? TaskRules.onThisDevice().view(view).count
}

private func countWidget(_ view: CountedView) -> some WidgetConfiguration {
  StaticConfiguration(kind: view.kind, provider: ViewCountProvider(view: view, read: countOnThisDevice)) { entry in
    ViewCountFace(view: view, entry: entry)
  }
  .configurationDisplayName(view.title)
  .description(view.about)
  .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline])
}

struct InboxCountWidget: Widget {
  var body: some WidgetConfiguration { countWidget(.inbox) }
}

struct TodayCountWidget: Widget {
  var body: some WidgetConfiguration { countWidget(.today) }
}

@main
struct PlaintaskWidgets: WidgetBundle {
  var body: some Widget {
    InboxCountWidget()
    TodayCountWidget()
  }
}
