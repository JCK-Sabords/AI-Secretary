'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sortante = require('../server/liste-sortante');
const liste = require('../server/liste-whatsapp');

// Tout message envoye par le secretariat dans la conversation a soi-meme porte
// « AI » en premiere ligne. Le fil melange ce que le proprietaire ecrit et ce que
// l'outil publie : rien ne les distinguait, ni a l'oeil, ni pour le code.

function atelier() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'marque-'));
  fs.mkdirSync(path.join(base, 'history'), {recursive: true});
  return base;
}

const LIGNES = [
  {ref: 'TO1', libelle: 'Refaire le site'},
  {ref: 'TO2', libelle: 'Passer PSPO 2'},
  {ref: 'AU1', libelle: 'Vendre or'}
];

test('la marque est la premiere ligne du message publie', () => {
  const texte = sortante.rendreMessage(LIGNES);
  assert.strictEqual(texte.split('\n')[0], 'AI');
  assert.strictEqual(texte.split('\n').length, 4);
});

// Le point a ne pas manquer. Si la marque etait extraite comme une ligne de
// liste, elle ne correspondrait a aucune tache, et chaque message publie
// proposerait de creer une tache « AI ». Les deux formes que Beeper peut rendre
// sont couvertes : HTML des qu'il y a une mise en forme, texte brut sinon.
test('la marque n est jamais prise pour une tache', () => {
  const brut = sortante.rendreMessage(LIGNES);
  assert.deepStrictEqual(liste.extraireListe(brut),
    ['Refaire le site', 'Passer PSPO 2', 'Vendre or']);

  const html = 'AI<ul>' + LIGNES.map((l) => '<li>' + l.libelle + '</li>').join('') + '</ul>';
  assert.deepStrictEqual(liste.extraireListe(html),
    ['Refaire le site', 'Passer PSPO 2', 'Vendre or']);

  const paragraphe = '<p>AI</p><ul><li>Refaire le site</li><li>Passer PSPO 2</li>' +
    '<li>Vendre or</li></ul>';
  assert.deepStrictEqual(liste.extraireListe(paragraphe),
    ['Refaire le site', 'Passer PSPO 2', 'Vendre or']);
});

test('porteLaMarque reconnait les formes que Beeper peut rendre', () => {
  assert.strictEqual(sortante.porteLaMarque(sortante.rendreMessage(LIGNES)), true);
  assert.strictEqual(sortante.porteLaMarque('AI<ul><li>a</li></ul>'), true);
  assert.strictEqual(sortante.porteLaMarque('<p>ai</p><ul><li>a</li></ul>'), true);
  assert.strictEqual(sortante.porteLaMarque('AI<br>- a'), true);

  assert.strictEqual(sortante.porteLaMarque('<ul><li>a</li><li>b</li></ul>'), false);
  assert.strictEqual(sortante.porteLaMarque('- a\n- b'), false);
  assert.strictEqual(sortante.porteLaMarque(''), false);
  assert.strictEqual(sortante.porteLaMarque(null), false);
  // Une liste qui parle d'IA n'est pas une liste marquee : la marque est seule
  // sur sa ligne, elle ne prefixe pas une tache.
  assert.strictEqual(sortante.porteLaMarque('<ul><li>AI : relancer le prestataire</li></ul>'), false);
});

/* ---------- ce que la marque tranche, et ce qu'elle ne tranche pas ---------- */

// Cache perdu ou installation neuve : sans la marque, l'auteur restait inconnu
// et le rapprochement devait prendre l'hypothese prudente. La marque repond.
test('sans aucun envoi memorise, la marque tranche a elle seule', () => {
  const dataDir = atelier();
  assert.strictEqual(
    sortante.listeEnvoyeeParNous(dataDir, ['a', 'b'], 'AI<ul><li>a</li><li>b</li></ul>'), true);
  assert.strictEqual(
    sortante.listeEnvoyeeParNous(dataDir, ['a', 'b'], '<ul><li>a</li><li>b</li></ul>'), null,
    'ni envoi memorise ni marque : la question reste ouverte');
});

// Le piege de la marque, et la raison pour laquelle elle ne peut pas etre le
// seul critere : elle survit au copier-coller. Le proprietaire qui reprend notre
// liste pour en barrer une ligne produit un message encore marque. C'est bien
// son geste, et la signature du texte est la seule a le voir.
test('une liste marquee mais reprise par le proprietaire reste la sienne', () => {
  const dataDir = atelier();
  sortante.memoriserPublication(dataDir, LIGNES);
  const notre = 'AI<ul><li>Refaire le site</li><li>Passer PSPO 2</li><li>Vendre or</li></ul>';
  const reprise = 'AI<ul><li>Refaire le site</li><li>Vendre or</li></ul>';

  assert.strictEqual(sortante.listeEnvoyeeParNous(dataDir,
    ['Refaire le site', 'Passer PSPO 2', 'Vendre or'], notre), true);
  assert.strictEqual(sortante.listeEnvoyeeParNous(dataDir,
    ['Refaire le site', 'Vendre or'], reprise), false,
    'la marque a ete copiee, le texte non : le geste est celui du proprietaire');
});
