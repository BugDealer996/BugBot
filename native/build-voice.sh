#!/bin/bash
# 编译并签名 BugBotVoice helper app。
# 关键：必须是带 bundle ID + Info.plist 用途声明的正式 app，
# 否则 macOS TCC 不会弹麦克风/语音识别授权窗口，权限请求回调会卡死。
set -euo pipefail
cd "$(dirname "$0")"

echo "[voice] 编译 BugBotVoice.swift ..."
swiftc -O BugBotVoice.swift -o BugBotVoice.app/Contents/MacOS/BugBotVoice

echo "[voice] ad-hoc 签名 helper app ..."
codesign --force --deep --sign - BugBotVoice.app

echo "[voice] 校验签名 ..."
codesign --verify --deep --strict BugBotVoice.app && echo "[voice] 签名有效"

echo "[voice] bundle ID: $(defaults read "$(pwd)/BugBotVoice.app/Contents/Info" CFBundleIdentifier 2>/dev/null || echo 'com.bugdealer996.bugbot.voice')"
echo "[voice] 完成：native/BugBotVoice.app"

# 编译 PDF 文本提取工具（系统 PDFKit，无第三方依赖）
if [ -f "PDFExtract.swift" ]; then
  echo "[pdf] 编译 PDFExtract.swift ..."
  swiftc -O PDFExtract.swift -o PDFExtract
  echo "[pdf] 完成：native/PDFExtract"
fi
