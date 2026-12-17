/* BugBot 前台窗口标题读取器。
   只读系统窗口列表（CGWindowListCopyWindowInfo），不截图、不弹授权框。
   - 能拿到标题：返回 {"ok":true,"title":"..."}，行为理解更精准；
   - 拿不到（系统限制/权限）：静默返回空标题，行为理解自动退回前台应用名判断；
   - 输入 stdin 一行 JSON（任意内容均可），输出 stdout 一行 JSON。
   不使用 System Events / AXUIElement，避免触发「辅助功能」授权弹窗。 */
import Foundation
import CoreGraphics
import AppKit

func emit(_ object: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: object, options: []),
       let text = String(data: data, encoding: .utf8) {
        print(text)
    } else {
        print("{\"ok\":false,\"title\":\"\"}")
    }
}

let frontPid = NSWorkspace.shared.frontmostApplication?.processIdentifier
let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]

guard let list = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] else {
    emit(["ok": true, "title": "", "reason": "no_window_list"])
    exit(0)
}

var bestTitle = ""
var bestArea = 0
for window in list {
    let pid = window[kCGWindowOwnerPID as String] as? Int32 ?? -1
    if let fp = frontPid, pid != fp { continue }
    let layer = window[kCGWindowLayer as String] as? Int ?? -1
    if layer != 0 { continue }
    guard let title = window[kCGWindowName as String] as? String, !title.isEmpty else { continue }
    let bounds = window[kCGWindowBounds as String] as? [String: Any]
    let w = bounds?["Width"] as? Double ?? 0
    let h = bounds?["Height"] as? Double ?? 0
    let area = Int(w * h)
    if area >= bestArea { bestArea = area; bestTitle = title }
}

emit(["ok": true, "title": String(bestTitle.prefix(200))])
