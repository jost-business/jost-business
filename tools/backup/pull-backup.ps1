<#
.SYNOPSIS
  Copies the live data of jost.business to this Windows computer.

.DESCRIPTION
  Run by hand from time to time (see DEPLOYMENT.md, "Backup to your own
  computer"). It needs only the OpenSSH client that comes with Windows 10/11
  and SSH access to the server.

  On the server it writes, readable by root only:
    db.dump       pg_dump of the database (custom format, for pg_restore)
    files.tar.gz  the photos, the learning app's audio and the photos of meals
                  (/data/photos, /data/learn, /data/meals)
  copies both into a dated folder here, deletes them on the server, checks
  that they are what they claim to be, and keeps the newest $Keep backups.

  Database and files are taken right after each other: cards and their
  clips, trips and their photos belong together.

.EXAMPLE
  .\tools\backup\pull-backup.ps1
.EXAMPLE
  .\tools\backup\pull-backup.ps1 -Target D:\Backups\jost -Keep 20
#>
param(
  [string]$Server = 'root@167.86.87.165',
  [string]$RepoOnServer = '/home/projects/jost-business',
  [string]$Target = (Join-Path $HOME 'Backups\jost-business'),
  [int]$Keep = 10
)

$ErrorActionPreference = 'Stop'

foreach ($tool in 'ssh', 'scp') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    throw "$tool is missing. Settings > System > Optional features > add 'OpenSSH Client'."
  }
}

$folder = Join-Path $Target (Get-Date -Format 'yyyy-MM-dd_HHmm')
New-Item -ItemType Directory -Force $folder | Out-Null

# One line for the server's shell. No double quotes in it, so PowerShell hands
# it to ssh unchanged; $POSTGRES_USER and $POSTGRES_DB are expanded inside the
# postgres container, so no password is written anywhere.
$remote = @(
  'set -e',
  'umask 077',
  'rm -rf /tmp/jost-backup',
  'mkdir /tmp/jost-backup',
  "cd $RepoOnServer",
  "docker compose exec -T postgres sh -c 'pg_dump -U `$POSTGRES_USER -Fc `$POSTGRES_DB' > /tmp/jost-backup/db.dump",
  'docker compose exec -T api tar czf - -C /data . > /tmp/jost-backup/files.tar.gz'
) -join ' && '

Write-Host "Backing up on $Server ..."
try {
  ssh $Server $remote
  if ($LASTEXITCODE -ne 0) { throw "The backup on the server failed (exit code $LASTEXITCODE)." }

  Write-Host "Copying to $folder ..."
  scp "${Server}:/tmp/jost-backup/db.dump" "${Server}:/tmp/jost-backup/files.tar.gz" $folder
  if ($LASTEXITCODE -ne 0) { throw "Copying failed (exit code $LASTEXITCODE)." }
}
finally {
  # The copies on the server hold the users' password hashes: never leave them there
  ssh $Server 'rm -rf /tmp/jost-backup'
}

# A file that only has the right name is no backup: check how each one starts
function Test-Start([string]$path, [byte[]]$expected) {
  $stream = [System.IO.File]::OpenRead($path)
  try {
    $buffer = New-Object byte[] $expected.Length
    $read = $stream.Read($buffer, 0, $expected.Length)
    return $read -eq $expected.Length -and -not (Compare-Object $buffer $expected)
  }
  finally { $stream.Dispose() }
}
$dump = Join-Path $folder 'db.dump'
$files = Join-Path $folder 'files.tar.gz'
if (-not (Test-Start $dump ([byte[]][char[]]'PGDMP'))) { throw "$dump is not a pg_dump file." }
if (-not (Test-Start $files ([byte[]](0x1f, 0x8b)))) { throw "$files is not a gzip archive." }

# Only the newest $Keep backups stay
Get-ChildItem $Target -Directory |
  Where-Object Name -Match '^\d{4}-\d{2}-\d{2}_\d{4}$' |
  Sort-Object Name -Descending |
  Select-Object -Skip $Keep |
  Remove-Item -Recurse -Force

$size = '{0:N1} MB' -f (((Get-ChildItem $folder | Measure-Object Length -Sum).Sum) / 1MB)
Write-Host "Done: $folder ($size)" -ForegroundColor Green
