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

/* ---------- le piege du retour : ne pas lire notre silence comme un travail fait ---------- */

const fsR = require('node:fs');
const repo = require('../server/repo');
const lancement2 = require('../server/lancement');

const CHAT = '!fil:beeper.local';

function contexte(projets) {
  const root = fsR.mkdtempSync(path.join(os.tmpdir(), 'canaux-analyse-'));
  const dataDir = path.join(root, 'data');
  const projectsDir = path.join(dataDir, 'projects');
  fsR.mkdirSync(projectsDir, {recursive: true});
  fsR.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify(
    {proprietaire: 'Alex', filNoteASoiMeme: '', filTachesWhatsApp: CHAT}));
  projets.forEach((p) => repo.saveProject(projectsDir, p));
  return {root, dataDir, projectsDir};
}

function messages(liste) {
  return async () => liste.map((m, i) => Object.assign({
    id: String(100 - i), timestamp: '2026-11-2' + (9 - i) + 'T10:00:00.000Z',
    type: 'TEXT', deMoi: true, supprime: false
  }, m));
}

function ul(lignes) {
  return '<ul>' + lignes.map((l) => '<li>' + l + '</li>').join('') + '</ul>';
}

// Le defaut que ce test garde : retirer un projet des canaux amputait la liste
// republiee de ses taches, et le rapprochement suivant lisait cette absence
// comme une disparition, donc comme un travail fait. A chaque ouverture du
// tableau de bord, le proprietaire se voyait proposer la suppression des taches
// qu'il venait seulement de masquer.
//
// Aucun envoi n'est memorise ici : l'auteur de la liste courante est donc
// inconnu, et c'est l'hypothese prudente qui s'applique. Une tache gardee a tort
// se referme d'un clic, une tache supprimee a tort est perdue.
test('auteur inconnu : une tache masquee disparue n est pas proposee', async () => {
  const ctx = contexte([
    projet({id: 'tu', prefixe: 'TU', titre: 'Tu', diffuse: false, dernier_n: 1,
      taches: [tache({n: 1, titre: 'Relire le bail du local'})]}),
    projet({id: 'vu', prefixe: 'VU', titre: 'Vu', dernier_n: 1,
      taches: [tache({n: 1, titre: 'Passer PSPO 2'})]})
  ]);
  // La liste courante est celle que le secretariat vient de republier : elle ne
  // porte plus la tache du projet masque.
  ctx.lireMessages = messages([
    {texte: ul(['Passer PSPO 2', 'vendre BTC', 'Organiser anniversaire'])},
    {texte: ul(['Passer PSPO 2', 'Relire le bail du local', 'vendre BTC',
      'Organiser anniversaire'])}
  ]);

  const r = await lancement2.analyser(ctx);
  assert.strictEqual(r.actif, true);
  assert.deepStrictEqual(r.aRetirer.map((x) => x.ref), [],
    'la tache masquee a disparu de la liste parce que nous avons cesse de la publier');
});

// Le filtre ne doit pas devenir un parachute general : une tache d'un projet qui
// alimente toujours les canaux reste proposee a la suppression quand sa ligne
// disparait, sinon la synchro entrante ne servirait plus a rien.
test('une tache d un projet diffuse reste proposee a la suppression', async () => {
  const ctx = contexte([
    projet({id: 'vu', prefixe: 'VU', titre: 'Vu', dernier_n: 1,
      taches: [tache({n: 1, titre: 'Relire le bail du local'})]})
  ]);
  ctx.lireMessages = messages([
    {texte: ul(['Passer PSPO 2', 'vendre BTC', 'Organiser anniversaire'])},
    {texte: ul(['Passer PSPO 2', 'Relire le bail du local', 'vendre BTC',
      'Organiser anniversaire'])}
  ]);

  const r = await lancement2.analyser(ctx);
  assert.deepStrictEqual(r.aRetirer.map((x) => x.ref), ['VU1']);
});

/* ---------- barrer une ligne reste un geste du proprietaire ---------- */

const sortante = require('../server/liste-sortante');

function portefeuille() {
  return [
    projet({id: 'vu', prefixe: 'VU', titre: 'Vu', dernier_n: 3, taches: [
      tache({n: 1, titre: 'Passer PSPO 2'}),
      tache({n: 2, titre: 'Relancer le prestataire'}),
      tache({n: 3, titre: 'Preparer la plaquette'})
    ]}),
    projet({id: 'tu', prefixe: 'TU', titre: 'Tu', diffuse: false, dernier_n: 1,
      taches: [tache({n: 1, titre: 'Relire le bail du local'})]})
  ];
}

const AVANT = ['Passer PSPO 2', 'Relancer le prestataire', 'Preparer la plaquette',
  'Relire le bail du local'];

// Le cas que le filtre doit laisser passer. La tache masquee disparait d'une
// liste ecrite par le proprietaire : il l'a barree lui-meme, et retirer un
// projet des canaux ne doit pas lui enlever ce geste.
test('une tache masquee barree dans une liste du proprietaire est bien proposee', async () => {
  const ctx = contexte(portefeuille());
  // Notre dernier envoi connu est un autre message : la liste courante n'est
  // donc pas la notre.
  sortante.memoriserPublication(ctx.dataDir, [
    {ref: 'VU1', libelle: 'Passer PSPO 2'},
    {ref: 'VU2', libelle: 'Relancer le prestataire'}
  ]);
  ctx.lireMessages = messages([
    {texte: ul(['Passer PSPO 2', 'Relancer le prestataire', 'Preparer la plaquette'])},
    {texte: ul(AVANT)}
  ]);

  const r = await lancement2.analyser(ctx);
  assert.deepStrictEqual(r.aRetirer.map((x) => x.ref), ['TU1']);
});

// Le meme texte, mais c'est nous qui l'avons envoye : l'absence de la tache
// masquee vient de notre filtre, elle ne prouve rien.
test('la meme liste, envoyee par le secretariat, ne prouve rien', async () => {
  const ctx = contexte(portefeuille());
  sortante.memoriserPublication(ctx.dataDir, [
    {ref: 'VU1', libelle: 'Passer PSPO 2'},
    {ref: 'VU2', libelle: 'Relancer le prestataire'},
    {ref: 'VU3', libelle: 'Preparer la plaquette'}
  ]);
  ctx.lireMessages = messages([
    {texte: ul(['Passer PSPO 2', 'Relancer le prestataire', 'Preparer la plaquette'])},
    {texte: ul(AVANT)}
  ]);

  const r = await lancement2.analyser(ctx);
  assert.deepStrictEqual(r.aRetirer.map((x) => x.ref), [],
    'notre propre silence ne vaut pas un geste du proprietaire');
});

// Une tache d'un projet qui alimente toujours les canaux disparait de notre
// propre liste : la seule explication est que le proprietaire l'a barree, car
// notre filtre ne la toucherait pas. Elle reste donc proposee.
test('dans notre propre liste, une tache diffusee disparue reste proposee', async () => {
  const ctx = contexte(portefeuille());
  sortante.memoriserPublication(ctx.dataDir, [
    {ref: 'VU1', libelle: 'Passer PSPO 2'},
    {ref: 'VU2', libelle: 'Relancer le prestataire'},
    {ref: 'TU1', libelle: 'Relire le bail du local'}
  ]);
  ctx.lireMessages = messages([
    {texte: ul(['Passer PSPO 2', 'Relancer le prestataire', 'Relire le bail du local'])},
    {texte: ul(AVANT)}
  ]);

  const r = await lancement2.analyser(ctx);
  assert.deepStrictEqual(r.aRetirer.map((x) => x.ref), ['VU3']);
});
