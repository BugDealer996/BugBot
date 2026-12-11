/*
 BugBotVoice —— macOS 原生离线语音识别辅助程序
 用法：
   BugBotVoice once             录制一段指令，识别后输出一行 JSON 到 stdout 并退出
   BugBotVoice wake             常驻监听唤醒词（嘿BB / Hey BB / BB），唤醒后收音取指令
 输出协议（stdout 每行一个 JSON）：
   {"t":"status","v":"listening"}        开始收音
   {"t":"status","v":"wake"}             检测到唤醒词
   {"t":"text","v":"帮我发邮件给..."}     最终识别文本（一句指令）
   {"t":"error","v":"权限说明..."}        错误
 权限：首次运行会触发 macOS 麦克风 + 语音识别授权弹窗（系统强制，无法绕过）。
 全程使用 onDevice 离线识别，音频不上传网络。
*/
import Foundation
import Speech
import AVFoundation

// MARK: - 输出
func emit(_ type: String, _ value: String) {
    let obj: [String: Any] = ["t": type, "v": value]
    if let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
       var line = String(data: data, encoding: .utf8) {
        line += "\n"
        let bytes = Data(line.utf8)
        FileHandle.standardOutput.write(bytes)
        // 诊断日志：便于确认权限请求究竟走到哪一步
        let logPath = "/tmp/bugbot-voice.log"
        if let fh = FileHandle(forWritingAtPath: logPath) {
            fh.seekToEndOfFile()
            fh.write(bytes)
            fh.closeFile()
        } else {
            try? bytes.write(to: URL(fileURLWithPath: logPath))
        }
    }
}

// MARK: - 唤醒词匹配
// 中文识别器（zh-CN）常把 "Hey BB" 听成同音汉字，故做归一化 + 大量谐音容错。
func normalizeWake(_ text: String) -> String {
    var s = text.lowercased()
    for ch in [" ", "，", ",", "。", ".", "！", "!", "？", "?", "~", "～"] {
        s = s.replacingOccurrences(of: String(ch), with: "")
    }
    // 常见同音字统一到 b，便于匹配 bb。
    // 用户实测 "Hey BB" 被 zh-CN 识别成「Hey 笔鼻」，故必须覆盖鼻/鼻/毕等 bí/bì 音。
    for pair in [("逼", "b"), ("比", "b"), ("笔", "b"), ("币", "b"), ("必", "b"),
                 ("鼻", "b"), ("闭", "b"), ("壁", "b"), ("避", "b"), ("毕", "b"),
                 ("鄙", "b"), ("彼", "b"), ("弊", "b"), ("币", "b"), ("壁", "b"),
                 ("黑", "嘿"), ("嗨", "嘿"), ("咳", "嘿"),
                 ("诶", "嘿"), ("哎", "嘿"), ("喂", "嘿"), ("微", "嘿")] {
        s = s.replacingOccurrences(of: pair.0, with: pair.1)
    }
    return s.folding(options: .diacriticInsensitive, locale: nil)
}

func isWakeWord(_ text: String) -> Bool {
    let n = normalizeWake(text)
    // 实测：zh-CN 把 "Hey BB" 听成「嘿baby」「嘿笔鼻」「嘿BB」等多种形式。
    // 核心模式：以「嘿/hey」开头，紧跟着 b 音（bb / baby / 笔鼻）即唤醒。
    let wakes = ["heybb", "嘿bb", "heybaby", "嘿baby", "bb", "bugbot", "巴格波特", "小bot", "小博"]
    if wakes.contains(where: { n.contains($0) }) { return true }
    // 宽松兜底：出现「嘿」或「hey」，且其后紧跟 b 音（b/baby/笔鼻归一后的 b）
    if let range = n.range(of: "嘿") {
        let tail = String(n[range.lowerBound...])
        if tail.contains("b") { return true }
    }
    if n.contains("hey") && n.contains("b") { return true }
    return false
}

// 从识别文本里剥掉唤醒词前缀，得到真正的指令
func stripWakeWord(_ text: String) -> String {
    var s = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let patterns = [
        "^(?i)hey[\\s,，]*(b\\.?b\\.?|baby|笔鼻)[\\s,，]*",
        "^(嘿|嗨|黑|诶|喂)[\\s,，]*(b\\.?b\\.?|baby|笔鼻)[\\s,，]*",
        "^(嘿|嗨|黑|诶|喂)[\\s,，]*b\\.?b\\.?[\\s,，]*",
        // 谐音：Hey 笔鼻 / 嘿笔比 / 嘿逼逼 等
        "^(?i)hey[\\s,，]*(笔|鼻|逼|比|笔|币|必|毕)[\\s,，]*(鼻|笔|逼|比|币|必|毕)[\\s,，]*",
        "^(嘿|嗨|黑|诶|喂)[\\s,，]*(笔|鼻|逼|比|币|必|毕)[\\s,，]*(鼻|笔|逼|比|币|必|毕)[\\s,，]*",
        "^b\\.?b\\.?[\\s,，]*",
        "^(?i)hey[\\s,，]*bugbot[\\s,，]*",
        "^小?(bot|博)[\\s,，]*"
    ]
    for p in patterns {
        // 必须大小写不敏感：实测 zh-CN 把唤醒词转成「嘿BB / Hey BB」（大写 B），
        // 若用 options:[] 则模式里的小写 b 匹配不上，剥不掉前缀——
        // 结果把整个「嘿BB」当指令发给 Agent，对话窗看起来毫无反应。
        if let regex = try? NSRegularExpression(pattern: p, options: [.caseInsensitive]),
           let m = regex.firstMatch(in: s, options: [], range: NSRange(s.startIndex..., in: s)) {
            if let r = Range(m.range, in: s) { s = String(s[r.upperBound...]) }
            break
        }
    }
    return s.trimmingCharacters(in: .whitespacesAndNewlines)
}

