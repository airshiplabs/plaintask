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
  }
}
