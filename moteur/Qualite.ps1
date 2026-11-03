# Qualite — Normalisation des stories produites par l'IA et contrôle qualité (INVEST, Gherkin, cohérence).
# Partie du moteur de découpage INVEST, chargée par Moteur.ps1.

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

function Get-QualityRejectedStories {
    # Forme des US rejetées par le contrôle qualité renvoyée à l'interface (consultation seule) :
    # texte, scénarios et motifs, 30 au plus.
    param($Rejected)

    $list = New-Object System.Collections.Generic.List[object]
    foreach ($story in @($Rejected | Select-Object -First 30)) {
        if ($null -eq $story) { continue }
        $scenarios = @(@($story.scenarios) | Where-Object { $_ } | ForEach-Object {
            [ordered]@{
                title = [string]$_.title
                given = @(@($_.given) | Where-Object { $_ } | ForEach-Object { [string]$_ })
                when  = @(@($_.when) | Where-Object { $_ } | ForEach-Object { [string]$_ })
                then  = @(@($_.then) | Where-Object { $_ } | ForEach-Object { [string]$_ })
            }
        })
        $title = [string]$story.title
        if ([string]::IsNullOrWhiteSpace($title)) { $title = [string]$story.want }
        $list.Add([ordered]@{
            id = [string]$story.id
            title = $title
            story = [string]$story.story
            scenarios = $scenarios
            qualityIssues = @(@($story.qualityIssues) | Where-Object { $_ } | ForEach-Object { [string]$_ })
        })
    }
    return [object[]]$list.ToArray()
}

# --- US rejetées par le PO (motif facultatif) : mémoire d'une analyse à la suivante ---
# Fonction (et non variable) : les runspaces des requêtes ne partagent pas les variables du script.
function Get-PoRejectReasons {
  return [ordered]@{
    scope   = 'hors périmètre'
    dup     = 'doublon'
    big     = 'trop gros'
    value   = 'pas de valeur'
    covered = 'déjà couvert ailleurs'
    other   = 'autre'
  }
}

function Get-StoryMatchKey {
    # Texte comparable : minuscules, sans accents ni ponctuation.
    param([string] $Text)
    $d = ([string]$Text).Normalize([Text.NormalizationForm]::FormD)
    $sb = New-Object System.Text.StringBuilder
    foreach ($c in $d.ToCharArray()) {
        if ([Globalization.CharUnicodeInfo]::GetUnicodeCategory($c) -ne [Globalization.UnicodeCategory]::NonSpacingMark) { [void]$sb.Append($c) }
    }
    return ((($sb.ToString().ToLowerInvariant()) -replace '[^a-z0-9]+', ' ').Trim())
}

function ConvertTo-PoRejections {
    # Contrôle strict de la liste reçue de l'interface : 30 au plus, titre et texte bornés, motif connu ou vide.
    param($Raw)
    $list = New-Object System.Collections.Generic.List[object]
    foreach ($r in @($Raw | Select-Object -First 30)) {
        if ($null -eq $r) { continue }
        $title = ([string]$r.title).Trim(); $story = ([string]$r.story).Trim()
        if (-not $title -and -not $story) { continue }
        if ($title.Length -gt 300) { $title = $title.Substring(0, 300) }
        if ($story.Length -gt 1000) { $story = $story.Substring(0, 1000) }
        $reason = ([string]$r.reason).Trim()
        if (-not (Get-PoRejectReasons).Contains($reason)) { $reason = '' }
        $list.Add([pscustomobject]@{ title = $title; story = $story; reason = $reason })
    }
    return [object[]]$list.ToArray()
}

function Get-PoRejectionPrompt {
    # Bloc ajouté à la demande IA : ce que le PO a déjà écarté, avec son motif.
    param($Rejections)
    $items = @($Rejections)
    if ($items.Count -eq 0) { return '' }
    $text = "`n`n=== US DÉJÀ REJETÉES PAR LE PRODUCT OWNER (ne les repropose pas, ni une variante qui en reprend le périmètre) ===`n"
    foreach ($r in $items) {
        $label = if ($r.reason) { (Get-PoRejectReasons)[[string]$r.reason] } else { 'sans motif précisé' }
        $what = if ($r.story) { [string]$r.story } else { [string]$r.title }
        $text += "- $what (motif : $label)`n"
    }
    return $text
}

# --- Couverture de la Feature : exigences numérotées, rattachement des US (champ covers) ---
function ConvertTo-StoryCovers {
    # Numéros d'exigences (entiers 1 à 50) lus dans la réponse de l'IA : « 2 », « E2 », sans doublon. Champ absent ou abîmé : liste vide.
    param($Raw)
    $out = New-Object System.Collections.Generic.List[int]
    foreach ($v in @($Raw | Select-Object -First 50)) {
        if ($null -eq $v -or $v -is [bool]) { continue }
        $text = ([string]$v).Trim() -replace '^(?i)E\s*', ''
        $n = 0
        if ($text -notmatch '^\d{1,3}(?:[.,]0+)?$') { continue }
        if (-not [int]::TryParse(($text -replace '[.,]0+$', ''), [ref]$n)) { continue }
        if ($n -ge 1 -and $n -le 50 -and -not $out.Contains($n)) { $out.Add($n) }
    }
    return [int[]]$out.ToArray()
}

function Get-RequirementsPrompt {
    # Bloc ajouté à la demande IA : exigences de la Feature numérotées, pour que chaque US dise lesquelles elle couvre.
    param($Requirements)
    $items = @($Requirements)
    if ($items.Count -eq 0) { return '' }
    $nl = "`n"
    $text = $nl + $nl + '=== EXIGENCES DE LA FEATURE (numérotées) ===' + $nl
    $k = 0
    foreach ($r in $items) { $k++; $text += "E${k} : $r" + $nl }
    $text += 'Pour chaque story, renseigne covers avec les numéros (entiers, sans le E) des exigences ci-dessus qu''elle couvre ; [] si aucune. Ne rattache pas une story à une exigence qu''elle ne traite pas réellement.' + $nl
    return $text
}

function Remove-PoRejectedStories {
    # Écarte les US dont le titre ou le texte reprend celui d'une US déjà rejetée par le PO.
    param($Stories, $Rejections)
    $keys = @{}
    foreach ($r in @($Rejections)) {
        foreach ($t in @([string]$r.title, [string]$r.story)) { $k = Get-StoryMatchKey $t; if ($k) { $keys[$k] = $true } }
    }
    $kept = New-Object System.Collections.Generic.List[object]; $dropped = 0
    foreach ($s in @($Stories)) {
        if ($null -eq $s) { continue }
        $hit = $false
        foreach ($t in @([string]$s.title, [string]$s.story)) { $k = Get-StoryMatchKey $t; if ($k -and $keys.ContainsKey($k)) { $hit = $true } }
        if ($hit) { $dropped += 1 } else { $kept.Add($s) }
    }
    return [pscustomobject]@{ kept = [object[]]$kept.ToArray(); dropped = $dropped }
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
            covers = @(ConvertTo-StoryCovers $storyObject.covers)
            notes = Get-CleanText $storyObject.notes
            sourceEvidence = @(Get-CleanList $storyObject.sourceEvidence)
            source = $Source
            quality = 'Générée par IA'
        }
    }

    return @($result)
}
