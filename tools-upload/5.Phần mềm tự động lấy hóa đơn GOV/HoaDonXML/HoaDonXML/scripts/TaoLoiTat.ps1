# Tạo lối tắt "Tải hóa đơn Cổng thuế" trên Desktop: nhấn đúp là mở trang công cụ trong Chrome.
# Chỉ tạo 1 file lối tắt (.lnk) trên Desktop, không sửa gì khác trong máy.
$ErrorActionPreference = 'Stop'
$ExtId = 'ggemlmhpgkcekaifppeldlbgbekkkpal'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
# Script nằm trong thư mục con "scripts"; thư mục tiện ích là thư mục cha
$Root = Split-Path -Parent $Here

# 1) Tìm Chrome
$cands = @()
try { $cands += (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe' -ErrorAction Stop).'(default)' } catch {}
try { $cands += (Get-ItemProperty 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe' -ErrorAction Stop).'(default)' } catch {}
$cands += "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
$cands += "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
$cands += "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
$chrome = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $chrome) { Write-Host 'Không tìm thấy Google Chrome trên máy này.' -ForegroundColor Red; exit 1 }

# 2) Tìm hồ sơ (profile) Chrome đang cài tiện ích
$chromeProfile = $null
$userData = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
$folderJson = $Root.Replace('\', '\\')
if (Test-Path $userData) {
  foreach ($dir in Get-ChildItem $userData -Directory) {
    foreach ($f in 'Secure Preferences', 'Preferences') {
      $p = Join-Path $dir.FullName $f
      if ((Test-Path $p) -and ((Select-String -Path $p -SimpleMatch $ExtId -Quiet) -or (Select-String -Path $p -SimpleMatch $folderJson -Quiet))) {
        $chromeProfile = $dir.Name; break
      }
    }
    if ($chromeProfile) { break }
  }
}

# 3) Tạo lối tắt trên Desktop
$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop 'Tải hóa đơn Cổng thuế.lnk'
$chromeArgs = "chrome-extension://$ExtId/hoa-don.html"
if ($chromeProfile) { $chromeArgs = "--profile-directory=`"$chromeProfile`" $chromeArgs" }

# WScript.Shell không lưu được tên file có dấu: tạo bằng tên tạm không dấu rồi đổi tên
$tmpPath = Join-Path $desktop 'TaiHoaDonCongThue_tmp.lnk'
if (Test-Path -LiteralPath $tmpPath) { Remove-Item -LiteralPath $tmpPath -Force }
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($tmpPath)
$lnk.TargetPath = $chrome
$lnk.Arguments = $chromeArgs
$lnk.WorkingDirectory = Split-Path $chrome
$lnk.IconLocation = (Join-Path $Root 'icons\hoa-don.ico') + ',0'
$lnk.Description = 'Tai hang loat hoa don dien tu tu Cong thue'
$lnk.Save()
if (Test-Path -LiteralPath $lnkPath) { Remove-Item -LiteralPath $lnkPath -Force }
Rename-Item -LiteralPath $tmpPath -NewName (Split-Path $lnkPath -Leaf)

Write-Host ''
Write-Host 'Đã tạo lối tắt trên Desktop:' -ForegroundColor Green
Write-Host "  $lnkPath"
Write-Host "  Chrome: $chrome"
if ($chromeProfile) { Write-Host "  Hồ sơ Chrome: $chromeProfile" } else { Write-Host '  Hồ sơ Chrome: chưa tìm thấy tiện ích, dùng hồ sơ mở gần nhất' -ForegroundColor Yellow }
Write-Host ''
Write-Host 'Lưu ý: không di chuyển hoặc xóa thư mục tiện ích, vì biểu tượng lối tắt lấy từ thư mục này.'
