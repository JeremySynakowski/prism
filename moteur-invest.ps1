# =====================================================================
#  Moteur de dÃ©coupage INVEST (issu de Jira INVEST Splitter V3.8)
#  BibliothÃ¨que de fonctions chargÃ©e par serveur-outil-PO.ps1 :
#  lecture de la Feature Jira (GET), extraction documentaire, appel IA
#  (OpenAI, OpenRouter, Anthropic Claude), moteur local de secours,
#  contrÃ´le qualitÃ© et template US de l'Ã©quipe.
#  Ce fichier ne dÃ©marre aucun serveur.
# =====================================================================

$Utf8NoBom = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList @($false)

$Utf8Strict = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList @($false, $true)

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

function Get-Utf8TextFile {
    param([string] $Path)
    $reader = New-Object -TypeName System.IO.StreamReader -ArgumentList @($Path, $Utf8Strict, $true)
    try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Get-Utf8Body {
    param([System.Net.HttpListenerRequest] $Request)
    $reader = New-Object -TypeName System.IO.StreamReader -ArgumentList @($Request.InputStream, $Utf8Strict, $true)
    try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
}

try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction SilentlyContinue
} catch {}

function Send-Json {
    param(
        [System.Net.HttpListenerContext] $Context,
        $Object,
        [int] $Status = 200
    )

    $json = $Object | ConvertTo-Json -Depth 60 -Compress
    $bytes = $Utf8NoBom.GetBytes($json)
    $Context.Response.StatusCode = $Status
    $Context.Response.ContentType = 'application/json; charset=utf-8'
    $Context.Response.Headers['Content-Encoding'] = 'identity'
    $Context.Response.ContentLength64 = $bytes.Length
    $Context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $Context.Response.Close()
}

function Write-ProgressEvent {
    param(
        [System.Net.HttpListenerContext] $Context,
        [int] $Percent,
        [int] $Stage,
        [string] $Message,
        [string] $Type = 'progress',
        $Data = $null,
        [string] $Title = ''
    )
    $event = [ordered]@{ type = $Type; percent = $Percent; stage = $Stage; message = $Message }
    if ($null -ne $Data) { $event.data = $Data }
    if (-not [string]::IsNullOrWhiteSpace($Title)) { $event.title = $Title }
    $line = ($event | ConvertTo-Json -Depth 60 -Compress) + "`n"
    $bytes = $Utf8NoBom.GetBytes($line)
    $Context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $Context.Response.OutputStream.Flush()
}

