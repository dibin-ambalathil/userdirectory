@echo off
setlocal
cd /d "%~dp0" || exit /b 1

where dotnet.exe >nul 2>&1
if errorlevel 1 (
    echo Install the .NET SDK before running UserDirectory.
    pause
    exit /b 1
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo Install Node.js before running UserDirectory.
    pause
    exit /b 1
)

if not exist "frontend\node_modules\.bin\vite.cmd" (
    pushd "frontend" || exit /b 1
    call npm ci
    if errorlevel 1 (
        popd
        pause
        exit /b 1
    )
    popd
)

if not defined VITE_API_BASE_URL set "VITE_API_BASE_URL=http://localhost:5157"

start "UserDirectory Backend" /d "%~dp0backend" "%ComSpec%" /d /k "dotnet run --project src\UserDirectory.Api --launch-profile http"
start "UserDirectory Frontend" /d "%~dp0frontend" "%ComSpec%" /d /k "npm run dev -- --host localhost --port 5173 --strictPort"

echo Frontend: http://localhost:5173
echo API:      http://localhost:5157
echo Press Ctrl+C in either service window to stop that service.
