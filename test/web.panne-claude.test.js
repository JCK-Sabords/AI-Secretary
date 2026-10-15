'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// Quand Claude est hors service, la pastille seule ne suffit pas : elle est
// discrete et son message tient dans une ligne de survol. Une fenetre dit ce qui
// ne va pas, ce que ca empeche, et propose de faire le peu qui peut l'etre sans
// le proprietaire, ouvrir un terminal sur la bonne commande.

function source() {
  return fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
}

test('la fenetre s ouvre depuis le controle d etat de Claude', () => {
  const corps = /async function verifierClaude\(\)\{[\s\S]*?\n\}/.exec(source());
  assert.ok(corps, 'verifierClaude doit exister');
  assert.match(corps[0], /signalerEtatClaude\(data\)/);
});

// Sans cette memoire, la surveillance periodique rouvrirait la fenetre par-dessus
// ce que le proprietaire est en train de faire, indefiniment.
test('la fenetre ne se rouvre pas a chaque controle', () => {
  const corps = /function signalerEtatClaude\(data\)\{[\s\S]*?\n\}/.exec(source());
  assert.ok(corps, 'signalerEtatClaude doit exister');
  assert.match(corps[0], /pannesClaudeVues\[data\.etat\]/);
  assert.match(corps[0], /if \(!data \|\| data\.ok\) return;/,
    'rien ne doit s ouvrir quand tout va bien');
});

// Le rapprochement avec la liste WhatsApp s'ouvre lui aussi au chargement et
// ecrit dans modalHost. Partager le conteneur ferait que la derniere fenetre
// rendue effacerait l'autre, au hasard de l'ordre d'arrivee des reponses.
test('la fenetre a son propre conteneur, distinct du rapprochement', () => {
  const s = source();
  assert.match(s, /<div id="modalClaudeHost"><\/div>/);
  const corps = /function ouvrirModaleClaude\(etat, panne\)\{[\s\S]*?\n\}/.exec(s);
  assert.ok(corps);
  assert.match(corps[0], /modalClaudeHost\.innerHTML/);
  assert.ok(!/[^C]modalHost\.innerHTML/.test(corps[0]),
    'la fenetre ne doit jamais ecrire dans le conteneur du rapprochement');
});

/* ---------- le bouton qui ouvre le terminal ---------- */

// Defaut constate a la premiere verification : la requete partait sans en-tete,
// le serveur la refusait en 400 pour Content-Type manquant, et le message de
// repli annoncait « Terminal ouvert » alors que rien ne s'etait ouvert.
test('la demande d ouverture porte le Content-Type exige par le serveur', () => {
  const s = source();
  const i = s.indexOf("'/api/sante/claude/connexion'");
  assert.notStrictEqual(i, -1, 'la requete doit exister');
  const bloc = s.slice(i, i + 400);
  assert.match(bloc, /'Content-Type': 'application\/json'/,
    'sans cet en-tete le serveur refuse toute ecriture');
});

// Corollaire du meme defaut : ne jamais annoncer un succes qu'on n'a pas
// constate. Le proprietaire se serait fie a un terminal inexistant.
test('aucun message n annonce un terminal ouvert sans reponse du serveur', () => {
  const s = source();
  const i = s.indexOf("data-claude-ouvrir]')) {");
  assert.notStrictEqual(i, -1);
  const bloc = s.slice(i, s.indexOf('return;', i));
  assert.ok(!/suiteClaude\('Terminal ouvert/.test(bloc),
    'le repli ne doit pas affirmer un succes');
  // L'apostrophe est echappee dans la source JavaScript.
  assert.match(bloc, /n\\'a pas pu être ouvert/,
    'un echec doit renvoyer a la commande manuelle');
  assert.match(bloc, /Lance la commande ci-dessus à la main/);
});

// Le bouton n'est pas le seul chemin : s'il echoue, la commande reste affichee
// en entier et selectionnable.
test('la commande est affichee telle qu elle doit etre tapee', () => {
  const corps = /function ouvrirModaleClaude\(etat, panne\)\{[\s\S]*?\n\}/.exec(source());
  assert.match(corps[0], /claude auth login/);
  assert.match(corps[0], /cmdbox/);
  assert.match(corps[0], /data-claude-copier/);
});

// Ce que le secretariat ne peut pas faire doit etre dit, pas tu : l'ouverture de
// session passe par le navigateur et demande les identifiants du proprietaire.
test('la fenetre dit ce qui reste manuel, et pourquoi', () => {
  const corps = /function ouvrirModaleClaude\(etat, panne\)\{[\s\S]*?\n\}/.exec(source());
  assert.match(corps[0], /identifiants/);
  assert.match(corps[0], /ne les voit pas/);
});

// Rouvrir la fenetre apres une reconnexion reussie n'aurait aucun sens, mais une
// expiration ulterieure doit pouvoir la ramener.
test('une verification concluante ferme la fenetre et rearme l alerte', () => {
  const s = source();
  const i = s.indexOf("data-claude-reverifier]')) {");
  assert.notStrictEqual(i, -1);
  const bloc = s.slice(i, i + 600);
  assert.match(bloc, /fermerModaleClaude\(\)/);
  assert.match(bloc, /pannesClaudeVues = \{\}/);
});
