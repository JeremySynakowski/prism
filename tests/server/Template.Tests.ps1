. "$PSScriptRoot\TestHelpers.ps1"

# --- Fumée : chargement des fonctions du serveur
Assert-Equal 'Format-UserStory (existant)' (Format-UserStory 'client' 'payer' 'suivre ses achats') 'En tant que client, je veux payer, afin de suivre ses achats.'

# --- Tâche 2 : fonctions du template
Assert-Equal 'élision que + il' (Join-WithElision 'Étant donné que' 'il est connecté') "Étant donné qu'il est connecté"
Assert-Equal 'élision lorsque + une' (Join-WithElision 'Lorsque' 'une échéance échoue') "Lorsqu'une échéance échoue"
Assert-Equal 'pas d''élision devant consonne' (Join-WithElision 'Et que' 'le dossier est ouvert') 'Et que le dossier est ouvert'
Assert-Equal 'afin d''' (Join-WithElision 'Afin de' 'étaler mes dépenses') "Afin d'étaler mes dépenses"
Assert-Equal 'texte vide' (Join-WithElision 'En tant que' '') 'En tant que'

$s = Split-ScenarioStep 'Lorsque je valide'
Assert-True 'mot-clé Lorsque retiré' ($s.Kind -eq 'when' -and $s.Text -eq 'je valide')
$s = Split-ScenarioStep "Étant donné qu'il est connecté"
Assert-True 'Étant donné qu'' retiré' ($s.Kind -eq 'given' -and $s.Text -eq 'il est connecté')
$s = Split-ScenarioStep 'Quand il clique'
Assert-True 'Quand reconnu comme Lorsque' ($s.Kind -eq 'when' -and $s.Text -eq 'il clique')
$s = Split-ScenarioStep 'Et que le panier est rempli'
Assert-True 'Et que' ($s.Kind -eq 'and' -and $s.Text -eq 'le panier est rempli')
$s = Split-ScenarioStep '- le nom du client'
Assert-True 'sous-puce' ($s.Kind -eq 'sub' -and $s.Text -eq 'le nom du client')
$s = Split-ScenarioStep 'le client est connecté'
Assert-True 'sans mot-clé' ($s.Kind -eq '' -and $s.Text -eq 'le client est connecté')

# Étapes préfixées et regroupées dans une seule chaîne (Review Focus 1 et 2)
$raw = @([pscustomobject]@{ title = 'Scénario 1 : Payer'; given = @("Étant donné que le client est connecté`nEt que son panier dépasse 100 euros`nLorsque il choisit le paiement en trois fois`nAlors l'échéancier s'affiche"); when = @(); then = @() })
$sc = @(ConvertTo-StoryScenarios $raw)
Assert-Equal 'un scénario' $sc.Count 1
Assert-Equal 'titre sans préfixe Scénario n' $sc[0].title 'Payer'
Assert-Equal 'given réparti' (@($sc[0].given) -join '|') 'le client est connecté|son panier dépasse 100 euros'
Assert-Equal 'when réparti' (@($sc[0].when) -join '|') 'il choisit le paiement en trois fois'
Assert-Equal 'then réparti' (@($sc[0].then) -join '|') "l'échéancier s'affiche"

$raw = @([pscustomobject]@{ title = 'Générer'; given = @('connecté'); when = @('Lorsque je soumets'); then = @('Alors un PDF est généré contenant :', 'Et le nom du client', '- la période') })
$sc = @(ConvertTo-StoryScenarios $raw)
Assert-Equal 'then : résultat + sous-éléments' (@($sc[0].then) -join '|') 'un PDF est généré contenant :|le nom du client|la période'
Assert-Equal 'scénario vide ignoré' @(ConvertTo-StoryScenarios @([pscustomobject]@{ title = ''; given = @(); when = @(); then = @() })).Count 0

$sc = @(ConvertFrom-GherkinLines @("Étant donné que l'utilisateur est connecté", 'Quand il valide', 'Alors le dossier est clôturé') 'Cas nominal')
Assert-True 'conversion Gherkin ancien format' ($sc[0].title -eq 'Cas nominal' -and $sc[0].given[0] -eq "l'utilisateur est connecté" -and $sc[0].when[0] -eq 'il valide' -and $sc[0].then[0] -eq 'le dossier est clôturé')

Assert-Equal 'titre court' (Get-ShortTitle 'consulter la liste des déclarations reçues.') 'Consulter la liste des déclarations reçues'
$source = 'valider ' + ('la demande du client ' * 10)
$long = Get-ShortTitle $source
Assert-True 'titre ≤ 80 sans mot coupé' ($long.Length -le 80 -and $source.StartsWith($long.Substring(0, 1).ToLower() + $long.Substring(1) + ' '))
Assert-Equal 'liste nettoyée' (@(Get-CleanList @(' a ', '', $null, 'b')) -join '|') 'a|b'

