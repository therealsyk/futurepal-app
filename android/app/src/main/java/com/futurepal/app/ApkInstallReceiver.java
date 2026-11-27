package com.futurepal.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import java.io.File;

// Resposta do PackageInstaller à sessão de atualização:
//  • precisa de confirmação → mostra a janela do Android "Atualizar esta app?" (por cima da app);
//  • falhou (sem ser a pessoa a cancelar) → abre o instalador clássico com o mesmo ficheiro.
public class ApkInstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                : intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(confirm);
            }
            return;
        }
        if (status == PackageInstaller.STATUS_SUCCESS || status == PackageInstaller.STATUS_FAILURE_ABORTED) return; // instalou, ou a pessoa cancelou
        File apk = new File(ctx.getCacheDir(), "update.apk");
        if (apk.exists()) {
            try { ApkUpdaterPlugin.openClassicInstaller(ctx, apk); } catch (Exception ignored) { /* sem instalador */ }
        }
    }
}
