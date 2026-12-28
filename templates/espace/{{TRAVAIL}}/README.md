<!-- si:dossiers-jumeaux -->
# Code et données

Ce dossier ne contient que ce qui s'exécute : scripts, notebooks, données, sorties, dépôts Git. Les consignes, les corrigés et les notes sont dans `{{NOTES_REL}}/`, **au même chemin** :

```text
{{NOTES_REL}}/<CODE>/<ACTIVITÉ>/<ACTIVITÉ>03/   sujet.pdf, notes.md
{{TRAVAIL}}/<CODE>/<ACTIVITÉ>/<ACTIVITÉ>03/     script.R, mesures.csv
```

- Un dossier par {{UNITE}}, nommé par son code officiel s'il existe. Activités prévues : {{ACTIVITES}}, numérotées sur deux chiffres.
- Créer le dossier d'une séance seulement quand il y a du code ou des données à y mettre, sous le même nom que dans `{{NOTES_REL}}/`.
- Aucun PDF, document de bureautique ni note ici, sauf une sortie de script, un projet rendu ou un dépôt Git, qui restent entiers.

Chaque document durable s'indexe dans `{{CADRE}}/Index-correspondances.md`, section « Ressources associées ».
<!-- fin:dossiers-jumeaux -->
<!-- si:!dossiers-jumeaux -->
# Fichiers de travail

Un dossier par {{UNITE}}, nommé par son code officiel s'il existe (sinon un nom court et stable) : `{{TRAVAIL}}/<CODE>/`.

## Organisation d'un dossier

```text
<CODE>/
├── README.md        nom complet, alias, liens utiles (facultatif)
├── <ACTIVITÉ>/<ACTIVITÉ><NN>/   une séance numérotée sur deux chiffres
├── Ressources/      documents transversaux, indexés en entier
└── _temp/           fichiers jetables
```

Activités prévues : {{ACTIVITES}}. Exemple : `{{ACTIVITE_EXEMPLE}}`. Ne créer que les sous-dossiers réellement utiles et conserver les noms de fichiers transmis.

<!-- si:supports-zotero -->
Les supports de cours (diaporamas, polycopiés, chapitres, articles) ne vont pas ici : ils se rangent dans Zotero.

<!-- fin:supports-zotero -->
Chaque document durable ajouté ici s'indexe dans `{{CADRE}}/Index-correspondances.md`, section « Ressources associées ».
<!-- fin:!dossiers-jumeaux -->
