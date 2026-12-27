// Way W4 on iOS: one still picture as Bayer RAW (not Apple ProRAW), delivered by AVFoundation as a DNG.
// NOT BUILT YET (boundary B-0004): parsed by swiftc 6.4.4 on Linux, never compiled against Apple's SDK.
// Wiring: this file is the only copy. ios/App/App.xcodeproj/project.pbxproj compiles it into the App target by
// path (../../native/W4/ios/W4CapturePlugin.swift), and ios/App/App/FishifryBridgeViewController.swift registers
// it in capacitorDidLoad(). Info.plist carries NSCameraUsageDescription.
// Web side: bridge methods W4.capabilities, W4.captureStill, W4.read, W4.discard (src/ways/W4/capture.ts).

import AVFoundation
import Capacitor
import Foundation

@objc(W4CapturePlugin)
public class W4CapturePlugin: CAPPlugin, CAPBridgedPlugin, AVCapturePhotoCaptureDelegate {
    public let identifier = "W4CapturePlugin"
    public let jsName = "FishifryW4"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "capabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "captureStill", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "discard", returnType: CAPPluginReturnPromise)
    ]

    private let queue = DispatchQueue(label: "fishifry.w4")
    private var session: AVCaptureSession?
    private var pending: CAPPluginCall?
    private var files: [String: URL] = [:]
    private var counter = 0

    /// A photo session on the back wide-angle camera. Apple: Bayer RAW is offered on single cameras such as wide and tele.
    private func makeSession() throws -> (AVCaptureSession, AVCapturePhotoOutput) {
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else {
            throw NSError(domain: "fishifry.w4", code: 1, userInfo: [NSLocalizedDescriptionKey: "No back wide-angle camera"])
        }
        let session = AVCaptureSession()
        session.beginConfiguration()
        session.sessionPreset = .photo
        let input = try AVCaptureDeviceInput(device: device)
        let output = AVCapturePhotoOutput()
        guard session.canAddInput(input), session.canAddOutput(output) else {
            throw NSError(domain: "fishifry.w4", code: 2, userInfo: [NSLocalizedDescriptionKey: "The camera refused a photo session"])
        }
        session.addInput(input)
        session.addOutput(output)
        session.commitConfiguration()
        return (session, output)
    }

    private func bayerFormat(_ output: AVCapturePhotoOutput) -> OSType? {
        return output.availableRawPhotoPixelFormatTypes.first { AVCapturePhotoOutput.isBayerRAWPixelFormat($0) }
    }

    private func whenAllowed(_ call: CAPPluginCall, _ work: @escaping () -> Void) {
        AVCaptureDevice.requestAccess(for: .video) { granted in
            if granted { self.queue.async(execute: work) } else { call.reject("Camera permission is needed to read the sensor") }
        }
    }

    @objc func capabilities(_ call: CAPPluginCall) {
        whenAllowed(call) {
            do {
                // The session is kept alive while the output is asked: the formats belong to an output that is
                // connected to a session with a video source.
                let (session, output) = try self.makeSession()
                let (formats, bayer) = withExtendedLifetime(session) {
                    (output.availableRawPhotoPixelFormatTypes, self.bayerFormat(output) != nil)
                }
                var result: [String: Any] = ["raw": bayer, "details": ["RAW photo pixel formats offered: \(formats.count)"]]
                if !bayer { result["reason"] = "the camera offers no Bayer RAW photo format" }
                call.resolve(result)
            } catch {
                call.resolve(["raw": false, "reason": error.localizedDescription, "details": []])
            }
        }
    }

    @objc func captureStill(_ call: CAPPluginCall) {
        whenAllowed(call) {
            guard self.pending == nil else { call.reject("A capture is already running"); return }
            do {
                let (session, output) = try self.makeSession()
                guard let format = self.bayerFormat(output) else { call.reject("The camera offers no Bayer RAW photo format"); return }
                self.session = session
                self.pending = call
                session.startRunning()
                // Give exposure and white balance a moment on the running session, then take one RAW photo.
                self.queue.asyncAfter(deadline: .now() + 1.0) {
                    let settings = AVCapturePhotoSettings(rawPixelFormatType: format)
                    output.capturePhoto(with: settings, delegate: self)
                }
            } catch {
                call.reject(error.localizedDescription, nil, error)
            }
        }
    }

    public func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        queue.async {
            guard let call = self.pending else { return }
            self.pending = nil
            self.session?.stopRunning()
            self.session = nil
            if let error = error { call.reject(error.localizedDescription, nil, error); return }
            // fileDataRepresentation() of a RAW photo "returns the data in the industry-standard DNG file format".
            guard photo.isRawPhoto, let data = photo.fileDataRepresentation() else { call.reject("The camera returned no RAW photo"); return }
            self.counter += 1
            let handle = "w4-\(self.counter)"
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(handle).dng")
            do {
                try data.write(to: url, options: .atomic)
            } catch {
                call.reject(error.localizedDescription, nil, error)
                return
            }
            self.files[handle] = url
            let record: [String: Any] = [
                "platform": "ios",
                "path": "avfoundation/bayer-raw",
                "details": ["AVCapturePhotoOutput.isBayerRAWPixelFormat: true", "AVCapturePhoto.isRawPhoto: true", "Apple ProRAW: not enabled"]
            ]
            call.resolve(["handle": handle, "name": "fishifry-capture-\(self.counter).dng", "size": data.count, "record": record])
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        queue.async {
            guard let url = self.files[call.getString("handle") ?? ""], let offset = call.getInt("offset"), let length = call.getInt("length"),
                  offset >= 0, length >= 0, let file = try? FileHandle(forReadingFrom: url) else {
                call.reject("Unknown capture or range")
                return
            }
            defer { try? file.close() }
            do {
                try file.seek(toOffset: UInt64(offset))
                let data = try file.read(upToCount: length) ?? Data()
                call.resolve(["base64": data.base64EncodedString()])
            } catch {
                call.reject(error.localizedDescription, nil, error)
            }
        }
    }

    @objc func discard(_ call: CAPPluginCall) {
        queue.async {
            if let url = self.files.removeValue(forKey: call.getString("handle") ?? "") { try? FileManager.default.removeItem(at: url) }
            call.resolve()
        }
    }
}
