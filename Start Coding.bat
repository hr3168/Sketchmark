@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    py -3 -m venv .venv || goto fail
)
".venv\Scripts\python.exe" -c "import fastapi, uvicorn, python_multipart" >nul 2>&1 || (
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto fail
)
".venv\Scripts\python.exe" backend.py --open || goto fail
exit /b 0
:fail
echo Please check Python 3.11+ and see README.md.
pause
