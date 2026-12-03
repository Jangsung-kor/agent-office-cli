$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $root

Write-Host '[Pack] 프로덕션 빌드(dist)를 생성합니다...'
& npm.cmd run build
if ($LASTEXITCODE -ne 0) {
  throw 'npm.cmd run build 실패'
}

$releaseDir = Join-Path $root 'release'
$stageDir = Join-Path $releaseDir 'agent-office-cli'
$zipPath = Join-Path $releaseDir 'agent-office-cli-bundle.zip'

if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

$copyDirs = @('.agents', 'server', 'shared', 'src', 'dist', 'scripts', 'tests')
foreach ($dir in $copyDirs) {
  $src = Join-Path $root $dir
  if (Test-Path $src) {
    Copy-Item $src -Destination (Join-Path $stageDir $dir) -Recurse -Force
  }
}

$copyFiles = @('package.json', 'yarn.lock', 'vite.config.js', 'index.html', '.gitignore', '.gitattributes', 'README.md', 'AGENTS.md', 'HANDOVER.md')
foreach ($file in $copyFiles) {
  $src = Join-Path $root $file
  if (Test-Path $src) {
    Copy-Item $src -Destination (Join-Path $stageDir $file) -Force
  }
}

Compress-Archive -Path (Join-Path $stageDir '*') -DestinationPath $zipPath -CompressionLevel Optimal
Remove-Item $stageDir -Recurse -Force

$zipSizeKB = [Math]::Round((Get-Item $zipPath).Length / 1024, 1)
Write-Host "[Pack] 완료: $zipPath ($zipSizeKB KB)"
