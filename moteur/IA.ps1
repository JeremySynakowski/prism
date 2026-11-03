# IA — Appels IA (OpenAI Responses, OpenRouter, Anthropic Claude) : fournisseurs, contexte, schéma JSON, consignes, réponse.
# Partie du moteur de découpage INVEST, chargée par Moteur.ps1.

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
          "notes": { "type": "string" },
          "covers": { "type": "array", "items": { "type": "integer" } }
        },
        "required": ["title", "context", "role", "want", "benefit", "businessValue", "dependencies", "risks", "scenarios", "technicalInfo", "businessRules", "docLinks", "dashboardLinks", "invest", "sourceEvidence", "notes", "covers"],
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
