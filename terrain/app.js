/* ChorusLog terrain : poses et récupérations notées sur le téléphone, sans réseau, puis transmises à ChorusLog, par
   des QR montrés à la caméra de l'ordinateur (sans les photos) ou par un fichier.
   Règles : scanner enregistre, sans autre appui, et chaque changement est réécrit ; « enregistrée » n'est dit qu'après relecture ; chaque
   pose est écrite à deux endroits (IndexedDB, et double dans localStorage) ; rien n'est effacé sans demande ; `recu` n'est
   posé que par la confirmation de ChorusLog, et chaque fichier contient toutes les poses ; un manque (GPS, caméra, photo) n'empêche jamais d'enregistrer. */
"use strict";

const $ = (s) => document.querySelector(s);
const ECRANS = ["accueil", "scan", "choix", "geste", "fiche", "carte", "transmission"];
const GPS_PRECIS = 10;  // m : au-delà, la localisation est encore en cours (ChorusLog l'écrit dans la note de la pose)
const GPS_DUREE = 180000;  // ms : au-delà, la personne a pu s'éloigner de l'appareil
const RESCAN = 600000;  // ms : même étiquette scannée de nouveau, par erreur ?
const LOIN = 150;  // m entre la pose et sa récupération : bon appareil ?
const PHOTOS_JOURS = 60;  // les photos d'une pose finie ne sont renvoyées que pendant ce temps (poids du fichier)
const DOUBLE = "choruslog-terrain.poses";

let defile = 0;  // QR de la transmission
let poses = [], parc = {};  // {code: nom}
let cours = null;  // geste à l'écran = brouillon : {id, code, nom, sens, quand, lieu, gps, note, photo, averti, origine : pose d'avant ce geste}
let point = null, veille = null, gpsErreur = "";
let envoi = null;  // fichier préparé d'avance : le partage doit suivre le toucher sans attente

function h(balise, props, ...enfants) {
  const e = Object.assign(document.createElement(balise), props);
  e.append(...enfants.flat().filter((x) => x != null && x !== false && x !== ""));
  return e;
}

// -- stockage (IndexedDB) ---------------------------------------------------------------------------

let base = null;

const ouvrirBase = () => new Promise((ok, ko) => {
  const r = indexedDB.open("choruslog-terrain", 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore("poses", { keyPath: "id" });
    r.result.createObjectStore("photos");  // « <id>-pose », « <id>-fin » : JPEG en base64
    r.result.createObjectStore("divers");  // brouillon, parc
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});

/** Une transaction : `faire` reçoit les magasins ; résultat rendu une fois tout écrit. L'iPhone ferme parfois la base
 *  d'une page mise en sommeil : elle est alors rouverte, une fois. */
async function transaction(mode, faire) {
  for (let reste = 1; ; reste--) {
    try {
      base ||= ouvrirBase();
      const t = (await base).transaction(["poses", "photos", "divers"], mode, { durability: "strict" });
      return await new Promise((ok, ko) => {
        t.oncomplete = () => ok(r?.result);
        t.onerror = t.onabort = () => ko(t.error || new Error("écriture refusée"));
        const r = faire(t.objectStore("poses"), t.objectStore("photos"), t.objectStore("divers"));
      });
    } catch (e) {
      base = null;
      if (!reste) throw e;
    }
  }
}

/** Double des poses, sans les photos. Vrai s'il est bien écrit. */
function doubler(liste) {
  const texte = JSON.stringify(liste);
  try { localStorage.setItem(DOUBLE, texte); return localStorage.getItem(DOUBLE) === texte; } catch { return false; }
}

function lireDouble() {
  try { return JSON.parse(localStorage.getItem(DOUBLE)) || []; } catch { return []; }
}

const brouillon = (divers) => { if (cours) divers.put(cours, "brouillon"); else divers.delete("brouillon"); };
const garderBrouillon = () => transaction("readwrite", (_, __, divers) => brouillon(divers)).catch(() => {});

// -- petits calculs -----------------------------------------------------------------------------------

const deux = (n) => String(n).padStart(2, "0");
const local = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}T${deux(d.getHours())}:${deux(d.getMinutes())}`; };
const dateHeure = (iso) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dateCourte = (iso) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: "2-digit" }) });
const jours = (iso) => { const t = Math.max(0, Date.now() - new Date(iso)); return t < 3600000 ? "< 1 h" : t < 86400000 ? `${Math.floor(t / 3600000)} h` : `${Math.floor(t / 86400000)} j`; };
const depuis = (iso) => { const j = Math.floor((Date.now() - new Date(iso)) / 86400000); return j < 1 ? "moins d'un jour" : j === 1 ? "1 jour" : `${j} jours`; };
const nomDe = (a) => a.nom || parc[a.code] || a.code;
const meme = (a, b) => (a.code && a.code === b.code) || nomDe(a).toLowerCase() === nomDe(b).toLowerCase();
const enPlace = (p) => p.pose && !p.fin;
const distance = (a, b) => {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371000;
};

function montrer(ecran) {
  for (const e of ECRANS) $(`#${e}`).hidden = e !== ecran;
  clearInterval(defile);
  scrollTo(0, 0);
}

