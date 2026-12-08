# =====================================================================
#  Prism - serveur local
#  - Sert l'application (prism.html) sur http://localhost:47815/
#  - Session Jira côté serveur : le token reste dans ce processus (et, si
#    vous le demandez, chiffré par Windows DPAPI pour votre compte Windows).
#  - Relaie les appels de LECTURE (GET) vers Jira Cloud (*.atlassian.net)
#    pour contourner le blocage CORS du navigateur.
#  - Découpage INVEST d'une Feature en User Stories (dossier moteur\) :
#    lecture de la Feature Jira, documents, IA ou moteur local, contrôle qualité.
#  - Synchronisation entre postes (dossier moteur\Synchro.ps1) : vos données
#    recopiées dans un dossier choisi (OneDrive), sans token ni clé IA.
#  - N'écoute QUE sur la machine locale. Deux écritures vers Jira seulement,
#    après aperçu et confirmation : notes et score WSJF (/api/jira/wsjf),
#    tickets placés dans un sprint ou renvoyés dans le backlog (/api/jira/sprint).
# =====================================================================
param(
    [int]$Port = 47815,
    # Réservé aux tests automatisés : autorise une adresse Jira simulée.
    [string]$TestJiraSite = '',
    # Réservé aux tests automatisés : fichier de token mémorisé de substitution.
    [string]$CredentialPath = '',
    # Réservé aux tests automatisés : fichier de configuration de la synchronisation entre postes.
    [string]$SyncConfigPath = '',
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Net.Http

$Root       = Split-Path -Parent $MyInvocation.MyCommand.Path
$EngineFolder = Join-Path $Root 'moteur'
. (Join-Path $EngineFolder 'Moteur.ps1')

$prefix = "http://localhost:$Port/"
# Clé de session aléatoire : seule la page servie par ce serveur la connaît,
# ce qui empêche un autre site web d'utiliser le serveur local.
$key = [guid]::NewGuid().ToString('N')

$script:JiraSession = $null
# Numéro de la dernière connexion ou déconnexion demandée : le résultat d'une connexion vérifiée
# dans le pool n'est appliqué que si aucune autre connexion ni déconnexion n'est arrivée entre-temps.
$script:JiraLoginGeneration = 0
$script:JiraCredentialPath = Join-Path $env:LOCALAPPDATA 'OutilPO\credentials.json'
# Token mémorisé par l'ancien Jira INVEST Splitter : repris s'il existe.
$LegacyCredentialPath = Join-Path $env:LOCALAPPDATA 'JiraInvestSplitter\credentials.json'
if ($CredentialPath) { $script:JiraCredentialPath = $CredentialPath; $LegacyCredentialPath = $CredentialPath + '.legacy' }
# Synchronisation entre postes : dossier choisi dans Réglages, propre à ce poste (jamais dans les données synchronisées)
$script:SyncConfigPath = if ($SyncConfigPath) { $SyncConfigPath } else { Join-Path $env:LOCALAPPDATA 'OutilPO\synchro.json' }
$script:SyncFolder = Read-SyncConfig $script:SyncConfigPath

function Get-StoredJiraCredentials {
    $saved = Get-SavedJiraCredentials
    if ($saved) { return $saved }
    # Repris une seule fois : après une déconnexion avec oubli, le token de
    # l'ancien Splitter n'est plus consulté (son fichier n'est jamais modifié).
    $ignoreLegacy = Join-Path (Split-Path -Parent $script:JiraCredentialPath) 'ignorer-ancien-splitter'
    if ((Test-Path -LiteralPath $LegacyCredentialPath) -and -not (Test-Path -LiteralPath $ignoreLegacy)) {
        $current = $script:JiraCredentialPath
        try { $script:JiraCredentialPath = $LegacyCredentialPath; return Get-SavedJiraCredentials }
        finally { $script:JiraCredentialPath = $current }
    }
    return $null
}

function Remove-StoredJiraCredentials {
    if (Test-Path -LiteralPath $script:JiraCredentialPath) { Remove-Item -LiteralPath $script:JiraCredentialPath -Force -ErrorAction SilentlyContinue }
    $folder = Split-Path -Parent $script:JiraCredentialPath
    if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder -Force | Out-Null }
    [IO.File]::WriteAllText((Join-Path $folder 'ignorer-ancien-splitter'), 'Token de Jira INVEST Splitter ignoré par Prism.', $Utf8NoBom)
}

