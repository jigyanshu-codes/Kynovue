$ErrorActionPreference = "Stop"

$RepoUrl = "https://github.com/jigyanshu-codes/Kynovue.git"
$InstallDir = Join-Path $HOME ".kynovue-app"

Write-Host ""
Write-Host "  K Y N O V U E   C L I   Installer" -ForegroundColor Red
Write-Host "  ----------------------------------"
Write-Host ""

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host "Git not found. Installing via winget..." -ForegroundColor Yellow
    winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js not found. Installing via winget..." -ForegroundColor Yellow
    winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
}

if (Test-Path (Join-Path $InstallDir ".git")) {
    Write-Host "Updating existing installation at $InstallDir..."
    git -C $InstallDir pull --ff-only
} else {
    Write-Host "Cloning Kynovue to $InstallDir..."
    git clone --depth 1 $RepoUrl $InstallDir
}

Write-Host "Installing dependencies..."
Push-Location $InstallDir
npm install --omit=dev --no-audit --no-fund

Write-Host "Linking global 'kynovue' command..."
npm link
Pop-Location

Write-Host ""
Write-Host "  Done! Open a new terminal and run: kynovue" -ForegroundColor Green
Write-Host ""
