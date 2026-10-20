# =====================================================================
#  Outil PO - serveur local et relais Jira
#  - Sert l'outil (outil-PO.html) sur http://localhost:47815/
#  - Relaie les appels de LECTURE (GET) vers Jira Cloud (*.atlassian.net) pour contourner
#    le blocage CORS du navigateur.
#  - N'écoute QUE sur la machine locale. Le token Jira n'est jamais écrit
#    sur le disque : il transite seulement du navigateur vers Jira.
# =====================================================================
param([int]$Port = 47815)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Net.Http

$root   = Split-Path -Parent $MyInvocation.MyCommand.Path
$prefix = "http://localhost:$Port/"
# Clé de session aléatoire : seule la page servie par ce serveur la connaît,
# ce qui empêche un autre site web d'utiliser le relais.
$key    = [guid]::NewGuid().ToString('N')

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
try {
    $listener.Start()
} catch {
    Write-Host "Le port $Port est déjà utilisé : l'outil est probablement déjà lancé." -ForegroundColor Yellow
    Write-Host "Ouverture de l'outil dans le navigateur..."
    Start-Process $prefix
    Start-Sleep -Seconds 3
    exit 0
}

$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(60)

$types = @{
    '.html' = 'text/html; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.png'  = 'image/png'
    '.svg'  = 'image/svg+xml'
    '.ico'  = 'image/x-icon'
}

function Send-Bytes($ctx, [int]$code, [byte[]]$bytes, [string]$ctype) {
    $res = $ctx.Response
    $res.StatusCode = $code
    if ($ctype) { $res.ContentType = $ctype }
    $res.Headers.Add('Cache-Control', 'no-store')
    $res.Headers.Add('X-Content-Type-Options', 'nosniff')
    $res.ContentLength64 = $bytes.Length
    if ($bytes.Length -gt 0) { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
    $res.OutputStream.Close()
}

function Send-Text($ctx, [int]$code, [string]$text) {
    Send-Bytes $ctx $code ([Text.Encoding]::UTF8.GetBytes($text)) 'text/plain; charset=utf-8'
}

Write-Host ""
Write-Host "  Outil PO démarré sur $prefix" -ForegroundColor Green
Write-Host "  Laissez cette fenêtre ouverte pendant l'utilisation."
Write-Host "  Pour arrêter l'outil : fermez cette fenêtre."
Write-Host ""
Start-Process $prefix

while ($listener.IsListening) {
    try {
        $ctx  = $listener.GetContext()
        $req  = $ctx.Request
        $path = $req.Url.AbsolutePath

        # ---------- Relais Jira : /jira/rest/... ----------
        if ($path.StartsWith('/jira/')) {
            if ($req.Headers['X-Outil-Key'] -ne $key) {
                Send-Text $ctx 403 'Clé de session invalide : rechargez l outil depuis le lanceur.'
                continue
            }
            $site = [string]$req.Headers['X-Jira-Site']
            if ($site -notmatch '^https://[A-Za-z0-9-]+\.atlassian\.net$') {
                Send-Text $ctx 400 'Adresse Jira invalide : attendu https://votre-site.atlassian.net'
                continue
            }
            # Lecture seule : l'outil ne peut rien modifier dans Jira.
            if ($req.HttpMethod -ne 'GET') {
                Send-Text $ctx 405 'Lecture seule : l outil ne modifie jamais Jira.'
                continue
            }
            if ($req.Url.AbsolutePath.Substring(5) -notmatch '^/rest/(api/3|agile/1\.0)/') {
                Send-Text $ctx 400 'Chemin Jira non autorisé'
                continue
            }
            $target = $site + $req.RawUrl.Substring(5)   # retire le préfixe "/jira"
            $msg    = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, $target)
            $auth   = $req.Headers['Authorization']
            if ($auth) { [void]$msg.Headers.TryAddWithoutValidation('Authorization', $auth) }
            [void]$msg.Headers.TryAddWithoutValidation('Accept', 'application/json')
            try {
                $resp  = $client.SendAsync($msg).GetAwaiter().GetResult()
                $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
                $ctype = 'application/json; charset=utf-8'
                if ($resp.Content.Headers.ContentType) { $ctype = $resp.Content.Headers.ContentType.ToString() }
                Send-Bytes $ctx ([int]$resp.StatusCode) $bytes $ctype
                Write-Host ("  Jira {0} {1} -> {2}" -f $req.HttpMethod, $req.Url.AbsolutePath.Substring(5), [int]$resp.StatusCode)
            } catch {
                Send-Text $ctx 502 ("Impossible de joindre Jira : " + $_.Exception.InnerException.Message)
                Write-Host ("  Jira injoignable : " + $_.Exception.Message) -ForegroundColor Red
            }
            continue
        }

        # ---------- Fichiers de l'outil ----------
        if ($req.HttpMethod -ne 'GET') { Send-Text $ctx 405 'Méthode non autorisée'; continue }
        $rel = [Uri]::UnescapeDataString($path.TrimStart('/'))
        if ($rel -eq '') { $rel = 'outil-PO.html' }
        $file = [IO.Path]::GetFullPath((Join-Path $root $rel))
        if (-not $file.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
            Send-Text $ctx 404 'Introuvable'
            continue
        }
        $ext = [IO.Path]::GetExtension($file).ToLower()
        if (-not $types.ContainsKey($ext)) { Send-Text $ctx 404 'Introuvable'; continue }
        if ($ext -eq '.html') {
            $html  = [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8).Replace('__OUTIL_PO_KEY__', $key)
            $bytes = [Text.Encoding]::UTF8.GetBytes($html)
        } else {
            $bytes = [IO.File]::ReadAllBytes($file)
        }
        Send-Bytes $ctx 200 $bytes $types[$ext]
    } catch {
        Write-Host ("  Erreur : " + $_.Exception.Message) -ForegroundColor Red
        try { $ctx.Response.Abort() } catch { }
    }
}
