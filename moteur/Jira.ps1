# Jira — Jira Cloud en lecture seule : token mémorisé (DPAPI), adresses, lecture de la Feature, texte ADF, pièces jointes.
# Partie du moteur de découpage INVEST, chargée par Moteur.ps1.

try { Add-Type -AssemblyName System.Security -ErrorAction SilentlyContinue } catch {}

function Get-SavedJiraCredentials {
    if (-not (Test-Path -LiteralPath $script:JiraCredentialPath)) { return $null }
    try {
        $raw = Get-Utf8TextFile $script:JiraCredentialPath | ConvertFrom-Json
        if (-not $raw.url -or -not $raw.email -or -not $raw.tokenProtected) { return $null }
        $protectedBytes = [Convert]::FromBase64String([string]$raw.tokenProtected)
        $tokenBytes = [System.Security.Cryptography.ProtectedData]::Unprotect(
            $protectedBytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser
        )
        $token = [System.Text.Encoding]::UTF8.GetString($tokenBytes)
        if ([string]::IsNullOrWhiteSpace($token)) { return $null }
        return [pscustomobject]@{ url = [string]$raw.url; email = [string]$raw.email; token = $token }
    } catch {
        return $null
    }
}

function Save-SavedJiraCredentials {
    param([string]$Url, [string]$Email, [string]$Token)
    $folder = Split-Path -Parent $script:JiraCredentialPath
    if (-not (Test-Path -LiteralPath $folder)) {
        New-Item -ItemType Directory -Path $folder -Force | Out-Null
    }
    $plainBytes = [System.Text.Encoding]::UTF8.GetBytes($Token)
    $protectedBytes = [System.Security.Cryptography.ProtectedData]::Protect(
        $plainBytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser
    )
    $stored = [ordered]@{
        url = $Url
        email = $Email
        tokenProtected = [Convert]::ToBase64String($protectedBytes)
        protection = 'Windows DPAPI CurrentUser'
    } | ConvertTo-Json -Depth 5
    [IO.File]::WriteAllText($script:JiraCredentialPath, $stored, $Utf8NoBom)
}

function Get-JiraHeaders {
    param([string] $Email, [string] $Token)
    $raw = [Text.Encoding]::UTF8.GetBytes("$Email`:$Token")
    return @{
        Authorization = 'Basic ' + [Convert]::ToBase64String($raw)
        Accept = 'application/json'
        'Content-Type' = 'application/json; charset=utf-8'
    }
}

function Normalize-BaseUrl {
    param([string] $Url)
    $value = ([string] $Url).Trim()
    if ([string]::IsNullOrWhiteSpace($value)) { return '' }
    if ($value -notmatch '^https?://') {
        $value = 'https://' + $value
    }

    try {
        $uri = [Uri] $value
        $scheme = $uri.Scheme
        $hostName = $uri.Host
        $port = if ($uri.IsDefaultPort) { '' } else { ':' + $uri.Port }
        $path = ($uri.AbsolutePath -replace '/+$','')

        # L'utilisateur peut saisir l'URL du site Jira, mais aussi directement
        # l'URL d'une issue (/browse/TCRE-749, /issues/TCRE-749, etc.).
        # Ne jamais conserver la page Jira dans la base URL de l'API REST.
        if ($path -match '(?i)^(.+?)/(?:browse|issues|secure|plugins)/') {
            $path = $Matches[1]
        } elseif ($path -match '(?i)^(.+?)/(?:browse|issues|secure)$') {
            $path = $Matches[1]
        }

        # Atlassian Cloud : les chemins de l'interface web ne font pas partie
        # de la base REST.
        if ($hostName -match '(?i)\.atlassian\.net$') {
            $path = ''
        }

        return (("${scheme}://${hostName}${port}${path}") -replace '/+$','')
    } catch {
        return (($value -replace '/+$','') -replace '(?i)/(?:browse|issues|secure)/[^/?#]+/?$','')
    }
}

function Get-JiraApiBaseCandidates {
    param([string] $BaseUrl)
    $result = New-Object System.Collections.Generic.List[string]
    $base = ([string]$BaseUrl) -replace '/+$',''
    if (-not [string]::IsNullOrWhiteSpace($base)) { [void]$result.Add($base) }
    try {
        $u = [Uri]$base
        # Jira Server/Data Center is often published below a context path such as /jira.
        if ($u.AbsolutePath -eq '/' -or [string]::IsNullOrWhiteSpace(($u.AbsolutePath -replace '^/+', ''))) {
            [void]$result.Add(($base + '/jira') -replace '/+$','')
        }
    } catch {}
    return @($result | Select-Object -Unique)
}

