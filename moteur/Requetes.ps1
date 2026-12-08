# Requetes — Traitement des requêtes de l'API du découpage (exécutées dans le pool de runspaces du serveur).
# Partie du moteur de découpage INVEST, chargée par Moteur.ps1.

function Send-RequestError {
    param([System.Net.HttpListenerContext] $Context, $ErrorRecord)

    try {
        $diag = $ErrorRecord.Exception.Message
        try {
            if ($ErrorRecord.InvocationInfo) {
                $lineText = ([string]$ErrorRecord.InvocationInfo.Line).Trim()
                $lineNo = $ErrorRecord.InvocationInfo.ScriptLineNumber
                if ($ErrorRecord.InvocationInfo.ScriptName -and $lineNo -gt 0) {
                    $diag = ("{0} [{1} ligne {2} : {3}" -f $diag, [IO.Path]::GetFileName($ErrorRecord.InvocationInfo.ScriptName), $lineNo, $lineText) + "]"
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

function Invoke-JiraRelayRequest {
    # Relais en lecture seule vers Jira Cloud. Exécuté dans le pool : une lecture
    # lente du backlog ne bloque ni le service des fichiers, ni les autres appels.
    # $Target : chemin et paramètres déjà vérifiés et reconstruits par Get-JiraRelayTarget (jamais l'adresse brute).
    param([System.Net.HttpListenerContext] $Context, $Session, [System.Net.Http.HttpClient] $Client, [string] $Target)

    try {
        if (-not $Target.StartsWith('/rest/')) { throw 'Chemin Jira non vérifié' }
        $jiraUri = $Session.url + $Target
        $msg = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, $jiraUri)
        $basic = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Session.email + ':' + $Session.token))
        [void]$msg.Headers.TryAddWithoutValidation('Authorization', 'Basic ' + $basic)
        [void]$msg.Headers.TryAddWithoutValidation('Accept', 'application/json')
        $resp = $Client.SendAsync($msg).GetAwaiter().GetResult()
        $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        $ctype = 'application/json; charset=utf-8'
        if ($resp.Content.Headers.ContentType) { $ctype = $resp.Content.Headers.ContentType.ToString() }
        Send-Bytes $Context ([int]$resp.StatusCode) $bytes $ctype
        Write-Host ("  Jira GET {0} -> {1}" -f $Target.Split('?')[0], [int]$resp.StatusCode)
    } catch {
        $inner = $_.Exception
        while ($inner.InnerException) { $inner = $inner.InnerException }
        try { Send-Text $Context 502 ("Impossible de joindre Jira : " + $inner.Message) } catch {}
        Write-Host ("  Jira injoignable : " + $inner.Message) -ForegroundColor Red
    } finally {
        try { $Context.Response.Close() } catch {}
    }
}

function Test-WsjfUpdates {
    # Renvoie la raison du refus, ou une chaîne vide si toute la demande est conforme
    param($Updates)
    if ($Updates.Count -lt 1 -or $Updates.Count -gt 50) { return 'Entre 1 et 50 tickets par envoi.' }
    foreach ($u in $Updates) {
        if ($null -eq $u -or [string]$u.key -cnotmatch '^[A-Z][A-Z0-9_]*-\d+$') { return "Clé de ticket non conforme : $($u.key)" }
        $props = @(if ($u.fields) { $u.fields.PSObject.Properties })
        if ($props.Count -lt 1 -or $props.Count -gt 5) { return "Ticket $($u.key) : de 1 à 5 champs attendus." }
        foreach ($p in $props) {
            if ($p.Name -cnotmatch '^customfield_\d+$') { return "Ticket $($u.key) : seuls les champs personnalisés WSJF peuvent être écrits ($($p.Name))." }
            $isNumber = $p.Value -is [int] -or $p.Value -is [long] -or $p.Value -is [double] -or $p.Value -is [decimal]
            if (-not $isNumber -or [double]::IsNaN([double]$p.Value) -or [double]::IsInfinity([double]$p.Value)) { return "Ticket $($u.key) : valeur non numérique pour $($p.Name)." }
        }
    }
    return ''
}

function Get-JiraErrorText {
    param([string] $Text, [int] $Status)
    try {
        $data = $Text | ConvertFrom-Json
        $parts = @($data.errorMessages) + @(if ($data.errors) { $data.errors.PSObject.Properties | ForEach-Object { $_.Value } }) | Where-Object { $_ }
        if ($parts.Count) { return ($parts -join ' ; ') }
    } catch {}
    if ($Status -eq 403) { return 'Droits insuffisants pour modifier ce ticket.' }
    if ($Status -eq 404) { return 'Ticket introuvable ou inaccessible.' }
    return "Jira a répondu $Status."
}

function Invoke-JiraWsjfRequest {
    # Écriture autorisée vers Jira (avec Invoke-JiraSprintRequest) : des nombres dans des champs personnalisés (notes et
    # score WSJF), ticket par ticket, après « Envoyer vers Jira ». La demande entière est vérifiée
    # avant la première écriture ; l'ordre du backlog n'est jamais modifié.
    param([System.Net.HttpListenerContext] $Context, $Session, [System.Net.Http.HttpClient] $Client)
    try {
        $updates = @()
        try { $updates = @((Read-Body $Context.Request | ConvertFrom-Json).updates) } catch {}
        $problem = Test-WsjfUpdates $updates
        if ($problem) { Send-Json $Context ([ordered]@{ ok = $false; error = $problem }) 400; return }
        $basic = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Session.email + ':' + $Session.token))
        $results = foreach ($u in $updates) {
            $fields = [ordered]@{}
            foreach ($p in $u.fields.PSObject.Properties) { $fields[$p.Name] = [double]$p.Value }
            $json = [ordered]@{ fields = $fields } | ConvertTo-Json -Depth 4 -Compress
            $target = $Session.url + '/rest/api/3/issue/' + $u.key
            $msg = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Put, $target)
            [void]$msg.Headers.TryAddWithoutValidation('Authorization', 'Basic ' + $basic)
            [void]$msg.Headers.TryAddWithoutValidation('Accept', 'application/json')
            $msg.Content = New-Object System.Net.Http.StringContent($json, $Utf8NoBom, 'application/json')
            try {
                $resp = $Client.SendAsync($msg).GetAwaiter().GetResult()
                if ($resp.IsSuccessStatusCode) { [ordered]@{ key = $u.key; ok = $true } }
                else {
                    $text = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                    [ordered]@{ key = $u.key; ok = $false; error = (Get-JiraErrorText $text ([int]$resp.StatusCode)) }
                }
                Write-Host ("  Jira PUT /rest/api/3/issue/{0} (WSJF) -> {1}" -f $u.key, [int]$resp.StatusCode)
            } catch {
                $inner = $_.Exception
                while ($inner.InnerException) { $inner = $inner.InnerException }
                [ordered]@{ key = $u.key; ok = $false; error = ('Impossible de joindre Jira : ' + $inner.Message) }
            }
        }
        Send-Json $Context ([ordered]@{ ok = $true; results = @($results) })
    } catch {
        try { Send-Json $Context ([ordered]@{ ok = $false; error = $_.Exception.Message }) 500 } catch {}
    } finally {
        try { $Context.Response.Close() } catch {}
    }
}