$story = [pscustomobject]@{ title = 'Payer en trois fois'; context = 'Demande des clients'; role = 'client'; want = 'payer en trois fois'; benefit = 'étaler mes dépenses'; businessValue = ''; dependencies = @(); risks = @('Refus bancaire')
    scenarios = @([pscustomobject]@{ title = 'Choisir'; given = @('il a un panier de 150 euros'); when = @('il choisit le paiement en trois fois'); then = @('trois échéances s''affichent', 'chacune de 50 euros') })
    technicalInfo = @(); businessRules = @('Au-delà de 100 euros'); docLinks = @(); dashboardLinks = @() }
$text = Format-StoryTemplateText $story
Assert-True 'rendu texte : objectif élidé' ($text.Contains("En tant que client") -and $text.Contains("Afin d'étaler mes dépenses"))
Assert-True 'rendu texte : scénario' ($text.Contains('Scénario 1 : Choisir') -and $text.Contains("- Étant donné qu'il a un panier de 150 euros") -and $text.Contains('- Lorsque il choisit') -eq $false -and $text.Contains("- Lorsqu'il choisit le paiement en trois fois") -and $text.Contains("- Alors trois échéances s'affichent") -and $text.Contains('  - chacune de 50 euros'))
Assert-True 'rendu texte : sections vides conservées' ($text.Contains("Enjeux métier / Valeur Métier`nDépendances`nRisques`n- Refus bancaire"))

# --- Tâche 3 : contrôle qualité des scénarios
function New-TestStory($Scenarios) {
    [pscustomobject]@{ id = 'US-01'; title = 'Choisir le paiement'; story = ''; role = 'client'; want = 'choisir le paiement en trois fois lors de la validation de ma commande'; benefit = 'étaler mes dépenses'; scenarios = $Scenarios }
}
$good = @([pscustomobject]@{ title = 'Choisir'; given = @('le client valide une commande de 150 euros'); when = @('il choisit le paiement en trois fois'); then = @('trois échéances de 50 euros s''affichent') })
$gate = Invoke-StoryQualityGate @(New-TestStory $good) 'Paiement'
Assert-Equal 'scénario valide accepté' @($gate.accepted).Count 1
Assert-Equal 'story recomposée' $gate.accepted[0].story "En tant que client, je veux choisir le paiement en trois fois lors de la validation de ma commande, afin d'étaler mes dépenses."

function Get-Issues($Scenarios) { (@((Invoke-StoryQualityGate @(New-TestStory $Scenarios) 'Paiement').rejected)[0].qualityIssues) -join ' | ' }
Assert-True 'aucun scénario rejeté' ((Get-Issues @()) -match "aucun scénario d'acceptation")
Assert-True 'sans Lorsque rejeté' ((Get-Issues @([pscustomobject]@{ title = 'X'; given = @('a'); when = @(); then = @('b est affiché') })) -match 'scénario 1 : étape Lorsque absente')
Assert-True 'sans Alors rejeté' ((Get-Issues @([pscustomobject]@{ title = 'X'; given = @('a'); when = @('il valide'); then = @() })) -match 'scénario 1 : étape Alors absente')
Assert-True 'sans titre rejeté' ((Get-Issues @([pscustomobject]@{ title = ''; given = @('a'); when = @('il valide'); then = @('b est affiché') })) -match 'scénario 1 : titre absent')
Assert-True 'Lorsque recopiant la story rejeté' ((Get-Issues @([pscustomobject]@{ title = 'X'; given = @('a'); when = @('choisir le paiement en trois fois lors de la validation de ma commande'); then = @('b est affiché') })) -match 'le Lorsque recopie la User Story')
Assert-True 'Alors générique rejeté' ((Get-Issues @([pscustomobject]@{ title = 'X'; given = @('a'); when = @('il valide'); then = @('le résultat attendu correspondant au besoin est obtenu') })) -match 'le Alors est générique')

# Consultation des US rejetées : forme renvoyée à l'interface, 30 au plus
$rej = @((Invoke-StoryQualityGate @(New-TestStory @()) 'Paiement').rejected)
$view = @(Get-QualityRejectedStories $rej)
Assert-Equal 'US rejetée : une entrée renvoyée' $view.Count 1
Assert-True 'US rejetée : texte et motifs conservés' ($view[0].story -match '^En tant que' -and ($view[0].qualityIssues -join ' ') -match "aucun scénario d'acceptation")
Assert-Equal 'US rejetée : scénarios en tableau' @($view[0].scenarios).Count 0
$many = 1..40 | ForEach-Object { [pscustomobject]@{ id = "US-$_"; title = "T$_"; story = 'En tant que a, je veux b, afin de c.'; scenarios = @([pscustomobject]@{ title = 'x'; given = @('g'); when = @(); then = @('t') }); qualityIssues = @('étape Lorsque absente') } }
$viewMany = @(Get-QualityRejectedStories $many)
Assert-Equal 'US rejetées : plafonnées à 30' $viewMany.Count 30
Assert-Equal 'US rejetée : scénario aplati (Lorsque vide)' @($viewMany[0].scenarios[0].when).Count 0
Assert-Equal 'US rejetée : sans rejet, liste vide' @(Get-QualityRejectedStories @()).Count 0

