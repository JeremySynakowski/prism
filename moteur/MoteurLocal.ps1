# MoteurLocal — Moteur local (sans IA) : analyse des documents, extraction des exigences, génération des User Stories.
# Partie du moteur de découpage INVEST, chargée par Moteur.ps1.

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

function Get-FeatureRequirements {
    # Exigences de la Feature : celles que le moteur local transforme en US (description + documents).
    # Leur rang (1, 2, ...) sert de numéro d'exigence dans le champ covers des US.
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

    return @(Extract-Requirements $Title $context)
}

function ConvertTo-FeatureRequirements {
    # Liste d'exigences reçue de l'interface : 20 au plus, texte rogné à 600 caractères, positions conservées (le numéro d'exigence est le rang).
    param($Raw)
    $list = New-Object System.Collections.Generic.List[string]
    $all = if ($null -eq $Raw) { @() } else { @($Raw) }
    for ($i = 0; $i -lt [Math]::Min(20, $all.Count); $i++) {
        $t = ([string]$all[$i]).Trim()
        if ($t.Length -gt 600) { $t = $t.Substring(0, 600) }
        $list.Add($t)
    }
    return [string[]]$list.ToArray()
}

function Build-LocalStories {
    param(
        [string] $Title,
        [string] $Description,
        $AttachmentTexts
    )

    $requirements = @(Get-FeatureRequirements $Title $Description $AttachmentTexts)
    $stories = @()
    $number = 0
    $rank = 0

    foreach ($requirement in $requirements) {
        $rank++
        $candidateStory = New-LocalStory $number $requirement $Title 'Moteur local · description et documents'
        if ($null -ne $candidateStory) {
            $number++
            $candidateStory.id = 'US-' + ('{0:D2}' -f $number)
            # Rattachement à l'exigence d'où l'US est tirée (couverture de la Feature).
            $candidateStory | Add-Member -NotePropertyName covers -NotePropertyValue @($rank) -Force
            $stories += $candidateStory
        }
    }

    return @($stories)
}