// MARK: - 识别器
class Recognizer: NSObject, SFSpeechRecognizerDelegate {
    let recognizer: SFSpeechRecognizer
    let engine = AVAudioEngine()
    var request: SFSpeechAudioBufferRecognitionRequest?
    var task: SFSpeechRecognitionTask?
    var onPartial: ((String) -> Void)?
    var onFinal: ((String) -> Void)?
    var onFail: (() -> Void)?

    override init() {
        let locale = Locale(identifier: "zh-CN")
        self.recognizer = SFSpeechRecognizer(locale: locale)!
        super.init()
        self.recognizer.delegate = self
    }

    func requestPermission(_ done: @escaping (Bool) -> Void) {
        // 先查当前状态：已经授权过就直接开始，不再触发弹窗。
        // 这样只要用户授权一次，之后无论由谁拉起 helper 都能直接工作。
        let micAuthorized: Bool
        if #available(macOS 10.15, *) {
            micAuthorized = AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
        } else { micAuthorized = true }
        let speechAuthorized = SFSpeechRecognizer.authorizationStatus() == .authorized

        if micAuthorized && speechAuthorized {
            done(true)
            return
        }

        // 未授权的部分才申请；麦克风与语音识别独立申请，互不阻塞。
        let group = DispatchGroup()
        var micOK = micAuthorized
        var speechOK = speechAuthorized

        if !micOK {
            group.enter()
            if #available(macOS 10.15, *) {
                AVCaptureDevice.requestAccess(for: .audio) { granted in
                    micOK = granted
                    group.leave()
                }
            } else { micOK = true; group.leave() }
        }

        if !speechOK {
            group.enter()
            SFSpeechRecognizer.requestAuthorization { status in
                speechOK = (status == .authorized)
                group.leave()
            }
        }

        group.notify(queue: .main) {
            if !micOK {
                emit("error", "麦克风未授权：请在 系统设置→隐私与安全性→麦克风 中允许 BugBot")
            } else if !speechOK {
                emit("error", "语音识别未授权：请在 系统设置→隐私与安全性→语音识别 中允许 BugBot")
            }
            done(micOK && speechOK)
        }
    }

    func start(onPartial: @escaping (String) -> Void, onFinal: @escaping (String) -> Void, onFail: (() -> Void)? = nil) -> Bool {
        self.onPartial = onPartial
        self.onFinal = onFinal
        self.onFail = onFail
        stop()

        let req = SFSpeechAudioBufferRecognitionRequest()
        req.requiresOnDeviceRecognition = true   // 强制离线，音频不外传
        req.shouldReportPartialResults = true
        self.request = req

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            req.append(buffer)
        }
        engine.prepare()
        do { try engine.start() } catch { emit("error", "麦克风启动失败：\(error.localizedDescription)"); return false }

        self.task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            guard let self = self else { return }
            if let r = result {
                let text = r.bestTranscription.formattedString
                if r.isFinal {
                    self.onFinal?(text)
                    self.stop()
                } else {
                    self.onPartial?(text)
                }
            }
            if error != nil {
                self.stop()
                // 识别器会因「无语音/超时」频繁结束，必须通知上层重开，否则永久停摆
                self.onFail?()
            }
        }
        return true
    }

    func stop() {
        if engine.inputNode.inputFormat(forBus: 0).sampleRate > 0 {
            engine.inputNode.removeTap(onBus: 0)
        }
        task?.cancel()
        task = nil
        request?.endAudio()
        request = nil
        if engine.isRunning { engine.stop() }
    }
}

// MARK: - 主流程
let args = CommandLine.arguments
let mode = args.count > 1 ? args[1] : "once"
let rec = Recognizer()

// 关键：不要预判 authorizationStatus==denied 就退出。
// 麦克风与语音识别由系统分别弹窗授权；某些场景（ad-hoc 签名、由父进程 spawn）下
// status 查询会误报 denied，若据此秒退则系统永远不会弹窗、设置页也无记录——
// 这正是「点了没反应、设置页空白」的根因。正确做法是始终调用 request 触发系统弹窗，
// 只有回调明确拒绝才报错。
let permissionTimer = Timer.scheduledTimer(withTimeInterval: 60.0, repeats: false) { _ in
    emit("error", "权限请求超时：请在 系统设置→隐私与安全性→麦克风与语音识别 中允许 BugBot")
    exit(2)
}