function Test-SprintMove {
    # Déplacement de tickets décidé au sprint planning : renvoie la raison du refus, ou une chaîne vide si
    # toute la demande est conforme. Corps strict : { sprintId, add, remove }, rien d'autre ; sprintId entier
    # positif ; add / remove : listes de 0 à 50 clés de ticket, au moins une clé en tout, sans doublon.
    param($Body)
    if ($null -eq $Body -or $Body -isnot [System.Management.Automation.PSCustomObject]) { return 'Demande non conforme.' }
    $names = @($Body.PSObject.Properties | ForEach-Object { $_.Name })
    foreach ($n in $names) { if ($n -cnotin @('sprintId', 'add', 'remove')) { return "Propriété non autorisée : $n" } }
    $id = $Body.sprintId
    if (-not ($id -is [int] -or $id -is [long]) -or $id -lt 1 -or $id -gt [int]::MaxValue) { return 'Identifiant de sprint non conforme.' }
    $all = @()
    foreach ($n in @('add', 'remove')) {
        if ($names -notcontains $n) { continue }
        $list = $Body.$n
        if ($list -isnot [array]) { return "« $n » doit être une liste de clés." }
        if ($list.Count -gt 50) { return 'Au plus 50 tickets par liste.' }
        foreach ($k in $list) {
            if ($k -isnot [string] -or $k -cnotmatch '^[A-Z][A-Z0-9_]*-\d+$') { return "Clé de ticket non conforme : $k" }
        }
        $all += $list
    }
    if ($all.Count -lt 1) { return 'Aucun ticket à déplacer.' }
    if (@($all | Select-Object -Unique).Count -ne $all.Count) { return 'Un même ticket figure deux fois dans la demande.' }
    return ''
}

