# Start both Kira Backend (FastAPI on :8000) and Frontend (Vite on :5173)
Start-Process powershell -WorkingDirectory $PSScriptRoot -ArgumentList "-NoExit", "-Command", "python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload"

# Wait briefly for FastAPI backend port 8000 to accept connections before starting Vite
Write-Host "Starting Kira backend on port 8000 ..."
for ($i = 0; $i -lt 20; $i++) {
    try {
        $tcp = New-Object System.Net.Sockets.TcpClient
        $tcp.Connect("127.0.0.1", 8000)
        $tcp.Close()
        Write-Host "Backend is ready."
        break
    } catch {
        Start-Sleep -Milliseconds 500
    }
}

Set-Location "$PSScriptRoot\frontend"
npm run dev
