"use strict";
// Calls marked with uiText become editionText lookups when the app is bundled.
const uiLocale = document.documentElement.lang;
const corpus = editionCorpus;
const $ = (id) => document.getElementById(id);
const text = (id, value) => {
  $(id).textContent = value;
};
const SESSION = "gerecht-labor-4";
let saved = {};
try {
  saved = JSON.parse(sessionStorage.getItem(SESSION) || "{}") || {};
} catch {
  /* Private tabs may disable storage. */
}
let entries = corpus.municipalities;
let directory = new Map(entries.map((r) => [r[0], r]));
const url = new URL(location.href);
const validAge = n => Number.isInteger(n) && n >= 4 && n <= 19;
// Earlier editions stored the current profile and all case notes together.
const previousProfile = saved.welcomeAccepted === true ||
  (validAge(saved.age) && directory.has(saved.bfs) && Array.isArray(saved.notes));
let welcomeShowing = true, doorShowing = false, doorStep = 0;
let calendarShowing = false;
function initial(name, fallback, valid) {
  const supplied = url.searchParams.get(name);
  const fileState =
    location.protocol === "file:" ? history.state?.gerecht?.[name] : undefined;
  const n = fileState ?? (supplied === null ? saved[name] : Number(supplied));
  return Number.isInteger(n) && valid(n) ? n : fallback;
}
const DEFAULT_BFS = 2701;
const DEFAULT_AGE = 11;
const pick = {
  bfs: initial("bfs", DEFAULT_BFS, (n) => directory.has(n)),
  age: initial("age", DEFAULT_AGE, validAge),
  dossier: initial("dossier", 0, (n) => n >= 0 && n < corpus.dossiers.length),
};
// A numeric municipality is required by the native data lookup even on a place-free visit.
const linkedBfs = Number(url.searchParams.get("bfs"));
const fileProfile = location.protocol === "file:" ? history.state?.gerecht : null;
let placeChosen = typeof fileProfile?.placeChosen === "boolean" ? fileProfile.placeChosen :
  directory.has(linkedBfs) || (saved.bfs === pick.bfs &&
    (saved.placeChosen === true || (saved.placeChosen === undefined && previousProfile)));
let placeEdited = false;
// The four bands match the reading versions of the case. Only the prompts
// change when pupils try a different age. Their answers stay in their own words.
function readingTier(age) {
  return age <= 9 ? 0 : age <= 12 ? 1 : age <= 15 ? 2 : 3;
}
const learnerPrompts = {
  argument: [
    uiText("Was findest du fair? Schreib einen Grund."),
    uiText("Wem hilft deine Regel? Erkläre deine Wahl in einem Satz."),
    uiText("Begründe deine Regel mit einem Beispiel aus dem Fall."),
    uiText("Welcher Grundsatz leitet dich? Zeige an einem Detail des Falls, wie du ihn anwendest."),
  ],
  evidence: [
    uiText("Lies mit jemandem den kurzen Text zum Recht. Was sagt er zu eurem Fall? Zeigt auf die Stelle, die euch hilft."),
    uiText("Lest die kurze Erklärung zum Recht. Nennt eine Stelle, die für eure Regel wichtig ist. Passt eure Regel dazu?"),
    uiText("Was gilt rechtlich, und worüber wird politisch gestritten? Sucht in den verlinkten Quellen je eine Stelle, die eure Antwort stützt."),
    uiText("Wer hat was entschieden, und für wen gilt es? Prüft an der Originalquelle, welche Schlüsse sich auf euren Fall übertragen lassen."),
  ],
  program: [
    uiText("Wähle eine Regel. Ändere eine Zahl. Was antwortet die andere Regel mit denselben Zahlen?"),
    uiText("Teste beide Regeln mit denselben Zahlen. Ändere dann nur eine Zahl. Wann wechselt die Antwort?"),
    uiText("Teste eine Regel. Ändere im Code eine Zahl oder ein Vergleichszeichen. Was passiert mit denselben Eingaben?"),
    uiText("Teste beide Regeln am Grenzwert und knapp daneben. Wo unterscheiden sich die Antworten? Prüfe dieselben Beispiele nach einer Änderung am Code erneut."),
  ],
  groupDecision: [
    uiText("Welche Regel wählt ihr? Schreibt einen Grund auf. Zeigt im Text die Stelle, die euch geholfen hat."),
    uiText("Notiert eure Regel. Welche Stelle in der Quelle hilft euch? Haltet fest, wenn jemand in der Gruppe anders entscheiden würde."),
    uiText("Notiert euren Entscheid. Welche Vorgabe findet ihr in der Quelle? Wo müsst ihr selbst abwägen? Nennt einen Einwand."),
    uiText("Haltet euren Entscheid fest. Was folgt aus der Quelle, was aus eurem eigenen Urteil? Welcher Einwand bleibt nach der Abwägung bestehen?"),
  ],
};
function learnerPrompt(task) {
  if (pick.age === 19) {
    const adultPrompts = {
      argument: uiText("Welche Regel würdest du beschliessen? Wer trägt die Kosten, wenn deine Annahme falsch ist?"),
      evidence: uiText("Welche Aussage kannst du an der Quelle prüfen? Welche zusätzliche Information könnte deinen Entscheid ändern?"),
      program: uiText("Teste zwei Regeln mit demselben Grenzfall. Wer erhält ein anderes Ergebnis? Welche wichtige Information fehlt im Modell?"),
      groupDecision: uiText("Halte den Entscheid, den stärksten Einwand und einen konkreten Anlass für eine spätere Überprüfung fest."),
    };
    return adultPrompts[task];
  }
  return learnerPrompts[task][readingTier(pick.age)];
}

// Earlier releases indexed notes by door number. Keep retired subjects separately when a door changes.
const previousSubjects = {3:"versammlung", 4:"teamfoto", 9:"quartierbudget", 14:"museumssprachen",
  15:"petition", 16:"schaufensterlicht", 19:"vorratsregal"};