let effacement = 0;

/** Message de l'accueil : « bon » (vert) disparaît seul ; « attention » (orange) et « erreur » (rouge) restent. */
function dire(texte, niveau = "bon") {
  clearTimeout(effacement);
  $("#message").className = `avis ${niveau}`;
  if (texte && niveau === "bon") effacement = setTimeout(dire, 6000, "");
  $("#message").textContent = texte;
  $("#message").hidden = !texte;
}

// -- GPS : le point le plus précis reçu depuis l'ouverture du geste, jamais une position gardée en mémoire ---------

function suivreGps(changement) {
  arreterGps();
  point = null;
  gpsErreur = navigator.geolocation ? "" : "GPS absent";
  if (navigator.geolocation) veille = navigator.geolocation.watchPosition(({ coords: c }) => {
    if (!point || c.accuracy <= point.precision) point = { lat: c.latitude, lon: c.longitude, precision: Math.round(c.accuracy) };
    gpsErreur = "";
    changement();
  }, (e) => {
    gpsErreur = e.code === 1 ? "GPS refusé : autorisez-le dans les réglages du téléphone" : "GPS indisponible pour l'instant";
    changement();
  }, { enableHighAccuracy: true, maximumAge: 0 });
}

function arreterGps() {
  if (veille != null) navigator.geolocation.clearWatch(veille);
  veille = null;
}

// -- lecture de l'étiquette -----------------------------------------------------------------------------

const MESSAGE_SCAN = $("#etatScan").textContent;
let flux = null, tour = 0;  // `tour` : une caméra accordée après l'abandon est aussitôt rendue

function arreterCamera() {
  tour += 1;
  flux?.getTracks().forEach((piste) => piste.stop());
  flux = null;
  $("#video").srcObject = null;
}

async function ouvrirScan() {
  arreterCamera();
  const moi = tour;
  dire("");
  $("#etatScan").textContent = MESSAGE_SCAN;
  montrer("scan");
  suivreGps(rendreGps);  // il cherche déjà pendant la visée
  try {
    const nouveau = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    if (moi !== tour) return nouveau.getTracks().forEach((piste) => piste.stop());
    flux = nouveau;
    $("#video").srcObject = flux;
    $("#video").muted = true;
    $("#video").play().catch(() => {  // Safari peut exiger un toucher de plus : la caméra, elle, est bien accordée
      if (moi === tour) $("#etatScan").textContent = "Touchez l'image pour démarrer la caméra.";
    });
    lireImage(moi);
  } catch {
    if (moi === tour) $("#etatScan").textContent = "Caméra indisponible ou refusée : choisissez l'appareil dans la liste.";
  }
}

const toile = document.createElement("canvas");
let moitie = false;  // une fois sur deux, image réduite de moitié : un QR flou n'est lu qu'ainsi

/** Le carré du centre, aux pixels de la caméra : une étiquette de 10 mm n'en couvre qu'une centaine. */
function lireImage(moi) {
  if (moi !== tour) return;
  const video = $("#video"), petit = Math.min(video.videoWidth, video.videoHeight);
  if (petit) {
    const cote = Math.min(1000, Math.round(petit * 0.6));
    $("#mire").style.width = `${100 * cote / petit}%`;
    moitie = !moitie;
    const lue = moitie ? cote >> 1 : cote;
    toile.width = toile.height = lue;
    const dessin = toile.getContext("2d", { willReadFrequently: true });
    dessin.drawImage(video, (video.videoWidth - cote) / 2, (video.videoHeight - cote) / 2, cote, cote, 0, 0, lue, lue);
    let lu;
    try { lu = jsQR(dessin.getImageData(0, 0, lue, lue).data, lue, lue, { inversionAttempts: "dontInvert" })?.data; } catch { /* image suivante */ }
    if (lu && recevoirQr(lu)) return;
  }
  setTimeout(() => lireImage(moi), 100);
}

function recevoirQr(texte) {
  const code = /^CHORUSLOG:([0-9A-Z]{6})$/.exec(texte)?.[1];
  if (code) {
    navigator.vibrate?.(80);
    ouvrirGeste({ code, nom: "" });
    return true;
  }
  if (texte.startsWith("CHORUSLOG-PARC\n")) {  // liste montrée par ChorusLog : « code nom » par ligne
    const recus = texte.split("\n").slice(1).map((l) => [l.slice(0, 6), l.slice(7).trim()]).filter(([c, nom]) => c.length === 6 && nom);
    Object.assign(parc, Object.fromEntries(recus));
    transaction("readwrite", (_, __, divers) => { divers.put(parc, "parc"); }).catch(() => {});
    fermer(`Noms de ${recus.length} appareil${recus.length > 1 ? "s" : ""} reçus.`);
    return true;
  }
  if (texte.startsWith("CHORUSLOG-RECU\n")) {
    confirmerRecu(new Set(texte.split("\n").slice(1)));
    return true;
  }
  $("#etatScan").textContent = "Ce QR n'est pas une étiquette de ChorusLog.";
  return false;
}

