import Foundation
import CryptoKit

@objc(CortexOtaCrypto)
public final class CortexOtaCrypto: NSObject {
    private static let lock = NSLock()
    private static var activeTasks: [String: URLSessionDownloadTask] = [:]

    @objc(verifyEd25519:signature:message:)
    public static func verifyEd25519(
        _ publicKeyBase64: String,
        signature signatureBase64: String,
        message messageBase64: String
    ) -> Bool {
        guard
            let pubData = Data(base64Encoded: publicKeyBase64),
            pubData.count == 32,
            let sigData = Data(base64Encoded: signatureBase64),
            sigData.count == 64,
            let msgData = Data(base64Encoded: messageBase64)
        else {
            return false
        }

        do {
            let publicKey = try Curve25519.Signing.PublicKey(rawRepresentation: pubData)
            return publicKey.isValidSignature(sigData, for: msgData)
        } catch {
            return false
        }
    }

    @objc(sha256File:)
    public static func sha256File(_ path: String) -> String {
        guard let handle = FileHandle(forReadingAtPath: path) else {
            return ""
        }
        defer { try? handle.close() }

        var hasher = SHA256()
        while true {
            let chunk = autoreleasepool { () -> Data? in
                do {
                    return try handle.read(upToCount: 65536)
                } catch {
                    return nil
                }
            }
            guard let data = chunk, !data.isEmpty else {
                break
            }
            hasher.update(data: data)
        }

        let digest = hasher.finalize()
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    @objc(startDownload:destinationPath:timeoutMs:maxBytes:onComplete:)
    public static func startDownload(
        _ urlString: String,
        destinationPath: String,
        timeoutMs: Int,
        maxBytes: Int64,
        onComplete: @escaping (String) -> Void
    ) -> String {
        let taskId = UUID().uuidString
        guard let url = URL(string: urlString) else {
            onComplete("{\"code\":\"DOWNLOAD_FAILED\",\"message\":\"Invalid URL\"}")
            return taskId
        }

        let config = URLSessionConfiguration.ephemeral
        let timeoutSec = max(1.0, Double(timeoutMs) / 1000.0)
        config.timeoutIntervalForRequest = timeoutSec
        config.timeoutIntervalForResource = timeoutSec * 4.0
        config.requestCachePolicy = .reloadIgnoringLocalCacheData

        let session = URLSession(configuration: config)
        let task = session.downloadTask(with: url) { tempUrl, response, error in
            lock.lock()
            activeTasks.removeValue(forKey: taskId)
            lock.unlock()
            defer { session.finishTasksAndInvalidate() }

            if let nsErr = error as NSError? {
                let code = nsErr.code == NSURLErrorCancelled ? "DOWNLOAD_ABORTED" : "DOWNLOAD_FAILED"
                let msg = nsErr.localizedDescription.replacingOccurrences(of: "\"", with: "'")
                DispatchQueue.main.async {
                    onComplete("{\"code\":\"\(code)\",\"message\":\"\(msg)\"}")
                }
                return
            }

            if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
                DispatchQueue.main.async {
                    onComplete("{\"code\":\"DOWNLOAD_FAILED\",\"message\":\"HTTP \(http.statusCode)\"}")
                }
                return
            }

            guard let tempUrl = tempUrl else {
                DispatchQueue.main.async {
                    onComplete("{\"code\":\"DOWNLOAD_FAILED\",\"message\":\"Missing downloaded temp file\"}")
                }
                return
            }

            let fm = FileManager.default
            do {
                let attrs = try fm.attributesOfItem(atPath: tempUrl.path)
                let fileSize = (attrs[.size] as? NSNumber)?.int64Value ?? 0
                if maxBytes > 0 && fileSize > maxBytes {
                    try? fm.removeItem(at: tempUrl)
                    DispatchQueue.main.async {
                        onComplete("{\"code\":\"SIZE_MISMATCH\",\"message\":\"Downloaded file exceeds maxBytes\"}")
                    }
                    return
                }

                let dstUrl = URL(fileURLWithPath: destinationPath)
                try fm.createDirectory(
                    at: dstUrl.deletingLastPathComponent(),
                    withIntermediateDirectories: true,
                    attributes: nil
                )
                if fm.fileExists(atPath: destinationPath) {
                    try fm.removeItem(at: dstUrl)
                }
                try fm.moveItem(at: tempUrl, to: dstUrl)
                DispatchQueue.main.async {
                    onComplete("")
                }
            } catch {
                let msg = error.localizedDescription.replacingOccurrences(of: "\"", with: "'")
                DispatchQueue.main.async {
                    onComplete("{\"code\":\"STORAGE_ERROR\",\"message\":\"\(msg)\"}")
                }
            }
        }

        lock.lock()
        activeTasks[taskId] = task
        lock.unlock()
        task.resume()
        return taskId
    }

    @objc(cancelDownload:)
    public static func cancelDownload(_ taskId: String) {
        lock.lock()
        let task = activeTasks.removeValue(forKey: taskId)
        lock.unlock()
        task?.cancel()
    }
}
