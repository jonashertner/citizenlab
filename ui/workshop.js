const makeElement = (name, value, css) => {
  const el = document.createElement(name);
  if (value !== undefined) el.textContent = value;
  if (css) el.className = css;
  return el;
};
const yesNo = (value) => (value ? uiText("Ja") : uiText("Nein"));
let ruleTree = null,
  exampleValues = [],
  guesses = [];
function workNames() {
  return new Set([
    "vorschlag",
    ...active.dossier.workshop.fields.map((f) => f.name),
  ]);
}
function exampleInput(values) {
  return Object.fromEntries([
    ["vorschlag", note().value],
    ...active.dossier.workshop.fields.map((f, i) => [f.name, values[i]]),
  ]);
}
function workshopView(view) {
  for (const [id, section] of [
    ["edit", "work-edit"],
    ["test", "work-tests"],
    ["own", "work-own"],
  ]) {
    $(section).hidden = id !== view;
    $(id + "-view").setAttribute("aria-pressed", String(id === view));
  }
  if (view === "test")
    $("trials").querySelector("input")?.focus({ preventScroll: true });
  if (view === "own") {
    showOwnTest();
    $("work-own").querySelector("h4").focus({ preventScroll: true });
  }
}
function resetPredictions() {
  guesses = [null, null, null];
  for (const r of $("trials").querySelectorAll("input")) r.checked = false;
  for (const r of $("trials").querySelectorAll(".trial-verdict"))
    r.textContent = "";
  $("work-reflection").hidden = true;
  text("trial-status", "");
}
function previewAnswer() {
  if (!ruleTree) {
    text("work-answer", uiText("Code prüfen"));
    return;
  }
  const values = readValues("work-inputs");
  const message = invalidValues(active.dossier.workshop, values);
  text(
    "work-answer",
    message || yesNo(ruleTree.calculate(exampleInput(values))),
  );
  $("export-app").disabled = Boolean(message);
}
function compileDraft() {
  const code = $("work-code").value;
  try {
    ruleTree = readRule(code, workNames());
    text("work-error", "");
  } catch (err) {
    ruleTree = null;
    text("work-error", err.message);
  }
  $("work-code").setAttribute("aria-invalid", String(!ruleTree));
  for (const id of [
    "start-trials",
    "test-view",
    "own-view",
    "export-app",
    "run-trials",
  ])
    $(id).disabled = !ruleTree;
  for (const button of $("work-seeds").children)
    button.setAttribute("aria-pressed", String(button.dataset.code === code));
  previewAnswer();
}
function editProgram(code) {
  $("work-code").value = code;
  note().program = code;
  save();
  resetPredictions();
  compileDraft();
}
function buildTrials(w) {
  exampleValues = w.trials.map((t) =>
    (t.at_proposal?.[note().value] || t.values).map((v) =>
      typeof v === "number"
        ? v
        : readRule(v, new Set(["vorschlag"]), "number").calculate({
            vorschlag: note().value,
          }),
    ),
  );
  $("trials").replaceChildren(
    ...w.trials.map((trial, index) => {
      const field = makeElement("fieldset"),
        legend = makeElement("legend", trial.name);
      const facts = makeElement(
        "p",
        w.fields
          .map((field, i) => field.label + " · " + exampleValues[index][i])
          .join(" / "),
        "trial-facts",
      );
      const options = makeElement("div", undefined, "trial-options");
      [true, false].forEach((value) => {
        const label = makeElement("label"),
          radio = makeElement("input");
        radio.type = "radio";
        radio.name = "trial-" + index;
        radio.value = String(value);
        radio.onchange = () => {
          guesses[index] = value;
          for (const el of $("trials").querySelectorAll(".trial-verdict"))
            el.textContent = "";
          text("trial-status", "");
          $("work-reflection").hidden = true;
        };
        label.append(radio, yesNo(value));
        options.append(label);
      });
      const verdict = makeElement("span", undefined, "trial-verdict");
      field.append(legend, facts, options, verdict);
      return field;
    }),
  );
}
$("work-open").onclick = () => {
  const d = active.dossier,
    w = d.workshop,
    n = note();
  text("work-case", d.short);
  text("work-question", w.question);
  text("work-context", w.context);
  const proposalInCode = w.seeds.some((seed) =>
    /\bvorschlag\b/.test(seed.code),
  );
  text(
    "work-proposal",
    proposalCaption(n) +
      (proposalInCode && d.format === "options"
        ? uiText(` (Wert ${n.value} im Code)`)
        : ""),
  );
  text("work-guide", learnerPrompt("program"));
  $("work-code").value = n.program ?? w.seeds[0].code;
  $("work-seeds").replaceChildren(
    ...w.seeds.map((seed) => {
      const b = makeElement("button", seed.label);
      b.type = "button";
      b.dataset.code = seed.code;
      b.onclick = () => editProgram(seed.code);
      return b;
    }),
  );
  const parameters = [
    ...(proposalInCode
      ? [["vorschlag", uiText(`Dein Vorschlag als Zahl (${n.value}).`)]]
      : []),
    ...w.fields.map((f) => [f.name, f.label]),
  ];
  $("work-variables").replaceChildren(
    ...parameters.map(([name, label]) => {
      const line = makeElement("p");
      line.append(makeElement("code", name), " · " + label);
      return line;
    }),
  );
  mountInputs(
    "work-inputs",
    w,
    w.fields.map((f) => f.value),
    previewAnswer,
  );
  mountInputs(
    "own-inputs",
    w,
    n.ownTest?.values || w.fields.map((f) => f.value),
    clearOwnFeedback,
  );
  for (const option of $("own-form").elements.expected)
    option.checked = n.ownTest?.expected === (option.value === "ja");
  text("find-status", "");
  text("export-status", "");
  buildTrials(w);
  resetPredictions();
  compileDraft();
  workshopView("edit");
  $("work-reflection").textContent = w.reflection;
  $("workshop").showModal();
  $("workshop").querySelector(".work-scroll").scrollTop = 0;
};
$("work-code").oninput = () => editProgram($("work-code").value);
$("edit-view").onclick = () => workshopView("edit");
$("own-view").onclick = () => workshopView("own");
$("revise-rule").onclick = () => {
  workshopView("edit");
  $("work-code").focus();
};
$("test-view").onclick = $("start-trials").onclick = () => {
  if (ruleTree) workshopView("test");
};
$("run-trials").onclick = () => {
  const missing = guesses.indexOf(null);
  if (missing >= 0) {
    text("trial-status", uiText("Was glaubst du, antwortet die App? Wähle für jede Situation Ja oder Nein."));
    $("trials").children[missing].querySelector("input").focus();
    return;
  }
  let agreements = 0;
  for (const [i, values] of exampleValues.entries()) {
    const actual = ruleTree.calculate(exampleInput(values)),
      same = actual === guesses[i];
    if (same) agreements++;
    $("trials").children[i].querySelector(".trial-verdict").textContent =
      uiText(`Die App sagt ${yesNo(actual)}.`) + " " +
      (same
        ? uiText("Das hattest du vorausgesagt.")
        : uiText(`Du hattest ${yesNo(guesses[i])} vorausgesagt.`));
  }
  text(
    "trial-status",
    agreements === 3
      ? uiText("Alle drei Antworten stimmen mit deinen Vorhersagen überein.")
      : agreements === 2 ? uiText("Bei einer Situation antwortet die App anders als vorausgesagt.") : uiText(`Bei ${3 - agreements} Situationen antwortet die App anders als vorausgesagt.`),
  );
  $("work-reflection").hidden = false;
};
function readValues(id) {
  return [...$(id).querySelectorAll("input")].map(
    (input) => input.valueAsNumber,
  );
}
function fieldRangeMessage(field) {
  return uiText(`«${field.label}» braucht eine ganze Zahl von ${field.min} bis ${field.max}.`);
}
function invalidValues(workshop, values) {
  if (!Array.isArray(values) || values.length !== workshop.fields.length)
    return uiText("Eingaben prüfen");
  const invalidField = workshop.fields.find(
    (f, i) => !Number.isInteger(values[i]) || values[i] < f.min || values[i] > f.max,
  );
  if (invalidField) return fieldRangeMessage(invalidField);
  const inputCheck = workshop.input_check;
  if (inputCheck) {
    const names = workshop.fields.map((f) => f.name);
    if (
      values[names.indexOf(inputCheck.left)] >
      values[names.indexOf(inputCheck.right)]
    )
      return inputCheck.message;
  }
  return "";
}
function restoreOwnTest(workshop, stored) {
  if (
    !stored ||
    typeof stored.expected !== "boolean" ||
    invalidValues(workshop, stored.values)
  )
    return null;
  return { values: [...stored.values], expected: stored.expected };
}
function mountInputs(id, workshop, values, oninput) {
  $(id).replaceChildren(
    ...workshop.fields.map((field, i) => {
      const label = makeElement("label", field.label),
        input = makeElement("input");
      Object.assign(input, {
        type: "number",
        min: field.min,
        max: field.max,
        step: 1,
        value: values[i],
        required: true,
        name: field.name,
        oninput,
      });
      label.append(input);
      return label;
    }),
  );
}
function alternativeRule() {
  const templates = active.dossier.workshop.seeds;
  const first = readRule(templates[0].code, workNames());
  if (first.js === ruleTree.js)
    return {
      label: templates[1].label,
      rule: readRule(templates[1].code, workNames()),
    };
  return { label: templates[0].label, rule: first };
}
function clearOwnFeedback() {
  $("save-test").disabled = !$("own-form").elements.expected.value;
  text("own-result", "");
  text("find-status", "");
}
function showOwnTest() {
  const trial = note().ownTest;
  const inputs = readValues("own-inputs");
  const chosen = $("own-form").elements.expected.value;
  clearOwnFeedback();
  if (
    !trial ||
    !ruleTree ||
    chosen !== (trial.expected ? "ja" : "nein") ||
    !inputs.every((v, i) => v === trial.values[i])
  )
    return;
  const fields = exampleInput(trial.values),
    alternative = alternativeRule();
  const actual = ruleTree.calculate(fields);
  const dl = makeElement("dl", undefined, "rule-comparison");
  for (const [name, result] of [
    [uiText("Gerecht fände ich"), trial.expected],
    [uiText("Antwort meiner App"), actual],
    [uiText(`Startregel «${alternative.label}»`), alternative.rule.calculate(fields)],
  ]) {
    const pair = makeElement("div");
    pair.append(makeElement("dt", name), makeElement("dd", yesNo(result)));
    dl.append(pair);
  }
  $("own-result").append(
    dl,
    makeElement(
      "p",
      actual === trial.expected
        ? uiText("Hier gibt dein Code die Antwort, die du gerecht findest. Für wen könnte dieselbe Regel anders wirken?")
        : uiText("Dein Code entscheidet hier anders als du. Willst du die Bedingung ändern oder deinen Entscheid überdenken?"),
    ),
  );
}
$("own-form").onchange = () => clearOwnFeedback();
$("own-form").onsubmit = (event) => {
  event.preventDefault();
  const values = readValues("own-inputs");
  const error = invalidValues(active.dossier.workshop, values);
  if (error) {
    text("own-result", error);
    return;
  }
  note().ownTest = {
    values,
    expected: $("own-form").elements.expected.value === "ja",
  };
  save();
  showOwnTest();
};
$("find-difference").onclick = () => {
  const w = active.dossier.workshop,
    alt = alternativeRule(),
    proposal = note().value;
  // Try the three classroom examples first, then legal combinations of nearby
  // values, bounds and defaults. A finite search cannot prove two rules equal.
  const candidates = w.fields.map((f, i) => {
    const centers = [
      f.value,
      proposal,
      ...exampleValues.map((v) => v[i]),
      f.min,
      f.max,
    ];
    return [...new Set(centers.flatMap((v) => [v, v - 1, v + 1]))].filter(
      (v) => v >= f.min && v <= f.max,
    );
  });
  const different = (values) =>
    !invalidValues(w, values) &&
    ruleTree.calculate(exampleInput(values)) !==
      alt.rule.calculate(exampleInput(values));
  function findValues(prefix) {
    if (prefix.length === candidates.length)
      return different(prefix) ? prefix : null;
    for (const value of candidates[prefix.length]) {
      const found = findValues([...prefix, value]);
      if (found) return found;
    }
    return null;
  }
  const match = exampleValues.find(different) || findValues([]);
  if (!match) {
    text(
      "find-status",
      uiText("Dein Code und die Startregel geben bei allen geprüften Beispielen dieselbe Antwort. Probiere andere Zahlen oder ändere den Code."),
    );
    return;
  }
  const inputs = $("own-inputs").querySelectorAll("input");
  inputs.forEach((input, i) => {
    input.value = match[i];
  });
  for (const radio of $("own-form").elements.expected) radio.checked = false;
  clearOwnFeedback();
  text(
    "find-status",
    uiText(`Dein Code und die Startregel «${alt.label}» geben bei diesen Zahlen verschiedene Antworten. Welche findest du gerecht?`),
  );
};
/* A complete local HTML document containing the pupil's readable JavaScript
   function. Only parsed literals, approved field names and operators form code. */
