/*
  Lecteur d'overlay commun à toutes les pages overlay.
  - overlay-pip1.html … overlay-pip4.html : lisent config-pip1.json … config-pip4.json (adresses à mettre dans le manager).
  - overlay.html?apercu=1 : aperçu utilisé par admin.html.
  - overlay.html sans paramètre : lit config.json (ancien fonctionnement).
  Écrit en JavaScript ancien (ES5) pour le navigateur des boîtiers (Chrome 83).
*/
  var modeApercu = window.location.search.indexOf('apercu') !== -1;
  // Flux : fixé par la page (overlay-pip1.html…) ou, à défaut, par ?flux= dans l'adresse
  var fluxParam = window.FLUX_OVERLAY || (window.location.search.match(/[?&]flux=([a-z0-9-]+)/i) || [])[1];
  // Site (External Id) : fixé par la page d'un écran (ecrans/0452-pip2.html) ou par ?site=
  var siteParam = window.OVERLAY_SITE || (window.location.search.match(/[?&]site=([0-9a-z-]+)/i) || [])[1];
  var fichierConfig = fluxParam ? 'config-' + fluxParam.toLowerCase() + '.json' : 'config.json';
  // Fichier lu :
  //   - page d'un écran (site + flux) : son fichier final ecrans/SITE-pipN.json, qui contient déjà
  //     le message choisi (écran > site > flux) par la page de gestion ou l'automatiseur : 1 seule requête ;
  //   - page d'un flux (overlay-pipN.html) : config-pipN.json.
  var fichiersConfig = (siteParam && fluxParam)
    ? ['ecrans/' + siteParam + '-' + fluxParam.toLowerCase() + '.json']
    : [fichierConfig];
  var imagesApercu = {};
  var minuteries = [];        // minuteries du contenu affiché (alternances, diaporamas, séquences, son)
  var minuteriesCycle = [];   // minuteries du réglage « Affichage » (une fois, répétition)
  var sonActuel = null;
  var sonsElements = [];   // sons des éléments « Son » de la composition
  var dernierTexte = '';
  var configActuelle = null;
  var selection = -1;         // élément choisi dans l'aperçu (composition)
  var lectureApercu = false;  // aperçu : la séquence est-elle en cours de lecture ?

  function el(id) { return document.getElementById(id); }
  function nombre(v, defaut) { var n = parseFloat(v); return isNaN(n) ? defaut : n; }
  function borne(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function rgba(hex, opacite) {
    var h = (hex || '#000000').replace('#', '');
    if (h.length === 3) { h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; }
    var r = parseInt(h.substr(0, 2), 16) || 0;
    var g = parseInt(h.substr(2, 2), 16) || 0;
    var b = parseInt(h.substr(4, 2), 16) || 0;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + (nombre(opacite, 100) / 100) + ')';
  }

  // Contour du texte : ombres décalées tout autour des lettres
  function contour(epaisseur, couleur) {
    var e = nombre(epaisseur, 0);
    if (e <= 0) { return 'none'; }
    var pas = e > 2 ? 16 : 8;
    var ombres = [];
    for (var i = 0; i < pas; i++) {
      var a = (2 * Math.PI * i) / pas;
      ombres.push((Math.cos(a) * e).toFixed(2) + 'px ' + (Math.sin(a) * e).toFixed(2) + 'px 0 ' + couleur);
    }
    return ombres.join(', ');
  }

  function source(chemin) {
    if (modeApercu && imagesApercu[chemin]) { return imagesApercu[chemin]; }
    return chemin;
  }

  function toutArreter() {
    for (var i = 0; i < minuteries.length; i++) { clearInterval(minuteries[i]); clearTimeout(minuteries[i]); }
    minuteries = [];
    if (sonActuel) { try { sonActuel.pause(); } catch (e) {} sonActuel = null; }
    for (var s = 0; s < sonsElements.length; s++) { try { sonsElements[s].pause(); } catch (e2) {} }
    sonsElements = [];
    var videos = document.getElementsByTagName('video');
    for (var v = 0; v < videos.length; v++) { try { videos[v].pause(); } catch (e) {} }
  }

  // Texte qui alterne entre plusieurs lignes (fondu)
  function alterner(span, lignes, dureeSecondes) {
    if (lignes.length < 2) { return; }
    var i = 0;
    minuteries.push(setInterval(function () {
      span.style.opacity = 0;
      minuteries.push(setTimeout(function () {
        i = (i + 1) % lignes.length;
        span.textContent = lignes[i];
        span.style.opacity = 1;
      }, 500));
    }, nombre(dureeSecondes, 5) * 1000));
  }

  // ---------------------------------------------------------------
  // Modes « Texte » et « Image seule »
  // ---------------------------------------------------------------
  // Position verticale : 0 = collé en bas, 100 = collé en haut
  function placer(zone, c) {
    var h;
    if (c.hauteur !== undefined) {
      h = borne(nombre(c.hauteur, 20), 0, 100);
    } else {
      h = c.position === 'haut' ? 100 - nombre(c.marge, 10) : nombre(c.marge, 10); // ancien format
    }
    var inverse = 100 - h;
    zone.style.bottom = '';
    zone.style.top = inverse + '%';
    zone.style.webkitTransform = 'translateY(-' + inverse + '%)';
    zone.style.transform = 'translateY(-' + inverse + '%)';
  }

  function creerImage(chemin) {
    var img = document.createElement('img');
    img.onload = envoyerMesure;
    img.src = source(chemin);
    return img;
  }

  function afficherSimple(c) {
    var zone = el('zone');
    zone.className = '';
    placer(zone, c);

    if (c.mode === 'image') {
      zone.style.fontSize = '';
      if (c.image) {
        var img = creerImage(c.image);
        img.className = 'img-seule';
        img.style.width = nombre(c.largeur, 35) + '%';
        var hz = borne(nombre(c.horizontal, 50), 0, 100);
        zone.style.textAlign = 'left';
        img.style.position = 'relative';
        img.style.left = hz + '%';
        img.style.webkitTransform = 'translateX(-' + hz + '%)';
        img.style.transform = 'translateX(-' + hz + '%)';
        zone.appendChild(img);
        if (modeApercu) { rendreDeplacable(zone, img, c, 'horizontal'); }
      }
      return;
    }

    var messages = (c.messages || []).filter(function (m) { return m && m.length; });
    if (!messages.length) { return; }

    zone.style.fontSize = nombre(c.taille, 32) + 'px';
    zone.style.color = c.couleurTexte || '#ffffff';
    zone.style.textShadow = contour(c.epaisseurContour, c.couleurContour || '#000000');

    var fond = c.fondTransparent ? 'transparent' : rgba(c.couleurFond, c.opaciteFond);
    var fondImage = c.imageFond !== 'transparent';
    var aDroite = c.imageCote === 'droite';

    if (c.animation === 'defilant') {
      var bandeau = document.createElement('div');
      bandeau.className = 'bandeau';
      bandeau.style.background = (c.imageAccolee && !fondImage) ? 'transparent' : fond;
      var defile = document.createElement('span');
      defile.className = 'defile';
      var duree = nombre(c.vitesse, 20) + 's';
      defile.style.webkitAnimationDuration = duree;
      defile.style.animationDuration = duree;
      for (var k = 0; k < messages.length; k++) {
        var seg = document.createElement('span');
        seg.className = 'segment';
        var t = document.createElement('span');
        t.className = 'txt';
        t.textContent = messages[k];
        if (c.imageAccolee && !fondImage) { t.style.background = fond; }
        if (c.imageAccolee && !aDroite) { seg.appendChild(creerImage(c.imageAccolee)); }
        seg.appendChild(t);
        if (c.imageAccolee && aDroite) { seg.appendChild(creerImage(c.imageAccolee)); }
        defile.appendChild(seg);
      }
      bandeau.appendChild(defile);
      zone.appendChild(bandeau);
      if (modeApercu) { rendreDeplacable(zone, bandeau, c, null); }
      return;
    }

    var groupe = document.createElement('div');
    groupe.className = 'groupe';
    var texte = document.createElement('span');
    texte.className = 'txt';
    texte.textContent = messages[0];
    if (c.imageAccolee && fondImage) {
      groupe.className = 'groupe avec-fond';
      groupe.style.background = fond;
    } else {
      texte.style.background = fond;
    }
    if (c.imageAccolee && !aDroite) { groupe.appendChild(creerImage(c.imageAccolee)); }
    groupe.appendChild(texte);
    if (c.imageAccolee && aDroite) { groupe.appendChild(creerImage(c.imageAccolee)); }
    // Position horizontale du texte (50 % = centré, comme avant)
    var hzt = borne(nombre(c.horizontalTexte, 50), 0, 100);
    zone.style.textAlign = 'left';
    groupe.style.position = 'relative';
    groupe.style.left = hzt + '%';
    groupe.style.webkitTransform = 'translateX(-' + hzt + '%)';
    groupe.style.transform = 'translateX(-' + hzt + '%)';
    zone.appendChild(groupe);
    if (modeApercu) { rendreDeplacable(zone, groupe, c, 'horizontalTexte'); }
    if (c.animation === 'alternance') { alterner(texte, messages, c.duree); }
  }

  // ---------------------------------------------------------------
  // Mode « Composition animée »
  // ---------------------------------------------------------------
  function creerDiaporama(e, images) {
    var boite = document.createElement('div');
    boite.className = 'diapo trans-' + (e.transition || 'fondu');
    var ratio = 0.5625;
    var imgs = [];
    function ajusterHauteur() {
      var largeur = boite.offsetWidth || 1;
      boite.style.height = Math.round(largeur * ratio) + 'px';
      envoyerMesure();
    }
    for (var i = 0; i < images.length; i++) {
      var img = document.createElement('img');
      img.className = 'diapo-img' + (i === 0 ? ' actif' : '');
      img.onload = function () {
        // hauteur du diaporama = celle de l'image la plus haute (à largeur égale)
        if (this.naturalWidth) {
          var r = this.naturalHeight / this.naturalWidth;
          ratio = boite.getAttribute('data-ratio') ? Math.max(ratio, r) : r;
          boite.setAttribute('data-ratio', ratio);
        }
        ajusterHauteur();
      };
      img.src = source(images[i]);
      imgs.push(img);
      boite.appendChild(img);
    }
    var actuel = 0;
    minuteries.push(setInterval(function () {
      var avant = imgs[actuel];
      actuel = (actuel + 1) % imgs.length;
      var suivant = imgs[actuel];
      // Remet l'image suivante à sa position de départ sans animation
      suivant.style.transition = 'none';
      suivant.className = 'diapo-img';
      void suivant.offsetWidth;
      suivant.style.transition = '';
      avant.className = 'diapo-img sortie';
      suivant.className = 'diapo-img actif';
    }, borne(nombre(e.duree, 5), 1, 60) * 1000));
    minuteries.push(setTimeout(ajusterHauteur, 50));
    return boite;
  }

  function creerElement(e, index) {
    if (e.type === 'son') {
      // élément « Son » : rien à l'écran, juste une place dans la liste (pour garder les numéros)
      var vide = document.createElement('div');
      vide.className = 'el-son';
      vide.setAttribute('data-index', index);
      return vide;
    }
    var pos = document.createElement('div');
    pos.className = 'el-pos';
    pos.setAttribute('data-index', index);
    pos.style.left = borne(nombre(e.x, 50), 0, 100) + '%';
    pos.style.top = borne(nombre(e.y, 50), 0, 100) + '%';

    var entree = document.createElement('div');
    entree.className = 'el-entree' + (e.entree && e.entree !== 'aucune' ? ' entree-' + e.entree : '');
    var effet = document.createElement('div');
    effet.className = 'el-effet' + (e.effet && e.effet !== 'aucun' ? ' effet-' + e.effet : '');

    if (e.type === 'image') {
      pos.style.width = borne(nombre(e.largeur, 30), 1, 100) + '%';
      var images = (e.images || []).filter(function (x) { return x; });
      if (images.length === 1) {
        var img = creerImage(images[0]);
        effet.appendChild(img);
      } else if (images.length > 1) {
        effet.appendChild(creerDiaporama(e, images));
      }
    } else if (e.type === 'video') {
      pos.style.width = borne(nombre(e.largeur, 30), 1, 100) + '%';
      if (e.video) {
        var v = document.createElement('video');
        v.loop = true;
        v.autoplay = true;
        v.setAttribute('playsinline', '');
        v.muted = !e.sonVideo || modeApercu;
        if (v.muted) { v.setAttribute('muted', ''); }
        v.onloadedmetadata = envoyerMesure;
        v.src = source(e.video);
        effet.appendChild(v);
        try { var p = v.play(); if (p && p.catch) { p.catch(function () {}); } } catch (err) {}
      }
    } else if (e.mouvement === 'defilant') {
      // texte défilant : bandeau sur toute la largeur, à la hauteur choisie
      var lignesD = (e.lignes || []).filter(function (l) { return l && l.length; });
      pos.style.fontSize = borne(nombre(e.taille, 40), 8, 200) + 'px';
      pos.style.left = '50%';
      pos.style.width = '100%';
      var bandeau = document.createElement('div');
      bandeau.className = 'bandeau';
      bandeau.style.background = e.fondTransparent ? 'transparent' : rgba(e.couleurFond, e.opaciteFond);
      bandeau.style.color = e.couleurTexte || '#ffffff';
      bandeau.style.textShadow = contour(e.epaisseurContour, e.couleurContour || '#000000');
      var defile = document.createElement('span');
      defile.className = 'defile';
      var dureeD = borne(nombre(e.vitesse, 15), 3, 120) + 's';
      defile.style.webkitAnimationDuration = dureeD;
      defile.style.animationDuration = dureeD;
      for (var k = 0; k < lignesD.length; k++) {
        var seg = document.createElement('span');
        seg.className = 'segment';
        var t = document.createElement('span');
        t.className = 'txt';
        t.textContent = lignesD[k];
        seg.appendChild(t);
        defile.appendChild(seg);
      }
      bandeau.appendChild(defile);
      effet.appendChild(bandeau);
    } else {
      // texte
      var lignes = (e.lignes || []).filter(function (l) { return l && l.length; });
      pos.style.fontSize = borne(nombre(e.taille, 40), 8, 200) + 'px';
      var span = document.createElement('span');
      span.className = 'el-texte';
      span.textContent = lignes.length ? lignes[0] : '';
      span.style.color = e.couleurTexte || '#ffffff';
      span.style.textShadow = contour(e.epaisseurContour, e.couleurContour || '#000000');
      span.style.background = e.fondTransparent ? 'transparent' : rgba(e.couleurFond, e.opaciteFond);
      if (e.fondTransparent) { span.style.padding = '0'; }
      effet.appendChild(span);
      alterner(span, lignes, e.duree);
    }

    entree.appendChild(effet);
    pos.appendChild(entree);
    if (modeApercu) { rendreModifiable(pos, e, index); }
    return pos;
  }

  // Recalcule la hauteur des diaporamas d'un bloc (nécessaire quand il était caché)
  function ajusterDiapos(bloc) {
    var d = bloc.querySelectorAll('.diapo');
    for (var i = 0; i < d.length; i++) {
      var ratio = parseFloat(d[i].getAttribute('data-ratio')) || 0.5625;
      d[i].style.height = Math.round(d[i].offsetWidth * ratio) + 'px';
    }
  }

  // Enchaînement « l'un après l'autre » : chaque élément s'affiche pendant sa durée,
  // dans l'ordre de la liste, puis la séquence recommence.
  // Les éléments « toujours affichés » restent visibles pendant toute la séquence.
  function lancerSequence(blocs, elements) {
    var ordre = [];
    for (var i = 0; i < elements.length; i++) {
      if (!elements[i].toujours || elements[i].type === 'son') { ordre.push(i); }
    }
    if (!ordre.length) { return; }
    for (var j = 0; j < ordre.length; j++) { blocs[ordre[j]].style.display = 'none'; }
    var k = 0;
    function etape() {
      var n = ordre[k];
      var bloc = blocs[n];
      bloc.style.display = '';   // réafficher relance l'animation d'entrée
      ajusterDiapos(bloc);
      var v = bloc.querySelector('video');
      if (v) { try { v.currentTime = 0; var p = v.play(); if (p && p.catch) { p.catch(function () {}); } } catch (e) {} }
      if (elements[n].type === 'son') { jouerSonElement(elements[n]); }
      minuteries.push(setTimeout(function () {
        if (ordre.length > 1) { bloc.style.display = 'none'; }
        k = (k + 1) % ordre.length;
        etape();
      }, borne(nombre(elements[n].dureeAffichage, 5), 1, 600) * 1000));
    }
    etape();
  }

  // Enchaînement « tous ensemble » avec minutage : chaque élément apparaît à « debut » secondes
  // et disparaît à « fin » secondes (0 = reste affiché), à partir du moment où le message s'affiche.
  // Joue le son d'un élément « Son » (jamais dans l'aperçu de la page de gestion)
  function jouerSonElement(e) {
    if (modeApercu || !e.fichier) { return; }
    try {
      var a = new Audio(source(e.fichier));
      a.volume = borne(nombre(e.volume, 80), 0, 100) / 100;
      sonsElements.push(a);
      var p = a.play();
      if (p && p.catch) { p.catch(function () {}); }
    } catch (err) {}
  }

  function lancerChronologie(blocs, elements) {
    function montrer(bloc) {
      return function () {
        bloc.style.display = '';   // réafficher relance l'animation d'entrée
        ajusterDiapos(bloc);
        var v = bloc.querySelector('video');
        if (v) { try { v.currentTime = 0; var p = v.play(); if (p && p.catch) { p.catch(function () {}); } } catch (e) {} }
      };
    }
    function cacher(bloc) { return function () { bloc.style.display = 'none'; }; }
    for (var i = 0; i < elements.length; i++) {
      var d = borne(nombre(elements[i].debut, 0), 0, 3600);
      var f = borne(nombre(elements[i].fin, 0), 0, 3600);
      if (elements[i].type === 'son') {
        minuteries.push(setTimeout((function (e) { return function () { jouerSonElement(e); }; })(elements[i]), d * 1000));
        continue;
      }
      if (d > 0) {
        blocs[i].style.display = 'none';
        minuteries.push(setTimeout(montrer(blocs[i]), d * 1000));
      }
      if (f > 0 && f > d) { minuteries.push(setTimeout(cacher(blocs[i]), f * 1000)); }
    }
  }

  function afficherComposition(c) {
    var compo = el('compo');
    compo.className = '';
    var elements = (c.composition && c.composition.elements) || [];
    var blocs = [];
    for (var i = 0; i < elements.length; i++) {
      blocs.push(compo.appendChild(creerElement(elements[i], i)));
    }
    // Dans l'aperçu, tous les éléments restent visibles pour les placer, sauf pendant « Lire la séquence »
    var sequence = c.composition && c.composition.enchainement === 'sequence';
    if (!modeApercu || lectureApercu) {
      if (sequence) { lancerSequence(blocs, elements); }
      else { lancerChronologie(blocs, elements); }
    }
  }

  // ---------------------------------------------------------------
  // Son (une fois à l'affichage, ou à intervalle régulier)
  // ---------------------------------------------------------------
  function gererSon(c) {
    if (modeApercu) { return; } // jamais de son dans l'aperçu de la page de gestion
    var s = c.son;
    if (!s || !s.fichier) { return; }
    var audio = new Audio(source(s.fichier));
    audio.volume = borne(nombre(s.volume, 80), 0, 100) / 100;
    sonActuel = audio;
    function jouer() {
      try {
        audio.currentTime = 0;
        var p = audio.play();
        if (p && p.catch) { p.catch(function () {}); }
      } catch (e) {}
    }
    jouer();
    // Si le message ne s'affiche pas en permanence, le son est joué à chaque apparition seulement
    if (s.mode === 'intervalle' && modeAffichage(c) === 'permanent') {
      minuteries.push(setInterval(jouer, borne(nombre(s.intervalle, 10), 1, 1440) * 60000));
    }
  }

  // ---------------------------------------------------------------
  // Affichage général
  // ---------------------------------------------------------------
  // Réglage « Affichage » du message : permanent, une seule fois, ou toutes les X minutes.
  // Il ne dépend que du moment où le boîtier commence à afficher le message (pas de l'heure du boîtier).
  function modeAffichage(c) {
    var m = c && c.affichage && c.affichage.mode;
    return (m === 'unefois' || m === 'repetition') ? m : 'permanent';
  }

  // Efface le contenu affiché (sans toucher au cycle d'affichage)
  function viderContenu() {
    toutArreter();
    var zone = el('zone');
    var compo = el('compo');
    zone.innerHTML = '';
    zone.style.textAlign = '';
    zone.className = 'cache';
    compo.innerHTML = '';
    compo.className = 'cache';
  }
  // Construit et montre le contenu (relance les animations d'entrée et le son)
  // Son seul : rien n'est affiché sur les boîtiers ; dans l'aperçu, un repère indique que seul le son est joué
  function afficherRepereSon() {
    if (!modeApercu) { return; }
    var compo = el('compo');
    var d = document.createElement('div');
    d.className = 'repere-son';
    d.appendChild(document.createTextNode('\u266A Son seul \u2013 rien n\u2019est affich\u00e9 \u00e0 l\u2019\u00e9cran'));
    compo.appendChild(d);
    compo.className = '';
  }
  function montrerContenu(c) {
    viderContenu();
    if (c.mode === 'composition') { afficherComposition(c); }
    else if (c.mode === 'son') { afficherRepereSon(); }  // son seul : rien à l'écran
    else { afficherSimple(c); }
    gererSon(c);
    envoyerMesure();
  }

  function afficher(c) {
    configActuelle = c;
    for (var i = 0; i < minuteriesCycle.length; i++) { clearInterval(minuteriesCycle[i]); clearTimeout(minuteriesCycle[i]); }
    minuteriesCycle = [];
    viderContenu();
    if (!c || !c.actif) { envoyerMesure(); return; }

    var mode = modeAffichage(c);
    // Dans l'aperçu de la page de gestion, le message reste visible pour pouvoir le régler
    if (modeApercu || mode === 'permanent') { montrerContenu(c); return; }

    var duree = borne(nombre(c.affichage.duree, 25), 1, 3600) * 1000;
    function apparition() {
      montrerContenu(c);
      minuteriesCycle.push(setTimeout(viderContenu, duree));
    }
    apparition();
    if (mode === 'repetition') {
      var intervalle = borne(nombre(c.affichage.intervalle, 8), 1, 1440) * 60000;
      minuteriesCycle.push(setInterval(apparition, Math.max(intervalle, duree + 1000)));
    }
  }

  // ---------------------------------------------------------------
  // Aperçu : déplacement à la souris (texte et image seule)
  // champH : réglage horizontal modifié ('horizontal', 'horizontalTexte'), ou null (bandeau défilant : vertical seulement)
  // ---------------------------------------------------------------
  function rendreDeplacable(zone, cible, c, champH) {
    cible.className += ' modifiable';
    // Pas de « glisser l'image » du navigateur : c'est nous qui déplaçons le message
    cible.setAttribute('draggable', 'false');
    cible.ondragstart = function () { return false; };
    var imgs = cible.getElementsByTagName('img');
    for (var k = 0; k < imgs.length; k++) { imgs[k].setAttribute('draggable', 'false'); }
    var evDebut = window.PointerEvent ? 'pointerdown' : 'mousedown';
    var evBouger = window.PointerEvent ? 'pointermove' : 'mousemove';
    var evFin = window.PointerEvent ? 'pointerup' : 'mouseup';
    cible.addEventListener(evDebut, function (ev) {
      ev.preventDefault();
      var departX = ev.clientX, departY = ev.clientY;
      var h0 = borne(nombre(c.hauteur, 20), 0, 100);
      var x0 = champH ? borne(nombre(c[champH], 50), 0, 100) : 50;
      var libreY = Math.max(1, window.innerHeight - zone.offsetHeight);
      var libreX = Math.max(1, window.innerWidth - cible.offsetWidth);
      function bouger(m) {
        var h = Math.round(borne(h0 - (m.clientY - departY) / libreY * 100, 0, 100));
        var inverse = 100 - h;
        c.hauteur = h;
        zone.style.top = inverse + '%';
        zone.style.webkitTransform = 'translateY(-' + inverse + '%)';
        zone.style.transform = 'translateY(-' + inverse + '%)';
        var message = { type: 'deplacementSimple', hauteur: h };
        if (champH) {
          var x = Math.round(borne(x0 + (m.clientX - departX) / libreX * 100, 0, 100));
          c[champH] = x;
          cible.style.left = x + '%';
          cible.style.webkitTransform = 'translateX(-' + x + '%)';
          cible.style.transform = 'translateX(-' + x + '%)';
          message.horizontal = x;
        }
        window.parent.postMessage(message, '*');
        envoyerMesure();
      }
      function lacher() {
        document.removeEventListener(evBouger, bouger);
        document.removeEventListener(evFin, lacher);
      }
      document.addEventListener(evBouger, bouger);
      document.addEventListener(evFin, lacher);
    });
  }

  // ---------------------------------------------------------------
  // Aperçu : déplacement et redimensionnement à la souris
  // ---------------------------------------------------------------
  function rendreModifiable(pos, e, index) {
    pos.className += ' modifiable' + (index === selection ? ' choisi' : '');
    var poignee = document.createElement('div');
    poignee.className = 'poignee';
    pos.appendChild(poignee);

    function signalerSelection() {
      selection = index;
      var tous = document.querySelectorAll('#compo .el-pos');
      for (var i = 0; i < tous.length; i++) {
        tous[i].className = tous[i].className.replace(' choisi', '') + (Number(tous[i].getAttribute('data-index')) === index ? ' choisi' : '');
      }
      window.parent.postMessage({ type: 'selection', index: index }, '*');
    }

    pos.addEventListener('mousedown', function (ev) {
      if (ev.target === poignee) { return; }
      ev.preventDefault();
      signalerSelection();
      var departX = ev.clientX, departY = ev.clientY;
      var x0 = nombre(e.x, 50), y0 = nombre(e.y, 50);
      function bouger(m) {
        var x = borne(x0 + (m.clientX - departX) / window.innerWidth * 100, 0, 100);
        var y = borne(y0 + (m.clientY - departY) / window.innerHeight * 100, 0, 100);
        x = Math.round(x * 10) / 10; y = Math.round(y * 10) / 10;
        if (e.type === 'texte' && e.mouvement === 'defilant') { x = x0; } // le bandeau défilant prend toute la largeur
        e.x = x; e.y = y;
        if (!(e.type === 'texte' && e.mouvement === 'defilant')) { pos.style.left = x + '%'; }
        pos.style.top = y + '%';
        window.parent.postMessage({ type: 'deplacement', index: index, x: x, y: y }, '*');
        envoyerMesure();
      }
      function lacher() {
        document.removeEventListener('mousemove', bouger);
        document.removeEventListener('mouseup', lacher);
      }
      document.addEventListener('mousemove', bouger);
      document.addEventListener('mouseup', lacher);
    });

    poignee.addEventListener('mousedown', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      signalerSelection();
      var departX = ev.clientX;
      var largeurDepart = pos.getBoundingClientRect().width || 1;
      var l0 = nombre(e.largeur, 30), t0 = nombre(e.taille, 40);
      function bouger(m) {
        // l'élément est centré : il grandit des deux côtés
        var rapport = Math.max(0.05, (largeurDepart + 2 * (m.clientX - departX)) / largeurDepart);
        if (e.type === 'texte') {
          e.taille = Math.round(borne(t0 * rapport, 8, 200));
          pos.style.fontSize = e.taille + 'px';
          window.parent.postMessage({ type: 'redimension', index: index, taille: e.taille }, '*');
        } else {
          e.largeur = Math.round(borne(l0 * rapport, 1, 100) * 10) / 10;
          pos.style.width = e.largeur + '%';
          window.parent.postMessage({ type: 'redimension', index: index, largeur: e.largeur }, '*');
        }
        envoyerMesure();
      }
      function lacher() {
        document.removeEventListener('mousemove', bouger);
        document.removeEventListener('mouseup', lacher);
        // le diaporama recalcule sa hauteur après un redimensionnement
        var d = pos.querySelector('.diapo');
        if (d && d.getAttribute('data-ratio')) { d.style.height = Math.round(d.offsetWidth * parseFloat(d.getAttribute('data-ratio'))) + 'px'; }
        envoyerMesure();
      }
      document.addEventListener('mousemove', bouger);
      document.addEventListener('mouseup', lacher);
    });
  }

  // ---------------------------------------------------------------
  // Mesure des surfaces occupées (aperçu uniquement)
  // ---------------------------------------------------------------
  function enPourcent(r) {
    var L = window.innerWidth, H = window.innerHeight;
    return {
      x1: Math.max(0, r.left / L * 100), y1: Math.max(0, r.top / H * 100),
      x2: Math.min(100, r.right / L * 100), y2: Math.min(100, r.bottom / H * 100)
    };
  }
  function union(a, b) {
    if (!a) { return b; }
    return { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
             right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) };
  }
  // Mesure un bloc ; si son texte alterne, garde la plus grande surface de toutes les lignes
  function mesurerBloc(bloc, span, lignes) {
    var r = null;
    if (span && lignes && lignes.length > 1) {
      var original = span.textContent;
      for (var i = 0; i < lignes.length; i++) {
        if (!lignes[i]) { continue; }
        span.textContent = lignes[i];
        var b = bloc.getBoundingClientRect();
        if (b.width && b.height) { r = union(r, b); }
      }
      span.textContent = original;
    } else {
      var b2 = bloc.getBoundingClientRect();
      if (b2.width && b2.height) { r = b2; }
    }
    return r;
  }
  function envoyerMesure() {
    if (!modeApercu || !window.parent) { return; }
    if (lectureApercu) { return; } // pendant la lecture, la vérification garde les mesures de tous les éléments
    var rects = [];
    var c = configActuelle;
    if (c && c.actif && c.mode === 'composition') {
      var blocs = document.querySelectorAll('#compo .el-pos');
      var elements = ((c.composition && c.composition.elements) || []).filter(function (x) { return x.type !== 'son'; });
      for (var i = 0; i < blocs.length; i++) {
        var e = elements[i] || {};
        var r = mesurerBloc(blocs[i], blocs[i].querySelector('.el-texte'), e.type === 'texte' ? e.lignes : null);
        if (r) { rects.push(enPourcent(r)); }
      }
    } else {
      var zone = el('zone');
      if (zone.className !== 'cache' && zone.firstChild) {
        var texte = document.querySelector('#zone .groupe .txt');
        var lignes = (c && c.animation === 'alternance') ? c.messages : null;
        var r2 = mesurerBloc(zone.firstChild, texte, lignes);
        if (r2) { rects.push(enPourcent(r2)); }
      }
    }
    window.parent.postMessage({ type: 'mesure', rects: rects }, '*');
  }

  // ---------------------------------------------------------------
  // Lecture de la configuration (boîtiers)
  // ---------------------------------------------------------------
  // Lit tous les fichiers de la liste, puis affiche le premier message actif par ordre de priorité.
  function lireConfig() {
    var resultats = [];
    var restants = fichiersConfig.length;
    function lire(i) {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', fichiersConfig[i] + '?t=' + new Date().getTime(), true);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) { return; }
        if (xhr.status === 200) { resultats[i] = { texte: xhr.responseText }; }
        else if (xhr.status === 404) { resultats[i] = { absent: true }; }
        else { resultats[i] = { erreur: true }; }  // réseau coupé, serveur indisponible…
        restants--;
        if (restants === 0) { choisir(resultats); }
      };
      xhr.send();
    }
    for (var i = 0; i < fichiersConfig.length; i++) { lire(i); }
  }
  function choisir(resultats) {
    var choisi = null, existe = false;
    for (var i = 0; i < resultats.length; i++) {
      var r = resultats[i];
      if (r.erreur) { return; } // en cas de doute, on garde l'affichage actuel
      if (!r.texte) { continue; }
      existe = true;
      try {
        var c = JSON.parse(r.texte);
        if (c && c.actif) { choisi = r.texte; break; }
      } catch (e) { return; } // fichier illisible : on garde l'affichage actuel
    }
    var cle = choisi || (existe ? 'masque' : 'aucun');
    if (cle === dernierTexte) { return; }   // rien n'a changé
    dernierTexte = cle;
    afficher(choisi ? JSON.parse(choisi) : { actif: false });
  }

  if (modeApercu) {
    window.addEventListener('message', function (e) {
      var d = e.data;
      if (d && d.type === 'apercu') {
        imagesApercu = d.images || {};
        selection = typeof d.selection === 'number' ? d.selection : -1;
        lectureApercu = !!d.lecture;
        afficher(d.config);
      }
    });
    if (window.parent) { window.parent.postMessage({ type: 'pret' }, '*'); }
  } else {
    lireConfig();
    // Relecture du message toutes les 30 s (5 s = réglage de test uniquement : 6 fois plus de requêtes).
    setInterval(lireConfig, 30000);
  }