function Read-Body {
    param([System.Net.HttpListenerRequest] $Request)
    return Get-Utf8Body $Request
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

$script:Cp1252HighBytes = @{}

$cp1252High = @(0x20AC, 0, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017D, 0,
                0, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0, 0x017E, 0x0178)

for ($i = 0; $i -lt $cp1252High.Count; $i++) {
    if ($cp1252High[$i]) { $script:Cp1252HighBytes[[int]$cp1252High[$i]] = [byte](0x80 + $i) }
}

$script:MojibakePattern = '[Â-ô][\u0080-¿' + (($script:Cp1252HighBytes.Keys | ForEach-Object { '\u{0:X4}' -f $_ }) -join '') + ']{1,3}'

function Repair-Utf8Mojibake {
    param([string] $Text)
    if ([string]::IsNullOrEmpty($Text) -or $Text -notmatch '[Â-ô]') { return $Text }

    # Répare chaque séquence d'un UTF-8 décodé à tort en Windows-1252/Latin-1
    # (Ã©, Ã‰, Â«, â€™…) sans toucher au reste du texte : un texte mêlant
    # séquences abîmées et accents corrects garde ses accents corrects.
    return [regex]::Replace($Text, $script:MojibakePattern, {
        param($Match)
        $value = $Match.Value
        $lead = [int]$value[0]
        $length = if ($lead -le 0xDF) { 2 } elseif ($lead -le 0xEF) { 3 } else { 4 }
        if ($value.Length -lt $length) { return $value }

        $bytes = New-Object byte[] $length
        for ($k = 0; $k -lt $length; $k++) {
            $code = [int]$value[$k]
            if ($code -le 0xFF) { $bytes[$k] = [byte]$code }
            elseif ($script:Cp1252HighBytes.ContainsKey($code)) { $bytes[$k] = $script:Cp1252HighBytes[$code] }
            else { return $value }
        }

        # Décodage strict : une séquence qui n'est pas de l'UTF-8 valide est un
        # texte légitime (ex. « é » suivi d'un symbole) et reste inchangée.
        try { return $Utf8Strict.GetString($bytes) + $value.Substring($length) } catch { return $value }
    })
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

function Get-SafeFileName {
    param([string] $Name)
    return ([IO.Path]::GetFileName([string] $Name) -replace '[^a-zA-Z0-9._-]', '_')
}

function Decode-PdfString {
    param([string] $Value)
    $text = $Value
    $text = $text -replace '\\([\\()])', '$1'
    $text = $text -replace '\\n', "`n"
    $text = $text -replace '\\r', "`r"
    $text = $text -replace '\\t', "`t"
    return $text
}

$script:PdfExtractorReady = $null

function Initialize-PdfExtractor {
    if ($null -ne $script:PdfExtractorReady) { return $script:PdfExtractorReady }
    try {
        if (-not ('JisPdfText' -as [type])) {
            $source = Get-Utf8TextFile (Join-Path $Root 'PdfTextExtractor.cs')
            Add-Type -TypeDefinition $source -Language CSharp -ErrorAction Stop
        }
        $script:PdfExtractorReady = $true
    } catch {
        # Fichier absent ou poste verrouillé (mode de langage restreint, compilateur
        # bloqué) : méthode de secours. Si un autre runspace vient de compiler le
        # type en parallèle, il est utilisable.
        $script:PdfExtractorReady = [bool]('JisPdfText' -as [type])
    }
    return $script:PdfExtractorReady
}

function Extract-PdfTextBasic {
    param([byte[]] $Bytes)

    try {
        $ascii = [Text.Encoding]::ASCII.GetString($Bytes)
        $parts = New-Object System.Collections.Generic.List[string]

        foreach ($match in [regex]::Matches($ascii, '(?s)BT(.*?)ET')) {
            $block = $match.Groups[1].Value

            foreach ($stringMatch in [regex]::Matches($block, '\((?:\\.|[^\\)])*\)\s*T[Jj]')) {
                $value = $stringMatch.Value -replace '\s*T[Jj]$', ''
                if ($value.StartsWith('(') -and $value.EndsWith(')')) {
                    $value = $value.Substring(1, $value.Length - 2)
                }
                $value = Decode-PdfString $value
                if ($value.Trim()) {
                    [void] $parts.Add($value)
                }
            }
        }

        if ($parts.Count -gt 0) {
            return (($parts -join ' ') -replace '\s+', ' ').Trim()
        }
    } catch {}

    return ''
}

function Extract-PdfText {
    param([string] $Path)

    try {
        $bytes = [IO.File]::ReadAllBytes($Path)
        if (Initialize-PdfExtractor) {
            return [string](('JisPdfText' -as [type])::Extract($bytes))
        }
        return Extract-PdfTextBasic $bytes
    } catch {}

    return ''
}

function Extract-DocxText {
    param([string] $Path)

    $tempPath = Join-Path ([IO.Path]::GetTempPath()) ('jisdocx_' + [Guid]::NewGuid().ToString('N'))

    try {
        [IO.Compression.ZipFile]::ExtractToDirectory($Path, $tempPath)
        $xmlPath = Join-Path $tempPath 'word\document.xml'
        if (-not (Test-Path $xmlPath)) { return '' }

        $xml = [xml] (Get-Utf8TextFile $xmlPath)
        $namespace = New-Object Xml.XmlNamespaceManager($xml.NameTable)
        $namespace.AddNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main')

        $lines = foreach ($paragraph in $xml.SelectNodes('//w:body/w:p', $namespace)) {
            (($paragraph.SelectNodes('.//w:t', $namespace) | ForEach-Object { $_.InnerText }) -join '')
        }

        return (($lines -join "`n") -replace "(`n\s*){3,}", "`n`n").Trim()
    } catch {
        return ''
    } finally {
        if (Test-Path $tempPath) {
            Remove-Item $tempPath -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

function Extract-ZipXmlText {
    param(
        [string] $Path,
        [string[]] $XmlRelativePaths
    )

    $tempPath = Join-Path ([IO.Path]::GetTempPath()) ('jiszip_' + [Guid]::NewGuid().ToString('N'))
    try {
        [IO.Compression.ZipFile]::ExtractToDirectory($Path, $tempPath)
        $lines = New-Object System.Collections.Generic.List[string]
        foreach ($relative in $XmlRelativePaths) {
            $full = Join-Path $tempPath $relative
            if (-not (Test-Path $full)) { continue }
            try {
                $xml = [xml] (Get-Utf8TextFile $full)
                foreach ($node in $xml.SelectNodes('//*[local-name()="t"]')) {
                    if ($node.InnerText) { [void] $lines.Add([string]$node.InnerText) }
                }
            } catch {}
        }
        return (($lines -join ' ') -replace '\s+', ' ').Trim()
    } catch {
        return ''
    } finally {
        if (Test-Path $tempPath) {
            Remove-Item $tempPath -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

function Extract-XlsxText {
    param([string] $Path)
    $tempPath = Join-Path ([IO.Path]::GetTempPath()) ('jisxlsx_' + [Guid]::NewGuid().ToString('N'))
    try {
        [IO.Compression.ZipFile]::ExtractToDirectory($Path, $tempPath)
        $shared = @()
        $sharedPath = Join-Path $tempPath 'xl\sharedStrings.xml'
        if (Test-Path $sharedPath) {
            try {
                $xml = [xml] (Get-Utf8TextFile $sharedPath)
                foreach ($si in $xml.SelectNodes('//*[local-name()="si"]')) {
                    $shared += (($si.SelectNodes('.//*[local-name()="t"]') | ForEach-Object { $_.InnerText }) -join '')
                }
            } catch {}
        }

        $parts = New-Object System.Collections.Generic.List[string]
        $sheetFiles = Get-ChildItem (Join-Path $tempPath 'xl\worksheets') -Filter '*.xml' -File -ErrorAction SilentlyContinue
        foreach ($sheet in $sheetFiles) {
            try {
                $xml = [xml] (Get-Utf8TextFile $sheet.FullName)
                $rows = $xml.SelectNodes('//*[local-name()="sheetData"]/*[local-name()="row"]')
                foreach ($row in $rows) {
                    $cells = New-Object System.Collections.Generic.List[string]
                    foreach ($cell in $row.SelectNodes('./*[local-name()="c"]')) {
                        $type = [string]$cell.t
                        $v = $cell.SelectSingleNode('./*[local-name()="v"]')
                        $value = if ($v) { [string]$v.InnerText } else { '' }
                        if ($type -eq 's' -and $value -match '^\d+$' -and [int]$value -lt $shared.Count) {
                            $value = $shared[[int]$value]
                        }
                        if ($value) { [void]$cells.Add($value) }
                    }
                    if ($cells.Count -gt 0) { [void]$parts.Add(($cells -join ' | ')) }
                }
            } catch {}
        }
        return (($parts -join "`n") -replace '[ \t]+', ' ').Trim()
    } catch {
        return ''
    } finally {
        if (Test-Path $tempPath) {
            Remove-Item $tempPath -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

function Extract-PptxText {
    param([string] $Path)
    $tempPath = Join-Path ([IO.Path]::GetTempPath()) ('jispptx_' + [Guid]::NewGuid().ToString('N'))
    try {
        [IO.Compression.ZipFile]::ExtractToDirectory($Path, $tempPath)
        $parts = New-Object System.Collections.Generic.List[string]
        $slideFiles = Get-ChildItem (Join-Path $tempPath 'ppt\slides') -Filter '*.xml' -File -ErrorAction SilentlyContinue | Sort-Object Name
        foreach ($slide in $slideFiles) {
            try {
                $xml = [xml] (Get-Utf8TextFile $slide.FullName)
                $texts = $xml.SelectNodes('//*[local-name()="t"]') | ForEach-Object { $_.InnerText }
                if ($texts) { [void]$parts.Add(($texts -join ' ')) }
            } catch {}
        }
        return (($parts -join "`n") -replace '\s+', ' ').Trim()
    } catch {
        return ''
    } finally {
        if (Test-Path $tempPath) {
            Remove-Item $tempPath -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

function Extract-RtfText {
    param([string] $Path)
    try {
        $raw = Get-Utf8TextFile $Path
        $raw = $raw -replace '\\par[d]?\s*', "`n"
        $raw = $raw -replace '\\[a-zA-Z]+\d*\s?', ''
        $raw = $raw -replace '[{}]', ''
        return (($raw -replace '\s+', ' ').Trim())
    } catch { return '' }
}

function Extract-AttachmentText {
    param(
        [string] $Path,
        [string] $MimeType,
        [string] $Name
    )

    $extension = [IO.Path]::GetExtension($Name).ToLowerInvariant()

    try {
        if ($extension -in @('.txt', '.md', '.csv', '.json', '.xml', '.html', '.htm', '.log', '.yaml', '.yml', '.sql', '.feature', '.gherkin', '.js', '.ts', '.css')) {
            return Get-Utf8TextFile $Path
        }

        if ($extension -eq '.docx' -or $MimeType -eq 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
            return Extract-DocxText $Path
        }

        if ($extension -eq '.xlsx' -or $MimeType -eq 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
            return Extract-XlsxText $Path
        }

        if ($extension -eq '.pptx' -or $MimeType -eq 'application/vnd.openxmlformats-officedocument.presentationml.presentation') {
            return Extract-PptxText $Path
        }

        if ($extension -eq '.rtf' -or $MimeType -eq 'application/rtf' -or $MimeType -eq 'text/rtf') {
            return Extract-RtfText $Path
        }

        if ($extension -eq '.pdf' -or $MimeType -eq 'application/pdf') {
            return Extract-PdfText $Path
        }
    } catch {}

    return ''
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

function Convert-FileToDataUrl {
    param([string] $Path, [string] $MimeType)
    try {
        $bytes = [IO.File]::ReadAllBytes($Path)
        return "data:$MimeType;base64," + [Convert]::ToBase64String($bytes)
    } catch {
        return $null
    }
}

function Infer-Role {
    param([string] $Text)
    $value = $Text.ToLowerInvariant()

    if ($value -match 'administrateur|admin') { return 'administrateur' }
    if ($value -match 'manager|responsable|superviseur') { return 'responsable' }
    if ($value -match 'client|utilisateur final|usager') { return 'utilisateur' }
    if ($value -match 'agent|opérateur|operateur') { return 'agent' }
    return 'utilisateur'
}

function Clean-Requirement {
    param([string] $Value)
    $text = ($Value -replace '\s+', ' ').Trim()
    $text = ($text -replace '^[ \-•*]+|[ \-•*]+$', '')
    $text = $text -replace '^(?:[0-9]+[.)]|[A-Za-z][.)])\s*', ''
    return ($text -replace '[.;:]+$','').Trim()
}

function Normalize-DocumentText {
    param([string] $Text)

    $value = Repair-Utf8Mojibake ([string]$Text)
    $value = $value -replace "`r", ''
    $value = $value -replace "`f", "`n"
    $rawLines = @($value -split "`n")
    $clean = New-Object System.Collections.Generic.List[string]
    $seenRepeated = @{}

    foreach ($raw in $rawLines) {
        $line = ($raw -replace '[\t ]+', ' ').Trim()
        if ([string]::IsNullOrWhiteSpace($line)) {
            if ($clean.Count -gt 0 -and $clean[$clean.Count - 1] -ne '') { [void]$clean.Add('') }
            continue
        }

        # Artefacts fréquents des PDF/DOCX : numéro de page isolé, URL, en-tête/pied
        # répété et références de page sans contenu métier.
        if ($line -match '^(?:page|p\.)\s*\d+(?:\s*(?:/|sur)\s*\d+)?$') { continue }
        if ($line -match '^\d{1,3}\s*/\s*\d{1,3}$') { continue }
        if ($line -match '^\d{1,4}$' -and $line.Length -le 4) { continue }
        if ($line -match '^(?:confidentiel|document interne|version\s*[:.]?\s*\d|date\s*[:.]?\s*\d{1,2}[/-])$') { continue }

        # Ne conserve pas plusieurs fois exactement le même en-tête court.
        $repeatKey = $line.ToLowerInvariant()
        if ($line.Length -lt 120) {
            if ($seenRepeated.ContainsKey($repeatKey)) {
                $seenRepeated[$repeatKey]++
                if ($seenRepeated[$repeatKey] -ge 2) { continue }
            } else { $seenRepeated[$repeatKey] = 1 }
        }

        [void]$clean.Add($line)
    }

    return (($clean -join "`n") -replace "`n{3,}", "`n`n").Trim()
}

function Test-NonStoryCandidateLine {
    param([string] $Line)
    $value = ([string]$Line).Trim()
    if ([string]::IsNullOrWhiteSpace($value)) { return $true }

    # Les critères d'acceptation, questions métier et libellés documentaires
    # ne doivent jamais devenir directement une User Story.
    if ($value -match '(?i)^(?:crit(?:ère|ere)|criterion|acceptance\s+criteria?)\s*(?:n[°o]?\s*)?\d*\s*[:.)-]') { return $true }
    if ($value -match '(?i)^(?:étant donné que|etant donne que|quand|alors)\b') { return $true }
    if ($value -match '(?i)^(?:étape|etape|exemple|note|remarque|attention|objectif|question)\s*[:.)-]') { return $true }
    if ($value -match '(?i)^\s*(?:\d+(?:\.\d+){0,5}[.)]?\s*)?(?:quels?|quelle|comment|pourquoi|où|ou|qui|quand)\b.*\?\s*$') { return $true }

    # Instructions méta destinées à décrire, contrôler ou générer les
    # critères d'acceptation. Elles ne décrivent jamais une fonctionnalité
    # utilisable par un acteur métier.
    if ($value -match '(?i)^(?:que\s+)?(?:ajouter|ajoutez|ajoutons|définir|definir|définissez|definissez|renseigner|renseignez|compléter|completer|complétez|completez|produire|produisez|générer|generer|générez|generez|décrire|decrire|décrivez|decrivez)\s+(?:tous\s+les\s+)?(?:crit(?:ères|eres)\s+d[\x27\u2019]acceptation|crit(?:ères|eres)\s+acceptation)\b') { return $true }
    if ($value -match '(?i)\bcrit(?:ères|eres)\s+d[\x27\u2019]acceptation\b.*\b(?:implémentation|implementation|correcte?|bénéfice|benefice|attendu|conforme|conformité|conformite)\b') { return $true }
    if ($value -match '(?i)\b(?:déterminant|determinant|permettant|permettant de)\s+si\s+(?:l[\x27\u2019]?implémentation|l[\x27\u2019]?implementation|le\s+résultat|le\s+resultat)\s+(?:est|sera)\s+(?:correct|conforme|attendu)') { return $true }

    # Consignes documentaires générales : elles décrivent le travail de
    # rédaction/analyse attendu et non un comportement du produit.
    if ($value -match '(?i)^(?:ajouter|ajoutez|définir|definir|renseigner|compléter|completer|produire|générer|generer|décrire|decrire|identifier|recenser|préciser|preciser|indiquer|vérifier|verifier|contrôler|controler)\s+(?:tous\s+les\s+|les\s+|des\s+|un\s+|une\s+)?(?:éléments|elements|informations|informations|données|donnees|règles|regles|conditions|cas|points|exigences|besoins|critères|criteres)\b') { return $true }
    if ($value -match '(?i)\b(?:pour\s+vérifier|afin\s+de\s+vérifier|permet(?:tant)?\s+de\s+vérifier)\b.*\b(?:correct|conforme|attendu|implémentation|implementation)\b') { return $true }

    # Une formulation qui commence directement par une action de rédaction
    # suivie d'un objet documentaire est un méta-texte, même si elle ne
    # contient pas le mot « critère ».
    if ($value -match '(?i)^(?:ajouter|ajoutez|définir|definir|renseigner|compléter|completer|produire|générer|generer|décrire|decrire|identifier|recenser|préciser|preciser|indiquer)\s+(?:la|le|les|un|une|des)\s+(?:liste|description|documentation|documentation|section|rubrique|synthèse|synthese|justification|preuve|évidence|evidence|formulation|réponse|reponse)\b') { return $true }
    return $false
}

function Test-FunctionalRequirementCandidate {
    param([string] $Line)
    $value = ([string]$Line).Trim()
    if ([string]::IsNullOrWhiteSpace($value)) { return $false }
    if (Test-DocumentArtifactLine $value) { return $false }
    if (Test-NonStoryCandidateLine $value) { return $false }
    if ($value -match '(?i)^(?:crit(?:ère|ere)|criterion|acceptance\s+criteria?)\b') { return $false }
    if ($value -match '(?i)^(?:la|le|les|un|une|des|du|de la|de l\x27)\s+[^.!?]{2,100}$' -and
        $value -notmatch '(?i)\b(doit|doivent|est|sont|sera|seront|peut|peuvent|permet|permettra|permettent|applique|appliquer|calcul|calcule|calculer|détermine|déterminer|affiche|afficher|saisit|saisir|enregistre|enregistrer|contrôle|contrôler|valide|valider|génère|générer|consulte|consulter|sélectionne|sélectionner|inclut|inclure|exclut|exclure|bénéficie|bénéficier|reste|restent|prend|prendre|intègre|intégrer|utilise|utiliser|produit|produire|déclare|déclarer|choisit|choisir|recherche|rechercher|filtre|filtrer|reçoit|recevoir|envoie|envoyer|transmet|transmettre|notifie|notifier|importe|importer|exporte|exporter|télécharge|télécharger|accepte|accepter|refuse|refuser|annule|annuler|attribue|attribuer|réserve|réserver|paie|payer)\b') {
        return $false
    }
    if ($value -notmatch '(?i)\b(doit|doivent|est|sont|sera|seront|peut|peuvent|permet|permettra|permettent|applique|appliquer|calcul|calcule|calculer|détermine|déterminer|affiche|afficher|saisit|saisir|enregistre|enregistrer|contrôle|contrôler|valide|valider|génère|générer|consulte|consulter|sélectionne|sélectionner|inclut|inclure|exclut|exclure|bénéficie|bénéficier|reste|restent|prend|prendre|intègre|intégrer|utilise|utiliser|produit|produire|déclare|déclarer|choisit|choisir|recherche|rechercher|filtre|filtrer|reçoit|recevoir|envoie|envoyer|transmet|transmettre|notifie|notifier|importe|importer|exporte|exporter|télécharge|télécharger|accepte|accepter|refuse|refuser|annule|annuler|attribue|attribuer|réserve|réserver|paie|payer)\b') {
        return $false
    }
    return $true
}

function Test-DocumentArtifactLine {
    param([string] $Line)
    $value = ([string]$Line).Trim()
    if ([string]::IsNullOrWhiteSpace($value)) { return $true }
    if ($value -match '^(?:page|p\.)\s*\d+(?:\s*(?:/|sur)\s*\d+)?$') { return $true }
    if ($value -match '^\d{1,3}\s*/\s*\d{1,3}$') { return $true }
    if ($value -match '^\d{1,3}[.)]?\s*$') { return $true }
    if ($value -match '^(?:sommaire|table des matières|table des matieres)$') { return $true }
    if ($value -match '^(?:titre|description jira|description|source|référence|reference)\s*:\s*$') { return $true }
    return $false
}

function Get-DocumentAnalysis {
    param(
        [string] $Title,
        [string] $Text,
        [string] $DocumentName
    )

    $normalized = Normalize-DocumentText $Text
    $lines = @($normalized -split "`n")
    $sections = New-Object System.Collections.Generic.List[string]
    $rules = New-Object System.Collections.Generic.List[string]
    $questions = New-Object System.Collections.Generic.List[string]
    $functional = New-Object System.Collections.Generic.List[string]

    foreach ($line in $lines) {
        $clean = $line.Trim()
        if (Test-DocumentArtifactLine $clean) { continue }
        $nonStoryCandidate = Test-NonStoryCandidateLine $clean
        if ($clean -match '^(?:\d+(?:\.\d+){0,5}[.)]?\s+)?[A-ZÀ-ÖØ-Ý][^.!?]{2,100}$' -and $clean.Length -le 120) {
            [void]$sections.Add($clean)
        }
        if (-not $nonStoryCandidate -and $clean -match '(?i)\b(doit|doivent|doit permettre|permet de|permettra de|obligatoire|interdit|autorisé|autorisee|autorisé|règle|regle|condition|seuil|plafond|minimum|maximum|délai|montant|taux|calculer|calcul|éligible|eligible|applicable|appliquer)\b' -and $clean.Length -ge 35) {
            [void]$rules.Add($clean)
        }
        if ($clean -match '\?\s*$') { [void]$questions.Add($clean) }
        if (-not $nonStoryCandidate -and $clean -match '(?i)\b(utilisateur|agent|administrateur|système|application|écran|saisie|consulter|afficher|calculer|contrôler|valider|enregistrer|générer|déterminer|appliquer|permettre)\b' -and $clean.Length -ge 35 -and $clean -notmatch '\?\s*$') {
            [void]$functional.Add($clean)
        }
    }

    $analysis = [ordered]@{
        document = $DocumentName
        normalizedText = $normalized
        sections = @($sections | Select-Object -Unique -First 40)
        businessRules = @($rules | Select-Object -Unique -First 80)
        questions = @($questions | Select-Object -Unique -First 30)
        functionalCandidates = @($functional | Select-Object -Unique -First 80)
    }

    return [pscustomobject]$analysis
}

function Get-RequirementSignalScore {
    param([string] $Requirement)
    $value = Clean-Requirement ([string]$Requirement)
    if ($value.Length -lt 35) { return 0 }
    if (-not (Test-FunctionalRequirementCandidate $value)) { return 0 }
    $score = 0
    if ($value -match '(?i)\b(utilisateur|agent|gestionnaire|administrateur|client|usager|salarié|employé|manager|responsable|opérateur|conseiller|application|système|écran|dossier|demande|commande|compte|formulaire)\b') { $score += 2 }
    if ($value -match '(?i)\b(doit|doivent|permet|permettra|permettent|afin de|pour que|lorsque|si|en cas de)\b') { $score += 2 }
    if ($value -match '(?i)\b(calculer|calcul|déterminer|afficher|consulter|saisir|enregistrer|contrôler|valider|sélectionner|appliquer|exclure|inclure|générer|déclarer|bénéficier|refuser|signaler|notifier|modifier|créer|supprimer|choisir|rechercher|filtrer|envoyer|transmettre|recevoir|importer|exporter|télécharger|accepter|annuler|attribuer|réserver|payer)\b') { $score += 3 }
    if ($value -match '(?i)\b(ne doit pas|ne peut pas|uniquement|sauf|à condition que|supérieur|inférieur|égal|au moins|au maximum|jusqu''à|à compter du|à partir du)\b') { $score += 1 }
    if ($value -match '(?i)\b(voir|cf\.?|exemple|exemples|contexte|objectif du document|à confirmer|todo|à définir)\b') { $score -= 2 }
    if ($value -match '(?i)^(?:la feature|cette feature|ce document|le présent document|dans le cadre de)\b') { $score -= 2 }
    return $score
}

function Extract-Requirements {
    param(
        [string] $Title,
        [string] $Context
    )
    # Normaliser le texte extrait de Jira et des pièces jointes. Les PDF
    # peuvent couper une phrase en plusieurs lignes : rattacher les fragments
    # courts à la ligne précédente sans fusionner les listes à puces.
    $normalized = Normalize-DocumentText $Context
    $lines = @($normalized -split "\`n")
    $paragraphs = New-Object System.Collections.Generic.List[string]
    $buffer = ''
    foreach ($rawLine in $lines) {
        $line = ($rawLine -replace '\s+', ' ').Trim()
        if ([string]::IsNullOrWhiteSpace($line)) {
            if (-not [string]::IsNullOrWhiteSpace($buffer)) {
                [void]$paragraphs.Add($buffer.Trim())
                $buffer = ''
            }
            continue
        }
        $isBullet = $line -match '^(?:[-*•▪◦]|\d+[.)])\s+'
        if ($isBullet) {
            if (-not [string]::IsNullOrWhiteSpace($buffer)) {
                [void]$paragraphs.Add($buffer.Trim())
                $buffer = ''
            }
            [void]$paragraphs.Add($line)
            continue
        }
        $cleanLine = Clean-Requirement $line
        if ($cleanLine.Length -lt 28 -and -not [string]::IsNullOrWhiteSpace($buffer)) {
            $buffer = ($buffer + ' ' + $cleanLine).Trim()
        } else {
            if (-not [string]::IsNullOrWhiteSpace($buffer)) {
                [void]$paragraphs.Add($buffer.Trim())
            }
            $buffer = $cleanLine
        }
    }
    if (-not [string]::IsNullOrWhiteSpace($buffer)) {
        [void]$paragraphs.Add($buffer.Trim())
    }

    # Extraire les unités fonctionnelles de chaque paragraphe, même lorsque
    # plusieurs lignes candidates existent déjà.
    $candidates = New-Object System.Collections.Generic.List[string]
    foreach ($paragraph in $paragraphs) {
        $candidateText = Clean-Requirement $paragraph
        if ($candidateText.Length -ge 35 -and (Test-FunctionalRequirementCandidate $candidateText)) {
            [void]$candidates.Add($candidateText)
        }
        $sentences = [regex]::Split($paragraph, '(?<=[.!?;])\s+(?=[A-ZÀ-ÖØ-Ý0-9])')
        foreach ($sentence in $sentences) {
            $candidate = Clean-Requirement $sentence
            if ($candidate.Length -ge 35 -and (Test-FunctionalRequirementCandidate $candidate)) {
                [void]$candidates.Add($candidate)
            }
        }
    }

    # Dédupliquer les règles et écarter les formulations trop vagues.
    $seen = @{}
    $ranked = New-Object System.Collections.Generic.List[object]
    $ordinal = 0
    foreach ($candidate in $candidates) {
        $candidate = Clean-Requirement $candidate
        $key = $candidate.ToLowerInvariant() -replace '[^a-z0-9àâäéèêëîïôöùûüç ]', ''
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        $score = Get-RequirementSignalScore $candidate
        if ($score -lt 3) { continue }
        if ($candidate -match '(?i)^(?:objectif|contexte|périmètre|perimetre|description|la feature|cette feature)\b') { continue }
        if ($candidate -match '(?i)\b(appliquer correctement|traitement métier correspondant|contexte .* disponible|règle métier décrite)\b') { continue }
        $ranked.Add([pscustomobject]@{ Text = $candidate; Score = $score; Order = $ordinal })
        $ordinal++
    }

    # Prioriser les règles riches en signaux fonctionnels, puis garder l'ordre
    # source à score égal. Une seule règle ne doit pas être répétée en variantes.
    $ordered = @($ranked | Sort-Object @{Expression='Score';Descending=$true}, @{Expression='Order';Descending=$false})
    $result = New-Object System.Collections.Generic.List[string]
    foreach ($item in $ordered) {
        $tooSimilar = $false
        foreach ($existing in $result) {
            $shorter = [Math]::Min($existing.Length, $item.Text.Length)
            if ($shorter -ge 45) {
                $longer = [Math]::Max($existing.Length, $item.Text.Length)
                $overlapRatio = [double]$shorter / [double]$longer
                if ($overlapRatio -ge 0.78 -and
                    ($existing -match [regex]::Escape($item.Text.Substring(0, [Math]::Min(35, $item.Text.Length))) -or
                     $item.Text -match [regex]::Escape($existing.Substring(0, [Math]::Min(35, $existing.Length))))) {
                    $tooSimilar = $true
                    break
                }
            }
        }
        if (-not $tooSimilar) { [void]$result.Add($item.Text) }
        if ($result.Count -ge 12) { break }
    }
    # Ne fabrique jamais une US à partir du seul titre de la Feature.
    return @($result.ToArray())
}

function Get-RolePhrase {
    param([string] $Role)
    $value = ([string] $Role).Trim()
    if ([string]::IsNullOrWhiteSpace($value)) { return "l'utilisateur" }
    switch -Regex ($value.ToLowerInvariant()) {
        '^utilisateur$' { return "l'utilisateur" }
        '^agent$' { return "l'agent" }
        '^administrateur$' { return "l'administrateur" }
        '^responsable$' { return 'le responsable' }
        '^manager$' { return 'le manager' }
        default { return "le $value" }
    }
}

function Get-StoryRole {
    param([string] $Role)
    $value = ([string] $Role).Trim()
    if ([string]::IsNullOrWhiteSpace($value)) { return 'utilisateur' }
    switch -Regex ($value.ToLowerInvariant()) {
        "^l'utilisateur$|^le utilisateur$|^utilisateur$" { return 'utilisateur' }
        "^l'agent$|^le agent$|^agent$" { return 'agent' }
        "^l'administrateur$|^le administrateur$|^administrateur$" { return 'administrateur' }
        '^le responsable$|^responsable$' { return 'responsable' }
        '^le manager$|^manager$' { return 'manager' }
        default { return $value -replace "^(?:le|la|l')\s+", '' }
    }
}

function Clean-StoryAction {
    param([string] $Value)
    $action = Repair-Utf8Mojibake ([string] $Value)
    $action = $action -replace '(?i)\bTitre\s*:\s*', ''
    $action = $action -replace '(?i)\bDescription Jira\s*:\s*', ''
    $action = ($action -replace '\s+', ' ').Trim()
    $action = $action -replace '(?i)^(ainsi|donc|par conséquent|selon|la règle indique que)\s*[,;:]?\s*', ''
    $action = ($action.Trim() -replace '[.;:]+$','').Trim()
    # Une ellipse dans une sortie IA indique presque toujours une troncature.
    $action = $action -replace '[…]+', ''
    $action = ($action -replace '\s+', ' ').Trim()
    return (($action -replace '[.;:]+$','').Trim())
}

function Format-UserStory {
    param([string] $Role, [string] $Action, [string] $Benefit)

    $vowel = '^[aeiouyàâäéèêëîïôöùûüAEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜ]'
    $asRole = if ($Role -match $vowel) { "En tant qu'$Role" } else { "En tant que $Role" }
    $purpose = if ($Benefit -match $vowel) { "afin d'$Benefit" } else { "afin de $Benefit" }
    return "$asRole, je veux $Action, $purpose."
}

function Get-CleanText {
    param($Value)
    return ((Repair-Utf8Mojibake ([string]$Value)) -replace '[ \t]+', ' ').Trim()
}

function Get-CleanList {
    param($Value)
    return @(@($Value) | ForEach-Object { Get-CleanText $_ } | Where-Object { $_ })
}

function Join-WithElision {
    param([string] $Word, [string] $Text)
    $value = ([string]$Text).Trim()
    if (-not $value) { return $Word }
    if ($Word -match 'e$' -and $value -match '^[aeiouyàâäéèêëîïôöùûüAEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜ]') {
        return ($Word -replace 'e$', '') + "'" + $value
    }
    return "$Word $value"
}

function Split-ScenarioStep {
    param([string] $Text)
    $value = Get-CleanText $Text
    $patterns = @(
        @('given', "^(?:Étant|Etant)\s+donn[ée]e?s?\s+qu(?:e\s+|['’]\s*)"),
        @('and', "^Et\s+qu(?:e\s+|['’]\s*)"),
        @('when', "^(?:Lorsqu(?:e\s+|['’]\s*)|Quand\s+)"),
        @('then', '^Alors\s+'),
        @('et', '^Et\s+'),
        @('sub', '^[-•◦*]\s+')
    )
    foreach ($pattern in $patterns) {
        if ($value -match "(?i)$($pattern[1])") {
            return [pscustomobject]@{ Kind = $pattern[0]; Text = $value.Substring($Matches[0].Length).Trim() }
        }
    }
    return [pscustomobject]@{ Kind = ''; Text = $value }
}

function ConvertTo-StoryScenarios {
    param($Scenarios)

    $result = @()
    foreach ($scenario in @($Scenarios)) {
        if ($null -eq $scenario) { continue }
        $title = (Get-CleanText $scenario.title) -replace "(?i)^sc[ée]nario\s*\d*\s*:\s*", ''
        # Un « Étant donné que » qui suit un « Lorsque » ou un « Alors » ouvre un
        # nouveau scénario (plusieurs scénarios regroupés, ancien format).
        $groups = New-Object System.Collections.Generic.List[object]
        $current = @{ given = New-Object System.Collections.Generic.List[string]; when = New-Object System.Collections.Generic.List[string]; then = New-Object System.Collections.Generic.List[string] }
        $groups.Add($current)
        $last = 'given'
        foreach ($bucket in @('given', 'when', 'then')) {
            foreach ($raw in @($scenario.$bucket)) {
                foreach ($line in ([string]$raw -split "\r?\n")) {
                    $step = Split-ScenarioStep $line
                    if (-not $step.Text) { continue }
                    $target = $bucket
                    switch ($step.Kind) {
                        'given' { $target = 'given' }
                        'when' { $target = 'when' }
                        'then' { $target = 'then' }
                        'sub' { $target = 'then' }
                        'and' { if ($bucket -eq 'then') { $target = 'then' } elseif ($last -ne 'then') { $target = $last } }
                        'et' { if ($bucket -eq 'then' -or $last -eq 'then') { $target = 'then' } else { $target = $last } }
                        default { if ($bucket -eq 'given' -and $last -ne 'given') { $target = $last } }
                    }
                    if ($step.Kind -eq 'given' -and ($current.when.Count -gt 0 -or $current.then.Count -gt 0)) {
                        $current = @{ given = New-Object System.Collections.Generic.List[string]; when = New-Object System.Collections.Generic.List[string]; then = New-Object System.Collections.Generic.List[string] }
                        $groups.Add($current)
                    }
                    [void]$current[$target].Add($step.Text)
                    $last = $target
                }
            }
        }
        $index = 0
        foreach ($group in $groups) {
            $index++
            if ($group.given.Count + $group.when.Count + $group.then.Count -eq 0) { continue }
            $groupTitle = ''
            if ($index -eq 1) { $groupTitle = $title }
            $result += ,[pscustomobject]@{
                title = $groupTitle
                given = [string[]]$group.given.ToArray()
                when = [string[]]$group.when.ToArray()
                then = [string[]]$group.then.ToArray()
            }
        }
    }
    return $result
}

function ConvertFrom-GherkinLines {
    param($Lines, [string] $Title)
    return @(ConvertTo-StoryScenarios @([pscustomobject]@{ title = $Title; given = @($Lines); when = @(); then = @() }))
}

function Get-ShortTitle {
    param([string] $Text, [int] $Max = 80)
    $value = ((Get-CleanText $Text) -replace '\s+', ' ').Trim().TrimEnd('.', ';', ':', ',')
    # « je veux que le calcul… » : le « que » grammatical n'a pas sa place dans un titre.
    $value = ($value -replace "(?i)^qu(?:e\s+|['’]\s*)", '').Trim()
    if ($value.Length -gt $Max) {
        $cut = $value.LastIndexOf(' ', $Max)
        if ($cut -lt 20) { $cut = $Max }
        $value = $value.Substring(0, $cut).TrimEnd(',', ';', ':', ' ')
        # Un titre coupé ne se termine pas sur un mot vide (« des », « à »…).
        $value = ($value -replace '(?i)(\s+(de|des|du|la|le|les|à|au|aux|et|ou|en|pour|par|sur|avec|un|une))+$', '').TrimEnd(',', ';', ':', ' ')
    }
    if ($value.Length -gt 0) { $value = $value.Substring(0, 1).ToUpper() + $value.Substring(1) }
    return $value
}

function Format-StoryTemplateText {
    param($Story)

    $lines = New-Object System.Collections.Generic.List[string]
    $addList = { param($Items) foreach ($item in @($Items | Where-Object { $_ })) { [void]$lines.Add("- $item") } }

    [void]$lines.Add("Titre : $($Story.title)")
    [void]$lines.Add('Pourquoi faisons-nous cette US ? / Quel contexte ? / Faits générateurs')
    if ($Story.context) { [void]$lines.Add([string]$Story.context) }
    [void]$lines.Add('Objectif :')
    [void]$lines.Add((Join-WithElision 'En tant que' ([string]$Story.role)))
    [void]$lines.Add(("Je veux " + [string]$Story.want).Trim())
    [void]$lines.Add((Join-WithElision 'Afin de' ([string]$Story.benefit)))
    [void]$lines.Add('Enjeux métier / Valeur Métier')
    if ($Story.businessValue) { [void]$lines.Add([string]$Story.businessValue) }
    [void]$lines.Add('Dépendances'); & $addList $Story.dependencies
    [void]$lines.Add('Risques'); & $addList $Story.risks
    [void]$lines.Add("Critères d'acceptation (point de vue utilisateur)")
    $n = 0
    foreach ($scenario in @($Story.scenarios | Where-Object { $_ })) {
        $n++
        [void]$lines.Add("Scénario $n : $($scenario.title)".Trim())
        $k = 0
        foreach ($step in @($scenario.given | Where-Object { $_ })) {
            $word = 'Et que'; if ($k -eq 0) { $word = 'Étant donné que' }
            [void]$lines.Add('- ' + (Join-WithElision $word $step)); $k++
        }
        $k = 0
        foreach ($step in @($scenario.when | Where-Object { $_ })) {
            $word = 'Et que'; if ($k -eq 0) { $word = 'Lorsque' }
            [void]$lines.Add('- ' + (Join-WithElision $word $step)); $k++
        }
        $k = 0
        foreach ($step in @($scenario.then | Where-Object { $_ })) {
            if ($k -eq 0) { [void]$lines.Add("- Alors $step") } else { [void]$lines.Add("  - $step") }
            $k++
        }
    }
    [void]$lines.Add('Infos techniques'); & $addList $Story.technicalInfo
    [void]$lines.Add('Règles métier'); & $addList $Story.businessRules
    [void]$lines.Add('Liens vers la doc'); & $addList $Story.docLinks
    [void]$lines.Add('Liens vers tableau de bord'); & $addList $Story.dashboardLinks
    return ($lines -join "`n")
}

function Get-StoryBenefit {
    param(
        [string] $Benefit,
        [string] $Action,
        [string] $Title
    )
    $value = Repair-Utf8Mojibake ([string] $Benefit)
    $value = (($value -replace '\s+', ' ').Trim() -replace '[.;:]+$','').Trim()
    $actionValue = Clean-StoryAction ([string]$Action)
    $isFragment = $value -match "(?i)^(la|le|les|une|un|des|du|de la|de l')\s+" -and $value.Length -lt 180
    $overlap = $false
    if ($value.Length -ge 12 -and $actionValue.Length -ge 12) {
        $overlap = $actionValue -match [regex]::Escape($value)
    }
    if (-not [string]::IsNullOrWhiteSpace($value) -and -not $isFragment -and -not $overlap -and
        $value -notmatch '(?i)^(?:appliquer correctement|le résultat attendu|le comportement attendu|faire le nécessaire)\b') {
        $value = $value -replace '(?i)\bde\s+([aeiouyàâäéèêëîïôöùûü])', "d'$1"
        return $value
    }
    # Finalité générique déduite du comportement, sans inventer de seuil,
    # montant ou règle métier absente des sources.
    if ($Action -match '(?i)\b(calculer|calcule|calcul)\b') {
        return 'obtenir un résultat de calcul cohérent avec les données saisies'
    }
    if ($Action -match '(?i)\b(afficher|consulter|visualiser)\b') {
        return 'accéder aux informations utiles à son activité'
    }
    if ($Action -match '(?i)\b(saisir|renseigner|modifier|enregistrer)\b') {
        return 'disposer de données enregistrées et exploitables'
    }
    if ($Action -match '(?i)\b(contrôler|vérifier|valider)\b') {
        return 's''assurer que les données respectent les conditions attendues'
    }
    return 'obtenir un résultat exploitable pour la tâche métier concernée'
}

function New-LocalStory {
    param(
        [int] $Number,
        [string] $Requirement,
        [string] $Title,
        [string] $Source
    )

    $role = Infer-Role ($Requirement + ' ' + $Title)
    $rolePhrase = Get-RolePhrase $role
    $storyRole = Get-StoryRole $role
    $action = Clean-StoryAction $Requirement

    if (-not (Test-FunctionalRequirementCandidate $action)) {
        return $null
    }

    if ($action.Length -gt 320) {
        # Ne tronque jamais au milieu d'une phrase avec une ellipse.
        $sentenceEnd = $action.LastIndexOfAny([char[]]('.;:!?'), 319)
        if ($sentenceEnd -ge 120) {
            $action = $action.Substring(0, $sentenceEnd).Trim()
        }
    }

    $benefit = Get-StoryBenefit '' $action $Title
    if ($Requirement -match "(?i)\bafin (?:de\s+|d['’]\s*)(.+)$") {
        $benefit = Get-StoryBenefit $Matches[1] $action $Title
    } elseif ($Requirement -match '(?i)\bpour\s+(.+)$') {
        $benefit = Get-StoryBenefit $Matches[1] $action $Title
    }

    $id = 'US-' + ('{0:D2}' -f $Number)
    $isSmall = $action.Length -le 220
    $scenarios = @(ConvertFrom-GherkinLines @(Get-GherkinCriteria $Title $action $benefit @() @()) 'Cas nominal')

    return [pscustomobject] @{
        id = $id
        title = Get-ShortTitle $action
        story = Format-UserStory $storyRole $action $benefit
        role = $storyRole
        want = $action
        benefit = $benefit
        context = ''
        businessValue = ''
        dependencies = @()
        risks = @()
        scenarios = $scenarios
        technicalInfo = @()
        businessRules = @(Get-CleanList $Requirement)
        docLinks = @()
        dashboardLinks = @()
        invest = [ordered] @{
            Independent = $true
            Negotiable = $true
            Valuable = $true
            Estimable = $true
            Small = $isSmall
            Testable = $true
        }
        notes = ''
        sourceEvidence = @($Source)
        source = $Source
        quality = 'Générée par le moteur local'
    }
}

function Build-LocalStories {
    param(
        [string] $Title,
        [string] $Description,
        $AttachmentTexts
    )

    $parts = @($Description)

    foreach ($attachment in @($AttachmentTexts)) {
        if ($attachment.text) {
            $parts += "Document [$($attachment.name)] :`n$($attachment.text)"
        }
    }

    $context = $parts -join "`n`n"
    if ($context.Length -gt 35000) {
        $context = $context.Substring(0, 35000)
    }

    $requirements = Extract-Requirements $Title $context
    $stories = @()
    $number = 0

    foreach ($requirement in $requirements) {
        $candidateStory = New-LocalStory $number $requirement $Title 'Moteur local · description et documents'
        if ($null -ne $candidateStory) {
            $number++
            $candidateStory.id = 'US-' + ('{0:D2}' -f $number)
            $stories += $candidateStory
        }
    }

    return @($stories)
}

function Get-ResponseText {
    param($Response)

    if ($Response.output_text) {
        return [string] $Response.output_text
    }

    # OpenRouter / OpenAI-compatible chat-completions
    if ($Response.choices) {
        $chatParts = New-Object System.Collections.Generic.List[string]
        foreach ($choice in @($Response.choices)) {
            if ($choice.message -and $choice.message.content) {
                if ($choice.message.content -is [string]) {
                    [void]$chatParts.Add([string]$choice.message.content)
                } else {
                    foreach ($part in @($choice.message.content)) {
                        if ($part.text) { [void]$chatParts.Add([string]$part.text) }
                    }
                }
            }
        }
        if ($chatParts.Count -gt 0) { return ($chatParts -join "`n") }
    }

    # API Messages d'Anthropic : blocs « text » (les blocs « thinking » sont ignorés).
    if ($Response.type -eq 'message' -and $Response.content) {
        $claudeParts = @($Response.content | Where-Object { $_.type -eq 'text' } | ForEach-Object { [string]$_.text })
        if ($claudeParts.Count -gt 0) { return ($claudeParts -join '') }
    }

    $parts = New-Object System.Collections.Generic.List[string]
    foreach ($output in @($Response.output)) {
        foreach ($content in @($output.content)) {
            if ($content.text) {
                [void] $parts.Add([string] $content.text)
            }
            if ($content.text.value) {
                [void] $parts.Add([string] $content.text.value)
            }
        }
    }

    return ($parts -join "`n")
}

function Convert-LooseJson {
    param([string] $Text)

    $value = ([string] $Text).Trim()
    $value = $value -replace '^```(?:json)?\s*', ''
    $value = $value -replace '\s*```$', ''

    $start = $value.IndexOf('{')
    $end = $value.LastIndexOf('}')
    if ($start -ge 0 -and $end -gt $start) {
        $value = $value.Substring($start, $end - $start + 1)
    } elseif ($start -lt 0 -or $end -le $start) {
        $preview = $value
        if ($preview.Length -gt 180) { $preview = $preview.Substring(0, 180) + '…' }
        throw ("La réponse du fournisseur IA ne contient pas d'objet JSON exploitable. Début de réponse reçu : « {0} »" -f $preview)
    }

    return $value | ConvertFrom-Json
}

function Resolve-AiEndpoint {
    param([string] $Provider, [string] $Endpoint)

    $value = ([string]$Endpoint).Trim() -replace '/+$', ''
    switch ($Provider) {
        'openrouter' {
            if (-not $value) { return 'https://openrouter.ai/api/v1/chat/completions' }
            if ($value -notmatch '/chat/completions$') { $value += '/chat/completions' }
        }
        'anthropic' {
            if (-not $value) { return 'https://api.anthropic.com/v1/messages' }
            if ($value -notmatch '/messages$') { $value += $(if ($value -match '/v1$') { '/messages' } else { '/v1/messages' }) }
        }
        default {
            if (-not $value) { return 'https://api.openai.com/v1/responses' }
            if ($value -notmatch '/responses$') { $value += '/responses' }
        }
    }
    return $value
}

function Get-DefaultAiModel {
    param([string] $Provider)
    switch ($Provider) {
        'openrouter' { return 'openrouter/free' }
        'anthropic' { return 'claude-opus-5-5' }
        default { return 'gpt-5.6-luna' }
    }
}

function Get-AiHeaders {
    param([string] $Provider, [string] $ApiKey)

    $headers = @{ Accept = 'application/json'; 'Content-Type' = 'application/json; charset=utf-8' }
    if ($Provider -eq 'anthropic') {
        $headers['x-api-key'] = $ApiKey
        $headers['anthropic-version'] = '2023-06-01'
    } else {
        $headers['Authorization'] = "Bearer $ApiKey"
    }
    if ($Provider -eq 'openrouter') {
        $headers['HTTP-Referer'] = 'http://localhost'
        $headers['X-Title'] = 'Jira INVEST Splitter'
    }
    return $headers
}

function Test-ClaudeSupportsEffort {
    param([string] $Model)
    return $Model -match '^claude-(?:(?:opus|sonnet|haiku|fable|mythos)-5|opus-4-[678]|sonnet-4-6)'
}

function Test-ClaudeSupportsFallbacks {
    param([string] $Model, [string] $Endpoint)
    # Repli serveur en cas de refus : API Claude directe uniquement.
    return ($Model -match '^claude-(?:opus-5-5|opus-5|fable-5-1|sonnet-5-5)$') -and ($Endpoint -match '^https://api\.anthropic\.com/')
}

function Split-DataUrl {
    param([string] $DataUrl)
    if ([string]$DataUrl -match '^data:([^;,]+);base64,(.+)$') {
        return [pscustomobject]@{ mediaType = $Matches[1].ToLowerInvariant(); data = $Matches[2] }
    }
    return $null
}

function Format-AiProviderError {
    param(
        [string] $Provider,
        [string] $Detail
    )

    $message = ([string]$Detail).Trim()
    if ([string]::IsNullOrWhiteSpace($message)) { $message = 'erreur inconnue du fournisseur IA' }

    if (([string]$Provider).Trim().ToLowerInvariant() -eq 'openrouter') {
        $is429 = $message -match '(?i)\b429\b|rate.?limit|too many requests'
        $isFreeDailyQuota = $message -match '(?i)free-models-per-day'
        if ($isFreeDailyQuota) {
            return "Quota quotidien OpenRouter atteint pour les modèles gratuits (HTTP 429, free-models-per-day). La génération IA ne peut pas continuer pour le moment. Attendez le renouvellement du quota, sélectionnez un modèle/fournisseur disposant d'un quota disponible, ou ajoutez des crédits OpenRouter. Le moteur local de secours va être utilisé. Détail fournisseur : $message"
        }
        if ($is429) {
            return "Limite de requêtes OpenRouter atteinte (HTTP 429). Attendez avant de réessayer ou vérifiez les quotas et limites de votre compte/modèle. Le moteur local de secours va être utilisé. Détail fournisseur : $message"
        }
    }

    if (([string]$Provider).Trim().ToLowerInvariant() -eq 'anthropic') {
        if ($message -match '(?i)credit balance') {
            return "Crédit Anthropic insuffisant : ajoutez des crédits dans la Console Anthropic (Settings > Billing). Détail fournisseur : $message"
        }
        if ($message -match '(?i)authentication_error|invalid x-api-key|\b401\b') {
            return "Clé API Anthropic refusée : vérifiez la clé (elle commence par sk-ant-) dans la Console Anthropic (Settings > API Keys). Détail fournisseur : $message"
        }
        if ($message -match '(?i)rate_limit_error|\b429\b') {
            return "Limite de requêtes Anthropic atteinte (HTTP 429). Attendez avant de réessayer ou vérifiez les limites de votre organisation dans la Console Anthropic. Détail fournisseur : $message"
        }
        if ($message -match '(?i)overloaded_error|\b529\b') {
            return "L'API Anthropic est temporairement surchargée (HTTP 529). Réessayez dans quelques instants. Détail fournisseur : $message"
        }
        if ($message -match '(?i)not_found_error.*model|model.*not_found') {
            return "Modèle Claude introuvable : vérifiez le nom du modèle (par défaut claude-opus-5-5). Détail fournisseur : $message"
        }
    }

    return $message
}

function Get-QualityRejectionSummary {
    param($Rejected)

    $items = @($Rejected)
    if ($items.Count -eq 0) { return '' }
    $details = New-Object System.Collections.Generic.List[string]
    foreach ($item in @($items | Select-Object -First 3)) {
        $id = [string]$item.id
        if ([string]::IsNullOrWhiteSpace($id)) { $id = 'US sans identifiant' }
        $issues = @($item.qualityIssues | ForEach-Object { [string]$_ } | Where-Object { $_ } | Select-Object -First 2)
        if ($issues.Count -gt 0) {
            [void]$details.Add(('{0} : {1}' -f $id, ($issues -join ', ')))
        } else {
            [void]$details.Add($id + ' : cause non précisée')
        }
    }
    $summary = $details -join ' ; '
    if ($items.Count -gt 3) { $summary += (' ; et {0} autre(s) rejetée(s)' -f ($items.Count - 3)) }
    return $summary
}

function Get-AiContextLimit {
    param([string] $Provider)
    switch ($Provider) {
        'anthropic' { return 800000 }
        'openai' { return 300000 }
        default { return 60000 }
    }
}

function Build-AiContext {
    param(
        [string] $Title,
        [string] $Key,
        [string] $Description,
        $AttachmentTexts,
        [int] $MaxChars
    )

    $header = "FEATURE : $Title`nCLÉ : $Key`n`nDESCRIPTION JIRA :`n$Description"
    $blocks = @()
    foreach ($attachment in @($AttachmentTexts)) {
        $docAnalysis = Get-DocumentAnalysis $Title ([string]$attachment.text) ([string]$attachment.name)
        $analysis = "--- ANALYSE DOCUMENTAIRE ---`n"
        $analysis += "Sections détectées :`n" + ((@($docAnalysis.sections) -join "`n")) + "`n"
        $analysis += "Règles métier candidates :`n" + ((@($docAnalysis.businessRules) -join "`n")) + "`n"
        $analysis += "Candidats fonctionnels :`n" + ((@($docAnalysis.functionalCandidates) -join "`n")) + "`n"
        $analysis += "Questions documentaires à interpréter, jamais à copier comme action d'US :`n" + ((@($docAnalysis.questions) -join "`n")) + "`n"
        $blocks += ,[pscustomobject]@{
            Name = [string]$attachment.name
            Title = "DOCUMENT DE RÉFÉRENCE [$($attachment.name)] :`n"
            Analysis = $analysis
            Body = "--- TEXTE NORMALISÉ ---`n" + $docAnalysis.normalizedText
            Text = ''
            Allowed = 0
        }
    }

    $separator = "`n`n"
    foreach ($block in $blocks) { $block.Text = $block.Title + $block.Analysis + $block.Body }
    $originalLength = $header.Length
    foreach ($block in $blocks) { $originalLength += $separator.Length + $block.Text.Length }

    $withoutAnalyses = $header.Length
    foreach ($block in $blocks) { $withoutAnalyses += $separator.Length + $block.Title.Length + $block.Body.Length }
    if ($originalLength -gt $MaxChars) {
        # Étape 1 : retirer les pré-analyses ; le texte intégral reste transmis.
        foreach ($block in $blocks) { $block.Text = $block.Title + $block.Body }
    }

    $truncatedNames = @()
    if ($withoutAnalyses -gt $MaxChars) {
        # La Feature dispose au plus de la moitié du budget s'il y a des documents.
        $headerBudget = if ($blocks.Count -gt 0) { [Math]::Floor($MaxChars / 2) } else { $MaxChars }
        if ($header.Length -gt $headerBudget) {
            $header = $header.Substring(0, $headerBudget) + "`n[DESCRIPTION TRONQUÉE : $headerBudget caractères transmis sur $($header.Length)]"
        }

        # Partage équitable du reste : du plus court au plus long document.
        $remaining = $MaxChars - $header.Length - ($separator.Length * $blocks.Count)
        $left = $blocks.Count
        foreach ($block in @($blocks | Sort-Object { $_.Text.Length })) {
            $share = [Math]::Max(0, [Math]::Floor($remaining / $left))
            $block.Allowed = [Math]::Min($block.Text.Length, $share)
            $remaining -= $block.Allowed
            $left--
        }
        foreach ($block in $blocks) {
            if ($block.Allowed -lt $block.Text.Length) {
                $block.Text = $block.Text.Substring(0, $block.Allowed) + "`n[DOCUMENT TRONQUÉ : $($block.Allowed) caractères transmis sur $($block.Text.Length)]"
                $truncatedNames += $block.Name
            }
        }
    }

    $context = $header
    foreach ($block in $blocks) { $context += $separator + $block.Text }

    $warning = ''
    if ($withoutAnalyses -gt $MaxChars) {
        $warning = ('Contexte IA raccourci à la limite du fournisseur : {0:N0} caractères transmis sur {1:N0}.' -f $context.Length, $withoutAnalyses)
        if ($truncatedNames.Count -gt 0) { $warning += ' Documents raccourcis : ' + ($truncatedNames -join ', ') + '.' }
    }

    return [pscustomobject]@{
        Text = $context
        OriginalLength = $originalLength
        SentLength = $context.Length
        TruncatedDocuments = $truncatedNames
        Warning = $warning
    }
}

function Get-StorySchemaJson {
    return @'
{
  "type": "object",
  "properties": {
    "stories": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": { "type": "string" },
          "context": { "type": "string" },
          "role": { "type": "string" },
          "want": { "type": "string" },
          "benefit": { "type": "string" },
          "businessValue": { "type": "string" },
          "dependencies": { "type": "array", "items": { "type": "string" } },
          "risks": { "type": "array", "items": { "type": "string" } },
          "scenarios": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "title": { "type": "string" },
                "given": { "type": "array", "items": { "type": "string" } },
                "when": { "type": "array", "items": { "type": "string" } },
                "then": { "type": "array", "items": { "type": "string" } }
              },
              "required": ["title", "given", "when", "then"],
              "additionalProperties": false
            }
          },
          "technicalInfo": { "type": "array", "items": { "type": "string" } },
          "businessRules": { "type": "array", "items": { "type": "string" } },
          "docLinks": { "type": "array", "items": { "type": "string" } },
          "dashboardLinks": { "type": "array", "items": { "type": "string" } },
          "invest": {
            "type": "object",
            "properties": {
              "Independent": { "type": "boolean" },
              "Negotiable": { "type": "boolean" },
              "Valuable": { "type": "boolean" },
              "Estimable": { "type": "boolean" },
              "Small": { "type": "boolean" },
              "Testable": { "type": "boolean" }
            },
            "required": ["Independent", "Negotiable", "Valuable", "Estimable", "Small", "Testable"],
            "additionalProperties": false
          },
          "sourceEvidence": { "type": "array", "items": { "type": "string" } },
          "notes": { "type": "string" }
        },
        "required": ["title", "context", "role", "want", "benefit", "businessValue", "dependencies", "risks", "scenarios", "technicalInfo", "businessRules", "docLinks", "dashboardLinks", "invest", "sourceEvidence", "notes"],
        "additionalProperties": false
      }
    }
  },
  "required": ["stories"],
  "additionalProperties": false
}
'@
}

function Get-StoryInstructions {
    return @'
Tu es un Product Owner senior et un expert du découpage INVEST.

Analyse la Feature Jira, sa description et les documents fournis en suivant obligatoirement ce pipeline : (1) comprendre le contexte Jira, (2) interpréter l'analyse documentaire normalisée, (3) identifier les règles métier, acteurs, données, conditions, exceptions et comportements, (4) regrouper les éléments qui appartiennent à une même fonctionnalité, (5) découper en tranches de valeur, (6) générer les User Stories, (7) contrôler chaque story avant de la retourner. Les documents de référence sont des sources métier prioritaires pour préciser les règles, exceptions, données et comportements.
Ne crée aucune exigence absente des sources et signale dans notes toute information nécessaire qui manque.

Découpe la feature en User Stories indépendantes, négociables, valorisables, estimables, petites et testables.
Évite les doublons et les stories purement techniques sans valeur utilisateur.
DÉDOUBLONNAGE OBLIGATOIRE : compare tous les besoins candidats entre eux, puis toutes les stories générées entre elles. Compare l'intention métier, l'action, l'objet, le résultat attendu et la valeur, pas seulement les mots : deux formulations différentes peuvent décrire la même capacité. Fusionne les doublons fonctionnels dans une story cohérente et conserve les variantes, règles conditionnelles et cas limites pertinents dans ses scénarios d'acceptation. Ne crée pas une story distincte uniquement parce que la règle vient d'un autre document ou qu'elle est reformulée. À l'inverse, ne fusionne pas des comportements réellement distincts sous prétexte qu'ils concernent le même objet. Avant de répondre, effectue une revue de chaque paire de stories pour repérer les chevauchements, redondances et résultats métier équivalents ; supprime ou fusionne tout doublon. Si l'ambiguïté des sources empêche de décider, explique-la dans notes au lieu de choisir arbitrairement.
Une story doit représenter une tranche de valeur livrable et suffisamment précise pour être comprise par le métier, développée et testée sans devoir réinterpréter la règle métier.
VÉRIFICATION DE L'INDÉPENDANCE RÉELLE : pour chaque story, vérifie si elle peut être comprise, développée, testée et livrée sans qu'une autre story de la liste soit obligatoirement terminée avant elle. Si deux stories ne peuvent pas être validées ou apporter de valeur séparément, revois le découpage. Renseigne dependencies uniquement avec les dépendances réelles et explique leur nature. Le verdict invest.Independent doit refléter ce contrôle : ne mets jamais true par défaut ; si une dépendance obligatoire subsiste, indique false et explique-la dans notes. N'invente pas de dépendances non étayées.

FORMAT DE CHAQUE USER STORY : TEMPLATE US DE L'ÉQUIPE
Chaque story suit le template US de l'équipe. Remplis chaque champ uniquement à partir des sources ; si les sources ne permettent pas de remplir un champ, laisse-le vide ("" ou []) : une section vide vaut mieux qu'une section inventée.
- title : un titre clair, concis et compris de tous (10 mots maximum), sans jargon technique, sans clé Jira ni préfixe.
- context : pourquoi faisons-nous cette US, quel est le contexte, quels sont les faits générateurs (2 à 4 phrases).
- role, want, benefit : l'objectif « En tant que [role], je veux [want], afin de [benefit] ». role est un acteur métier sans article (ex. gestionnaire, client). want décrit une action ou un comportement métier concret, sans « je veux ». benefit est distinct de want, ne le répète pas, et ne commence pas par « afin de ».
- businessValue : les enjeux métier et la valeur métier apportée.
- dependencies : les dépendances réelles (autres stories, systèmes, équipes), une par élément.
- risks : les risques identifiés dans les sources, un par élément.
- scenarios : les critères d'acceptation du point de vue utilisateur (voir ci-dessous).
- technicalInfo : uniquement des informations techniques présentes explicitement dans les sources (environnement de qualification, système, interface…).
- businessRules : les règles métier qui s'appliquent à cette story, une par élément.
- docLinks et dashboardLinks : uniquement des liens (URL) présents explicitement dans les sources ; sinon [].

CRITÈRES D'ACCEPTATION (scenarios)
- Chaque scénario a un title court qui nomme le cas (ex. « Demander un certificat de régularité ») et trois listes d'étapes : given, when, then.
- Écris les étapes SANS leur mot-clé : l'application ajoute elle-même « Étant donné que », « Et que », « Lorsque » et « Alors ».
- given : des préconditions métier concrètes (utilisateur connecté, dossier ouvert, données correspondant aux conditions), jamais « le contexte de la Feature est disponible ».
- when : des actions explicites de l'utilisateur (il lance un calcul, consulte un écran, saisit, enregistre ou valide), jamais une formulation abstraite ou passive comme « le traitement métier est exécuté ».
- then : le premier élément est le résultat observable et vérifiable ; les éléments suivants détaillent ce résultat (par exemple le contenu d'un document généré). N'écris jamais « appliquer correctement les règles » sans résultat concret.
- Produis plusieurs scénarios si les sources décrivent des comportements différents (cas nominal, cas limites, cas d'erreur) et couvre les règles métier explicitement présentes.
- Lorsque les sources établissent des conditions d'application (périmètre, seuils, montants, dates, statuts), exprime-les dans given ; ne déduis aucune valeur absente des sources.

RÈGLES POUR ÉVITER LES STORIES INCOMPRÉHENSIBLES :
- want est une action complète et lisible, sans préambule comme « Ainsi », « Donc », « La règle indique que » ou « Selon », sans fragment tronqué ni « … ».
- N'inclus jamais « Titre : », « Description Jira : » ou le titre de la Feature dans want.
- Ne transforme jamais une question documentaire (« Quels sont... ? », « Comment... ? ») en story ; si aucun comportement fonctionnel ne peut en être établi, ne crée pas de story.
- Ne mets jamais de fragment tronqué ni de « … » dans want ni dans les étapes des scénarios.
- Utilise « l'utilisateur » et jamais « le utilisateur ».
- Ignore les numéros de section, numéros de page, numéros isolés, éléments de sommaire, en-têtes et pieds de page.
- Une ligne extraite d'un document n'est jamais automatiquement une exigence : vérifie son sens fonctionnel avant de l'utiliser.
- Les lignes « Critère 1 : », « Étant donné que », « Quand », « Lorsque » ou « Alors » des sources sont des critères, jamais des stories : utilise-les pour construire les scenarios de la story correspondante.
- Tout le texte est en français.

Le champ sourceEvidence doit indiquer les noms de documents et, lorsque possible, les sections ou passages qui justifient la story.
JUSTIFICATION INVEST OBLIGATOIRE : évalue séparément les six critères pour chaque story, sans mettre les six booléens à true par défaut. Independent = livrable sans dépendance obligatoire envers une autre story ; Negotiable = intention métier sans solution technique imposée inutilement ; Valuable = bénéfice concret pour un acteur, étayé par les sources ; Estimable = périmètre et règles assez clairs pour être estimés ; Small = tranche réalisable dans un sprint ; Testable = critères observables permettant de vérifier le résultat. Dans notes, ajoute six lignes distinctes au format « INVEST — Independent : true/false — justification concrète », puis de même pour Negotiable, Valuable, Estimable, Small et Testable. Si un critère vaut false, précise le défaut et la clarification ou le redécoupage nécessaire.
Le champ notes doit également expliquer brièvement le découpage, les doublons examinés ou fusionnés et les informations manquantes.
Retourne uniquement le JSON demandé.
'@
}

function Invoke-Llm {
    param(
        $Config,
        [string] $Context,
        $ImageParts,
        $FileParts
    )

    $stage = 'configuration IA'
    try {
        $provider = ([string]$Config.provider).Trim().ToLowerInvariant()
    if ([string]::IsNullOrWhiteSpace($provider)) { $provider = 'openai' }

    $endpoint = Resolve-AiEndpoint $provider ([string] $Config.endpoint)
    $model = [string] $Config.model
    if ([string]::IsNullOrWhiteSpace($model)) { $model = Get-DefaultAiModel $provider }

    $context = $Context

    $schemaJson = Get-StorySchemaJson
    $instructions = Get-StoryInstructions


    $content = @()
    $content += ,([ordered] @{ type = 'input_text'; text = $context })

    foreach ($image in @($ImageParts)) {
        $content += ,([ordered] @{ type = 'input_image'; image_url = $image })
    }

    foreach ($file in @($FileParts)) {
        $content += ,([ordered] @{ type = 'input_file'; filename = $file.name; file_data = $file.data })
    }

    $stage = 'construction du schéma JSON'
    $schema = $schemaJson | ConvertFrom-Json

    if ($provider -eq 'openrouter') {
        # OpenRouter utilise l'API OpenAI-compatible /chat/completions.
        # Les documents sont déjà extraits et normalisés localement ; on transmet
        # donc le texte analysé au modèle. Les images sont transmises lorsqu'elles
        # sont disponibles.
        # Utiliser un tableau PowerShell plutôt qu'une Generic.List ici.
        # Certaines versions de Windows PowerShell 5.1 peuvent lever
        # « Les types des arguments ne correspondent pas » lors d'un Add()
        # sur une collection générique contenant des OrderedDictionary.
        $userContent = @()
        $userContent += ,([ordered]@{ type = 'text'; text = [string]$context })
        foreach ($image in @($ImageParts)) {
            if (-not [string]::IsNullOrWhiteSpace([string]$image)) {
                $userContent += ,([ordered]@{ type = 'image_url'; image_url = [ordered]@{ url = [string]$image } })
            }
        }

        $body = [ordered]@{
            model = $model
            messages = @(
                [ordered]@{ role = 'system'; content = $instructions },
                [ordered]@{ role = 'user'; content = @($userContent) }
            )
            temperature = 0.1
            response_format = [ordered]@{
                type = 'json_schema'
                json_schema = [ordered]@{
                    name = 'jira_invest_split'
                    strict = $true
                    schema = $schema
                }
            }
        }
    } elseif ($provider -eq 'anthropic') {
        # API Messages d'Anthropic : PDF non extraits localement (scans) et images
        # transmis en base64 avant le texte ; JSON imposé par output_config.format.
        $userContent = @()
        foreach ($file in @($FileParts)) {
            $part = Split-DataUrl $file.data
            if ($part -and $part.mediaType -eq 'application/pdf') {
                $userContent += ,([ordered]@{ type = 'document'; source = [ordered]@{ type = 'base64'; media_type = 'application/pdf'; data = $part.data } })
            }
        }
        foreach ($image in @($ImageParts)) {
            $part = Split-DataUrl $image
            if ($part -and $part.mediaType -in @('image/png', 'image/jpeg', 'image/gif', 'image/webp')) {
                $userContent += ,([ordered]@{ type = 'image'; source = [ordered]@{ type = 'base64'; media_type = $part.mediaType; data = $part.data } })
            }
        }
        $userContent += ,([ordered]@{ type = 'text'; text = [string]$context })

        $outputConfig = [ordered]@{ format = [ordered]@{ type = 'json_schema'; schema = $schema } }
        if (Test-ClaudeSupportsEffort $model) { $outputConfig.effort = 'high' }
        $body = [ordered]@{
            model = $model
            max_tokens = 16000
            system = $instructions
            messages = @([ordered]@{ role = 'user'; content = @($userContent) })
            output_config = $outputConfig
        }
        if (Test-ClaudeSupportsFallbacks $model $endpoint) { $body.fallbacks = 'default' }
    } else {
        $content = @()
        $content += ,([ordered] @{ type = 'input_text'; text = $context })
        foreach ($image in @($ImageParts)) {
            $content += ,([ordered] @{ type = 'input_image'; image_url = $image })
        }
        foreach ($file in @($FileParts)) {
            $content += ,([ordered] @{ type = 'input_file'; filename = $file.name; file_data = $file.data })
        }

        $body = [ordered] @{
            model = $model
            instructions = $instructions
            input = @(
                [ordered] @{ role = 'user'; content = $content }
            )
            text = [ordered] @{
                format = [ordered] @{
                    type = 'json_schema'
                    name = 'jira_invest_split'
                    strict = $true
                    schema = $schema
                }
            }
        }
    }

    $stage = 'sérialisation de la requête IA'
    $json = $body | ConvertTo-Json -Depth 40 -Compress
    $headers = Get-AiHeaders $provider ([string]$Config.apiKey)
    if ($body.Contains('fallbacks')) { $headers['anthropic-beta'] = 'server-side-fallback-2026-07-01' }
    # Claude réfléchit avant de répondre : une analyse riche peut prendre plusieurs minutes.
    $timeoutSec = if ($provider -eq 'anthropic') { 600 } else { 180 }

    $stage = 'appel HTTP du fournisseur IA'
    try {
        try {
            $response = Invoke-RestMethod -Uri $endpoint -Headers $headers -Method Post -Body $Utf8NoBom.GetBytes($json) -TimeoutSec $timeoutSec
        } catch {
            # Certains modèles gratuits OpenRouter n'acceptent pas response_format.
            # On retente alors en demandant du JSON strict dans le prompt.
            if ($provider -eq 'openrouter' -and $body.Contains('response_format')) {
                $body.Remove('response_format')
                $fallbackInstruction = [string]$instructions + "`n`nIMPORTANT : retourne uniquement un objet JSON valide correspondant exactement au schéma JSON ci-dessous, sans Markdown ni commentaire.`n`nSCHÉMA JSON :`n" + $schemaJson
                $body.messages[0].content = $fallbackInstruction
                $jsonFallback = $body | ConvertTo-Json -Depth 40 -Compress
                try {
                    $response = Invoke-RestMethod -Uri $endpoint -Headers $headers -Method Post -Body $Utf8NoBom.GetBytes($jsonFallback) -TimeoutSec 180
                } catch {
                    $detail = $_.Exception.Message
                    try {
                        if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
                            $detail = $_.ErrorDetails.Message
                        } elseif ($_.Exception.Response) {
                            $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                            $rawError = $reader.ReadToEnd()
                            $reader.Close()
                            if ($rawError) { $detail = $rawError }
                        }
                    } catch {}
                    throw (Format-AiProviderError 'openrouter' $detail)
                }
            } else {
                $detail = $_.Exception.Message
                try {
                    if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
                        $detail = $_.ErrorDetails.Message
                    } elseif ($_.Exception.Response) {
                        $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                        $rawError = $reader.ReadToEnd()
                        $reader.Close()
                        if ($rawError) { $detail = $rawError }
                    }
                } catch {}
                throw (Format-AiProviderError $provider $detail)
            }
        }
    } catch {
        throw $_
    }

    $stage = 'extraction de la réponse IA'
    if ($provider -eq 'anthropic') {
        # Toujours vérifier stop_reason avant de lire le contenu.
        if ($response.stop_reason -eq 'refusal') {
            $category = if ($response.stop_details -and $response.stop_details.category) { " (catégorie : $($response.stop_details.category))" } else { '' }
            throw "Claude a refusé de traiter cette demande$category."
        }
        if ($response.stop_reason -eq 'max_tokens') {
            throw 'La réponse de Claude a été tronquée (limite de longueur atteinte) : réduisez le nombre ou la taille des documents.'
        }
    }
    $text = Get-ResponseText $response
    if ([string]::IsNullOrWhiteSpace($text)) {
        throw 'Le fournisseur IA n''a renvoyé aucun texte exploitable.'
    }

    $stage = 'lecture de la réponse IA'

    # OpenRouter peut renvoyer du JSON UTF-8 qui a été décodé une première fois
    # comme du Windows-1252/Latin-1 par certaines versions de Windows PowerShell.
    $jsonText = Repair-Utf8Mojibake ([string]$text)

    try {
        return Convert-LooseJson $jsonText
    } catch {
        # Deuxième tentative : si le fournisseur a renvoyé un JSON encapsulé
        # comme chaîne JSON, désencapsuler puis parser le contenu.
        try {
            $candidate = $jsonText.Trim()
            if ($candidate.StartsWith('"') -and $candidate.EndsWith('"')) {
                $decoded = $candidate | ConvertFrom-Json
                if ($decoded -is [string]) { return Convert-LooseJson ([string]$decoded) }
            }
        } catch { }
        throw
    }
    } catch {
        $detail = $_.Exception.Message
        if ([string]::IsNullOrWhiteSpace($detail)) { $detail = [string]$_ }
        throw "$stage : $detail"
    }
}

function Get-ScenarioIssues {
    param($Scenario, [string] $NormalizedAction)

    $issues = @()
    $given = @($Scenario.given | Where-Object { $_ })
    $when = @($Scenario.when | Where-Object { $_ })
    $then = @($Scenario.then | Where-Object { $_ })
    if ([string]::IsNullOrWhiteSpace([string]$Scenario.title)) { $issues += 'titre absent' }
    if ($when.Count -eq 0) { $issues += 'étape Lorsque absente' }
    if ($then.Count -eq 0) { $issues += 'étape Alors absente' }
    if ((@($given + $when + $then) -join ' ') -match '(?i)Titre\s*:|Description Jira\s*:|Ainsi,') { $issues += 'artefact documentaire' }
    $whenText = $when -join ' '
    if ($NormalizedAction.Length -ge 25 -and $whenText -match [regex]::Escape($NormalizedAction)) { $issues += 'le Lorsque recopie la User Story' }
    if ($whenText -match '(?i)\bEn tant que\b|^je veux\b') { $issues += 'le Lorsque contient une User Story au lieu d''un déclencheur métier' }
    if ($then.Count -gt 0 -and [string]$then[0] -match '(?i)^le résultat attendu correspondant au besoin est obtenu$') { $issues += 'le Alors est générique et non vérifiable' }
    return $issues
}

function Get-StoryQualityIssues {
    param(
        [string] $Story,
        [string] $Action,
        [string] $Benefit,
        $Scenarios
    )

    $issues = New-Object System.Collections.Generic.List[string]
    $s = Repair-Utf8Mojibake ([string]$Story)
    $a = Clean-StoryAction ([string]$Action)
    $b = Repair-Utf8Mojibake ([string]$Benefit)
    $aq = $a -replace "(?i)^que\s+", ''

    # Le Quality Gate doit contrôler la qualité fonctionnelle, mais ne doit pas
    # rejeter une US correcte à cause d'un détail de syntaxe produit par le
    # moteur local. Les corrections de forme sont effectuées avant ce contrôle.
    if ([string]::IsNullOrWhiteSpace($a) -or $a.Length -lt 12) {
        [void]$issues.Add('action absente ou trop courte')
    }
    if ($a -and -not (Test-FunctionalRequirementCandidate $a)) {
        [void]$issues.Add('action ne décrit pas un comportement fonctionnel identifiable')
    }
    if ($a -and (Test-NonStoryCandidateLine $a)) {
        [void]$issues.Add('action identifiée comme consigne, règle documentaire ou méta-instruction')
    }
    if ($a -match '(?i)^(?:ajouter|ajoutez|définir|definir|renseigner|compléter|completer|produire|générer|generer|décrire|decrire|identifier|recenser|préciser|preciser|indiquer)\b') {
        [void]$issues.Add('action commence par une consigne documentaire')
    }
    if ($aq -match "(?i)^\d+(?:\.\d+){0,5}[.)]?\s*") {
        [void]$issues.Add('action commence par un numéro de section')
    }
    if ($aq -match "(?i)^(?:crit(?:ère|ere)|criterion|acceptance\s+criteria?)\s*(?:n[°o]?\s*)?\d*\s*[:.)-]") {
        [void]$issues.Add('action issue d''un critère d''acceptation')
    }
    if ($aq -match "(?i)^(?:étant donné que|etant donne que|quand|alors)\b") {
        [void]$issues.Add('action issue d''un scénario Gherkin')
    }
    if ($aq -match "(?i)^(?:quels?|quelle|comment|pourquoi|où|ou|qui|quand)\b.*\?\s*$") {
        [void]$issues.Add('action formulée comme une question documentaire')
    }
    if ($aq -match "(?i)\bpage\s*\d+\b|\b\d+\s*/\s*\d+\b") {
        [void]$issues.Add('artefact de pagination')
    }
    if ($aq -match '\?\s*$') {
        [void]$issues.Add('action formulée comme une question')
    }
    if ($aq -match "(?i)^(?:titre|description jira|description|source|référence|reference)\s*:") {
        [void]$issues.Add('libellé documentaire dans l''action')
    }
    if ($aq -match '(?:…|\.\.\.)') {
        [void]$issues.Add('troncature détectée')
    }
    if ($aq -match "(?i)^(?:ainsi|donc|selon|par conséquent)\b") {
        [void]$issues.Add('connecteur documentaire résiduel')
    }

    # Vérification de la structure sans imposer une apostrophe ASCII précise.
    # Cela accepte aussi les formes françaises « En tant qu'utilisateur » et
    # « En tant qu’agent ».
    if ($s -notmatch "(?is)^En tant qu(?:e\s+|['’]\s*)[^,]+,\s*je veux .+,\s*afin (?:de\s+|d['’]\s*).+\.$") {
        [void]$issues.Add('format de User Story invalide')
    }
    if ([string]::IsNullOrWhiteSpace($b) -or $b.Length -lt 8) {
        [void]$issues.Add('bénéfice absent')
    }
    if ($a.Length -gt 500) {
        [void]$issues.Add('action excessivement longue')
    }

    $scenarioList = @($Scenarios | Where-Object { $null -ne $_ })
    if ($scenarioList.Count -eq 0) { [void]$issues.Add('aucun scénario d''acceptation') }
    $normalizedAction = ($aq -replace '^que\s+', '').Trim()
    $n = 0
    foreach ($scenario in $scenarioList) {
        $n++
        foreach ($issue in @(Get-ScenarioIssues $scenario $normalizedAction)) { [void]$issues.Add("scénario $n : $issue") }
    }
    return @($issues)
}

function Invoke-StoryQualityGate {
    param(
        $Stories,
        [string] $Title
    )

    $accepted = New-Object System.Collections.Generic.List[object]
    $rejected = New-Object System.Collections.Generic.List[object]

    foreach ($story in @($Stories)) {
        if ($null -eq $story) { continue }

        $want = Clean-StoryAction ([string]$story.want)
        $benefit = Repair-Utf8Mojibake ([string]$story.benefit)
        $role = Get-StoryRole ([string]$story.role)
        if (-not [string]::IsNullOrWhiteSpace($want) -and -not [string]::IsNullOrWhiteSpace($benefit)) {
            $benefit = Get-StoryBenefit $benefit $want $Title
            $story.benefit = $benefit
            $story.story = Format-UserStory $role $want $benefit
        }

        $issues = Get-StoryQualityIssues $story.story $want $benefit $story.scenarios
        if ($issues.Count -eq 0) {
            $accepted.Add($story)
        } else {
            $story | Add-Member -NotePropertyName qualityIssues -NotePropertyValue @($issues) -Force
            $rejected.Add($story)
        }
    }

    return @{ accepted = [object[]]$accepted.ToArray(); rejected = [object[]]$rejected.ToArray() }
}

function Get-GherkinCriteria {
    param(
        [string] $Title,
        [string] $Action,
        [string] $Benefit,
        $BusinessRules,
        $Preconditions
    )

    $cleanTitle = Clean-StoryAction $Title
    $cleanAction = Clean-StoryAction $Action
    $cleanBenefit = Repair-Utf8Mojibake ([string]$Benefit)
    $rules = @($BusinessRules | ForEach-Object { Clean-StoryAction ([string]$_) } | Where-Object { $_ })
    $pre = @($Preconditions | ForEach-Object { Clean-StoryAction ([string]$_) } | Where-Object { $_ })

    # Les critères doivent décrire une interaction observable de l'utilisateur,
    # pas le contexte technique de la Feature ni un traitement abstrait.
    $given = ''
    foreach ($condition in $pre) {
        if ($condition.Length -ge 12 -and $condition -notmatch '(?i)^(?:quand|alors|étant donné)\b') {
            $given = $condition
            break
        }
    }

    # Privilégier un déclencheur explicite lié à l'action utilisateur. Ne jamais utiliser « le traitement métier est exécuté ».
    $when = ''
    if ($cleanAction -match '(?i)\b(?:calculer|calcule|calcul)\b') {
        $when = 'l''utilisateur lance le calcul concerné'
    } elseif ($cleanAction -match '(?i)\b(?:appliquer|applique|appliqué|appliquée)\b') {
        $when = 'l''utilisateur demande l''application des règles au dossier'
    } elseif ($cleanAction -match '(?i)\b(?:afficher|affiche|consulter|consulte|visualiser|visualise)\b') {
        $when = 'l''utilisateur consulte les informations concernées'
    } elseif ($cleanAction -match '(?i)\b(?:saisir|saisit|renseigner|renseigne|modifier|modifie)\b') {
        $when = 'l''utilisateur renseigne ou modifie les données concernées'
    } elseif ($cleanAction -match '(?i)\b(?:enregistrer|enregistre|créer|creer|créé|cree)\b') {
        $when = 'l''utilisateur enregistre les informations saisies'
    } elseif ($cleanAction -match '(?i)\b(?:valider|valide|soumettre|soumet)\b') {
        $when = 'l''utilisateur valide le dossier'
    } elseif ($cleanAction -match '(?i)\b(?:déclarer|declare|déclare)\b') {
        $when = 'l''utilisateur soumet la déclaration'
    } else {
        $when = 'l''utilisateur demande l''exécution de l''action décrite dans la User Story'
    }

    if ([string]::IsNullOrWhiteSpace($given)) {
        $given = 'l''utilisateur est connecté et a ouvert le dossier concerné'
    }

    # Le résultat attendu doit être observable et si possible dérivé d'une règle.
    $then = ''
    foreach ($rule in $rules) {
        if ($rule.Length -ge 20 -and $rule -notmatch '(?i)^(?:crit(?:ère|ere)|étant donné|quand|alors)\b') {
            $then = $rule
            break
        }
    }
    if ([string]::IsNullOrWhiteSpace($then)) {
        $then = $cleanBenefit
    }
    if ([string]::IsNullOrWhiteSpace($then) -or $then -match '(?i)^(?:appliquer correctement|le résultat attendu|le comportement attendu)') {
        $then = 'le résultat affiché respecte la règle métier décrite dans la User Story'
    }
    $then = ($then -replace '(?i)^(?:que\s+)?', '').Trim()
    $then = $then.TrimEnd('.', ';', ':')
    if ($then.Length -gt 420) {
        $idx = $then.LastIndexOfAny([char[]]'.;:!', 419)
        if ($idx -ge 40) { $then = $then.Substring(0,$idx).Trim() }
    }

    return @(
        "Étant donné que $given",
        "Quand $when",
        "Alors $then"
    )
}

function Normalize-AiStories {
    param(
        $AiObject,
        [string] $Title,
        [string] $Source
    )

    $result = @()
    $number = 0

    foreach ($storyObject in @($AiObject.stories)) {
        if ($null -eq $storyObject) { continue }

        $role = Get-CleanText $storyObject.role
        $want = Clean-StoryAction ([string] $storyObject.want)
        $benefit = Get-CleanText $storyObject.benefit
        # Tolérance : ancien champ « story » ou phrase complète dans « want ».
        if ([string]::IsNullOrWhiteSpace($want) -and $storyObject.PSObject.Properties['story']) {
            $want = Clean-StoryAction ([string] $storyObject.story)
        }
        if ($want -match "(?is)^en tant qu(?:e\s+|['’]\s*)([^,]+),\s*je veux\s+(.+?)\s*,\s*afin (?:de\s+|d['’]\s*)(.+?)\.?$") {
            $matchedRole = $Matches[1]; $matchedWant = $Matches[2]; $matchedBenefit = $Matches[3]
            $role = $matchedRole
            $want = Clean-StoryAction $matchedWant
            if (-not $benefit) { $benefit = $matchedBenefit }
        }
        $want = ($want -replace "(?i)^je veux\s+", '').Trim()
        $benefit = ($benefit -replace "(?i)^afin (?:de\s+|d['’]\s*)", '').Trim()
        if ([string]::IsNullOrWhiteSpace($want)) { continue }
        if (Test-NonStoryCandidateLine $want) { continue }

        $needsQue = $want -match '(?i)^(le|la|les|un|une|des)\s+[^,]+\s+(bénéfic|benefic|reste|restent|est|sont|peut|peuvent|doit|doivent|bénéficie|beneficie|permet|permettent)'
        if ($needsQue -and $want -notmatch '(?i)^que\s+') { $want = 'que ' + $want }

        $number++
        $benefit = Get-StoryBenefit $benefit $want $Title
        $storyRole = Get-StoryRole $(if ($role) { $role } else { 'utilisateur' })
        $storyTitle = Get-ShortTitle $storyObject.title
        if (-not $storyTitle) { $storyTitle = Get-ShortTitle ($want -replace '(?i)^que\s+', '') }

        # Un scénario défectueux est écarté sans faire rejeter toute l'US ; les
        # critères ne sont reconstruits que si aucun scénario n'est exploitable.
        $scenarios = @(ConvertTo-StoryScenarios $storyObject.scenarios)
        $k = 0
        foreach ($scenario in $scenarios) { $k++; if (-not $scenario.title) { $scenario.title = "Cas $k" } }
        $normalizedWant = ($want -replace '(?i)^que\s+', '').Trim()
        $scenarios = @($scenarios | Where-Object { @(Get-ScenarioIssues $_ $normalizedWant).Count -eq 0 })
        if ($scenarios.Count -eq 0) {
            $scenarios = @(ConvertFrom-GherkinLines @(Get-GherkinCriteria $Title $want $benefit $storyObject.businessRules @()) 'Cas nominal')
        }

        $invest = $storyObject.invest
        if ($null -eq $invest) {
            $invest = [ordered] @{ Independent = $true; Negotiable = $true; Valuable = $true; Estimable = $true; Small = $want.Length -le 220; Testable = $true }
        }

        $result += ,[pscustomobject] @{
            id = 'US-' + ('{0:D2}' -f $number)
            title = $storyTitle
            story = Format-UserStory $storyRole $want $benefit
            role = $storyRole
            want = $want
            benefit = $benefit
            context = Get-CleanText $storyObject.context
            businessValue = Get-CleanText $storyObject.businessValue
            dependencies = @(Get-CleanList $storyObject.dependencies)
            risks = @(Get-CleanList $storyObject.risks)
            scenarios = $scenarios
            technicalInfo = @(Get-CleanList $storyObject.technicalInfo)
            businessRules = @(Get-CleanList $storyObject.businessRules)
            docLinks = @(Get-CleanList $storyObject.docLinks)
            dashboardLinks = @(Get-CleanList $storyObject.dashboardLinks)
            invest = $invest
            notes = Get-CleanText $storyObject.notes
            sourceEvidence = @(Get-CleanList $storyObject.sourceEvidence)
            source = $Source
            quality = 'Générée par IA'
        }
    }

    return @($result)
}

function Save-UploadedDocument {
    param(
        $Document,
        [string] $Folder
    )

    if ($null -eq $Document) { return $null }
    $name = Get-SafeFileName ([string]$Document.name)
    if ([string]::IsNullOrWhiteSpace($name)) { return $null }
    $data = [string]$Document.data
    if ($data -match '^data:[^;]+;base64,(.*)$') { $data = $Matches[1] }
    if ([string]::IsNullOrWhiteSpace($data)) { return $null }

    try {
        $bytes = [Convert]::FromBase64String($data)
        $target = Join-Path $Folder $name
        [IO.File]::WriteAllBytes($target, $bytes)
        return $target
    } catch {
        return $null
    }
}

function Send-RequestError {
    param([System.Net.HttpListenerContext] $Context, $ErrorRecord)

    try {
        $diag = $ErrorRecord.Exception.Message
        try {
            if ($ErrorRecord.InvocationInfo) {
                $lineText = ([string]$ErrorRecord.InvocationInfo.Line).Trim()
                $lineNo = $ErrorRecord.InvocationInfo.ScriptLineNumber
                if ($ErrorRecord.InvocationInfo.ScriptName -and $lineNo -gt 0) {
                    $diag = ("{0} [server.ps1 ligne {1} : {2}" -f $diag, $lineNo, $lineText) + "]"
                } elseif ($lineText) {
                    # Erreur dans un runspace du pool : pas de numéro de ligne du fichier.
                    $diag = ("{0} [instruction : {1}" -f $diag, $lineText) + "]"
                }
            }
        } catch {}
        if ($Context.Response.SendChunked) {
            # Flux NDJSON déjà ouvert : l'erreur doit passer par un événement du flux.
            Write-ProgressEvent $Context 0 0 $diag 'error'
            $Context.Response.Close()
        } else {
            Send-Json $Context ([ordered] @{ ok = $false; error = $diag }) 500
        }
    } catch {}
}

function Invoke-AiTestRequest {
    param([System.Net.HttpListenerContext] $Context)

    try {
        $body = Read-Body $Context.Request | ConvertFrom-Json
        try {
            if ([string]::IsNullOrWhiteSpace([string] $body.ai.apiKey)) {
                throw 'Clé IA absente.'
            }

            $provider = ([string]$body.ai.provider).Trim().ToLowerInvariant()
            if ([string]::IsNullOrWhiteSpace($provider)) { $provider = 'openai' }
            $endpoint = Resolve-AiEndpoint $provider ([string] $body.ai.endpoint)
            $model = [string] $body.ai.model
            if ([string]::IsNullOrWhiteSpace($model)) { $model = Get-DefaultAiModel $provider }
            if ($provider -eq 'openrouter') {
                $testPayload = [ordered] @{
                    model = $model
                    messages = @([ordered]@{ role = 'user'; content = 'Réponds uniquement par OK.' })
                    max_tokens = 16
                } | ConvertTo-Json -Depth 10 -Compress
            } elseif ($provider -eq 'anthropic') {
                $testRequest = [ordered] @{
                    model = $model
                    max_tokens = 256
                    messages = @([ordered]@{ role = 'user'; content = 'Réponds uniquement par OK.' })
                }
                if (Test-ClaudeSupportsEffort $model) { $testRequest.output_config = [ordered]@{ effort = 'low' } }
                $testPayload = $testRequest | ConvertTo-Json -Depth 10 -Compress
            } else {
                $testPayload = [ordered] @{
                    model = $model
                    input = 'Réponds uniquement par OK.'
                    max_output_tokens = 16
                } | ConvertTo-Json -Depth 10 -Compress
            }
            $testHeaders = Get-AiHeaders $provider ([string]$body.ai.apiKey)
            try {
                $testResult = Invoke-RestMethod -Uri $endpoint -Headers $testHeaders -Method Post -Body $Utf8NoBom.GetBytes($testPayload) -TimeoutSec 60
            } catch {
                $detail = $_.Exception.Message
                try {
                    if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
                        $detail = $_.ErrorDetails.Message
                    } elseif ($_.Exception.Response) {
                        $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                        $rawError = $reader.ReadToEnd()
                        $reader.Close()
                        if ($rawError) { $detail = $rawError }
                    }
                } catch {}
                throw ("Test API impossible : " + (Format-AiProviderError $provider $detail))
            }
            Send-Json $Context ([ordered] @{ ok = $true; message = "Connexion IA réussie avec $model" })
        } catch {
            Send-Json $Context ([ordered] @{ ok = $false; error = $_.Exception.Message }) 400
        }
    } catch {
        Send-RequestError $Context $_
    } finally {
        try { $Context.Response.Close() } catch {}
    }
}

function Invoke-AnalyzeRequest {
    param([System.Net.HttpListenerContext] $Context, $Session)

    $tempFolder = $null
    try {
        $Context.Response.ContentType = 'application/x-ndjson; charset=utf-8'
        $Context.Response.Headers['Cache-Control'] = 'no-cache'
        $Context.Response.SendChunked = $true
        Write-ProgressEvent $Context 3 1 'Lecture de la demande et préparation de la Feature…'
        $body = Read-Body $Context.Request | ConvertFrom-Json
        # Les identifiants Jira proviennent de la session serveur, jamais du navigateur.
        $body | Add-Member -NotePropertyName url -NotePropertyValue $Session.url -Force
        $body | Add-Member -NotePropertyName email -NotePropertyValue $Session.email -Force
        $body | Add-Member -NotePropertyName token -NotePropertyValue $Session.token -Force
        $title = 'Feature saisie libre'
        $description = ''
        $mode = 'simulation'
        $attachments = @()
        $attachmentTexts = @()
        $imageParts = @()
        $fileParts = @()
        $key = Get-IssueKeyFromInput $body.input
        $jiraError = ''

        if ($body.documents -and @($body.documents).Count -gt 0 -and $null -eq $tempFolder) {
            $tempFolder = Join-Path ([IO.Path]::GetTempPath()) ('JIS_' + [Guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $tempFolder -Force | Out-Null
        }

        if ($key -and $body.email -and $body.token) {
            Write-ProgressEvent $Context 10 1 'Récupération de la Feature dans Jira…'
            $base = Normalize-BaseUrl $body.url
            $headers = Get-JiraHeaders $body.email $body.token
            $tempFolder = Join-Path ([IO.Path]::GetTempPath()) ('JIS_' + [Guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $tempFolder -Force | Out-Null

            try {
                # Récupération de la Feature séparée des pièces jointes :
                # une pièce jointe inaccessible ne doit jamais faire croire que la Feature entière est introuvable.
                try {
                    $issue = Get-JiraIssue -BaseUrl $base -Key $key -Headers $headers
                } catch {
                    $jiraError = $_.Exception.Message
                    throw $jiraError
                }

                if ($null -eq $issue) {
                    throw "Jira a retourné une réponse vide pour $key."
                }

                # Certaines passerelles/proxys REST encapsulent parfois l'issue.
                if ($issue.issue -and $issue.issue.fields) { $issue = $issue.issue }

                if ($null -eq $issue.fields) {
                    $props = @($issue.PSObject.Properties.Name) -join ', '
                    throw "Jira a retourné une réponse sans objet 'fields' pour $key. Propriétés reçues : $props"
                }

                $title = [string] $issue.fields.summary
                if ([string]::IsNullOrWhiteSpace($title)) { $title = "Feature Jira $key" }
                Write-ProgressEvent $Context 16 1 'Titre de la Feature récupéré.' 'feature' $null $title

                if ($null -ne $issue.fields.description) {
                    if ($issue.fields.description.PSObject.Properties.Name -contains 'type') {
                        $description = Get-AdfText $issue.fields.description
                    } else {
                        $description = Strip-Html ([string] $issue.fields.description)
                    }
                }

                if ([string]::IsNullOrWhiteSpace($description)) {
                    $description = 'Aucune description textuelle disponible dans Jira. Le contexte sera complété par les documents accessibles.'
                }

                # Transmettre immédiatement la Feature au navigateur, sans attendre l'extraction des pièces jointes ni l'IA.
                $earlyContext = [ordered]@{ title = $title; key = $key; mode = 'jira'; description = $description; attachments = @(); stories = @(); documentsAnalyzed = 0; imageDocuments = 0; fileDocuments = 0; aiUsed = [bool]$body.ai.enabled; qualityRejected = 0 }
                Write-ProgressEvent $Context 18 1 'Description de la Feature récupérée ; préparation des documents…' 'context' $earlyContext

                foreach ($attachment in @($issue.fields.attachment)) {
                    try {
                        $localPath = Download-Attachment $attachment $base $headers $tempFolder
                        $text = ''
                        $status = 'non analysé'

                        if ($localPath) {
                        $text = Extract-AttachmentText $localPath $attachment.mimeType $attachment.filename

                        if ($text) {
                            $status = 'contenu texte extrait'
                            $attachmentTexts += ,[pscustomobject] @{ name = $attachment.filename; text = $text }
                        } else {
                            $status = 'fichier récupéré · non textuel'
                            $extension = [IO.Path]::GetExtension($attachment.filename).ToLowerInvariant()

                            if ($extension -in @('.png', '.jpg', '.jpeg', '.webp')) {
                                $data = Convert-FileToDataUrl $localPath $attachment.mimeType
                                if ($data) {
                                    $imageParts += ,$data
                                    $status = 'image prête pour IA'
                                }
                            } elseif ($extension -eq '.pdf') {
                                $data = Convert-FileToDataUrl $localPath 'application/pdf'
                                if ($data) {
                                    $fileParts += ,[pscustomobject] @{ name = $attachment.filename; data = $data }
                                    $status = 'PDF prêt pour IA'
                                }
                            }
                        }
                    } else {
                        $status = 'téléchargement impossible'
                    }

                        $attachments += ,[pscustomobject] @{
                            name = $attachment.filename
                            size = $attachment.size
                            mimeType = $attachment.mimeType
                            status = $status
                            contentUrl = $attachment.content
                        }
                    } catch {
                        $attachments += ,[pscustomobject] @{
                            name = $attachment.filename
                            size = $attachment.size
                            mimeType = $attachment.mimeType
                            status = "erreur : $($_.Exception.Message)"
                            contentUrl = $attachment.content
                        }
                    }
                }

                $mode = 'jira'
            } catch {
                $mode = 'simulation'
                if ([string]::IsNullOrWhiteSpace($jiraError)) { $jiraError = $_.Exception.Message }
                $title = "Feature Jira $key"
                $description = "Impossible de récupérer la Feature Jira $key. $jiraError Génération locale disponible."
            }
        } elseif ($body.input) {
            $description = [string] $body.input
        }

        if (-not ($key -and $body.email -and $body.token)) {
            $displayTitle = $title
            if ($title -eq 'Feature saisie libre' -and $body.input) { $displayTitle = [string]$body.input }
            if (-not [string]::IsNullOrWhiteSpace($displayTitle)) {
                Write-ProgressEvent $Context 20 1 'Titre de la Feature récupéré.' 'feature' $null $displayTitle
            }
        }

        if ($mode -ne 'jira') {
            $earlyTitle = $title
            if ($earlyTitle -eq 'Feature saisie libre' -and $body.input) { $earlyTitle = [string]$body.input }
            $earlyContext = [ordered]@{ title = $earlyTitle; key = $key; mode = $mode; description = $description; attachments = @(); stories = @(); documentsAnalyzed = 0; imageDocuments = 0; fileDocuments = 0; aiUsed = [bool]$body.ai.enabled; qualityRejected = 0 }
            Write-ProgressEvent $Context 22 1 'Description de la Feature prête ; préparation des documents…' 'context' $earlyContext
        }

        Write-ProgressEvent $Context 25 2 'Feature lue ; préparation des documents et pièces jointes…'

        # Documents ajoutés directement dans l'application. Ils sont traités
        # comme des sources métier de référence, au même niveau que les pièces
        # jointes Jira, et sont disponibles aussi lorsque l'analyse est en mode libre.
        foreach ($document in @($body.documents)) {
            try {
                $name = Get-SafeFileName ([string]$document.name)
                $sizeHint = 0
                $rawData = [string]$document.data
                if ($rawData -match '^data:[^;]+;base64,(.*)$') { $rawData = $Matches[1] }
                if ($rawData) {
                    try { $sizeHint = [Math]::Floor(([Convert]::FromBase64String($rawData)).Length / 1MB) } catch {}
                }
                if ($sizeHint -gt 20) {
                    throw "fichier supérieur à 20 Mo"
                }

                if ($null -eq $tempFolder) {
                    $tempFolder = Join-Path ([IO.Path]::GetTempPath()) ('JIS_' + [Guid]::NewGuid().ToString('N'))
                    New-Item -ItemType Directory -Path $tempFolder -Force | Out-Null
                }

                $localPath = Save-UploadedDocument $document $tempFolder
                if (-not $localPath) { throw 'fichier impossible à décoder' }

                $mime = [string]$document.type
                $text = Extract-AttachmentText $localPath $mime $name
                $status = 'document importé'
                if ($text) {
                    $attachmentTexts += ,[pscustomobject] @{ name = $name; text = $text }
                    $status = 'contenu métier extrait'
                } else {
                    $extension = [IO.Path]::GetExtension($name).ToLowerInvariant()
                    if ($extension -in @('.png', '.jpg', '.jpeg', '.webp')) {
                        $dataUrl = Convert-FileToDataUrl $localPath $(if ($mime) { $mime } else { 'application/octet-stream' })
                        if ($dataUrl) { $imageParts += ,$dataUrl; $status = 'image prête pour IA' }
                    } elseif ($extension -eq '.pdf') {
                        $dataUrl = Convert-FileToDataUrl $localPath 'application/pdf'
                        if ($dataUrl) {
                            $fileParts += ,[pscustomobject] @{ name = $name; data = $dataUrl }
                            $status = 'PDF prêt pour IA'
                        } else {
                            $status = 'PDF importé · texte non extrait'
                        }
                    } else {
                        $status = 'fichier importé · texte non extrait'
                    }
                }

                $attachments += ,[pscustomobject] @{
                    name = $name
                    size = if ($sizeHint) { $sizeHint } else { $null }
                    mimeType = $mime
                    status = $status
                    contentUrl = ''
                    source = 'document importé'
                }
            } catch {
                $attachments += ,[pscustomobject] @{
                    name = [string]$document.name
                    size = $null
                    mimeType = [string]$document.type
                    status = "erreur : $($_.Exception.Message)"
                    contentUrl = ''
                    source = 'document importé'
                }
            }
        }

        Write-ProgressEvent $Context 45 2 ("Analyse documentaire terminée : {0} source(s) textuelle(s), {1} image(s), {2} fichier(s) candidat(s) IA." -f $attachmentTexts.Count, $imageParts.Count, $fileParts.Count)

        $stories = @()
        $aiUsed = $false
        $contextWarning = ''
        $aiError = ''

        if ($body.ai -and $body.ai.enabled -and $body.ai.apiKey) {
            try
            {
                Write-ProgressEvent $Context 52 3 'Appel du moteur IA : analyse du besoin métier en cours...'
                $aiProvider = ([string]$body.ai.provider).Trim().ToLowerInvariant()
                $aiContext = Build-AiContext $title $key $description $attachmentTexts (Get-AiContextLimit $aiProvider)
                $contextWarning = $aiContext.Warning
                if ($contextWarning) { Write-ProgressEvent $Context 54 3 $contextWarning }
                $aiObject = Invoke-Llm $body.ai $aiContext.Text $imageParts $fileParts
                Write-ProgressEvent $Context 76 4 'Réponse IA reçue ; structuration des User Stories et critères...'
                $normalizedAi = Normalize-AiStories $aiObject $title 'IA - Feature + documents + pièces jointes'
                Write-ProgressEvent $Context 84 5 'Contrôle qualité des User Stories et critères d''acceptation...'
                $qualityGate = Invoke-StoryQualityGate $normalizedAi $title
                $stories = @($qualityGate.accepted)

                if ($qualityGate.rejected.Count -gt 0)
                {
                    $rejectionSummary = Get-QualityRejectionSummary $qualityGate.rejected
                    $aiError = ('Contrôle qualité IA : {0} story(s) rejetée(s). Causes principales : {1}' -f $qualityGate.rejected.Count, $rejectionSummary)
                }

                if ($stories.Count -eq 0)
                {
                    throw "AI quality gate rejected all generated User Stories."
                }

                $aiUsed = $true
            }
            catch
            {
                $aiError = [string]$_.Exception.Message
                Write-ProgressEvent $Context 78 4 'IA indisponible ou réponse invalide ; génération locale de secours...'
                $localStories = Build-LocalStories $title $description $attachmentTexts
                Write-ProgressEvent $Context 88 5 'Contrôle qualité du résultat local...'
                $localGate = Invoke-StoryQualityGate $localStories $title
                $stories = @($localGate.accepted)

                if ($localGate.rejected.Count -gt 0)
                {
                    $rejectionSummary = Get-QualityRejectionSummary $localGate.rejected
                    $baseAiError = [string]$aiError
                    $aiError = ('{0} Contrôle qualité du moteur local : {1} story(s) rejetée(s). Causes principales : {2}' -f $baseAiError, $localGate.rejected.Count, $rejectionSummary)
                }

                $qualityGate = $localGate
            }
        }
        else
        {
            $localStories = Build-LocalStories $title $description $attachmentTexts
            $qualityGate = Invoke-StoryQualityGate $localStories $title
            $stories = @($qualityGate.accepted)
            if ($qualityGate.rejected.Count -gt 0)
            {
                $rejectionSummary = Get-QualityRejectionSummary $qualityGate.rejected
                $aiError = ('Contrôle qualité du moteur local : {0} story(s) rejetée(s). Causes principales : {1}' -f $qualityGate.rejected.Count, $rejectionSummary)
            }
            if ($stories.Count -eq 0 -and @($localStories).Count -eq 0)
            {
                $aiError = 'Le moteur local n''a trouvé aucune exigence fonctionnelle exploitable dans la description ou les documents. Ajoutez des règles métier ou des comportements attendus plus explicites.'
            }
        }

        if ($tempFolder -and (Test-Path $tempFolder)) {
            Remove-Item $tempFolder -Recurse -Force -ErrorAction SilentlyContinue
        }

        # Contexte conservé pour régénérer ensuite une story sans relire Jira
        # ni réextraire les documents.
        $analysisId = Save-AnalysisContext ([pscustomobject]@{
            Title = $title; Key = $key; Description = $description
            AttachmentTexts = @($attachmentTexts); ImageParts = @($imageParts); FileParts = @($fileParts)
        })

        $result = [ordered] @{
            ok = $true
            mode = $mode
            key = $key
            title = $title
            description = $description
            attachments = $attachments
            documentsAnalyzed = $attachmentTexts.Count
            stories = $stories
            aiUsed = $aiUsed
            aiError = $aiError
            contextWarning = $contextWarning
            qualityRejected = if ($qualityGate) { $qualityGate.rejected.Count } else { 0 }
            jiraError = $jiraError
            imageDocuments = $imageParts.Count
            fileDocuments = $fileParts.Count
            generated = (Get-Date).ToString('s')
            analysisId = $analysisId
        }
        Write-ProgressEvent $Context 100 5 'Analyse terminée ; résultats prêts.' 'result' $result
        $Context.Response.Close()
    } catch {
        Send-RequestError $Context $_
    } finally {
        if ($tempFolder -and (Test-Path -LiteralPath $tempFolder)) {
            Remove-Item -LiteralPath $tempFolder -Recurse -Force -ErrorAction SilentlyContinue
        }
        try { $Context.Response.Close() } catch {}
    }
}

function Save-AnalysisContext {
    param($Entry)

    $id = [Guid]::NewGuid().ToString('N')
    $limit = (Get-Date).AddHours(-2)
    [System.Threading.Monitor]::Enter($AnalysisCache.SyncRoot)
    try {
        foreach ($oldId in @($AnalysisCache.Keys)) {
            if ($AnalysisCache[$oldId].Created -lt $limit) { $AnalysisCache.Remove($oldId) }
        }
        $Entry | Add-Member -NotePropertyName Created -NotePropertyValue (Get-Date) -Force
        $AnalysisCache[$id] = $Entry
    } finally {
        [System.Threading.Monitor]::Exit($AnalysisCache.SyncRoot)
    }
    return $id
}

function Get-AnalysisContext {
    param([string] $Id)
    if ([string]::IsNullOrWhiteSpace($Id)) { return $null }
    $entry = $AnalysisCache[$Id]
    if ($entry -and $entry.Created -ge (Get-Date).AddHours(-2)) { return $entry }
    return $null
}

function Invoke-RegenerateRequest {
    param([System.Net.HttpListenerContext] $Context)

    try {
        $body = Read-Body $Context.Request | ConvertFrom-Json
        if (-not ($body.ai -and $body.ai.enabled -and $body.ai.apiKey)) {
            throw 'Activez l''analyse IA et renseignez une clé API pour régénérer une story.'
        }
        if (-not $body.story -or ([string]::IsNullOrWhiteSpace([string]$body.story.want) -and [string]::IsNullOrWhiteSpace([string]$body.story.story))) {
            throw 'Story à régénérer absente.'
        }

        $splitCount = 0
        if ($null -ne $body.splitCount -and [string]$body.splitCount -ne '') {
            $splitCount = [int]$body.splitCount
            if ($splitCount -lt 2 -or $splitCount -gt 6) { throw 'Le nombre d''US du découpage doit être compris entre 2 et 6.' }
        }

        $warning = ''
        $source = Get-AnalysisContext ([string]$body.analysisId)
        if (-not $source) {
            # Serveur relancé ou analyse trop ancienne : Feature seule.
            $warning = 'Le contexte des documents de cette analyse n''est plus disponible (serveur relancé ou analyse de plus de 2 heures) : la régénération s''appuie sur la Feature seule.'
            $source = [pscustomobject]@{
                Title = [string]$body.title; Key = [string]$body.key; Description = [string]$body.description
                AttachmentTexts = @(); ImageParts = @(); FileParts = @()
            }
        }

        $provider = ([string]$body.ai.provider).Trim().ToLowerInvariant()
        $aiContext = Build-AiContext $source.Title $source.Key $source.Description $source.AttachmentTexts (Get-AiContextLimit $provider)

        $current = Format-StoryTemplateText $body.story
        $instruction = ([string]$body.instruction).Trim()
        if (-not $instruction) {
            $instruction = if ($splitCount) { 'aucune consigne particulière : choisis l''axe de découpage le plus pertinent.' } else { 'aucune consigne particulière : propose une meilleure version de cette story.' }
        }
        $others = @($body.otherStories | ForEach-Object { [string]$_ } | Where-Object { $_ })

        if ($splitCount) {
            $request = "`n`n=== DEMANDE DE DÉCOUPAGE D'UNE USER STORY TROP GROSSE ===`n"
            $request += "L'utilisateur juge la User Story ci-dessous trop grosse. Découpe-la en exactement $splitCount User Stories plus petites, en appliquant sa consigne et toutes les règles précédentes. Chacune doit être une tranche de valeur livrable et testable seule, sans recouvrement entre elles ni avec les autres stories du découpage. Répartis entre elles les critères d'acceptation de la story d'origine et complète-les si nécessaire, sans rien inventer d'absent des sources. Retourne exactement $splitCount stories dans le tableau stories.`n`n"
        } else {
            $request = "`n`n=== DEMANDE DE RÉGÉNÉRATION D'UNE SEULE USER STORY ===`n"
            $request += "Réécris uniquement la User Story ci-dessous en appliquant la consigne de l'utilisateur et toutes les règles précédentes. Retourne exactement une story dans le tableau stories.`n`n"
        }
        $request += "STORY ACTUELLE (template US) :`n$current`n`n"
        $request += "CONSIGNE DE L'UTILISATEUR : $instruction`n`n"
        if ($others.Count -gt 0) {
            $request += "AUTRES STORIES DU DÉCOUPAGE (ne reprends pas leur périmètre) :`n- " + ($others -join "`n- ") + "`n"
        }

        $aiObject = Invoke-Llm $body.ai ($aiContext.Text + $request) $source.ImageParts $source.FileParts
        $normalized = Normalize-AiStories $aiObject $source.Title $(if ($splitCount) { 'IA - découpage' } else { 'IA - régénération' })
        $gate = Invoke-StoryQualityGate $normalized $source.Title

        if ($splitCount) {
            $parts = @($gate.accepted)
            if ($parts.Count -lt 2) {
                $reasons = Get-QualityRejectionSummary $gate.rejected
                throw "Le découpage n'a pas produit au moins 2 User Stories valides ($($parts.Count) acceptée(s) par le contrôle qualité). $reasons"
            }
            if ($parts.Count -ne $splitCount) {
                $countWarning = "L'IA a produit $($parts.Count) US valides au lieu des $splitCount demandées."
                $warning = (($warning, $countWarning) | Where-Object { $_ }) -join ' '
            }
            Send-Json $Context ([ordered]@{ ok = $true; stories = $parts; warning = $warning })
            return
        }

        $story = @($gate.accepted) | Select-Object -First 1
        if (-not $story) {
            $reasons = Get-QualityRejectionSummary $gate.rejected
            throw "La story régénérée n'a pas passé le contrôle qualité. $reasons"
        }
        $story.id = [string]$body.story.id

        Send-Json $Context ([ordered]@{ ok = $true; story = $story; warning = $warning })
    } catch {
        Send-Json $Context ([ordered]@{ ok = $false; error = [string]$_.Exception.Message }) 400
    } finally {
        try { $Context.Response.Close() } catch {}
    }
}

function Start-BackgroundRequest {
    param([string] $Command, [hashtable] $Parameters)

    $worker = [PowerShell]::Create()
    $worker.RunspacePool = $script:RequestPool
    [void]$worker.AddCommand($Command).AddParameters($Parameters)
    $script:BackgroundRequests.Add([pscustomobject]@{ Worker = $worker; Handle = $worker.BeginInvoke() })
}

function Clear-BackgroundRequests {
    for ($i = $script:BackgroundRequests.Count - 1; $i -ge 0; $i--) {
        $item = $script:BackgroundRequests[$i]
        if (-not $item.Handle.IsCompleted) { continue }
        try { [void]$item.Worker.EndInvoke($item.Handle) } catch {}
        $item.Worker.Dispose()
        $script:BackgroundRequests.RemoveAt($i)
    }
}

