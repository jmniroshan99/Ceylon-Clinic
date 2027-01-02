@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Ceylon Clinic
pushd "%~dp0.." || goto failed
call :run %1
if errorlevel 1 goto failed
popd
exit /b 0

:run
where node.exe >nul 2>&1 || goto needNode
where npm.cmd >nul 2>&1 || goto needNode
node -e "process.exit(process.versions.node.split('.')[0] === '24' ? 0 : 1)" || goto needNode
set "NODE_USE_SYSTEM_CA=1"
set "CLINIC_E2E="
if "%~1"=="supabase" goto dependencies
call :postgres
if errorlevel 1 exit /b 1
if "%~1"=="stop" (
    echo Stopping the local demo database...
    call npm.cmd run db:stop
    exit /b
)

:dependencies
if not exist "node_modules\.bin\vite.cmd" (
    echo Installing dependencies for the first run...
    call npm.cmd ci
    if errorlevel 1 exit /b 1
)
echo Keep this window open while using the app. Press Ctrl+C to stop.
if "%~1"=="supabase" (
    title Ceylon Clinic - Supabase
    echo Checking Supabase, then opening http://127.0.0.1:5174/
    call npm.cmd run supabase:dev -- --open
) else (
    title Ceylon Clinic - Local Demo
    echo Starting the local demo at http://127.0.0.1:5173/
    call npm.cmd run pilot -- --host 127.0.0.1 --port 5173 --strictPort --open
)
exit /b

:postgres
rem Prefer the matching installation for an existing demo cluster.
set "pgMajor="
if exist ".local\pg\PG_VERSION" set /p pgMajor=<".local\pg\PG_VERSION"
if defined pgMajor (
    if exist "%ProgramFiles%\PostgreSQL\%pgMajor%\bin\pg_ctl.exe" set "PATH=%ProgramFiles%\PostgreSQL\%pgMajor%\bin;%PATH%"
) else (
    for %%V in (17 18) do if exist "%ProgramFiles%\PostgreSQL\%%V\bin\pg_ctl.exe" set "PATH=%ProgramFiles%\PostgreSQL\%%V\bin;%PATH%"
)
where pg_ctl.exe >nul 2>&1 && where initdb.exe >nul 2>&1 && exit /b 0
echo The demo needs PostgreSQL 17 or 18. Add its bin folder to PATH.
exit /b 1

:needNode
echo Install Node.js 24 with npm and try again.
exit /b 1

:failed
echo.
echo Check the message above. For setup help, see README.md.
pause
exit /b 1
