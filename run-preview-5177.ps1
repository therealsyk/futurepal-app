$wd = 'D:\Claude Apps\Wallet\app'
$log = Join-Path $wd 'vite-out.log'
$p = Start-Process -FilePath 'C:\Program Files\nodejs\node.exe' -ArgumentList 'node_modules\vite\bin\vite.js --port 5177 --host 127.0.0.1' -WorkingDirectory $wd -WindowStyle Hidden -RedirectStandardOutput $log -PassThru
Write-Output ("PID=" + $p.Id)
