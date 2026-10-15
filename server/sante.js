'use strict';
const {execFile, spawn} = require('node:child_process');
const beeperReel = require('./beeper');
const {resoudreBinaireClaude: resoudreBinaireClaudeReel} = require('./dictee');

// Delai du controle gratuit (claude auth status) : une lecture locale, jamais
// un aller-retour reseau vers Claude, un delai court suffit largement.
const DELAI_AUTH_MS = 10000;

// Delai du vrai aller-retour (POST /api/sante/claude/test), aligne sur celui
// deja impose a la dictee (server/dictee.js, DELAI_MS) pour la meme raison :
// un aller-retour reel vers Claude peut prendre plusieurs dizaines de secondes.
const DELAI_TEST_MS = 120000;

function erreur(cause, message) {
  const e = new Error(message);
  e.cause = cause;
  return e;
}

/* ============================ etatBeeper ============================ */
// deps.comptes remplace beeper.comptes dans les tests (aucun opts : opts
// n est fourni que par les tests de beeper.js lui-meme, jamais ici). Ne leve
// jamais : toute erreur, connue ou non, est traduite en {ok:false, etat, detail}.
async function etatBeeper(deps) {
  const d = deps || {};
  const comptes = d.comptes || beeperReel.comptes;
  try {
    const liste = await comptes();
    const n = Array.isArray(liste) ? liste.length : 0;
    return {ok: true, etat: 'ok',
      detail: n + (n === 1 ? ' compte Beeper connecte' : ' comptes Beeper connectes')};
  } catch (e) {
    const cause = e && e.cause;
    if (cause === 'injoignable') {
      return {ok: false, etat: 'arrete',
        detail: 'Beeper Desktop ne repond pas : verifier qu il est bien lance sur ce poste'};
    }
    if (cause === 'authentification') {
      return {ok: false, etat: 'jeton',
        detail: 'Beeper a refuse le jeton : verifier ou reconfigurer BEEPER_TOKEN'};
    }
    return {ok: false, etat: 'erreur',
      detail: 'Beeper a repondu de facon inattendue : ' +
        (e && e.message ? e.message : 'erreur inconnue')};
  }
}

/* ============================ etatClaude ============================ */
// Controle gratuit et instantane : resolution du binaire (resoudreBinaireClaude,
// deja utilise par la dictee), puis lecture de `claude auth status`, dont la
// sortie est du JSON portant loggedIn, authMethod et subscriptionType. N ecrit
// rien, n envoie rien, ne lance jamais le vrai aller-retour (voir testerClaude
// plus bas pour celui-ci). deps.resoudreBinaireClaude et deps.executerAuthStatus
// permettent aux tests de ne jamais toucher au vrai binaire.
// Decide, a partir du resultat brut d'execFile, s'il y a une sortie exploitable
// ou un echec. Isolee du lancement de processus pour etre verifiable sans en
// lancer aucun : c'est ici que vivait le defaut, pas dans l'appel lui-meme.
//
// `claude auth status` sort en code 1 quand la session n'est pas valide, tout en
// ecrivant sur stdout le JSON qui le dit ({"loggedIn": false, ...}). Rejeter sur
// le seul code de retour ecartait donc exactement le cas que ce controle existe
// pour reconnaitre : la pastille affichait « controle Claude en echec : Command
// failed » au lieu de « Claude n'est pas connecte », et le message utile, ecrit
// plus bas, etait inatteignable. Constate le 2026-10-15, session OAuth expiree.
//
// Une sortie vide reste un echec : binaire absent, delai depasse, ou plantage
// avant d'avoir rien ecrit. L'appelant les traduit a part.
function interpreterSortieAuth(err, stdout) {
  const texte = String(stdout == null ? '' : stdout).trim();
  if (err && texte === '') return {erreur: err};
  return {texte};
}

function executerAuthStatusReel(binaire) {
  return new Promise((resolve, reject) => {
    execFile(binaire, ['auth', 'status'], {timeout: DELAI_AUTH_MS, windowsHide: true},
      (err, stdout) => {
        const lu = interpreterSortieAuth(err, stdout);
        if (lu.erreur) return reject(lu.erreur);
        resolve(lu.texte);
      });
  });
}

