---
title: "Windows 11 PIN 碼無法使用，又沒有密碼登入選項的解法（含 ARM64 筆電）"
description: "Windows 11 的 PIN 突然失效，按「設定我的 PIN」又跳回登入畫面，連密碼選項也消失了。我在 x64 桌機和 ARM64 的 Lenovo Yoga 上用 WinPE 找回密碼登入選項，再重建 Windows Hello PIN。文末附批次檔。"
date: 2027-01-02
categories: [Windows]
tags: [Windows, Windows 11, Windows Hello, PIN, WinPE, ARM64, BitLocker]
---

# Windows 11 PIN 碼無法使用，又沒有密碼登入選項的解法（含 ARM64 筆電）

## 前言

去年十月，公司的桌機好不容易靠系統還原救回來，開機後卻卡在登入畫面。  
今年一月，我的 Lenovo Yoga Air 14s Q8X9 升級到 Windows 11 26H2 之後，又跳出同一句話。

> 因為發生問題，所以您的 PIN 碼無法使用。按一下以重新設定您的 PIN

麻煩的是，按「設定我的 PIN」轉了一圈又跳回原地。  
想說那就打密碼吧，點開「登入選項」，連平常那把鑰匙也不見了。

## TL;DR

兩台最後都不用重灌。  
我用 WinPE 開機，把離線登錄檔裡的 `DevicePasswordLessBuildVersion` 改成 `0`，重開機後就能用 **Microsoft 帳號密碼** 登入，再移除舊 PIN、設定新 PIN。

