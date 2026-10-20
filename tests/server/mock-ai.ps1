# Faux serveur API Messages d'Anthropic : enregistre chaque requête dans
# $RequestDir et répond avec une fixture choisie selon le modèle demandé.
param([string] $RequestDir, [string] $FixtureDir, [int] $Port = 17844)
New-Item -ItemType Directory -Force $RequestDir | Out-Null
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Start()
$count = 0
while ($true) {
    $context = $listener.GetContext(); $count++
    $reader = New-Object IO.StreamReader($context.Request.InputStream, [Text.Encoding]::UTF8)
    $raw = $reader.ReadToEnd()
    [IO.File]::WriteAllText((Join-Path $RequestDir "req-$count.json"), $raw, (New-Object Text.UTF8Encoding($false)))
    $request = $raw | ConvertFrom-Json
    $fixture = 'stories.json'
    if ($request.model -eq 'mock-split3') { $fixture = 'split3.json' }
    $text = [IO.File]::ReadAllText((Join-Path $FixtureDir $fixture), [Text.Encoding]::UTF8)
    if ($request.max_tokens -le 256) { $text = 'OK' }
    $message = [ordered]@{
        id = "msg_$count"; type = 'message'; role = 'assistant'; model = [string]$request.model
        content = @([ordered]@{ type = 'text'; text = $text }); stop_reason = 'end_turn'
        usage = [ordered]@{ input_tokens = 1; output_tokens = 1 }
    } | ConvertTo-Json -Depth 6 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($message)
    $context.Response.ContentType = 'application/json'
    $context.Response.ContentLength64 = $bytes.Length
    $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $context.Response.Close()
}