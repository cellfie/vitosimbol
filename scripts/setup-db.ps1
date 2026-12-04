#Requires -Version 5.1
<#
.SYNOPSIS
  Crea la base cabana_el_simbol, aplica esquema y datos iniciales (Windows).
#>
param(
  [string]$MysqlBin = $env:MYSQL_BIN,
  [string]$HostName = $(if ($env:DB_HOST) { $env:DB_HOST } else { "127.0.0.1" }),
  [string]$Port = $(if ($env:DB_PORT) { $env:DB_PORT } else { "3306" }),
  [string]$User = $(if ($env:DB_USER) { $env:DB_USER } else { "root" }),
  [string]$Password = $(if ($env:DB_PASSWORD) { $env:DB_PASSWORD } else { "" }),
  [string]$Database = $(if ($env:DB_NAME) { $env:DB_NAME } else { "cabana_el_simbol" })
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
if (-not $PSScriptRoot) {
  $Root = Split-Path -Parent $MyInvocation.MyCommand.Path
}
# scripts/ is parent of this file when invoked as scripts/setup-db.ps1
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")

if (-not $MysqlBin) {
  $candidates = @(
    "C:\xampp\mysql\bin\mysql.exe",
    "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"
  )
  foreach ($c in $candidates) {
    if (Test-Path $c) { $MysqlBin = $c; break }
  }
}

if (-not $MysqlBin) {
  throw "No se encontró mysql.exe. Pasá -MysqlBin o definí MYSQL_BIN."
}

function Invoke-MysqlFile([string]$File, [string]$Db) {
  Write-Host ">> $File"
  $args = @("-h", $HostName, "-P", $Port, "-u", $User)
  if ($Password) { $args += "-p$Password" }
  if ($Db) { $args += $Db }
  $sql = Get-Content -Raw -Path $File
  $args += @("-e", $sql)
  & $MysqlBin @args
  if ($LASTEXITCODE -ne 0) { throw "Error ejecutando $File" }
}

Invoke-MysqlFile (Join-Path $Root "scripts\database\01-create-database.sql") $null
Invoke-MysqlFile (Join-Path $Root "scripts\database\02-schema.sql") $Database
Invoke-MysqlFile (Join-Path $Root "scripts\database\03-initial-data.sql") $Database

Write-Host "OK: base '$Database' lista."
Write-Host "Siguiente: pnpm db:generate && pnpm --filter @cabana/api exec prisma migrate resolve --applied 20260328000000_init (si aplica) o pnpm db:migrate"
