import Foundation

struct LabError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

/// A private, persistent process keeps the Python imports warm. One command at a
/// time is sent over anonymous pipes. No ports or system Python are involved.
final class AnalysisEngine {
    private let resources: URL
    private let cache: URL
    private let queue = DispatchQueue(label: "local.music-analysis.engine", qos: .userInitiated)
    private var process: Process?
    private var input: FileHandle?
    private var output: FileHandle?

    init(resources: URL, cache: URL) { self.resources = resources; self.cache = cache }

    private func launchIfNeeded() throws {
        if process?.isRunning == true { return }
        let child = Process(), request = Pipe(), response = Pipe()
        child.executableURL = resources.appendingPathComponent("runtime/bin/python3.13")
        child.arguments = ["-I", "-B", "-u", resources.appendingPathComponent("engine/worker.py").path]
        child.currentDirectoryURL = resources
        child.environment = [
            "PATH": "/usr/bin:/bin", "HOME": NSHomeDirectory(), "TMPDIR": NSTemporaryDirectory(),
            "LANG": "en_US.UTF-8", "NUMBA_CACHE_DIR": cache.appendingPathComponent("Numba").path,
            "OPENBLAS_NUM_THREADS": "1", "VECLIB_MAXIMUM_THREADS": "1"
        ]
        child.standardInput = request
        child.standardOutput = response
        child.standardError = FileHandle.standardError
        try child.run()
        process = child; input = request.fileHandleForWriting; output = response.fileHandleForReading
    }

    func submit(_ command: [String: Any], completion: @escaping (Result<String, Error>) -> Void) {
        queue.async {
            let result = Result<String, Error> {
                try self.launchIfNeeded()
                guard let input = self.input, let output = self.output else { throw LabError("분석 엔진 초기화에 실패했습니다.") }
                var request = try JSONSerialization.data(withJSONObject: command)
                request.append(10)
                try input.write(contentsOf: request)
                var data = Data()
                while data.last != 10 {
                    let bytes = output.availableData
                    guard !bytes.isEmpty else { throw LabError("분석 엔진이 종료되었습니다. 파일을 다시 열어 주세요.") }
                    data.append(bytes)
                }
                guard let json = String(data: data, encoding: .utf8) else { throw LabError("분석 결과를 읽을 수 없습니다.") }
                return json
            }
            if case .failure = result {
                if self.process?.isRunning == true { self.process?.terminate() }
                self.process = nil; self.input = nil; self.output = nil
            }
            DispatchQueue.main.async { completion(result) }
        }
    }

    func stop() {
        queue.async {
            try? self.input?.close()
            if self.process?.isRunning == true { self.process?.terminate() }
        }
    }
}