如果你也卡在登入畫面，先看[步驟 0](#try-first)。  
想省去手動輸入指令的話，可以[下載 Windows-Hello-PIN-fix.bat]({% link assets/references/windows-hello/Windows-Hello-PIN-fix.bat %}){: download="Windows-Hello-PIN-fix.bat" }，照[方法 C](#run-script)操作。  
文末也有[完整程式碼](#script)。

## 兩次遇到問題的環境

| 項目 | 案例一：公司的桌機 | 案例二：Lenovo Yoga Air 14s Q8X9 |
| --- | --- | --- |
| 日期 | 2026/10/13 | 2027/01/02 |
| 架構 | x64 | ARM64 |
| BitLocker | 未開啟 | 未開啟 |
| 觸發時機 | 用系統還原點救回系統之後 | 升級到 Windows 11 26H2 之後 |

兩台的處理方式一樣，差別在於 WinPE 得選對架構。  
這兩次都沒開 BitLocker，有加密的話請先備妥修復金鑰。

## 為什麼會這樣

- Windows Hello 用 PIN 解鎖綁定這台電腦的金鑰。金鑰可以由 TPM 保護，Windows 也會在 `Ngc` 資料夾記錄相關資訊。  
  即使記得 PIN，Windows 如果載入不了原本的 Hello 容器，還是可能無法登入。
- 常見的觸發原因有 Windows 版本升級、BIOS／韌體更新、TPM 被清除、系統還原，或 `Ngc` 資料夾損壞。
- 如果開啟了[「只允許使用 Windows Hello 登入」](https://support.microsoft.com/en-us/accounts-billing/security/sign-in-options-in-windows)，這台電腦會隱藏 Microsoft 帳號的密碼登入選項。

### 案例一：系統還原之後

這台桌機因為 Dism++ 的「硬連結合併」弄壞系統檔，開機後一直卡在自動修復。  
用系統還原點還原後可以開機了，但登入時就出現 PIN 碼錯誤。

我猜是系統還原把 Windows 端的資料倒回舊狀態，跟 TPM 裡的金鑰對不上了。  
這台沒有足夠的紀錄可以確認。

### 案例二：升級到 Windows 11 26H2

這次我在 Yoga 上翻了 2027/01/02 的事件記錄，把升級和 PIN 出問題的時間排在一起看。

| 時間 | 事件 |
| --- | --- |
| 02:34:37 | 系統為了「作業系統: 升級」重新啟動 |
| 02:37:23 | HelloForBusiness 事件 7002：無法載入現有 Windows Hello 容器，錯誤 `0xD0000225`（找不到） |
| 02:37:26 | Windows 11, version 26H2 安裝成功 |
| 19:46:18 | 移除舊 PIN 時出現事件 7621，錯誤 `0x80090011`（找不到物件） |
| 19:50 之後 | 重建 PIN 並重新開機，7002 沒有再出現 |

升級後第一次開機，舊的 Windows Hello 容器就已經載入失敗，而 TPM 的狀態檢查正常。  
因此最可能是升級過程沒有順利轉移 Windows Hello 資料，至於轉移為什麼失敗，這些記錄看不出來。

恢復登入後，可以用系統管理員身分開啟命令提示字元，查最近 20 筆符合條件的事件。

```bat
wevtutil qe Microsoft-Windows-HelloForBusiness/Operational /q:"*[System[(EventID=7002 or EventID=7621)]]" /c:20 /rd:true /f:text
```
{: file="cmd（系統管理員）" }

## 步驟 0：先試簡單的方法 {#try-first}

1. 確認已連上網路，再點「設定我的 PIN」。  
   如果有[「我忘記 PIN 碼」](https://support.microsoft.com/zh-tw/windows/security/change-or-reset-your-pin-in-windows)，可以照提示驗證身分並重設。  
   連線不穩時，換成手機熱點再試。
2. 點「登入選項」，看有沒有鑰匙圖示。有的話直接用密碼登入，跳到[步驟 5](#rebuild-pin)。
3. 有設定臉部或指紋辨識的話，也試一次。能登入就直接到設定裡重設 PIN。

## 步驟 1：事前準備

- **確認 Microsoft 帳號密碼**。用手機登入 <https://account.microsoft.com> 測試。帳號若設為「無密碼」，要先加回密碼。
- **查 BitLocker 修復金鑰**。用另一台裝置到 <https://aka.ms/myrecoverykey> 查詢，依[金鑰識別碼找出對應的 48 位數修復金鑰](https://support.microsoft.com/zh-tw/windows/security/encryption/find-your-bitlocker-recovery-key)。  
  沒有加密的電腦可以略過。
- **準備符合 CPU 架構的 WinPE**。ARM64 電腦要用 ARM64 版 WinPE 開機。
- **準備 USB 鍵盤滑鼠**。ARM 筆電的內建鍵盤和觸控板在 WinPE 裡不一定能用。

> **不要在 BIOS 裡清除 TPM。**  
> 如果是公司或學校管理的電腦，請先跟 IT 確認登入原則和復原方式。
{: .prompt-warning }

### 為什麼不用內建的修復環境（WinRE）？

可以用。能進到「疑難排解 → 進階選項 → 命令提示字元」的話，就能從步驟 2 開始操作。  
我在 Yoga 上試了兩種進法都沒成功。

- 按住 Shift 點「重新啟動」，直接回到登入畫面。
- 連續三次讓開機失敗，雖然觸發了自動修復，但修復完就自動重開機，沒有出現進階選項。

強制斷電可能損壞檔案系統，不建議反覆嘗試。

## 步驟 2：進入 WinPE，確認系統碟

從隨身碟開機後，開啟命令提示字元，列出所有磁碟區。

```bat
echo list vol | diskpart
```
{: file="cmd（WinPE）" }

從標籤和容量找出 Windows 所在的磁碟。  
以下以 `C:` 為例，代號不同請自行替換。

有開 BitLocker 的話，先用 `manage-bde -status` 看磁碟區有沒有鎖定。  
若已鎖定，請把第二行的 `你的48位數修復金鑰` 換成自己的修復金鑰再執行。

```bat
manage-bde -status
manage-bde -unlock C: -RecoveryPassword 你的48位數修復金鑰
```
{: file="cmd（WinPE）" }

## 步驟 3：備份登錄檔

手動修改前，先確認找得到 `SOFTWARE` 再複製一份。  
如果已經有同名備份，請換個檔名。**備份失敗就先停下來。**  
用[批次檔](#run-script)的話，它會自行備份，可以跳過這一步。

```bat
dir C:\Windows\System32\config\SOFTWARE
copy C:\Windows\System32\config\SOFTWARE C:\SOFTWARE.bak
```
{: file="cmd（WinPE）" }

## 步驟 4：叫回密碼登入選項

下面三種方法選一種就好。

### 方法 A：指令

```bat
reg load HKLM\OFF C:\Windows\System32\config\SOFTWARE
reg add "HKLM\OFF\Microsoft\Windows NT\CurrentVersion\PasswordLess\Device" /v DevicePasswordLessBuildVersion /t REG_DWORD /d 0 /f
reg query "HKLM\OFF\Microsoft\Windows NT\CurrentVersion\PasswordLess\Device"
reg unload HKLM\OFF
```
{: file="cmd（WinPE）" }

請逐行執行，確認 `reg load` 成功後再繼續。  
`reg query` 列出的 `DevicePasswordLessBuildVersion` 應該是 `0x0`，最後要確認 `reg unload` 成功才能重開機。

### 方法 B：regedit 圖形介面

1. 執行 `regedit`，點選 **HKEY_LOCAL_MACHINE**。
2. 選單「檔案 → 載入登錄區」，選擇 `C:\Windows\System32\config\SOFTWARE`（沒有副檔名的那個）。
3. 名稱輸入 `OFF`。
4. 前往 `HKEY_LOCAL_MACHINE\OFF\Microsoft\Windows NT\CurrentVersion\PasswordLess\Device`。
5. 把 `DevicePasswordLessBuildVersion` 改成 `0`。沒有這個值就新增一個 DWORD（32 位元）。
6. 點回 **OFF**，選單「檔案 → 解除載入登錄區」。

> 一定要改 `OFF` 底下的值。  
> 原本的 `HKLM\SOFTWARE` 屬於 WinPE，改了不會有作用。
{: .prompt-warning }

### 方法 C：批次檔 {#run-script}

[下載 Windows-Hello-PIN-fix.bat]({% link assets/references/windows-hello/Windows-Hello-PIN-fix.bat %}){: download="Windows-Hello-PIN-fix.bat" }，放進隨身碟。  
也可以自行複製[附錄](#script)的內容存檔。

在 WinPE 裡切換到隨身碟，這裡以 `E:` 為例。  
先跑 `/check`，確認找到的 Windows 磁碟區和目前的設定，再決定要不要執行最後一行。

```bat
E:
Windows-Hello-PIN-fix.bat /check
Windows-Hello-PIN-fix.bat
```
{: file="cmd（WinPE）" }

| 用法 | 作用 |
| --- | --- |
| `Windows-Hello-PIN-fix.bat /check` | 只查看目前設定，不做任何修改 |
| `Windows-Hello-PIN-fix.bat` | 自動尋找 Windows、備份登錄檔，再叫回密碼選項 |
| `Windows-Hello-PIN-fix.bat D:` | 指定 Windows 所在的磁碟，有多套系統時使用 |
| `Windows-Hello-PIN-fix.bat /resetngc` | 修復登入選項並將 `Ngc` 改名，會影響所有帳號，請先看[步驟 6](#reset-ngc) |

批次檔會檢查執行環境，請在 WinPE／WinRE 裡使用。  
要修改時會要求輸入 `Y` 確認。  
BitLocker 要先自行解鎖。

如果畫面出現 `Cannot unload the offline registry`，請先關閉登錄編輯程式，依提示解除載入，成功後再重開機。

### 重開機

完成後拔掉隨身碟，在 WinPE 裡重開機。

```bat
wpeutil reboot
```
{: file="cmd（WinPE）" }

## 步驟 5：用密碼登入並重建 PIN {#rebuild-pin}

1. 在登入畫面連上網路。
2. 點「登入選項 → 鑰匙圖示」，輸入 **Microsoft 帳號密碼**。
3. 到「設定 → 帳戶 → 登入選項 → PIN (Windows Hello)」。
4. 按「移除」，再重新設定 PIN。  
   「移除」不能按的話，先關閉同一頁的「只允許使用 Windows Hello 登入」。
5. 按 `Win + L` 鎖定，測試新的 PIN，再重開機測試一次。

確認新 PIN 在重開機後也能用，再清理備份。  
回到 Windows 後磁碟機代號可能跟 WinPE 裡不同，請先核對路徑。  
手動備份的話，刪除步驟 3 建立的檔案即可。

```bat
del C:\SOFTWARE.bak
```
{: file="cmd（系統管理員）" }

用批次檔的話，每次修改前都會另存一份備份。  
下列指令會刪除整個備份資料夾，請先確認裡面的檔案都不再需要。

```bat
rd /s /q C:\Windows\System32\config\pin-fix-backup
```
{: file="cmd（系統管理員）" }

## 步驟 6：PIN 仍無法移除或重建時 {#reset-ngc}

這代表 `Ngc` 資料夾可能已損壞。  
兩次我都沒有用到這一步，列出來備用。

> 這一步會影響這台電腦上的 **所有帳號**。  
> PIN、臉部與指紋登入可能都要重新設定，儲存在本機的 passkey 也可能失效。  
> 先確認每個帳號都有其他登入方式。
{: .prompt-danger }

回到 WinPE，確認已切換到正確的目錄，再把資料夾改名。

```bat
cd /d C:\Windows\ServiceProfiles\LocalService\AppData\Local\Microsoft
takeown /f Ngc /r /d y
icacls Ngc /grant *S-1-5-32-544:F /t
ren Ngc Ngc.old
```
{: file="cmd（WinPE）" }

重開機後用密碼登入，再重新設定 PIN。

## 常見問題

| 狀況 | 處理方式 |
| --- | --- |
| 重開機後仍沒有鑰匙圖示 | 回 WinPE 確認改的是 `OFF` 底下的值，而且已解除載入 |
| `reg unload` 顯示存取被拒 | 關閉 regedit 後再試 |
| 密碼無法登入 | 確認已連上網路，且輸入的是 Microsoft 帳號密碼，不是 PIN |
| WinPE 無法開機 | 確認 WinPE 架構與 CPU 相符，並檢查 Secure Boot 設定 |

## 如何預防

- 想保留密碼作為備援，可以關閉「只允許使用 Windows Hello 登入」。  
  若平常只想用 Windows Hello，修好後也可以把這個選項開回去。
- 記得 Microsoft 帳號密碼，不要只記 PIN。
- 有開 BitLocker 的話，事先備份修復金鑰。
- 做系統還原或大版本升級前，先確認登入畫面有密碼選項。
- 準備一支符合電腦架構的 WinPE 隨身碟。

## 安全性提醒

這個方法只是讓密碼選項重新出現，仍然需要正確的密碼才能登入。  
不過它也說明了，沒有加密的磁碟可以被任何拿到電腦的人離線修改。  
筆電建議開啟 BitLocker 或裝置加密，並妥善保管修復金鑰。

## 參考資料

- [WIN11 系統，主板更新 BIOS 後 PIN 碼不可再用的解決辦法（嗶哩嗶哩 cv21727348）](https://www.bilibili.com/read/cv21727348)：離線修改登錄檔的做法來自這篇的置頂留言。
- [Microsoft Learn 說明 Windows Hello 企業版的金鑰與 TPM 運作方式](https://learn.microsoft.com/en-us/windows/security/identity-protection/hello-for-business/how-it-works)

## 附錄：Windows-Hello-PIN-fix.bat 完整內容 {#script}

[下載 Windows-Hello-PIN-fix.bat]({% link assets/references/windows-hello/Windows-Hello-PIN-fix.bat %}){: download="Windows-Hello-PIN-fix.bat" }

自行複製程式碼存檔時，編碼選 ANSI 或 UTF-8（不含 BOM），換行用 Windows 格式（CRLF）。

```bat
@echo off
rem ==========================================================================
rem  Windows-Hello-PIN-fix.bat - Bring back password sign-in when the Windows Hello PIN broke
rem
rem  Run from WinPE / WinRE / Windows Setup (Shift+F10), NOT inside Windows.
rem  Works on x64 and ARM64. ASCII only, so it displays in any WinPE language.
rem
rem  Usage:
rem    Windows-Hello-PIN-fix.bat                  Auto-detect Windows and fix
rem    Windows-Hello-PIN-fix.bat D:               Fix the Windows installation on D:
rem    Windows-Hello-PIN-fix.bat /check [D:]      Show the current setting, change nothing
rem    Windows-Hello-PIN-fix.bat /resetngc [D:]   Fix, and also rename the Ngc (PIN) folder
rem
rem  Exit codes: 0 = OK, 1 = error, 2 = cancelled
rem ==========================================================================
setlocal EnableExtensions DisableDelayedExpansion

set "HIVE=HKLM\PINFIX_OFFLINE"
set "SUBKEY=Microsoft\Windows NT\CurrentVersion\PasswordLess\Device"
set "VALUE=DevicePasswordLessBuildVersion"
set "MODE=fix"
set "TARGET="
set "FOUND=0"

:parse
if "%~1"=="" goto parsed
if /i "%~1"=="/?"        goto usage
if /i "%~1"=="/check"    set "MODE=check"& shift & goto parse
if /i "%~1"=="/resetngc" set "MODE=ngc"& shift & goto parse
set "ARG=%~1"
if not "%ARG:~1%"==":" goto badarg
set "TARGET=%ARG%"
shift
goto parse

:parsed
rem --- Refuse to run inside a normal Windows session ------------------------
set "INPE="
if /i "%SystemDrive%"=="X:" set "INPE=1"
reg query "HKLM\SYSTEM\CurrentControlSet\Control\MiniNT" >nul 2>&1
if not errorlevel 1 set "INPE=1"
if not defined INPE (
  echo [ERROR] This is not WinPE / WinRE. Boot from your rescue media first.
  exit /b 1
)

rem --- Locate the offline Windows installation ------------------------------
if defined TARGET goto check_target
for %%D in (C D E F G H I J K L M N O P Q R S T U V W Y Z) do call :probe %%D:
if "%FOUND%"=="1" goto have_target
if "%FOUND%"=="0" goto no_windows
echo [ERROR] More than one Windows was found. Run again with a drive letter,
echo         for example: Windows-Hello-PIN-fix.bat C:
exit /b 1

:check_target
if /i "%TARGET%"=="%SystemDrive%" (
  echo [ERROR] %TARGET% is the WinPE system drive, not your Windows drive.
  exit /b 1
)
if not exist "%TARGET%\Windows\System32\config\SOFTWARE" goto no_windows

:have_target
set "CONFIG=%TARGET%\Windows\System32\config"
echo Windows drive : %TARGET%

rem --- Load the offline registry --------------------------------------------
reg query "%HIVE%" >nul 2>&1
if not errorlevel 1 (
  echo [ERROR] %HIVE% is already loaded. Close regedit, then run:
  echo         reg unload %HIVE%
  exit /b 1
)

if "%MODE%"=="check" goto load
echo.
echo This will:
echo   1. Back up the SOFTWARE registry hive
echo   2. Set %VALUE% to 0
if "%MODE%"=="ngc" (
  echo   3. Rename the Ngc folder. PIN, face, fingerprint and local passkeys
  echo      of ALL accounts on this PC must then be set up again.
)
echo.
set "ANSWER="
set /p "ANSWER=Type Y to continue: "
if /i not "%ANSWER%"=="Y" (
  echo Cancelled. Nothing was changed.
  exit /b 2
)

rem --- Back up first, never overwrite an older backup -----------------------
set "BACKUP=%CONFIG%\pin-fix-backup"
if not exist "%BACKUP%\" md "%BACKUP%"
set "N=1"
:next_backup
if exist "%BACKUP%\SOFTWARE.%N%.bak" set /a N+=1 >nul & goto next_backup
copy /b "%CONFIG%\SOFTWARE" "%BACKUP%\SOFTWARE.%N%.bak" >nul
if errorlevel 1 (
  echo [ERROR] Backup failed. Nothing was changed.
  exit /b 1
)
echo Backup        : %BACKUP%\SOFTWARE.%N%.bak

:load
reg load "%HIVE%" "%CONFIG%\SOFTWARE" >nul
if errorlevel 1 (
  echo [ERROR] Cannot load the offline registry. Nothing was changed.
  exit /b 1
)

set "BEFORE="
call :read BEFORE
if not defined BEFORE set "BEFORE=(not set)"
echo Current value : %BEFORE%
if "%MODE%"=="check" (
  call :unload
  goto check_done
)

set "FAILED="
reg add "%HIVE%\%SUBKEY%" /v %VALUE% /t REG_DWORD /d 0 /f >nul
if errorlevel 1 set "FAILED=1"
set "AFTER="
call :read AFTER
if /i not "%AFTER%"=="0x0" set "FAILED=1"
call :unload
if errorlevel 1 exit /b 1
if defined FAILED (
  echo [ERROR] The value could not be changed.
  exit /b 1
)
echo New value     : %AFTER%

if not "%MODE%"=="ngc" goto done

rem --- Optional: set the PIN data aside -------------------------------------
set "NGCDIR=%TARGET%\Windows\ServiceProfiles\LocalService\AppData\Local\Microsoft"
if not exist "%NGCDIR%\Ngc" (
  echo Ngc folder    : not found, skipped
  goto done
)
set "N=1"
:next_ngc
if exist "%NGCDIR%\Ngc.old%N%" set /a N+=1 >nul & goto next_ngc
ren "%NGCDIR%\Ngc" "Ngc.old%N%" >nul 2>&1
if not exist "%NGCDIR%\Ngc" goto ngc_ok
takeown /f "%NGCDIR%\Ngc" /a >nul 2>&1
icacls "%NGCDIR%\Ngc" /grant *S-1-5-32-544:F >nul 2>&1
ren "%NGCDIR%\Ngc" "Ngc.old%N%" >nul 2>&1
if not exist "%NGCDIR%\Ngc" goto ngc_ok
echo [ERROR] Could not rename the Ngc folder. Password sign-in was still fixed.
exit /b 1
:ngc_ok
echo Ngc folder    : renamed to Ngc.old%N%

:done
echo.
echo [OK] Done. Next steps:
echo   1. Remove the USB drive and restart:  wpeutil reboot
echo   2. Connect to the network on the sign-in screen
echo   3. Sign-in options - key icon - type your ACCOUNT PASSWORD, not the PIN
echo   4. Settings - Accounts - Sign-in options - remove the PIN, set a new one
exit /b 0

:check_done
if "%BEFORE%"=="0x0" (
  echo Result        : password sign-in is NOT hidden by this setting
) else if "%BEFORE%"=="(not set)" (
  echo Result        : the setting does not exist, so it is probably not the cause
) else (
  echo Result        : password sign-in is hidden. Run Windows-Hello-PIN-fix.bat to fix it
)
exit /b 0

:no_windows
echo [ERROR] No offline Windows installation found.
echo         If the drive uses BitLocker, unlock it first:
echo         manage-bde -unlock C: -RecoveryPassword YOUR-48-DIGIT-KEY
exit /b 1

:badarg
echo [ERROR] Unknown option: %ARG%
echo.
:usage
echo Usage: Windows-Hello-PIN-fix.bat [/check ^| /resetngc] [drive:]
echo   (no option)   Bring back the password sign-in option
echo   /check        Show the current setting, change nothing
echo   /resetngc     Same as above, and also reset the PIN data folder (Ngc)
if defined ARG exit /b 1
exit /b 0

rem ======================== subroutines =====================================
:probe
if /i "%~1"=="%SystemDrive%" exit /b 0
if not exist "%~1\Windows\System32\config\SOFTWARE" exit /b 0
if not exist "%~1\Windows\explorer.exe" exit /b 0
echo Found Windows on %~1
set "TARGET=%~1"
set /a FOUND+=1 >nul
exit /b 0

:read
for /f "tokens=1,3" %%U in ('reg query "%HIVE%\%SUBKEY%" /v %VALUE% 2^>nul') do if /i "%%U"=="%VALUE%" set "%~1=%%V"
exit /b 0

:unload
for %%T in (1 2 3 4 5) do (
  reg unload "%HIVE%" >nul 2>&1
  if not errorlevel 1 exit /b 0
  ping -n 2 127.0.0.1 >nul 2>&1
)
echo [ERROR] Cannot unload the offline registry. Close regedit, then run:
echo         reg unload %HIVE%
echo         Do NOT restart before this succeeds.
exit /b 1
```
{: file="Windows-Hello-PIN-fix.bat" }

About Me
---

我是 EdwardWu

- Telegram：[EdwardWu](https://t.me/edwardwu0223)
- Instagram：[_920223](https://www.instagram.com/_920223/)
- GitHub：[bluehomewu](https://github.com/bluehomewu)
- Email：[bluehome.wu@gmail.com](mailto:bluehome.wu@gmail.com)

###### tags: `Windows` `Windows 11` `Windows Hello` `PIN` `WinPE` `ARM64` `BitLocker`