# --- Tâche 4 : moteur local
$local = @(Build-LocalStories 'Demande de congés' "Le salarié doit pouvoir saisir une demande de congés en indiquant la date de début et la date de fin.`nLe manager reçoit une notification et peut valider ou refuser la demande." @())
Assert-True 'moteur local : au moins une US' ($local.Count -ge 1)
$u = $local[0]
Assert-True 'moteur local : titre et objectif' ($u.title -and $u.role -and $u.want -and $u.benefit)
Assert-True 'moteur local : scénario complet sans mot-clé' (@($u.scenarios).Count -eq 1 -and $u.scenarios[0].title -eq 'Cas nominal' -and @($u.scenarios[0].when).Count -eq 1 -and $u.scenarios[0].when[0] -notmatch '^(?i)(Quand|Lorsque)\b')
Assert-True 'moteur local : règle métier source' (@($u.businessRules).Count -eq 1)
Assert-True 'moteur local : sections vides' ($u.context -eq '' -and @($u.risks).Count -eq 0 -and @($u.docLinks).Count -eq 0)
$gate = Invoke-StoryQualityGate $local 'Demande de congés'
Assert-Equal 'moteur local : US acceptées par le contrôle qualité' @($gate.accepted).Count $local.Count

# --- Couverture de la Feature : exigences numérotées et rattachement des US (champ covers)
$descCov = "Le salarié doit pouvoir saisir une demande de congés en indiquant la date de début et la date de fin.`nLe manager reçoit une notification et peut valider ou refuser la demande."
$reqs = @(Get-FeatureRequirements 'Demande de congés' $descCov @())
Assert-True 'couverture : exigences extraites de la description (même extraction que le moteur local)' ($reqs.Count -ge 2) "-> $($reqs.Count)"
Assert-Equal 'couverture : exigences identiques à Extract-Requirements' ($reqs -join '|') ((@(Extract-Requirements 'Demande de congés' $descCov)) -join '|')
$localCov = @(Build-LocalStories 'Demande de congés' $descCov @())
Assert-True 'couverture : chaque US du moteur local porte covers = numéro (1..n) de son exigence' ($localCov.Count -ge 2 -and @($localCov | Where-Object { @($_.covers).Count -eq 1 -and $_.covers[0] -ge 1 -and $_.covers[0] -le $reqs.Count }).Count -eq $localCov.Count -and $localCov[0].covers[0] -eq 1 -and $localCov[1].covers[0] -eq 2)
$ctl = @(ConvertTo-FeatureRequirements @('  Exigence A  ', $null, ('x' * 900)) )
Assert-True 'couverture : exigences reçues contrôlées (rognées, positions gardées)' ($ctl.Count -eq 3 -and $ctl[0] -eq 'Exigence A' -and $ctl[1] -eq '' -and $ctl[2].Length -eq 600) "-> $($ctl.Count) : $($ctl -join '|')"
Assert-Equal 'couverture : 20 exigences au plus' @(ConvertTo-FeatureRequirements (1..40 | ForEach-Object { "R$_" })).Count 20
Assert-Equal 'couverture : entrée absente = liste vide' @(ConvertTo-FeatureRequirements $null).Count 0
Assert-Equal 'couverture : numéros lus (« E2 », texte, hors bornes, doublons)' ((@(ConvertTo-StoryCovers @(2, 'E3', 'x', 0, 99, 2, -1, 3.0))) -join ',') '2,3'
Assert-Equal 'couverture : covers absent = vide' @(ConvertTo-StoryCovers $null).Count 0
$pr = Get-RequirementsPrompt @('Saisir une demande', 'Valider une demande')
Assert-True 'couverture : consigne IA numérote les exigences et demande covers' ($pr.Contains('E1 : Saisir une demande') -and $pr.Contains('E2 : Valider une demande') -and $pr.Contains('covers'))
Assert-Equal 'couverture : sans exigence, pas de consigne' (Get-RequirementsPrompt @()) ''

# --- Tâche 5 : schéma, consignes et normalisation
$schema = Get-StorySchemaJson | ConvertFrom-Json
$item = $schema.properties.stories.items
$expected = 'title,context,role,want,benefit,businessValue,dependencies,risks,scenarios,technicalInfo,businessRules,docLinks,dashboardLinks,invest,sourceEvidence,notes,covers'
Assert-Equal 'schéma : champs du template' (@($item.properties.PSObject.Properties.Name) -join ',') $expected
function Test-StrictSchema($Node) {
    if ($Node.type -eq 'object') {
        $props = @($Node.properties.PSObject.Properties.Name)
        if ($Node.additionalProperties -ne $false) { return $false }
        if ((@($Node.required) -join ',') -ne ($props -join ',')) { return $false }
        foreach ($p in $props) { if (-not (Test-StrictSchema $Node.properties.$p)) { return $false } }
    }
    if ($Node.type -eq 'array') { return (Test-StrictSchema $Node.items) }
    return $true
}
Assert-True 'schéma strict (required complets, additionalProperties false)' (Test-StrictSchema $schema)
Assert-True 'schéma : covers = entiers (exigences de la Feature)' ($item.properties.covers.type -eq 'array' -and $item.properties.covers.items.type -eq 'integer')
$instructions = Get-StoryInstructions
Assert-True 'consignes : template et mots-clés' ($instructions.Contains('TEMPLATE US') -and $instructions.Contains('Lorsque') -and $instructions.Contains('laisse-le vide'))
Assert-True 'consignes : plus de format Quand' (-not $instructions.Contains('« Quand ... »'))

