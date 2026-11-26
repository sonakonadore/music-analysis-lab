import AppKit
import UniformTypeIdentifiers
@preconcurrency import WebKit

typealias Reply = (Any?, String?) -> Void

final class DropWebView: WKWebView {
    var receiveFiles: (([URL]) -> Void)?
    private func fileURLs(_ sender: NSDraggingInfo) -> [URL] {
        (sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
    }
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        fileURLs(sender).isEmpty ? super.draggingEntered(sender) : .copy
    }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        fileURLs(sender).isEmpty ? super.draggingUpdated(sender) : .copy
    }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let urls = fileURLs(sender)
        if urls.isEmpty { return super.performDragOperation(sender) }
        receiveFiles?(urls); return true
    }
}

final class Desktop: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    let resources = Bundle.main.resourceURL!
    let fm = FileManager.default
    let session: URL
    let support: URL
    let cache: URL
    lazy var engine = AnalysisEngine(resources: resources, cache: cache)
    var window: NSWindow!
    var web: DropWebView!
    // A test target can provide a temporary destination while exercising the same writer.
    var chooseSaveDestination: (NSSavePanel, NSWindow, @escaping (URL?) -> Void) -> Void = { panel, window, done in
        panel.beginSheetModal(for: window) { response in done(response == .OK ? panel.url : nil) }
    }
    private var sources: [String: URL] = [:]
    private var sourceNames: [String: String] = [:]
    private var pendingURLs = [URL]()
    private var ready = false
    init(dataDirectory: URL? = nil) {
        session = FileManager.default.temporaryDirectory.appendingPathComponent("MusicAnalysis-" + UUID().uuidString)
        let identifier = Bundle.main.bundleIdentifier ?? "local.music-analysis-lab.desktop"
        support = dataDirectory ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(identifier)
        cache = dataDirectory?.appendingPathComponent("Cache") ?? FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent(identifier)
        super.init()
    }

    func applicationDidFinishLaunching(_ event: Notification) {
        do {
            for url in [session, cache] { try fm.createDirectory(at: url, withIntermediateDirectories: true) }
            buildMenu()
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            config.mediaTypesRequiringUserActionForPlayback = []
            config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "lab")
            web = DropWebView(frame: .zero, configuration: config)
            web.registerForDraggedTypes([.fileURL])
            web.receiveFiles = { [weak self] urls in self?.openAudioURLs(urls) }
            web.navigationDelegate = self
            let frame = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1440, height: 900)
            let width = min(1320, frame.width * 0.93), height = min(900, frame.height * 0.91)
            window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: width, height: height),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
            window.title = "Music Analysis Lab"
            window.minSize = NSSize(width: 700, height: 490)
            window.contentView = web
            window.center()
            window.setFrameAutosaveName("Music Analysis Lab Main Window")
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            let ui = resources.appendingPathComponent("interface", isDirectory: true)
            web.loadFileURL(ui.appendingPathComponent("index.html"), allowingReadAccessTo: ui)
        } catch { NSApp.presentError(error); NSApp.terminate(nil) }
    }

    func application(_ application: NSApplication, open urls: [URL]) { openAudioURLs(urls) }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ event: Notification) {
        engine.stop()
        try? fm.removeItem(at: session)
    }

    private func buildMenu() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem(); bar.addItem(item)
            let result = NSMenu(title: title); item.submenu = result; return result
        }
        let app = menu("Music Analysis Lab")
        app.addItem(withTitle: "Music Analysis Lab 정보", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        let settings = app.addItem(withTitle: "분석 설정…", action: #selector(settingsMenu), keyEquivalent: ","); settings.target = self
        app.addItem(withTitle: "Music Analysis Lab 가리기", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Music Analysis Lab 종료", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu("파일")
        let open = file.addItem(withTitle: "음원 열기…", action: #selector(openMenu), keyEquivalent: "o"); open.target = self
        file.addItem(withTitle: "창 닫기", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = menu("편집")
        for (title, selector, key) in [("실행 취소","undo:","z"),("오려두기","cut:","x"),("복사","copy:","c"),("붙여넣기","paste:","v"),("전체 선택","selectAll:","a")] {
            edit.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        let windows = menu("윈도우"); NSApp.windowsMenu = windows
        windows.addItem(withTitle: "최소화", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        NSApp.mainMenu = bar
    }

    @objc func openMenu() { choose { urls in self.openAudioURLs(urls) } }
    @objc func settingsMenu() { web?.evaluateJavaScript("window.openSettings?.()") }
    private func choose(_ completion: @escaping ([URL]) -> Void) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = ["wav","aif","aiff","flac","mp3","ogg"].compactMap { UTType(filenameExtension: $0) }
        panel.allowsMultipleSelection = true; panel.canChooseDirectories = false
        panel.prompt = "음원 열기"
        panel.beginSheetModal(for: window) { result in completion(result == .OK ? panel.urls : []) }
    }

    // The web content gets opaque per-session identifiers, never file access.
    private func register(_ url: URL, snapshot: Bool) throws -> [String: String] {
        guard url.isFileURL else { throw LabError("로컬 음원 파일을 선택하세요.") }
        let meta = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
        guard meta.isRegularFile == true, let size = meta.fileSize, size > 0, size <= 128 * 1024 * 1024 else {
            throw LabError("음원은 비어 있지 않은 128 MiB 이하 파일이어야 합니다.")
        }
        let token = UUID().uuidString
        let stored = snapshot ? session.appendingPathComponent(token).appendingPathExtension(url.pathExtension) : url
        if snapshot { try fm.copyItem(at: url, to: stored) }
        sources[token] = stored; sourceNames[token] = url.lastPathComponent
        return ["name": url.lastPathComponent, "token": token]
    }

    func openAudioURLs(_ urls: [URL]) {
        guard !urls.isEmpty else { return }
        guard ready else { pendingURLs.append(contentsOf: urls); return }
        let files = urls.compactMap { url -> [String:String]? in
            do { return try register(url, snapshot: true) }
            catch { NSApp.presentError(error); return nil }
        }
        web.callAsyncJavaScript("await window.receiveAudioFiles(files); return true", arguments: ["files": files], in: nil, in: .page) { result in
            if case .failure(let err) = result { NSApp.presentError(err) }
        }
    }

    private func source(_ m: [String:Any]) throws -> (String, URL) {
        guard let token = m["token"] as? String, let url = sources[token] else { throw LabError("음원을 다시 열어 주세요.") }
        return (token, url)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler reply: @escaping Reply) {
        let index = resources.appendingPathComponent("interface/index.html").standardizedFileURL
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.standardizedFileURL == index,
              let m = message.body as? [String: Any], let action = m["action"] as? String else {
            reply(nil, "앱 요청을 확인할 수 없습니다."); return
        }
        do {
            switch action {
            case "ready":
                ready = true; reply(true,nil)
                let urls = pendingURLs; pendingURLs.removeAll(); openAudioURLs(urls)
            case "example":
                let names = ["Amber Circuit.wav", "Amber Circuit - Filtered.flac"]
                guard let i = m["index"] as? Int, names.indices.contains(i) else { throw LabError("예제를 찾을 수 없습니다.") }
                reply(try register(resources.appendingPathComponent("examples/" + names[i]), snapshot: false), nil)
            case "choose":
                choose { urls in
                    do { reply(try urls.map { try self.register($0, snapshot: true) }, nil) }
                    catch { reply(nil, error.localizedDescription) }
                }
            case "analyze", "experiment":
                var request: [String: Any] = ["action": action, "settings": m["settings"] ?? [:]]
                if action == "analyze" {
                    let (token, url) = try source(m)
                    request["path"] = url.path; request["name"] = sourceNames[token]
                } else { request["parameters"] = m["parameters"] }
                engine.submit(request) { result in
                    switch result { case .success(let json): reply(json,nil); case .failure(let err): reply(nil,err.localizedDescription) }
                }
            case "readMedia":
                let (_, url) = try source(m)
                let offset = m["offset"] as? Int ?? 0
                guard offset >= 0 else { throw LabError("오디오 위치가 올바르지 않습니다.") }
                let file = try FileHandle(forReadingFrom: url)
                defer { try? file.close() }
                try file.seek(toOffset: UInt64(offset))
                let data = try file.read(upToCount: 1024 * 1024) ?? Data()
                reply(["data":data.base64EncodedString(),"length":data.count],nil)
            case "preparePCM":
                let (token, url) = try source(m)
                let target = session.appendingPathComponent(token + "-playback.wav")
                let pcmToken = token + "-pcm"
                if sources[pcmToken] != nil { reply(pcmToken, nil); return }
                engine.submit(["action":"pcm", "path":url.path, "destination":target.path]) { result in
                    do {
                        let envelope = try JSONSerialization.jsonObject(with: Data(try result.get().utf8)) as? [String:Any]
                        guard envelope?["result"] as? Bool == true else {
                            throw LabError(envelope?["error"] as? String ?? "재생용 PCM 변환에 실패했습니다.")
                        }
                        self.sources[pcmToken] = target
                        reply(pcmToken,nil)
                    } catch { reply(nil,error.localizedDescription) }
                }
            case "notes": reply(try readNotes(),nil)
            case "saveNote":
                guard let note = m["note"] as? [String: Any], let hash = note["sha256"] as? String,
                      hash.count == 64, hash.allSatisfy(\.isHexDigit) else { throw LabError("올바른 감상 기록을 선택하세요.") }
                var all = try readNotes(); all[hash] = note
                try fm.createDirectory(at: support, withIntermediateDirectories: true)
                try JSONSerialization.data(withJSONObject: all, options: [.prettyPrinted,.sortedKeys]).write(to: support.appendingPathComponent("Listening Notes.json"), options: .atomic)
                reply(true,nil)
            case "save": try save(m, reply: reply)
            default: throw LabError("지원하지 않는 요청입니다.")
            }
        } catch { reply(nil,error.localizedDescription) }
    }

    private func readNotes() throws -> [String:Any] {
        let url = support.appendingPathComponent("Listening Notes.json")
        if !fm.fileExists(atPath: url.path) { return [:] }
        guard let notes = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String:Any] else {
            throw LabError("감상 기록 형식을 확인할 수 없습니다.")
        }
        return notes
    }

    private func save(_ m: [String: Any], reply: @escaping Reply) throws {
        guard let proposed = m["name"] as? String else { throw LabError("파일 이름이 필요합니다.") }
        let name = (proposed as NSString).lastPathComponent
        guard let type = UTType(filenameExtension: (name as NSString).pathExtension), !name.isEmpty else { throw LabError("저장 형식이 올바르지 않습니다.") }
        let bytes: Data
        if let text = m["text"] as? String { bytes = Data(text.utf8) }
        else if let encoded = m["base64"] as? String, let data = Data(base64Encoded: encoded) { bytes = data }
        else { throw LabError("저장할 데이터를 읽을 수 없습니다.") }
        let panel = NSSavePanel(); panel.nameFieldStringValue = name; panel.allowedContentTypes = [type]
        chooseSaveDestination(panel, window) { destination in
            guard let url = destination else { reply(false,nil); return }
            do { try bytes.write(to: url, options: .atomic); reply(true,nil) }
            catch { reply(nil,error.localizedDescription) }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.navigationType == .linkActivated, url?.scheme == "https", url?.host == "librosa.org", let url {
            NSWorkspace.shared.open(url); decisionHandler(.cancel); return
        }
        let local = resources.appendingPathComponent("interface/index.html").standardizedFileURL
        decisionHandler(url?.standardizedFileURL == local ? .allow : .cancel)
    }
}
