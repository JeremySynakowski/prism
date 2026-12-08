# Tests de bout en bout du serveur de Prism : vrai serveur (sans navigateur, Jira simulé
# autorisé) + faux Jira + faux Claude, chacun sur un port libre choisi à chaque passage
# (deux suites peuvent tourner en même temps).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$script:TestCount = 0; $script:TestFailures = 0
function Assert-True([string]$Label, [bool]$Condition, [string]$Detail = '') { $script:TestCount++; if ($Condition) { Write-Host "ok    $Label" } else { $script:TestFailures++; Write-Host "ECHEC $Label $Detail" -ForegroundColor Red } }

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$work = Join-Path ([IO.Path]::GetTempPath()) ('opo-e2e-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $work | Out-Null
$creds = Join-Path $work 'credentials.json'
$requests = Join-Path $work 'requests'
# Synchronisation entre postes : OneDrive simulé (variable héritée par le serveur), configuration dans le dossier de test
$oneDrive = Join-Path $work 'OneDrive'
New-Item -ItemType Directory $oneDrive | Out-Null
$env:OneDrive = $oneDrive; $env:OneDriveCommercial = $null; $env:OneDriveConsumer = $null
$syncCfg = Join-Path $work 'synchro.json'
function Get-FreePort { $l = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $l.Start(); $p = $l.LocalEndpoint.Port; $l.Stop(); return $p }
$srvPort = Get-FreePort; $jiraPort = Get-FreePort; $aiPort = Get-FreePort
$jiraBase = "http://127.0.0.1:$jiraPort"
function Quote([string]$Path) { return '"' + $Path + '"' }
$mockAi = Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Quote (Join-Path $PSScriptRoot 'mock-ai.ps1')), '-RequestDir', (Quote $requests), '-FixtureDir', (Quote (Join-Path $PSScriptRoot 'fixtures')), '-Port', $aiPort -PassThru -WindowStyle Hidden
$mockJira = Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Quote (Join-Path $PSScriptRoot 'mock-jira.ps1')), '-Port', $jiraPort -PassThru -WindowStyle Hidden
$srv = Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Quote (Join-Path $repo 'serveur-prism.ps1')), '-Port', $srvPort, '-TestJiraSite', $jiraBase, '-CredentialPath', (Quote $creds), '-SyncConfigPath', (Quote $syncCfg), '-NoBrowser' -PassThru -WindowStyle Hidden
$base = "http://localhost:$srvPort"
Add-Type -AssemblyName System.Net.Http
$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromMinutes(5)
$script:Key = ''
function Call([string]$Method, [string]$Path, $Body = $null, [switch]$NoKey) {
    $m = New-Object System.Net.Http.HttpRequestMessage((New-Object System.Net.Http.HttpMethod($Method)), "$base$Path")
    if (-not $NoKey) { [void]$m.Headers.TryAddWithoutValidation('X-Outil-Key', $script:Key) }
    if ($null -ne $Body) { $m.Content = New-Object System.Net.Http.StringContent(($Body | ConvertTo-Json -Depth 12 -Compress), [Text.Encoding]::UTF8, 'application/json') }
    $r = $http.SendAsync($m).GetAwaiter().GetResult()
    $text = $r.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $data = $null
    if ($Path -eq '/api/invest/analyze') { $data = (@($text -split "`n" | Where-Object { $_.Trim() }) | Select-Object -Last 1 | ConvertFrom-Json) }
    else { try { $data = $text | ConvertFrom-Json } catch { $data = $text } }
    return [pscustomobject]@{ Status = [int]$r.StatusCode; Data = $data; Text = $text }
}
# Corps brut (fichier de synchronisation) et version attendue (X-Sync-Expect)
function CallRaw([string]$Path, [string]$Text, [string]$Expect = '') {
    $m = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "$base$Path")
    [void]$m.Headers.TryAddWithoutValidation('X-Outil-Key', $script:Key)
    [void]$m.Headers.TryAddWithoutValidation('X-Sync-Expect', $Expect)
    $m.Content = New-Object System.Net.Http.StringContent($Text, [Text.Encoding]::UTF8, 'application/json')
    $r = $http.SendAsync($m).GetAwaiter().GetResult()
    $text = $r.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $data = $null; try { $data = $text | ConvertFrom-Json } catch { $data = $text }
    return [pscustomobject]@{ Status = [int]$r.StatusCode; Data = $data; Text = $text }
}
# Requête brute (TCP) : l'adresse arrive au serveur exactement telle qu'écrite, sans normalisation du client HTTP
function RawGet([string]$Target) {
    $tcp = New-Object System.Net.Sockets.TcpClient('localhost', $srvPort)
    try {
        $stream = $tcp.GetStream()
        $bytes = [Text.Encoding]::ASCII.GetBytes("GET $Target HTTP/1.1`r`nHost: localhost:$srvPort`r`nX-Outil-Key: $($script:Key)`r`nConnection: close`r`n`r`n")
        $stream.Write($bytes, 0, $bytes.Length)
        $line = (New-Object IO.StreamReader($stream)).ReadLine()
        return [int]($line.Split(' ')[1])
    } finally { $tcp.Close() }
}
function Get-JiraGets { $g = Invoke-RestMethod "$jiraBase/__gets"; return ,@($g | ForEach-Object { $_ }) }
function Get-RequestText($N) {
    $req = [IO.File]::ReadAllText((Join-Path $requests "req-$N.json"), [Text.Encoding]::UTF8) | ConvertFrom-Json
    return @{ Body = $req; Text = (@($req.messages[0].content) | Where-Object { $_.type -eq 'text' }).text }
}
try {
    for ($i = 0; $i -lt 80; $i++) { try { $html = $http.GetStringAsync("$base/").GetAwaiter().GetResult(); break } catch { Start-Sleep -Milliseconds 250 } }
    $script:Key = [regex]::Match($html, "OUTIL_PO_KEY = '([0-9a-f]{32})'").Groups[1].Value
    Assert-True 'page servie avec une clé de session' ($script:Key.Length -eq 32 -and $html.Contains('Découpage INVEST'))
    # Politique de sécurité du contenu : empreintes des scripts en ligne de la page servie (clé de session comprise)
    $page = $http.GetAsync("$base/").GetAwaiter().GetResult()
    $cspHeader = (@($page.Headers.GetValues('Content-Security-Policy')) -join '')
    $sha = [Security.Cryptography.SHA256]::Create()
    $inline = @([regex]::Matches($html, '<script>([\s\S]*?)</script>') | ForEach-Object { "'sha256-" + [Convert]::ToBase64String($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($_.Groups[1].Value))) + "'" })
    Assert-True 'CSP : page servie avec la politique stricte et les empreintes de ses scripts en ligne' ($inline.Count -ge 2 -and @($inline | Where-Object { -not $cspHeader.Contains($_) }).Count -eq 0 -and $cspHeader -match "default-src 'self'" -and $cspHeader -match "frame-ancestors 'none'" -and $cspHeader -notmatch 'unsafe-eval' -and (@($page.Headers.GetValues('Referrer-Policy')) -join '') -eq 'no-referrer') $cspHeader
    Assert-True 'moteur et tests non exposés' ((Call GET '/moteur/Moteur.ps1' -NoKey).Status -eq 404 -and (Call GET '/moteur/PdfTextExtractor.cs' -NoKey).Status -eq 404 -and (Call GET '/tests/ui/po.test.js' -NoKey).Status -eq 404)
    $lib = $http.GetAsync("$base/lib/xlsx.full.min.js").GetAwaiter().GetResult()
    $etag = $lib.Headers.ETag
    $again = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "$base/lib/xlsx.full.min.js")
    if ($etag) { [void]$again.Headers.TryAddWithoutValidation('If-None-Match', $etag.Tag) }
    $cached = $http.SendAsync($again).GetAwaiter().GetResult()
    Assert-True 'fichiers statiques revalidés (ETag, 304)' ([int]$lib.StatusCode -eq 200 -and $etag -and [int]$cached.StatusCode -eq 304) ("-> $([int]$lib.StatusCode) $etag $([int]$cached.StatusCode)")
    $old = Call GET '/outil-PO.html' -NoKey
    Assert-True 'ancienne adresse outil-PO.html : même page' ($old.Status -eq 200 -and $old.Text.Contains('<title>Prism</title>'))
    Assert-True 'API refusée sans clé' ((Call GET '/api/health' -NoKey).Status -eq 403)
    Assert-True 'santé' ((Call GET '/api/health').Data.ok)

    # --- Session Jira
    $s = (Call GET '/api/jira/session').Data
    Assert-True 'pas de session au démarrage' (-not $s.authenticated -and -not $s.hasSavedToken)
    Assert-True 'relais refusé sans session (401)' ((Call GET '/jira/rest/api/3/myself').Status -eq 401)
    Assert-True 'écriture WSJF refusée sans session (401)' ((Call POST '/api/jira/wsjf' @{ updates = @(@{ key = 'PAY-11'; fields = @{ customfield_10050 = 8 } }) }).Status -eq 401)
    Assert-True 'sprint : déplacement refusé sans session (401)' ((Call POST '/api/jira/sprint' @{ sprintId = 13; add = @('PAY-11') }).Status -eq 401)
    $r = Call POST '/api/jira/login' @{ url = 'https://evil.example.com'; email = 'po@x.fr'; token = 'bon-token'; remember = $true }
    Assert-True 'adresse non Atlassian refusée' ($r.Status -eq 401 -and $r.Data.error -match 'atlassian')
    # Connexion vérifiée dans le pool : le serveur répond pendant que Jira met 3 s à répondre
    function Start-Login([string]$Email) {
        $m = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "$base/api/jira/login")
        [void]$m.Headers.TryAddWithoutValidation('X-Outil-Key', $script:Key)
        $m.Content = New-Object System.Net.Http.StringContent((@{ url = $jiraBase; email = $Email; token = 'bon-token'; remember = $false } | ConvertTo-Json -Compress), [Text.Encoding]::UTF8, 'application/json')
        return $http.SendAsync($m)
    }
    $pending = Start-Login 'lent@x.fr'
    Start-Sleep -Milliseconds 300
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $health = Call GET '/api/health'; $pageAgain = $http.GetAsync("$base/js/version.js").GetAwaiter().GetResult()
    $watch.Stop()
    Assert-True 'connexion Jira : le serveur reste disponible pendant la vérification' ($health.Data.ok -and [int]$pageAgain.StatusCode -eq 200 -and $watch.ElapsedMilliseconds -lt 1500 -and -not $pending.IsCompleted) "$($watch.ElapsedMilliseconds) ms"
    $done = $pending.GetAwaiter().GetResult(); $doneText = $done.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    Assert-True 'connexion Jira lente : session ouverte au retour' ([int]$done.StatusCode -eq 200 -and ($doneText | ConvertFrom-Json).ok -and (Call GET '/api/jira/session').Data.email -eq 'lent@x.fr') $doneText
    $pending = Start-Login 'lent@x.fr'
    Start-Sleep -Milliseconds 300
    [void](Call POST '/api/jira/logout' @{ forget = $false })
    $done = $pending.GetAwaiter().GetResult()
    Assert-True 'connexion Jira : une déconnexion pendant la vérification l''emporte' ([int]$done.StatusCode -eq 409 -and -not (Call GET '/api/jira/session').Data.authenticated) "$([int]$done.StatusCode)"
    $r = Call POST '/api/jira/login' @{ url = $jiraBase; email = 'po@x.fr'; token = 'mauvais'; remember = $true }
    Assert-True 'mauvais token refusé' ($r.Status -eq 401 -and -not $r.Data.ok) "$($r.Text)"
    $r = Call POST '/api/jira/login' @{ url = $jiraBase; email = 'po@x.fr'; token = 'bon-token'; remember = $true }
    Assert-True 'connexion Jira' ($r.Data.ok -and $r.Data.name -eq 'Jérémy Test') "$($r.Text)"
    Assert-True 'token mémorisé chiffré (DPAPI)' ((Test-Path $creds) -and -not ([IO.File]::ReadAllText($creds).Contains('bon-token')))
    $s = (Call GET '/api/jira/session').Data
    Assert-True 'session active' ($s.authenticated -and $s.hasSavedToken -and $s.email -eq 'po@x.fr')

    # --- Relais en lecture seule
    $r = Call GET '/jira/rest/api/3/myself'
    Assert-True 'relais GET avec la session serveur' ($r.Status -eq 200 -and $r.Data.displayName -eq 'Jérémy Test') ("-> $($r.Status) $($r.Text)")
    Assert-True 'relais : écriture refusée (405)' ((Call PUT '/jira/rest/api/3/issue/PAY-10' @{ fields = @{} }).Status -eq 405 -and (Call POST '/jira/rest/api/3/issue' @{}).Status -eq 405)
    # Historique des statuts (cycle time) : statuts et changelog lus par le relais, en GET
    $r = Call GET '/jira/rest/api/3/status'
    Assert-True 'relais GET : statuts et catégories (historique)' ($r.Status -eq 200 -and $r.Data[1].statusCategory.key -eq 'indeterminate') ("-> $($r.Status) $($r.Text)")
    $r = Call GET '/jira/rest/api/3/issue/PAY-10/changelog?startAt=0&maxResults=100'
    Assert-True 'relais GET : changelog d''un ticket' ($r.Status -eq 200 -and $r.Data.values[0].items[0].toString -eq 'En cours') ("-> $($r.Status) $($r.Text)")
    Assert-True 'relais : chemin hors API refusé' ((Call GET '/jira/secure/Dashboard.jspa').Status -eq 400)
    # Adresse ambiguë (segments . et .., séparateurs encodés, barre oblique inverse) : refusée sans aucun appel à Jira
    $g0 = (Get-JiraGets).Count
    $ambiguous = @('/jira/rest/api/3/../2/myself', '/jira/rest/api/3/%2e%2e/2/myself', '/jira/rest/api/3/%2E%2E/%2E%2E/wiki/x', '/jira/rest/api/3/./myself',
                   '/jira/rest/api/3/issue%2f..%2f..%2f2%2fmyself', '/jira/rest/api/3/issue\..\..\2\myself', '/jira/rest/api/3/%5c..%5cmyself', '/jira/rest/api/3/%252e%252e/2/myself')
    $codes = $ambiguous | ForEach-Object { RawGet $_ }
    Assert-True 'relais : adresse ambiguë refusée (400), aucun appel à Jira' (@($codes | Where-Object { $_ -ne 400 }).Count -eq 0 -and (Get-JiraGets).Count -eq $g0) "$codes / $((Get-JiraGets).Count - $g0) appel(s)"
    $r = Call GET '/jira/rest/api/3/search/jql?jql=project%20%3D%20%22PAY%22%20AND%20summary~%22C%2B%2B%20%C3%A9t%C3%A9%22&maxResults=5'
    $last = (Get-JiraGets)[-1]
    Assert-True 'relais : JQL avec caractères spéciaux transmise à l''identique' ($r.Status -eq 200 -and $last.p -eq '/rest/api/3/search/jql' -and $last.jql -eq 'project = "PAY" AND summary~"C++ été"') "$($last | ConvertTo-Json -Compress)"

    # --- Écriture des notes WSJF : seule écriture autorisée vers Jira
    $r = Call POST '/api/jira/wsjf' @{ updates = @(@{ key = 'PAY-11'; fields = @{ customfield_10050 = 8; customfield_10060 = 4.3 } }, @{ key = 'PAY-12'; fields = @{ customfield_10050 = 5 } }) }
    $w = Invoke-RestMethod "$jiraBase/__written"
    Assert-True 'WSJF : notes écrites dans les tickets Jira' ($r.Data.ok -and @($r.Data.results | Where-Object { $_.ok }).Count -eq 2 -and $w.'PAY-11'.fields.customfield_10060 -eq 4.3 -and $w.'PAY-11'.fields.customfield_10050 -eq 8 -and $w.'PAY-12'.fields.customfield_10050 -eq 5) "$($r.Text) $($w | ConvertTo-Json -Compress -Depth 5)"
    $r = Call POST '/api/jira/wsjf' @{ updates = @(@{ key = 'PAY-99'; fields = @{ customfield_10050 = 3 } }) }
    Assert-True 'WSJF : refus de Jira rapporté pour le ticket' ($r.Data.ok -and -not $r.Data.results[0].ok -and $r.Data.results[0].error -match 'écran') "$($r.Text)"
    $bad = @(@{ key = 'PAY-11/../../x'; fields = @{ customfield_10050 = 1 } }, @{ key = 'PAY-13'; fields = @{ summary = 'piraté' } },
             @{ key = 'PAY-13'; fields = @{ customfield_10050 = 'texte' } }, @{ key = 'PAY-13'; fields = @{} })
    $codes = $bad | ForEach-Object { (Call POST '/api/jira/wsjf' @{ updates = @($_) }).Status }
    $w = Invoke-RestMethod "$jiraBase/__written"
    Assert-True 'WSJF : clé, champ ou valeur non conformes refusés (400), rien écrit' (@($codes | Where-Object { $_ -ne 400 }).Count -eq 0 -and -not $w.'PAY-13') "$codes"

    # --- Sprint planning : tickets placés dans un sprint ou renvoyés dans le backlog (deuxième et dernière écriture autorisée)
    function Get-JiraCalls { $c = Invoke-RestMethod "$jiraBase/__calls"; return ,@($c | ForEach-Object { $_ }) }
    $n0 = (Get-JiraCalls).Count
    Assert-True 'sprint : déplacement refusé sans clé de session (403)' ((Call POST '/api/jira/sprint' @{ sprintId = 13; add = @('PAY-11') } -NoKey).Status -eq 403)
    $r = Call POST '/api/jira/sprint' @{ sprintId = 13; add = @('PAY-11', 'PAY-12'); remove = @('PAY-14') }
    $new = @((Get-JiraCalls) | Select-Object -Skip $n0)
    Assert-True 'sprint : tickets ajoutés au sprint et renvoyés dans le backlog, résultat ticket par ticket' ($r.Data.ok -and @($r.Data.results | Where-Object { $_.ok }).Count -eq 3 -and (@($r.Data.results | ForEach-Object { $_.key }) -join ',') -eq 'PAY-11,PAY-12,PAY-14') "$($r.Text)"
    Assert-True 'sprint : seuls les deux appels Agile permis, avec les bonnes clés' ($new.Count -eq 2 -and $new[0].m -eq 'POST' -and $new[0].p -eq '/rest/agile/1.0/sprint/13/issue' -and $new[0].body -eq '{"issues":["PAY-11","PAY-12"]}' -and $new[1].m -eq 'POST' -and $new[1].p -eq '/rest/agile/1.0/backlog/issue' -and $new[1].body -eq '{"issues":["PAY-14"]}') "$($new | ConvertTo-Json -Compress)"
    $n0 = (Get-JiraCalls).Count
    $r = Call POST '/api/jira/sprint' @{ sprintId = 14; add = @('PAY-15') }
    $new = @((Get-JiraCalls) | Select-Object -Skip $n0)
    Assert-True 'sprint : une seule clé envoyée sous forme de liste, rien vers le backlog' ($r.Data.ok -and $new.Count -eq 1 -and $new[0].p -eq '/rest/agile/1.0/sprint/14/issue' -and $new[0].body -eq '{"issues":["PAY-15"]}') "$($r.Text) $($new | ConvertTo-Json -Compress)"
    $r = Call POST '/api/jira/sprint' @{ sprintId = 999; add = @('PAY-11') }
    Assert-True 'sprint : refus de Jira rapporté pour chaque ticket' ($r.Data.ok -and -not $r.Data.results[0].ok -and $r.Data.results[0].key -eq 'PAY-11' -and $r.Data.results[0].error -match 'existe pas') "$($r.Text)"
    $keys60 = @(1..60 | ForEach-Object { "PAY-$_" })
    $n0 = (Get-JiraCalls).Count
    $bad = @(@{ sprintId = '13'; add = @('PAY-11') }, @{ sprintId = 1.5; add = @('PAY-11') }, @{ sprintId = 0; add = @('PAY-11') }, @{ sprintId = -3; add = @('PAY-11') },
             @{ sprintId = '13/../../issue'; add = @('PAY-11') }, @{ add = @('PAY-11') }, @{ sprintId = 13; add = @('PAY-11/../../x') }, @{ sprintId = 13; add = @('pay-11') },
             @{ sprintId = 13; remove = @(12) }, @{ sprintId = 13; add = 'PAY-11' }, @{ sprintId = 13; add = @('PAY-11'); fields = @{ summary = 'piraté' } },
             @{ sprintId = 13; add = @(); remove = @() }, @{ sprintId = 13; add = $keys60 }, @{ sprintId = 13; add = @('PAY-11'); remove = @('PAY-11') }, @{ sprintId = 13; add = @('PAY-11', 'PAY-11') })
    $codes = $bad | ForEach-Object { (Call POST '/api/jira/sprint' $_).Status }
    $raw = CallRaw '/api/jira/sprint' 'pas du JSON'
    Assert-True 'sprint : corps, clé ou sprint non conformes refusés (400), aucun appel à Jira' (@($codes | Where-Object { $_ -ne 400 }).Count -eq 0 -and $raw.Status -eq 400 -and (Get-JiraCalls).Count -eq $n0) "$codes / $($raw.Status) / $((Get-JiraCalls).Count - $n0) appel(s)"
    Assert-True 'relais : déplacement de sprint refusé (405)' ((Call POST '/jira/rest/agile/1.0/sprint/13/issue' @{ issues = @('PAY-11') }).Status -eq 405)

    # --- Reconnexion avec le token mémorisé (token vide)
    [void](Call POST '/api/jira/logout' @{ forget = $false })
    Assert-True 'déconnexion' (-not (Call GET '/api/jira/session').Data.authenticated)
    $r = Call POST '/api/jira/login' @{ url = $jiraBase; email = 'po@x.fr'; token = ''; remember = $true }
    Assert-True 'reconnexion sans ressaisir le token' ($r.Data.ok) "$($r.Text)"

    # --- Découpage INVEST
    $ai = @{ enabled = $true; provider = 'anthropic'; apiKey = 'sk-ant-test'; endpoint = "http://127.0.0.1:$aiPort"; model = '' }
    $r = Call POST '/api/invest/ai-test' @{ ai = $ai }
    Assert-True 'test IA' ($r.Data.ok) "$($r.Text)"
    $doc = @{ name = 'regles.txt'; type = 'text/plain'; data = 'data:text/plain;base64,' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("Règle R12 : le paiement en trois fois n'est proposé qu'au-delà de 100 euros.")) }
    $raw = Call POST '/api/invest/analyze' @{ input = 'PAY-10'; ai = $ai; documents = @($doc) }
    if ($env:OPO_DEBUG) { Write-Host $raw.Text }
    $a = $raw.Data.data
    Assert-True 'analyse : Feature lue dans Jira' ($a.mode -eq 'jira' -and $a.title -eq 'Paiement en trois fois' -and $a.description -match 'trois fois sans frais') "mode=$($a.mode) jiraError=$($a.jiraError)"
    Assert-True 'analyse : pièce jointe Jira extraite' (@($a.attachments | Where-Object { $_.name -eq 'regles-jira.txt' -and $_.status -match 'extrait' }).Count -eq 1)
    Assert-True 'analyse : document importé extrait' (@($a.attachments | Where-Object { $_.name -eq 'regles.txt' -and $_.status -match 'extrait' }).Count -eq 1)
    # Token Jira seulement vers le site Jira : pièce jointe hébergée ailleurs jamais lue, redirection vers un autre hôte suivie sans token
    $gets = Get-JiraGets
    Assert-True 'analyse : pièce jointe hors du site Jira non téléchargée, aucun appel' (@($a.attachments | Where-Object { $_.name -eq 'ailleurs.txt' -and $_.status -match 'hors du site Jira' }).Count -eq 1 -and @($gets | Where-Object { $_.p -eq '/attach/2' }).Count -eq 0) "$($a.attachments | ConvertTo-Json -Compress)"
    Assert-True 'analyse : redirection de pièce jointe suivie sans token' (@($a.attachments | Where-Object { $_.name -eq 'redirigee.txt' -and $_.status -match 'extrait' }).Count -eq 1 -and @($gets | Where-Object { $_.p -eq '/attach/3' -and $_.auth }).Count -ge 1 -and @($gets | Where-Object { $_.p -eq '/attach/4' -and $_.auth }).Count -eq 0 -and @($gets | Where-Object { $_.p -eq '/attach/4' -and $_.h -eq 'localhost' }).Count -ge 1) "$($gets | Where-Object { $_.p -like '/attach/*' } | ConvertTo-Json -Compress)"
    Assert-True 'analyse IA : 2 US au format du template' ($a.aiUsed -and @($a.stories).Count -eq 2) "aiError=$($a.aiError)"
    $r1 = Get-RequestText 2
    Assert-True 'contexte IA : Feature + pièce jointe + document' ($r1.Text -match 'Règle R7' -and $r1.Text -match 'Règle R12' -and $r1.Text -match 'trois fois sans frais')
    $u1 = $a.stories[0]; $u2 = $a.stories[1]
    if ($env:OPO_DUMP) { [IO.File]::WriteAllText((Join-Path $env:OPO_DUMP 'analyze.ndjson'), $raw.Text, (New-Object Text.UTF8Encoding($false))) }
    $desc = "Le salarié doit pouvoir saisir une demande de congés en indiquant la date de début et la date de fin."
    $l1 = (Call POST '/api/invest/analyze' @{ input = $desc; ai = @{ enabled = $false }; documents = @() }).Data.data
    $l2 = (Call POST '/api/invest/analyze' @{ input = $desc; ai = @{ enabled = $false }; documents = @(); rejectedStories = @(@{ title = [string]$l1.stories[0].title; story = [string]$l1.stories[0].story; reason = 'big' }) }).Data.data
    Assert-True 'relance : US déjà rejetée par le PO non reproposée' ($l2.previouslyRejected -eq 1 -and @($l2.stories).Count -eq (@($l1.stories).Count - 1)) "dropped=$($l2.previouslyRejected)"
    $r = (Call POST '/api/invest/regenerate' @{ analysisId = $a.analysisId; story = $u1; otherStories = @($u2.story); replacement = $true; rejectReason = 'covered'; rejectedStories = @(); ai = @{ enabled = $false } }).Data
    Assert-True 'remplaçante sans IA : moteur local, jamais une US déjà présente' (($r.ok -and $r.story.title -ne $u1.title -and $r.story.title -ne $u2.title) -or (-not $r.ok -and $r.error -match 'pas d.autre US')) "error=$($r.error)"
    $r = (Call POST '/api/invest/regenerate' @{ analysisId = $a.analysisId; story = $u1; otherStories = @($u2.story); instruction = 'Ajoute le cas du refus bancaire'; ai = $ai }).Data
    if ($env:OPO_DUMP) { [IO.File]::WriteAllText((Join-Path $env:OPO_DUMP 'regenerate.json'), ($r | ConvertTo-Json -Depth 30 -Compress), (New-Object Text.UTF8Encoding($false))) }
    Assert-True 'régénération' ($r.ok -and $r.story.title -and @($r.story.scenarios).Count -ge 1) "error=$($r.error)"
    $ai.model = 'mock-split3'
    $r = (Call POST '/api/invest/regenerate' @{ analysisId = $a.analysisId; story = $u1; otherStories = @(); instruction = ''; splitCount = 3; ai = $ai }).Data
    if ($env:OPO_DUMP) { [IO.File]::WriteAllText((Join-Path $env:OPO_DUMP 'split.json'), ($r | ConvertTo-Json -Depth 30 -Compress), (New-Object Text.UTF8Encoding($false))) }
    Assert-True 'découpage en 3 US' ($r.ok -and @($r.stories).Count -eq 3) "error=$($r.error)"
    $l = (Call POST '/api/invest/analyze' @{ input = "Le salarié doit pouvoir saisir une demande de congés en indiquant la date de début et la date de fin."; ai = @{ enabled = $false }; documents = @() }).Data.data
    Assert-True 'moteur local (sans IA, description libre)' (@($l.stories).Count -ge 1 -and $l.stories[0].title) "aiError=$($l.aiError)"

    # --- Synchronisation entre postes : dossier choisi, fichier écrit tel quel, écriture conditionnelle
    $c = (Call GET '/api/sync/config').Data
    $folder = Join-Path $oneDrive 'Prism'
    Assert-True 'synchro : désactivée au départ, OneDrive proposé, nom du poste' (-not $c.folder -and $c.suggested -eq $folder -and $c.computer -eq $env:COMPUTERNAME) "$($c | ConvertTo-Json -Compress)"
    Assert-True 'synchro : refusée sans clé' ((Call GET '/api/sync/meta' -NoKey).Status -eq 403)
    Assert-True 'synchro : non activée (400)' ((Call GET '/api/sync/meta').Status -eq 400)
    $r = Call POST '/api/sync/config' @{ folder = 'relatif\Prism' }
    Assert-True 'synchro : chemin relatif refusé' ($r.Status -eq 400 -and $r.Data.error -match 'chemin complet') "$($r.Text)"
    Assert-True 'synchro : dossier de Prism refusé' ((Call POST '/api/sync/config' @{ folder = (Join-Path $repo 'js') }).Status -eq 400)
    $r = Call POST '/api/sync/config' @{ folder = $c.suggested }
    Assert-True 'synchro : dossier OneDrive créé et mémorisé' ($r.Data.ok -and $r.Data.folder -eq $folder -and (Test-Path -LiteralPath $folder) -and ([IO.File]::ReadAllText($syncCfg) | ConvertFrom-Json).folder -eq $folder) "$($r.Text)"
    $m = (Call GET '/api/sync/meta').Data
    Assert-True 'synchro : pas encore de fichier' ($m.ok -and -not $m.exists)
    Assert-True 'synchro : lecture sans fichier (404)' ((Call GET '/api/sync/state').Status -eq 404)
    $t1 = '{"app":"outil-po","kind":"synchro","version":2,"rev":"rev-e2e-1","parentRev":null,"device":{"id":"a","name":"Poste é"},"savedAt":"2026-10-22T08:00:00.000Z","exported":"2026-10-22T08:00:00.000Z","state":{"version":2,"discovery":[{"title":"Fiche « été »","notes":"' + ('x' * 3MB) + '"}]}}'
    $r = CallRaw '/api/sync/state' $t1 ''
    $syncFile = Join-Path $folder 'prism-synchro.json'
    Assert-True 'synchro : écriture d''un gros fichier (3 Mo, accents)' ($r.Data.ok -and [IO.File]::ReadAllText($syncFile, [Text.Encoding]::UTF8) -eq $t1) "$($r.Status) $($r.Text)"
    $m = (Call GET '/api/sync/meta').Data
    Assert-True 'synchro : en-tête (version, poste)' ($m.exists -and $m.rev -eq 'rev-e2e-1' -and $m.device.name -eq 'Poste é') "$($m | ConvertTo-Json -Compress)"
    $r = Call GET '/api/sync/state'
    Assert-True 'synchro : fichier relu tel quel' ($r.Status -eq 200 -and $r.Text -eq $t1)
    $t2 = $t1.Replace('"rev":"rev-e2e-1","parentRev":null', '"rev":"rev-e2e-2","parentRev":"rev-e2e-1"')
    $r = CallRaw '/api/sync/state' $t2 'rev-autre'
    Assert-True 'synchro : version attendue différente (409), fichier intact' ($r.Status -eq 409 -and $r.Data.conflict -and $r.Data.rev -eq 'rev-e2e-1' -and (Call GET '/api/sync/meta').Data.rev -eq 'rev-e2e-1') "$($r.Status) $($r.Text)"
    $r = CallRaw '/api/sync/state' $t2 'rev-e2e-1'
    Assert-True 'synchro : version attendue, fichier remplacé' ($r.Data.ok -and (Call GET '/api/sync/meta').Data.rev -eq 'rev-e2e-2')
    Assert-True 'synchro : contenu non conforme refusé (400)' ((CallRaw '/api/sync/state' '{"app":"outil-po","state":{}}' 'rev-e2e-2').Status -eq 400)
    $r = CallRaw '/api/sync/conflict' $t1
    Assert-True 'synchro : copie dans conflits' ($r.Data.ok -and (Test-Path -LiteralPath (Join-Path (Join-Path $folder 'conflits') $r.Data.name))) "$($r.Text)"
    # Équipes : un fichier par équipe (paramètre team), registre des équipes
    $r = CallRaw '/api/sync/state?team=eq2' $t1 ''
    Assert-True 'synchro équipes : état d''une autre équipe dans son fichier, celui d''origine intact' ($r.Data.ok -and [IO.File]::ReadAllText((Join-Path $folder 'prism-synchro-eq2.json'), [Text.Encoding]::UTF8) -eq $t1 -and (Call GET '/api/sync/meta').Data.rev -eq 'rev-e2e-2') "$($r.Status) $($r.Text)"
    Assert-True 'synchro équipes : en-tête de l''équipe' ((Call GET '/api/sync/meta?team=eq2').Data.rev -eq 'rev-e2e-1')
    Assert-True 'synchro équipes : identifiant invalide refusé (400)' ((Call GET '/api/sync/meta?team=..%5Cx').Status -eq 400)
    $r = Call GET '/api/sync/teams'
    Assert-True 'synchro équipes : pas encore de registre' ($r.Status -eq 200 -and $r.Data.ok -and -not $r.Data.exists) "$($r.Text)"
    $reg = '{"app":"outil-po","kind":"equipes","teams":[{"id":"","name":"Équipe Scrum","at":1},{"id":"eq2","name":"Équipe Kanban","at":2}]}'
    $r = CallRaw '/api/sync/teams' $reg
    Assert-True 'synchro équipes : registre écrit tel quel' ($r.Data.ok -and [IO.File]::ReadAllText((Join-Path $folder 'prism-equipes.json'), [Text.Encoding]::UTF8) -eq $reg) "$($r.Status) $($r.Text)"
    $r = Call GET '/api/sync/teams'
    Assert-True 'synchro équipes : registre relu' ($r.Data.exists -and @($r.Data.teams).Count -eq 2 -and $r.Data.teams[1].name -eq 'Équipe Kanban') "$($r.Text)"
    Assert-True 'synchro équipes : registre non conforme refusé (400)' ((CallRaw '/api/sync/teams' '{"app":"outil-po","kind":"equipes","teams":1}').Status -eq 400)
    $r = Call POST '/api/sync/config' @{ folder = '' }
    Assert-True 'synchro : désactivation' ($r.Data.ok -and -not $r.Data.folder -and (Call GET '/api/sync/meta').Status -eq 400)

    # --- Oubli du token
    [void](Call POST '/api/jira/logout' @{ forget = $true })
    Assert-True 'oublier le token supprime le fichier' (-not (Test-Path $creds) -and -not (Call GET '/api/jira/session').Data.hasSavedToken)

    # --- Token de l'ancien Splitter : repris, jamais modifié, ignoré après « oublier »
    $legacy = $creds + '.legacy'
    $prot = [Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes('bon-token'), $null, 'CurrentUser'))
    [IO.File]::WriteAllText($legacy, (@{ url = $jiraBase; email = 'po@x.fr'; tokenProtected = $prot } | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
    Remove-Item (Join-Path $work 'ignorer-ancien-splitter') -ErrorAction SilentlyContinue
    $s = (Call GET '/api/jira/session').Data
    Assert-True 'token de l''ancien Splitter détecté' ($s.hasSavedToken -and $s.email -eq 'po@x.fr')
    $r = Call POST '/api/jira/login' @{ url = $jiraBase; email = 'po@x.fr'; token = ''; remember = $true }
    Assert-True 'connexion avec le token de l''ancien Splitter' ($r.Data.ok -and (Test-Path $creds)) "$($r.Text)"
    [void](Call POST '/api/jira/logout' @{ forget = $true })
    Assert-True 'oublier : fichier du Splitter intact mais ignoré' ((Test-Path $legacy) -and -not (Call GET '/api/jira/session').Data.hasSavedToken)
    # Arrêt de l'outil (bouton du bandeau) : refusé sans clé de session, accepté avec ; dernier test, puisqu'il ferme le serveur
    Assert-True 'arrêt refusé sans clé, le serveur reste lancé' ((Call POST '/api/quit' @{} -NoKey).Status -eq 403 -and -not $srv.HasExited)
    $q = Call POST '/api/quit' @{}
    Assert-True 'arrêt accepté avec la clé : le serveur se ferme' ($q.Data.ok -and $srv.WaitForExit(8000)) "$($q.Text)"
} finally {
    foreach ($p in $srv, $mockAi, $mockJira) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host ("{0}/{1} réussis" -f ($script:TestCount - $script:TestFailures), $script:TestCount)
if ($script:TestFailures -gt 0) { exit 1 }