$ai = [pscustomobject]@{ stories = @(
    [pscustomobject]@{ title = ''; context = 'Les clients demandent à étaler leurs paiements.'; role = 'le client'; want = 'Je veux choisir le paiement en trois fois lors de la validation de ma commande'; benefit = 'afin d''étaler mes dépenses'; businessValue = 'Hausse du panier moyen'; dependencies = @(); risks = @('Refus bancaire', '')
        scenarios = @([pscustomobject]@{ title = 'Choisir'; given = @('Étant donné que le client valide une commande de 150 euros'); when = @('Lorsque il choisit le paiement en trois fois'); then = @('Alors trois échéances s''affichent') })
        technicalInfo = @(); businessRules = @('Au-delà de 100 euros'); docLinks = @(); dashboardLinks = @()
        invest = [pscustomobject]@{ Independent = $true; Negotiable = $true; Valuable = $true; Estimable = $true; Small = $true; Testable = $true }
        sourceEvidence = @('regles.pdf'); notes = 'INVEST — Independent : true — livrable seul' }) }
$n = @(Normalize-AiStories $ai 'Paiement' 'IA')
Assert-Equal 'normalisation : une US' $n.Count 1
Assert-Equal 'normalisation : rôle sans article' $n[0].role 'client'
Assert-Equal 'normalisation : want sans « je veux »' $n[0].want 'choisir le paiement en trois fois lors de la validation de ma commande'
Assert-Equal 'normalisation : titre de repli' $n[0].title 'Choisir le paiement en trois fois lors de la validation de ma commande'
Assert-Equal 'normalisation : story' $n[0].story "En tant que client, je veux choisir le paiement en trois fois lors de la validation de ma commande, afin d'étaler mes dépenses."
Assert-Equal 'normalisation : étapes sans mot-clé' $n[0].scenarios[0].when[0] 'il choisit le paiement en trois fois'
Assert-Equal 'normalisation : liste nettoyée' (@($n[0].risks) -join '|') 'Refus bancaire'
Assert-Equal 'normalisation : sources' (@($n[0].sourceEvidence) -join '|') 'regles.pdf'
Assert-Equal 'normalisation : covers absent = vide (ancienne réponse)' @($n[0].covers).Count 0
$ai.stories[0] | Add-Member -NotePropertyName covers -NotePropertyValue @(2, 'E1', 2, 0) -Force
$nc = @(Normalize-AiStories $ai 'Paiement' 'IA')
Assert-Equal 'normalisation : covers gardé (entiers positifs, sans doublon)' (@($nc[0].covers) -join ',') '2,1'

$ai.stories[0].scenarios = @()
$n = @(Normalize-AiStories $ai 'Paiement' 'IA')
Assert-True 'normalisation : scénario de repli si aucun scénario exploitable' (@($n[0].scenarios).Count -eq 1 -and @($n[0].scenarios[0].when).Count -eq 1 -and @($n[0].scenarios[0].then).Count -eq 1)

