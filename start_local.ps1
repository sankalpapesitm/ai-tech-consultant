# Local non-Docker startup script for Windows
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting Knowledge Brain (:8001), Inbox Agent (:8002), Meeting Agent (:8003), and Frontend (:5173)..."

$kb = Start-Process -PassThru -NoNewWindow -FilePath "$root\.venv\Scripts\python.exe" -ArgumentList "-m uvicorn app.main:app --host 0.0.0.0 --port 8001" -WorkingDirectory "$root\services\knowledge-brain"
$inb = Start-Process -PassThru -NoNewWindow -FilePath "node" -ArgumentList "dist/index.js" -WorkingDirectory "$root\services\inbox-agent"
$mtg = Start-Process -PassThru -NoNewWindow -FilePath "$root\.venv\Scripts\python.exe" -ArgumentList "-m uvicorn app.main:app --host 0.0.0.0 --port 8003" -WorkingDirectory "$root\services\meeting-agent"
$fe = Start-Process -PassThru -NoNewWindow -FilePath "npm" -ArgumentList "--prefix frontend run dev" -WorkingDirectory "$root"

Write-Host "Dashboard available at http://localhost:5173"
Write-Host "Press Ctrl+C or stop processes to exit."
Wait-Process -Id $kb.Id, $inb.Id, $mtg.Id, $fe.Id