function ouvrirChoix() {
  arreterCamera();
  const connus = [...Object.entries(parc).map(([code, nom]) => ({ code, nom })), ...poses.filter((p) => !p.code || !parc[p.code])];
  const uniques = connus.filter((a, i) => connus.findIndex((b) => meme(a, b)) === i).sort((a, b) => nomDe(a).localeCompare(nomDe(b), "fr", { numeric: true }));
  $("#nom").value = "";
  $("#connus").hidden = !uniques.length;
  $("#connus").replaceChildren(...uniques.map((a) => h("li", {}, h("button", { type: "button", onclick: () => ouvrirGeste({ code: a.code, nom: a.nom }) },
    nomDe(a), poses.some((p) => enPlace(p) && meme(p, a)) && h("small", {}, "sur le terrain")))));
  montrer("choix");
  if (veille == null) suivreGps(rendreGps);
}

// -- pose ou récupération ---------------------------------------------------------------------------------

/** Enregistre aussitôt. `sens` absent : récupération si ce téléphone connaît une pose en cours de l'appareil, sinon pose. */
function ouvrirGeste({ code = "", nom = "" }, sens = null) {
  arreterCamera();
  const siennes = poses.filter((p) => meme(p, { code, nom })), origine = siennes.find(enPlace) || null;
  const dernier = origine ? origine.pose.quand : siennes.map((p) => p.fin.quand).sort().at(-1);
  const age = Date.now() - new Date(dernier);
  if (!sens && age >= 0 && age < RESCAN && !confirm(`« ${nomDe({ code, nom })} » vient d'être ${origine ? "posé. Le récupérer" : "récupéré. Le poser de nouveau"} ?`)) return fermer();
  cours = { id: crypto.randomUUID(), code, nom: nom || parc[code] || "", sens: sens || (origine ? "fin" : "pose"), quand: new Date().toISOString(), lieu: null, gps: Date.now(), note: "", photo: null, origine };
  garder();
  dessinerGeste();
}

let carteGeste = null;

function dessinerGeste() {
  const pose = cours.sens === "pose", ouverte = cours.origine;
  $("#geste").dataset.sens = cours.sens;
  $("#sens").textContent = pose ? "Pose" : "Récupération";
  $("#appareil").textContent = nomDe(cours);
  $("#contexte").textContent = pose
    ? (ouverte ? `La pose du ${dateHeure(ouverte.pose.quand)} est close à la même heure.` : "")
    : (ouverte ? `Posé le ${dateHeure(ouverte.pose.quand)}, il y a ${depuis(ouverte.pose.quand)}.` : "Posé sans ce téléphone : ChorusLog retrouvera la pose.");
  $("#enregistree").className = "discret";
  $("#enregistree").textContent = "Enregistrement…";
  $("#annuler").textContent = pose ? "Annuler cette pose" : "Annuler cette récupération";
  $("#inverser").textContent = pose ? (ouverte ? "Non : je le récupère" : "Il est déjà posé : je le récupère") : "Non : je le pose ici";
  $("#quand").value = local(cours.quand);
  $("#note").value = cours.note;
  $("#alerte").hidden = true;
  dessinerPhoto();
  montrer("geste");
  $("#zoneCarte").hidden = !pose;
  if (pose && !carteGeste) {
    carteGeste = fondDeCarte("carteGeste");
    carteGeste.on("click", (e) => placer(e.latlng));
    $("#carteGeste").addEventListener("pointerdown", () => { carteGeste.touchee = cours?.id; });  // cadrage laissé à la main
  }
  carteGeste?.invalidateSize();
  if (veille == null && gpsCherche()) suivreGps(rendreGps);  // (page tuée pendant le geste : à relancer)
  setTimeout(rendreGps, GPS_DUREE + 100);
  rendreGps();
}

/** Position cherchée jusqu'à ± 10 m, trois minutes au plus. (Lieu placé à la main : précision nulle, donc trouvé.) */
const gpsCherche = () => !(cours.lieu?.precision <= GPS_PRECIS) && Date.now() - cours.gps < GPS_DUREE;

/** Plus précis, et au même endroit : en s'éloignant de l'appareil, on n'emporte pas sa pose. */
const meilleur = (p, l) => p && (!l || (p.precision < l.precision && distance(l, p) <= l.precision + p.precision));

/** Lieu placé à la main : il ne bouge plus avec le GPS. */
function placer({ lat, lng }) {
  cours.lieu = { lat, lon: lng, precision: null };
  garder();
  rendreGps();
}