function Invoke-JiraSprintRequest {
    # Deuxième et dernière écriture autorisée vers Jira, après aperçu et confirmation de « Figer l'engagement »
    # (sprint planning) : placer des tickets dans un sprint (POST /rest/agile/1.0/sprint/{id}/issue) et en
    # renvoyer d'autres dans le backlog (POST /rest/agile/1.0/backlog/issue). Aucun autre appel ni champ ;
    # la demande entière est vérifiée avant le premier appel. Jira traite chaque liste d'un bloc : son
    # résultat vaut pour chacun de ses tickets.
    param([System.Net.HttpListenerContext] $Context, $Session, [System.Net.Http.HttpClient] $Client)
    try {
        $body = $null
        try { $body = Read-Body $Context.Request | ConvertFrom-Json } catch {}
        $problem = Test-SprintMove $body
        if ($problem) { Send-Json $Context ([ordered]@{ ok = $false; error = $problem }) 400; return }
        $basic = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Session.email + ':' + $Session.token))
        $calls = @()
        if ($body.add -and $body.add.Count) { $calls += , @(('/rest/agile/1.0/sprint/' + [string][long]$body.sprintId + '/issue'), [string[]]$body.add) }
        if ($body.remove -and $body.remove.Count) { $calls += , @('/rest/agile/1.0/backlog/issue', [string[]]$body.remove) }
        $results = foreach ($c in $calls) {
            $keys = [string[]]$c[1]
            $json = [ordered]@{ issues = $keys } | ConvertTo-Json -Depth 3 -Compress
            $target = $Session.url + $c[0]
            $msg = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, $target)
            [void]$msg.Headers.TryAddWithoutValidation('Authorization', 'Basic ' + $basic)
            [void]$msg.Headers.TryAddWithoutValidation('Accept', 'application/json')
            $msg.Content = New-Object System.Net.Http.StringContent($json, $Utf8NoBom, 'application/json')
            $err = ''
            try {
                $resp = $Client.SendAsync($msg).GetAwaiter().GetResult()
                if (-not $resp.IsSuccessStatusCode) {
                    $text = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                    $err = Get-JiraErrorText $text ([int]$resp.StatusCode)
                    if ([int]$resp.StatusCode -eq 404 -and $c[0] -ne '/rest/agile/1.0/backlog/issue') { $err = 'Sprint introuvable ou inaccessible : ' + $err }
                }
                Write-Host ("  Jira POST {0} ({1} ticket(s)) -> {2}" -f $c[0], $keys.Count, [int]$resp.StatusCode)
            } catch {
                $inner = $_.Exception
                while ($inner.InnerException) { $inner = $inner.InnerException }
                $err = 'Impossible de joindre Jira : ' + $inner.Message
            }
            foreach ($k in $keys) {
                if ($err) { [ordered]@{ key = $k; ok = $false; error = $err } } else { [ordered]@{ key = $k; ok = $true } }
            }
        }
        Send-Json $Context ([ordered]@{ ok = $true; results = @($results) })
    } catch {
        try { Send-Json $Context ([ordered]@{ ok = $false; error = $_.Exception.Message }) 500 } catch {}
    } finally {
        try { $Context.Response.Close() } catch {}
    }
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
                    } elseif (-not (Test-AttachmentUrl (Resolve-AttachmentUrl ([string] $attachment.content) $base) $base)) {
                        # Le token Jira n'est jamais envoyé hors du site Jira de la session
                        $status = 'non téléchargée : adresse hors du site Jira'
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

        $poRejections = @(ConvertTo-PoRejections $body.rejectedStories)
        # Exigences de la Feature (même extraction que le moteur local) : l'IA y rattache chaque US par le champ covers.
        $requirements = @(Get-FeatureRequirements $title $description $attachmentTexts)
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
                $aiObject = Invoke-Llm $body.ai ($aiContext.Text + (Get-RequirementsPrompt $requirements) + (Get-PoRejectionPrompt $poRejections)) $imageParts $fileParts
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

        # US déjà rejetées par le PO lors d'une analyse précédente de la même Feature : jamais reproposées.
        $previouslyRejected = 0
        if ($poRejections.Count -gt 0) {
            $filtered = Remove-PoRejectedStories $stories $poRejections
            $stories = @($filtered.kept); $previouslyRejected = $filtered.dropped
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

        $rejectedView = @(); if ($qualityGate) { $rejectedView = @(Get-QualityRejectedStories $qualityGate.rejected) }
        $result = [ordered] @{
            ok = $true
            mode = $mode
            key = $key
            title = $title
            description = $description
            requirements = @($requirements)
            attachments = $attachments
            documentsAnalyzed = $attachmentTexts.Count
            stories = $stories
            aiUsed = $aiUsed
            aiError = $aiError
            contextWarning = $contextWarning
            qualityRejected = if ($qualityGate) { $qualityGate.rejected.Count } else { 0 }
            qualityRejectedStories = $rejectedView
            previouslyRejected = $previouslyRejected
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
        # « Proposer une remplaçante » (US rejetée par le PO) : l'IA si elle est activée, sinon le moteur local.
        $replacement = ($body.replacement -eq $true)
        # « Proposer une US pour cette exigence » : remplaçante sans US rejetée, ciblée sur l'exigence Ek de la Feature.
        $coverReq = 0
        if ($null -ne $body.coverRequirement -and [string]$body.coverRequirement -ne '') {
            if (-not [int]::TryParse([string]$body.coverRequirement, [ref]$coverReq) -or $coverReq -lt 1) { throw 'Numéro d''exigence invalide.' }
            $replacement = $true
        }
        $useAi = [bool]($body.ai -and $body.ai.enabled -and $body.ai.apiKey)
        if (-not $useAi -and -not $replacement) {
            throw 'Activez l''analyse IA et renseignez une clé API pour régénérer une story.'
        }
        if (-not $coverReq -and (-not $body.story -or ([string]::IsNullOrWhiteSpace([string]$body.story.want) -and [string]::IsNullOrWhiteSpace([string]$body.story.story)))) {
            throw 'Story à régénérer absente.'
        }

        $splitCount = 0
        if ($replacement) { $splitCount = 0 }
        elseif ($null -ne $body.splitCount -and [string]$body.splitCount -ne '') {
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

        $reqList = @(ConvertTo-FeatureRequirements $body.requirements)
        if ($reqList.Count -eq 0) { $reqList = @(Get-FeatureRequirements $source.Title $source.Description $source.AttachmentTexts) }
        if ($coverReq -gt $reqList.Count) { throw 'Cette exigence n''existe pas dans la liste de la Feature.' }
        $current = if ($body.story) { Format-StoryTemplateText $body.story } else { '' }
        $instruction = ([string]$body.instruction).Trim()
        $poRejections = @(ConvertTo-PoRejections $body.rejectedStories)
        $reasonLabel = ''
        if ($replacement) {
            $code = ([string]$body.rejectReason).Trim()
            if ((Get-PoRejectReasons).Contains($code)) { $reasonLabel = [string](Get-PoRejectReasons)[$code] }
        }
        if (-not $instruction) {
            $instruction = if ($splitCount) { 'aucune consigne particulière : choisis l''axe de découpage le plus pertinent.' } else { 'aucune consigne particulière : propose une meilleure version de cette story.' }
        }
        $others = @($body.otherStories | ForEach-Object { [string]$_ } | Where-Object { $_ })

        if ($coverReq) {
            $request = "`n`n=== DEMANDE D'UNE USER STORY POUR UNE EXIGENCE NON COUVERTE ===`n"
            $request += "Aucune User Story retenue du découpage ne couvre l'exigence E$coverReq de la Feature : $($reqList[$coverReq - 1]). Propose UNE User Story qui couvre cette exigence, sans reprendre le périmètre des autres stories ni celui des stories déjà rejetées. Renseigne covers avec [$coverReq]. Retourne exactement une story dans le tableau stories.`n`n"
        } elseif ($replacement) {
            $request = "`n`n=== DEMANDE D'UNE USER STORY DE REMPLACEMENT ===`n"
            $request += "Le Product Owner a rejeté la User Story ci-dessous" + $(if ($reasonLabel) { " (motif : $reasonLabel)" } else { " (sans motif précisé)" }) + ". Propose UNE User Story différente qui répond à ce rejet tout en servant la Feature, sans reprendre le périmètre de la story rejetée ni celui des autres stories. Retourne exactement une story dans le tableau stories.`n`n"
            $request += "STORY REJETÉE (template US) :`n$current`n`n"
        } elseif ($splitCount) {
            $request = "`n`n=== DEMANDE DE DÉCOUPAGE D'UNE USER STORY TROP GROSSE ===`n"
            $request += "L'utilisateur juge la User Story ci-dessous trop grosse. Découpe-la en exactement $splitCount User Stories plus petites, en appliquant sa consigne et toutes les règles précédentes. Chacune doit être une tranche de valeur livrable et testable seule, sans recouvrement entre elles ni avec les autres stories du découpage. Répartis entre elles les critères d'acceptation de la story d'origine et complète-les si nécessaire, sans rien inventer d'absent des sources. Retourne exactement $splitCount stories dans le tableau stories.`n`n"
        } else {
            $request = "`n`n=== DEMANDE DE RÉGÉNÉRATION D'UNE SEULE USER STORY ===`n"
            $request += "Réécris uniquement la User Story ci-dessous en appliquant la consigne de l'utilisateur et toutes les règles précédentes. Retourne exactement une story dans le tableau stories.`n`n"
        }
        if (-not $replacement) {
            $request += "STORY ACTUELLE (template US) :`n$current`n`n"
            $request += "CONSIGNE DE L'UTILISATEUR : $instruction`n`n"
        }
        if ($others.Count -gt 0) {
            $request += "AUTRES STORIES DU DÉCOUPAGE (ne reprends pas leur périmètre) :`n- " + ($others -join "`n- ") + "`n"
        }

        $request += (Get-RequirementsPrompt $reqList)
        $request += (Get-PoRejectionPrompt $poRejections)

        if ($useAi) {
            $aiObject = Invoke-Llm $body.ai ($aiContext.Text + $request) $source.ImageParts $source.FileParts
            $normalized = Normalize-AiStories $aiObject $source.Title $(if ($replacement) { 'IA - remplaçante' } elseif ($splitCount) { 'IA - découpage' } else { 'IA - régénération' })
        } else {
            $normalized = Build-LocalStories $source.Title $source.Description $source.AttachmentTexts
        }
        $gate = Invoke-StoryQualityGate $normalized $source.Title
        if ($replacement) {
            # Jamais une US déjà présente dans le découpage, ni la rejetée, ni une rejetée avant elle.
            $known = @($poRejections) + @([pscustomobject]@{ title = ''; story = [string]$body.story.story }) + @([pscustomobject]@{ title = [string]$body.story.title; story = '' }) + @($others | ForEach-Object { [pscustomobject]@{ title = ''; story = $_ } })
            $fresh = Remove-PoRejectedStories @($gate.accepted) $known
            $freshKept = @($fresh.kept)
            if ($coverReq -and -not $useAi) {
                # Moteur local : seule l'US tirée de cette exigence convient.
                $freshKept = @($freshKept | Where-Object { @($_.covers) -contains $coverReq })
            }
            $gate = [pscustomobject]@{ accepted = $freshKept; rejected = $gate.rejected }
            if (@($gate.accepted).Count -eq 0 -and -not $useAi) { throw 'Le moteur local n''a pas d''autre US à proposer pour cette Feature : activez l''analyse IA pour obtenir une remplaçante.' }
        }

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
            if ($coverReq -and @($gate.rejected).Count -gt 0) {
                # Exigence ciblée : l'US rejetée est renvoyée avec l'erreur, pour que le PO la voie et décide de la garder.
                Send-Json $Context ([ordered]@{ ok = $false; error = "La story régénérée n'a pas passé le contrôle qualité. $reasons"; rejectedStories = @(Get-QualityRejectedStories @($gate.rejected | Select-Object -First 1)) }) 400
                return
            }
            throw "La story régénérée n'a pas passé le contrôle qualité. $reasons"
        }
        $story.id = if ($replacement) { '' } else { [string]$body.story.id }
        # Remplaçante ciblée : l'US couvre au moins l'exigence demandée.
        if ($coverReq -and @($story.covers) -notcontains $coverReq) { $story | Add-Member -NotePropertyName covers -NotePropertyValue @(@($story.covers) + @($coverReq)) -Force }

        Send-Json $Context ([ordered]@{ ok = $true; story = $story; warning = $warning })
    } catch {
        Send-Json $Context ([ordered]@{ ok = $false; error = [string]$_.Exception.Message }) 400
    } finally {
        try { $Context.Response.Close() } catch {}
    }
}

function Invoke-JiraLoginCheck {
    # Connexion Jira, exécutée dans le pool : vérifie le compte auprès de Jira (jusqu'à 20 s) sans bloquer
    # le serveur. Ne touche pas à l'état du serveur et ne répond pas : la boucle principale applique le
    # résultat (session, token mémorisé) puis répond (Complete de Start-BackgroundRequest).
    param([string] $Url, [string] $Email, [string] $Token)
    try {
        $me = Invoke-RestMethod -Uri "$Url/rest/api/3/myself" -Headers (Get-JiraHeaders $Email $Token) -Method Get -TimeoutSec 20
        $display = if ($me.displayName) { [string]$me.displayName } else { [string]$Email.Split('@')[0] }
        return [pscustomobject]@{ ok = $true; name = $display }
    } catch {
        $detail = $_.Exception.Message
        if ($detail -match '401|Unauthorized|Non autoris') { $detail = 'Authentification refusée : vérifiez votre e-mail et votre token API.' }
        return [pscustomobject]@{ ok = $false; error = $detail }
    }
}

function Start-BackgroundRequest {
    # $Complete (facultatif) : exécuté dans la boucle principale du serveur quand le travail est fini,
    # avec son résultat et $State ; seul moyen pour un travail du pool de modifier l'état du serveur.
    param([string] $Command, [hashtable] $Parameters, [scriptblock] $Complete = $null, $State = $null)

    $worker = [PowerShell]::Create()
    $worker.RunspacePool = $script:RequestPool
    [void]$worker.AddCommand($Command).AddParameters($Parameters)
    $script:BackgroundRequests.Add([pscustomobject]@{ Worker = $worker; Handle = $worker.BeginInvoke(); Complete = $Complete; State = $State })
}

function Clear-BackgroundRequests {
    for ($i = $script:BackgroundRequests.Count - 1; $i -ge 0; $i--) {
        $item = $script:BackgroundRequests[$i]
        if (-not $item.Handle.IsCompleted) { continue }
        $output = $null
        try { $output = $item.Worker.EndInvoke($item.Handle) } catch {}
        $item.Worker.Dispose()
        $script:BackgroundRequests.RemoveAt($i)
        if ($item.Complete) {
            try { & $item.Complete (@($output) | Select-Object -Last 1) $item.State }
            catch { Write-Host ("  Erreur : " + $_.Exception.Message) -ForegroundColor Red }
        }
    }
}