const savedBySubject = new Map(Object.entries(saved.retiredNotes || {}));
for (const [i, record] of (Array.isArray(saved.notes) ? saved.notes : []).entries()) {
  if (record && typeof record === "object") {
    const subject = record.slug || previousSubjects[i] || corpus.dossiers[i]?.slug;
    if (typeof subject === "string") savedBySubject.set(subject, record);
  }
}
const notes = corpus.dossiers.map((d, i) => {
  const s = savedBySubject.get(d.slug) || {};
  savedBySubject.delete(d.slug);
  const inRange = (n) =>
    Number.isInteger(n) &&
    n >= d.slider_min &&
    n <= d.slider_max &&
    (n - d.slider_min) % (d.step || 1) === 0;
  return {
    slug: d.slug,
    ...restoreFamily(s),
    alternative: typeof s.alternative === "string" ? s.alternative.slice(0, 240) : "",
    // A previously opened edition did not track visits independently of work.
    visited: s.visited === true || (s.visited === undefined && (s.touched === true ||
      s.submitted === true || Boolean(s.argument || s.ownQuestion || s.program) ||
      [0, 1, 2].includes(s.role) || (typeof s.stage === "string" && s.stage !== "fall") ||
      (previousProfile && saved.dossier === i && Object.keys(s).length > 0))),
    completed: s.visited === true && s.completed === true,
    doorStep: [0, 1, 2].includes(s.doorStep) ? s.doorStep : 0,
    doorReached: [0, 1, 2].includes(s.doorReached) ? s.doorReached : 0,
    stage: typeof s.stage === "string" ? s.stage : "fall",
    value: inRange(s.value) ? s.value : d.slider_default,
    first:
      inRange(s.first) && (s.touched || s.value !== d.slider_default)
        ? s.first
        : null,
    role: [0, 1, 2].includes(s.role) ? s.role : null,
    ownQuestion: typeof s.ownQuestion === "string" ? s.ownQuestion.slice(0, 120) : "",
    argument: typeof s.argument === "string" ? s.argument.slice(0, 360) : "",
    // Preserve earlier written comparisons in an existing tab when other work is saved.
    ...(s.thought && typeof s.thought === "object" && !Array.isArray(s.thought) ? {thought: s.thought} : {}),
    ownTest: d.workshop ? restoreOwnTest(d.workshop, s.ownTest) : (
      Array.isArray(s.ownTest?.values) && s.ownTest.values.length <= 12 && s.ownTest.values.every(Number.isFinite) &&
      typeof s.ownTest.expected === "boolean" ? {values:[...s.ownTest.values], expected:s.ownTest.expected} : null),
    submitted: s.submitted === true,
    touched:
      s.touched === true || (inRange(s.value) && s.value !== d.slider_default),
    program: typeof s.program === "string" ? s.program.slice(0, 600) : null,
  };
});
let active,
  online = false,
  serverKey = false,
  revision = 0,
  pendingState = null;
const localOrigin =
  ["http:", "https:"].includes(location.protocol) &&
  ["127.0.0.1", "localhost"].includes(location.hostname);
const publicEdition =
  location.protocol === "https:" &&
  ["citizenlab.ch", "www.citizenlab.ch"].includes(location.host);
const publicVoiceURL =
  "https://citizenlab-voice.jonashertner.workers.dev/api/realtime/session";
