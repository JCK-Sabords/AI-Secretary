'use strict';

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store.js');
const repo = require('./repo.js');
const beeper = require('./beeper.js');
const liste = require('./liste-whatsapp.js');
const config = require('./config.js');
const sortante = require('./liste-sortante.js');

// Rapprochement effectue a chaque ouverture du tableau de bord entre la liste de
// taches tenue dans la conversation WhatsApp a soi-meme et le portefeuille.
//
// Ce module decide quoi proposer ; il n'ecrit jamais dans les projets. Les
// suppressions et les creations passent par applyOps comme toute autre ecriture,
// depuis les routes d'API, et seulement apres une reponse explicite du
// proprietaire dans la fenetre de confirmation. Rien n'est retire du
// portefeuille sur la seule foi d'un message.

const FICHIER_ETAT = 'liste-whatsapp.json';

function cheminEtat(dataDir) {
  return path.join(dataDir, 'history', FICHIER_ETAT);
}

// Etat de traitement : identifiant du dernier message de liste deja soumis au
// proprietaire. Il evite deux comportements penibles. D'abord reproposer a
// chaque ouverture la meme suppression apres un « Retablir », ce qui reviendrait
// a ignorer sa reponse. Ensuite reproposer des taches qu'il a volontairement
// laissees de cote en fermant la fenetre.
function lireEtat(dataDir) {
  try {
    const brut = fs.readFileSync(cheminEtat(dataDir), 'utf8');
    const o = JSON.parse(brut);
    return {dernierMessageTraite: String(o.dernierMessageTraite || '')};
  } catch (e) {
    // Fichier absent au premier lancement, ou illisible : on repart d'un etat
    // vide plutot que de faire echouer l'ouverture du tableau de bord.
    return {dernierMessageTraite: ''};
  }
}

function ecrireEtat(dataDir, messageId) {
  const dossier = path.join(dataDir, 'history');
  fs.mkdirSync(dossier, {recursive: true});
  fs.writeFileSync(cheminEtat(dataDir), JSON.stringify(
    {dernierMessageTraite: String(messageId), traiteLe: new Date().toISOString()},
    null, 2) + '\n', 'utf8');
}

// Taches ouvertes de tout le portefeuille, a plat, pour le rapprochement.
//
// Tout le portefeuille, sans exception : les projets retires des canaux epures
// en font partie. Le filtre `diffuse` ne regit que ce qui SORT vers « Ma
// semaine » et la liste WhatsApp, jamais ce a quoi on compare ce qui ENTRE.
// Les exclure ici ferait qu'une ligne ecrite a la main au sujet d'un tel projet
// ne correspondrait a aucune tache connue : elle serait proposee a la creation,
// et le proprietaire se retrouverait avec un doublon de sa propre tache.
function tachesOuvertes(projects) {
  const out = [];
  projects.forEach((p) => {
    store.openTasks(p).forEach((t) => out.push({projet: p, tache: t}));
  });
  return out;
}

