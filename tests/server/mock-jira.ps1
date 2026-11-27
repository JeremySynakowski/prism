# Faux Jira Cloud pour les tests : compte valide = token « bon-token ».
param([int] $Port = 47897)
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Start()
$base = "http://127.0.0.1:$Port"
function Reply($ctx, [int]$code, [string]$text, [string]$type = 'application/json') {
    $bytes = [Text.Encoding]::UTF8.GetBytes($text)
    $ctx.Response.StatusCode = $code; $ctx.Response.ContentType = "$type; charset=utf-8"
    $ctx.Response.ContentLength64 = $bytes.Length; $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length); $ctx.Response.Close()
}
$written = [ordered]@{}   # écritures reçues (PUT d'un ticket), consultables par GET /__written
$calls = New-Object System.Collections.ArrayList   # toutes les requêtes autres que GET (méthode, chemin, corps), par GET /__calls
while ($true) {
    $ctx = $listener.GetContext()
    $path = $ctx.Request.Url.AbsolutePath
    $method = $ctx.Request.HttpMethod
    if ($path -eq '/__written') { Reply $ctx 200 ('{' + (($written.Keys | ForEach-Object { '"' + $_ + '":' + $written[$_] }) -join ',') + '}'); continue }
    if ($path -eq '/__calls') { Reply $ctx 200 ('[' + ($calls -join ',') + ']'); continue }
    $auth = [string]$ctx.Request.Headers['Authorization']
    $user = ''
    if ($auth.StartsWith('Basic ')) { $user = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($auth.Substring(6))) }
    $body = ''
    if ($method -ne 'GET') {
        $reader = New-Object IO.StreamReader($ctx.Request.InputStream, [Text.Encoding]::UTF8)
        $body = $reader.ReadToEnd()
        [void]$calls.Add((([ordered]@{ m = $method; p = $path; body = $body }) | ConvertTo-Json -Compress))
    }
    $isIssuePut = $method -eq 'PUT' -and $path -match '^/rest/api/3/issue/([A-Z]+-\d+)$'
    # Sprint planning : déplacer des tickets dans un sprint, ou les renvoyer dans le backlog
    $isSprintMove = $method -eq 'POST' -and ($path -match '^/rest/agile/1\.0/sprint/\d+/issue$' -or $path -eq '/rest/agile/1.0/backlog/issue')
    if ($method -ne 'GET' -and -not $isIssuePut -and -not $isSprintMove) { Reply $ctx 405 '{"errorMessages":["écriture interdite pendant les tests"]}'; continue }
    if (-not $user.EndsWith(':bon-token')) { Reply $ctx 401 '{"errorMessages":["Client must be authenticated"]}'; continue }
    if ($isSprintMove) {
        if ($path -eq '/rest/agile/1.0/sprint/999/issue') { Reply $ctx 400 '{"errorMessages":["Le sprint 999 n''existe pas."]}'; continue }
        Reply $ctx 204 ''
        continue
    }
    if ($isIssuePut) {
        $issueKey = $Matches[1]
        $text = $body
        if ($issueKey -eq 'PAY-99') { Reply $ctx 400 '{"errorMessages":[],"errors":{"customfield_10050":"Le champ « Business Value » ne peut pas être défini. Il n''est pas sur l''écran approprié, ou inconnu."}}'; continue }
        $written[$issueKey] = $text
        Reply $ctx 204 ''
        continue
    }
    switch -Regex ($path) {
        '^/rest/api/3/myself$' { Reply $ctx 200 '{"displayName":"Jérémy Test","accountId":"acc-1"}' }
        '^/rest/api/3/status$' { Reply $ctx 200 '[{"id":"1","name":"À faire","statusCategory":{"key":"new"}},{"id":"2","name":"En cours","statusCategory":{"key":"indeterminate"}},{"id":"3","name":"Terminé","statusCategory":{"key":"done"}}]' }
        '^/rest/api/3/issue/PAY-10/changelog$' { Reply $ctx 200 '{"startAt":0,"maxResults":100,"total":1,"isLast":true,"values":[{"created":"2026-03-02T09:00:00.000+0100","author":{"displayName":"Camille"},"items":[{"field":"status","fromString":"À faire","toString":"En cours"}]}]}' }
        '^/rest/api/[23]/serverInfo$' { Reply $ctx 200 ('{"baseUrl":"' + $base + '","version":"1001.0.0"}') }
        '^/rest/api/[23]/issue/PAY-10$' {
            $issue = [ordered]@{ key = 'PAY-10'; fields = [ordered]@{
                summary = 'Paiement en trois fois'
                issuetype = @{ name = 'Feature' }
                description = @{ type = 'doc'; version = 1; content = @(@{ type = 'paragraph'; content = @(@{ type = 'text'; text = 'Permettre au client de payer sa commande en trois fois sans frais.' }) }) }
                attachment = @(@{ filename = 'regles-jira.txt'; mimeType = 'text/plain'; size = 80; content = "$base/attach/1" })
            } }
            Reply $ctx 200 ($issue | ConvertTo-Json -Depth 12 -Compress)
        }
        '^/attach/1$' { Reply $ctx 200 "Règle R7 : le paiement en trois fois est refusé si une échéance précédente est impayée." 'text/plain' }
        '^/rest/api/3/search/jql$' { Reply $ctx 200 '{"issues":[],"isLast":true}' }
        default { Reply $ctx 404 ('{"errorMessages":["introuvable ' + $path + '"]}') }
    }
}