function rendreGps() {
  if (!cours || $("#geste").hidden) return;
  if (gpsCherche() && meilleur(point, cours.lieu)) { cours.lieu = point; garder(); }
  const cherche = gpsCherche();
  if (!cherche) arreterGps();
  const l = cours.lieu, gps = $("#gps"), ouverte = cours.sens === "fin" ? cours.origine : null;
  const ecart = l && ouverte && ouverte.pose.lat != null ? distance(l, ouverte.pose) : 0;
  const vague = !l || l.precision > GPS_PRECIS;
  gps.textContent = !l ? gpsErreur || (cherche ? "Localisation en cours…" : "Position non trouvée")
    : ecart > LOIN ? `À ${Math.round(ecart)} m du lieu de la pose : est-ce le bon appareil ?`
    : l.precision == null ? "Lieu placé sur la carte" : cherche ? `Localisation en cours… ± ${l.precision} m : restez près de l'appareil` : `Position trouvée, à ± ${l.precision} m`;
  gps.dataset.etat = !l ? (gpsErreur || !cherche ? "faible" : "") : ecart > LOIN || vague ? "faible" : "bon";
  if (!vague) $("#alerte").hidden = true;
  $("#reprendreGps").hidden = cherche || (!vague && l.precision != null);
  if (cours.sens !== "pose" || !l) return;
  const ici = [l.lat, l.lon], m = carteGeste;
  if (!m.repere) {
    m.cercle = cerclePrecision(ici).addTo(m);
    m.repere = L.circleMarker(ici, { radius: 6, color: "#fff", weight: 2, fillColor: "#2d6a4f", fillOpacity: 1, interactive: false }).addTo(m)
      .bindTooltip("", { permanent: true, direction: "bottom", offset: [0, 8], className: "precision" });
  }
  m.repere.setLatLng(ici);
  m.repere.setTooltipContent(l.precision == null ? "lieu placé à la main" : `± ${l.precision} m`);
  m.cercle.setLatLng(ici).setRadius(l.precision || 0);
  if (m.touchee !== cours.id) m.fitBounds(L.latLng(ici).toBounds(2.6 * Math.max(l.precision || 0, 15)), { maxZoom: 18, animate: false });
}

function dessinerPhoto() {
  $("#apercu").hidden = !cours.photo;
  $("#apercu").src = cours.photo ? `data:image/jpeg;base64,${cours.photo}` : "";
  $("#prendrePhoto").textContent = cours.photo ? "Refaire la photo" : "Ajouter une photo";
}

async function recevoirPhoto(fichier) {
  const moi = cours, image = new Image(), adresse = URL.createObjectURL(fichier);
  try {
    image.src = adresse;
    await image.decode();
    const k = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const c = h("canvas", { width: Math.round(image.naturalWidth * k), height: Math.round(image.naturalHeight * k) });
    c.getContext("2d").drawImage(image, 0, 0, c.width, c.height);
    moi.photo = c.toDataURL("image/jpeg", 0.8).split(",")[1];
  } catch {
    avertir("Photo illisible : enregistré sans elle.");
  } finally { URL.revokeObjectURL(adresse); }
  if (moi !== cours) return;
  garder();
  dessinerPhoto();
}

function avertir(texte) {
  $("#alerte").textContent = texte;
  $("#alerte").hidden = false;
  $("#alerte").scrollIntoView({ block: "center" });
}

let ecriture = Promise.resolve();  // une écriture après l'autre

/** Geste écrit, ou défait (`annule` : tout redevient comme avant lui). Rendu : "" ; une réserve à dire ; null si rien n'a pu être écrit. */
const garder = (g = cours, annule = false) => (ecriture = ecriture.then(() => ecrireGeste(g, annule)));

async function ecrireGeste(g, annule) {
  const geste = { quand: g.quand, lat: g.lieu?.lat ?? null, lon: g.lieu?.lon ?? null, precision: g.lieu?.precision ?? null, note: g.note.trim() };
  const o = g.origine, neuve = { id: g.id, code: g.code, nom: g.nom, pose: null, fin: null, envoye: false };
  const ecrire = annule ? [o]
    : g.sens === "fin" ? [o ? { ...o, fin: geste, envoye: false, recu: false } : { ...neuve, fin: geste }]
    : [o && { ...o, fin: { quand: geste.quand, lat: null, lon: null, precision: null, note: "non notée, heure de la pose suivante" }, envoye: false, recu: false }, { ...neuve, pose: geste }];
  const lignes = ecrire.filter(Boolean), derniere = lignes.at(-1), suite = [...poses.filter((p) => p.id !== g.id && p.id !== o?.id), ...lignes];
  const double = doubler(suite);
  let reserve = "";
  try {
    await transaction("readwrite", (magasin, photos, divers) => {
      magasin.delete(g.id);
      for (const p of lignes) magasin.put(p);
      for (const cle of [`${g.id}-pose`, `${g.id}-fin`, `${o?.id}-fin`]) photos.delete(cle);
      if (g.photo && !annule) photos.put(g.photo, `${derniere.id}-${g.sens}`);
      brouillon(divers);
    });
    const relue = await transaction("readonly", (magasin) => magasin.get(derniere?.id || g.id));
    if (JSON.stringify(relue) !== JSON.stringify(derniere)) throw new Error("relecture");
    await relire();
  } catch {
    if (double) poses = suite;
    reserve = double ? ` ${g.photo ? "La photo n'a pas pu être gardée. " : ""}Envoyez-la dès que possible : la mémoire du téléphone répond mal.` : null;
  }
  if (g === cours) {
    $("#enregistree").className = `avis ${reserve === null ? "erreur" : reserve ? "attention" : "bon"}`;
    $("#enregistree").textContent = reserve === null ? "Le téléphone n'a pas pu enregistrer (mémoire pleine ?). Faites une capture de cet écran avant de le quitter."
      : `${g.sens === "pose" ? "Pose enregistrée" : "Récupération enregistrée"}.${reserve}`;
  }
  return reserve;
}