// Analyse le fil et renvoie ce qu'il y a a proposer. Ne modifie rien.
//
// Les cas ou il n'y a rien a proposer sont distingues par `raison`, pour que
// l'interface puisse rester silencieuse sans masquer une panne : « non
// configure » et « Beeper injoignable » ne sont pas la meme chose qu'« aucun
// changement depuis la derniere fois ».
async function analyser(ctx, opts) {
  const conf = config.lireConfig(ctx.dataDir);
  const chatID = conf.filTachesWhatsApp || '';
  if (!chatID) return {actif: false, raison: 'non_configure'};

  // ctx.lireMessages permet d'injecter un faux lecteur dans les tests : aucun
  // test ne parle a Beeper, et aucun ne depend d'une conversation reelle.
  const lire = (ctx && ctx.lireMessages) || beeper.messages;
  let msgs;
  try {
    msgs = await lire(chatID, 40, opts);
  } catch (e) {
    return {actif: false, raison: 'beeper_indisponible', message: e.message};
  }

  // Seuls les messages que le proprietaire s'est envoyes a lui-meme comptent, et
  // seuls ceux qui sont effectivement une liste de taches.
  const listes = msgs
    .filter((m) => m.deMoi && !m.supprime)
    .map((m) => ({id: m.id, timestamp: m.timestamp, texte: m.texte,
      lignes: liste.extraireListe(m.texte)}))
    .filter((m) => m.lignes !== null);

  if (listes.length === 0) return {actif: false, raison: 'aucune_liste'};

  const courante = listes[0];
  const etat = lireEtat(ctx.dataDir);
  if (etat.dernierMessageTraite === courante.id) {
    return {actif: false, raison: 'deja_traite', messageId: courante.id};
  }

  const {projects} = repo.loadAllSafe(ctx.projectsDir);
  // Les libelles sous lesquels le secretariat a deja publie la liste servent
  // d'alias a l'appariement. Sans eux, ses propres messages ne se reconnaissent
  // pas : leurs libelles courts partagent trop peu de mots avec les intitules,
  // et chaque publication faisait proposer la creation de taches qui existaient
  // deja.
  const ouvertes = sortante.avecAlias(tachesOuvertes(projects), ctx.dataDir);

  // Suppressions : une ligne disparue entre l'avant-derniere liste et la
  // derniere. Sans liste precedente (premier message de liste du fil), il n'y a
  // aucune disparition a constater, seulement des taches a creer.
  const precedente = listes[1] || null;
  // La comparaison porte sur les taches designees, jamais sur le texte des
  // lignes : le secretariat publie lui-meme la liste dans cette conversation,
  // avec des libelles courts qui ne ressemblent pas au texte manuscrit. Une
  // comparaison textuelle proposerait de supprimer presque tout au premier
  // message publie (voir liste.tachesDisparues).
  //
  // Reste a savoir ce qu'une disparition prouve, et cela depend de qui a ecrit
  // la liste courante.
  //
  // Si elle vient de nous, l'absence d'une tache peut etre notre propre fait :
  // des qu'un projet quitte les canaux epures, le secretariat republie la liste
  // amputee de ses taches. La compter comme disparue reviendrait a lire notre
  // silence comme un travail fait, et chaque retrait de projet proposerait de
  // supprimer les taches qu'on venait seulement de masquer. Ces taches sont
  // donc ecartees, et c'est la contrepartie exacte du fait que
  // `tachesOuvertes` ne filtre pas : elles restent comparables a une ligne
  // ecrite a la main, donc jamais proposees en doublon a la creation, mais leur
  // absence de notre propre liste ne prouve plus rien.
  //
  // Si la liste vient du proprietaire, toute disparition compte, y compris celle
  // d'une tache masquee : il a barre la ligne lui-meme. Retirer un projet des
  // canaux ne lui enleve donc pas le geste de barrer une ligne, cela empeche
  // seulement nos propres listes de parler a sa place.
  //
  // Quand la question reste ouverte, faute d'envoi memorise, on prend
  // l'hypothese la plus prudente : ecarter. Une tache gardee a tort se referme
  // d'un clic sur la croix, une tache supprimee a tort est perdue.
  const notreListe = sortante.listeEnvoyeeParNous(
    ctx.dataDir, courante.lignes, courante.texte);
  const ecarterLesMasquees = notreListe !== false;
  const aRetirer = (precedente
    ? liste.tachesDisparues(precedente.lignes, courante.lignes, ouvertes)
      .filter((d) => !ecarterLesMasquees || store.diffuse(d.projet))
    : []).map((d) => ({
      ref: store.refOf(d.projet, d.tache),
      titre: d.tache.titre,
      projet: d.projet.titre,
      projetId: d.projet.id,
      ligne: d.ligne
    }));

  // Creations : une ligne de la liste courante qui ne correspond a aucune tache
  // ouverte. Les lignes qu'on vient de proposer a la suppression en sont exclues
  // par construction, puisqu'elles ne sont plus dans la liste courante.
  const aAjouter = liste.lignesInconnues(courante.lignes, ouvertes)
    .map((ligne) => ({ligne}));

  return {
    actif: true,
    messageId: courante.id,
    messageLe: courante.timestamp,
    comparaisonAvec: precedente ? precedente.id : null,
    aRetirer,
    aAjouter,
    projets: projects.map((p) => ({id: p.id, titre: p.titre, domaine: p.domaine}))
  };
}

module.exports = {analyser, lireEtat, ecrireEtat, tachesOuvertes, FICHIER_ETAT};
