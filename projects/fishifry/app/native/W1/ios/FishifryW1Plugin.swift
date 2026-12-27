// W1 device side for iOS: asks the Photos library for an item's stored original.
//
// UNBUILT: written to Apple's documented PhotoKit API on a host with no Xcode; the first compile may have fixes.
// The JS side is src/ways/W1 (protocol.ts names every method and answer). Nothing here uses the network unless
// the person allowed Photos to download an original from iCloud (allowNetwork).
//
// Wiring: this file is the only copy. ios/App/App.xcodeproj/project.pbxproj compiles it into the App target by
// path (../../native/W1/ios/FishifryW1Plugin.swift), and ios/App/App/FishifryBridgeViewController.swift registers
// it in capacitorDidLoad(). Info.plist carries NSPhotoLibraryUsageDescription.

import Capacitor
import Photos
import PhotosUI
import UIKit
import UniformTypeIdentifiers

@objc(FishifryW1Plugin)
public class FishifryW1Plugin: CAPPlugin, CAPBridgedPlugin, PHPickerViewControllerDelegate {
    public let identifier = "FishifryW1Plugin"
    public let jsName = "FishifryW1"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "access", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "describe", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "adjustment", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyOut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "release", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise)
    ]

    /// One copy in progress. Photos calls both handlers on one serial queue, so no lock is needed inside.
    private final class Copy {
        var written: Int64 = 0
        var finished = false
        var requestID: PHAssetResourceDataRequestID = PHInvalidAssetResourceDataRequestID
    }

    private let lock = NSLock()
    private var files: [String: URL] = [:]
    private var counter = 0
    private var pickCall: CAPPluginCall?

    private var folder: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("fishifry-w1", isDirectory: true)
    }

    override public func load() {
        // Copies left by an earlier run are not needed again.
        try? FileManager.default.removeItem(at: folder)
    }

    // MARK: - handles for private copies

    private func newFile(named name: String) -> (String, URL)? {
        lock.lock()
        counter += 1
        let token = "w1-\(counter)"
        lock.unlock()
        let directory = folder.appendingPathComponent(token, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } catch {
            return nil
        }
        let url = directory.appendingPathComponent(name.isEmpty ? "original" : name)
        lock.lock()
        files[token] = url
        lock.unlock()
        return (token, url)
    }

    private func file(_ token: String) -> URL? {
        lock.lock()
        defer { lock.unlock() }
        return files[token]
    }

    private func forget(_ token: String) {
        lock.lock()
        let url = files.removeValue(forKey: token)
        lock.unlock()
        if let url = url {
            try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
        }
    }

    // MARK: - names

    private func accessName(_ status: PHAuthorizationStatus) -> String {
        switch status {
        case .authorized: return "authorized"
        case .limited: return "limited"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "notDetermined"
        @unknown default: return "denied"
        }
    }

    private func typeName(_ type: PHAssetResourceType) -> String {
        switch type {
        case .photo: return "photo"
        case .video: return "video"
        case .audio: return "audio"
        case .alternatePhoto: return "alternatePhoto"
        case .fullSizePhoto: return "fullSizePhoto"
        case .fullSizeVideo: return "fullSizeVideo"
        case .adjustmentData: return "adjustmentData"
        case .adjustmentBasePhoto: return "adjustmentBasePhoto"
        case .pairedVideo: return "pairedVideo"
        case .fullSizePairedVideo: return "fullSizePairedVideo"
        case .adjustmentBasePairedVideo: return "adjustmentBasePairedVideo"
        case .adjustmentBaseVideo: return "adjustmentBaseVideo"
        default: return "other(\(type.rawValue))"
        }
    }

    private func mime(_ resource: PHAssetResource) -> String {
        if #available(iOS 26.0, *) {
            return resource.contentType.preferredMIMEType ?? ""
        }
        return UTType(resource.uniformTypeIdentifier)?.preferredMIMEType ?? ""
    }

    private func name(_ resource: PHAssetResource) -> String {
        if #available(iOS 27.0, *) {
            return resource.filename ?? ""
        }
        return resource.originalFilename
    }

    // MARK: - the library

    private var status: PHAuthorizationStatus {
        PHPhotoLibrary.authorizationStatus(for: .readWrite)
    }

    private func asset(_ ref: String) -> PHAsset? {
        PHAsset.fetchAssets(withLocalIdentifiers: [ref], options: nil).firstObject
    }

    /// The item for the call's `ref`, or nil after rejecting the call. Never prompts.
    private func readableAsset(_ call: CAPPluginCall) -> PHAsset? {
        guard status == .authorized || status == .limited else {
            call.reject("fishifry may not read the photo library", "NO_ACCESS")
            return nil
        }
        guard let ref = call.getString("ref"), let asset = asset(ref) else {
            call.reject("the library returned no item for this identifier", "NOT_FOUND")
            return nil
        }
        return asset
    }

    private func resource(_ call: CAPPluginCall, of asset: PHAsset) -> PHAssetResource? {
        let wanted = call.getString("type") ?? "photo"
        guard let found = PHAssetResource.assetResources(for: asset).first(where: { typeName($0.type) == wanted }) else {
            call.reject("the item has no \(wanted) resource", "NOT_FOUND")
            return nil
        }
        return found
    }

    private func reject(_ call: CAPPluginCall, photos error: Error) {
        if let photos = error as? PHPhotosError, photos.code == .networkAccessRequired {
            call.reject("the resource requires network access", "NETWORK_REQUIRED", error)
        } else {
            call.reject(error.localizedDescription, nil, error)
        }
    }

    // MARK: - methods

    @objc func access(_ call: CAPPluginCall) {
        call.resolve(["access": accessName(status)])
    }

    @objc func requestAccess(_ call: CAPPluginCall) {
        PHPhotoLibrary.requestAuthorization(for: .readWrite) { status in
            call.resolve(["access": self.accessName(status)])
        }
    }

    @objc func describe(_ call: CAPPluginCall) {
        var out: [String: Any] = [
            "access": accessName(status),
            "found": false,
            "mediaType": "unknown",
            "hasAdjustments": false,
            "resources": [[String: String]]()
        ]
        guard status == .authorized || status == .limited,
              let ref = call.getString("ref"),
              let asset = asset(ref) else {
            call.resolve(out)
            return
        }
        out["found"] = true
        switch asset.mediaType {
        case .image: out["mediaType"] = "image"
        case .video: out["mediaType"] = "video"
        case .audio: out["mediaType"] = "audio"
        default: out["mediaType"] = "unknown"
        }
        out["hasAdjustments"] = asset.hasAdjustments
        out["resources"] = PHAssetResource.assetResources(for: asset).map {
            ["type": typeName($0.type), "mime": mime($0), "name": name($0)]
        }
        call.resolve(out)
    }

    @objc func adjustment(_ call: CAPPluginCall) {
        guard let asset = readableAsset(call) else { return }
        let options = PHContentEditingInputRequestOptions()
        options.canHandleAdjustmentData = { _ in true }
        options.isNetworkAccessAllowed = false
        _ = asset.requestContentEditingInput(with: options) { input, _ in
            guard let data = input?.adjustmentData else {
                call.reject("the item's adjustment data could not be read", "NOT_FOUND")
                return
            }
            call.resolve(["formatIdentifier": data.formatIdentifier, "formatVersion": data.formatVersion])
        }
    }

    @objc func copyOut(_ call: CAPPluginCall) {
        guard let asset = readableAsset(call), let resource = resource(call, of: asset) else { return }
        let maxBytes = Int64(call.getDouble("maxBytes") ?? 0)
        let options = PHAssetResourceRequestOptions()
        options.isNetworkAccessAllowed = call.getBool("allowNetwork") ?? false

        guard let (token, url) = newFile(named: name(resource)) else {
            call.reject("a private copy could not be started")
            return
        }
        guard FileManager.default.createFile(atPath: url.path, contents: nil),
              let handle = try? FileHandle(forWritingTo: url) else {
            forget(token)
            call.reject("a private copy could not be started")
            return
        }
        let copy = Copy()
        let manager = PHAssetResourceManager.default()
        copy.requestID = manager.requestData(for: resource, options: options, dataReceivedHandler: { data in
            if copy.finished { return }
            copy.written += Int64(data.count)
            if maxBytes > 0 && copy.written > maxBytes {
                copy.finished = true
                manager.cancelDataRequest(copy.requestID)
                try? handle.close()
                self.forget(token)
                call.resolve(["tooLarge": true])
                return
            }
            do {
                try handle.write(contentsOf: data)
            } catch {
                copy.finished = true
                manager.cancelDataRequest(copy.requestID)
                try? handle.close()
                self.forget(token)
                call.reject(error.localizedDescription, nil, error)
            }
        }, completionHandler: { error in
            if copy.finished { return }
            copy.finished = true
            try? handle.close()
            if let error = error {
                self.forget(token)
                self.reject(call, photos: error)
                return
            }
            call.resolve([
                "tooLarge": false,
                "token": token,
                "size": copy.written,
                "mime": self.mime(resource),
                "name": self.name(resource)
            ])
        })
    }

    @objc func read(_ call: CAPPluginCall) {
        guard let token = call.getString("token"), let url = file(token) else {
            call.reject("no such handle", "NOT_FOUND")
            return
        }
        let offset = UInt64(max(0, call.getDouble("offset") ?? 0))
        let length = Int(max(0, min(call.getDouble("length") ?? 0, 4 * 1024 * 1024)))
        do {
            let handle = try FileHandle(forReadingFrom: url)
            defer { try? handle.close() }
            try handle.seek(toOffset: offset)
            let data = try handle.read(upToCount: length) ?? Data()
            call.resolve(["data": data.base64EncodedString()])
        } catch {
            call.reject(error.localizedDescription, nil, error)
        }
    }

    @objc func release(_ call: CAPPluginCall) {
        if let token = call.getString("token") {
            forget(token)
        }
        call.resolve()
    }

    @objc func share(_ call: CAPPluginCall) {
        guard let asset = readableAsset(call), let resource = resource(call, of: asset) else { return }
        let options = PHAssetResourceRequestOptions()
        options.isNetworkAccessAllowed = call.getBool("allowNetwork") ?? false
        guard let (token, url) = newFile(named: name(resource)) else {
            call.reject("a private copy could not be started")
            return
        }
        PHAssetResourceManager.default().writeData(for: resource, toFile: url, options: options) { error in
            if let error = error {
                self.forget(token)
                self.reject(call, photos: error)
                return
            }
            DispatchQueue.main.async {
                guard let presenter = self.bridge?.viewController else {
                    self.forget(token)
                    call.reject("no screen to show the share sheet on")
                    return
                }
                let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = presenter.view
                sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
                sheet.completionWithItemsHandler = { _, completed, _, _ in
                    self.forget(token)
                    call.resolve(["completed": completed])
                }
                presenter.present(sheet, animated: true)
            }
        }
    }

    // MARK: - the system picker (needs no permission; hands over the current file, never the original)

    @objc func pick(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                call.reject("no screen to show the picker on")
                return
            }
            var configuration = PHPickerConfiguration(photoLibrary: .shared())
            configuration.selectionLimit = 1
            configuration.filter = .any(of: [.images, .videos])
            configuration.preferredAssetRepresentationMode = .current
            let picker = PHPickerViewController(configuration: configuration)
            picker.delegate = self
            self.pickCall = call
            presenter.present(picker, animated: true)
        }
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let call = pickCall else { return }
        pickCall = nil
        guard let result = results.first else {
            call.resolve(["cancelled": true])
            return
        }
        let provider = result.itemProvider
        let typeIdentifier = provider.registeredTypeIdentifiers.first { identifier in
            guard let type = UTType(identifier) else { return false }
            return type.conforms(to: .image) || type.conforms(to: .movie)
        }
        guard let typeIdentifier = typeIdentifier else {
            call.reject("the picked item is neither a picture nor a video", "NOT_FOUND")
            return
        }
        provider.loadFileRepresentation(forTypeIdentifier: typeIdentifier) { url, error in
            // The file at `url` is removed when this block returns, so it is copied here.
            guard let url = url else {
                call.reject(error?.localizedDescription ?? "the picked item could not be read", nil, error)
                return
            }
            guard let (token, copy) = self.newFile(named: url.lastPathComponent) else {
                call.reject("a private copy could not be started")
                return
            }
            do {
                try FileManager.default.copyItem(at: url, to: copy)
                let size = (try FileManager.default.attributesOfItem(atPath: copy.path)[.size] as? NSNumber)?.int64Value ?? 0
                var out: [String: Any] = [
                    "token": token,
                    "size": size,
                    "name": url.lastPathComponent,
                    "mime": UTType(typeIdentifier)?.preferredMIMEType ?? ""
                ]
                if let identifier = result.assetIdentifier {
                    out["ref"] = identifier
                }
                call.resolve(out)
            } catch {
                self.forget(token)
                call.reject(error.localizedDescription, nil, error)
            }
        }
    }
}
