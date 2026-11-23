@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ======================================
echo   IITM BS Mentoring Portal Backend
echo   Windows launcher
echo ======================================

REM Find a Python 3 installation.
set "PYTHON_CMD="
set "PYTHON_ARGS="

where py >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    set "PYTHON_CMD=py"
    set "PYTHON_ARGS=-3"
) else (
    where python >nul 2>nul
    if %ERRORLEVEL% EQU 0 (
        set "PYTHON_CMD=python"
    )
)

if not defined PYTHON_CMD (
    echo [ERROR] Python 3 was not found.
    echo Install Python 3.10 or later and enable the Python Launcher or Add Python to PATH.
    goto :fail
)

REM Check Python version.
REM Check Python version.
%PYTHON_CMD% %PYTHON_ARGS% -c "import sys; print('Python version:', sys.version.split()[0]); sys.exit(0 if sys.version_info >= (3,10) else 1)"

if errorlevel 1 (
    echo [ERROR] Python 3.10 or later is required.
    goto :fail
)

REM Create virtual environment if needed.
if not exist ".venv\Scripts\python.exe" (
    echo [INFO] Creating virtual environment...
    %PYTHON_CMD% %PYTHON_ARGS% -m venv .venv
    if errorlevel 1 (
        echo [ERROR] Could not create the virtual environment.
        goto :fail
    )
) else (
    echo [INFO] Existing virtual environment found.
)

set "VENV_PY=.venv\Scripts\python.exe"

echo [INFO] Upgrading pip...
"%VENV_PY%" -m pip install --upgrade pip
if errorlevel 1 (
    echo [ERROR] pip upgrade failed.
    goto :fail
)

if not exist "requirements.txt" (
    echo [ERROR] requirements.txt was not found in:
    echo %CD%
    goto :fail
)

echo [INFO] Installing backend dependencies...
"%VENV_PY%" -m pip install -r requirements.txt
if errorlevel 1 (
    echo [ERROR] Dependency installation failed.
    goto :fail
)

if not exist ".env" (
    if exist ".env.example" (
        copy ".env.example" ".env" >nul
        echo [ACTION REQUIRED] Created backend\.env from .env.example.
        echo Edit backend\.env and set your Supabase URL, anon key,
        echo service-role key and other required configuration.
        echo Then run this file again.
        goto :fail
    ) else (
        echo [ERROR] backend\.env is missing and .env.example was not found.
        goto :fail
    )
)

echo ======================================
echo [INFO] Starting Flask backend...
echo [INFO] URL: http://localhost:5001 by default
echo [INFO] PORT in backend\.env can override the default.
echo ======================================

"%VENV_PY%" app.py
set "APP_EXIT=%ERRORLEVEL%"
if not "%APP_EXIT%"=="0" (
    echo [ERROR] Backend exited with code %APP_EXIT%.
    goto :fail
)
goto :eof

:fail
echo.
echo Startup did not complete. Review the message above.
echo Press any key to close this window.
pause >nul
exit /b 1