async function etatClaude(deps) {
  const d = deps || {};
  const resoudre = d.resoudreBinaireClaude || resoudreBinaireClaudeReel;
  const executer = d.executerAuthStatus || executerAuthStatusReel;
  const env = d.env || process.env;
  const plateforme = d.platform || process.platform;

  let binaire;
  try {
    binaire = resoudre(env, plateforme);
  } catch (e) {
    return {ok: false, etat: 'erreur',
      detail: 'impossible de localiser le binaire claude : ' +
        (e && e.message ? e.message : 'erreur inconnue')};
  }

  let sortie;
  try {
    sortie = await executer(binaire);
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      return {ok: false, etat: 'binaire_absent',
        detail: 'le binaire claude est introuvable sur ce poste : verifier son installation'};
    }
    return {ok: false, etat: 'erreur',
      detail: 'controle Claude en echec : ' + (e && e.message ? e.message : 'erreur inconnue')};
  }

  let data;
  try {
    data = JSON.parse(sortie);
  } catch (e) {
    return {ok: false, etat: 'erreur',
      detail: 'claude auth status a renvoye une reponse illisible (pas du JSON)'};
  }

  if (!data || typeof data !== 'object' || !data.loggedIn) {
    // La commande est donnee telle qu'elle doit etre tapee, verifiee dans
    // `claude auth --help` de la version installee. La version precedente de ce
    // message indiquait « lancer claude puis /login », qui demande d'ouvrir une
    // session interactive pour y taper une commande interne : plus long, et
    // impossible a copier-coller.
    return {ok: false, etat: 'deconnecte',
      detail: "Claude n'est pas connecte, la session a expire ou n'a jamais ete " +
        'ouverte : executer claude auth login dans un terminal'};
  }

  const abonnement = typeof data.subscriptionType === 'string' && data.subscriptionType
    ? ' (' + data.subscriptionType + ')' : '';
  return {ok: true, etat: 'ok', detail: 'Claude est connecte' + abonnement};
}

/* ============================ testerClaude ============================ */
// Le vrai aller-retour, declenche par POST /api/sante/claude/test. Reprend
// obligatoirement le motif d agent/run-weekly.js : spawn, tableau d arguments
// fixe, prompt transmis par l entree standard (enfant.stdin.end). Le prompt ne
// passe jamais en argument positionnel : --tools est variadique et l avalerait
// s il le precedait immediatement, exactement le bug qui cassait la dictee
// (voir server/dictee.js, argumentsClaude). --tools '' interdit tout usage
// d outil : ce controle est un aller-retour texte pur, jamais un agent capable
// d agir, donc jamais bloque en attente d une approbation qu il ne peut recevoir.
//
// Sans effet de bord : n ecrit aucun fichier, n envoie aucun message. Non
// couvert par TDD (brief, etape 1) : lancer un vrai processus claude dans un
// test unitaire est lent et depend de l etat d authentification du poste ;
// verifie a la main a l etape 7.
function argumentsTest() {
  return ['-p', '--tools', ''];
}

function lancerTestReel(prompt, env, plateforme) {
  return new Promise((resolve, reject) => {
    const binaire = resoudreBinaireClaudeReel(env, plateforme);
    let fini = false;
    let sortie = '';
    const enfant = spawn(binaire, argumentsTest(), {windowsHide: true});

    const minuteur = setTimeout(() => {
      if (fini) return;
      fini = true;
      enfant.kill();
      reject(erreur('delai_depasse', "Claude n'a pas repondu dans le delai imparti (120 secondes)"));
    }, DELAI_TEST_MS);

    enfant.stdout.on('data', (c) => { sortie += c; });
    enfant.stderr.on('data', (c) => { sortie += c; });
    enfant.on('error', (e) => {
      if (fini) return;
      fini = true; clearTimeout(minuteur);
      if (e.code === 'ENOENT') {
        return reject(erreur('binaire_absent',
          'le binaire claude est introuvable sur ce poste : verifier son installation'));
      }
      reject(erreur('erreur', e.message));
    });
    enfant.on('close', (code) => {
      if (fini) return;
      fini = true; clearTimeout(minuteur);
      if (code !== 0) {
        return reject(erreur('erreur', 'Claude a renvoye un code de retour non nul (' + code + ')'));
      }
      resolve(sortie.trim());
    });

    enfant.stdin.end(prompt, 'utf8');
  });
}

