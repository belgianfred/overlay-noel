/*
  Automatiseur – exécuté par GitHub (workflow .github/workflows/automatiseur.yml)
  chaque fois que la page de gestion enregistre un événement dans evenements/dernier.json.

  1. Lit l'événement, les règles (regles.json) et les profils (profils.json).
  2. Met de côté le contenu actuel des fichiers de message concernés (evenements/sauvegarde.json).
  3. Publie le profil prévu par la règle dans ces fichiers de message.
  4. Attend la durée prévue, puis remet le contenu mis de côté.
  À chaque envoi, recalcule le fichier final de chaque écran (ecrans/SITE-pipN.json), le seul lu par les boîtiers.
  5. Note chaque action dans evenements/journal.json.

  Événements particuliers :
  - "urgence"  : message d'urgence saisi dans la page de gestion, publié partout ;
  - "retablir" : remet immédiatement les messages d'origine.
*/
'use strict';
const fs = require('fs');
const { execSync } = require('child_process');

const FICHIER_EVENEMENT = 'evenements/dernier.json';
const FICHIER_SAUVEGARDE = 'evenements/sauvegarde.json';
const FICHIER_JOURNAL = 'evenements/journal.json';
const FLUX = ['pip1', 'pip2', 'pip3', 'pip4'];
const NOMS_FLUX = { pip1: 'PIP1 SIS', pip2: 'PIP2 PMU', pip3: 'PIP3 Marbles', pip4: 'PIP4 UKRA Racing' };
const DUREE_MAX = 30 * 60; // secondes

function lire(chemin, defaut) {
  try { return JSON.parse(fs.readFileSync(chemin, 'utf8')); } catch (e) { return defaut; }
}
function ecrire(chemin, objet) {
  fs.mkdirSync(require('path').dirname(chemin), { recursive: true });
  fs.writeFileSync(chemin, JSON.stringify(objet, null, 2) + '\n');
}
function git(commande) {
  return execSync('git ' + commande, { stdio: 'pipe' }).toString().trim();
}
function attendre(secondes) {
  return new Promise((ok) => setTimeout(ok, secondes * 1000));
}
function heure() {
  return new Date().toLocaleTimeString('fr-BE', { timeZone: 'Europe/Brussels' });
}

function noter(texte) {
  const journal = lire(FICHIER_JOURNAL, { entrees: [] });
  journal.entrees.unshift({ horodatage: new Date().toISOString(), texte });
  journal.entrees = journal.entrees.slice(0, 50);
  ecrire(FICHIER_JOURNAL, journal);
  console.log(`[${heure()}] ${texte}`);
}

// ---- Fichier final de chaque écran (ecrans/SITE-pipN.json) ----
// Le boîtier ne lit que ce fichier : il contient le message à afficher, déjà choisi
// dans l'ordre de priorité écran > site > flux (même règle que la page de gestion).
function messageFinal(site, flux) {
  const sources = [`configs/${site}-${flux}.json`, `configs/site-${site}.json`, `config-${flux}.json`];
  for (const chemin of sources) {
    if (!fs.existsSync(chemin)) continue;
    let c;
    try { c = JSON.parse(fs.readFileSync(chemin, 'utf8')); } catch (e) { continue; }
    if (c && c.actif) return JSON.stringify(c) + '\n';
  }
  return JSON.stringify({ actif: false }) + '\n';
}
function majEcrans() {
  if (!fs.existsSync('ecrans')) return 0; // pages des écrans pas encore créées
  const sites = ((lire('sites.json', { sites: [] }).sites) || []).filter((s) => /^\d{4}$/.test(s.id));
  let n = 0;
  sites.forEach((s) => FLUX.forEach((f) => {
    const chemin = `ecrans/${s.id}-${f}.json`;
    const texte = messageFinal(s.id, f);
    const actuel = fs.existsSync(chemin) ? fs.readFileSync(chemin, 'utf8') : null;
    if (actuel !== texte) { fs.writeFileSync(chemin, texte); n++; }
  }));
  return n;
}

// Envoie les modifications sur GitHub (réessaie si quelqu'un a publié en même temps).
// Les fichiers finaux des écrans sont recalculés après chaque mise à jour depuis GitHub,
// pour tenir compte de ce que la page de gestion a pu publier entre-temps.
async function envoyer(message) {
  git('add -A');
  try { git(`commit -m ${JSON.stringify(message)}`); } catch (e) { /* rien de neuf : les écrans peuvent quand même être à recalculer */ }
  for (let essai = 1; essai <= 5; essai++) {
    try {
      git('pull --rebase');
      const n = majEcrans();
      if (n) {
        git('add -A');
        git(`commit -m ${JSON.stringify(`Automatiseur : ${n} écran(s) mis à jour`)}`);
      }
      git('push');
      return;
    } catch (e) {
      try { git('rebase --abort'); } catch (e2) { /* pas de rebase en cours */ }
      console.log(`Envoi refusé (essai ${essai}), nouvel essai…`);
      await attendre(3);
    }
  }
  throw new Error('Envoi impossible après 5 essais');
}