async function terminer() {
  const g = cours;
  if (g.origine && g.quand < g.origine.pose.quand) return avertir(`L'heure précède la pose du ${dateHeure(g.origine.pose.quand)} : corrigez-la.`);
  if (g.sens === "pose" && !g.averti && (!g.lieu || g.lieu.precision > GPS_PRECIS)) {
    g.averti = true;  // jamais bloquant : la pose est déjà enregistrée
    return avertir(`Pas encore de position à ± ${GPS_PRECIS} m. Attendez près de l'appareil, touchez la carte, ou appuyez de nouveau pour ${g.lieu ? "garder cette position" : "finir sans lieu"}.`);
  }
  const reserve = await garder();
  if (reserve === null || g !== cours) return;
  fermer(`${nomDe(g)} : ${g.sens === "pose" ? "pose enregistrée" : "récupération enregistrée"}${g.lieu || g.sens === "fin" ? "" : ", sans lieu"}.${reserve}`, reserve ? "attention" : "bon");
}

async function annuler() {
  const g = cours, pose = g.sens === "pose";
  if (!confirm(`Annuler cette ${pose ? "pose" : "récupération"} de « ${nomDe(g)} » ? ${g.origine ? "L'appareil restera noté sur le terrain, comme avant." : "Elle sera effacée."}`)) return;
  cours = null;
  montrer("accueil");
  const reserve = await garder(g, true);
  fermer(`${nomDe(g)} : ${reserve === null ? "l'annulation n'a pas pu être enregistrée" : pose ? "pose annulée" : "récupération annulée"}.`, reserve === null ? "erreur" : "bon");
}

/** Retour à l'accueil. */
function fermer(texte = "", niveau = "bon") {
  arreterCamera();
  arreterGps();
  if (cours) { cours = null; ecriture = ecriture.then(garderBrouillon); }
  montrer("accueil");
  dessinerAccueil();
  dire(texte, niveau);
}

// -- accueil, fiche d'une pose, carte -------------------------------------------------------------------------

/** Poses des deux endroits : ce qui manque à l'un est pris dans l'autre, et les deux sont remis d'accord. */
async function relire() {
  const lues = await transaction("readonly", (magasin) => magasin.getAll());
  const perdues = lireDouble().filter((d) => { const p = lues.find((x) => x.id === d.id); return !p || (d.fin && !p.fin); });
  if (perdues.length) await transaction("readwrite", (magasin) => { for (const p of perdues) magasin.put(p); });
  poses = [...lues.filter((p) => !perdues.some((d) => d.id === p.id)), ...perdues];
  doubler(poses);
  parc = await transaction("readonly", (_, __, divers) => divers.get("parc")) || {};
}

function dessinerAccueil() {
  const debut = (p) => (p.pose || p.fin).quand;
  const tri = [...poses].sort((a, b) => debut(b).localeCompare(debut(a)));
  const ligne = (p) => h("li", {}, h("button", { type: "button", onclick: () => ouvrirFiche(p) }, h("b", {}, nomDe(p)), h("small", {},
    [enPlace(p) ? `${dateCourte(p.pose.quand)} · ${jours(p.pose.quand)}` : dateCourte(p.fin.quand), p.pose && p.pose.lat == null && "sans lieu", !p.envoye && !p.recu && "à transmettre"].filter(Boolean).join(" · "))));
  const dehors = tri.filter(enPlace), finies = tri.filter((p) => !enPlace(p));
  $("#nbPoses").textContent = dehors.length || "";
  $("#poses").replaceChildren(...(dehors.length ? dehors.map(ligne) : [h("li", { className: "vide" }, "Aucun appareil posé")]));
  $("#voirCarte").hidden = !dehors.some((p) => p.pose.lat != null);
  $("#finies").hidden = !finies.length;
  $("#recuperes").replaceChildren(...finies.slice(0, 30).map(ligne));
  preparerEnvoi();
}