function Invoke-JiraJson {
    param(
        [string] $Uri,
        [hashtable] $Headers
    )

    $request = [System.Net.HttpWebRequest]::Create($Uri)
    $request.Method = 'GET'
    $request.Accept = 'application/json'
    $request.UserAgent = 'JiraInvestSplitter/3.5'
    $request.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate

    foreach ($name in $Headers.Keys) {
        if ($name -eq 'Authorization') {
            $request.Headers['Authorization'] = [string] $Headers[$name]
        }
    }

    try {
        $response = $request.GetResponse()
        try {
            $stream = $response.GetResponseStream()
            $memory = New-Object System.IO.MemoryStream
            try {
                $stream.CopyTo($memory)
                $bytes = $memory.ToArray()
            } finally {
                $memory.Dispose()
                $stream.Dispose()
            }
        } finally {
            $response.Close()
        }

        if ($bytes.Length -eq 0) { return $null }

        # Jira peut omettre le charset dans Content-Type. On décode donc
        # explicitement le JSON REST en UTF-8 au lieu de laisser Windows
        # PowerShell 5.1 choisir la page de code système.
        $text = [System.Text.Encoding]::UTF8.GetString($bytes)
        if ($text.Length -gt 0 -and [int][char]$text[0] -eq 0xFEFF) {
            $text = $text.Substring(1)
        }
        $text = Repair-Utf8Mojibake $text
        if ([string]::IsNullOrWhiteSpace($text)) { return $null }
        return $text | ConvertFrom-Json
    } catch [System.Net.WebException] {
        $detail = $_.Exception.Message
        $webResponse = $_.Exception.Response
        if ($webResponse) {
            try {
                $stream = $webResponse.GetResponseStream()
                $memory = New-Object System.IO.MemoryStream
                try {
                    $stream.CopyTo($memory)
                    $bytes = $memory.ToArray()
                } finally {
                    $memory.Dispose()
                    $stream.Dispose()
                }
                if ($bytes.Length -gt 0) {
                    $raw = [System.Text.Encoding]::UTF8.GetString($bytes)
                    if (-not [string]::IsNullOrWhiteSpace($raw)) {
                        $detail = "$detail - $raw"
                    }
                }
            } catch {}
        }
        throw $detail
    }
}

function Get-JiraIssue {
    param(
        [string] $BaseUrl,
        [string] $Key,
        [hashtable] $Headers
    )

    $errors = New-Object System.Collections.Generic.List[string]
    $encodedKey = [Uri]::EscapeDataString($Key)
    $candidates = Get-JiraApiBaseCandidates $BaseUrl

    # On évite de dépendre d'un seul format de réponse/endpoint Jira.
    # Certaines installations Server/Data Center, proxys ou passerelles REST
    # acceptent l'endpoint issue sans paramètre fields, ou exposent uniquement v2.
    foreach ($candidate in $candidates) {
        foreach ($api in @('3','2')) {
            try {
                $info = Invoke-JiraJson -Uri "$candidate/rest/api/$api/serverInfo" -Headers $Headers
                if ($null -eq $info) {
                    $errors.Add("Base Jira $candidate v$api : réponse vide de serverInfo.")
                    continue
                }

                $issueUris = @(
                    "$candidate/rest/api/$api/issue/$encodedKey",
                    "$candidate/rest/api/$api/issue/$encodedKey?fields=*all",
                    "$candidate/rest/api/$api/issue/$encodedKey?fields=summary%2Cdescription%2Cattachment%2Cissuetype"
                )

                foreach ($uri in $issueUris) {
                    try {
                        $issue = Invoke-JiraJson -Uri $uri -Headers $Headers
                        if ($null -ne $issue) {
                            # Ne jamais considérer une réponse contenant uniquement l'identifiant
                            # comme une issue complète : certains proxys renvoient une réponse partielle.
                            $candidateIssue = $issue
                            if ($candidateIssue.issue) { $candidateIssue = $candidateIssue.issue }
                            if ($null -ne $candidateIssue.PSObject.Properties['fields']) {
                                return $candidateIssue
                            }
                            $receivedProperties = @($candidateIssue.PSObject.Properties.Name) -join ', '
                            $errors.Add("API Jira $candidate v$api : réponse incomplète pour $Key (propriétés : $receivedProperties ; endpoint : $uri). Tentative d'un autre endpoint.")
                        } else {
                            $errors.Add("API Jira $candidate v$api : réponse vide pour $Key ($uri).")
                        }
                    } catch {
                        $detail = $_.Exception.Message
                        try {
                            if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $detail = $_.ErrorDetails.Message }
                        } catch {}
                        $errors.Add("API Jira $candidate v$api : $detail")
                    }
                }
            } catch {
                $detail = $_.Exception.Message
                try {
                    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $detail = $_.ErrorDetails.Message }
                } catch {}
                $errors.Add("Base Jira $candidate v$api : $detail")
            }
        }
    }

    # Fallback JQL. On teste les deux formes connues selon les versions Jira.
    $jql = [Uri]::EscapeDataString("key = $Key")
    foreach ($candidate in $candidates) {
        foreach ($api in @('3','2')) {
            foreach ($endpoint in @('search','search/jql')) {
                try {
                    $fields = [Uri]::EscapeDataString('summary,description,attachment,issuetype')
                    $uri = if ($endpoint -eq 'search') {
                        "$candidate/rest/api/$api/search?jql=$jql&maxResults=1&fields=$fields"
                    } else {
                        "$candidate/rest/api/$api/search/jql?jql=$jql&maxResults=1&fields=$fields"
                    }
                    $search = Invoke-JiraJson -Uri $uri -Headers $Headers
                    if ($search -and $search.issues -and @($search.issues).Count -gt 0) {
                        $foundIssue = @($search.issues)[0]
                        if ($foundIssue.issue) { $foundIssue = $foundIssue.issue }
                        if ($null -ne $foundIssue.PSObject.Properties['fields']) {
                            return $foundIssue
                        }
                        $receivedProperties = @($foundIssue.PSObject.Properties.Name) -join ', '
                        $errors.Add("Recherche Jira $candidate v$api : issue trouvée pour $Key mais sans objet fields (propriétés : $receivedProperties).")
                    } else {
                        $errors.Add("Recherche Jira $candidate v$api : aucune issue trouvée pour $Key.")
                    }
                } catch {
                    $detail = $_.Exception.Message
                    try {
                        if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $detail = $_.ErrorDetails.Message }
                    } catch {}
                    $errors.Add("Recherche Jira $candidate v$api : $detail")
                }
            }
        }
    }

    throw (($errors | Select-Object -Unique) -join ' | ')
}

