'use strict';
const test = require('node:test');
const assert = require('node:assert');
const sante = require('../server/sante');

// Ces deux fonctions sont les seules sondes du dashboard sur les deux
// dependances externes du systeme (Beeper Desktop, binaire claude). Chacune
// est testee ici uniquement via des dependances injectees (deps.comptes,
// deps.executerAuthStatus, deps.resoudreBinaireClaude) : aucun de ces tests
// ne touche jamais ni au vrai Beeper ni au vrai binaire claude.

/* ============================ etatBeeper ============================ */

test('etatBeeper renvoie ok et mentionne le nombre de comptes connectes quand tout va bien', async () => {
  const r = await sante.etatBeeper({comptes: async () => ([
    {accountID: 'whatsapp', network: 'WhatsApp', status: 'connected'},
    {accountID: 'telegram', network: 'Telegram', status: 'connected'}
  ])});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.etat, 'ok');
  assert.match(r.detail, /2/, 'le detail doit mentionner le nombre de comptes connectes');
});

test('etatBeeper renvoie ok avec un detail coherent quand un seul compte est connecte', async () => {
  const r = await sante.etatBeeper({comptes: async () => ([{accountID: 'whatsapp'}])});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.etat, 'ok');
  assert.match(r.detail, /1/);
});

test('etatBeeper renvoie l etat arrete quand Beeper est injoignable', async () => {
  const r = await sante.etatBeeper({comptes: async () => {
    const e = new Error('Beeper injoignable');
    e.cause = 'injoignable';
    throw e;
  }});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'arrete');
  assert.match(r.detail, /Beeper/);
});

test('etatBeeper renvoie l etat jeton quand l authentification est refusee', async () => {
  const r = await sante.etatBeeper({comptes: async () => {
    const e = new Error('jeton refuse');
    e.cause = 'authentification';
    throw e;
  }});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'jeton');
  assert.match(r.detail, /jeton/i);
});

test('etatBeeper renvoie l etat erreur sur un refus HTTP quelconque', async () => {
  const r = await sante.etatBeeper({comptes: async () => {
    const e = new Error('refus');
    e.cause = 'refus';
    throw e;
  }});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'erreur');
});

test('etatBeeper renvoie l etat erreur sur une reponse illisible', async () => {
  const r = await sante.etatBeeper({comptes: async () => {
    const e = new Error('reponse illisible');
    e.cause = 'reponse_illisible';
    throw e;
  }});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'erreur');
});

test('etatBeeper ne leve jamais, meme sur une erreur sans cause connue', async () => {
  const r = await sante.etatBeeper({comptes: async () => { throw new Error('boum'); }});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'erreur');
});

/* ============================ etatClaude ============================ */

