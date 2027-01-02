@echo off
setlocal
pushd "%~dp0" || exit /b 1
node --use-system-ca scripts/install-staff.mjs "%~1"
set "result=%errorlevel%"
popd
if /i not "%~1"=="--check" pause
exit /b %result%