async function studentApp(d, tree, values) {
  const w = d.workshop,
    doc = document.implementation.createHTMLDocument(w.question + " | " + editionBrand);
  // Keep the export detached while composing it. Its own CSP applies when opened.
  const root = doc.documentElement,
    head = doc.head,
    body = doc.body;
  root.remove();
  root.lang = uiLocale;
  const meta = (name, value) => {
    const m = doc.createElement("meta");
    m.setAttribute(
      name === "charset" ? "charset" : "name",
      name === "charset" ? value : name,
    );
    if (name !== "charset") m.content = value;
    head.append(m);
  };
  meta("charset", "utf-8");
  meta("viewport", "width=device-width,initial-scale=1");
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  meta("referrer", "no-referrer");
  head.prepend(policy);
  const icon = document.querySelector('link[rel="icon"]').cloneNode(true);
  head.append(icon);
  const rawStyle = document.querySelector("style").textContent;
  const style = doc.createElement("style"),
    fonts = rawStyle.match(/@font-face\s*\{[^}]+\}/g) || [];
  style.textContent = fonts.join("\n");
  style.textContent +=
    "\n" + document.getElementById("student-styles").textContent;
  head.append(style);
  const license = doc.createElement("script");
  license.type = "text/plain";
  license.textContent = $("font-licenses").textContent;
  head.append(license);
  const main = makeElement("main"),
    header = makeElement("header", editionBrand),
    intro = makeElement("small", d.short + uiText(" · Meine Regel-App")),
    h = makeElement("h1", w.question);
  main.append(
    header,
    intro,
    h,
    makeElement("p", w.context),
    makeElement(
      "p",
      (note().touched ? uiText("Mein Vorschlag · ") : uiText("Startwert · ")) +
        unit(note().value),
      "proposal",
    ),
  );
  const fields = makeElement("div", undefined, "inputs");
  w.fields.forEach((f, i) => {
    const lab = makeElement("label", f.label),
      input = makeElement("input");
    input.type = "number";
    input.id = f.name;
    input.min = f.min;
    input.max = f.max;
    input.step = 1;
    input.required = true;
    input.setAttribute("value", String(values[i]));
    lab.append(input);
    fields.append(lab);
  });
  const answer = makeElement("output");
  answer.id = "answer";
  answer.setAttribute("aria-live", "polite");
  const result = makeElement("div", undefined, "result");
  result.append(makeElement("span", uiText("Antwort meiner App")), answer);
  const source = makeElement("details"),
    code = makeElement("pre");
  const args = w.fields.map((f) => f.name);
  const declaration =
    "function regel(" +
    args.join(", ") +
    ") {\n  const vorschlag = " +
    Number(note().value) +
    ";\n  return " +
    tree.js +
    ";\n}";
  code.textContent = declaration;
  source.append(makeElement("summary", uiText("Mein JavaScript")), code);
  main.append(
    fields,
    result,
    source,
    makeElement("p", w.reflection, "reflect"),
  );
  const ownTest = note().ownTest;
  if (ownTest) {
    const section = makeElement("section", undefined, "saved-test");
    const heading = makeElement("h2", uiText("Mein Prüffall"));
    const facts = w.fields.map((f, i) => f.label + " · " + ownTest.values[i]);
    const sample = makeElement("p", facts.join(" / "));
    const play = makeElement("button", uiText("Werte in die App übernehmen"));
    play.id = "load-test";
    play.type = "button";
    const outcome = makeElement("p");
    outcome.id = "test-result";
    outcome.setAttribute("role", "status");
    section.append(
      heading,
      sample,
      makeElement("p", uiText("Gerecht fände ich · ") + yesNo(ownTest.expected)),
      play,
      outcome,
    );
    main.append(section);
  }
  body.append(main);
  const run = doc.createElement("script");
  // The generated file is parsed as HTML again when the learner opens it.
  const scriptData = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
  const check = w.input_check;
  const checkLines = check
    ? [
        "  if (werte[" +
          args.indexOf(check.left) +
          "] > werte[" +
          args.indexOf(check.right) +
          "]) {",
        "    antwort.textContent = " + scriptData(check.message) + ";",
        "    return;",
        "  }",
      ]
    : [];
  const labels = {
    ranges: w.fields.map(fieldRangeMessage),
    yes: yesNo(true),
    no: yesNo(false),
    matches: uiText("Der Code gibt die Antwort, die ich gewählt habe."),
    differs: uiText("Der Code gibt eine andere Antwort als ich."),
  };
  run.textContent = [
    "const labels = " + scriptData(labels) + ";",
    declaration,
    "const eingaben = [...document.querySelectorAll('input')];",
    "const antwort = document.getElementById('answer');",
    "const prueffall = " + scriptData(ownTest) + ";",
    "const vergleich = document.getElementById('test-result');",
    "function anzeigen() {",
    "  if (vergleich) vergleich.textContent = '';",
    "  const ungueltig = eingaben.findIndex(f => f.value === '' || !f.validity.valid);",
    "  if (ungueltig >= 0) {",
    "    antwort.textContent = labels.ranges[ungueltig];",
    "    return;",
    "  }",
    "  const werte = eingaben.map(f => f.valueAsNumber);",
    ...checkLines,
    "  const ergebnis = regel(...werte);",
    "  antwort.textContent = ergebnis ? labels.yes : labels.no;",
    "  if (prueffall && werte.every((v, i) => v === prueffall.values[i]))",
    "    vergleich.textContent = ergebnis === prueffall.expected ? labels.matches : labels.differs;",
    "}",
    "for (const feld of eingaben) feld.addEventListener('input', anzeigen);",
    "if (prueffall) document.getElementById('load-test').addEventListener('click', () => {",
    "  eingaben.forEach((feld, i) => { feld.value = prueffall.values[i]; });",
    "  anzeigen();",
    "});",
    "anzeigen();",
  ].join("\n");
  body.append(run);
  const digest = async (source) => {
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(source),
    );
    return (
      "'sha256-" + btoa(String.fromCharCode(...new Uint8Array(hash))) + "'"
    );
  };
  const [scriptHash, styleHash] = await Promise.all([
    digest(run.textContent),
    digest(style.textContent),
  ]);
  policy.content =
    "default-src 'none'; script-src " +
    scriptHash +
    "; style-src " +
    styleHash +
    "; script-src-attr 'none'; style-src-attr 'none'; connect-src 'none'; img-src data:; font-src data:; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";
  return "<!doctype html>\n" + root.outerHTML;
}
$("export-app").onclick = async () => {
  if (!ruleTree) return;
  const d = active.dossier,
    values = readValues("work-inputs");
  if (invalidValues(d.workshop, values)) return;
  if (!globalThis.crypto?.subtle) {
    text(
      "export-status",
      uiText("Öffne das Labor auf citizenlab.ch oder öffne die heruntergeladene HTML-Datei in einem aktuellen Browser. Dort kannst du deine App speichern."),
    );
    return;
  }
  try {
    const html = await studentApp(d, ruleTree, values);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const path = URL.createObjectURL(blob),
      a = makeElement("a");
    a.href = path;
    // German exports retain their published filenames. Other editions use
    // the case name learners saw in their own library.
    const localName = d.short.normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const filename = editionLanguage === "de" ? (d.export_slug || d.slug) : localName || d.slug;
    a.download = uiText("Meine-Regel-") + filename + ".html";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(path), 10000);
    text(
      "export-status",
      uiText("Die Datei ist bereit. Öffne sie im Browser, um die Regel auszuprobieren."),
    );
  } catch {
    text(
      "export-status",
      uiText("Die Datei konnte nicht erstellt werden. Probiere es erneut."),
    );
  }
};
