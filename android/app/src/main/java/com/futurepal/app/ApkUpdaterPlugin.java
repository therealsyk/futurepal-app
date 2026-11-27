package com.futurepal.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

// Atualização dentro da app: descarrega o APK para a cache (com progresso) e instala-o por uma sessão do PackageInstaller.
// Assim a pessoa não sai da app: aparece só a janela pequena do Android "Atualizar esta app?" por cima.
// No Android 12+ (depois de a app já se ter atualizado a si própria uma vez) pode nem pedir confirmação.
// No fim o Android fecha e volta a abrir a app (isso não dá para evitar). Se a sessão falhar, usa o instalador clássico.
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
    static final String ACTION_STATUS = "com.futurepal.app.APK_INSTALL_STATUS";

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        if (url == null) { call.reject("no url"); return; }
        Context ctx = getContext();
        // sem autorização para instalar apps desta origem: abre a definição e pede para tentar outra vez
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
            s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(s);
            call.reject("permission");
            return;
        }
        new Thread(() -> {
            try {
                File out = download(url);
                try {
                    installWithSession(ctx, out);
                } catch (Exception e) {
                    openClassicInstaller(ctx, out); // reserva: o instalador de sempre
                }
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "error" : e.getMessage());
            }
        }).start();
    }

    private File download(String url) throws Exception {
        File out = new File(getContext().getCacheDir(), "update.apk");
        HttpURLConnection c = null;
        String u = url;
        for (int i = 0; i < 6; i++) { // segue os redirecionamentos do GitHub
            c = (HttpURLConnection) new URL(u).openConnection();
            c.setInstanceFollowRedirects(false);
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) { u = c.getHeaderField("Location"); c.disconnect(); continue; }
            break;
        }
        if (c == null || c.getResponseCode() != 200) throw new Exception("HTTP " + (c == null ? 0 : c.getResponseCode()));
        long total = c.getContentLengthLong();
        try (InputStream in = c.getInputStream(); FileOutputStream fo = new FileOutputStream(out)) {
            byte[] buf = new byte[65536];
            long done = 0; int n; int last = -1;
            while ((n = in.read(buf)) > 0) {
                fo.write(buf, 0, n); done += n;
                int p = total > 0 ? (int) (done * 100 / total) : 0;
                if (p != last) { last = p; JSObject ev = new JSObject(); ev.put("percent", p); notifyListeners("progress", ev); }
            }
        }
        return out;
    }

    private static void installWithSession(Context ctx, File apk) throws Exception {
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(params);
        try (PackageInstaller.Session session = pi.openSession(id)) {
            try (OutputStream os = session.openWrite("base.apk", 0, apk.length()); FileInputStream in = new FileInputStream(apk)) {
                byte[] buf = new byte[65536]; int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                session.fsync(os);
            }
            Intent cb = new Intent(ctx, ApkInstallReceiver.class).setAction(ACTION_STATUS);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent status = PendingIntent.getBroadcast(ctx, id, cb, flags);
            session.commit(status.getIntentSender());
        } catch (Exception e) {
            try { pi.abandonSession(id); } catch (Exception ignored) { /* já fechada */ }
            throw e;
        }
    }

    static void openClassicInstaller(Context ctx, File apk) {
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);
        Intent it = new Intent(Intent.ACTION_VIEW);
        it.setDataAndType(uri, "application/vnd.android.package-archive");
        it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(it);
    }
}