function Test-JiraSite([string]$Url) {
    if ($Url -match '^https://[A-Za-z0-9-]+\.atlassian\.net$') { return $true }
    return ($TestJiraSite -and $Url -eq $TestJiraSite)
}

function Get-SessionCopy {
    if ($script:JiraSession) {
        return [pscustomobject]@{ url = $script:JiraSession.url; email = $script:JiraSession.email; token = $script:JiraSession.token }
    }
    return [pscustomobject]@{ url = ''; email = ''; token = '' }
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
try {
    $listener.Start()
} catch {
    Write-Host "Le port $Port est déjà utilisé : l'outil est probablement déjà lancé." -ForegroundColor Yellow
    Write-Host "Ouverture de l'outil dans le navigateur..."
    if (-not $NoBrowser) { Start-Process $prefix }
    Start-Sleep -Seconds 3
    exit 0
}

$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(60)

# Les requêtes longues (appel IA de plusieurs minutes, lecture du backlog Jira)
# s'exécutent dans un pool de runspaces : l'outil reste utilisable pendant ce temps.
$AnalysisCache = [hashtable]::Synchronized(@{})
$sessionState = [System.Management.Automation.Runspaces.InitialSessionState]::CreateDefault()
$engineFiles = Get-ChildItem -LiteralPath $EngineFolder -Filter '*.ps1' | ForEach-Object { $_.FullName }
foreach ($function in Get-ChildItem function: | Where-Object { $engineFiles -contains $_.ScriptBlock.File }) {
    $sessionState.Commands.Add((New-Object System.Management.Automation.Runspaces.SessionStateFunctionEntry -ArgumentList $function.Name, $function.Definition))
}
foreach ($name in @('Root', 'Utf8NoBom', 'Utf8Strict', 'Cp1252HighBytes', 'MojibakePattern', 'AnalysisCache')) {
    $sessionState.Variables.Add((New-Object System.Management.Automation.Runspaces.SessionStateVariableEntry -ArgumentList $name, (Get-Variable -Name $name -ValueOnly), ''))
}
$sessionState.Variables.Add((New-Object System.Management.Automation.Runspaces.SessionStateVariableEntry -ArgumentList 'ErrorActionPreference', 'Stop', ''))
$script:RequestPool = [RunspaceFactory]::CreateRunspacePool(1, 6, $sessionState, $Host)
$script:RequestPool.Open()
$script:BackgroundRequests = New-Object System.Collections.Generic.List[object]

$types = @{
    '.html' = 'text/html; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.png'  = 'image/png'
    '.svg'  = 'image/svg+xml'
    '.ico'  = 'image/x-icon'
}

# Fichiers de l'application gardés en mémoire (relus s'ils changent sur le disque).
# Hors page HTML, le navigateur les garde en cache et les revalide (réponse 304).
$StaticCache = @{}
function Get-StaticFile([string]$File) {
    $stamp = [IO.File]::GetLastWriteTimeUtc($File).Ticks
    $entry = $StaticCache[$File]
    if (-not $entry -or $entry.Stamp -ne $stamp) {
        $csp = ''
        if ([IO.Path]::GetExtension($File) -eq '.html') {
            $html = [IO.File]::ReadAllText($File, [Text.Encoding]::UTF8).Replace('__OUTIL_PO_KEY__', $key)
            $bytes = [Text.Encoding]::UTF8.GetBytes($html)
            $csp = Get-ContentSecurityPolicy $html
        } else {
            $bytes = [IO.File]::ReadAllBytes($File)
        }
        $entry = [pscustomobject]@{ Stamp = $stamp; Bytes = $bytes; ETag = '"' + $stamp.ToString('x') + '"'; Csp = $csp }
        $StaticCache[$File] = $entry
    }
    return $entry
}

Write-Host ""
Write-Host "  Prism démarré sur $prefix" -ForegroundColor Green
Write-Host "  Laissez cette fenêtre ouverte pendant l'utilisation."
Write-Host "  Pour arrêter l'outil : fermez cette fenêtre."
Write-Host ""
if (-not $NoBrowser) { Start-Process $prefix }

# Connexion Jira vérifiée dans le pool (Invoke-JiraLoginCheck) : appliquée ici, dans la boucle principale,
# qui seule modifie la session et répond ; le token ne quitte jamais ce processus.
$CompleteJiraLogin = {
    param($Result, $State)
    $ctx = $State.Context
    $opened = $false
    try {
        if ($State.Generation -ne $script:JiraLoginGeneration) {
            Send-Json $ctx ([ordered]@{ ok = $false; error = 'Connexion interrompue par une autre connexion ou une déconnexion : réessayez.' }) 409
            return
        }
        if (-not $Result -or -not $Result.ok) {
            $script:JiraSession = $null
            $detail = if ($Result -and $Result.error) { [string]$Result.error } else { 'Vérification de la connexion impossible.' }
            Send-Json $ctx ([ordered]@{ ok = $false; error = $detail }) 401
            return
        }
        if ($State.Remember) { Save-SavedJiraCredentials -Url $State.Url -Email $State.Email -Token $State.Token }
        else { Remove-StoredJiraCredentials }
        $script:JiraSession = [pscustomobject]@{ url = $State.Url; email = $State.Email; token = $State.Token; name = $Result.name }
        $opened = $true
        Write-Host "  Connecté à Jira : $($Result.name)"
        Send-Json $ctx ([ordered]@{ ok = $true; name = $Result.name; url = $State.Url; email = $State.Email; remembered = $State.Remember })
    } catch {
        # Page fermée ou rechargée avant la réponse : la session ouverte reste ouverte
        if ($opened) { return }
        $script:JiraSession = $null
        try { Send-Json $ctx ([ordered]@{ ok = $false; error = $_.Exception.Message }) 401 } catch { }
    }
}

while ($listener.IsListening) {
    try {
        # Attente de la requête suivante par petites tranches : les travaux du pool terminés entre-temps
        # (connexion Jira notamment) sont appliqués sans attendre une nouvelle requête.
        $ctx = $null
        $nextContext = $listener.GetContextAsync()
        while (-not $nextContext.Wait(100)) { Clear-BackgroundRequests }
        $ctx  = $nextContext.Result
        Clear-BackgroundRequests
        $req  = $ctx.Request
        $path = $req.Url.AbsolutePath

        # ---------- Contrôle d'accès : relais Jira et API ----------
        if ($path.StartsWith('/jira/') -or $path.StartsWith('/api/')) {
            if ($req.Headers['X-Outil-Key'] -ne $key) {
                Send-Text $ctx 403 'Clé de session invalide : rechargez l outil depuis le lanceur.'
                continue
            }
        }

        # ---------- Relais Jira en lecture seule : /jira/rest/... ----------
        if ($path.StartsWith('/jira/')) {
            if ($req.HttpMethod -ne 'GET') { Send-Text $ctx 405 'Lecture seule : l outil ne modifie jamais Jira.'; continue }
            # Adresse reconstruite à partir du chemin vérifié : seules /rest/api/3/ et /rest/agile/1.0/ sont lues
            $relayTarget = Get-JiraRelayTarget $req.RawUrl
            if (-not $relayTarget) { Send-Text $ctx 400 'Chemin Jira non autorisé ou ambigu (segment « . » ou « .. », séparateur encodé, barre oblique inverse).'; continue }
            if (-not $script:JiraSession) { Send-Json $ctx ([ordered]@{ errorMessages = @('Connectez-vous à Jira (onglet Jira).') }) 401; continue }
            Start-BackgroundRequest 'Invoke-JiraRelayRequest' @{ Context = $ctx; Session = (Get-SessionCopy); Client = $client; Target = $relayTarget }
            continue
        }

        # ---------- API ----------
        if ($path -eq '/api/health') {
            Send-Json $ctx ([ordered]@{ ok = $true; app = 'outil-po'; version = '3.0'; engine = 'INVEST 3.8' })
            continue
        }

        # Arrêt de l'outil demandé par la page (bouton ⏻ du bandeau) : la clé de session est déjà vérifiée ; le serveur se ferme après la réponse
        if ($path -eq '/api/quit' -and $req.HttpMethod -eq 'POST') {
            Send-Json $ctx ([ordered]@{ ok = $true })
            Write-Host "  Arrêt demandé depuis la page."
            $listener.Stop()
            continue
        }

        if ($path -eq '/api/jira/session' -and $req.HttpMethod -eq 'GET') {
            $saved = Get-StoredJiraCredentials
            Send-Json $ctx ([ordered]@{
                ok = $true
                authenticated = [bool]$script:JiraSession
                name = if ($script:JiraSession) { $script:JiraSession.name } else { '' }
                url = if ($script:JiraSession) { $script:JiraSession.url } elseif ($saved) { $saved.url } else { '' }
                email = if ($script:JiraSession) { $script:JiraSession.email } elseif ($saved) { $saved.email } else { '' }
                hasSavedToken = [bool]$saved
            })
            continue
        }

        if ($path -eq '/api/jira/login' -and $req.HttpMethod -eq 'POST') {
            # Toute nouvelle demande, même refusée ensuite, l'emporte sur une vérification encore en cours
            $script:JiraLoginGeneration++
            try {
                $body  = Read-Body $req | ConvertFrom-Json
                $url   = Normalize-BaseUrl ([string]$body.url)
                $email = ([string]$body.email).Trim()
                $token = ([string]$body.token).Trim()
                if ([string]::IsNullOrWhiteSpace($url)) { throw "Saisissez l'adresse Jira." }
                if (-not (Test-JiraSite $url)) { throw "Adresse Jira non prise en charge : attendu https://votre-entreprise.atlassian.net" }
                if ([string]::IsNullOrWhiteSpace($email)) { throw 'Saisissez votre adresse e-mail Atlassian.' }
                if ([string]::IsNullOrWhiteSpace($token)) {
                    $saved = Get-StoredJiraCredentials
                    if ($saved -and $saved.email -eq $email -and (Normalize-BaseUrl $saved.url) -eq $url) { $token = $saved.token }
                    else { throw 'Saisissez votre token API Jira (première connexion ou changement de compte).' }
                }
                # Appel à Jira (jusqu'à 20 s) dans le pool : le serveur continue de servir la page et l'API
                $loginState = @{ Context = $ctx; Url = $url; Email = $email; Token = $token; Remember = [bool]$body.remember; Generation = $script:JiraLoginGeneration }
                Start-BackgroundRequest 'Invoke-JiraLoginCheck' @{ Url = $url; Email = $email; Token = $token } -Complete $CompleteJiraLogin -State $loginState
            } catch {
                $script:JiraSession = $null
                $detail = $_.Exception.Message
                if ($detail -match '401|Unauthorized|Non autoris') { $detail = 'Authentification refusée : vérifiez votre e-mail et votre token API.' }
                Send-Json $ctx ([ordered]@{ ok = $false; error = $detail }) 401
            }
            continue
        }

        if ($path -eq '/api/jira/logout' -and $req.HttpMethod -eq 'POST') {
            $body = $null
            try { $body = Read-Body $req | ConvertFrom-Json } catch {}
            $script:JiraSession = $null
            $script:JiraLoginGeneration++
            if ($body -and $body.forget) { Remove-StoredJiraCredentials }
            Send-Json $ctx ([ordered]@{ ok = $true })
            continue
        }

        # Écriture vers Jira : notes et score WSJF (champs personnalisés numériques)
        if ($path -eq '/api/jira/wsjf' -and $req.HttpMethod -eq 'POST') {
            if (-not $script:JiraSession) { Send-Json $ctx ([ordered]@{ ok = $false; error = 'Connectez-vous à Jira (onglet Jira).' }) 401; continue }
            Start-BackgroundRequest 'Invoke-JiraWsjfRequest' @{ Context = $ctx; Session = (Get-SessionCopy); Client = $client }
            continue
        }
        # Deuxième et dernière écriture vers Jira : tickets placés dans un sprint ou renvoyés dans le backlog (sprint planning)
        if ($path -eq '/api/jira/sprint' -and $req.HttpMethod -eq 'POST') {
            if (-not $script:JiraSession) { Send-Json $ctx ([ordered]@{ ok = $false; error = 'Connectez-vous à Jira (onglet Jira).' }) 401; continue }
            Start-BackgroundRequest 'Invoke-JiraSprintRequest' @{ Context = $ctx; Session = (Get-SessionCopy); Client = $client }
            continue
        }
        if ($path -eq '/api/invest/ai-test' -and $req.HttpMethod -eq 'POST') {
            Start-BackgroundRequest 'Invoke-AiTestRequest' @{ Context = $ctx }
            continue
        }
        if ($path -eq '/api/invest/regenerate' -and $req.HttpMethod -eq 'POST') {
            Start-BackgroundRequest 'Invoke-RegenerateRequest' @{ Context = $ctx }
            continue
        }
        if ($path -eq '/api/invest/analyze' -and $req.HttpMethod -eq 'POST') {
            # Copie figée de la session : une déconnexion pendant l'analyse
            # n'affecte pas la requête déjà lancée. Sans session : mode description libre.
            Start-BackgroundRequest 'Invoke-AnalyzeRequest' @{ Context = $ctx; Session = (Get-SessionCopy) }
            continue
        }
        # Synchronisation entre postes : lectures et écritures courtes dans le dossier choisi, traitées ici
        # (et non dans le pool) pour que la comparaison de version et l'écriture ne se croisent jamais
        if ($path.StartsWith('/api/sync/')) {
            Invoke-SyncRequest $ctx $path $Root
            continue
        }
        if ($path.StartsWith('/api/')) { Send-Json $ctx ([ordered]@{ ok = $false; error = 'Route inconnue' }) 404; continue }

        # ---------- Fichiers de l'outil ----------
        if ($req.HttpMethod -ne 'GET') { Send-Text $ctx 405 'Méthode non autorisée'; continue }
        $rel = [Uri]::UnescapeDataString($path.TrimStart('/'))
        # Ancienne adresse de la page (avant le nom Prism) : même page
        if ($rel -eq '' -or $rel -eq 'outil-PO.html') { $rel = 'prism.html' }
        # Seuls la page et les dossiers de l'application sont servis (pas le moteur ni les tests).
        if ($rel -notmatch '^(prism\.html|(css|js|lib)/[^/\\]+)$') { Send-Text $ctx 404 'Introuvable'; continue }
        $file = [IO.Path]::GetFullPath((Join-Path $Root $rel))
        if (-not $file.StartsWith($Root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
            Send-Text $ctx 404 'Introuvable'
            continue
        }
        $ext = [IO.Path]::GetExtension($file).ToLower()
        if (-not $types.ContainsKey($ext)) { Send-Text $ctx 404 'Introuvable'; continue }
        $static = Get-StaticFile $file
        if ($ext -eq '.html') { Send-Bytes $ctx 200 $static.Bytes $types[$ext] @{ 'Content-Security-Policy' = $static.Csp; 'Referrer-Policy' = 'no-referrer' }; continue }
        $cacheHeaders = @{ 'Cache-Control' = 'no-cache'; 'ETag' = $static.ETag }
        if ($req.Headers['If-None-Match'] -eq $static.ETag) { Send-Bytes $ctx 304 ([byte[]]@()) $null $cacheHeaders; continue }
        Send-Bytes $ctx 200 $static.Bytes $types[$ext] $cacheHeaders
    } catch {
        if (-not $listener.IsListening) { break }
        Write-Host ("  Erreur : " + $_.Exception.Message) -ForegroundColor Red
        if ($ctx) { try { $ctx.Response.Abort() } catch { } }
    }
}