async function ouvrirFiche(p) {
  dire("");
  const bloc = (titre, g) => g && [h("dt", {}, titre), h("dd", {}, [dateHeure(g.quand), g.lat != null ? `${g.lat.toFixed(5)}, ${g.lon.toFixed(5)}${g.precision != null ? ` (± ${g.precision} m)` : ""}` : "sans lieu", g.note].filter(Boolean).join("\n"))];
  $("#ficheNom").textContent = nomDe(p);
  $("#ficheDetail").replaceChildren(...[bloc("Pose", p.pose), bloc("Récupération", p.fin)].flat().filter(Boolean));
  $("#fichePhotos").replaceChildren();
  $("#ficheRecuperer").hidden = !enPlace(p);
  $("#ficheRecuperer").onclick = () => ouvrirGeste(p, "fin");
  $("#ficheEffacer").onclick = async () => {
    if (!confirm(`Effacer cette pose de « ${nomDe(p)} » ?${p.recu || p.envoye ? ` Déjà ${p.recu ? "reçue par ChorusLog" : "envoyée"}, elle y restera.${photos && !p.envoye ? " Sa photo, elle, serait perdue : envoyez d'abord un fichier." : ""}` : " Elle n'a pas été envoyée à ChorusLog : elle serait perdue."}`)) return;
    poses = poses.filter((x) => x.id !== p.id);
    doubler(poses);
    await transaction("readwrite", (magasin, photos) => { magasin.delete(p.id); photos.delete(`${p.id}-pose`); photos.delete(`${p.id}-fin`); }).catch(() => {});
    fermer("Pose effacée de ce téléphone.");
  };
  let photos = 0;
  montrer("fiche");
  for (const sens of ["pose", "fin"]) {
    const jpeg = await transaction("readonly", (_, photos) => photos.get(`${p.id}-${sens}`)).catch(() => null);
    if (jpeg && ++photos) $("#fichePhotos").append(h("img", { src: `data:image/jpeg;base64,${jpeg}`, alt: sens === "pose" ? "Photo de la pose" : "Photo de la récupération" }));
  }
}

/** Plan ou vue aérienne ; sans réseau, les repères restent sur un fond uni. */
function fondDeCarte(id) {
  const m = L.map(id, { attributionControl: true });
  const plan = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
  const aerien = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 18, attribution: "© Esri" });
  L.control.layers({ Plan: plan, Satellite: aerien }, null, { collapsed: false }).addTo(m);
  return m.setView([46.6, 2.4], 5);
}

/** Le lieu exact est quelque part dans ce cercle. */
const cerclePrecision = (ici, rayon = 0) => L.circle(ici, { radius: rayon, color: "#1d6fd8", weight: 2, fillOpacity: 0.15, interactive: false });

let cartePoses = null;

