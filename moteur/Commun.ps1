# Commun — Fonctions communes : encodages UTF-8, réparation du texte mal décodé, réponses HTTP (JSON, flux NDJSON).
# Partie du moteur de découpage INVEST, chargée par Moteur.ps1.

$Utf8NoBom = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList @($false)

$Utf8Strict = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList @($false, $true)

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

function Send-Bytes {
    param([System.Net.HttpListenerContext] $Context, [int] $Status, [byte[]] $Bytes, [string] $ContentType, [hashtable] $Headers = @{})
    $res = $Context.Response
    $res.StatusCode = $Status
    if ($ContentType) { $res.ContentType = $ContentType }
    if (-not $Headers.ContainsKey('Cache-Control')) { $res.Headers.Add('Cache-Control', 'no-store') }
    foreach ($name in $Headers.Keys) { $res.Headers.Add($name, $Headers[$name]) }
    $res.Headers.Add('X-Content-Type-Options', 'nosniff')
    $res.ContentLength64 = $Bytes.Length
    if ($Bytes.Length -gt 0) { $res.OutputStream.Write($Bytes, 0, $Bytes.Length) }
    $res.OutputStream.Close()
}

function Get-ContentSecurityPolicy {
    # Politique de sécurité du contenu de la page : seuls les fichiers servis par Prism et les scripts en ligne
    # de la page telle qu'elle est servie (empreintes calculées ici, après l'injection de la clé de session)
    # s'exécutent. Un script injecté par un contenu Jira, un document ou une réponse IA est refusé par le navigateur.
    # connect-src data: : restauration d'une sauvegarde (fichiers joints en data:).
    param([string] $Html)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $hashes = foreach ($match in [regex]::Matches($Html, '<script>([\s\S]*?)</script>')) {
            " 'sha256-" + [Convert]::ToBase64String($sha.ComputeHash($Utf8NoBom.GetBytes($match.Groups[1].Value))) + "'"
        }
    } finally { $sha.Dispose() }
    return "default-src 'self'; script-src 'self'" + (@($hashes) -join '') + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
}

function Send-Text {
    param([System.Net.HttpListenerContext] $Context, [int] $Status, [string] $Text)
    Send-Bytes $Context $Status ([Text.Encoding]::UTF8.GetBytes($Text)) 'text/plain; charset=utf-8'
}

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
