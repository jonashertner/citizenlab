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
function initial(name, fallback, valid) {
  const supplied = url.searchParams.get(name);
  const fileState =
    location.protocol === "file:" ? history.state?.gerecht?.[name] : undefined;
  const n = fileState ?? (supplied === null ? saved[name] : Number(supplied));
  return Number.isInteger(n) && valid(n) ? n : fallback;
}
const pick = {
  bfs: initial("bfs", 2701, (n) => directory.has(n)),
  age: initial("age", 11, (n) => n >= 8 && n <= 18),
  dossier: initial("dossier", 0, (n) => n >= 0 && n < corpus.dossiers.length),
};
const notes = corpus.dossiers.map((d, i) => {
  const s = saved.notes?.[i] || {};
  const inRange = (n) =>
    Number.isInteger(n) &&
    n >= d.slider_min &&
    n <= d.slider_max &&
    (n - d.slider_min) % (d.step || 1) === 0;
  return {
    value: inRange(s.value) ? s.value : d.slider_default,
    first:
      inRange(s.first) && (s.touched || s.value !== d.slider_default)
        ? s.first
        : null,
    role: [0, 1].includes(s.role) ? s.role : null,
    argument: typeof s.argument === "string" ? s.argument.slice(0, 360) : "",
    thought: restoreThought(s.thought),
    ownTest: restoreOwnTest(d.workshop, s.ownTest),
    submitted: s.submitted === true,
    touched:
      s.touched === true || (inRange(s.value) && s.value !== d.slider_default),
    program: typeof s.program === "string" ? s.program.slice(0, 220) : null,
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
const note = () => notes[pick.dossier];
function save() {
  try {
    sessionStorage.setItem(SESSION, JSON.stringify({ ...pick, notes }));
  } catch {
    /* The current page still works. */
  }
}
function ageInfo(age) {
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
    tier = pick.age <= 9 ? 0 : pick.age <= 12 ? 1 : pick.age <= 15 ? 2 : 3;
  return {
    age_status: { ...a, age: pick.age },
    dossier: { ...d, story: d.stories[tier] },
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
function sourceLanguage(href) {
  const url = new URL(href);
  const edition = url.hostname === "www.fedlex.admin.ch" && url.pathname.match(/\/(de|fr|it|rm|en)\/?$/);
  if (edition) return edition[1];
  const articleLanguage = url.hostname.endsWith(".admin.ch") && url.pathname.match(/^\/(de|fr|it|en|rm)(?:\/|$)/);
  if (articleLanguage) return articleLanguage[1];
  if (url.hostname.endsWith("lausanne.ch")) return "fr";
  if (["github.com", "rnckp.github.io"].includes(url.hostname)) return "en";
  if (["grosserrat.bs.ch", "gesetze.gl.ch", "search.bger.ch", "mcp.opencaselaw.ch",
       "www.gesetzessammlung.bs.ch", "data.bs.ch", "swissvotes.ch"].includes(url.hostname)
      || url.pathname.includes("/de/") || url.searchParams.get("lang") === "1031") return "de";
  return "";
}
function showSourceLanguage(anchor) {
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
  element.classList.toggle("single-art", index >= 10);
  if (index >= 10) {
    element.style.setProperty(
      "--sheet",
      index === 10 ? "var(--art-water)" : "var(--art-work)",
    );
    element.style.setProperty("--columns", "100%");
    element.style.setProperty("--rows", "100%");
    element.style.setProperty("--x", "50%");
    element.style.setProperty("--y", "50%");
    return;
  }
  element.style.setProperty("--rows", "200%");
  const first = index < 4,
    columns = first ? 2 : 3,
    position = first ? index : index - 4;
  element.style.setProperty(
    "--sheet",
    first ? "var(--art-one)" : "var(--art-two)",
  );
  element.style.setProperty("--columns", `${columns * 100}%`);
  element.style.setProperty(
    "--x",
    `${(100 * (position % columns)) / (columns - 1)}%`,
  );
  element.style.setProperty("--y", position < columns ? "0%" : "100%");
}
function selectCase(index, focusTitle = false) {
  if (index < 0 || index >= corpus.dossiers.length) return;
  if (index !== pick.dossier) {
    pick.dossier = index;
    change("push");
  }
  if (focusTitle) $("title").focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "instant" });
}
function buildLibrary() {
  const cards = corpus.dossiers.map((d, i) => {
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
    title.textContent = d.title;
    copy.append(label, title);
    button.append(thumbnail, copy);
    button.onclick = () => {
      $("library").close();
      selectCase(i, true);
    };
    return button;
  });
  $("case-list").replaceChildren(...cards);
}
$("library-open").onclick = () => {
  $("library").showModal();
};
$("prev-case").onclick = () => selectCase(pick.dossier - 1);
$("next-case").onclick = () => selectCase(pick.dossier + 1);
function agePreview() {
  const a = ageInfo(Number($("age").value));
  text("age-name", a.headline);
  text("age-text", a.summary);
  text("age-link", a.norm);
  $("age-link").href = a.olc_url;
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
  if (pick.dossier !== 1) return;
  for (const [name, p] of [
    [m.name, m.muni_yes],
    [uiText(`Kanton ${m.canton}`), m.canton_yes],
    [uiText("Schweiz"), m.ch_yes],
  ]) {
    if (p === null || p === undefined) {
      const hint = document.createElement("p");
      hint.className = "vnote";
      hint.textContent = uiText(`${name} · Historischer Vergleichswert fehlt. Die Gemeinde lässt sich für 1991 nicht eindeutig zuordnen.`);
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
  if (note().role !== null || note().submitted || note().thought.revealed)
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
  $("use-default").hidden = choice || n.touched;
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
    text("slider-label", d.slider_label);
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
    result = uiText(`Im Planspiel beträgt die Geldstrafe bei 2 000 Franken Monatslohn ${francs.format(20 * n.value)} Franken. Bei 8 000 Franken Monatslohn sind es ${francs.format(80 * n.value)} Franken.`);
  if (d.format === "budget")
    result = uiText(`Für die Werkstatt bleiben ${francs.format((20 - n.value) * 1000)} Franken.`);
  if (d.format === "water")
    result = uiText(`Im Modell bleiben mindestens 130 l/s im Bach. Von den heutigen 500 l/s fliessen bei deiner Einstellung ${500 - n.value} l/s zur Turbine.`);
  if (d.format === "workhours")
    result = uiText(`An fünf Arbeitstagen sind das ${n.value * 5} Stunden.`);
  $("model-result").hidden = !result;
  text("model-result", result);
  text(
    "comparison",
    n.first === null
      ? uiText("Besprecht die Gegenfrage zu dritt und haltet euren gemeinsamen Entscheid fest.")
      : uiText(`Dein erster Vorschlag war ${unit(n.first)}. Jetzt wählst du ${unit(n.value)}. Welcher Grund überzeugt eure Gruppe?`),
  );
}
function renderRole() {
  const idx = note().role,
    r = idx === null ? null : active.dossier.roles[idx];
  text("role-name", r ? r.name : uiText("Zieh eine Rolle."));
  text(
    "role-body",
    r
      ? `${r.body} ${r.question}`
      : uiText("Du lernst eine erfundene Person kennen, die mit deiner Regel leben würde."),
  );
  text("role-button", r ? uiText("Rolle wechseln") : uiText("Rolle ziehen"));
}
const argumentClues = corpus.dossiers.map((d) =>
  d.keywords.map(
    (pattern) => new RegExp("(?:^|[^\\p{L}])(?:" + pattern + ")", "iu"),
  ),
);
function question() {
  const n = note(),
    d = active.dossier,
    clues = argumentClues[pick.dossier];
  if (clues[0].test(n.argument)) return d.prompts[0];
  if (clues[1].test(n.argument)) return d.prompts[1];
  if (n.role !== null) return d.roles[1 - n.role].question;
  const edge = d.edge_questions || d.prompts;
  if (n.touched && n.value === d.slider_min) return edge[0];
  if (n.touched && n.value === d.slider_max) return edge[1];
  return d.prompts[2];
}
function renderReply() {
  const shown = note().submitted && note().argument.trim();
  $("reply").hidden = !shown;
  const q = shown ? question() : "";
  text("question", q);
  $("read-aloud").hidden = !shown || !localVoice();
}
function sheet() {
  const { municipality: m, dossier: d, age_status: a } = active,
    n = note();
  text(
    "p-meta",
    uiText(`Dossier ${String(pick.dossier + 1).padStart(2, "0")} · ${m.name} (${m.canton}) · ${a.age} Jahre · Planspiel`),
  );
  text("p-title", d.title);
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
  text("p-question", n.submitted ? question() : d.prompts[2]);
  printThought(n.thought);
  text("p-law", pick.age <= 12 ? d.law_simple : d.feynman);
  const lawSource = d.sources[d.law_refs[0]];
  const firstRoute = d.research[0];
  $("p-source").replaceChildren(
    link(lawSource),
    uiText(` · Recherche bei ${corpus.portals[firstRoute.portal].label} · `),
    researchLink(firstRoute),
  );
}
function render() {
  const { dossier: d, municipality: m } = active,
    n = note(),
    id = String(pick.dossier + 1).padStart(2, "0");
  for (const [i, b] of [...$("case-list").children].entries())
    b.setAttribute("aria-pressed", String(i === pick.dossier));
  text("identity", uiText(`${m.name} · ${pick.age} Jahre`));
  text("folio", uiText(`Dossier ${id} / ${corpus.dossiers.length}`));
  text("current-case", d.short);
  renderNavigation(d, id);
  $("prev-case").disabled = pick.dossier === 0;
  $("next-case").disabled = pick.dossier === corpus.dossiers.length - 1;
  text("category", d.category);
  text("work-invite-question", d.workshop.question);
  const [firstLine, secondLine] = d.display_title;
  const line1 = document.createElement("span"),
    line2 = document.createElement("span");
  line1.textContent = firstLine;
  line2.textContent = secondLine;
  $("title").replaceChildren(line1, " ", line2);
  $("title").setAttribute("aria-label", d.title);
  text("story", d.story);
  artwork($("scene"), pick.dossier);
  $("scene").setAttribute("aria-label", d.image_alt);
  text("figure-id", uiText(`ABB. ${id}`));
  text("caption", d.caption);
  if ($("argument").value !== n.argument) $("argument").value = n.argument;
  renderRule();
  renderRole();
  showThoughtNote();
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
  text("docket", d.docket);
  text("law-text", pick.age <= 12 ? d.law_simple : d.feynman);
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
$("profile-open").onclick = () => {
  fillPlaces();
  $("place").setCustomValidity("");
  $("place").value = placeName(directory.get(pick.bfs));
  $("age").value = pick.age;
  agePreview();
  $("profile").showModal();
};
for (let a = 8; a <= 18; a++) {
  const o = document.createElement("option");
  o.value = a;
  o.textContent = uiText(`${a} Jahre`);
  $("age").append(o);
}
$("age").onchange = agePreview;
$("place").oninput = () => $("place").setCustomValidity("");
$("profile-form").onsubmit = (e) => {
  e.preventDefault();
  const r = resolvePlace($("place").value);
  if (!r) {
    $("place").setCustomValidity(
      uiText("Wähle die Gemeinde mit ihrem Kantonskürzel oder gib ihre BFS-Nummer ein."),
    );
    $("place").reportValidity();
    return;
  }
  pick.bfs = r[0];
  pick.age = Number($("age").value);
  $("profile").close();
  change();
};
$("use-default").onclick = () => setProposal(note().value);
$("slider").oninput = () => setProposal(Number($("slider").value));
$("role-button").onclick = () => {
  const n = note();
  if (n.touched) n.first ??= n.value;
  n.role =
    n.role === null
      ? crypto.getRandomValues(new Uint8Array(1))[0] % 2
      : 1 - n.role;
  renderRule();
  renderRole();
  renderReply();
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
  if (!n.argument.trim()) {
    $("argument").setCustomValidity(uiText("Schreib zuerst einen kurzen Grund."));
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
    sheet();
    window.print();
  };
window.addEventListener("beforeprint", () => {
  if (active) sheet();
});
