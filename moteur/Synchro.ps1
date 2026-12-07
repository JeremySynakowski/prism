# Synchro — Synchronisation entre postes : le navigateur envoie ses données (déjà sans tickets Jira,
# token ni clé IA), écrites telles quelles dans un dossier choisi par l'utilisateur, typiquement
# un dossier OneDrive que Windows synchronise entre ses postes. Aucun appel réseau.
# Fichier « prism-synchro.json » : en-tête (rev, parentRev, poste…) puis « state » en dernier,
# pour lire l'en-tête sans analyser tout l'état (ConvertFrom-Json de PowerShell 5.1 refuse
# les gros textes). Écriture conditionnelle : refusée (409) si le fichier n'est plus la version
# attendue par le navigateur, qui demande alors à l'utilisateur quelle version garder.
# Les gestionnaires s'exécutent dans la boucle principale du serveur (lectures et écritures
# courtes, sans attente réseau), ce qui rend la comparaison de version et l'écriture indivisibles.

$SyncFileName = 'prism-synchro.json'
# Équipes : l'équipe d'origine garde « prism-synchro.json », une autre équipe a « prism-synchro-<id>.json » (paramètre team) ;
# le registre des équipes est dans « prism-equipes.json », fusionné par le navigateur puis écrit tel quel.
$SyncTeamsFileName = 'prism-equipes.json'
$SyncTeamsMaxBytes = 256KB

function Get-SyncFileName {
    param([string] $Team)
    if (-not $Team) { return $SyncFileName }
    if ($Team -cnotmatch '^[a-z0-9]{1,24}$') { throw "Équipe inconnue : $Team" }
    return "prism-synchro-$Team.json"
}

# Registre des équipes reçu du navigateur : { app, kind: 'equipes', teams: [...] }, texte renvoyé tel quel s'il est conforme
function Test-SyncTeamsText {
    param([string] $Text)
    if (-not $Text -or -not $Text.StartsWith('{"app":"outil-po","kind":"equipes"')) { return $false }
    try { $o = $Text | ConvertFrom-Json } catch { return $false }
    return ($o.teams -is [array])
}

function Get-SyncTeamsJson {
    param([string] $Folder)
    $file = Join-Path $Folder $SyncTeamsFileName
    if (Test-Path -LiteralPath $file -PathType Leaf) {
        $text = $Utf8NoBom.GetString((Read-SharedBytes $file)).TrimStart([char]0xFEFF)
        if (Test-SyncTeamsText $text) {
            $o = $text | ConvertFrom-Json
            return '{"ok":true,"exists":true,"teams":' + (ConvertTo-Json -InputObject @($o.teams) -Compress -Depth 5) + '}'
        }
    }
    return '{"ok":true,"exists":false,"teams":[]}'
}
$SyncConflictFolder = 'conflits'
$SyncMaxBytes = 64MB
$SyncHeaderStart = '{"app":"outil-po","kind":"synchro"'

function Get-OneDriveRoots {
    return @(@($env:OneDriveCommercial, $env:OneDrive, $env:OneDriveConsumer) |
        Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) } | Select-Object -Unique)
}

function Get-SyncSuggestion {
    $roots = @(Get-OneDriveRoots)
    if ($roots.Count) { return (Join-Path $roots[0] 'Prism') }
    return ''
}

