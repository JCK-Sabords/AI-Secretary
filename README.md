# Secretariat particulier

Systeme personnel de pilotage de projets et de taches, double d'un agent qui produit un recap
hebdomadaire et prepare les relances des personnes a qui des taches sont deleguees. Tous les
projets sans exception : side projects, vie personnelle et travail salarie (avec une reserve de
confidentialite pour un domaine employeur, voir plus bas).

Ce depot est installable : chaque personne qui le clone obtient son propre secretariat, avec son
nom, ses projets, ses contacts et son fil de notes. Aucune donnee reelle n'est versionnee ici
(voir `.gitignore`) ; `data.exemple/` sert de point de depart documente.

Conception detaillee : `docs/superpowers/specs/2026-09-06-agent-secretaire-design.md`.
Observations de l'API Beeper Desktop reellement utilisee : `docs/beeper-observe.md`.

## Ce que fait le systeme

- Chaque projet est un fichier Markdown dans `data/projects/`, avec ses taches dans le
  frontmatter YAML. Ce fichier est la source de verite, versionne dans Git (dans votre propre
  historique local : `data/` lui-meme n'est jamais pousse par ce depot, voir plus bas).
- Un serveur Node local (`server/server.js`) sert le dashboard, lit et ecrit ces fichiers, et
  relaie l'API locale de Beeper Desktop pour chercher un contact et envoyer un message. Toute
  requete est verifiee avant traitement : origine (`Origin`), hote (`Host`, doit valoir
  `127.0.0.1:5556` ou `localhost:5556`) et, pour une ecriture, `Content-Type: application/json`
  strictement, sinon 403 (voir la section « Defense contre les requetes croisees »).
- Six signaux sont calcules, jamais saisis, sur chaque projet (relance due, echeance proche,
  sans prochaine action, dormant, WIP eleve, en retard), et determinent le liseré de gravite
  affiche dans le dashboard.
- Un agent hebdomadaire, lance par le Planificateur de taches Windows, lit les projets,
  ingere les notes laissees dans un fil Beeper de « note a soi-meme », ecrit un recap dans
  `data/history/` et l'envoie sur Beeper.
- Aucun message ne part vers un tiers sans validation humaine explicite : l'agent redige les
  textes de relance, seul un clic dans le dashboard les envoie.

## Prerequis

- **Node.js** (version 18 ou plus recente ; `node -v` pour verifier).
- **Beeper Desktop**, installe et lance sur le meme poste. Le systeme s'appuie sur son API
  locale (`http://127.0.0.1:23373`) pour lire et envoyer des messages : sans lui, la recherche
  de contact, l'envoi de relance, l'ingestion des notes et le recap hebdomadaire sont
  indisponibles.
- Un **abonnement Claude** avec acces au binaire `claude` (Claude Code), utilise par la dictee
  en langage naturel et par l'agent hebdomadaire. `claude -p "dis bonjour"` doit repondre
  normalement ; sinon lancer `claude` dans un terminal et executer `/login`.

## Installation

```bash
git clone <url-de-ce-depot>
cd secretaire
npm install
```

Une seule dependance npm directe (`js-yaml`), pas de framework.

## Configuration : trois etapes avant le premier lancement

Au tout premier demarrage du serveur (voir « Lancement » ci-dessous), `data/` est cree
automatiquement a partir de `data.exemple/` s'il n'existe pas encore : vous obtenez tout de
suite un dashboard fonctionnel, avec un projet d'exemple. Completez ensuite `data/config.json` :

### 1. Votre nom

Ouvrez `data/config.json` et renseignez la cle `proprietaire` (votre prenom, par exemple). Ce
nom est repris tel quel dans les prompts envoyes a Claude (dictee et agent hebdomadaire) :
« Tu es le secretaire de \<votre nom\>. » Sans cette cle, le systeme fonctionne quand meme, avec
un repli generique (« l'utilisateur »).

### 2. Votre jeton Beeper

Le serveur (recherche de contact, envoi de relance) et l'agent hebdomadaire (lecture des notes,
envoi du recap) ont besoin de la variable d'environnement `BEEPER_TOKEN`. En PowerShell :

```powershell
[Environment]::SetEnvironmentVariable("BEEPER_TOKEN", "<votre jeton>", "User")
```

Rouvrez ensuite la session ou le terminal pour que la variable soit prise en compte. Le jeton
ne doit jamais etre ecrit dans ce depot ; `.gitignore` exclut deja `.env`, `*.local.json` et
`beeper-token*`.

Sans l'une ou l'autre (jeton, Beeper Desktop lance), les routes qui appellent Beeper
(`GET /api/comptes`, `GET /api/contacts`, `POST /api/relance`, `POST /api/personne`,
`POST /api/recap`) repondent en erreur : 401 si le jeton est absent ou refuse, 503 si Beeper
Desktop ne repond pas.

### 3. Votre fil de notes

L'agent hebdomadaire lit les messages d'un fil Beeper qui vous sert de « note a soi-meme » et
les transforme en taches. Pour trouver son identifiant (l'etape la plus obscure de cette
configuration), un outil est fourni :

```bash
npm run trouver-fil-notes
```

Il interroge l'API Beeper locale en lecture seule (n'ecrit rien, n'envoie aucun message) et
affiche les conversations dont le titre evoque une note a soi-meme, avec leur identifiant.
Copiez cet identifiant dans la cle `filNoteASoiMeme` de `data/config.json`.

## Lancement

```bash
npm start
```

Puis ouvrir `http://127.0.0.1:5556`. Le serveur n'ecoute que sur `127.0.0.1`.

## Les taches planifiees

Les trois taches (`Secretariat - liste WhatsApp` et `Secretariat - export mobile`, toutes les
heures ; `Secretariat - recap hebdo`, le mardi) passent par `outils/lancer-sans-fenetre.vbs`.
Sans lui, chacune ouvrirait une console sur le bureau a chaque passage, plusieurs fois par
jour : une tache planifiee lancee dans la session de l'utilisateur affiche la fenetre de son
processus. Le lanceur attend la fin de la commande et rend son code de sortie, pour que le
planificateur garde un resultat exact et que son delai maximal d'execution s'applique.

La faire tourner hors session (`S4U`) donnerait le meme resultat sans script intermediaire,
mais demande des droits administrateur que rien d'autre dans cette installation n'exige.

## Le raccourci

Son icone est `web/secretariat.ico`, produite par `npm run icone`
(`outils/generer-icone.js`, sans dependance) et versionnee, pour qu'un poste qui clone le depot
la trouve prete. `npm run icone -- --apercu` ecrit en plus un rendu 256 pixels pour juger le
dessin a l'oeil. La meme icone sert de favicone au tableau de bord.

Le lanceur reutilise un serveur qui repond deja, sauf si le code a change depuis son
demarrage : il compare alors l'instant renvoye par `GET /api/version` a la date de
modification des fichiers source, et redemarre le serveur. Node chargeant ses modules une
fois pour toutes, un serveur lance avant une mise a jour continuerait sinon d'executer
l'ancienne version sans que rien ne le signale.

Un raccourci Bureau nomme « Secretariat particulier » fait les quatre choses suivantes en un
double-clic : il verifie l'etat du port 5556 en
interrogeant `/api/etat` et en cherchant la cle `today` dans la reponse (une simple connexion
TCP reussie ne suffit pas a prouver que c'est bien notre serveur qui repond, un autre programme
pourrait occuper ce port), puis distingue trois cas : rien n'ecoute (demarre le serveur, attend
qu'il reponde, 30 secondes maximum, puis ouvre le dashboard), notre serveur repond deja (ouvre
simplement le dashboard), ou un autre programme occupe le port (n'ouvre rien, avertit clairement
et garde la fenetre affichee pour que le port puisse etre libere). Si le serveur ne demarre
jamais, une erreur claire reste affichee a l'ecran (la fenetre ne se ferme pas toute seule).

