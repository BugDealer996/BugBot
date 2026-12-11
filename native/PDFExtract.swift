import Foundation
import PDFKit

// 轻量 PDF 文本提取工具：读取命令行传入的 PDF 路径，把全文写到 stdout。
// 使用 macOS 系统自带的 PDFKit，无第三方依赖、不联网、不落盘。
// 用法：PDFExtract <path.pdf>
guard CommandLine.arguments.count > 1 else {
    FileHandle.standardError.write(Data("usage: PDFExtract <path.pdf>\n".utf8))
    exit(2)
}

let path = CommandLine.arguments[1]
guard let doc = PDFDocument(url: URL(fileURLWithPath: path)) else {
    FileHandle.standardError.write(Data("PDF_OPEN_FAILED\n".utf8))
    exit(3)
}

let text = doc.string ?? ""
FileHandle.standardOutput.write(Data(text.utf8))