async function testerClaude(ctx) {
  const c = ctx || {};
  const lanceur = c.lancerClaudeTest ||
    ((prompt) => lancerTestReel(prompt, c.env || process.env, c.platform || process.platform));
  const prompt = 'Reponds uniquement par le mot ok, sans rien ajouter autour.';
  try {
    const sortie = await lanceur(prompt);
    if (!sortie) {
      return {ok: false, etat: 'erreur', detail: "Claude n'a renvoye aucune reponse exploitable"};
    }
    return {ok: true, etat: 'ok', detail: 'aller-retour reussi : ' + sortie.slice(0, 200)};
  } catch (e) {
    const cause = (e && e.cause) || 'erreur';
    if (cause === 'binaire_absent') {
      return {ok: false, etat: 'binaire_absent',
        detail: 'le binaire claude est introuvable sur ce poste : verifier son installation'};
    }
    return {ok: false, etat: 'erreur',
      detail: 'Claude a echoue : ' + (e && e.message ? e.message : 'erreur inconnue')};
  }
}

/* ============================ ouvrirConnexionClaude ============================ */
// Ouvre une fenetre de terminal visible sur `claude auth login`, pour que le
// proprietaire n'ait pas a retrouver puis retaper la commande quand sa session a
// expire.
//
// Trois proprietes de cette fonction comptent plus que ce qu'elle fait :
//
// 1. La commande est ecrite ici, en entier, et ne depend d'aucune entree. Le
//    client demande « ouvre la connexion », jamais « execute ceci » : une route
//    qui accepterait une commande du navigateur serait une execution de code
//    arbitraire derriere une requete HTTP locale.
// 2. La fenetre est visible et interactive, et c'est volontaire. L'ouverture de
//    session passe par le navigateur et demande les identifiants du
//    proprietaire : ce depot ne les voit jamais, ne les transmet jamais, et ne
//    peut pas se connecter a sa place. Il lui epargne la commande, rien de plus.
// 3. Le processus est detache et ne rend pas compte. On sait qu'on a ouvert un
//    terminal, jamais si la connexion a abouti : c'est le controle d'etat qui
//    tranche, apres coup, et le tableau de bord le relance explicitement.
const COMMANDE_CONNEXION = 'claude auth login';

function ouvrirConnexionClaude(deps) {
  const d = deps || {};
  const plateforme = d.platform || process.platform;
  const demarrer = d.spawn || spawn;

  // cmd.exe /k garde la fenetre ouverte apres la commande : le proprietaire doit
  // pouvoir lire ce qui s'y est passe, et l'ouverture de session y affiche une
  // URL a suivre. Ailleurs, aucun terminal ne peut etre suppose present.
  if (plateforme !== 'win32') {
    return {ok: false, etat: 'non_supporte',
      detail: 'ouverture automatique du terminal disponible seulement sous Windows : ' +
        'executer ' + COMMANDE_CONNEXION + ' a la main'};
  }

  try {
    const enfant = demarrer('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k', COMMANDE_CONNEXION], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    // Sans unref, le serveur garderait une reference sur un terminal qui peut
    // rester ouvert des heures.
    if (enfant && typeof enfant.unref === 'function') enfant.unref();
  } catch (e) {
    return {ok: false, etat: 'erreur',
      detail: "le terminal n'a pas pu etre ouvert : " +
        (e && e.message ? e.message : 'erreur inconnue') +
        '. Executer ' + COMMANDE_CONNEXION + ' a la main.'};
  }

  return {ok: true, etat: 'ouvert', commande: COMMANDE_CONNEXION,
    detail: 'terminal ouvert sur ' + COMMANDE_CONNEXION +
      '. Terminer la connexion dans cette fenetre, puis revenir verifier ici.'};
}

module.exports = {etatBeeper, etatClaude, testerClaude, interpreterSortieAuth,
  ouvrirConnexionClaude, COMMANDE_CONNEXION};