let lastDoor = Number.isInteger(saved.lastDoor) && notes[saved.lastDoor] ? saved.lastDoor : pick.dossier;
const note = () => notes[pick.dossier];
function save() {
  try {
    sessionStorage.setItem(SESSION, JSON.stringify({ ...pick, placeChosen, lastDoor, notes, retiredNotes: Object.fromEntries(savedBySubject), welcomeAccepted: true }));
  } catch {
    /* The current page still works. */
  }
}
function ageCaption(age) {
  return age === 19 ? uiText("Erwachsen") : uiText(`${age} Jahre`);
}
function ageInfo(age) {
  if (age < 8 || age === 19) return corpus.audiences[age === 19 ? 1 : 0];
  return corpus.ages[Math.max(age, 9) - 9];
}
function pct(yes, valid) {
  return valid ? Math.round((1000 * yes) / valid) / 10 : null;
}
function fallback() {
  const row = directory.get(pick.bfs),
    d = corpus.dossiers[pick.dossier],
    a = ageInfo(pick.age);
  const vote = pick.dossier === 1,
    tier = readingTier(pick.age);
  return {
    age_status: { ...a, age: pick.age },
    dossier: { ...d, story: pick.age < 8 ? d.read_aloud : pick.age === 19 ? d.stories[3] + " " + d.adult_angle : d.stories[tier] },
    municipality: {
      bfs_id: row[0],
      name: row[1],
      canton: row[2],
      lang: row[3],
      muni_yes: vote ? pct(row[4], row[5]) : null,
      canton_yes: vote ? pct(row[6], row[7]) : null,
      ch_yes: vote ? 72.7 : null,
    },
  };
}
const numberFormat = new Intl.NumberFormat(uiLocale);
const percentFormat = new Intl.NumberFormat(uiLocale, { minimumFractionDigits: 1 });
const francs = {
  format: (value) => numberFormat.format(value).replace(/[’']/g, " "),
};
function proposalQuestion(dossier) {
  return dossier.format === "percent"
    ? uiText("Welchen Anteil ihres Monatslohns sollen beide als Geldstrafe zahlen?")
    : dossier.slider_label;
}
function proposalCaption(n = note()) {
  return (
    (n.touched ? uiText("Dein Vorschlag · ") : uiText("Startwert zum Ausprobieren · ")) +
    unit(n.value)
  );
}
function unit(value, d = active.dossier) {
  switch (d.format) {
    case "days":
      return value === 1 ? uiText("1 Messtag") : uiText(`${value} Messtage`);
    case "files":
      return uiText(`${value} von 10`);
    case "clock":
      return uiText(`${value}.00 Uhr`);
    case "hours":
    case "workhours":
      return value === 0
        ? uiText("0 Stunden")
        : value === 1
          ? uiText("1 Stunde")
          : uiText(`${value} Stunden`);
    case "options":
      return d.options[value];
    case "budget":
      return uiText(`${francs.format(value * 1000)} Fr.`);
    case "water":
      return uiText(`${value} l/s`);
    default:
      return `${value}${d.unit}`;
  }
}
const CANTON_LEXFIND = {
  AG: 1, AI: 2, AR: 3, BE: 4, BL: 5, BS: 6, FR: 7, GE: 8, GL: 9, GR: 10,
  JU: 11, LU: 12, NE: 13, NW: 14, OW: 15, SG: 16, SH: 17, SO: 18, SZ: 19,
  TG: 20, TI: 21, UR: 22, VD: 23, VS: 24, ZG: 25, ZH: 26,
};
const DOOR_MAP_MODE = {
  pausenplatz: "aerial",
  velokamera: "aerial",
  spielstrasse: "aerial",
  torentscheid: "aerial",
  haltestelle: "transit",
  veloplatz: "transit",
  waldbeeren: "forest",
  biberweg: "floodplain",
};
function localLinksFor(row, slug) {
  if (!row) return [];
  const name = row[1], canton = row[2];
  const mode = DOOR_MAP_MODE[slug] || "map";
  const params = new URLSearchParams({
    lang: editionLanguage,
    swisssearch: `${name} ${canton}`,
    swisssearch_autoselect: "true",
  });
  if (mode === "aerial") params.set("bgLayer", "ch.swisstopo.swissimage");
  if (mode === "transit") params.set("layers", "ch.bav.haltestellen-oev");
  if (mode === "forest") params.set("layers", "ch.bafu.waldreservate");
  if (mode === "floodplain") params.set("layers", "ch.bafu.bundesinventare-auen");
  const mapLabel = mode === "aerial" ? uiText(`${name} im Luftbild (swisstopo)`)
    : mode === "transit" ? uiText(`Haltestellen in ${name} (swisstopo)`)
    : mode === "forest" ? uiText(`Waldreservate bei ${name} (swisstopo)`)
    : mode === "floodplain" ? uiText(`Auen bei ${name} (swisstopo)`)
    : uiText(`Karte von ${name} (swisstopo)`);
  const portalLang = editionLanguage === "rm" ? "de" : editionLanguage;
  const items = [{ label: mapLabel, url: `https://map.geo.admin.ch/#/map?${params.toString()}` }];
  const entity = CANTON_LEXFIND[canton];
  if (entity) {
    items.push({
      label: uiText(`Gesetze im Kanton ${canton} (LexFind)`),
      url: `https://www.lexfind.ch/fe/${portalLang}/entities/${entity}`,
    });
  }
  items.push({
    label: uiText(`Offene Daten zu ${name} (opendata.swiss)`),
    url: `https://opendata.swiss/${portalLang}/dataset?q=${encodeURIComponent(name)}`,
  });
  return items;
}
function sourceLanguage(href) {
  const url = new URL(href);
  const edition = url.hostname === "www.fedlex.admin.ch" && url.pathname.match(/\/(de|fr|it|rm|en)\/?$/);
  if (edition) return edition[1];
  const articleLanguage = url.hostname.endsWith(".admin.ch") && url.pathname.match(/^\/(de|fr|it|en|rm)(?:\/|$)/);
  if (articleLanguage) return articleLanguage[1];
  if (url.hostname === "map.geo.admin.ch") {
    const geoLang = (url.hash.match(/[?&]lang=(de|fr|it|rm|en)(?:&|$)/) || url.search.match(/[?&]lang=(de|fr|it|rm|en)(?:&|$)/))?.[1];
    if (geoLang) return geoLang;
  }
  if (url.hostname === "www.lexfind.ch") {
    const lexLang = url.pathname.match(/^\/fe\/(de|fr|it|en)(?:\/|$)/)?.[1];
    if (lexLang) return lexLang;
  }
  if (url.hostname === "opendata.swiss") {
    const odLang = url.pathname.match(/^\/(de|fr|it|en)(?:\/|$)/)?.[1];
    if (odLang) return odLang;
  }
  if (url.hostname.endsWith("lausanne.ch")) return "fr";
  if (["github.com", "rnckp.github.io"].includes(url.hostname)) return "en";
  if (["grosserrat.bs.ch", "gesetze.gl.ch", "search.bger.ch", "mcp.opencaselaw.ch",
       "www.gesetzessammlung.bs.ch", "data.bs.ch", "swissvotes.ch"].includes(url.hostname)
      || url.pathname.includes("/de/") || url.searchParams.get("lang") === "1031") return "de";
  return "";
}
function showSourceLanguage(anchor) {
  if (!anchor.getAttribute("href")) return;
  const lang = sourceLanguage(anchor.href);
  if (!lang) return;
  anchor.hreflang = lang;
  if (lang === editionLanguage) return;
  const badge = document.createElement("span");
  badge.className = "source-language";
  badge.textContent = lang.toUpperCase();
  anchor.append(" ", badge);
}
function link(s) {
  const a = document.createElement("a");
  a.textContent = s.label;
  a.href = s.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  showSourceLanguage(a);
  return a;
}
function sourceLinks(sources) {
  return sources.map((source) => {
    const item = makeElement("li");
    item.append(link(source));
    return item;
  });
}
function researchLink(route) {
  return link({
    label: route.label,
    url: route.url || corpus.portals[route.portal].url,
  });
}
function researchItems(routes) {
  return routes.map((route) => {
    const portal = corpus.portals[route.portal];
    const collection = corpus.collections[portal.catalog];
    const item = makeElement("li");
    const heading = makeElement("h4");
    heading.append(researchLink(route));
    const credit = makeElement("div", undefined, "research-credit");
    credit.append(
      route.url ? link(portal) : portal.label,
      " · ",
      link({ label: collection.short, url: collection.url }),
    );
    item.append(
      heading,
      makeElement("p", pick.age <= 12 ? route.first_step : route.task),
      credit,
    );
    return item;
  });
}
function buildResearchLibrary() {
  $("collection-list").replaceChildren(
    ...Object.values(corpus.collections).map((collection) => {
      const item = makeElement("li");
      item.append(link(collection), makeElement("p", collection.about));
      return item;
    }),
  );
}
function artwork(element, index) {
  const dossier = corpus.dossiers[index];
  element.classList.toggle("wide-painting", Boolean(dossier.landscape_art));
  element.dataset.painting = dossier.slug;
  const tile = index % 12;
  element.style.setProperty("--sheet", index < 12 ? "var(--advent-first)" : "var(--advent-stories)");
  element.style.setProperty("--board-sheet", index < 12 ? "var(--board-first)" : "var(--board-stories)");
  element.style.setProperty("--columns", "400%");
  element.style.setProperty("--rows", "300%");
  element.style.setProperty("--x", `${(tile % 4) * 100 / 3}%`);
  element.style.setProperty("--y", `${Math.floor(tile / 4) * 50}%`);
}
const illustrationViewer = $("illustration-viewer");
function openIllustration(index, opener, title) {
  const dossier = corpus.dossiers[index];
  const picture = $("illustration-square");
  picture.replaceChildren();
  picture.setAttribute("aria-label", dossier.image_alt);
  artwork(picture, index);
  text("illustration-heading", title);
  opener.focus({ preventScroll: true });
  illustrationViewer.showModal();
  if (publicEdition && !dossier.landscape_art) {
    const full = document.createElement("img");
    full.alt = "";
    full.hidden = true;
    full.decoding = "async";
    full.onload = () => { full.hidden = false; };
    full.onerror = () => { full.remove(); };
    picture.append(full);
    full.src = "/illustrations/" + encodeURIComponent(dossier.slug) + ".webp";
  }
}
$("illustration-open").onclick = event => openIllustration(pick.dossier, event.currentTarget, doorTitle(corpus.dossiers[pick.dossier]));
function outsideIllustration(event) {
  const box = illustrationViewer.getBoundingClientRect();
  return event.clientX < box.left || event.clientX >= box.right ||
    event.clientY < box.top || event.clientY >= box.bottom;
}
let illustrationBackdropPress = false;
illustrationViewer.onpointerdown = event => {
  illustrationBackdropPress = event.target === illustrationViewer && outsideIllustration(event);
};
illustrationViewer.onclick = event => {
  if (illustrationBackdropPress && event.target === illustrationViewer && outsideIllustration(event)) illustrationViewer.close();
  illustrationBackdropPress = false;
};
illustrationViewer.onclose = () => {
  illustrationBackdropPress = false;
  if (!illustrationViewer.open) $("illustration-square").replaceChildren();
};
function labAvailable() {
  return notes.some((n, i) => n.completed && canOpenDoor(i));
}
function buildLibrary() {
  const allowed = labAvailable();
  for (const control of document.querySelectorAll("[data-lab-entry]")) control.hidden = !allowed;
  if (!allowed && $("library").open) $("library").close();
  const count = allowed ? releasedDoors() : 0, key = pick.age + "/" + count;
  if ($("case-list").dataset.profile === key) return;
  $("case-list").dataset.profile = key;
  text("library-guide", count ? uiText("Wähle einen Fall, den du untersuchen möchtest.")
    : uiText("Der erste Fall öffnet am 1. Dezember."));
  const cards = corpus.dossiers.slice(0, count).map((d, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "case-card";
    const thumbnail = document.createElement("span");
    thumbnail.className = "case-thumb";
    thumbnail.setAttribute("aria-hidden", "true");
    artwork(thumbnail, i);
    const copy = document.createElement("span"),
      label = document.createElement("small"),
      title = document.createElement("strong");
    copy.className = "case-copy";
    label.textContent = `${String(i + 1).padStart(2, "0")} · ${d.short}`;
    title.textContent = doorTitle(d);
    copy.append(label, title);
    button.append(thumbnail, copy);
    button.onclick = () => {
      if (!canUseLabCase(i)) return;
      $("library").close();
      openLabCase(i);
    };
    return button;
  });
  $("case-list").replaceChildren(...cards);
}
function openLibrary() {
  if (!labAvailable()) return;
  $("lab-age").value = String(pick.age);
  buildLibrary();
  text("library-guide", uiText("Wähle einen Fall, den du untersuchen möchtest."));
  if (!$("library").open) $("library").showModal();
}
$("library-open").onclick = openLibrary;
function agePreview() {
  const a = ageInfo(Number($("age").value));
  text("age-name", a.headline);
  text("age-text", a.summary);
  text("age-link", a.norm);
  $("age-link").hidden = !a.olc_url;
  if (a.olc_url) $("age-link").href = a.olc_url;
  else $("age-link").removeAttribute("href");
  showSourceLanguage($("age-link"));
}
function placeName(r) {
  return `${r[1]} (${r[2]})`;
}
const norm = (s) =>
  s.trim().toLocaleLowerCase(uiLocale).normalize("NFD").replace(/\p{M}/gu, "");
function resolvePlace(value) {
  const wanted = norm(value);
  const full = entries.find(
    (r) => norm(placeName(r)) === wanted || String(r[0]) === wanted,
  );
  if (full) return full;
  const short = entries.filter((r) => norm(r[1]) === wanted);
  return short.length === 1 ? short[0] : null;
}
function readProfile(place, age) {
  const row = resolvePlace(place.value), years = Number(age.value);
  const invalidPlace = Boolean(place.value.trim()) && !row;
  place.setCustomValidity(!invalidPlace ? "" : uiText("Wähle eine Gemeinde aus der Liste. Ihr Kantonskürzel steht in Klammern. Du kannst auch ihre Gemeindenummer (BFS) eingeben."));
  age.setCustomValidity(validAge(years) ? "" : uiText("Wähle ein Alter oder «Erwachsen»."));
  const invalid = invalidPlace ? place : !validAge(years) ? age : null;
  if (invalid) {
    invalid.focus();
    invalid.reportValidity();
    return null;
  }
  return { bfs: row?.[0] ?? pick.bfs, age: years, placeChosen: Boolean(row) };
}
function fillPlaces() {
  const items = entries
    .slice()
    .sort((a, b) => a[1].localeCompare(b[1], uiLocale))
    .map((r) => {
      const option = document.createElement("option");
      option.value = placeName(r);
      return option;
    });
  $("places").replaceChildren(...items);
}
function renderVote(m) {
  const chart = $("vote-chart");
  chart.replaceChildren();
  $("vote-place").hidden = pick.dossier !== 1;
  if (pick.dossier !== 1) return;
  const results = [
    [m.name, m.muni_yes],
    [uiText(`Kanton ${m.canton}`), m.canton_yes],
    [uiText("Schweiz"), m.ch_yes],
  ];
  for (const [name, p] of placeChosen ? results : results.slice(2)) {
    if (p === null || p === undefined) {
      const hint = document.createElement("p");
      hint.className = "vnote";
      hint.textContent = uiText(`${name} · Für die Abstimmung von 1991 fehlt ein eindeutiger Vergleichswert für diese Gemeinde.`);
      chart.append(hint);
      continue;
    }
    const row = document.createElement("div"),
      value = document.createElement("b"),
      track = document.createElement("div"),
      fill = document.createElement("i");
    row.className = "vrow";
    value.textContent = uiText(`${percentFormat.format(p)} % Ja`);
    track.className = "vtrack";
    fill.style.width = `${p}%`;
    track.append(fill);
    row.append(name, value, track);
    chart.append(row);
  }
}
function setProposal(value) {
  note().touched = true;
  note().value = value;
  if (note().role !== null || note().submitted)
    note().first ??= value;
  renderRule();
  renderReply();
  sheet();
  save();
}
function renderChoices(d, value) {
  text("choice-label", d.slider_label);
  const group = $("choice-options");
  if (group.dataset.case !== d.slug) {
    group.dataset.case = d.slug;
    group.replaceChildren(
      ...d.options.map((option, i) => {
        const label = document.createElement("label"),
          input = document.createElement("input"),
          name = document.createElement("span");
        input.type = "radio";
        input.name = "proposal";
        input.value = i;
        input.onchange = () => setProposal(i);
        input.onclick = () => {
          if (!note().touched) setProposal(i);
        };
        name.textContent = option;
        label.append(input, name);
        return label;
      }),
    );
  }
  for (const radio of group.querySelectorAll("input"))
    radio.checked = note().touched && Number(radio.value) === value;
}
function renderRule() {
  const n = note(),
    d = active.dossier,
    slider = $("slider");
  const choice = d.format === "options";
  const proposed = n.touched || Boolean(ownAlternative(n));
  text("rule-guide", proposed
    ? uiText("Dein Vorschlag ist gewählt. Überlege, was er für die Personen im Fall bedeutet.")
    : d.format === "percent" ? uiText("Bei 5 % zahlt jede Person 5 Franken Strafe pro 100 Franken Monatslohn. Sollen beide denselben Betrag in Franken zahlen? Öffne «Ich habe einen anderen Vorschlag» und gib den Betrag an.")
    : choice ? uiText("Wähle eine der Möglichkeiten. Danach ziehst du eine Rolle.")
    : uiText("Stelle den Regler auf deinen Vorschlag. Passt der Startwert bereits, kannst du ihn mit der Taste darunter wählen."));
  $("use-default").hidden = choice || proposed;
  $("numeric-rule").hidden = choice;
  $("choice-rule").hidden = !choice;
  if (choice) renderChoices(d, n.value);
  else {
    slider.min = d.slider_min;
    slider.max = d.slider_max;
    slider.step = d.step || 1;
    slider.value = n.value;
    slider.setAttribute("aria-valuetext", unit(n.value));
    slider.style.setProperty(
      "--fill",
      `${(100 * (n.value - d.slider_min)) / (d.slider_max - d.slider_min)}%`,
    );
    text("slider-label", proposalQuestion(d));
    const parts = unit(n.value).split(" ");
    const suffix = document.createElement("small");
    suffix.textContent = parts.length > 1 ? " " + parts.slice(1).join(" ") : "";
    $("reading").replaceChildren(parts[0], suffix);
    $("scale-ticks").style.setProperty(
      "--intervals",
      Math.min(10, (d.slider_max - d.slider_min) / (d.step || 1)),
    );
    text("min", unit(d.slider_min));
    text("max", unit(d.slider_max));
  }
  let result = "";
  if (d.format === "percent")
    result = uiText(`Nach deiner Regel beträgt die Geldstrafe bei 2 000 Franken Monatslohn ${francs.format(20 * n.value)} Franken. Bei 8 000 Franken Monatslohn sind es ${francs.format(80 * n.value)} Franken.`);
  if (d.format === "budget")
    result = uiText(`Für die Werkstatt bleiben ${francs.format((20 - n.value) * 1000)} Franken.`);
  if (d.format === "water")
    result = uiText(`Heute fliessen 500 Liter pro Sekunde. Mit deiner Regel bleiben ${n.value} l/s im Bach. Die übrigen ${500 - n.value} l/s fliessen zur Turbine. Im Modell müssen mindestens 130 l/s im Bach bleiben.`);
  if (d.format === "workhours")
    result = uiText(`An fünf Arbeitstagen sind das ${n.value * 5} Stunden.`);
  $("model-result").hidden = !result;
  text("model-result", result);
  text("comparison", proposed ? learnerPrompt("groupDecision") :
    uiText("Besprecht, welche Regel ihr wählen würdet. Schreibt eure Gründe in Teil 3 des Arbeitsblatts. Ihr könnt auch festhalten, wo ihr uneinig seid."));
}
function renderRole() {
  const idx = note().role,
    r = idx === null ? null : active.dossier.roles[idx];
  $("role-text").hidden = !r;
  text("role-name", r ? r.name : "");
  text("role-body", r ? `${r.body} ${r.question}` : "");
  text("role-button", r ? uiText("Rolle wechseln") : uiText("Rolle ziehen"));
}
function question() {
  const n = note(), d = active.dossier;
  const clues = corpus.dossiers[pick.dossier].keywords.map(
    (pattern) => new RegExp("(?:^|[^\\p{L}])(?:" + pattern + ")", "iu"),
  );
  if (clues[0].test(n.argument)) return d.prompts[0];
  if (clues[1].test(n.argument)) return d.prompts[1];
  if (n.role !== null) return d.roles[(n.role + 1) % d.roles.length].question;
  const edge = d.edge_questions || d.prompts;
  if (!ownAlternative(n) && n.touched && n.value === d.slider_min) return edge[0];
  if (!ownAlternative(n) && n.touched && n.value === d.slider_max) return edge[1];
  return d.prompts[2];
}
function hasWrittenAnswer(value) {
  return /[\p{L}\p{N}]/u.test(value);
}
function renderReply() {
  const shown = note().submitted && note().argument.trim();
  $("reply").hidden = !shown;
  const q = shown ? question() : "";
  text("question", q);
  text("argument-fact", shown ? corpus.dossiers[pick.dossier].argument_fact || "" : "");
  $("read-aloud").hidden = !shown || !localVoice();
}
function sheet() {
  if (!active || welcomeShowing || !canUseLabCase(pick.dossier)) return;
  const { municipality: m, dossier: d, age_status: a } = active,
    n = note();
  text(
    "p-meta",
    placeChosen ? uiText(`Tür ${String(pick.dossier + 1).padStart(2, "0")} · ${m.name} (${m.canton}) · ${ageCaption(a.age)}`)
      : uiText(`Tür ${String(pick.dossier + 1).padStart(2, "0")} · ${ageCaption(a.age)}`),
  );
  text("p-title", doorTitle(d));
  text("p-verdict", learnerPrompt("groupDecision"));
  text("p-story", d.story);
  const limits =
    d.format === "options"
      ? d.options.join(" · ")
      : uiText(`${unit(d.slider_min)} bis ${unit(d.slider_max)}`);
  text("p-prompt", `${d.slider_label} ${limits}.`);
  text(
    "p-rule",
    n.first !== null && n.first !== n.value
      ? uiText(`Zuerst wählte ich «${unit(n.first)}». Jetzt wähle ich «${unit(n.value)}».`)
      : n.touched || n.first !== null
        ? uiText(`Mein Vorschlag lautet «${unit(n.value)}».`)
        : uiText("Mein Vorschlag ______________________________________"),
  );
  text(
    "p-argument",
    n.argument.trim()
      ? uiText(`Meine Begründung: ${n.argument.trim()}`)
      : uiText("Meine Begründung"),
  );
  const role = n.role === null ? null : d.roles[n.role];
  text(
    "p-role",
    role
      ? uiText(`Meine Rolle: ${role.name}. ${role.body}`)
      : d.roles.map((r) => `${r.name} · ${r.body}`).join("  /  "),
  );
  text("p-question", n.ownQuestion.trim()
    ? uiText(`Meine Frage · ${n.ownQuestion.trim()}`)
    : n.submitted ? question() : d.prompts[2]);
  text("p-law", pick.age <= 12 ? d.law_simple : d.feynman);
  if (n.alternative?.trim()) text("p-rule", n.alternative.trim());
  const young = pick.age < 8;
  const print = document.querySelector(".print-sheet");
  const headings = print.querySelectorAll("section h2");
  const familyHeadings = [uiText("Zwei Ideen"), uiText("Darüber sprechen"), uiText("Noch einmal wählen")];
  for (const [i, heading] of headings.entries()) {
    const label = heading.firstChild;
    heading.dataset.school ||= label.textContent;
    label.textContent = young ? familyHeadings[i] : heading.dataset.school;
    heading.querySelector("small").hidden = young;
  }
  const duration = print.querySelector(".print-mast span");
  duration.dataset.school ||= duration.textContent;
  duration.textContent = young ? uiText("Zum Vorlesen und Erzählen") : duration.dataset.school;
  if (young) {
    text("p-story", d.read_aloud);
    text("p-prompt", d.early_choices.join("  /  "));
    text("p-rule", familyFirst(d, n));
    text("p-role", uiText("Wer würde sich darüber freuen? Wer wünscht sich vielleicht etwas anderes?"));
    text("p-argument", "");
    text("p-question", uiText("Erzähl, was dir dabei wichtig ist. Du kannst auch zeigen."));
    text("p-verdict", familyResult(d, n) || uiText("Welche Idee möchtest du mitnehmen?"));
  }
  const lawSource = d.sources[d.law_refs[0]];
  const firstRoute = d.research[0];
  $("p-source").replaceChildren(
    link(lawSource),
    uiText(` · Weiterforschen · ${corpus.portals[firstRoute.portal].label} · `),
    researchLink(firstRoute),
  );
}
const worksheetPacks = [
  { low: 8, high: 9, sample: 8, suffix: "-8-9" },
  { low: 10, high: 12, sample: 11, suffix: "" },
  { low: 13, high: 15, sample: 14, suffix: "-13-15" },
  { low: 16, high: 18, sample: 17, suffix: "-16-18" },
];
function showWorksheetPack() {
  $("worksheet-pack").hidden = releasedDoors() < corpus.dossiers.length;
  if ($("worksheet-pack").hidden) { $("worksheet-pack").removeAttribute("href"); return; }
  const pack = pick.age < 8 ? {low: 4, high: 7, sample: 5, suffix: "-4-7"}
    : pick.age === 19 ? {sample: 19, suffix: "-adult"} : worksheetPacks[readingTier(pick.age)];
  const band = pack.sample === 19 ? ageCaption(19) : uiText(`${pack.low}–${pack.high} Jahre`);
  const languageSuffix = editionLanguage === "de" ? "" : "-" + editionLanguage;
  const filename = `arbeitsblaetter${languageSuffix}${pack.suffix}.pdf`;
  $("worksheet-pack").href = releaseHosted
    ? "https://citizenlab-voice.jonashertner.workers.dev/api/calendar/worksheets/" + filename
    : "https://citizenlab.ch/" + filename;
  text("pack-label", uiText(`24 Arbeitsblätter · ${band} (PDF)`));
  text("pack-profile", uiText(`Für die ganze Schweiz · ${ageCaption(pack.sample)}`));
}
function arrangeEvidence(dossier, young) {
  const primary = $("source-cards");
  const more = $("more-evidence");
  const law = $("law-card");
  primary.classList.toggle("law-first", young);
  if (young && primary.contains($("public-card"))) {
    $("secondary-cards").append($("public-card"), $("politics-card"));
  } else if (!young && !primary.contains($("public-card"))) {
    primary.append($("public-card"), $("politics-card"), law);
  }
  if (!young || more.hidden || more.dataset.case !== dossier.slug) more.open = false;
  more.dataset.case = dossier.slug;
  more.hidden = !young;
}
function render() {
  const { dossier: d, municipality: m } = active,
    n = note(),
    id = String(pick.dossier + 1).padStart(2, "0");
  buildLibrary();
  for (const [i, b] of [...$("case-list").children].entries())
    b.setAttribute("aria-pressed", String(i === pick.dossier));
  text("identity", placeChosen ? `${m.name} · ${ageCaption(pick.age)}` : ageCaption(pick.age));
  document.documentElement.dataset.audience = pick.age < 8 ? "together" : pick.age === 19 ? "adult" : "school";
  text("folio", uiText(`Dossier ${id} / ${corpus.dossiers.length}`));
  text("current-case", pick.age < 8 ? uiText(`Tür ${pick.dossier + 1} von 24`) : d.short);
  renderNavigation(d, id);
  text("category", d.category);
  text("work-invite-question", d.workshop.question);
  showWorksheetPack();
  showVoiceTools();
  text("argument-guide", learnerPrompt("argument"));
  text("source-guide", learnerPrompt("evidence"));
  const title = doorTitle(d);
  text("title", title);
  $("title").setAttribute("aria-label", title);
  $("current-case").title = title;
  text("story", d.story);
  artwork($("scene"), pick.dossier);
  $("scene").setAttribute("aria-label", corpus.dossiers[pick.dossier].image_alt);
  text("figure-id", uiText(`ABB. ${id}`));
  text("caption", d.caption);
  if ($("argument").value !== n.argument) $("argument").value = n.argument;
  if ($("inquiry").dataset.case !== d.slug) $("inquiry").open = false;
  $("inquiry").dataset.case = d.slug;
  text("look-closer", corpus.dossiers[pick.dossier].look_closer || "");
  if ($("own-question").value !== n.ownQuestion) $("own-question").value = n.ownQuestion;
  renderRule();
  renderRole();
  renderReply();
  text("public-title", d.public_title);
  text("public-text", d.public_text);
  renderVote(m);
  const publicSource = d.sources[d.public_ref];
  $("public-source").hidden = !publicSource;
  $("public-source").replaceChildren(
    ...(publicSource ? [link(publicSource)] : []),
  );
  text("public-label", d.public_label);
  text("politics-label", d.politics_label);
  text("debate-title", d.politics.title);
  text("politics", d.politics.body);
  $("politics-source").replaceChildren(link(d.politics.source));
  text("side-a", d.parl_pro);
  text("side-b", d.parl_con);
  const startWithLaw = pick.age <= 12;
  arrangeEvidence(d, startWithLaw);
  text("docket", startWithLaw ? uiText("Was sagt die Quelle?") : d.docket);
  text("law-text", startWithLaw ? d.law_simple : d.feynman);
  $("law-citation").hidden = !startWithLaw;
  text("law-citation", d.docket);
  text("law-detail", d.feynman);
  $("law-detail").hidden = pick.age > 12;
  $("ai-research-list").replaceChildren(...researchItems(corpus.ai_research));
  text("law-type", d.law_type);
  $("law-source").replaceChildren(
    ...d.law_refs.map((index) => link(d.sources[index])),
  );
  $("source-list").replaceChildren(
    ...sourceLinks(d.sources.filter((s) => !s.kind)),
  );
  const context = d.sources.filter((s) => s.kind === "context");
  $("source-context").hidden = !context.length;
  $("context-list").replaceChildren(...sourceLinks(context));
  const row = placeChosen ? directory.get(pick.bfs) : null;
  const localBox = $("local-research");
  localBox.hidden = !row;
  if (row) {
    text("local-research-title", uiText(`Bei dir vor Ort · ${placeName(row)}`));
    text("local-research-note", uiText(`Karten, kantonale Gesetze und offene Daten für ${m.name} (${m.canton}):`));
    $("local-research-links").replaceChildren(...sourceLinks(localLinksFor(row, d.slug)));
  } else {
    $("local-research-links").replaceChildren();
  }
  $("research-list").replaceChildren(...researchItems(d.research));
  text("lit-work", `${d.lit.author}, ${d.lit.work}`);
  text("lit-question", d.lit.question);
  text(
    "mode",
    online
      ? uiText("Lokaler C11-Server")
      : publicEdition
        ? uiText("Webausgabe")
        : uiText("Offline-Ausgabe"),
  );
  sheet();
}
async function change(rewrite = true) {
  if (welcomeShowing) return;
  if (!canUseLabCase(pick.dossier) || !corpus.dossiers[pick.dossier].stories) {
    requestCalendarDoor(pick.dossier);
    return;
  }
  const current = ++revision;
  pendingState?.abort();
  pendingState = new AbortController();
  stopVoice();
  stopDictation();
  text("local-status", "");
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  active = fallback();
  render();
  save();
  if (rewrite) writeLocation(rewrite === "push");
  if (!localOrigin) return;
  try {
    const r = await fetch(`/api/state?${new URLSearchParams({ ...pick, lang: editionLanguage })}`, {
      signal: pendingState.signal,
      cache: "no-store",
    });
    if (!r.ok) throw Error();
    const data = await r.json();
    if (
      data.engine !== "gerecht-c11-mmap" ||
      data.municipality.bfs_id !== pick.bfs ||
      !data.dossier.roles ||
      !data.dossier.law_refs ||
      !data.dossier.research
    )
      throw Error();
    if (current !== revision) return;
    active = data;
    serverKey = data.server_key_available === true;
    online = true;
    render();
  } catch {
    if (current === revision) {
      online = false;
      serverKey = false;
      render();
    }
  }
}
function localVoice() {
  const voices = window.speechSynthesis?.getVoices() || [];
  return (
    voices.find(v => v.localService && v.lang.replace("_", "-").toLowerCase() === uiLocale.toLowerCase()) ||
    voices.find(v => v.localService && v.lang.split(/[-_]/)[0].toLowerCase() === uiLocale.split("-")[0].toLowerCase())
  );
}
$("read-aloud").onclick = () => {
  const voice = localVoice();
  if (!voice) return;
  const u = new SpeechSynthesisUtterance(question());
  u.voice = voice;
  u.lang = voice.lang;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
};
window.speechSynthesis?.addEventListener("voiceschanged", () => {
  if (active) renderReply();
});
function openProfile() {
  fillPlaces();
  $("place").setCustomValidity("");
  $("place").value = placeChosen ? placeName(directory.get(pick.bfs)) : "";
  $("age").value = pick.age;
  $("age-note").open = false;
  agePreview();
  $("profile").showModal();
}
$("profile-open").onclick = openProfile;
$("vote-place").onclick = () => {
  openProfile();
  $("place").focus();
};
for (let a = 4; a <= 19; a++) {
  const o = document.createElement("option");
  o.value = a;
  o.textContent = a === 19 ? uiText("Erwachsen") : uiText(`${a} Jahre`);
  $("lab-age").append(o.cloneNode(true));
  $("door-age").append(o.cloneNode(true));
  $("age").append(o);
}
function defaultBfs() {
  return directory.has(DEFAULT_BFS) ? DEFAULT_BFS : entries[0][0];
}
function syncDoorProfile(notice = "", forcePlace = true) {
  if (!$("places").childElementCount) fillPlaces();
  $("door-age").value = String(pick.age);
  const row = placeChosen ? directory.get(pick.bfs) : null;
  if (forcePlace || document.activeElement !== $("door-place")) {
    $("door-place").value = row ? placeName(row) : "";
    $("door-place").setCustomValidity("");
  }
  const existingUrls = new Set(
    [...document.querySelectorAll("#door-grounding a[href]")]
      .filter((a) => !$("door-profile").contains(a))
      .map((a) => a.href),
  );
  const ageData = ageInfo(pick.age);
  text("door-age-kicker", uiText(`Dein Alter · ${ageCaption(pick.age)}`));
  text("door-age-headline", ageData.headline || "");
  text("door-age-summary", ageData.summary || "");
  const ageSource = $("door-age-source");
  if (ageData.olc_url && ageData.norm) {
    if (existingUrls.has(ageData.olc_url)) {
      ageSource.replaceChildren(makeElement("span", ageData.norm));
    } else {
      existingUrls.add(ageData.olc_url);
      ageSource.replaceChildren(link({ label: ageData.norm, url: ageData.olc_url }));
    }
    ageSource.hidden = false;
  } else {
    ageSource.replaceChildren();
    ageSource.hidden = true;
  }
  const localCard = $("door-local-card");
  const localVote = $("door-local-vote");
  const localLinks = $("door-local-links");
  if (row) {
    localCard.hidden = false;
    text("door-local-title", placeName(row));
    const yes = shortDoorIndex === 1 ? pct(row[4], row[5]) : null;
    const cantonYes = shortDoorIndex === 1 ? pct(row[6], row[7]) : null;
    if (yes !== null && cantonYes !== null) {
      localVote.textContent = uiText(`1991 stimmten ${percentFormat.format(yes)} % in ${row[1]} und ${percentFormat.format(cantonYes)} % im Kanton ${row[2]} für das Stimmrecht ab 18 (Schweiz: ${percentFormat.format(72.7)} %).`);
      localVote.hidden = false;
    } else if (cantonYes !== null) {
      localVote.textContent = uiText(`1991 stimmten ${percentFormat.format(cantonYes)} % im Kanton ${row[2]} für das Stimmrecht ab 18 (Schweiz: ${percentFormat.format(72.7)} %).`);
      localVote.hidden = false;
    } else {
      localVote.textContent = "";
      localVote.hidden = true;
    }
    const slug = corpus.dossiers[shortDoorIndex]?.slug || "";
    const links = localLinksFor(row, slug).filter((item) => {
      if (existingUrls.has(item.url)) return false;
      existingUrls.add(item.url);
      return true;
    });
    localLinks.replaceChildren(...sourceLinks(links));
  } else {
    localCard.hidden = true;
    localVote.textContent = "";
    localVote.hidden = true;
    localLinks.replaceChildren();
  }
  const status = $("door-profile-status");
  if (notice) {
    status.textContent = notice;
    status.hidden = false;
  } else if (!row) {
    status.textContent = uiText("Wähle eine Gemeinde, um Karten, kantonale Gesetze und offene Daten für deinen Ort zu sehen.");
    status.hidden = false;
  } else {
    status.textContent = "";
    status.hidden = true;
  }
}
function commitDoorPlace(strict = false) {
  const field = $("door-place"), raw = field.value.trim();
  if (!raw) {
    field.setCustomValidity("");
    if (placeChosen) {
      pick.bfs = defaultBfs();
      placeChosen = false;
      placeEdited = true;
      save();
      buildLibrary();
    }
    syncDoorProfile("", false);
    return true;
  }
  const row = resolvePlace(raw);
  if (row) {
    field.setCustomValidity("");
    pick.bfs = row[0];
    placeChosen = true;
    placeEdited = true;
    save();
    buildLibrary();
    syncDoorProfile("", strict);
    return true;
  }
  if (!strict) {
    field.setCustomValidity("");
    return true;
  }
  field.setCustomValidity(uiText("Wähle eine Gemeinde aus der Liste. Ihr Kantonskürzel steht in Klammern. Du kannst auch ihre Gemeindenummer (BFS) eingeben."));
  field.focus();
  field.reportValidity();
  return false;
}
function resetProfile() {
  pick.age = DEFAULT_AGE;
  pick.bfs = defaultBfs();
  placeChosen = false;
  placeEdited = true;
  $("lab-age").value = String(pick.age);
  $("age").value = String(pick.age);
  $("place").value = "";
  $("place").setCustomValidity("");
  $("door-age").value = String(pick.age);
  $("door-place").value = "";
  $("door-place").setCustomValidity("");
  save();
  buildLibrary();
  if (doorShowing) {
    applyDoorAge();
    syncDoorProfile(uiText("Alter und Gemeinde zurückgesetzt."), true);
  }
  if ($("profile").open) agePreview();
  if (!welcomeShowing) change();
}
$("door-age").onchange = () => {
  const value = Number($("door-age").value);
  if (!validAge(value)) return;
  pick.age = value;
  $("lab-age").value = String(pick.age);
  $("age").value = String(pick.age);
  save();
  buildLibrary();
  if (doorShowing) {
    applyDoorAge();
    syncDoorProfile("", false);
  }
};
$("door-place").addEventListener("input", () => commitDoorPlace(false));
$("door-place").addEventListener("change", () => commitDoorPlace(true));
$("door-profile-reset").onclick = resetProfile;
$("profile-reset").onclick = resetProfile;
$("age").onchange = agePreview;
for (const field of ["place", "age"])
  $(field).addEventListener("input", () => $(field).setCustomValidity(""));
$("profile-form").onsubmit = (e) => {
  e.preventDefault();
  const profile = readProfile($("place"), $("age"));
  if (!profile) return;
  pick.age = profile.age;
  pick.bfs = profile.bfs;
  placeChosen = profile.placeChosen;
  placeEdited = true;
  $("profile").close();
  if (doorShowing) applyDoorAge();
  syncDoorProfile();
  change();
};
$("use-default").onclick = () => setProposal(note().value);
$("slider").oninput = () => setProposal(Number($("slider").value));
$("role-button").onclick = () => {
  const n = note();
  if (n.touched) n.first ??= n.value;
  n.role = n.role === null ? 0 : (n.role + 1) % active.dossier.roles.length;
  renderRule();
  renderRole();
  renderReply();
  sheet();
  save();
};
$("own-question").oninput = () => {
  note().ownQuestion = $("own-question").value;
  sheet();
  save();
};
$("argument").oninput = () => {
  const n = note();
  n.argument = $("argument").value;
  n.submitted = false;
  $("argument").setCustomValidity("");
  renderReply();
  sheet();
  save();
};
$("argument-form").onsubmit = (e) => {
  e.preventDefault();
  const n = note();
  if (!hasWrittenAnswer(n.argument)) {
    $("argument").setCustomValidity(uiText("Was spricht für deine Wahl? Schreib deinen Grund in dieses Feld."));
    $("argument").focus();
    $("argument").reportValidity();
    return;
  }
  if (n.touched) n.first ??= n.value;
  n.submitted = true;
  renderRule();
  renderReply();
  sheet();
  save();
};
for (const b of document.querySelectorAll("[data-close]"))
  b.onclick = () => {
    if (b.dataset.close === "voice") stopVoice();
    $(b.dataset.close).close();
  };
for (const id of ["print-top", "print-bottom"])
  $(id).onclick = () => {
    if (welcomeShowing || !active || !canUseLabCase(pick.dossier)) return;
    if ($("navigation").open) $("navigation").close();
    sheet();
    window.print();
  };
window.addEventListener("beforeprint", () => {
  if (!welcomeShowing && active && canUseLabCase(pick.dossier)) sheet();
});
