import SwiftRs
import Tauri
import UIKit
import UniformTypeIdentifiers
import WebKit

struct FolderResponse: Encodable {
  let path: String?
}

class FolderPlugin: Plugin, UIDocumentPickerDelegate {
  private let bookmarkKey = "taskFolderBookmark"
  private var pendingPick: Invoke?
  private var openFolder: URL?

  @objc public func pick(_ invoke: Invoke) throws {
    DispatchQueue.main.async {
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
      picker.delegate = self
      self.pendingPick = invoke
      self.manager.viewController?.present(picker, animated: true)
    }
  }

  @objc public func recall(_ invoke: Invoke) throws {
    guard let data = UserDefaults.standard.data(forKey: bookmarkKey) else {
      invoke.resolve(FolderResponse(path: nil))
      return
    }
    var stale = false
    do {
      let url = try URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
      guard open(url) else {
        invoke.resolve(FolderResponse(path: nil))
        return
      }
      if stale { try remember(url) }
      invoke.resolve(FolderResponse(path: url.path))
    } catch {
      invoke.resolve(FolderResponse(path: nil))
    }
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    guard let invoke = pendingPick else { return }
    pendingPick = nil
    guard let url = urls.first, open(url) else {
      invoke.reject("The folder could not be opened.")
      return
    }
    do {
      try remember(url)
      invoke.resolve(FolderResponse(path: url.path))
    } catch {
      invoke.reject("The folder could not be remembered: \(error.localizedDescription)")
    }
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    pendingPick?.resolve(FolderResponse(path: nil))
    pendingPick = nil
  }

  private func open(_ url: URL) -> Bool {
    guard url.startAccessingSecurityScopedResource() else { return false }
    openFolder?.stopAccessingSecurityScopedResource()
    openFolder = url
    return true
  }

  private func remember(_ url: URL) throws {
    let data = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
    UserDefaults.standard.set(data, forKey: bookmarkKey)
  }
}

@_cdecl("init_plugin_folder")
public func initPlugin() -> Plugin {
  return FolderPlugin()
}