function Get-IssueKeyFromInput {
    param([string] $InputValue)
    $value = [string] $InputValue

    if ($value -match '(?i)(?:[?&]selectedIssue=|/browse/|/issues/)([A-Z][A-Z0-9]+-\d+)(?:[/?#&]|$)') {
        return $Matches[1].ToUpperInvariant()
    }

    if ($value -match '(?i)\b([A-Z][A-Z0-9]+-\d+)\b') {
        return $Matches[1].ToUpperInvariant()
    }

    return $null
}

function Strip-Html {
    param([string] $Value)
    if ($null -eq $Value) { return '' }

    $text = [string] $Value
    $text = $text -replace '(?i)<br\s*/?>', "`n"
    $text = $text -replace '(?i)</(p|div|li|h[1-6]|tr)>', "`n"
    $text = [regex]::Replace($text, '<[^>]+>', ' ')
    $text = [System.Net.WebUtility]::HtmlDecode($text)
    $text = $text -replace '[ \t]+', ' '
    $text = $text -replace "`n[ \t]+", "`n"
    return $text.Trim()
}

function Get-AdfText {
    param($Node)
    if ($null -eq $Node) { return '' }

    $builder = New-Object Text.StringBuilder

    function Walk-AdfNode {
        param($Current)
        if ($null -eq $Current) { return }

        if ($Current.PSObject.Properties.Name -contains 'text' -and $Current.text) {
            [void] $builder.Append([string] $Current.text)
        }

        if ($Current.PSObject.Properties.Name -contains 'content' -and $Current.content) {
            foreach ($child in @($Current.content)) {
                Walk-AdfNode $child
            }
        }

        if ($Current.PSObject.Properties.Name -contains 'type') {
            if ([string] $Current.type -in @('paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote', 'rule', 'mediaSingle', 'tableRow')) {
                [void] $builder.Append("`n")
            }
        }
    }

    Walk-AdfNode $Node
    $result = $builder.ToString()
    $result = $result -replace '[ \t]+', ' '
    $result = $result -replace "(`n\s*){3,}", "`n`n"
    return $result.Trim()
}

