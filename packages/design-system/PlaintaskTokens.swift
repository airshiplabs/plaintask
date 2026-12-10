// Plaintask — generated from tokens.json by build-tokens.mjs. Do not edit.
// Holds: each colour as 0xRRGGBBAA for light and for dark; spacing, radius and sizes in points; each type size in
// points at the default text size, with the text style it scales with under Dynamic Type.
// CSS only, not in this file: shadow-1, shadow-2, shadow-3, size-control-line, size-tab-min, size-sidebar-max, size-title-share, size-shortcut-keys, size-shortcut-column, size-text-min, size-list-min, size-pinned-min, size-count-digits, size-day-min, size-day-picker-head-line, root-text-size, root-system-text-size, breakpoint-compact, breakpoint-short, inset-top, inset-right, inset-bottom, inset-left, font-sans, font-mono.

public struct PlaintaskColor: Equatable, Sendable {
  public let light: UInt32
  public let dark: UInt32
}

public enum PlaintaskTextStyle: Sendable {
  case largeTitle, title, title2, title3, body, callout, subheadline, footnote, caption, caption2
}

public struct PlaintaskTextSize: Equatable, Sendable {
  public let points: Double
  public let scalesWith: PlaintaskTextStyle
}

public enum PlaintaskTokens {
  public static let bg = PlaintaskColor(light: 0xeef0f3ff, dark: 0x0b0c0eff)
  public static let surface = PlaintaskColor(light: 0xffffffff, dark: 0x17181aff)
  public static let surface2 = PlaintaskColor(light: 0xe2e5eaff, dark: 0x222326ff)
  public static let line = PlaintaskColor(light: 0x0b0c0e17, dark: 0xeef0f31a)
  public static let ink = PlaintaskColor(light: 0x0b0c0eff, dark: 0xeef0f3ff)
  public static let muted = PlaintaskColor(light: 0x5d6470ff, dark: 0x9a9ca1ff)
  public static let accent = PlaintaskColor(light: 0x1f2de6ff, dark: 0x8a93ffff)
  public static let onAccent = PlaintaskColor(light: 0xffffffff, dark: 0x0b0c0eff)
  public static let accentSoft = PlaintaskColor(light: 0x1f2de617, dark: 0x8a93ff24)
  public static let warn = PlaintaskColor(light: 0xa4400dff, dark: 0xf0a267ff)
  public static let danger = PlaintaskColor(light: 0xb42318ff, dark: 0xff8a80ff)
  public static let onDanger = PlaintaskColor(light: 0xffffffff, dark: 0x0b0c0eff)
  public static let scrim = PlaintaskColor(light: 0x0b0c0e52, dark: 0x00000080)
  public static let space1: Double = 4
  public static let space2: Double = 8
  public static let space3: Double = 12
  public static let space4: Double = 16
  public static let space5: Double = 24
  public static let space6: Double = 32
  public static let radiusSm: Double = 6
  public static let radiusMd: Double = 10
  public static let radiusLg: Double = 14
  public static let radiusSheet: Double = 20
  public static let radiusPill: Double = 999
  public static let sizeCheck: Double = 22
  public static let sizeTarget: Double = 48
  public static let sizeSidebar: Double = 220
  public static let sizeFab: Double = 56
  public static let sizeFabGap: Double = 20
  public static let sizeToastGap: Double = 20
  public static let sizeIcon: Double = 16
  public static let sizeIconLg: Double = 24
  public static let sizeIconFab: Double = 26
  public static let sizeIconBack: Double = 20
  public static let sizeHeaderLarge: Double = 92
  public static let sizeGrabber: Double = 36
  public static let sizeChip: Double = 28
  public static let sizeDay: Double = 32
  public static let sizeWeekday: Double = 24
  public static let sizeDayPicker: Double = 252
  public static let textLargeTitle = PlaintaskTextSize(points: 32, scalesWith: .largeTitle)
  public static let textViewTitle = PlaintaskTextSize(points: 30, scalesWith: .title)
  public static let textTitle = PlaintaskTextSize(points: 22, scalesWith: .title2)
  public static let textHeadline = PlaintaskTextSize(points: 17, scalesWith: .body)
  public static let textBody = PlaintaskTextSize(points: 14, scalesWith: .subheadline)
  public static let textCallout = PlaintaskTextSize(points: 12.5, scalesWith: .footnote)
  public static let textCaption = PlaintaskTextSize(points: 11, scalesWith: .caption2)
  public static let textTabLabel = PlaintaskTextSize(points: 10.5, scalesWith: .caption2)
  public static let textTag = PlaintaskTextSize(points: 11, scalesWith: .caption2)
}

#if canImport(SwiftUI)
import SwiftUI

extension PlaintaskColor {
  public func color(for scheme: ColorScheme) -> Color {
    let rgba = scheme == .dark ? dark : light
    let channel = { (shift: UInt32) in Double((rgba >> shift) & 0xff) / 255 }
    return Color(.sRGB, red: channel(24), green: channel(16), blue: channel(8), opacity: channel(0))
  }
}

extension PlaintaskTextStyle {
  public var fontTextStyle: Font.TextStyle {
    switch self {
    case .largeTitle: .largeTitle
    case .title: .title
    case .title2: .title2
    case .title3: .title3
    case .body: .body
    case .callout: .callout
    case .subheadline: .subheadline
    case .footnote: .footnote
    case .caption: .caption
    case .caption2: .caption2
    }
  }
}

public struct PlaintaskScaledFont: ViewModifier {
  @ScaledMetric private var points: Double

  public init(_ size: PlaintaskTextSize) {
    _points = ScaledMetric(wrappedValue: size.points, relativeTo: size.scalesWith.fontTextStyle)
  }

  public func body(content: Content) -> some View {
    content.font(.system(size: points))
  }
}

extension View {
  public func plaintaskFont(_ size: PlaintaskTextSize) -> some View {
    modifier(PlaintaskScaledFont(size))
  }
}
#endif
