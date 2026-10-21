# Documents — Extraction locale du texte des documents : PDF (PdfTextExtractor.cs), Word, Excel, PowerPoint, RTF, texte.
# Partie du moteur de découpage INVEST, chargée par Moteur.ps1.

try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction SilentlyContinue
} catch {}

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
            $source = Get-Utf8TextFile (Join-Path $Root 'moteur\PdfTextExtractor.cs')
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

function Convert-FileToDataUrl {
    param([string] $Path, [string] $MimeType)
    try {
        $bytes = [IO.File]::ReadAllBytes($Path)
        return "data:$MimeType;base64," + [Convert]::ToBase64String($bytes)
    } catch {
        return $null
    }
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
