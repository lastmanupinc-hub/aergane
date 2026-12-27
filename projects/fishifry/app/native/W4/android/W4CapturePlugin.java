// Way W4 on Android: one still picture as sensor data (ImageFormat.RAW_SENSOR), written as a DNG by DngCreator.
// Compiled into the Android shell from this place (the only copy): android/app/build.gradle names this folder
// as a Java source folder, MainActivity calls registerPlugin(W4CapturePlugin.class) before super.onCreate, and
// AndroidManifest.xml asks for android.permission.CAMERA with the camera feature not required.
// Built on 2026-12-27 (debug and minified release). Not run on a device yet: no capture has been taken with it.
// Web side: bridge methods W4.capabilities, W4.captureStill, W4.read, W4.discard (src/ways/W4/capture.ts).
package com.fishifry.app.ways.w4;

import android.Manifest;
import android.content.Context;
import android.graphics.ImageFormat;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CameraMetadata;
import android.hardware.camera2.CaptureFailure;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.DngCreator;
import android.hardware.camera2.TotalCaptureResult;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Base64;
import android.util.Size;
import android.view.Surface;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

@CapacitorPlugin(name = "FishifryW4", permissions = { @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }) })
public class W4CapturePlugin extends Plugin {

    private static final int SETTLE_FRAMES = 60; // preview frames to wait for exposure before giving up waiting

    private final Map<String, File> files = new HashMap<>();
    private int counter = 0;

