# Outils de test sans dépendance (Windows PowerShell 5.1 et PowerShell 7).
# À dot-sourcer : . "$PSScriptRoot\TestHelpers.ps1"
$ErrorActionPreference = 'Stop'
$script:TestCount = 0
$script:TestFailures = 0

# Le moteur de découpage INVEST est une bibliothèque de fonctions (moteur\Moteur.ps1) :
# le charger ne démarre aucun serveur.
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
. (Join-Path $Root 'moteur\Moteur.ps1')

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
