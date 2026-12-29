# Modules

`etude.py modules` donne la liste à jour, avec les systèmes compatibles et les variables requises. Tous les modules sont facultatifs.

| Module | Système | Requis | Ce qu'il fait |
|---|---|---|---|
| `zotero-bridge` | macOS, Linux, Windows | `ZOTERO_FICHIERS` | Chercher, lire et organiser Zotero par un plugin local à commandes fixes |
| `apple-calendar` | **macOS uniquement** | — | Lire l'agenda (EventKit) et relier des ressources aux séances, après confirmation |
| `apple-mail` | **macOS uniquement** | — | Chercher, lire, résumer ses mails ; brouillons ; envois après confirmation |
| `suivi-notes` | tous | `CLASSEUR` | Lire un classeur de notes et le mettre à jour après un plan confirmé |
| `chatgpt-context-import` | tous | — | Reprendre le contexte d'une conversation ChatGPT partagée |

## Zotero Bridge

- **Prérequis** : Zotero 7 ou plus récent (testé avec Zotero 9), Python 3.9+.
- **Premier usage** : `references/installation.md` du module. L'agent crée le token local (`~/.codex-zotero-bridge/token`, jamais affiché) et construit le plugin (`.xpi`) ; l'utilisateur l'installe lui-même depuis *Outils → Plugins* de Zotero, puis règle le répertoire de base des pièces jointes liées sur `ZOTERO_FICHIERS`.
- **Ensuite** : recherche libre ; mutations préparées (`--prepare`) puis exécutées avec le même identifiant ; corbeille réversible seulement ; annotations lues seulement sur demande explicite.
- Les noms techniques (`codex-zotero-bridge`, `/codex/execute`) datent du premier agent pour lequel le pont a été écrit ; ils sont communs à tous les agents et ne doivent pas être renommés.
- Testé sous macOS. Sous Windows, le client hors ligne et les pages de PDF en image sont testés, pas encore le plugin. Linux devrait fonctionner mais n'a pas été testé.

## Apple Calendar (macOS uniquement)

