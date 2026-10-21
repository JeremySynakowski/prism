# Template — Template US de l'équipe : formulation de la story, élisions, scénarios Gherkin, titre court, texte du template.
# Partie du moteur de découpage INVEST, chargée par Moteur.ps1.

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
