"use strict";
const corpus = JSON.parse(document.getElementById("curriculum").textContent);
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
  const n = supplied === null ? saved[name] : Number(supplied);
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
    first: inRange(s.first) ? s.first : null,
    role: [0, 1].includes(s.role) ? s.role : null,
    argument: typeof s.argument === "string" ? s.argument.slice(0, 360) : "",
    thought: restoreThought(s.thought),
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
  ["citizenlab.ch", "www.citizenlab.ch", "jonashertner.github.io"].includes(
    location.hostname,
  );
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
const francs = new Intl.NumberFormat("de-CH");
function unit(value, d = active.dossier) {
  switch (d.format) {
    case "clock":
      return `${value}.00 Uhr`;
    case "hours":
    case "workhours":
      return value === 0
        ? "keine Zeit"
        : value === 1
          ? "1 Stunde"
          : `${value} Stunden`;
    case "options":
      return d.options[value];
    case "budget":
      return `${francs.format(value * 1000)} Fr.`;
    case "water":
      return `${value} l/s`;
    default:
      return `${value}${d.unit}`;
  }
}
function link(s) {
  const a = document.createElement("a");
  a.textContent = s.label;
  a.href = s.url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function artwork(element, index) {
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
function selectCase(index) {
  if (index < 0 || index >= corpus.dossiers.length || index === pick.dossier)
    return;
  pick.dossier = index;
  change();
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
      selectCase(i);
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
}
function placeName(r) {
  return `${r[1]} (${r[2]})`;
}
const norm = (s) =>
  s.trim().toLocaleLowerCase("de-CH").normalize("NFD").replace(/\p{M}/gu, "");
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
    .sort((a, b) => a[1].localeCompare(b[1], "de-CH"))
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
    [`Kanton ${m.canton}`, m.canton_yes],
    ["Schweiz", m.ch_yes],
  ]) {
    if (p === null || p === undefined) {
      const hint = document.createElement("p");
      hint.className = "vnote";
      hint.textContent = `${name} · Historischer Vergleichswert fehlt.`;
      chart.append(hint);
      continue;
    }
    const row = document.createElement("div"),
      value = document.createElement("b"),
      track = document.createElement("div"),
      fill = document.createElement("i");
    row.className = "vrow";
    value.textContent = `${p.toLocaleString("de-CH", { minimumFractionDigits: 1 })} % Ja`;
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
    radio.checked = Number(radio.value) === value;
}
function renderRule() {
  const n = note(),
    d = active.dossier,
    slider = $("slider");
  const choice = d.format === "options";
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
    result = `Bei 2 000 Franken Monatslohn sind das ${20 * n.value} Franken, bei 8 000 Franken ${80 * n.value} Franken.`;
  if (d.format === "budget")
    result = `Für die Werkstatt bleiben ${francs.format((20 - n.value) * 1000)} Franken.`;
  if (d.format === "water")
    result = `Bei einem Zufluss von 500 l/s können ${500 - n.value} l/s zur Turbine fliessen.`;
  if (d.format === "workhours")
    result = `An fünf Arbeitstagen sind das ${n.value * 5} Stunden.`;
  $("model-result").hidden = !result;
  text("model-result", result);
  text(
    "comparison",
    n.first === null
      ? "Besprecht die Gegenfrage zu dritt und haltet euren gemeinsamen Entscheid fest."
      : `Dein erster Vorschlag war ${unit(n.first)}. Jetzt wählst du ${unit(n.value)}. Welcher Grund überzeugt eure Gruppe?`,
  );
}
function renderRole() {
  const idx = note().role,
    r = idx === null ? null : active.dossier.roles[idx];
  text("role-name", r ? r.name : "Zieh eine Rolle.");
  text(
    "role-body",
    r
      ? `${r.body} ${r.question}`
      : "Du lernst eine Person kennen, die mit deiner Regel leben würde.",
  );
  text("role-button", r ? "Rolle wechseln" : "Rolle ziehen");
}
const argumentClues = corpus.dossiers.map((d) =>
  d.keywords.map((pattern) => new RegExp(pattern, "iu")),
);
function question() {
  const n = note(),
    d = active.dossier,
    clues = argumentClues[pick.dossier];
  if (clues[0].test(n.argument)) return d.prompts[0];
  if (clues[1].test(n.argument)) return d.prompts[1];
  if (n.role !== null) return d.roles[1 - n.role].question;
  return d.prompts[
    n.value === d.slider_min ? 0 : n.value === d.slider_max ? 1 : 2
  ];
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
    `Dossier ${String(pick.dossier + 1).padStart(2, "0")} · ${m.name} (${m.canton}) · ${a.age} Jahre`,
  );
  text("p-title", d.title);
  text("p-story", d.story);
  const limits =
    d.format === "options"
      ? d.options.join(" · ")
      : `${unit(d.slider_min)} bis ${unit(d.slider_max)}`;
  text("p-prompt", `${d.slider_label} ${limits}.`);
  text(
    "p-rule",
    n.first !== null && n.first !== n.value
      ? `Zuerst wählte ich «${unit(n.first)}». Jetzt wähle ich «${unit(n.value)}».`
      : n.touched || n.first !== null
        ? `Mein Vorschlag lautet «${unit(n.value)}».`
        : "Mein Vorschlag ______________________________________",
  );
  text(
    "p-argument",
    n.argument.trim()
      ? `Meine Begründung: ${n.argument.trim()}`
      : "Meine Begründung",
  );
  const role = n.role === null ? null : d.roles[n.role];
  text(
    "p-role",
    role
      ? `Meine Rolle: ${role.name}. ${role.body}`
      : `Vergleicht die Sichtweisen «${d.roles[0].name}» und «${d.roles[1].name}».`,
  );
  text("p-question", n.submitted ? question() : d.prompts[2]);
  printThought(n.thought);
  text("p-law", d.feynman);
  const lawSource =
    d.sources.find((s) => s.label.includes(d.docket.split(",")[0])) ||
    d.sources[0];
  $("p-source").replaceChildren(link({ label: d.docket, url: lawSource.url }));
}
function render() {
  const { dossier: d, municipality: m } = active,
    n = note(),
    id = String(pick.dossier + 1).padStart(2, "0");
  for (const [i, b] of [...$("case-list").children].entries())
    b.setAttribute("aria-pressed", String(i === pick.dossier));
  text("identity", `${m.name} · ${pick.age} Jahre`);
  text("folio", `Dossier ${id} / ${corpus.dossiers.length}`);
  text("current-case", d.short);
  $("prev-case").disabled = pick.dossier === 0;
  $("next-case").disabled = pick.dossier === corpus.dossiers.length - 1;
  text("category", d.category);
  text("work-invite-question", d.workshop.question);
  const [firstLine, secondLine] = d.display_title;
  const line1 = document.createElement("span"),
    line2 = document.createElement("span");
  line1.textContent = firstLine + " ";
  line2.textContent = secondLine;
  $("title").replaceChildren(line1, line2);
  $("title").setAttribute("aria-label", d.title);
  text("story", d.story);
  artwork($("scene"), pick.dossier);
  $("scene").setAttribute("aria-label", d.image_alt);
  text("figure-id", `ABB. ${id}`);
  text("caption", d.caption);
  if ($("argument").value !== n.argument) $("argument").value = n.argument;
  renderRule();
  renderRole();
  showThoughtNote();
  renderReply();
  text("public-title", d.public_title);
  text("public-text", d.public_text);
  renderVote(m);
  text("public-label", d.public_label);
  text("politics-label", d.politics_label);
  text("debate-title", d.politics.title);
  text("politics", d.politics.body);
  $("politics-source").replaceChildren(link(d.politics.source));
  text("side-a", d.parl_pro);
  text("side-b", d.parl_con);
  text("docket", d.docket);
  text("law-text", d.feynman);
  text("law-type", d.law_type);
  const items = d.sources.map((s) => {
    const li = document.createElement("li");
    li.append(link(s));
    return li;
  });
  if (pick.dossier === 1) {
    const li = document.createElement("li");
    li.append(
      link({
        label: "BFS · Amtliches Gemeindeverzeichnis",
        url: "https://www.agvchapp.bfs.admin.ch/de",
      }),
    );
    items.push(li);
  }
  $("source-list").replaceChildren(...items);
  text("lit-work", `${d.lit.author}, ${d.lit.work}`);
  text("lit-question", d.lit.question);
  text(
    "mode",
    online
      ? "Lokaler C11-Server"
      : publicEdition
        ? "Webausgabe"
        : "Offline-Ausgabe",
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
  if (rewrite && location.protocol !== "file:") {
    const u = new URL(location.href);
    for (const [k, v] of Object.entries(pick)) u.searchParams.set(k, v);
    history.replaceState(null, "", u);
  }
  if (!localOrigin) return;
  try {
    const r = await fetch(`/api/state?${new URLSearchParams(pick)}`, {
      signal: pendingState.signal,
      cache: "no-store",
    });
    if (!r.ok) throw Error();
    const data = await r.json();
    if (
      data.engine !== "gerecht-c11-mmap" ||
      data.municipality.bfs_id !== pick.bfs ||
      !data.dossier.roles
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
    voices.find((v) => v.localService && /^de[-_]CH/i.test(v.lang)) ||
    voices.find((v) => v.localService && /^de/i.test(v.lang))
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
  o.textContent = `${a} Jahre`;
  $("age").append(o);
}
$("age").onchange = agePreview;
$("place").oninput = () => $("place").setCustomValidity("");
$("profile-form").onsubmit = (e) => {
  e.preventDefault();
  const r = resolvePlace($("place").value);
  if (!r) {
    $("place").setCustomValidity(
      "Wähle die Gemeinde mit ihrem Kantonskürzel aus der Liste.",
    );
    $("place").reportValidity();
    return;
  }
  pick.bfs = r[0];
  pick.age = Number($("age").value);
  $("profile").close();
  change();
};
$("slider").oninput = () => setProposal(Number($("slider").value));
$("role-button").onclick = () => {
  const n = note();
  n.first ??= n.value;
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
    $("argument").setCustomValidity("Schreib zuerst einen kurzen Grund.");
    $("argument").reportValidity();
    return;
  }
  n.first ??= n.value;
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