- **Prérequis** : macOS 14 ou plus récent, outils en ligne de commande d'Apple (`xcode-select --install`, lancé par l'utilisateur).
- **Premier usage** : `bash <module>/scripts/build.sh` compile la mini-app « Agent Calendar » dans le dossier du module ; `authorize` affiche la demande d'accès de macOS, à laquelle l'utilisateur répond. L'autorisation est rattachée à cette mini-app, quel que soit l'agent qui la lance.
- **Écritures** : seulement des liens de ressources (notes de l'événement ou événement compagnon dans un calendrier « Ressources liées »), toujours après aperçu et confirmation. Jamais de suppression.
- Recompiler change la signature : macOS redemande alors l'accès.

## Apple Mail (macOS uniquement)

- **Premier usage** : macOS demande si l'app de l'agent peut contrôler Mail ; l'utilisateur répond. Le module découvre ensuite les comptes et boîtes.
- **Écritures** : brouillons libres ; envoi, réponse, transfert, déplacement et mise à la corbeille après aperçu exact et confirmation, à chaque fois. Jamais de suppression définitive.
- Testé : lecture, recherche et aperçus. Pas encore exercés réellement : marquage, enregistrement de pièce jointe, brouillon et exécutions confirmées.

## Suivi des notes

- **Requis** : le chemin du classeur (`set CLASSEUR=/chemin/notes.xlsx`).
- **Premier usage** : l'agent inspecte la structure (feuilles, en-têtes, zones saisissables et calculées) et propose de la consigner dans `00_Cadre/Profil.md`.
- **Écritures** : plan cellule par cellule, sauvegarde horodatée, confirmation juste avant, vérification après. Jamais sur un classeur ouvert dans Excel.

## Import ChatGPT

- Lit un lien `chatgpt.com/share/…` et en tire objectifs, décisions, documents et points ouverts, confrontés à l'état réel de l'espace. Lecture seule par défaut.

## Moodle Bridge (projet séparé)

[Moodle Bridge](https://github.com/ArthurArctique/Moodle-Bridge) synchronise en lecture seule les documents, devoirs, échéances, annonces et modalités de contrôle d'un Moodle, avec un coffre Obsidian généré. Il a son propre skill d'amorçage, sur la branche `skill` :

```bash
git clone --branch skill --single-branch https://github.com/ArthurArctique/Moodle-Bridge.git ~/.claude/skills/moodle-bridge
```

(`~/.codex/skills/moodle-bridge` pour Codex.) Puis demander à l'agent d'installer Moodle Bridge : son skill guide l'installation. À l'étape de l'édition, choisir `main` sur tous les systèmes : c'est la seule à jour. La connexion à Moodle reste entre les mains de l'utilisateur : il lance lui-même la commande de connexion dans son terminal, et ni mot de passe ni jeton ne passent par la conversation.

Réglages recommandés pour l'intégrer à l'espace (à proposer pendant son installation, voir sa section « Installer dans un espace de travail existant ») :

- `env` : la racine de l'espace ;
- `courses[].dest` : `<dossier de travail>/<CODE>` pour chaque cours, avec le code de l'index ;
- `classify.rules` : la convention de l'espace (« `TP/TP01`, numéro sur deux chiffres ; la numérotation locale fait foi ») ;
- `classify.context_files` : `00_Cadre/Index-correspondances.md` ;
- si les supports vont dans Zotero : `zotero.enabled: true`, `zotero.search_roots` = le dossier des archives Zotero, et la règle `dest = "@zotero"` dans `classify.rules` ;
- `vault.dir` : un sous-dossier dédié (par exemple `Obsidian Moodle`), distinct du vault personnel, puisqu'il est réécrit à chaque passage ;
- `skill install --config … --target claude|codex|both` pour remplacer son skill d'amorçage par le skill installé.

Avec des dossiers jumeaux, il faut la version 1.4 ou plus récente (édition `main`). Régler `courses[].dest` sur le dossier de notes (`Obsidian/<CODE>`), et `twin` sur les deux dossiers, relatifs à `env` :

```json
"twin": {"documents": "Obsidian", "code": "Code"}
```

Le pont range alors lui-même les documents et enregistrements audio d'une séance dans les notes, ses données et ses scripts dans le dossier de code, au même chemin. Les enregistrements audio ou vidéo d'un cours restent dans les notes (par exemple `CM/CM01/`), jamais dans Zotero. Il retrouve un fichier déplacé de l'un à l'autre et n'écrase jamais rien. Si plusieurs ordinateurs partagent l'espace, faire ce réglage sur chacun.

Ensuite : `set +moodle-bridge` si ce n'était pas déjà fait, `update`, et `fragment moodle-bridge` pour compléter l'`AGENTS.md` de l'espace.

## Open in Positron (plugin Obsidian, projet séparé)

[Open in Positron](https://github.com/ArthurArctique/open-in-positron) ajoute à l'explorateur d'Obsidian un bouton `</>` sur chaque dossier qui a un jumeau dans le dossier de code, et l'ouvre dans Positron ou dans un autre éditeur. À proposer avec l'option `dossiers-jumeaux`.

- **Prérequis** : Obsidian sur ordinateur, et l'éditeur choisi. Testé sur macOS ; Windows et Linux prévus mais non testés.
- **Installation**, avec l'accord de l'utilisateur (c'est une modification de `.obsidian/`) :

  ```bash
  mkdir -p '<notes>/.obsidian/plugins/open-in-positron' && cd '<notes>/.obsidian/plugins/open-in-positron'
  for f in main.js manifest.json styles.css; do
    curl -fsSLO "https://github.com/ArthurArctique/open-in-positron/releases/latest/download/$f"
  done
  ```

  puis écrire `data.json` à côté, avec le dossier de code relatif au vault et le nom de l'éditeur :

  ```json
  {"codeRoot": "../Code", "app": "Positron"}
  ```

- **Activation** : l'utilisateur ouvre *Paramètres → Modules complémentaires*, autorise les modules complémentaires si ce n'est pas fait, recharge la liste et active « Open in Positron ». Un plugin est du code tiers : cette décision lui revient.
- **Fichiers Word, diaporamas et classeurs** : Obsidian ne les montre que si *Fichiers & Liens → Détecter toutes les extensions de fichiers* est activé. Le proposer quand des sujets sont dans ces formats.
- **Le bouton n'apparaît pas** : vérifier que les deux dossiers portent exactement le même nom, que le dossier de code contient au moins un fichier, et que le réglage « Dossier de code » affiche « Trouvé ».
- `status` liste le plugin dans `externes` quand il est présent.
