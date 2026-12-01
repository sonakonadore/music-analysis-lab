import AppKit
import CoreGraphics
import Darwin
import WebKit

// Run in a separate test bundle and note store, using the release controller and resources.
let arguments = CommandLine.arguments
guard arguments.count == 4 else { fatalError("run-ui-check <test-directory> <music.wav> <tone.mp3>") }
let output = URL(fileURLWithPath: arguments[1], isDirectory: true)
let inputWAV = URL(fileURLWithPath: arguments[2])
let inputMP3 = URL(fileURLWithPath: arguments[3])
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
signal(SIGPIPE, SIG_IGN)
let desktop = Desktop(dataDirectory: output.appendingPathComponent("test-data"))
let app = NSApplication.shared
app.setActivationPolicy(.regular)
app.delegate = desktop

@MainActor
func js(_ body: String, args: [String:Any] = [:]) async throws -> Any? {
    try await withCheckedThrowingContinuation { continuation in
        desktop.web.callAsyncJavaScript(body, arguments: args, in: nil, in: .page) { result in
            continuation.resume(with: result.map { $0 as Any? })
        }
    }
}
@MainActor
func until(_ expression: String, seconds: Double = 45) async throws {
    let end = Date().addingTimeInterval(seconds)
    repeat {
        if let value = try? await js("return !!(" + expression + ")"), value as? Bool == true { return }
        try await Task.sleep(nanoseconds: 150_000_000)
    } while Date() < end
    let detail = try? await js("return [document.querySelector('#time')?.textContent,document.querySelector('#play')?.getAttribute('aria-label'),document.querySelector('#toast')?.textContent,document.querySelector('.hero h2')?.textContent].join(' | ')")
    throw LabError("Timed out at \(expression) · \(String(describing:detail))")
}
@MainActor
func click(_ selector: String) async throws {
    _ = try await js("const element=document.querySelector(selector); if (!element) throw Error(selector); element.click(); return true",args:["selector":selector])
}
@MainActor
func navigate(_ page: String) async throws { try await click("[data-page='"+page+"']") }

@MainActor
func sampleScreenshot(_ name: String) async throws {
    try await Task.sleep(nanoseconds: 250_000_000)
    guard let cg = CGWindowListCreateImage(.null, .optionIncludingWindow, CGWindowID(desktop.window.windowNumber), [.boundsIgnoreFraming,.bestResolution]) else {
        throw LabError("앱 창을 캡처할 수 없습니다.")
    }
    try NSBitmapImageRep(cgImage:cg).representation(using:.png,properties:[:])!.write(to:output.appendingPathComponent(name+".png"))
}
@MainActor
func saveAs(_ selector: String, _ name: String) async throws -> Data {
    print("exporting "+name); fflush(stdout)
    let target = output.appendingPathComponent(name)
    desktop.chooseSaveDestination = { panel, _, completion in
        guard !panel.nameFieldStringValue.isEmpty else { completion(nil); return }
        completion(target)
    }
    try await click(selector)
    for _ in 0..<100 {
        if let bytes = try? Data(contentsOf:target), !bytes.isEmpty { return bytes }
        try await Task.sleep(nanoseconds:100_000_000)
    }
    throw LabError("export missing: " + name)
}
func require(_ yes: Bool, _ reason: String) throws { if !yes { throw LabError(reason) } }

