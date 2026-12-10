import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WidgetKit

final class SharedWords: ObservableObject {
  @Published var title = ""
  @Published var refusal: String?
}

struct CaptureForm: View {
  @ObservedObject var words: SharedWords
  let cancel: () -> Void
  let capture: () -> Void
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    NavigationStack {
      VStack(alignment: .leading, spacing: PlaintaskTokens.space3) {
        TextField("Task", text: $words.title, axis: .vertical)
          .plaintaskFont(PlaintaskTokens.textHeadline)
          .padding(PlaintaskTokens.space3)
          .frame(minHeight: PlaintaskTokens.sizeTarget)
          .background(PlaintaskTokens.surface2.color(for: scheme), in: RoundedRectangle(cornerRadius: PlaintaskTokens.radiusMd))
          .accessibilityLabel("Task")
        if let refusal = words.refusal {
          Text(refusal).plaintaskFont(PlaintaskTokens.textBody).foregroundStyle(PlaintaskTokens.danger.color(for: scheme))
        }
        Spacer(minLength: 0)
      }
      .padding(PlaintaskTokens.space4)
      .navigationTitle("Inbox")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: cancel) }
        ToolbarItem(placement: .confirmationAction) { Button("Add task", action: capture) }
      }
    }
    .tint(PlaintaskTokens.accent.color(for: scheme))
  }
}

final class ShareViewController: UIViewController {
  private let words = SharedWords()

  override func viewDidLoad() {
    super.viewDidLoad()
    let form = UIHostingController(rootView: CaptureForm(words: words, cancel: { [weak self] in self?.cancel() }, capture: { [weak self] in self?.capture() }))
    addChild(form)
    form.view.frame = view.bounds
    form.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(form.view)
    form.didMove(toParent: self)
    Task { @MainActor in words.title = await sharedWords() }
  }

  private func sharedWords() async -> String {
    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    var parts: [String] = []
    for item in items {
      for provider in item.attachments ?? [] {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier), let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
          if let about = item.attributedContentText?.string, !about.isEmpty, !parts.contains(about) { parts.append(about) }
          parts.append(url.absoluteString)
        } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
          parts.append(text)
        }
      }
    }
    return parts.joined(separator: " ")
  }

  private func cancel() {
    extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
  }

  private func capture() {
    do {
      _ = try TaskRules.onThisDevice().capture(words.title)
      WidgetCenter.shared.reloadAllTimelines()
      extensionContext?.completeRequest(returningItems: nil)
    } catch {
      words.refusal = error.localizedDescription
    }
  }
}
