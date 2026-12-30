package com.digonto.ezply;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.io.File;
import java.util.*;

@CapacitorPlugin(name = "EzPlyScan", permissions = {
    @Permission(alias = "media", strings = { Manifest.permission.READ_MEDIA_VIDEO, Manifest.permission.READ_MEDIA_AUDIO }),
    @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE })
})
public class EzPlyScanPlugin extends Plugin {
    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall waiting;
    private Runnable afterConsent;

    @Override
    public void load() {
        consent = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            if (waiting == null) return;
            if (result.getResultCode() == Activity.RESULT_OK) afterConsent.run();
            else waiting.reject("Cancelled");
            waiting = null;
        });
    }

    private String alias() { return Build.VERSION.SDK_INT >= 33 ? "media" : "storage"; }

    @PluginMethod
    public void checkAndRequestPermissions(PluginCall call) {
        if (getPermissionState(alias()) == PermissionState.GRANTED) allFiles(call);
        else requestPermissionForAlias(alias(), call, "onPermission");
    }

    @PermissionCallback
    private void onPermission(PluginCall call) {
        if (getPermissionState(alias()) == PermissionState.GRANTED) allFiles(call);
        else finish(call, false);
    }

    // Only builds that declare MANAGE_EXTERNAL_STORAGE (the debug APK) ask for it
    private boolean declaresAllFiles() {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), PackageManager.GET_PERMISSIONS);
            return Arrays.asList(info.requestedPermissions).contains(Manifest.permission.MANAGE_EXTERNAL_STORAGE);
        } catch (Exception e) { return false; }
    }

    private void allFiles(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 30 && declaresAllFiles() && !Environment.isExternalStorageManager()) {
            Intent i = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName()));
            startActivityForResult(call, i, "onAllFiles");
        } else finish(call, true);
    }

    @ActivityCallback
    private void onAllFiles(PluginCall call, ActivityResult result) { if (call != null) finish(call, true); }

    private void finish(PluginCall call, boolean granted) {
        JSObject o = new JSObject();
        o.put("granted", granted);
        o.put("allFiles", Build.VERSION.SDK_INT >= 30 && Environment.isExternalStorageManager());
        call.resolve(o);
    }

    @PluginMethod
    public void scanAllMedia(PluginCall call) {
        new Thread(() -> {
            try {
                Map<String, JSObject> found = new LinkedHashMap<>();
                query(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, found);
                query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, false, found);
                File root = Environment.getExternalStorageDirectory();
                for (String dir : new String[] { "Movies", "Download", "DCIM", "WhatsApp/Media",
                        "Android/media/com.whatsapp/WhatsApp/Media", "Telegram", "Android/media/org.telegram.messenger" })
                    walk(new File(root, dir), found, 0);
                JSArray files = new JSArray();
                for (JSObject f : found.values()) files.put(f);
                JSObject out = new JSObject();
                out.put("files", files);
                call.resolve(out);
            } catch (Exception e) { call.reject("Scan failed: " + e.getMessage()); }
        }).start();
    }

    @SuppressWarnings("deprecation")
    private void query(Uri base, boolean video, Map<String, JSObject> found) {
        List<String> cols = new ArrayList<>(Arrays.asList("_id", "_display_name", "_data", "_size", "duration", "date_modified", "mime_type"));
        if (video) { cols.add("width"); cols.add("height"); }
        try (Cursor c = getContext().getContentResolver().query(base, cols.toArray(new String[0]), null, null, null)) {
            while (c != null && c.moveToNext()) {
                String path = c.getString(2);
                if (path == null) continue;
                String res = video ? c.getInt(7) + "x" + c.getInt(8) : "";
                found.put(path, item(c.getString(0), c.getString(1), path, ContentUris.withAppendedId(base, c.getLong(0)).toString(),
                    c.getLong(3), c.getLong(4) / 1000.0, c.getLong(5) * 1000, res, c.getString(6)));
            }
        }
    }

    private void walk(File dir, Map<String, JSObject> found, int depth) {
        File[] list = dir.listFiles();
        if (list == null || depth > 6) return;
        for (File f : list) {
            if (f.getName().startsWith(".")) continue;
            if (f.isDirectory()) { walk(f, found, depth + 1); continue; }
            String mime = mimeOf(f.getName());
            if (!found.containsKey(f.getPath()) && (mime.startsWith("video") || mime.startsWith("audio")))
                found.put(f.getPath(), item(f.getPath(), f.getName(), f.getPath(), "", f.length(), 0, f.lastModified(), "", mime));
        }
    }

    private String mimeOf(String name) {
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return m == null ? "" : m;
    }

    private JSObject item(String id, String name, String path, String uri, long size, double seconds, long modified, String res, String mime) {
        JSObject o = new JSObject();
        File parent = new File(path).getParentFile();
        o.put("id", id); o.put("name", name); o.put("path", path); o.put("uri", uri);
        o.put("size", size); o.put("duration", seconds); o.put("dateModified", modified);
        o.put("folderName", parent == null ? "Storage" : parent.getName());
        o.put("resolution", res); o.put("mimeType", mime == null ? mimeOf(path) : mime);
        return o;
    }

    @PluginMethod
    public void renameMediaFile(PluginCall call) {
        String path = call.getString("path"), uri = call.getString("uri", ""), name = call.getString("newName", "");
        if (path == null || name.isEmpty() || name.startsWith(".") || name.contains("/")) { call.reject("Invalid name"); return; }
        File from = new File(path), to = new File(from.getParentFile(), name);
        if (to.exists()) { call.reject("A file with that name already exists"); return; }
        Runnable done = () -> {
            MediaScannerConnection.scanFile(getContext(), new String[] { path, to.getPath() }, null, null);
            JSObject o = new JSObject(); o.put("path", to.getPath()); call.resolve(o);
        };
        if (from.renameTo(to)) { done.run(); return; }
        if (uri.isEmpty()) { call.reject("Rename not permitted"); return; }
        Runnable update = () -> {
            try {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                if (getContext().getContentResolver().update(Uri.parse(uri), v, null, null) > 0) done.run();
                else call.reject("Rename failed");
            } catch (Exception e) { call.reject(e.getMessage()); }
        };
        if (Build.VERSION.SDK_INT >= 30) ask(call, MediaStore.createWriteRequest(getContext().getContentResolver(), List.of(Uri.parse(uri))), update);
        else update.run();
    }

    @PluginMethod
    public void deleteMediaFile(PluginCall call) {
        String path = call.getString("path"), uri = call.getString("uri", "");
        if (path == null) { call.reject("Missing path"); return; }
        if (new File(path).delete()) {
            MediaScannerConnection.scanFile(getContext(), new String[] { path }, null, null);
            call.resolve();
        } else if (uri.isEmpty()) call.reject("Delete not permitted");
        else if (Build.VERSION.SDK_INT >= 30) // the system dialog performs the delete
            ask(call, MediaStore.createDeleteRequest(getContext().getContentResolver(), List.of(Uri.parse(uri))), call::resolve);
        else try {
            if (getContext().getContentResolver().delete(Uri.parse(uri), null, null) > 0) call.resolve();
            else call.reject("Delete failed");
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    private void ask(PluginCall call, PendingIntent intent, Runnable next) {
        waiting = call; afterConsent = next;
        consent.launch(new IntentSenderRequest.Builder(intent.getIntentSender()).build());
    }
}
