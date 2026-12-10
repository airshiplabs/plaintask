import SwiftUI
import WidgetKit

@main
struct TodayComplication: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: CountedView.today.kind, provider: ViewCountProvider(view: .today, read: { WatchStore.count($0, in: WatchStore.shared) })) { entry in
      ViewCountFace(view: .today, entry: entry)
    }
    .configurationDisplayName(CountedView.today.title)
    .description(CountedView.today.about)
    .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline])
  }
}