# --- Revue finale : réponses IA imparfaites et scénarios multiples
function New-AiStory($Scenarios) {
    [pscustomobject]@{ stories = @([pscustomobject]@{ title = 'Payer'; context = ''; role = 'client'; want = 'choisir le paiement en trois fois lors de la validation de ma commande'; benefit = 'étaler mes dépenses'; businessValue = ''; dependencies = @(); risks = @()
        scenarios = $Scenarios; technicalInfo = @(); businessRules = @(); docLinks = @(); dashboardLinks = @()
        invest = [pscustomobject]@{ Independent = $true; Negotiable = $true; Valuable = $true; Estimable = $true; Small = $true; Testable = $true }; sourceEvidence = @(); notes = '' }) }
}
$good = [pscustomobject]@{ title = 'Choisir'; given = @('le panier dépasse 100 euros'); when = @('il choisit le paiement en trois fois'); then = @('trois échéances s''affichent', 'avec mes coordonnées (nom, adresse…)') }
$noWhen = [pscustomobject]@{ title = 'Incomplet'; given = @('a'); when = @(); then = @('b est affiché') }
$n = @(Normalize-AiStories (New-AiStory @($good, $noWhen)) 'Paiement' 'IA')
Assert-Equal 'scénario inexploitable écarté, bon scénario gardé' @($n[0].scenarios).Count 1
$gate = Invoke-StoryQualityGate $n 'Paiement'
Assert-Equal 'US gardée malgré « … » légitime dans un sous-élément' @($gate.accepted).Count 1
$noGiven = [pscustomobject]@{ title = 'Sans précondition'; given = @(); when = @('il choisit le paiement en trois fois'); then = @('trois échéances s''affichent') }
$gate = Invoke-StoryQualityGate @(Normalize-AiStories (New-AiStory @($noGiven)) 'Paiement' 'IA') 'Paiement'
Assert-Equal 'US gardée sans « Étant donné que » (règle de remplissage)' @($gate.accepted).Count 1
$noTitle = [pscustomobject]@{ title = ''; given = @('a'); when = @('il valide la commande'); then = @('la commande est enregistrée') }
$n = @(Normalize-AiStories (New-AiStory @($good, $noTitle)) 'Paiement' 'IA')
Assert-Equal 'titre de scénario vide : « Cas n »' $n[0].scenarios[1].title 'Cas 2'
$copy = [pscustomobject]@{ title = 'Copie'; given = @('a'); when = @('choisir le paiement en trois fois lors de la validation de ma commande'); then = @('b est affiché') }
$n = @(Normalize-AiStories (New-AiStory @($copy, $good)) 'Paiement' 'IA')
Assert-True 'Lorsque recopiant la story : scénario écarté, US gardée' (@($n[0].scenarios).Count -eq 1 -and $n[0].scenarios[0].title -eq 'Choisir' -and @((Invoke-StoryQualityGate $n 'Paiement').accepted).Count -eq 1)
$packed = @([pscustomobject]@{ title = 'Ancien'; given = @("Étant donné que A`nQuand B`nAlors C`nÉtant donné que D`nQuand E`nAlors F"); when = @(); then = @() })
$sc = @(ConvertTo-StoryScenarios $packed)
Assert-True 'deux scénarios regroupés : séparés' ($sc.Count -eq 2 -and (@($sc[0].given) -join '|') -eq 'A' -and (@($sc[0].then) -join '|') -eq 'C' -and (@($sc[1].given) -join '|') -eq 'D' -and (@($sc[1].when) -join '|') -eq 'E' -and (@($sc[1].then) -join '|') -eq 'F')
$instr = Get-StoryInstructions
Assert-True 'consignes restaurées (spec §4.1)' ($instr.Contains('revue de chaque paire') -and $instr.Contains('indique false') -and $instr.Contains('numéros isolés') -and $instr.Contains('jamais « le utilisateur »') -and $instr.Contains('étapes des scénarios'))

# --- Correctif : titres de repli
Assert-Equal 'titre court : « que » grammatical retiré' (Get-ShortTitle 'que le système calcule les cotisations') 'Le système calcule les cotisations'
Assert-Equal 'titre court : « qu'' » retiré' (Get-ShortTitle "qu'une alerte soit envoyée au gestionnaire") 'Une alerte soit envoyée au gestionnaire'
$t = Get-ShortTitle 'le calcul annuel des cotisations à compter de 2026 exonère les cotisations des exploitants éligibles'
Assert-True 'titre coupé : ne finit pas sur un mot vide' ($t.Length -le 80 -and $t -notmatch '(?i)\s(de|des|du|la|le|les|à|au|aux|et|ou|en|pour|par|sur|avec|un|une|d''|l'')$') "-> « $t »"