test('etatClaude renvoie ok quand claude auth status confirme la connexion', async () => {
  const r = await sante.etatClaude({
    resoudreBinaireClaude: () => 'claude.exe',
    executerAuthStatus: async () => JSON.stringify(
      {loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro'})
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.etat, 'ok');
});

test('etatClaude transmet au controle le binaire resolu par resoudreBinaireClaude', async () => {
  let binaireVu = null;
  await sante.etatClaude({
    resoudreBinaireClaude: () => 'C:\\chemin\\vers\\claude.exe',
    executerAuthStatus: async (binaire) => {
      binaireVu = binaire;
      return JSON.stringify({loggedIn: true});
    }
  });
  assert.strictEqual(binaireVu, 'C:\\chemin\\vers\\claude.exe');
});

test('etatClaude renvoie l etat deconnecte et indique la commande a lancer quand loggedIn est faux', async () => {
  const r = await sante.etatClaude({
    resoudreBinaireClaude: () => 'claude.exe',
    executerAuthStatus: async () => JSON.stringify({loggedIn: false})
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'deconnecte');
  assert.match(r.detail, /claude/i);
  assert.match(r.detail, /login/i);
});

test('etatClaude renvoie l etat binaire_absent quand le binaire claude est introuvable (ENOENT)', async () => {
  const r = await sante.etatClaude({
    resoudreBinaireClaude: () => 'claude.exe',
    executerAuthStatus: async () => {
      const e = new Error('introuvable');
      e.code = 'ENOENT';
      throw e;
    }
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'binaire_absent');
  assert.match(r.detail, /installation|introuvable/i);
});

test('etatClaude renvoie l etat erreur quand la sortie de claude auth status n est pas du JSON', async () => {
  const r = await sante.etatClaude({
    resoudreBinaireClaude: () => 'claude.exe',
    executerAuthStatus: async () => 'ceci n est pas du JSON'
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'erreur');
});

test('etatClaude renvoie l etat erreur sur un echec inattendu du controle, sans jamais lever', async () => {
  const r = await sante.etatClaude({
    resoudreBinaireClaude: () => 'claude.exe',
    executerAuthStatus: async () => { throw new Error('panne inattendue'); }
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.etat, 'erreur');
});

/* ---------- code de retour non nul mais sortie exploitable ---------- */

// Defaut constate le 2026-10-15, session OAuth expiree. `claude auth status`
// sort en code 1 quand la session n'est pas valide, tout en ecrivant sur stdout
// le JSON qui le dit. execFile rejetant sur le seul code de retour, le controle
// tombait dans sa branche d'erreur generique et la pastille affichait
// « controle Claude en echec : Command failed ». Le message utile, qui existe
// pourtant juste en dessous, etait inatteignable : le controle ratait exactement
// le cas pour lequel il avait ete ecrit.
//
// La decision est isolee dans interpreterSortieAuth, justement pour etre
// verifiable ici sans lancer de processus. Les autres tests de ce fichier
// injectent un faux lecteur et ne traversent donc pas cette branche.

test('une sortie exploitable est retenue malgre un code de retour non nul', () => {
  const err = new Error('Command failed: claude.exe auth status');
  const sortie = JSON.stringify({loggedIn: false, authMethod: 'none'});
  const lu = sante.interpreterSortieAuth(err, sortie);
  assert.ok(!lu.erreur, 'le JSON doit survivre au code de retour');
  assert.strictEqual(lu.texte, sortie);
});

// Sans cette distinction, la correction ci-dessus transformerait une panne reelle
// (binaire absent, delai depasse) en « reponse illisible », message qui enverrait
// chercher le probleme au mauvais endroit.
test('une sortie vide reste un echec', () => {
  const err = new Error('spawn ENOENT');
  assert.strictEqual(sante.interpreterSortieAuth(err, '').erreur, err);
  assert.strictEqual(sante.interpreterSortieAuth(err, '   \n').erreur, err);
  assert.strictEqual(sante.interpreterSortieAuth(err, null).erreur, err);
});

test('sans erreur, la sortie est rendue telle quelle, espaces en moins', () => {
  const lu = sante.interpreterSortieAuth(null, '  {"loggedIn": true}  \n');
  assert.ok(!lu.erreur);
  assert.strictEqual(lu.texte, '{"loggedIn": true}');
});

// La commande donnee a ete relevee dans `claude auth --help` de la version
// installee, jamais devinee : `/login` est une commande interne de la session
// interactive, pas une commande de terminal. Le message precedent envoyait donc
// ouvrir une session pour y taper autre chose, plus long et incopiable.
test('le message de deconnexion donne la commande de terminal exacte', async () => {
  const r = await sante.etatClaude({
    resoudreBinaireClaude: () => 'claude.exe',
    executerAuthStatus: async () => JSON.stringify({loggedIn: false})
  });
  assert.strictEqual(r.etat, 'deconnecte');
  assert.match(r.detail, /claude auth login/);
  assert.ok(!/\/login/.test(r.detail),
    'la commande interne de la session interactive ne doit pas etre proposee');
});

/* ---------- ouverture du terminal de connexion ---------- */

// Le tableau de bord propose d'ouvrir un terminal sur la bonne commande quand la
// session a expire. Ce qui compte ici n'est pas qu'un terminal s'ouvre, c'est que
// la commande lancee ne puisse jamais venir d'ailleurs que de ce fichier : une
// route qui accepterait une commande du navigateur serait une execution de code
// arbitraire derriere une requete HTTP locale.
test('la commande lancee est figee et ne depend d aucune entree', () => {
  let vu = null;
  sante.ouvrirConnexionClaude({
    platform: 'win32',
    spawn: (bin, args) => { vu = {bin: bin, args: args}; return {unref: () => {}}; }
  });
  assert.strictEqual(vu.bin, 'cmd.exe');
  assert.ok(vu.args.indexOf(sante.COMMANDE_CONNEXION) !== -1,
    'la commande de connexion doit etre passee telle quelle');
  assert.strictEqual(sante.COMMANDE_CONNEXION, 'claude auth login');
  // La fonction ne prend aucun parametre de commande : sa signature seule
  // interdit qu'un appelant en choisisse une.
  assert.strictEqual(sante.ouvrirConnexionClaude.length, 1);
});

// Le terminal doit rester ouvert et visible : l'ouverture de session y affiche
// une URL a suivre, et le proprietaire doit pouvoir lire ce qui s'y passe.
test('le terminal est visible, detache, et ne se referme pas seul', () => {
  let args = null;
  let options = null;
  sante.ouvrirConnexionClaude({
    platform: 'win32',
    spawn: (bin, a, o) => { args = a; options = o; return {unref: () => {}}; }
  });
  assert.ok(args.indexOf('/k') !== -1, '/k garde la fenetre ouverte apres la commande');
  assert.strictEqual(options.detached, true);
  assert.strictEqual(options.windowsHide, false);
});

test('hors Windows, la fonction ne lance rien et renvoie la commande a taper', () => {
  let lance = false;
  const r = sante.ouvrirConnexionClaude({
    platform: 'darwin',
    spawn: () => { lance = true; return {unref: () => {}}; }
  });
  assert.strictEqual(lance, false);
  assert.strictEqual(r.ok, false);
  assert.match(r.detail, /claude auth login/);
});

// Un echec ne doit jamais etre annonce comme un succes : le message renvoie a la
// commande manuelle, qui reste affichee dans la fenetre.
test('un echec de lancement est rapporte comme tel', () => {
  const r = sante.ouvrirConnexionClaude({
    platform: 'win32',
    spawn: () => { throw new Error('acces refuse'); }
  });
  assert.strictEqual(r.ok, false);
  assert.match(r.detail, /acces refuse/);
  assert.match(r.detail, /claude auth login/);
});
