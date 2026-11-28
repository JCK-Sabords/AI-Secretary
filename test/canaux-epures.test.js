'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../server/store');
const semaine = require('../server/semaine');
const lancement = require('../server/lancement');

// Un projet peut etre retire des deux canaux epures, « Ma semaine » et la liste
// republiee dans la conversation a soi-meme, sans rien perdre par ailleurs.
//
// La propriete qui compte, et que ces tests gardent, est la dissymetrie : le
// reglage regit ce qui SORT vers ces deux canaux, jamais ce a quoi on compare ce
// qui ENTRE. L'oublier ne casserait rien visiblement, mais ferait proposer la
// creation de taches qui existent deja.

function projet(over) {
  return Object.assign({
    id: 'x', prefixe: 'XX', titre: 'X', domaine: 'side', statut: 'actif',
    echeance: '', prochaine_action: '', jira: '', dernier_n: 0, taches: [], contexte: ''
  }, over);
}
function tache(over) {
  return Object.assign({
    n: 1, titre: 't', responsable: 'moi', echeance: '',
    nature_echeance: 'souhaitee', prio: 'P3', effort: 'M', bloque_par: '',
    derniere_relance: '', prochaine_relance: '', maj_le: '2026-11-27', note_blocage: ''
  }, over);
}

/* ---------- la regle de lecture ---------- */

// Un fichier ecrit avant l'existence de ce champ n'en porte aucun : il doit
// continuer d'alimenter les canaux. Tester la verite de la valeur plutot que
// l'egalite a false aurait retire d'un coup tous les projets existants.
test('un projet sans le champ alimente les canaux', () => {
  assert.strictEqual(store.diffuse(projet()), true);
  assert.strictEqual(store.diffuse(projet({diffuse: true})), true);
  assert.strictEqual(store.diffuse(projet({diffuse: false})), false);
});

test('la valeur par defaut d un projet neuf est d alimenter les canaux', () => {
  const p = store.parseProject(['---', 'id: neuf', 'prefixe: NE', 'titre: Neuf',
    'domaine: side', 'statut: actif', 'dernier_n: 0', 'taches: []', '---',
    '## Contexte', 'rien'].join('\n'));
  assert.strictEqual(p.diffuse, true);
  assert.strictEqual(store.diffuse(p), true);
});

/* ---------- ce qui sort ---------- */

// « Ma semaine » et la liste WhatsApp partagent cette fonction : un seul filtre
// sert donc les deux canaux, et ils ne peuvent pas diverger.
test('les taches d un projet retire ne concourent pas pour Ma semaine', () => {
  const projets = [
    projet({id: 'vu', prefixe: 'VU', taches: [tache({n: 1, titre: 'visible'})]}),
    projet({id: 'tu', prefixe: 'TU', diffuse: false,
      taches: [tache({n: 1, titre: 'silencieuse'})]})
  ];
  const refs = semaine.tachesPourPrompt(projets, '2026-11-27').map((t) => t.ref);
  assert.deepStrictEqual(refs, ['VU1']);
});

// Le filtre agit avant le calcul de l'empreinte : basculer un projet doit faire
// recalculer le classement, comme n'importe quelle modification. Sans cela, le
// panneau continuerait de citer un projet qu'on vient d'en retirer.
test('basculer un projet change l empreinte, donc force un recalcul', () => {
  const avec = [projet({id: 'a', prefixe: 'AA', taches: [tache({n: 1})]})];
  const sans = [projet({id: 'a', prefixe: 'AA', diffuse: false, taches: [tache({n: 1})]})];
  const e1 = semaine.empreinte(semaine.tachesPourPrompt(avec, '2026-11-27'), '2026-11-27');
  const e2 = semaine.empreinte(semaine.tachesPourPrompt(sans, '2026-11-27'), '2026-11-27');
  assert.notStrictEqual(e1, e2);
});

/* ---------- ce qui entre ---------- */

// Le point le plus facile a manquer. Si le rapprochement ignorait les projets
// retires, une ligne ecrite a la main a leur sujet ne correspondrait a aucune
// tache connue : elle serait proposee a la creation, et le proprietaire se
// retrouverait avec un doublon de sa propre tache.
test('le rapprochement voit aussi les projets retires des canaux', () => {
  const projets = [
    projet({id: 'vu', prefixe: 'VU', taches: [tache({n: 1, titre: 'visible'})]}),
    projet({id: 'tu', prefixe: 'TU', diffuse: false,
      taches: [tache({n: 1, titre: 'silencieuse'})]})
  ];
  const refs = lancement.tachesOuvertes(projets)
    .map((o) => store.refOf(o.projet, o.tache)).sort();
  assert.deepStrictEqual(refs, ['TU1', 'VU1'],
    'une tache retiree des canaux reste comparable a une ligne ecrite a la main');
});

/* ---------- validation ---------- */

function atelier() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'canaux-'));
  return base;
}

test('le champ est accepte comme booleen et refuse autrement', () => {
  const p = projet({id: 'a', prefixe: 'AA'});
  const bon = store.applyOps([p],
    [{op: 'update_project', projet: 'a', champs: {diffuse: false}}], '2026-11-27');
  assert.deepStrictEqual(bon.rejected, []);
  assert.strictEqual(bon.projects[0].diffuse, false);

  // Une chaine 'false' serait vraie a l'usage et retirerait le projet de
  // l'inverse de ce qui a ete demande : elle doit etre refusee, pas convertie.
  const mauvais = store.applyOps([projet({id: 'a', prefixe: 'AA'})],
    [{op: 'update_project', projet: 'a', champs: {diffuse: 'false'}}], '2026-11-27');
  assert.strictEqual(mauvais.rejected.length, 1);
  assert.match(mauvais.rejected[0], /diffuse/);
});

// Le reglage doit survivre a un aller-retour sur le disque, sinon il serait
// perdu a la prochaine ecriture du fichier par une operation sans rapport.
test('le reglage survit a l ecriture puis a la relecture du fichier', () => {
  const base = atelier();
  const p = projet({id: 'a', prefixe: 'AA', diffuse: false, taches: [tache({n: 1})]});
  const chemin = path.join(base, 'a.md');
  fs.writeFileSync(chemin, store.serializeProject(p));
  const relu = store.parseProject(fs.readFileSync(chemin, 'utf8'));
  assert.strictEqual(relu.diffuse, false);
  assert.strictEqual(store.diffuse(relu), false);
});
