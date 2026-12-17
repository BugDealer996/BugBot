/* BugBot 端侧模型桥：复用 macOS 自带 Foundation Models，不下载模型、不联网。
   输入/输出都是一行 JSON，Electron 主进程通过 stdin/stdout 调用。
   端侧模型不可用（未开启 Apple Intelligence / 地区不支持）时返回 available:false，
   由主进程静默降级到现有外部 API，不打扰用户。 */
import Foundation
import FoundationModels

final class ToolRecorder: @unchecked Sendable {
  private let lock = NSLock()
  private(set) var records: [[String: String]] = []

  func add(name: String, arguments: String) {
    lock.lock()
    records.append(["name": name, "arguments": arguments])
    lock.unlock()
  }
}

/* 不用 @Generable 宏：CommandLineTools 没有宏插件，手动遵循同一协议即可编译。 */
struct BugBotToolArguments: Generable {
  var name: String
  var arguments: String

  static var generationSchema: GenerationSchema {
    GenerationSchema(type: BugBotToolArguments.self, description: "BugBot tool call", properties: [
      GenerationSchema.Property(name: "name", description: "Exact tool name", type: String.self),
      GenerationSchema.Property(name: "arguments", description: "JSON object string", type: String.self)
    ])
  }

  init(_ content: GeneratedContent) throws {
    name = try content.value(String.self, forProperty: "name")
    arguments = try content.value(String.self, forProperty: "arguments")
  }

  var generatedContent: GeneratedContent {
    GeneratedContent(properties: [
      "name": GeneratedContent(name),
      "arguments": GeneratedContent(arguments)
    ])
  }
}

struct BugBotTool: Tool {
  let name = "bugbot_tool"
  let description = "Call a BugBot tool. name must be one of the supplied tool names; arguments must be a JSON object string."
  let recorder: ToolRecorder

  func call(arguments: BugBotToolArguments) async throws -> String {
    recorder.add(name: arguments.name, arguments: arguments.arguments)
    return "Tool call recorded. Continue only after its result is provided."
  }
}

func emit(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: []) else { return }
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write(Data([0x0a]))
}

func availabilityInfo() -> (Bool, String) {
  let status = SystemLanguageModel.default.availability
  let text = String(describing: status)
  return (text.contains("available") && !text.contains("unavailable"), text)
}

let raw = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) ?? "{}"
let request = (try? JSONSerialization.jsonObject(with: Data(raw.utf8), options: [])) as? [String: Any] ?? [:]
let (available, reason) = availabilityInfo()

if request["probe"] as? Bool == true {
  emit(["ok": true, "available": available, "reason": reason, "provider": "apple-ondevice"])
  exit(0)
}

guard available else {
  emit(["ok": false, "available": false, "reason": reason, "provider": "apple-ondevice"])
  exit(0)
}

let recorder = ToolRecorder()
let tools = request["tools"] as? [[String: Any]] ?? []
let toolSummary = tools.map { tool -> String in
  let fn = tool["function"] as? [String: Any] ?? [:]
  let name = fn["name"] as? String ?? ""
  let desc = fn["description"] as? String ?? ""
  return name + ": " + desc
}.joined(separator: "\n")

let messages = request["messages"] as? [[String: Any]] ?? []
var lines: [String] = []
for message in messages {
  let role = message["role"] as? String ?? "user"
  let content = message["content"] as? String ?? ""
  if content.isEmpty { continue }
  lines.append(role + ": " + content)
}
let prompt = lines.joined(separator: "\n")

let instructions = Instructions {
  """
  You are BugBot's on-device agent. Available tools:
  \(toolSummary.isEmpty ? "(none)" : toolSummary)
  When an action is required, call the single tool bugbot_tool with name = exact tool name and arguments = a JSON object string. Do not invent tool names. When no action is needed, answer directly in the user's language. Never claim an action was performed unless its tool result is provided.
  """
}

do {
  let session = LanguageModelSession(
    model: SystemLanguageModel.default,
    tools: [BugBotTool(recorder: recorder)],
    instructions: instructions
  )
  let response = try await session.respond(to: prompt)
  var calls: [[String: Any]] = []
  for (index, record) in recorder.records.enumerated() {
    calls.append([
      "id": "call_\(index + 1)",
      "type": "function",
      "function": [
        "name": record["name"] ?? "",
        "arguments": record["arguments"] ?? "{}"
      ]
    ])
  }
  emit(["ok": true, "available": true, "provider": "apple-ondevice", "content": response.content, "tool_calls": calls])
} catch {
  emit(["ok": false, "available": true, "provider": "apple-ondevice", "error": String(describing: error)])
}