// Fichiers de message touchés par une cible
function fichiersCibles(cible) {
  if (cible === 'partout') {
    // Tous les flux, et tous les messages de site et d'écran (sinon ils resteraient prioritaires)
    const fichiers = FLUX.map((f) => `config-${f}.json`);
    if (fs.existsSync('configs')) {
      fs.readdirSync('configs').filter((n) => n.endsWith('.json')).forEach((n) => fichiers.push(`configs/${n}`));
    }
    return fichiers;
  }
  if (FLUX.includes(cible)) return [`config-${cible}.json`];
  return [];
}
function libelleCible(cible) {
  return cible === 'partout' ? 'tous les écrans' : (NOMS_FLUX[cible] || cible);
}

// Garde le contenu actuel des fichiers, une seule fois par série d'événements
function mettreDeCote(fichiers) {
  const sauvegarde = lire(FICHIER_SAUVEGARDE, null) || { fichiers: {} };
  fichiers.forEach((f) => {
    if (!(f in sauvegarde.fichiers)) {
      sauvegarde.fichiers[f] = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
    }
  });
  ecrire(FICHIER_SAUVEGARDE, sauvegarde);
}
function retablir() {
  const sauvegarde = lire(FICHIER_SAUVEGARDE, null);
  if (!sauvegarde) return 0;
  const fichiers = Object.keys(sauvegarde.fichiers);
  fichiers.forEach((f) => {
    const contenu = sauvegarde.fichiers[f];
    if (contenu === null) { if (fs.existsSync(f)) fs.unlinkSync(f); }
    else fs.writeFileSync(f, contenu);
  });
  fs.unlinkSync(FICHIER_SAUVEGARDE);
  return fichiers.length;
}

function messageUrgence(texte, evenement) {
  return {
    actif: true,
    mode: 'composition',
    ignorerZones: true,
    composition: {
      enchainement: 'ensemble',
      elements: [{
        type: 'texte', lignes: [texte], x: 50, y: 50, taille: 56,
        couleurTexte: '#ffffff', couleurContour: '#000000', epaisseurContour: 0,
        fondTransparent: false, couleurFond: '#e0001b', opaciteFond: 95,
        entree: 'zoom', effet: 'pulsation',
      }],
    },
    son: null,
    automatique: { declencheur: evenement.declencheur, id: evenement.id },
    maj: new Date().toISOString(),
  };
}

async function principal() {
  git('config user.name "Automatiseur"');
  git('config user.email "automatiseur@users.noreply.github.com"');

  const evenement = lire(FICHIER_EVENEMENT, null);
  if (!evenement || !evenement.declencheur) { console.log('Aucun événement à traiter.'); return; }
  const nomEvenement = evenement.libelle || evenement.declencheur;

  // Rétablir immédiatement les messages d'origine
  if (evenement.declencheur === 'retablir') {
    const n = retablir();
    noter(n ? `Rétablissement demandé : ${n} message(s) d'origine remis.` : 'Rétablissement demandé : rien à rétablir.');
    await envoyer('Automatiseur : rétablissement des messages');
    return;
  }

  // Ce qu'il faut publier, où, et combien de temps
  let config, cible, duree;
  if (evenement.declencheur === 'urgence') {
    if (!evenement.texte) { noter('Urgence ignorée : message vide.'); await envoyer('Automatiseur : journal'); return; }
    config = messageUrgence(evenement.texte, evenement);
    cible = 'partout';
    duree = Number(evenement.duree) || 0;
  } else {
    const regle = (lire('regles.json', { regles: {} }).regles || {})[evenement.declencheur];
    if (!regle || !regle.profil) {
      noter(`${nomEvenement} : aucune règle définie, rien n'est publié.`);
      await envoyer('Automatiseur : journal');
      return;
    }
    const profil = (lire('profils.json', { profils: [] }).profils || []).find((p) => p.nom === regle.profil);
    if (!profil) {
      noter(`${nomEvenement} : le profil « ${regle.profil} » est introuvable, rien n'est publié.`);
      await envoyer('Automatiseur : journal');
      return;
    }
    config = Object.assign({}, profil.config, {
      actif: true,
      automatique: { declencheur: evenement.declencheur, id: evenement.id },
      maj: new Date().toISOString(),
    });
    cible = regle.cible || 'partout';
    duree = Number(regle.duree) || 0;
  }
  duree = Math.max(0, Math.min(DUREE_MAX, duree));

  // Publication
  const fichiers = fichiersCibles(cible);
  if (!fichiers.length) { noter(`${nomEvenement} : cible inconnue (${cible}).`); await envoyer('Automatiseur : journal'); return; }
  mettreDeCote(fichiers);
  fichiers.forEach((f) => ecrire(f, config));
  noter(`${nomEvenement} → publié sur ${libelleCible(cible)}` + (duree ? ` pendant ${duree} s.` : ' jusqu\'au rétablissement.'));
  await envoyer(`Automatiseur : ${nomEvenement}`);

  if (!duree) return;

  // Attente, puis rétablissement (sauf si un nouvel événement est arrivé entre-temps)
  await attendre(duree);
  git('pull --rebase');
  const actuel = lire(FICHIER_EVENEMENT, {});
  if (actuel.id !== evenement.id) { console.log('Un nouvel événement a remplacé celui-ci : pas de rétablissement.'); return; }
  const n = retablir();
  noter(`${nomEvenement} : fin après ${duree} s, ${n} message(s) d'origine remis.`);
  await envoyer(`Automatiseur : fin de ${nomEvenement}`);
}

principal().catch((e) => { console.error(e); process.exit(1); });
