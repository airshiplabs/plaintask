import SwiftUI

@main
enum DesignTokensSwiftUI {
  static let probe = PlaintaskColor(light: 0x11223344, dark: 0x556677ff)

  static func bytes(_ scheme: ColorScheme) -> [Int] {
    let resolved = probe.color(for: scheme).resolve(in: EnvironmentValues())
    return [resolved.red, resolved.green, resolved.blue, resolved.opacity].map { Int(($0 * 255).rounded()) }
  }

  static func main() {
    precondition(bytes(.light) == [0x11, 0x22, 0x33, 0x44], "color(for: .light) gave \(bytes(.light))")
    precondition(bytes(.dark) == [0x55, 0x66, 0x77, 0xff], "color(for: .dark) gave \(bytes(.dark))")
    print("color(for:) gives each scheme its own value, red first and alpha last")
    precondition(PlaintaskTextStyle.largeTitle.fontTextStyle == .largeTitle, ".largeTitle gave \(PlaintaskTextStyle.largeTitle.fontTextStyle)")
    precondition(PlaintaskTextStyle.title.fontTextStyle == .title, ".title gave \(PlaintaskTextStyle.title.fontTextStyle)")
    precondition(PlaintaskTextStyle.title2.fontTextStyle == .title2, ".title2 gave \(PlaintaskTextStyle.title2.fontTextStyle)")
    precondition(PlaintaskTextStyle.title3.fontTextStyle == .title3, ".title3 gave \(PlaintaskTextStyle.title3.fontTextStyle)")
    precondition(PlaintaskTextStyle.body.fontTextStyle == .body, ".body gave \(PlaintaskTextStyle.body.fontTextStyle)")
    precondition(PlaintaskTextStyle.callout.fontTextStyle == .callout, ".callout gave \(PlaintaskTextStyle.callout.fontTextStyle)")
    precondition(PlaintaskTextStyle.subheadline.fontTextStyle == .subheadline, ".subheadline gave \(PlaintaskTextStyle.subheadline.fontTextStyle)")
    precondition(PlaintaskTextStyle.footnote.fontTextStyle == .footnote, ".footnote gave \(PlaintaskTextStyle.footnote.fontTextStyle)")
    precondition(PlaintaskTextStyle.caption.fontTextStyle == .caption, ".caption gave \(PlaintaskTextStyle.caption.fontTextStyle)")
    precondition(PlaintaskTextStyle.caption2.fontTextStyle == .caption2, ".caption2 gave \(PlaintaskTextStyle.caption2.fontTextStyle)")
    print("fontTextStyle gives each text style the Font.TextStyle of the same name")
  }
}