# --- Fiche de cadrage Discovery (exemple livré) : texte envoyé au découpage, comme js/discovery.js (discText)
$fiche = ([IO.File]::ReadAllText((Join-Path $Root 'exemples\fiche-cadrage-paiement-fractionne.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json).fiches[0]
function Format-FicheList([string] $Text) { return (@($Text -split "`r?`n" | Where-Object { $_.Trim() } | ForEach-Object { '- ' + $_.Trim() }) -join "`n") }
$sections = @("Problème`n$($fiche.problem)", "Persona`n$($fiche.persona)", "Résultat visé`n$($fiche.outcome)", "Solution retenue`n$($fiche.solution)")
$avec = ($sections + @("Comportements attendus`n$(Format-FicheList $fiche.behaviors)", "Hors périmètre`n$(Format-FicheList $fiche.outOfScope)", "Critères de succès`n$(Format-FicheList $fiche.success)")) -join "`n`n"
$sans = ($sections + @("Hors périmètre`n$(Format-FicheList $fiche.outOfScope)", "Critères de succès`n$(Format-FicheList $fiche.success)")) -join "`n`n"
$us = @(Build-LocalStories 'Paiement fractionné' $avec @())
$titres = (@($us | ForEach-Object { $_.title }) -join ' | ')
Assert-True 'fiche de cadrage : le moteur local tire des US des comportements attendus' ($us.Count -ge 5 -and $titres -match '(?i)échéancier' -and $titres -match '(?i)rappel') "-> $($us.Count) US : $titres"
Assert-True 'fiche de cadrage sans comportements attendus : aucune exigence (raison de la rubrique)' (@(Build-LocalStories 'Paiement fractionné' $sans @()).Count -eq 0)

# --- Synchronisation entre postes (moteur\Synchro.ps1) : dossier, en-tête, écriture conditionnelle et atomique
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('opo-sync-' + [guid]::NewGuid().ToString('N'))
$od = Join-Path $tmp 'OneDrive'; [void][IO.Directory]::CreateDirectory($od)
$app = Join-Path $tmp 'Prism'; [void][IO.Directory]::CreateDirectory($app)
try {
    function Get-SyncFolderError([string] $P) { try { [void](Resolve-SyncFolder $P $app @($od)); return '' } catch { return $_.Exception.Message } }
    Assert-True 'synchro : chemin relatif refusé' ((Get-SyncFolderError 'OneDrive\Prism') -match 'chemin complet')
    Assert-True 'synchro : chemin réseau refusé' ((Get-SyncFolderError '\\serveur\partage\Prism') -match 'chemin complet')
    Assert-True 'synchro : racine d''un lecteur refusée' ((Get-SyncFolderError 'C:\') -match 'racine')
    Assert-True 'synchro : dossier de Prism refusé' ((Get-SyncFolderError (Join-Path $app 'js')) -match 'Prism')
    Assert-True 'synchro : dossier inexistant hors OneDrive refusé' ((Get-SyncFolderError (Join-Path $tmp 'ailleurs')) -match "n'existe pas")
    $made = Resolve-SyncFolder (Join-Path $od 'Prism') $app @($od)
    Assert-True 'synchro : dossier inexistant sous OneDrive créé' ((Test-Path -LiteralPath $made -PathType Container) -and $made -eq (Join-Path $od 'Prism')) $made
    Assert-Equal 'synchro : chemin normalisé (guillemets, ..)' (Resolve-SyncFolder ('"' + $od + '\Prism\..\Prism\"') $app @($od)) (Join-Path $od 'Prism')
    Assert-Equal 'synchro : chemin vide = désactivée' (Resolve-SyncFolder '  ' $app @($od)) ''

    $text = '{"app":"outil-po","kind":"synchro","version":2,"rev":"rev-0001","parentRev":null,"device":{"id":"d","name":"Poste \"state\":"},"savedAt":"2026-10-22T08:00:00.000Z","state":{"local":{"state":1},"titre":"été"}}'
    $h = Get-SyncHeader $text
    Assert-True 'synchro : en-tête lu sans analyser l''état' ($h.rev -eq 'rev-0001' -and $h.device.name -eq 'Poste "state":')
    Assert-True 'synchro : autre fichier refusé' ($null -eq (Get-SyncHeader '{"app":"outil-po","state":{}}') -and $null -eq (Get-SyncHeader '{"app":"outil-po","kind":"synchro","rev":"x y","state":{}}'))

    $file = Join-Path $made 'prism-synchro.json'
    $r = Save-SyncState $made $text ''
    Assert-True 'synchro : premier fichier écrit tel quel (UTF-8 sans BOM)' ($r.ok -and [IO.File]::ReadAllBytes($file)[0] -eq 0x7B -and [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8) -eq $text)
    $text2 = $text.Replace('"rev":"rev-0001","parentRev":null', '"rev":"rev-0002","parentRev":"rev-0001"').Replace('"state":1', '"state":2')
    $r = Save-SyncState $made $text2 'rev-autre'
    Assert-True 'synchro : version attendue différente (409), fichier intact' (-not $r.ok -and $r.status -eq 409 -and $r.rev -eq 'rev-0001' -and [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8) -eq $text)
    $r = Save-SyncState $made $text2 'rev-0001'
    Assert-True 'synchro : version attendue, fichier remplacé sans fichier temporaire' ($r.ok -and [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8) -eq $text2 -and @(Get-ChildItem -LiteralPath $made -Filter '*.tmp' -Force).Count -eq 0)
    Assert-Equal 'synchro : en-tête relu dans le fichier' (Read-SyncHeaderFromFile $file).rev 'rev-0002'
    Assert-Equal 'synchro : contenu non conforme refusé (400)' (Save-SyncState $made '{"pas":"synchro"}' 'rev-0002').status 400

    $c = Save-SyncConflictCopy $made $text
    $copy = Join-Path (Join-Path $made 'conflits') $c.name
    Assert-True 'synchro : copie dans conflits, nommée d''après le poste' ($c.ok -and $c.name -match '^prism-Poste-state-\d{8}-\d{6}\.json$' -and [IO.File]::ReadAllText($copy, [Text.Encoding]::UTF8) -eq $text) $c.name
    Assert-True 'synchro : deux copies la même seconde, noms distincts' ((Save-SyncConflictCopy $made $text).name -ne $c.name)

    # Équipes : un fichier par équipe, registre des équipes
    Assert-Equal 'synchro : équipe d''origine, fichier d''origine' (Get-SyncFileName '') 'prism-synchro.json'
    Assert-Equal 'synchro : autre équipe, fichier à son identifiant' (Get-SyncFileName 'abc123') 'prism-synchro-abc123.json'
    $badTeam = try { [void](Get-SyncFileName '..\x'); '' } catch { $_.Exception.Message }
    Assert-True 'synchro : identifiant d''équipe invalide refusé' ($badTeam -match 'Équipe inconnue')
    $r = Save-SyncState $made $text '' 'abc123'
    Assert-True 'synchro : état d''une équipe écrit dans son fichier, celui d''origine intact' ($r.ok -and [IO.File]::ReadAllText((Join-Path $made 'prism-synchro-abc123.json'), [Text.Encoding]::UTF8) -eq $text -and (Read-SyncHeaderFromFile $file).rev -eq 'rev-0002')
    Assert-Equal 'synchro : registre absent' (Get-SyncTeamsJson $made) '{"ok":true,"exists":false,"teams":[]}'
    $teams = '{"app":"outil-po","kind":"equipes","teams":[{"id":"","name":"Équipe Scrum","at":1}]}'
    Assert-True 'synchro : registre conforme accepté, autre texte refusé' ((Test-SyncTeamsText $teams) -and -not (Test-SyncTeamsText '{"app":"outil-po","kind":"equipes","teams":3}') -and -not (Test-SyncTeamsText '{"teams":[]}'))
    [IO.File]::WriteAllText((Join-Path $made 'prism-equipes.json'), $teams, $Utf8NoBom)
    $tj = (Get-SyncTeamsJson $made) | ConvertFrom-Json
    Assert-True 'synchro : registre relu, une seule équipe gardée en tableau' ($tj.exists -and @($tj.teams).Count -eq 1 -and (Get-SyncTeamsJson $made).Contains('"teams":[{') -and $tj.teams[0].name -eq 'Équipe Scrum')

    [IO.File]::WriteAllText($file, 'corrompu', $Utf8NoBom)
    $r = Save-SyncState $made $text 'rev-0002'
    Assert-True 'synchro : fichier illisible mis de côté dans conflits, puis remplacé' ($r.ok -and [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8) -eq $text -and @(Get-ChildItem -LiteralPath (Join-Path $made 'conflits') -Filter 'prism-illisible-*').Count -eq 1)

    $cfg = Join-Path $tmp 'cfg\synchro.json'
    Save-SyncConfig $cfg $made
    Assert-Equal 'synchro : dossier mémorisé et relu' (Read-SyncConfig $cfg) $made
    Assert-Equal 'synchro : sans configuration, désactivée' (Read-SyncConfig (Join-Path $tmp 'absent.json')) ''
} finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }

# --- US rejetées par le PO : forme, texte envoyé à l'IA, filtre à la relance
$rej = @(ConvertTo-PoRejections @(
    [pscustomobject]@{ title = 'Payer par virement'; story = 'En tant que client, je veux payer par virement, afin de régler.'; reason = 'big' },
    [pscustomobject]@{ title = 'Exporter'; story = ''; reason = 'inconnu' },
    [pscustomobject]@{ title = ''; story = ''; reason = 'dup' },
    $null))
Assert-Equal 'rejets PO : entrées vides ignorées' $rej.Count 2
Assert-Equal 'rejets PO : motif connu gardé' $rej[0].reason 'big'
Assert-Equal 'rejets PO : motif inconnu vidé' $rej[1].reason ''
Assert-Equal 'rejets PO : liste absente' @(ConvertTo-PoRejections $null).Count 0
Assert-Equal 'rejets PO : 30 au plus' @(ConvertTo-PoRejections @(1..40 | ForEach-Object { [pscustomobject]@{ title = "US $_"; story = ''; reason = '' } })).Count 30
$prompt = Get-PoRejectionPrompt $rej
Assert-True 'rejets PO : texte IA avec le motif' ($prompt -like '*Payer par virement*motif : trop gros*' -and $prompt -like '*sans motif précisé*')
Assert-Equal 'rejets PO : rien à dire sans rejet' (Get-PoRejectionPrompt @()) ''
$cand = @(
    [pscustomobject]@{ title = 'Payer par Virement !'; story = 'autre texte' },
    [pscustomobject]@{ title = 'Suivre mes échéances'; story = 'En tant que client, je veux suivre mes échéances' }
)
$res = Remove-PoRejectedStories $cand $rej
Assert-Equal 'rejets PO : US déjà rejetée écartée (casse et ponctuation ignorées)' $res.dropped 1
Assert-Equal 'rejets PO : les autres US restent' (@($res.kept) | ForEach-Object { $_.title }) 'Suivre mes échéances'
Assert-Equal 'rejets PO : accents ignorés' (Get-StoryMatchKey 'Régler à l''échéance') 'regler a l echeance'

# --- Relais Jira : adresse reconstruite à partir du chemin vérifié (#191)
Assert-Equal 'relais : chemin simple' (Get-JiraRelayTarget '/jira/rest/api/3/issue/PAY-10/changelog') '/rest/api/3/issue/PAY-10/changelog'
Assert-Equal 'relais : API Agile' (Get-JiraRelayTarget '/jira/rest/agile/1.0/board/7/sprint?state=active,future') '/rest/agile/1.0/board/7/sprint?state=active%2Cfuture'
Assert-Equal 'relais : JQL encodée gardée à l''identique (espaces, guillemets, « + » littéral)' (Get-JiraRelayTarget '/jira/rest/api/3/search/jql?jql=project%20%3D%20%22PAY%22%20AND%20summary~%22C%2B%2B%22&maxResults=100') '/rest/api/3/search/jql?jql=project%20%3D%20%22PAY%22%20AND%20summary~%22C%2B%2B%22&maxResults=100'
Assert-Equal 'relais : « + » de formulaire gardé' (Get-JiraRelayTarget '/jira/rest/api/3/search/jql?jql=project+%3D+PAY') '/rest/api/3/search/jql?jql=project+%3D+PAY'
Assert-Equal 'relais : caractères bruts réencodés' (Get-JiraRelayTarget '/jira/rest/api/3/search/jql?jql=statut = "Terminé"&fields=summary,status') '/rest/api/3/search/jql?jql=statut%20%3D%20%22Termin%C3%A9%22&fields=summary%2Cstatus'
Assert-Equal 'relais : paramètre sans valeur et & vide' (Get-JiraRelayTarget '/jira/rest/api/3/myself?expand&&x=1') '/rest/api/3/myself?expand&x=1'
foreach ($bad in @('/jira/rest/api/3/../2/issue/PAY-1', '/jira/rest/api/3/%2e%2e/2/issue/PAY-1', '/jira/rest/api/3/%2E%2E/2/issue/PAY-1',
                   '/jira/rest/api/3/.%2e/2/issue', '/jira/rest/api/3/./issue/PAY-1', '/jira/rest/api/3/issue%2f..%2f..%2f2/x',
                   '/jira/rest/api/3/issue\..\..\2', '/jira/rest/api/3/issue/%5c..', '/jira/rest/api/3/%252e%252e/2', '/jira/rest/api/3/..',
                   '/jira/rest/api/3/issue/PAY-1%00', '/jira/rest/api/2/issue/PAY-1', '/jira/wiki/rest/api/content', '/jira/secure/Dashboard.jspa',
                   '/jira/REST/API/3/myself', '/jira/rest/api/30/myself', '/api/jira/login', 'http://evil/jira/rest/api/3/myself', '', $null)) {
    Assert-True "relais : « $bad » refusé" ($null -eq (Get-JiraRelayTarget $bad))
}

# --- Pièces jointes : le token ne part que vers le site Jira de la session (#191)
$site = 'https://acme.atlassian.net'
Assert-True 'pièce jointe : site Jira accepté' (Test-AttachmentUrl 'https://acme.atlassian.net/rest/api/3/attachment/content/10001' $site)
Assert-True 'pièce jointe : casse de l''hôte ignorée' (Test-AttachmentUrl 'https://ACME.atlassian.net/secure/attachment/1/a.txt' $site)
Assert-True 'pièce jointe : faux Jira des tests (http, même origine)' (Test-AttachmentUrl 'http://127.0.0.1:5000/attach/1' 'http://127.0.0.1:5000')
foreach ($bad in @('http://acme.atlassian.net/rest/api/3/attachment/content/1', 'https://evil.example.com/a.txt', 'https://acme.atlassian.net.evil.com/a',
                   'https://evil.atlassian.net/a', 'https://acme.atlassian.net:8443/a', 'https://user:pw@acme.atlassian.net/a', 'ftp://acme.atlassian.net/a',
                   'file:///C:/Windows/win.ini', '/relative/a.txt', 'pas une adresse', '')) {
    Assert-True "pièce jointe : « $bad » sans token" (-not (Test-AttachmentUrl $bad $site))
}
Assert-True 'pièce jointe : autre port que le faux Jira refusé' (-not (Test-AttachmentUrl 'http://127.0.0.1:5001/attach/1' 'http://127.0.0.1:5000'))
Assert-True 'pièce jointe : localhost n''est pas 127.0.0.1' (-not (Test-AttachmentUrl 'http://localhost:5000/attach/1' 'http://127.0.0.1:5000'))
Assert-Equal 'pièce jointe : adresse relative rattachée au site' (Resolve-AttachmentUrl '/secure/attachment/1/a.txt' $site) 'https://acme.atlassian.net/secure/attachment/1/a.txt'
Assert-Equal 'pièce jointe : adresse absolue gardée' (Resolve-AttachmentUrl 'https://evil.example.com/a' $site) 'https://evil.example.com/a'
Assert-True 'pièce jointe : hors site, aucun téléchargement' ($null -eq (Download-Attachment ([pscustomobject]@{ filename = 'a.txt'; content = 'https://evil.example.com/a.txt' }) $site @{ Authorization = 'Basic x' } ([IO.Path]::GetTempPath())))

# --- Politique de sécurité du contenu (#191)
$csp = Get-ContentSecurityPolicy "<head><script>alert(1)</script></head><body><script src=`"js/a.js`"></script><script>window.K = 'é';</script></body>"
$sha = [Security.Cryptography.SHA256]::Create()
$h1 = [Convert]::ToBase64String($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes('alert(1)')))
$h2 = [Convert]::ToBase64String($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes("window.K = 'é';")))
Assert-True 'CSP : empreinte de chaque script en ligne, rien d''autre' ($csp -like "*script-src 'self' 'sha256-$h1' 'sha256-$h2';*" -and ([regex]::Matches($csp, 'sha256-')).Count -eq 2) $csp
foreach ($part in @("default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'", "connect-src 'self' data:", "img-src 'self' data: blob:")) {
    Assert-True "CSP : $part" ($csp.Contains($part)) $csp
}
Assert-True 'CSP : ni unsafe-eval ni unsafe-inline pour les scripts' ($csp -notmatch 'unsafe-eval' -and ($csp -split ';' | Where-Object { $_ -match 'script-src' }) -notmatch 'unsafe-inline')

Complete-Tests
