@echo off
cd /d "%~dp0"

REM Generate unique session ID for parallel task isolation
for /f "delims=" %%A in ('powershell -NoProfile -Command "[guid]::NewGuid().ToString().Substring(0,8)"') do set "CLAUDE_SESSION_ID=%%A"
echo Session ID: %CLAUDE_SESSION_ID%

claude --model=fable --dangerously-skip-permissions