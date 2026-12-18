@echo off
rem Installs scan-shrink for the current user. Needs Python 3.9+ from python.org.
cd /d "%~dp0"
py -m pip install --upgrade . || python -m pip install --upgrade .
if errorlevel 1 (
  echo.
  echo Install failed. Is Python installed? Get it from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH" during setup.
) else (
  echo.
  echo Done. Open a folder of scans, type  cmd  in File Explorer's address bar,
  echo press Enter, then type:  scan-shrink
)
pause