    /** The first back camera that reports the RAW capability, or null. */
    private String rawCamera(CameraManager manager) throws CameraAccessException {
        for (String id : manager.getCameraIdList()) {
            CameraCharacteristics c = manager.getCameraCharacteristics(id);
            Integer facing = c.get(CameraCharacteristics.LENS_FACING);
            int[] capabilities = c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES);
            if (facing == null || facing != CameraMetadata.LENS_FACING_BACK || capabilities == null) continue;
            for (int capability : capabilities) {
                if (capability == CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_RAW) return id;
            }
        }
        return null;
    }

    private CameraManager manager() {
        return (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
    }

    @PluginMethod
    public void capabilities(PluginCall call) {
        JSObject out = new JSObject();
        JSArray details = new JSArray();
        try {
            CameraManager manager = manager();
            String id = rawCamera(manager);
            details.put("cameras on the device: " + manager.getCameraIdList().length);
            out.put("raw", id != null);
            if (id == null) out.put("reason", "no back camera reports REQUEST_AVAILABLE_CAPABILITIES_RAW");
        } catch (CameraAccessException e) {
            out.put("raw", false);
            out.put("reason", "the camera service refused: " + e.getMessage());
        }
        out.put("details", details);
        call.resolve(out);
    }

    @PluginMethod
    public void captureStill(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermission");
        } else {
            capture(call);
        }
    }

    @PermissionCallback
    private void cameraPermission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) capture(call);
        else call.reject("Camera permission is needed to read the sensor");
    }

    @SuppressWarnings("MissingPermission")
    private void capture(final PluginCall call) {
        final HandlerThread thread = new HandlerThread("fishifry-w4");
        thread.start();
        final Handler handler = new Handler(thread.getLooper());
        try {
            final CameraManager manager = manager();
            final String id = rawCamera(manager);
            if (id == null) {
                thread.quitSafely();
                call.reject("No back camera reports the RAW capability");
                return;
            }
            final CameraCharacteristics characteristics = manager.getCameraCharacteristics(id);
            StreamConfigurationMap map = characteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size[] sizes = map == null ? null : map.getOutputSizes(ImageFormat.RAW_SENSOR);
            if (sizes == null || sizes.length == 0) {
                thread.quitSafely();
                call.reject("The camera lists no RAW_SENSOR size");
                return;
            }
            Size largest = sizes[0];
            for (Size s : sizes) if ((long) s.getWidth() * s.getHeight() > (long) largest.getWidth() * largest.getHeight()) largest = s;
            final Size size = largest;
            final ImageReader reader = ImageReader.newInstance(size.getWidth(), size.getHeight(), ImageFormat.RAW_SENSOR, 1);
            final SurfaceTexture texture = new SurfaceTexture(0);
            texture.setDefaultBufferSize(640, 480);
            final Surface preview = new Surface(texture);

            manager.openCamera(id, new CameraDevice.StateCallback() {
                private boolean finished = false;
                private Image image;
                private TotalCaptureResult result;

                private void end(CameraDevice camera, String error) {
                    if (finished) return;
                    finished = true;
                    if (image != null) image.close();
                    reader.close();
                    preview.release();
                    texture.release();
                    camera.close();
                    thread.quitSafely();
                    if (error != null) call.reject(error);
                }

                /** Both the sensor buffer and its metadata have arrived: write the DNG and answer. */
                private void write(CameraDevice camera) {
                    if (finished || image == null || result == null) return;
                    try {
                        String handle = "w4-" + (++counter);
                        File file = new File(getContext().getCacheDir(), handle + ".dng");
                        try (DngCreator dng = new DngCreator(characteristics, result); OutputStream stream = new FileOutputStream(file)) {
                            dng.writeImage(stream, image);
                        }
                        files.put(handle, file);
                        JSArray details = new JSArray();
                        details.put("camera " + id + " reports REQUEST_AVAILABLE_CAPABILITIES_RAW");
                        details.put("RAW_SENSOR buffer " + size.getWidth() + " by " + size.getHeight());
                        details.put("SENSOR_INFO_LENS_SHADING_APPLIED: " + characteristics.get(CameraCharacteristics.SENSOR_INFO_LENS_SHADING_APPLIED));
                        details.put("SENSOR_INFO_COLOR_FILTER_ARRANGEMENT: " + characteristics.get(CameraCharacteristics.SENSOR_INFO_COLOR_FILTER_ARRANGEMENT));
                        JSObject record = new JSObject();
                        record.put("platform", "android");
                        record.put("path", "camera2/RAW_SENSOR");
                        record.put("details", details);
                        JSObject out = new JSObject();
                        out.put("handle", handle);
                        out.put("name", "fishifry-capture-" + counter + ".dng");
                        out.put("size", file.length());
                        out.put("record", record);
                        end(camera, null);
                        call.resolve(out);
                    } catch (Exception e) {
                        end(camera, "Writing the DNG failed: " + e.getMessage());
                    }
                }

                @Override
                public void onOpened(final CameraDevice camera) {
                    reader.setOnImageAvailableListener(r -> {
                        image = r.acquireNextImage();
                        write(camera);
                    }, handler);
                    try {
                        camera.createCaptureSession(Arrays.asList(preview, reader.getSurface()), new CameraCaptureSession.StateCallback() {
                            @Override
                            public void onConfigured(final CameraCaptureSession session) {
                                try {
                                    // Let exposure and white balance settle on a preview stream, then take one sensor frame.
                                    CaptureRequest.Builder settle = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                                    settle.addTarget(preview);
                                    session.setRepeatingRequest(settle.build(), new CameraCaptureSession.CaptureCallback() {
                                        private int frames = 0;
                                        private boolean taken = false;

                                        @Override
                                        public void onCaptureCompleted(CameraCaptureSession s, CaptureRequest request, TotalCaptureResult settled) {
                                            Integer ae = settled.get(CaptureResult.CONTROL_AE_STATE);
                                            boolean ready = ae == null || ae == CameraMetadata.CONTROL_AE_STATE_CONVERGED
                                                || ae == CameraMetadata.CONTROL_AE_STATE_FLASH_REQUIRED || ae == CameraMetadata.CONTROL_AE_STATE_LOCKED;
                                            if (taken || (!ready && ++frames < SETTLE_FRAMES)) return;
                                            taken = true;
                                            try {
                                                CaptureRequest.Builder still = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
                                                still.addTarget(reader.getSurface());
                                                // DngCreator: "strongly recommended that lens shading map output is enabled".
                                                still.set(CaptureRequest.STATISTICS_LENS_SHADING_MAP_MODE, CameraMetadata.STATISTICS_LENS_SHADING_MAP_MODE_ON);
                                                s.stopRepeating();
                                                s.capture(still.build(), new CameraCaptureSession.CaptureCallback() {
                                                    @Override
                                                    public void onCaptureCompleted(CameraCaptureSession c, CaptureRequest r, TotalCaptureResult total) {
                                                        result = total;
                                                        write(camera);
                                                    }

                                                    @Override
                                                    public void onCaptureFailed(CameraCaptureSession c, CaptureRequest r, CaptureFailure failure) {
                                                        end(camera, "The camera failed the capture (reason " + failure.getReason() + ")");
                                                    }
                                                }, handler);
                                            } catch (CameraAccessException e) {
                                                end(camera, "The capture was refused: " + e.getMessage());
                                            }
                                        }
                                    }, handler);
                                } catch (CameraAccessException e) {
                                    end(camera, "The capture session was refused: " + e.getMessage());
                                }
                            }

                            @Override
                            public void onConfigureFailed(CameraCaptureSession session) {
                                end(camera, "The camera refused a RAW_SENSOR session");
                            }
                        }, handler);
                    } catch (CameraAccessException e) {
                        end(camera, "The capture session was refused: " + e.getMessage());
                    }
                }

                @Override
                public void onDisconnected(CameraDevice camera) {
                    end(camera, "The camera was disconnected");
                }

                @Override
                public void onError(CameraDevice camera, int error) {
                    end(camera, "The camera reported error " + error);
                }
            }, handler);
        } catch (CameraAccessException e) {
            thread.quitSafely();
            call.reject("The camera service refused: " + e.getMessage());
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        File file = files.get(call.getString("handle", ""));
        Integer offset = call.getInt("offset");
        Integer length = call.getInt("length");
        if (file == null || offset == null || length == null || offset < 0 || length < 0) {
            call.reject("Unknown capture or range");
            return;
        }
        try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
            byte[] buffer = new byte[(int) Math.max(0, Math.min(length, in.length() - offset))];
            in.seek(offset);
            in.readFully(buffer);
            JSObject out = new JSObject();
            out.put("base64", Base64.encodeToString(buffer, Base64.NO_WRAP));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Reading the capture failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void discard(PluginCall call) {
        File file = files.remove(call.getString("handle", ""));
        if (file != null) file.delete();
        call.resolve();
    }
}
