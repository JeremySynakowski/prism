# =====================================================================
#  Moteur de découpage INVEST (issu de Jira INVEST Splitter V3.8)
#  Bibliothèque de fonctions chargée par serveur-prism.ps1 :
#  lecture de la Feature Jira (GET), extraction documentaire, appel IA
#  (OpenAI, OpenRouter, Anthropic Claude), moteur local de secours,
#  contrôle qualité et template US de l'équipe.
#  Ce fichier ne démarre aucun serveur : il charge les modules ci-dessous.
# =====================================================================

$EngineModules = @(
    'Commun'       # encodages, réponses HTTP
    'Jira'         # lecture seule de Jira Cloud, token mémorisé
    'Documents'    # extraction du texte des pièces jointes
    'Template'     # template US de l'équipe, scénarios Gherkin
    'MoteurLocal'  # découpage sans IA
    'IA'           # appels aux fournisseurs d'IA
    'Qualite'      # normalisation et contrôle qualité
    'Requetes'     # API du découpage
    'Synchro'      # synchronisation entre postes (dossier OneDrive)
)
foreach ($module in $EngineModules) { . (Join-Path $PSScriptRoot "$module.ps1") }
