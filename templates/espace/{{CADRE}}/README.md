# Cadre — {{TITRE}}

Ce dossier donne aux agents la vision d'ensemble de l'espace : de quoi il s'agit, comment le travail est découpé et où se trouvent les documents de référence. Il décrit ; il ne remplace pas les documents officiels.

## Objet

- Domaine : {{DOMAINE}}
- Nature : {{TYPE_LIBELLE}}
<!-- si:dossiers-jumeaux -->
- Découpage : un dossier par {{UNITE}}, avec au besoin les activités {{ACTIVITES}}, au même chemin dans `{{NOTES_REL}}/` (documents et notes) et dans `{{TRAVAIL}}/` (code et données).
<!-- fin:dossiers-jumeaux -->
<!-- si:!dossiers-jumeaux -->
- Découpage : un dossier par {{UNITE}} dans `{{TRAVAIL}}/`, avec au besoin les activités {{ACTIVITES}}.
<!-- fin:!dossiers-jumeaux -->

À compléter avec l'utilisateur : objectif général, période couverte, établissement ou programme suivi, échéances importantes.

## Fichiers de référence

- [Profil.md](Profil.md) : informations personnelles confirmées (choix, groupe, niveau, préférences).
- [Index-correspondances.md](Index-correspondances.md) : correspondances entre acronymes, intitulés d'agenda, {{UNITES}}, tags et ressources.
- [Sources/](Sources/) : documents officiels originaux (maquette, programme, règlement, calendrier…).

<!-- si:universite -->
Fiches utiles à créer au fil de l'eau, à partir des documents de `Sources/` : `Vue-ensemble.md` (structure du diplôme), `UE-et-matieres.md` (UE, matières, crédits, semestres), `Calendrier.md` (périodes et dates connues), `Stage.md` (stages et professionnalisation).
<!-- fin:universite -->
<!-- si:!universite -->
Fiches utiles à créer au fil de l'eau : `Vue-ensemble.md` (objectifs, périmètre, plan), `Programme.md` ({{UNITES}} et ordre de travail), `Calendrier.md` (échéances).
<!-- fin:!universite -->

## Sources intégrées

Aucune pour l'instant. Pour chaque document ajouté à `Sources/`, noter ici son titre, sa date, sa période de validité et ce qu'il couvre.
