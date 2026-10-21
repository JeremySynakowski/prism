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

function Download-Attachment {
    param(
        $Attachment,
        [string] $BaseUrl,
        $Headers,
        [string] $Folder
    )

    $name = Get-SafeFileName $Attachment.filename
    $target = Join-Path $Folder $name
    $contentUrl = [string] $Attachment.content

    if ($contentUrl -notmatch '^https?://') {
        $contentUrl = ($BaseUrl -replace '/+$','') + '/' + ($contentUrl -replace '^/+','')
    }

    try {
        Invoke-WebRequest -Uri $contentUrl -Headers $Headers -Method Get -OutFile $target -TimeoutSec 90 -UseBasicParsing | Out-Null
        return $target
    } catch {
        return $null
    }
}
