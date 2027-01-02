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