Une fois le dashboard ouvert dans le navigateur, **la fenetre de commandes se ferme** et il
n'en reste aucune : le serveur tourne en fenetre cachee. Sa sortie, qui ne s'afficherait donc
plus nulle part, est redirigee vers `data/history/serveur.log` et `serveur.log.err` : c'est la
qu'il faut regarder si le serveur refuse de demarrer.

Comme le serveur n'a plus de fenetre a fermer, `arreter.cmd`, a la racine du depot, l'arrete.
Il identifie le processus par le port qu'il ecoute, jamais par son nom, pour ne pas risquer
d'arreter un autre programme Node qui tournerait en parallele.

Pour creer ce raccourci sur votre poste :

```powershell
powershell -ExecutionPolicy Bypass -File installer-raccourci.ps1
```

Le script se base uniquement sur son propre emplacement (jamais un chemin fixe) pour retrouver
`demarrer.cmd` et poser le raccourci, quel que soit l'endroit ou le depot se trouve sur votre
poste. Si ce raccourci est supprime ou que le depot est deplace, relancer simplement ce script.

Le raccourci ne vise pas `demarrer.cmd` directement : il passe par `wscript.exe`, qui lance
`outils/lancer-sans-fenetre.vbs`. Windows refuse d'epingler a la barre des taches un raccourci
dont la cible est un `.cmd` (le menu contextuel ne propose tout simplement pas l'option) ;
visant un executable, il s'epingle comme n'importe quelle application. Accessoirement, plus
aucune fenetre noire n'apparait au lancement : le tableau de bord s'ouvre dans le navigateur,
qui est la vraie interface, et les messages du serveur restent lisibles dans
`data/history/serveur.log`.

L'epinglage lui-meme reste manuel : Windows l'interdit par programme depuis Windows 10. Clic
droit sur le raccourci, puis « Epingler a la barre des taches ». A defaut, le glisser sur la
barre des taches produit le meme resultat.

## Quand Claude est hors service

Les deux pastilles de l'en-tete (Beeper, Claude) signalent une panne, mais discretement : leur
message tient dans une ligne de survol. Quand le controle d'etat trouve Claude deconnecte ou
absent, une fenetre s'ouvre en plus. Elle dit la cause, ce que la panne empeche (dictee, top 10
de « Ma semaine », brouillons de relance, estimations de delegation), et affiche la commande a
lancer, copiable telle quelle.