function ouvrirCarte() {
  const placees = poses.filter((p) => enPlace(p) && p.pose.lat != null);
  montrer("carte");
  cartePoses?.remove();
  const m = cartePoses = fondDeCarte("cartePoses");
  for (const p of placees) {
    if (p.pose.precision) cerclePrecision([p.pose.lat, p.pose.lon], p.pose.precision).addTo(m);
    L.circleMarker([p.pose.lat, p.pose.lon], { radius: 10, color: "#fff", weight: 3, fillColor: "#2d6a4f", fillOpacity: 1 }).addTo(m)
      .bindTooltip(h("span", {}, `${nomDe(p)}${p.pose.precision ? ` · ± ${p.pose.precision} m` : ""}`), { permanent: true, direction: "top", offset: [0, -9] }).on("click", () => { arreterGps(); ouvrirFiche(p); });
  }
  m.fitBounds(placees.map((p) => [p.pose.lat, p.pose.lon]), { padding: [50, 50], maxZoom: 16 });
  $("#etatCarte").textContent = navigator.onLine ? "" : "Hors réseau : repères sans fond de carte.";
  let moi = null;
  suivreGps(() => {
    if (!point) { $("#etatCarte").textContent = gpsErreur; return; }
    moi ||= L.circleMarker([point.lat, point.lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#1d6fd8", fillOpacity: 1, interactive: false }).addTo(m);
    moi.setLatLng([point.lat, point.lon]);
    const proche = placees.map((p) => [distance(point, p.pose), p]).sort((a, b) => a[0] - b[0])[0];
    $("#etatCarte").textContent = `Point bleu : vous, à ± ${point.precision} m. ${nomDe(proche[1])} est à ${proche[0] < 1000 ? `${Math.round(proche[0])} m` : `${(proche[0] / 1000).toFixed(1).replace(".", ",")} km`}.`;
    point = null;  // on marche : la dernière position compte, pas la meilleure
  });
}

// -- envoi ----------------------------------------------------------------------------------------------------

const etape = (p) => p.id.slice(0, 8) + (p.fin ? "f" : "p");  // dans la confirmation : reçue posée, ou reçue récupérée

const bref = (g) => g && [g.quand.slice(0, 19), g.lat == null ? null : +g.lat.toFixed(5), g.lon == null ? null : +g.lon.toFixed(5), g.precision, g.note];

/** Poses montrées à la caméra de l'ordinateur : liste compressée, coupée en QR qui défilent, lus dans n'importe quel
 *  ordre. Une caméra de portable voit flou de près : des carrés gros (33 par côté), quitte à montrer plus de QR.
 *  Chaque QR, en octets : 0xC1, 4 de SHA-256 du tout, numéro, nombre, morceau. */
async function transmettre() {
  const attente = poses.filter((p) => !p.recu), choisies = attente.length ? attente : poses;  // tout est reçu : tout peut être remontré
  let octets = new TextEncoder().encode(JSON.stringify(choisies.map((p) => [p.id, p.code, p.nom, bref(p.pose), bref(p.fin)])));
  if (window.CompressionStream) octets = new Uint8Array(await new Response(new Blob([octets]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const somme = new Uint8Array(await crypto.subtle.digest("SHA-256", octets)).slice(0, 4), n = Math.ceil(octets.length / 70), pas = Math.ceil(octets.length / n);
  if (n > 255) throw new Error("trop de poses pour des QR");
  const images = Array.from({ length: n }, (_, i) => {
    const qr = qrcode(0, "L");
    qr.addData(Array.from([0xC1, ...somme, i + 1, n, ...octets.slice(i * pas, (i + 1) * pas)], (x) => String.fromCharCode(x)).join(""));
    qr.make();
    return qr.createDataURL(8, 24);
  });
  let i = 0;
  const suivante = () => { $("#qrEnvoi").src = images[i++ % n]; };
  dire("");
  montrer("transmission");
  suivante();
  if (n > 1) defile = setInterval(suivante, 500);
  $("#etatTransmission").textContent = `${choisies.length} pose${choisies.length > 1 ? "s" : ""} ou récupération${choisies.length > 1 ? "s" : ""}${n > 1 ? `, en ${n} QR : il est normal que l'image change` : ""}. Les photos passent par «\u00a0Envoyer un fichier…\u00a0».`;
}

/** QR de confirmation montré par ChorusLog. Une pose récupérée depuis la transmission n'est pas confirmée. */
async function confirmerRecu(etapes) {
  const confirmees = poses.filter((p) => etapes.has(etape(p)));
  poses = poses.map((p) => (confirmees.includes(p) ? { ...p, recu: true } : p));
  doubler(poses);
  await transaction("readwrite", (magasin) => { for (const p of poses) magasin.put(p); }).catch(() => {});
  const n = confirmees.length;
  fermer(n ? `Bien reçu par ChorusLog : ${n} pose${n > 1 ? "s" : ""} ou récupération${n > 1 ? "s" : ""}.` : "Cette confirmation ne concerne aucune pose de ce téléphone.", n ? "bon" : "attention");
}

let tourEnvoi = 0;

async function preparerEnvoi() {
  const moi = ++tourEnvoi, nouvelles = poses.filter((p) => !p.envoye && !p.recu);
  $("#aEnvoyer").textContent = nouvelles.length ? `${nouvelles.length} pose${nouvelles.length > 1 ? "s" : ""} ou récupération${nouvelles.length > 1 ? "s" : ""} seulement sur ce téléphone. À transmettre dès que possible.`
    : !poses.length ? "Rien à transmettre."
    : poses.every((p) => p.recu) ? "Tout a été reçu par ChorusLog." : "Tout a été partagé, sans confirmation de ChorusLog : en cas de doute, recommencez.";
  $("#aEnvoyer").className = nouvelles.length ? "avis" : "discret";
  $("#transmettre").className = nouvelles.length ? "principal" : "secondaire";
  $("#transmettre").disabled = !poses.length;
  $("#envoyer").disabled = true;
  if (!poses.length) return;
  const limite = new Date(Date.now() - PHOTOS_JOURS * 86400000).toISOString();
  const completes = [];
  let restent = 0;  // photos jamais parties
  for (const { envoye, recu, ...p } of poses) {
    const avecPhotos = !envoye || !p.fin || p.fin.quand > limite;
    for (const sens of ["pose", "fin"]) if (p[sens] && avecPhotos) {
      const photo = await transaction("readonly", (_, photos) => photos.get(`${p.id}-${sens}`)).catch(() => null);  // jamais d'envoi bloqué par une photo
      if (photo) { p[sens] = { ...p[sens], photo }; restent += !envoye; }
    }
    completes.push(p);
  }
  if (moi !== tourEnvoi) return;
  if (restent && !nouvelles.length) {
    $("#aEnvoyer").textContent = `Reçu par ChorusLog, sauf ${restent > 1 ? `${restent} photos` : "une photo"} : « Envoyer un fichier… ».`;
    $("#aEnvoyer").className = "avis";
  }
  const nom = `terrain_${local(new Date().toISOString()).replace("T", "_").replace(":", "h")}.txt`;  // .txt : accepté par tous les partages
  envoi = { partis: new Map(poses.map((p) => [p.id, JSON.stringify(p)])), fichier: new File([JSON.stringify({ format: "choruslog-terrain", version: 1, poses: completes })], nom, { type: "text/plain" }) };
  $("#envoyer").disabled = false;
}

async function envoyer() {
  const { partis, fichier } = envoi;
  try {
    if (navigator.canShare?.({ files: [fichier] })) await navigator.share({ files: [fichier] });
    else {
      const lien = h("a", { href: URL.createObjectURL(fichier), download: fichier.name });
      document.body.append(lien);
      lien.click();
      setTimeout(() => { URL.revokeObjectURL(lien.href); lien.remove(); }, 60000);
    }
  } catch (e) {
    if (e.name !== "AbortError") dire("Envoi impossible. Réessayez.", "erreur");
    return;
  }
  poses = poses.map((p) => (partis.get(p.id) === JSON.stringify(p) ? { ...p, envoye: true } : p));  // rien de changé depuis
  doubler(poses);
  await transaction("readwrite", (magasin) => { for (const p of poses) magasin.put(p); }).catch(() => {});
  dessinerAccueil();
  dire(`Fichier ${fichier.name} partagé : déposez-le dans ChorusLog, Terrain › Sur le terrain.`);
}

// -- démarrage ------------------------------------------------------------------------------------------------

$("#scanner").addEventListener("click", ouvrirScan);
$("#video").addEventListener("click", (e) => { e.target.play().then(() => { $("#etatScan").textContent = MESSAGE_SCAN; }, () => {}); });
$("#sansEtiquette").addEventListener("click", ouvrirChoix);
$("#scanSans").addEventListener("click", ouvrirChoix);
$("#voirCarte").addEventListener("click", ouvrirCarte);
$("#transmettre").addEventListener("click", () => transmettre().catch(() => fermer("Transmission impossible : utilisez « Envoyer un fichier… ».", "erreur")));
$("#scanRecu").addEventListener("click", ouvrirScan);
$("#envoyer").addEventListener("click", envoyer);
$("#terminer").addEventListener("click", terminer);
$("#annuler").addEventListener("click", annuler);
$("#prendrePhoto").addEventListener("click", () => $("#photo").click());
$("#photo").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) recevoirPhoto(f); });
/* chaque lettre : dans le brouillon seulement, repris si la page est tuée */
$("#note").addEventListener("input", (e) => { cours.note = e.target.value; garderBrouillon(); });
$("#quand").addEventListener("change", (e) => {
  if (e.target.value) { cours.quand = new Date(e.target.value).toISOString(); garder(); } else e.target.value = local(cours.quand);
});
$("#reprendreGps").addEventListener("click", () => { Object.assign(cours, { lieu: null, gps: Date.now() }); suivreGps(rendreGps); setTimeout(rendreGps, GPS_DUREE + 100); rendreGps(); });
$("#inverser").addEventListener("click", () => { cours.sens = cours.sens === "pose" ? "fin" : "pose"; garder(); dessinerGeste(); });
$("#saisie").addEventListener("submit", (e) => {
  e.preventDefault();
  const saisi = $("#nom").value.trim(), code = saisi.toUpperCase();
  if (saisi) ouvrirGeste(parc[code] ? { code } : { code: Object.keys(parc).find((c) => parc[c].toLowerCase() === saisi.toLowerCase()), nom: saisi });
});
for (const b of document.querySelectorAll("[data-retour]")) b.addEventListener("click", () => fermer());
document.addEventListener("visibilitychange", () => {  // la caméra est coupée en arrière-plan
  if ($("#scan").hidden) return;
  if (document.hidden) arreterCamera(); else ouvrirScan();
});

/** Nouvelle page : cherchée à chaque retour, prise seule, mais jamais pendant un geste ni une transmission. */
async function suivreVersion() {
  const sw = navigator.serviceWorker;
  let nouvelle = false;
  const prendre = () => { if (nouvelle && !cours && !$("#accueil").hidden) location.reload(); };
  if (sw.controller) sw.addEventListener("controllerchange", () => { nouvelle = true; prendre(); });  // sinon : première installation
  const inscription = await sw.register("sw.js");
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    prendre();
    inscription.update().catch(() => {});
  });
}

(async () => {
  poses = lireDouble();
  try {
    await relire();
    cours = await transaction("readonly", (_, __, divers) => divers.get("brouillon")) || null;
  } catch {
    if (!doubler(poses)) {
      $("#scanner").disabled = $("#sansEtiquette").disabled = true;
      dessinerAccueil();
      return dire("Le stockage de ce téléphone est inaccessible (navigation privée ?) : rien ne peut être enregistré.", "erreur");
    }
  }
  dessinerAccueil();
  if (cours) {  // page fermée ou tuée avant « Terminé » : note comprise
    garder();
    dessinerGeste();
  }
  if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) {
    $("#installer").textContent = "Installez d'abord cette page : Partager › Sur l'écran d'accueil, puis ouvrez-la de là. Ce qui est noté dans Safari ne s'y retrouverait pas.";
    $("#installer").hidden = false;
  }
  navigator.storage?.persist?.().catch(() => {});
  suivreVersion().catch(() => {});
})();