function Get-JiraRelayTarget {
    # Relais en lecture seule : l'adresse envoyée à Jira est reconstruite à partir du chemin VÉRIFIÉ,
    # jamais recopiée de l'adresse brute reçue. Renvoie « /rest/…?… » (à ajouter au site de la session),
    # ou $null si le chemin est ambigu (segment . ou .., séparateur encodé, barre oblique inverse)
    # ou hors des deux API autorisées (/rest/api/3/ et /rest/agile/1.0/).
    param([string] $RawUrl)

    $raw = [string] $RawUrl
    if (-not $raw.StartsWith('/jira/')) { return $null }
    $q = $raw.IndexOf('?')
    $rawPath = if ($q -ge 0) { $raw.Substring(0, $q) } else { $raw }
    $rawQuery = if ($q -ge 0) { $raw.Substring($q + 1) } else { '' }
    $ambiguous = '(?i)%2e|%2f|%5c|\\|%00'
    if ($rawPath -match $ambiguous) { return $null }
    $path = [Uri]::UnescapeDataString($rawPath)
    if ($path -match $ambiguous -or $path -match '[\x00-\x1f\x7f]') { return $null }
    $path = $path.Substring(5)   # retire le préfixe « /jira »
    if ($path -cnotmatch '^/rest/(api/3|agile/1\.0)/') { return $null }
    $segments = $path.Substring(1).Split('/')
    foreach ($segment in $segments) { if ($segment -eq '.' -or $segment -eq '..') { return $null } }
    $target = '/' + (($segments | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/')

    # Paramètres (JQL, pagination, champs) : chaque nom et chaque valeur décodés puis réencodés.
    # Le « + » (espace dans un formulaire) est gardé tel quel ; un « + » littéral arrive encodé (%2B) et le reste.
    if ($rawQuery) {
        $pairs = foreach ($pair in $rawQuery.Split('&')) {
            if ($pair -eq '') { continue }
            ($pair.Split([char[]]@('='), 2) | ForEach-Object {
                ($_.Split('+') | ForEach-Object { [Uri]::EscapeDataString([Uri]::UnescapeDataString($_)) }) -join '+'
            }) -join '='
        }
        if (@($pairs).Count) { $target += '?' + (@($pairs) -join '&') }
    }
    return $target
}

function Resolve-AttachmentUrl {
    # Adresse d'une pièce jointe : absolue telle quelle, sinon relative au site Jira.
    param([string] $ContentUrl, [string] $BaseUrl)
    $url = [string] $ContentUrl
    if ($url -notmatch '^[A-Za-z][A-Za-z0-9+.-]*:') { $url = ($BaseUrl -replace '/+$','') + '/' + ($url -replace '^/+','') }
    return $url
}

function Test-AttachmentUrl {
    # Le token Jira ne part que vers le site Jira de la session : même schéma, même hôte, même port,
    # sans identifiants dans l'adresse. Un vrai site est toujours en https (Test-JiraSite du serveur) ;
    # seul le faux Jira des tests est en http.
    param([string] $Url, [string] $SiteUrl)
    try {
        $u = New-Object Uri($Url, [UriKind]::Absolute)
        $s = New-Object Uri($SiteUrl, [UriKind]::Absolute)
    } catch { return $false }
    if ($u.Scheme -notin @('https', 'http') -or $u.Scheme -ne $s.Scheme) { return $false }
    if ($u.UserInfo) { return $false }
    return ($u.Host -ieq $s.Host -and $u.Port -eq $s.Port)
}

function Download-Attachment {
    # Le token n'est envoyé qu'au site Jira (Test-AttachmentUrl), à chaque requête. Les redirections (Jira Cloud
    # renvoie vers son service de fichiers) sont suivies à la main : hors du site Jira, SANS l'en-tête
    # Authorization et en https seulement (Invoke-WebRequest de PowerShell 5.1 garderait le token).
    param(
        $Attachment,
        [string] $BaseUrl,
        $Headers,
        [string] $Folder
    )

    $name = Get-SafeFileName $Attachment.filename
    $target = Join-Path $Folder $name
    $contentUrl = Resolve-AttachmentUrl ([string] $Attachment.content) $BaseUrl
    if (-not (Test-AttachmentUrl $contentUrl $BaseUrl)) { return $null }

    $current = New-Object Uri($contentUrl, [UriKind]::Absolute)
    $siteScheme = (New-Object Uri($BaseUrl, [UriKind]::Absolute)).Scheme
    for ($hop = 0; $hop -le 5; $hop++) {
        $response = $null
        try {
            $request = [System.Net.HttpWebRequest]::Create($current)
            $request.Method = 'GET'
            $request.AllowAutoRedirect = $false
            $request.Timeout = 90000
            $request.ReadWriteTimeout = 90000
            if (Test-AttachmentUrl $current.AbsoluteUri $BaseUrl) { $request.Headers['Authorization'] = [string] $Headers.Authorization }
            try { $response = $request.GetResponse() } catch [System.Net.WebException] { return $null }
            $code = [int] $response.StatusCode
            if ($code -ge 300 -and $code -lt 400) {
                $location = [string] $response.Headers['Location']
                if (-not $location) { return $null }
                $next = New-Object Uri($current, $location)
                # https seulement (un vrai site Jira est en https ; le faux Jira des tests est en http)
                if ($next.Scheme -ne 'https' -and $next.Scheme -ne $siteScheme) { return $null }
                $current = $next
                continue
            }
            if ($code -ne 200) { return $null }
            $stream = $response.GetResponseStream()
            $file = [IO.File]::Create($target)
            try { $stream.CopyTo($file) } finally { $file.Dispose() }
            return $target
        } catch {
            return $null
        } finally {
            if ($response) { $response.Close() }
        }
    }
    return $null
}