Un bouton « Ouvrir le terminal » fait le peu qui peut l'etre sans vous :
`POST /api/sante/claude/connexion` ouvre une fenetre de terminal sur `claude auth login`. La
commande est ecrite en entier dans `server/sante.js` et ne depend d'aucune entree ; le client
demande « ouvre la connexion », jamais « execute ceci ». Une route qui accepterait une commande
du navigateur serait une execution de code arbitraire derriere une requete locale.

La connexion elle-meme reste manuelle, et la fenetre le dit : elle passe par le navigateur et
demande vos identifiants. Ce depot ne les voit jamais et ne se connecte pas a votre place. Le
bouton « Verifier » relance le controle ; s'il aboutit, la fenetre se ferme et l'alerte se
rearme pour une expiration ulterieure.

La fenetre ne s'ouvre qu'une fois par etat rencontre : sans cela, la surveillance periodique la
ferait reapparaitre par-dessus votre travail indefiniment.

## La tache planifiee du mardi

Tous les mardis a 17h, une tache planifiee Windows lance `agent/run-weekly.ps1`, qui execute
`claude -p` sur le prompt `agent/weekly-recap.md` (le marqueur `{{PROPRIETAIRE}}` de ce gabarit
est remplace par votre nom, lu dans `data/config.json`, juste avant l'envoi). C'est un message
unique a lire, pas une conversation guidee : vous mettez a jour vos projets vous-meme ensuite.

Ce que l'agent fait, dans l'ordre : il lit tous les projets, ingere les notes non encore
traitees du fil de note a soi-meme (avec un registre de deduplication qui garantit qu'une note
n'est jamais ingeree deux fois), calcule les six signaux, ecrit
`data/history/AAAA-MM-JJ-recap.md` (ce qui a bouge, les projets en retard, les relances
proposees avec leur texte, les echeances a moins de 14 jours, les projets sans prochaine
action, les projets dormants), puis s'arrete. Pour un projet `domaine: pro`, seuls le
titre, le statut, l'echeance et la reference de ticket apparaissent dans le recap, jamais de
detail metier (voir « Regle pro » dans `CLAUDE.md`). Les relances vers des tiers ne partent jamais
a cette etape : elles attendent une validation dans le dashboard.

**L'agent n'envoie jamais rien lui-meme.** Il n'a recu aucun outil d'envoi de message :
`agent/run-weekly.ps1` ne pre-autorise que des outils de lecture du serveur MCP Beeper
(`search`, `get_accounts`, `get_chat`, `search_chats`, `list_messages`, `search_messages`,
`search_docs`), plus `Edit`/`Write` pour ecrire le fichier de recap. C'est le script, une fois
le modele termine, qui appelle `POST /api/recap` : cette route lit le recap du jour dans
`data/history/` et l'envoie exclusivement au fil `filNoteASoiMeme` de `data/config.json`. Elle
n'accepte aucun destinataire en parametre : aucun message ne part d'un chemin ou un modele
decide seul, de facon mecanique et non plus seulement declarative.

Pour la planifier, en PowerShell, depuis la racine du depot (adapte automatiquement le chemin
a votre installation, sans rien coller en dur) :

```powershell
$script = Join-Path (Get-Location) "agent\run-weekly.ps1"
schtasks /create /tn "Secretariat - recap hebdo" /sc WEEKLY /d TUE /st 17:00 /f `
  /tr "powershell -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
```

La tache planifiee doit s'executer en mode « Interactive uniquement » : elle depend d'une
session Windows ouverte, dans laquelle `BEEPER_TOKEN` est chargee et Beeper Desktop est lance.

Pour la supprimer :

```
schtasks /delete /tn "Secretariat - recap hebdo" /f
```

(a executer depuis PowerShell : `schtasks` avec des options commencant par `/` est deforme par
Git Bash).

## Les trois portes d'entree

Toutes ecrivent dans les memes fichiers de `data/projects/` et `data/people.md`.

1. **Conversation avec Claude Code**, dans ce dossier : `CLAUDE.md` decrit le format des
   fichiers projet, les references et les regles a respecter. Claude edite alors les fichiers
   Markdown directement.
1bis. **Liste WhatsApp, sens retour** : toutes les heures, la tache planifiee
   `Secretariat - liste WhatsApp` (`npm run publier-liste`, `outils/publier-liste.js`) republie
   dans la conversation `filTachesWhatsApp` la liste complete des taches ouvertes, classee par
   priorite, chacune en huit mots au plus, au format a puces de la liste manuscrite. Le message
   porte « AI » en premiere ligne : la conversation melange les notes du proprietaire et les
   publications de l'outil, et la marque les distingue a l'oeil comme pour le code. Elle est
   ignoree de l'extraction, qui ne retient que les lignes a puce, et ne peut donc jamais etre
   prise pour une tache. Rien n'est
   envoye si la liste deja presente designe les memes taches dans le meme ordre. Toute ecriture
   appliquee (suppression, renommage, changement de priorite, reordonnancement) programme aussi
   une republication, quinze secondes apres la derniere, de sorte qu'une rafale de
   modifications ne produise qu'un seul message ; la tache horaire n'est plus qu'un filet.
   La republication est suspendue tant qu'une suppression attend sa confirmation dans le
   bandeau « Annuler » (`POST /api/liste-sortante/differer`) : pendant ces six secondes la tache
   a disparu de l'ecran mais pas du disque, et publier enverrait une liste deja perimee. Une
   publication demandee entre-temps part a la levee de la suspension, qui expire d'elle-meme au
   bout de deux minutes si l'onglet se ferme. La destination
   vient uniquement de `data/config.json`, jamais du corps d'une requete ni d'une reponse de
   Claude. `GET /api/liste-sortante` montre le message sans l'envoyer,
   `POST /api/liste-sortante/publier` declenche la publication.

2. **Note a soi-meme dans Beeper** : l'agent hebdomadaire lit les messages non traites du fil
   designe dans `data/config.json` (`filNoteASoiMeme`) et les transforme en taches.
3. **Dashboard** (`http://127.0.0.1:5556`) : un selecteur dans le bandeau bascule entre deux
   habillages, **Nuit** (l'origine) et **Jour** (fond ivoire), a typographie identique, une
   romaine pour le titrage. La page occupe presque toute la largeur de la fenetre. Le choix est retenu d'une session a l'autre et pose avant le premier
   rendu, pour que la page ne clignote pas. Tout ce qui les distingue tient en jetons CSS dans
   les blocs `[data-theme=...]` de `web/index.html` : aucune couleur ne doit etre ecrite ailleurs,
   un test le verifie. S'y ajoutent le panneau « Ma semaine » porte le top 10 des
   taches a faire, etabli par Claude a chaque ouverture (`GET /api/semaine`,
   `server/semaine.js`), chacune avec sa reference, sa priorite, son projet, une
   justification, son echeance et la part de cette tache delegable a une IA. Un bouton
   « Deleguer » y ouvre une session Claude Code avec la demande deja ecrite, via le schema
   d'URL `claude://code/new?q=...&folder=...` de l'application de bureau (et non
   `claude-cli://`, qui ouvrirait un terminal) ; il est mis
   en avant au-dela de 50 % de delegabilite. Le champ facultatif `dossier` d'un projet, saisi
   dans son tiroir, fait ouvrir cette session directement dans le bon repertoire.

   Un projet peut etre retire des deux canaux epures, « Ma semaine » et la liste republiee
   dans la conversation a soi-meme, par la bascule ronde de sa ligne ou par le champ « Canaux
   epures » de son tiroir (`diffuse`, vrai par defaut). Il reste alors entierement dans le
   portefeuille, avec ses relances et ses estimations de delegation, et porte la mention
   « hors canaux » : ce reglage allege deux vues, il ne masque aucun travail. Le
   rapprochement avec la liste WhatsApp continue de le voir, sans quoi une ligne ecrite a la
   main a son sujet serait proposee a la creation en doublon. Ses taches ne sont en revanche
   pas proposees a la suppression quand elles disparaissent d'une liste publiee par le
   secretariat : cette absence vient du retrait du projet, pas d'un travail fait. Barrer la
   ligne d'une tache masquee dans une liste ecrite a la main continue de la proposer, le
   secretariat reconnaissant ses propres messages a leur texte.

   Seules les taches
   ouvertes sont soumises au modele, et une reference absente de cette liste est ecartee a la
   relecture : le panneau ne peut pas afficher un travail qui n'existe pas. Le resultat est
   garde tant que le portefeuille ne change pas, et deux demandes simultanees partagent un
   seul calcul. Les echeances s'affichent partout en delai (« dans 6 j », « en
   retard de 3 j »), la date exacte restant en infobulle, sauf au-dela de trente jours ou la
   date reprend la main. S'y ajoutent un formulaire d'edition en place pour les taches
   (titre, responsable, echeance, nature, priorite, effort, plus les deux champs de
   relance decrits plus bas ; une tache n'a pas de statut, cet outil ne contient que du travail
   a faire et la clore signifie la supprimer), et un tiroir de projet pour creer ou modifier un projet (titre,
   domaine, echeance, prochaine action, reference de ticket si le domaine est `pro`), ouvert
   depuis le bouton « Nouveau projet » du portefeuille ou « Modifier le projet » sur une ligne
   depliee. En creation, l'identifiant de fichier est calcule depuis le titre (minuscules,
   sans accent, espaces en traits d'union) et reste modifiable avant validation ; en
   modification il est fixe, et un bouton separe permet de supprimer le projet apres
   confirmation explicite rappelant son titre et le nombre de taches perdues. S'y ajoute une
   zone de dictee en langage naturel (« Dicter a l'agent »), un champ multiligne qui suit la
   saisie jusqu'a une hauteur maximale puis defile comme un champ de texte ordinaire ; Entree
   envoie la demande, Maj+Entree ajoute une ligne sans envoyer. L'envoi appelle
   `POST /api/dictee`. Cette route lance le binaire `claude` local pour transformer la phrase
   en operations structurees, que le serveur valide avant de les appliquer : le modele ne peut
   jamais envoyer de message, seulement lire et ecrire des donnees.

   **Au lancement**, si `filTachesWhatsApp` est renseigne dans `data/config.json`, le tableau de
   bord compare la derniere liste de taches envoyee dans cette conversation a soi-meme avec la
   precedente, et avec le portefeuille. Une premiere fenetre propose de retirer les taches dont
   la ligne a disparu d'un message au suivant, donc faites (« OK » retire, « Retablir » garde,
   et rien n'est ecrit avant ce clic). Une tache d'un projet retire des canaux epures n'y figure
   que si la liste courante vient du proprietaire : si c'est le secretariat qui l'a publiee,
   l'absence est son propre fait et ne prouve rien. L'auteur est reconnu a la signature du texte
   des douze derniers envois, et a defaut a la marque « AI ». Auteur indeterminable : on ecarte. Une seconde propose d'ajouter les lignes qui ne
   correspondent a aucune tache ouverte, chacune avec le projet devine par Claude, modifiable.
   Cette seconde fenetre s'affiche immediatement, avant la reponse de Claude, et ses listes
   deroulantes se remplissent quand elle arrive. Un bouton `+` ajoute une ligne, « Tout
   ajouter » les ajoute toutes en une seule operation, et « Fermer sans ajouter le reste »
   laisse de cote les lignes restantes. Le message traite
   est memorise dans `data/history/liste-whatsapp.json`, pour qu'une reponse donnee ne soit pas
   redemandee a l'ouverture suivante. Routes : `GET /api/lancement` (lecture seule),
   `POST /api/lancement/deviner`, `POST /api/lancement/cloturer` ; les ecritures elles-memes
   passent par `/api/ops` et `/api/tache` comme toutes les autres.

   La prochaine action d'un projet ne se saisit pas : c'est la tache ouverte la plus
   prioritaire, a priorite egale la premiere de la liste, donc celle placee en tete par
   glisser-deposer. La cellule affiche la reference de la tache puis son intitule et n'est pas
   editable. Le champ texte `prochaine_action` du fichier ne reprend la main que sur un projet
   sans tache ouverte, seul cas ou il reste editable et ou le tiroir de projet l'utilise.

   Chaque ligne de projet affiche, sans avoir a la deplier, le nombre de taches associees et
   une pastille de priorite P1-P4. Cette pastille n'est pas une propriete du projet : elle
   porte la plus haute priorite parmi ses taches ouvertes. Elle est donc independante de
   l'ordre d'affichage, que l'utilisateur definit a la main : un projet P1 peut apparaitre
   apres un projet P2. Les taches faites ou abandonnees sont exclues du calcul, sinon une
   tache P1 terminee maintiendrait le projet en P1 indefiniment ; quand toutes les taches
   sont closes, aucune pastille n'est affichee. Le nombre, lui, compte toutes les taches.

   A l'interieur d'un projet, les taches sont classees par priorite decroissante, P1 en tete.
   Ce classement vit a un seul endroit (`openTasks` dans `server/store.js`, repris a
   l'identique par le tableau de bord) pour que l'ecran, l'export mobile, la liste WhatsApp
   et l'agent hebdomadaire presentent tous la meme sequence. A priorite egale, l'ordre
   etabli au glisser-deposer departage.

   Sur chaque ligne de tache, une pastille de delegation : la part de la tache delegable a
   une IA, et le lien qui ouvre une session Claude Code avec la demande deja ecrite. Les
   estimations sont conservees tache par tache dans `data/history/delegation.json` : un
   rechargement ne lance aucun appel a Claude tant que rien n'a change, et une modification
   ne fait recalculer que la tache modifiee. L'empreinte qui decide de ce recalcul ne retient
   que le titre, l'effort, le responsable et le projet : reporter une echeance ou changer une
   priorite ne coute donc rien, ces champs ne disant pas si une IA peut faire le travail.

   Sur chaque ligne de tache : une poignee (`⋮⋮`) glisser-deposer pour ranger les taches
   a l'interieur de leur priorite (et, de la meme facon, les projets entre eux) ; deposer
   une tache parmi des taches d'une autre priorite la fait passer a cette priorite, sans
   quoi le tri la ramenerait aussitot dans son groupe et le geste semblerait ignore ; un clic sur une cellule visible
   (titre, responsable, echeance) l'ouvre en edition en place, enregistree a la perte
   du focus ou a la selection dans une liste deroulante, Entree validant un champ texte et
   Echap annulant sans rien envoyer. Pour les champs a choix (priorite, responsable)
   et pour l'echeance, la liste deroulante ou le calendrier se deploie des le premier clic,
   sans avoir a cliquer une seconde fois ; un bouton crayon (« Edition complete ») ouvre le meme
   formulaire complet que pour une nouvelle tache, seul moyen de modifier l'effort et la nature
   d'echeance (`dure` ou `souhaitee`), qui n'ont pas de cellule visible dans la ligne ; un bouton
   croix (« Supprimer ») retire la tache immediatement et affiche un bandeau « Annuler » pendant
   six secondes avant l'envoi effectif de la suppression ; fermer l'onglet pendant ce delai
   vaut acceptation, la suppression encore en attente est alors envoyee immediatement via
   `navigator.sendBeacon`, pour qu'elle ne soit jamais perdue. Le bouton `+` (« Ajouter une
   tache ») en tete de projet ouvre ce meme formulaire complet, vide, pour une nouvelle tache.

   La liste des responsables propose « + Ajouter un contact Beeper... », y compris quand le
   repertoire est vide. Elle ouvre la recherche de contacts, cree la fiche dans
   `data/people.md` (`POST /api/personne`, qui ouvre aussi la conversation), et assigne la
   tache. C'est la seule facon d'ajouter quelqu'un sans editer le fichier a la main : sans
   elle, on ne pouvait deleguer qu'aux personnes deja presentes. La recherche ne montre chaque
   contact qu'une fois, Beeper renvoyant la meme personne sous deux formes d'identifiant.

   **Toute tache dont le responsable n'est pas `moi` figure au panneau**, avec ou sans date de
   relance : une absence de date vaut « a relancer des maintenant ». Sans cette regle, deleguer
   une tache sans rien programmer la faisait disparaitre de la vue, ni dans « Ma semaine », qui
   ne montre que ce qu'on fait soi-meme, ni dans les relances.

   Le panneau « Relances a valider » porte trois listes. Les **bloquees** d'abord, qui
   demandent de resoudre un contact, signalees des que le responsable est designe et sans
   attendre la date. Les **dues** ensuite, relisibles et envoyables. Les **programmees** enfin,
   en retrait : tout est pret, la date n'est pas encore atteinte, et un bouton « Relancer
   maintenant » permet de ne pas l'attendre. Sans cette troisieme liste, une tache deleguee
   correctement preparee n'apparaissait nulle part jusqu'au jour dit.

   Le brouillon de relance est redige par Claude a partir des dix derniers messages echanges
   avec la personne (`POST /api/relance/brouillon`, `server/brouillon.js`), pour en reprendre
   le registre. Il lui est demande de ne jamais prendre un ton condescendant, une liste de
   formules etant nommement interdite, et de montrer a l'interlocuteur son propre interet a
   avancer. Le fil lu peut etre une autre conversation que celle de la fiche, quand celle-ci
   est vide et que l'echange se tient ailleurs ; la correspondance de nom est alors exacte, et
   cette recherche ne sert qu'a lire, jamais a choisir un destinataire. Le tiroir affiche
   d'abord un texte de repli, puis le remplace, sauf si tu as commence a ecrire.

   Une tache deleguee (`responsable` different de `moi`) porte deux champs de relance,
   « Derniere relance » et « Prochaine relance », visibles uniquement pour ce cas (masques des
   la selection de `moi`, sans recharger le formulaire) ; un bouton « Dans une semaine » pose
   la seconde a sept jours de la date du jour renvoyee par le serveur. Quand une relance
   devient due sans que le responsable ait de conversation resolue dans `data/people.md`, elle
   rejoint le panneau « Relances a valider » comme relance bloquee, avec un bouton « Resoudre
   le contact » qui ouvre un tiroir de recherche (comptes de messagerie Beeper, recherche par
   nom) ; le choix d'un resultat appelle `POST /api/personne` et fait immediatement rejoindre
   la relance a la liste des relances envoyables, sans recharger la page.

## Deux voyants de sante dans l'en-tete du dashboard

A droite de l'en-tete, deux pastilles signalent l'etat des deux dependances externes du
systeme : **Beeper** (recherche de contact, envoi de relance) et **Claude** (dictee, agent
hebdomadaire). Vert (`--ok`) quand tout va bien, rouge (`--crit`) quand la dependance est
hors service, orange (`--warn`) pendant une verification. Le detail en francais (au survol,
et pourquoi c'est en panne le cas echeant) est toujours visible, jamais muet sur la cause.

La pastille Beeper se revenifie au chargement puis toutes les dix minutes tant que l'onglet
reste ouvert et visible (mise en pause quand l'onglet est cache) ; un clic force une
verification immediate. La pastille Claude ne fait qu'un controle gratuit et instantane au
chargement (`claude auth status`) ; un clic dessus lance le seul vrai aller-retour (un appel
reel au binaire `claude`, jusqu'a 120 secondes) via `POST /api/sante/claude/test`. Aucune des
trois routes de sante (`GET /api/sante/beeper`, `GET /api/sante/claude`,
`POST /api/sante/claude/test`) n'ecrit quoi que ce soit ni n'envoie de message : ce sont des
controles, jamais des actions.

## Defense contre les requetes croisees

Le serveur (`server/server.js`) refuse en 403, avant tout autre traitement :

- une requete dont l'en-tete `Origin`, s'il est present, ne correspond pas a
  `http://127.0.0.1:5556` ni `http://localhost:5556` ;
- une requete dont l'en-tete `Host` ne vaut pas `127.0.0.1:5556` ni `localhost:5556`
  (protection contre la reassociation de nom de domaine) ;
- une requete d'ecriture (methode autre que `GET`/`HEAD`/`OPTIONS`) dont le `Content-Type`
  n'est pas `application/json` (une requete dite simple, sans preflight CORS, y echapperait
  sinon).

`POST /api/relance` restreint en outre sa destination : `chatId` doit correspondre a une fiche
de `data/people.md` dont le `chatId` est deja resolu, sinon 403. Un envoi reussi met a jour la
tache concernee sur le disque (`derniere_relance`, `prochaine_relance` reportee de sept jours),
via `applyOps` comme toute autre ecriture, pour qu'un rechargement de la page ne fasse jamais
repartir la meme relance une seconde fois.

## Commit automatique local

Chaque ecriture de donnees (via le dashboard, la dictee ou l'API) declenche un commit Git
automatique, limite au dossier `data` (`git add -A -- data` puis `git commit`, voir
`server/repo.js`). Le code du serveur n'est jamais commite par ce mecanisme, et `data/` n'est
de toute facon pas suivi par ce depot (voir `.gitignore`) : ce commit automatique vit dans
votre propre historique local, jamais pousse vers ce depot public. Tout etat anterieur de vos
projets reste donc recuperable localement.

## Ce que le systeme ne fait pas

- **Il n'envoie jamais de message a un tiers sans validation humaine.** Ni l'agent hebdomadaire
  (aucun outil d'envoi), ni la dictee (six operations de lecture/ecriture de donnees
  seulement, jamais d'envoi), ni une note qui ressemblerait a un ordre (elle devient une
  tache, jamais une action) : seul un clic explicite dans le dashboard, sur une relance deja
  redigee et une conversation deja resolue, declenche un envoi.
- **Il n'invente jamais de contact.** Une relance necessite une fiche resolue dans
  `data/people.md`, elle-meme obtenue en passant par une recherche de contact reelle aupres de
  Beeper (jamais saisie a la main).
- **Il ne synchronise rien avec un outil externe de gestion de projet** (Jira, Trello...) : le
  seul lien avec un tel outil est le champ `jira`, une reference texte, jamais un appel API.
- **Il ne developpe jamais de detail metier employeur** pour un projet `domaine: pro` :
  seuls le titre, le statut, l'echeance et la reference de ticket sont geres, partout (dictee,
  recap, tache creee automatiquement). Voir `CLAUDE.md`, section « Regle pro ».
- **Il n'ecoute que sur `127.0.0.1`** : le serveur n'est jamais expose au reseau local ou a
  Internet.

## Tableau de bord mobile, chiffre (optionnel)

Un instantane en lecture seule du tableau de bord peut etre publie automatiquement, toutes
les heures, sur un depot GitHub Pages dedie et public, pour rester consultable depuis un
telephone quand le PC est eteint. Le depot ne contient que du contenu chiffre : la page
`web/mobile-gabarit.html` demande un code numerique, derive la cle avec l'API WebCrypto du
navigateur (PBKDF2-SHA256, 600 000 iterations, AES-256-GCM) et dechiffre l'instantane dans le
navigateur, sans jamais stocker le code. Aucun identifiant de contact (`chatId`,
`participantID`, `accountID`, fil de notes) n'entre dans l'instantane : voir
`server/export.js` et `test/export.test.js`.

Pour l'activer, ajoutez une section `exportMobile` a votre `data/config.json` (absent de
`data.exemple`, a ne renseigner que la, jamais ailleurs) :

```json
"exportMobile": {"code": "votre-code", "depot": "votre-compte/votre-depot-pages"}
```

Puis lancez `npm run exporter-mobile` (voir `outils/exporter-mobile.js`), ou planifiez-le
toutes les heures. L'outil ne clone jamais le depot de publication : il construit `index.html`
dans un depot git flambant neuf, cree dans un dossier de travail temporaire vide, distinct du
code et des donnees, puis pousse un commit unique en force sur ce depot ; l'historique du depot
public ne s'accumule jamais et rien de son contenu existant n'est jamais lu ni recopie. Avant
tout push, l'outil interroge le depot cible via `gh` et refuse de publier, sans y toucher, s'il
contient autre chose qu'un `index.html` ou s'il correspond au depot du logiciel lui-meme : ce
garde-fou protege contre une faute de frappe dans `exportMobile.depot`. Sans section
`exportMobile`, l'outil ne publie rien et le journalise dans `data/history/export.log`, sans
jamais y ecrire le code.

### Changer le code d'acces

Le depot de publication est public : ses anciens commits restent telechargeables par leur
identifiant meme apres un push force qui remplace la branche. Changer le code sans recreer le
depot laisserait donc en ligne d'anciens instantanes toujours dechiffrables avec l'ancien code.
Procedure, a executer a la main (la suppression d'un depot GitHub n'est jamais automatisee) :

1. Remplacer `exportMobile.code` dans `data/config.json` par le nouveau code.
2. Supprimer le depot de publication :
   ```bash
   gh repo delete votre-compte/votre-depot-pages --yes
   ```
3. Le recreer, public :
   ```bash
   gh repo create votre-compte/votre-depot-pages --public
   ```
4. Reactiver GitHub Pages sur ce depot (branche `main`, dossier racine) :
   ```bash
   gh api -X POST repos/votre-compte/votre-depot-pages/pages -f source[branch]=main -f source[path]=/
   ```
5. Relancer un export :
   ```bash
   npm run exporter-mobile
   ```

## Tests

```bash
npm test
```

Suite `node --test` native, sans dependance de test. `server/store.js` concentre la logique
metier en fonctions pures (parsing, signaux, allocation de prefixe, validation des
operations) et en est la partie la plus couverte.