function Test-PathUnder {
    param([string] $Path, [string] $Parent)
    if (-not $Parent) { return $false }
    $p = $Parent.TrimEnd('\') + '\'
    return ($Path.TrimEnd('\') + '\').StartsWith($p, [StringComparison]::OrdinalIgnoreCase)
}

# Dossier choisi : chemin complet d'un dossier local, hors du dossier de Prism.
# Inexistant : créé seulement sous OneDrive (sinon, faute de frappe probable).
function Resolve-SyncFolder {
    param([string] $Path, [string] $AppRoot, [string[]] $OneDriveRoots = @())
    $p = ([string]$Path).Trim().Trim('"').Trim()
    if (-not $p) { return '' }
    if ($p -notmatch '^[A-Za-z]:\\') { throw "Indiquez le chemin complet d'un dossier de ce poste (par exemple C:\Users\vous\OneDrive\Prism)." }
    try { $full = [IO.Path]::GetFullPath($p).TrimEnd('\') } catch { throw "Chemin de dossier invalide : $p" }
    if ($full.Length -le 2) { throw "Choisissez un dossier, pas la racine d'un lecteur." }
    if (Test-PathUnder $full $AppRoot) { throw 'Choisissez un dossier en dehors du dossier de Prism.' }
    if (Test-Path -LiteralPath $full -PathType Container) { return $full }
    if (Test-Path -LiteralPath $full) { throw "Ce chemin n'est pas un dossier : $full" }
    $inOneDrive = @($OneDriveRoots | Where-Object { Test-PathUnder $full $_ }).Count -gt 0
    if (-not $inOneDrive) { throw "Ce dossier n'existe pas : $full" }
    [void][IO.Directory]::CreateDirectory($full)
    return $full
}

function Read-SyncConfig {
    param([string] $Path)
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return '' }
    try { return [string]((Get-Utf8TextFile $Path) | ConvertFrom-Json).folder } catch { return '' }
}

function Save-SyncConfig {
    param([string] $Path, [string] $Folder)
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $Path))
    [IO.File]::WriteAllText($Path, ([ordered]@{ folder = $Folder } | ConvertTo-Json -Compress), $Utf8NoBom)
}

# En-tête du fichier (tout ce qui précède « state ») : dans le texte JSON, un guillemet à l'intérieur
# d'une chaîne est toujours échappé (\"), donc la première suite ,"state": est la clé de premier niveau.
function Get-SyncHeader {
    param([string] $Text)
    if (-not $Text -or -not $Text.StartsWith($SyncHeaderStart)) { return $null }
    $i = $Text.IndexOf(',"state":')
    if ($i -lt 0 -or $i -gt 65536) { return $null }
    try { $h = ($Text.Substring(0, $i) + '}') | ConvertFrom-Json } catch { return $null }
    if ([string]$h.rev -notmatch '^[A-Za-z0-9-]{1,64}$') { return $null }
    return $h
}

# Lecture partagée : OneDrive peut tenir le fichier ouvert pendant son envoi
function Read-SharedBytes {
    param([string] $Path, [int] $Max = 0)
    $fs = New-Object -TypeName System.IO.FileStream -ArgumentList @($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
    try {
        [int]$size = $fs.Length
        if ($Max -gt 0 -and $Max -lt $size) { $size = $Max }
        $buf = New-Object byte[] $size
        $n = 0
        while ($n -lt $size) { $k = $fs.Read($buf, $n, $size - $n); if ($k -le 0) { break }; $n += $k }
        if ($n -lt $size) { [Array]::Resize([ref]$buf, $n) }
        return ,$buf
    } finally { $fs.Dispose() }
}

function Read-SyncHeaderFromFile {
    param([string] $Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    $bytes = Read-SharedBytes $Path 70000
    $text = $Utf8NoBom.GetString($bytes).TrimStart([char]0xFEFF)
    return Get-SyncHeader $text
}

# Écriture atomique : fichier temporaire dans le même dossier puis remplacement, pour que OneDrive
# n'envoie jamais un fichier à moitié écrit. Quelques essais si OneDrive tient le fichier.
function Write-FileAtomic {
    param([string] $Path, [byte[]] $Bytes)
    $dir = Split-Path -Parent $Path
    $tmp = Join-Path $dir ('.' + [IO.Path]::GetFileName($Path) + '.' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.tmp')
    [IO.File]::WriteAllBytes($tmp, $Bytes)
    try {
        for ($try = 1; ; $try++) {
            try {
                if (Test-Path -LiteralPath $Path) { [IO.File]::Replace($tmp, $Path, [NullString]::Value) } else { [IO.File]::Move($tmp, $Path) }
                return
            } catch {
                if ($try -ge 5) {
                    # Dernier recours (remplacement refusé par le volume) : copie par-dessus
                    [IO.File]::Copy($tmp, $Path, $true)
                    return
                }
                Start-Sleep -Milliseconds (150 * $try)
            }
        }
    } finally {
        if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
    }
}

function New-SyncCopyPath {
    param([string] $Folder, [string] $Name)
    $dir = Join-Path $Folder $SyncConflictFolder
    [void][IO.Directory]::CreateDirectory($dir)
    $safe = ([string]$Name -replace '[^A-Za-z0-9-]+', '-').Trim('-')
    if ($safe.Length -gt 40) { $safe = $safe.Substring(0, 40).Trim('-') }
    if (-not $safe) { $safe = 'poste' }
    $stem = 'prism-' + $safe + '-' + (Get-Date).ToString('yyyyMMdd-HHmmss')
    $target = Join-Path $dir ($stem + '.json')
    for ($n = 2; Test-Path -LiteralPath $target; $n++) { $target = Join-Path $dir ($stem + '-' + $n + '.json') }
    return $target
}

# Écriture conditionnelle : $ExpectRev est la version que le navigateur a vue en dernier
# ('' : pas encore de fichier). Résultat : ok, ou status 400 / 409 et la version actuelle.
function Save-SyncState {
    param([string] $Folder, [string] $Text, [string] $ExpectRev, [string] $Team = '')
    $h = Get-SyncHeader $Text
    if (-not $h) { return [ordered]@{ ok = $false; status = 400; error = 'Fichier de synchronisation non conforme.' } }
    $file = Join-Path $Folder (Get-SyncFileName $Team)
    if (Test-Path -LiteralPath $file -PathType Leaf) {
        $cur = Read-SyncHeaderFromFile $file
        if ($cur -and [string]$cur.rev -ne [string]$ExpectRev) {
            return [ordered]@{ ok = $false; status = 409; conflict = $true; rev = [string]$cur.rev; device = $cur.device; savedAt = [string]$cur.savedAt; error = 'Le fichier a été modifié par un autre poste.' }
        }
        # Fichier illisible (abîmé, ou pas de Prism) : mis de côté avant d'être remplacé
        if (-not $cur) { Write-FileAtomic (New-SyncCopyPath $Folder 'illisible') (Read-SharedBytes $file) }
    }
    Write-FileAtomic $file ($Utf8NoBom.GetBytes($Text))
    return [ordered]@{ ok = $true; status = 200; rev = [string]$h.rev }
}

# Copie d'une version écartée lors d'un conflit, restaurable par « Restaurer une sauvegarde »
function Save-SyncConflictCopy {
    param([string] $Folder, [string] $Text)
    $h = Get-SyncHeader $Text
    if (-not $h) { return [ordered]@{ ok = $false; status = 400; error = 'Fichier de synchronisation non conforme.' } }
    $target = New-SyncCopyPath $Folder ([string]$h.device.name)
    Write-FileAtomic $target ($Utf8NoBom.GetBytes($Text))
    return [ordered]@{ ok = $true; status = 200; name = [IO.Path]::GetFileName($target) }
}

function Send-SyncResult {
    param([System.Net.HttpListenerContext] $Context, $Result)
    $status = [int]$Result.status
    $Result.Remove('status')
    Send-Json $Context $Result $status
}

# Routes /api/sync/* (clé de session déjà vérifiée par le serveur).
# Utilise $script:SyncConfigPath et $script:SyncFolder, tenus par serveur-prism.ps1.
function Invoke-SyncRequest {
    param([System.Net.HttpListenerContext] $Context, [string] $Path, [string] $AppRoot)
    $req = $Context.Request
    $method = $req.HttpMethod
    try {
        if ($Path -eq '/api/sync/config') {
            if ($method -eq 'POST') {
                $body = Read-Body $req | ConvertFrom-Json
                $folder = Resolve-SyncFolder ([string]$body.folder) $AppRoot @(Get-OneDriveRoots)
                Save-SyncConfig $script:SyncConfigPath $folder
                $script:SyncFolder = $folder
            }
            Send-Json $Context ([ordered]@{ ok = $true; folder = [string]$script:SyncFolder; suggested = (Get-SyncSuggestion); computer = [string]$env:COMPUTERNAME })
            return
        }
        if (-not $script:SyncFolder) { Send-Json $Context ([ordered]@{ ok = $false; error = 'Synchronisation entre postes non activée (Réglages).' }) 400; return }
        if (-not (Test-Path -LiteralPath $script:SyncFolder -PathType Container)) {
            Send-Json $Context ([ordered]@{ ok = $false; error = "Dossier de synchronisation introuvable : $($script:SyncFolder). OneDrive est-il démarré ?" }) 503
            return
        }
        if ($Path -eq '/api/sync/teams') {
            if ($method -eq 'POST') {
                if ($req.ContentLength64 -gt $SyncTeamsMaxBytes) { Send-Json $Context ([ordered]@{ ok = $false; error = 'Registre des équipes trop volumineux.' }) 413; return }
                $text = Read-Body $req
                if (-not (Test-SyncTeamsText $text)) { Send-Json $Context ([ordered]@{ ok = $false; error = 'Registre des équipes non conforme.' }) 400; return }
                Write-FileAtomic (Join-Path $script:SyncFolder $SyncTeamsFileName) ($Utf8NoBom.GetBytes($text))
                Send-Json $Context ([ordered]@{ ok = $true })
                return
            }
            Send-Bytes $Context 200 ($Utf8NoBom.GetBytes((Get-SyncTeamsJson $script:SyncFolder))) 'application/json; charset=utf-8'
            return
        }
        $team = [string]$req.QueryString['team']
        $file = Join-Path $script:SyncFolder (Get-SyncFileName $team)
        if ($Path -eq '/api/sync/meta' -and $method -eq 'GET') {
            $meta = [ordered]@{ ok = $true; exists = (Test-Path -LiteralPath $file -PathType Leaf); rev = ''; device = $null; savedAt = '' }
            $h = Read-SyncHeaderFromFile $file
            if ($h) { $meta.rev = [string]$h.rev; $meta.device = $h.device; $meta.savedAt = [string]$h.savedAt }
            Send-Json $Context $meta
            return
        }
        if ($Path -eq '/api/sync/state' -and $method -eq 'GET') {
            if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { Send-Json $Context ([ordered]@{ ok = $false; error = 'Aucun fichier de synchronisation dans ce dossier.' }) 404; return }
            Send-Bytes $Context 200 (Read-SharedBytes $file) 'application/json; charset=utf-8'
            return
        }
        if (($Path -eq '/api/sync/state' -or $Path -eq '/api/sync/conflict') -and $method -eq 'POST') {
            if ($req.ContentLength64 -gt $SyncMaxBytes) { Send-Json $Context ([ordered]@{ ok = $false; error = 'Données trop volumineuses pour la synchronisation.' }) 413; return }
            $text = Read-Body $req
            if ($Path -eq '/api/sync/conflict') { $r = Save-SyncConflictCopy $script:SyncFolder $text }
            else { $r = Save-SyncState $script:SyncFolder $text ([string]$req.Headers['X-Sync-Expect']) $team }
            Send-SyncResult $Context $r
            return
        }
        Send-Json $Context ([ordered]@{ ok = $false; error = 'Route inconnue' }) 404
    } catch {
        Send-Json $Context ([ordered]@{ ok = $false; error = $_.Exception.Message }) 400
    }
}