rec.requestPermission { granted in
    permissionTimer.invalidate()
    DispatchQueue.main.async {
        if !granted {
            emit("error", "需要麦克风与语音识别权限：请在 系统设置→隐私与安全性→麦克风 中允许 BugBot")
            exit(2)
        }
        if mode == "wake" {
            runWake()
        } else {
            runOnce()
        }
    }
}

// 关键：顶层必须保持主运行循环，否则权限回调还没回来进程就退出，
// 系统来不及弹授权窗，设置页也不会出现 BugBot。
RunLoop.main.run()

func currentText(_ text: String) -> String { text }

func runOnce() {
    emit("status", "listening")
    var lastText = ""
    var silenceMs = 0
    _ = rec.start(onPartial: { text in
        if text != lastText { lastText = text; silenceMs = 0 }
    }, onFinal: { text in
        let final = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !final.isEmpty { emit("text", final) }
        exit(0)
    })
    // 定时检测停顿：文本 1.2 秒不再变化就手动收尾
    Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { timer in
        silenceMs += 200
        if !lastText.isEmpty && silenceMs >= 1200 {
            timer.invalidate()
            rec.stop()
            emit("text", lastText.trimmingCharacters(in: .whitespacesAndNewlines))
            exit(0)
        }
    }
    // 最长 10 秒兜底
    Timer.scheduledTimer(withTimeInterval: 10, repeats: false) { _ in
        rec.stop()
        if !lastText.isEmpty { emit("text", lastText.trimmingCharacters(in: .whitespacesAndNewlines)) }
        exit(0)
    }
}

func runWake() {
    emit("status", "wake")
    var buffer = ""           // 累积当前这句话的识别文本
    var lastChange = Date()   // 文本最后变化时间（用于判断停顿）
    var processing = false    // 正在收尾处理，避免重复触发
    var awaitingCommand = false  // 刚检测到单独的唤醒词，下一句直接当指令
    var awaitingSince = Date()

    // 统一处理一句完整的话。三种情况：
    //   ① 正在等指令 → 这一句整句就是指令（两段式：「嘿BB」→停→「放首歌」）
    //   ② 含唤醒词且后面带指令 → 剥掉前缀发指令（一段式：「嘿BB放首歌」）
    //   ③ 只说了唤醒词 → 进入等待，下一句当指令
    // 否则丢弃。关键：绝不在 partial 逐字阶段触发，必须等整句结束。
    func finishPhrase(_ raw: String) {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }

        if awaitingCommand {
            // 两段式：上一句只是「嘿BB」，这一句就是用户指令
            awaitingCommand = false
            emit("text", text)
        } else if isWakeWord(text) {
            let cmd = stripWakeWord(text).trimmingCharacters(in: .whitespacesAndNewlines)
            emit("status", "wake")
            if !cmd.isEmpty {
                // 一段式：唤醒词与指令在同一句
                emit("text", cmd)
            } else {
                // 只说了唤醒词：等下一句指令（8 秒内有效，超时自动取消）
                awaitingCommand = true
                awaitingSince = Date()
            }
        }
        buffer = ""
        lastChange = Date()
    }

    func beginListening() {
        processing = false
        buffer = ""
        lastChange = Date()
        _ = rec.start(onPartial: { text in
            if text != buffer {
                buffer = text
                lastChange = Date()
                // 不再逐词 emit("heard")：主进程并不消费 heard 事件，
                // 每个 partial 都 open/write/close 日志会造成高频磁盘 I/O 和卡顿。
                // 中间结果只在内存累积，等整句结束时统一判定唤醒词。
            }
        }, onFinal: { text in
            // final 到达：这是系统认定说完的一句，立即处理
            guard !processing else { return }
            processing = true
            finishPhrase(text.isEmpty ? buffer : text)
            DispatchQueue.main.async { beginListening() }
        }, onFail: {
            // 识别器结束/超时：若已有累积文本则当一句处理，然后重开。
            // 加节流：无语音/超时会频繁触发 onFail，立刻重开等于让引擎空转烧 CPU；
            // 延迟 400ms 并重开前清掉旧 buffer，避免风暴与重复处理同一句。
            DispatchQueue.main.async {
                if !buffer.isEmpty { finishPhrase(buffer) }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                    beginListening()
                }
            }
        })
    }
    beginListening()

    // 停顿检测：用户说完一句话后通常停顿 ~1.5 秒，此时主动收尾发送。
    // 不发则等系统的 final 回调兜底。
    Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { _ in
        // 「嘿BB」后 8 秒没说指令就取消等待，避免之后随口一句话被误当指令
        if awaitingCommand && Date().timeIntervalSince(awaitingSince) > 8 {
            awaitingCommand = false
        }
        if !processing && !buffer.isEmpty && Date().timeIntervalSince(lastChange) > 1.5 {
            processing = true
            let phrase = buffer
            rec.stop()
            finishPhrase(phrase)
            DispatchQueue.main.async { beginListening() }
        }
    }
}
