import Foundation

guard CommandLine.arguments.count == 2 else {
  FileHandle.standardError.write(Data("usage: swift bookmark.swift <folder>\n".utf8))
  exit(1)
}
let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let bookmark = try folder.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
print(bookmark.map { String(format: "%02x", $0) }.joined())
