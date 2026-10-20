# Outils de test sans dépendance (Windows PowerShell 5.1 et PowerShell 7).
# À dot-sourcer : . "$PSScriptRoot\TestHelpers.ps1"
$ErrorActionPreference = 'Stop'
$script:TestCount = 0
$script:TestFailures = 0

# Le moteur de découpage INVEST est une bibliothèque de fonctions (moteur-invest.ps1)
$serverPath = (Resolve-Path (Join-Path $PSScriptRoot '..\..\moteur-invest.ps1')).Path
$Root = Split-Path -Parent $serverPath
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$Utf8Strict = New-Object System.Text.UTF8Encoding($false, $true)

# Instructions de premier niveau nécessaires aux fonctions (tables d'encodage),
# puis toutes les définitions de fonctions, sans démarrer le serveur.
$serverSource = [IO.File]::ReadAllText($serverPath)
$tableStart = $serverSource.IndexOf('$script:Cp1252HighBytes = @{}')
$tableEnd = $serverSource.IndexOf('function Repair-Utf8Mojibake')
. ([scriptblock]::Create($serverSource.Substring($tableStart, $tableEnd - $tableStart)))
$serverAst = [System.Management.Automation.Language.Parser]::ParseFile($serverPath, [ref]$null, [ref]$null)
foreach ($fn in $serverAst.FindAll({ $args[0] -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    . ([scriptblock]::Create($fn.Extent.Text))
}

function Assert-True {
    param([string] $Label, [bool] $Condition, [string] $Detail = '')
    $script:TestCount++
    if ($Condition) { Write-Host "ok    $Label" }
    else { $script:TestFailures++; Write-Host "ECHEC $Label $Detail" -ForegroundColor Red }
}

function Assert-Equal {
    param([string] $Label, $Actual, $Expected)
    Assert-True $Label ($Actual -ceq $Expected) ("-> obtenu « $Actual », attendu « $Expected »")
}

function Complete-Tests {
    Write-Host ("{0}/{1} réussis" -f ($script:TestCount - $script:TestFailures), $script:TestCount)
    if ($script:TestFailures -gt 0) { exit 1 }
    exit 0
}
