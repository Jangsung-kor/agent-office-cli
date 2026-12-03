param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('sync-zip', 'shortcuts')]
  [string]$Action,
  [Parameter(Mandatory = $true)]
  [string]$RootDir,
  [string]$ZipUrl = ''
)

$ErrorActionPreference = 'Stop'

if ($Action -eq 'sync-zip') {
  $tmpZip = Join-Path $env:TEMP ('agent-office-patch-' + [Guid]::NewGuid().ToString('N') + '.zip')
  $tmpDir = Join-Path $env:TEMP ('agent-office-patch-' + [Guid]::NewGuid().ToString('N'))
  try {
    Invoke-WebRequest -Uri $ZipUrl -OutFile $tmpZip -UseBasicParsing
    Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
    $inner = Get-ChildItem -Path $tmpDir -Directory | Select-Object -First 1
    if ($inner) {
      foreach ($d in @('.agents', 'server', 'shared', 'src', 'scripts', 'tests')) {
        $s = Join-Path $inner.FullName $d
        if (Test-Path $s) {
          $destDir = Join-Path $RootDir $d
          if (-not (Test-Path $destDir)) {
            New-Item -ItemType Directory -Path $destDir -Force | Out-Null
          }
          Copy-Item (Join-Path $s '*') -Destination $destDir -Recurse -Force
        }
      }
      foreach ($f in @('package.json', 'yarn.lock', 'vite.config.js', 'index.html', '.gitignore', '.gitattributes', 'README.md', 'AGENTS.md', 'HANDOVER.md')) {
        $sf = Join-Path $inner.FullName $f
        if (Test-Path $sf) {
          Copy-Item $sf -Destination (Join-Path $RootDir $f) -Force
        }
      }
    }
  } finally {
    if (Test-Path $tmpZip) { Remove-Item $tmpZip -Force }
    if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force }
  }
  exit 0
}

if ($Action -eq 'shortcuts') {
  $desktop = [Environment]::GetFolderPath('Desktop')
  $ws = New-Object -ComObject WScript.Shell

  $sc1 = $ws.CreateShortcut((Join-Path $desktop 'Agent Office CLI.lnk'))
  $sc1.TargetPath = Join-Path $RootDir 'scripts\launch-office.cmd'
  $sc1.WorkingDirectory = $RootDir
  $sc1.IconLocation = 'C:\Windows\System32\shell32.dll,21'
  $sc1.Description = 'Agent Office CLI'
  $sc1.Save()

  $sc2 = $ws.CreateShortcut((Join-Path $desktop 'Agent Office 업데이트.lnk'))
  $sc2.TargetPath = Join-Path $RootDir 'scripts\install-and-update.cmd'
  $sc2.WorkingDirectory = $RootDir
  $sc2.IconLocation = 'C:\Windows\System32\shell32.dll,238'
  $sc2.Description = 'Agent Office CLI 설치 및 업데이트'
  $sc2.Save()
  exit 0
}