@MainActor
func checkApp() async throws {
    var report: [String:Any] = [:]
    while desktop.web == nil { try await Task.sleep(nanoseconds:100_000_000) }
    try await until("document.querySelector('#overview-heat .main-svg') && document.querySelector('#busy').hidden",seconds:95)
    print("PASS launch + bundled engine", terminator:"\n"); fflush(stdout)
    if ProcessInfo.processInfo.environment["MAL_CHECK_TRANSPORT"] == "1" {
        desktop.application(app, open:[inputWAV])
        try await until("document.querySelector('.hero h2')?.textContent==='Transport validation' && document.querySelector('#busy').hidden")
        try await click("#play")
        let position = "Number(document.querySelector('#seek').value)"
        let playing = "document.querySelector('#play').getAttribute('aria-label')==='일시 정지'"
        try await until(playing + " && " + position + ">0.1 && " + position + "<2.5", seconds:8)
        try await until(playing + " && " + position + ">6 && " + position + "<9", seconds:10)
        try await click("#play")
        try await until("!(" + playing + ")")
        let paused = try await js("return " + position) as! Double
        try await Task.sleep(nanoseconds:500_000_000)
        let still = try await js("return " + position) as! Double
        try require(abs(paused-still)<0.1, "Playback advanced while paused")
        try await click("#play")
        try await until(playing + " && " + position + ">"+String(paused+0.25)+" && "+position+"<"+String(paused+3))
        try await click("#play")
        _ = try await js("await Plotly.relayout(document.querySelector('#wave'),{'xaxis.range[0]':12,'xaxis.range[1]':14});return true")
        try await click("[data-action=play-segment]")
        try await until(playing + " && " + position + ">=12 && " + position + "<14")
        try await until("!(" + playing + ") && Math.abs(" + position + "-14)<0.1 && document.querySelector('.hero .playback-message').hidden",seconds:5)
        print("PASS normal playback past 6s, pause, resume, and selected range 12–14s."); return
    }
    if ProcessInfo.processInfo.environment["MAL_CHECK_STEREO"] == "1" {
        desktop.application(app, open:[inputWAV])
        try await until("document.querySelector('.hero h2')?.textContent==='Stereo validation' && document.querySelector('#busy').hidden")
        try await until("document.querySelector('.dl').innerText.includes('48,000 Hz') && document.querySelector('.dl').innerText.includes('L / R')")
        try await navigate("audio")
        try await until("document.querySelector('#levels')?.data?.map(x=>x.name).join(',')==='L RMS,L Peak,R RMS,R Peak'")
        try await until("document.querySelectorAll('.stats .stat').length===4")
        try await click("[data-tab='Frequency']")
        try await until("document.querySelector('#spectrum')?.data?.length===2")
        let peaks = try await js("return document.querySelector('#spectrum').data.map(t=>t.x[t.y.indexOf(Math.max(...t.y.filter(v=>v!=null)))])")
        try require(peaks as? [Double] == [1500,15000], "Channel peaks")
        _ = try await js("const s=document.querySelector('#heat-channel');s.value='1';s.dispatchEvent(new Event('change',{bubbles:true}));return true")
        try await until("document.querySelector('#heat-channel').value==='1' && document.querySelector('#mel').nextElementSibling.textContent==='R'")
        _ = try await js("const s=document.querySelector('#heat-channel');s.value='-1';s.dispatchEvent(new Event('change',{bubbles:true}));return true")
        try await until("document.querySelector('#heat-channel').value==='-1' && document.querySelector('#mel').nextElementSibling.textContent.includes('L+R')")
        let combinedPlots = try await js("return {stft:document.querySelector('#stft').data[0].z,mel:document.querySelector('#mel').data[0].z}") as! [String:[[Double]]]

        try await click("[data-tab='Harmony']")
        try await until("document.querySelectorAll('#key-ranks tbody tr').length===12 && document.body.innerText.includes('8마디 구간')")
        try await click("[data-action=keyGrid]")
        _ = try await js("document.querySelector('#grid-meter').value='6/8';document.querySelector('#grid-bpm').value='120';document.querySelector('#grid-anchor').value='0.25';return true")
        try await click("[data-action=applyGrid]")
        try await until("document.querySelector('#key-grid-status')?.textContent.includes('6/8') && document.querySelectorAll('#key-regions tbody tr').length===2")
        _ = try await js("const s=document.querySelector('#key-region');s.value='0';s.dispatchEvent(new Event('change',{bubbles:true}));return true")
        try await until("document.querySelector('#key-ranks tbody').textContent.includes('부족')")
        try await click("[data-action=export]")
        let object = try JSONSerialization.jsonObject(with:try await saveAs("#export-0","stereo.json")) as! [String:Any]
        let result = (object["results"] as! [[String:Any]])[0]
        let grid = result["key_grid"] as! [String:Any]
        try require(grid["meter"] as? String == "6/8" && grid["anchor"] as? Double == 0.25, "Exported manual meter")
        try require(grid["bars_per_region"] as? Int == 8, "Exported eight-bar grid")
        let heat = result["heat"] as! [String:Any]
        try require(combinedPlots["stft"] == Array((heat["db"] as! [[Double]]).dropFirst()), "Combined STFT heatmap")
        try require(combinedPlots["mel"] == heat["mel_db"] as? [[Double]], "Combined mel heatmap")
        let channels = result["channel_results"] as! [[String:Any]]
        try require(channels.map{$0["label"] as? String} == ["L","R"], "Exported channel labels")
        let summaryCSV = String(decoding:try await saveAs("#export-1","stereo-summary.csv"),as:UTF8.self)
        let frameCSV = String(decoding:try await saveAs("#export-2","stereo-frames.csv"),as:UTF8.self)
        try require(summaryCSV.contains("L_rms_dbfs") && summaryCSV.contains("R_peak_dbfs"),"Channel level columns")
        try require(frameCSV.contains("L_peak_fs") && frameCSV.contains("R_rms_fs"),"Frame columns")
        try await click("#close-dialog"); try await navigate("compare")
        try await until("document.querySelector('#overlay')?.data?.length===4")
        print("PASS stereo native WAV, defaults, level traces, 1.5/15 kHz peaks, heat selector, comparison, JSON and both CSVs.")
        return
    }
    if ProcessInfo.processInfo.environment["MAL_CHECK_OUTPUT"] == "1" {
        // Drive the same transport the user clicks. The HAL may or may not be operational.
        desktop.application(app, open:[inputWAV])
        try await until("document.querySelector('.hero h2')?.textContent === '"+inputWAV.deletingPathExtension().lastPathComponent+"' && document.querySelector('#busy').hidden")
        try await click("#play")
        try await until("Number(document.querySelector('#seek').value)>0.12 || document.querySelector('.hero .playback-message').hidden===false",seconds:14)
        let real = try await js("return {position:Number(document.querySelector('#seek').value),message:document.querySelector('.hero .playback-message').textContent}")
        print("Real transport: \(String(describing:real))"); fflush(stdout)
        if let isPlaying = try await js("return document.querySelector('#play').getAttribute('aria-label')==='일시 정지'") as? Bool, isPlaying {try await click("#play")}
        try await navigate("book"); try await until("!document.querySelector('#play')")
        try await navigate("overview"); try await until("document.querySelector('#play')")
        // Simulate the driver never settling play(). No time progression is manufactured.
        _ = try await js("""
            window.originalAudio = window.Audio;
            window.testStalledPlay = false;
            window.Audio = class extends EventTarget {
                currentTime = 0;
                paused = true;
                play() { window.testStalledPlay = true; return new Promise(() => {}); }
                pause() { window.testStallPaused = true; }
                removeAttribute() {}
                load() {}
            };
            return true;
            """)
        try await click("#play")
        try await until("window.testStalledPlay", seconds:5)
        try await until("window.testStallPaused && !document.querySelector('.hero .playback-message').hidden", seconds:12)
        _ = try await js("window.Audio=window.originalAudio;return true")
        desktop.settingsMenu()
        try await until("document.querySelector('dialog[open] #cfg-fft')")
        try await click("#close-dialog")
        try JSONSerialization.data(withJSONObject:["actual":real ?? NSNull(),"stalled_output_detected":true,"settings_responsive":true],options:[.prettyPrinted]).write(to:output.appendingPathComponent("output-check.json"))
        print("PASS actual transport and stall recovery"); return
    }
    try await sampleScreenshot("01-Desktop")
    desktop.openMenu()
    try await Task.sleep(nanoseconds:500_000_000)
    try require(desktop.window.attachedSheet is NSOpenPanel, "Open dialog missing")
    (desktop.window.attachedSheet as? NSOpenPanel)?.cancel(nil)
    desktop.application(app, open:[inputWAV])
    try await until("document.querySelector('.hero h2')?.textContent === '"+inputWAV.deletingPathExtension().lastPathComponent+"' && document.querySelector('#busy').hidden")
    try await navigate("audio"); print("opened WAV"); fflush(stdout); try await click("#play")
    try await until("parseFloat(document.querySelector('#seek').value) > 0.12",seconds:12); try await click("#play")
    try await until("document.querySelector('#play').getAttribute('aria-label') === '재생'")
    for (tab,plotID) in [("Frequency","spectrum"),("Rhythm","events"),("Harmony","chroma"),("Time","levels")] {
        try await click("[data-tab='"+tab+"']"); try await until("document.querySelector('#"+plotID+" .main-svg')")
    }
    try await click("[data-action=export]")
    let bytes = try await saveAs("#export-0","music.json")
    let pack = try JSONSerialization.jsonObject(with:bytes) as! [String:Any]
    let r = (pack["results"] as! [[String:Any]])[0], frames = (r["frames"] as! [String:Any])["t"] as! [Double]
    let csv = try await saveAs("#export-2","frames.csv")
    try require(String(decoding:csv, as:UTF8.self).components(separatedBy:"\r\n").count == frames.count + 1,"Frame export row count")
    report["source"]=r["source"]; report["summary"]=r["summary"]; report["sha256"]=r["sha256"]; report["frames"]=frames.count
    try await click("#close-dialog")
    let png = try await saveAs("[data-image=levels]","levels.png")
    try require(Array(png.prefix(8)) == [137,80,78,71,13,10,26,10],"PNG export invalid")
    print("PASS native open/play/save/graphs",terminator:"\n"); fflush(stdout)
    desktop.application(app, open:[inputMP3])
    try await until("document.querySelector('.hero h2').textContent.includes('440Hz')")
    try await click("#play"); try await until("parseFloat(document.querySelector('#seek').value) > 0.12",seconds:12)
    try await navigate("compare"); try await click("[data-action=reference]")
    try await until("document.querySelector('#overlay')?.data?.length === 7 && document.querySelector('#busy').hidden")
    _ = try await js("const e=document.querySelector('#normalize'); e.value='normalized'; e.dispatchEvent(new Event('change',{bubbles:true})); return true")
    try await until("document.querySelector('#busy').hidden && document.querySelector('.chartcap').textContent.includes('정규화')")
    try await click("[data-action=export-compare]")
    let cmp=try JSONSerialization.jsonObject(with:try await saveAs("#export-0","comparison.json")) as! [String:Any]
    let results=cmp["results"] as! [[String:Any]]
    try require(results.count==4,"reference count")
    for item in results {
        let level=(item["summary"] as! [String:Any])["peak_dbfs"] as! Double
        try require(abs(level+1)<0.001,"normalized peak")
    }
    try await click("#close-dialog")
    try await navigate("lab"); try await click("#experiment-form button[type=submit]")
    try await until("document.querySelector('#exp-spectrum')?.data?.length === 2")
    let audition = try await js("const arr=[...document.querySelectorAll('.audition')]; for(const a of arr){await a.play();await new Promise(r=>setTimeout(r,300));if(a.currentTime<=0)throw Error('A/B playback');a.pause()} return arr.length")
    try require(audition as? Int==2,"two audition players")
    print("PASS comparison + experiment",terminator:"\n"); fflush(stdout)
    try await navigate("notes")
    _ = try await js("document.querySelector('#memo').value='Native test memo';return true")
    try await click("[data-action=save-note]")
    let store = output.appendingPathComponent("test-data/Listening Notes.json")
    for _ in 0..<25 { if FileManager.default.fileExists(atPath:store.path){break};try await Task.sleep(nanoseconds:100_000_000) }
    let noteData=try Data(contentsOf:store)
    try require(String(decoding:noteData,as:UTF8.self).contains("Native test memo"),"notes persistence")
    try await navigate("book"); try await click("[data-info=centroid]")
    try await until("document.querySelector('dialog[open] pre').textContent.includes('Σ')")
    try await click("#close-dialog"); desktop.settingsMenu()
    try await until("document.querySelector('#cfg-fft')");try await click("#close-dialog")
    report["checked"] = ["macOS window","open panel","Finder document-open dispatch","WAV playback","MP3 playback","all analysis tabs","native save panel","JSON","CSV","PNG","4-track normalized overlay","A/B playback","note store","glossary","settings"]
    try JSONSerialization.data(withJSONObject:report,options:[.prettyPrinted,.sortedKeys]).write(to:output.appendingPathComponent("report.json"))
}

Task { @MainActor in
    do { try await checkApp(); print("PASS desktop UI verification"); fflush(stdout); app.terminate(nil) }
    catch { fputs("FAIL: \(error)\n",stderr); exit(1) }
}
app.run()
