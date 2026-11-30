const makeElement = (name, value, css) => {
  const el = document.createElement(name);
  if (value !== undefined) el.textContent = value;
  if (css) el.className = css;
  return el;
};
const yesNo = (value) => (value ? uiText("Ja") : uiText("Nein"));
let ruleTree = null,
  exampleRules = [],
  exampleValues = [],
  guesses = [];
function workNames() {
  const d = active.dossier;
  return new Map([
    ["vorschlag", Math.max(Math.abs(d.slider_min), Math.abs(d.slider_max))],
    ...d.workshop.fields.map(f => [f.name, Math.max(Math.abs(f.min), Math.abs(f.max))]),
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
  $("workshop").querySelector(".work-scroll").scrollTop = 0;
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
  $("work-reflection").hidden = $("continue-own").hidden = true;
  text("trial-status", "");
}
const formatStepValue = new Intl.NumberFormat(uiLocale, {maximumSignificantDigits: 15});
function templateStepCaption(workshop, step) {
  const labels = workshop.step_labels || {};
  const sameCalculation = exampleRules.some(example => example.rule.steps.some(original =>
    original.name === step.name && original.signature === step.signature));
  return sameCalculation && Object.hasOwn(labels, step.name) ? labels[step.name] : null;
}
function stepCaption(workshop, step) {
  return templateStepCaption(workshop, step) || step.name + " = " + step.calculation.js;
}
function previewAnswer() {
  $("work-calculations").hidden = true;
  $("work-steps").replaceChildren();
  if (!ruleTree) {
    text("work-answer", uiText("Code prüfen"));
    return;
  }
  const values = readValues("work-inputs");
  const message = invalidValues(active.dossier.workshop, values);
  $("export-app").disabled = Boolean(message);
  if (message) {
    text("work-answer", message);
    return;
  }
  const result = ruleTree.run(exampleInput(values));
  text("work-answer", yesNo(result.answer));
  $("work-calculations").hidden = !ruleTree.steps.length;
  $("work-steps").replaceChildren(...ruleTree.steps.map((step, i) => {
    const row = makeElement("div");
    row.append(makeElement("dt", stepCaption(active.dossier.workshop, step)),
      makeElement("dd", formatStepValue.format(result.values[i])));
    return row;
  }));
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
  const matching = suppliedRule(ruleTree);
  for (const button of $("work-seeds").children)
    button.setAttribute("aria-pressed", String(button.dataset.code === matching?.code));
  text("export-app", !ruleTree ? uiText("Mini-App herunterladen")
    : matching ? uiText("Beispiel-App herunterladen") : uiText("Bearbeitete App herunterladen"));
  if (ruleTree)
    text("comparison-guide", uiText(`Vergleiche deinen Code mit der Beispielregel «${alternativeRule().label}». Gib für beide dieselben Zahlen ein.`));
  renderWorkVariables(active.dossier.workshop, code);
  previewAnswer();
}
function renderWorkVariables(workshop, code) {
  const parameters = workshop.fields.map(field => [field.name, field.label]);
  if (/\bvorschlag\b/.test(code) || workshop.seeds.some(seed => /\bvorschlag\b/.test(seed.code)))
    parameters.unshift(["vorschlag", uiText(`Dein Vorschlag als Zahl (${note().value}).`)]);
  for (const step of ruleTree?.steps || [])
    parameters.push([step.name, templateStepCaption(workshop, step) || step.calculation.js]);
  $("work-variables").replaceChildren(...parameters.map(([name, description]) => {
    const line = makeElement("p");
    line.append(makeElement("code", name), " · " + description);
    return line;
  }));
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
          $("work-reflection").hidden = $("continue-own").hidden = true;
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
  if (!active || welcomeShowing || !canUseLabCase(pick.dossier)) return;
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
  exampleRules = w.seeds.map((seed) => ({
    ...seed,
    rule: readRule(seed.code, workNames()),
    previous: seed.previous_code ? readRule(seed.previous_code, workNames()) : null,
  }));
  $("work-seeds").replaceChildren(
    ...w.seeds.map((seed) => {
      const b = makeElement("button", seed.label);
      b.type = "button";
      b.dataset.code = seed.code;
      b.onclick = () => editProgram(seed.code);
      return b;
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
  $("code-editor").open = pick.age > 12 || !ruleTree;
  $("code-editor").querySelector(".work-help").open = false;
  workshopView("edit");
  $("work-reflection").textContent = w.reflection;
  $("workshop").showModal();
  $("workshop").querySelector(".work-scroll").scrollTop = 0;
};
$("work-code").oninput = () => editProgram($("work-code").value);
$("edit-view").onclick = () => workshopView("edit");
$("own-view").onclick = $("continue-own").onclick = () => workshopView("own");
$("revise-rule").onclick = () => {
  workshopView("edit");
  $("code-editor").open = true;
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
  $("work-reflection").hidden = $("continue-own").hidden = false;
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
function suppliedRule(tree) {
  if (!tree) return undefined;
  return exampleRules.find(example => example.rule.js === tree.js || example.previous?.js === tree.js);
}
function alternativeRule() {
  const matching = suppliedRule(ruleTree);
  return exampleRules.find(example => example !== matching) || exampleRules[0];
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
    [uiText(`Beispielregel «${alternative.label}»`), alternative.rule.calculate(fields)],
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
      uiText(`Dein Code und «${alt.label}» geben bei allen geprüften Beispielen dieselbe Antwort. Probiere andere Zahlen.`),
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
    uiText(`Dein Code und «${alt.label}» geben hier verschiedene Antworten. Welche findest du gerecht?`),
  );
};
/* This function travels with the offline document. All text and case data
   come through its arguments, including the two parser-generated functions. */
function startStudentApp(config, rule, steps) {
  const inputs = [...document.querySelectorAll("input")];
  const answer = document.getElementById("answer");
  const trace = document.getElementById("calculations");
  const outputs = [...trace.querySelectorAll("dd")];
  const savedTest = document.getElementById("test-result");
  const hold = document.getElementById("hold-example");
  const clear = document.getElementById("clear-example");
  const table = document.getElementById("comparison-table");
  const format = new Intl.NumberFormat(document.documentElement.lang, {maximumSignificantDigits: 15});
  let current = null;
  let kept = null;
  function compare() {
    table.hidden = clear.hidden = !kept;
    hold.disabled = !current;
    hold.textContent = kept ? config.replace : config.keep;
    if (!kept) return;
    [...table.tBodies[0].rows].forEach((row, i) => {
      row.cells[1].textContent = kept[i];
      row.cells[2].textContent = current ? current[i] : "";
    });
  }
  function update() {
    const invalid = inputs.findIndex(field => field.value === "" || !field.validity.valid);
    const values = inputs.map(field => field.valueAsNumber);
    const check = config.crossCheck;
    const error = invalid >= 0 ? config.ranges[invalid] : check && values[check.left] > values[check.right] ? check.message : "";
    current = null;
    if (savedTest) savedTest.textContent = "";
    trace.hidden = Boolean(error) || !outputs.length;
    if (error) {
      answer.textContent = error;
      for (const output of outputs) output.textContent = "";
    } else {
      const decision = rule(...values);
      const intermediate = steps(...values).map(value => format.format(value));
      outputs.forEach((output, i) => { output.textContent = intermediate[i]; });
      answer.textContent = decision ? config.yes : config.no;
      current = [...values.map(value => format.format(value)), ...intermediate, answer.textContent];
      if (config.ownTest && values.every((v, i) => v === config.ownTest.values[i]))
        savedTest.textContent = decision === config.ownTest.expected ? config.matches : config.differs;
    }
    compare();
  }
  for (const field of inputs) field.addEventListener("input", update);
  hold.addEventListener("click", () => {
    if (current) kept = [...current];
    compare();
  });
  clear.addEventListener("click", () => {
    kept = null;
    compare();
    hold.focus();
  });
  if (config.ownTest) document.getElementById("load-test").addEventListener("click", () => {
    inputs.forEach((field, i) => { field.value = config.ownTest.values[i]; });
    update();
  });
  update();
}
async function standaloneFontFace(face) {
  const match = face.match(/url\(\/?(assets\/[a-z0-9.-]+\.woff2)\)/);
  if (!match) return face;
  try {
    const response = await fetch("/" + match[1], {
      mode:"same-origin", credentials:"omit", redirect:"error", cache:"force-cache", signal:AbortSignal.timeout(5000),
    });
    if (!response.ok) return "";
    const font = await response.blob();
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(font);
    });
    return face.replace(match[0], "url(" + data + ")");
  } catch {
    // The system font stack keeps the downloaded app usable if a font is unavailable.
    return "";
  }
}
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
  const hostedFonts = typeof publishedExportFonts === "undefined" ? null : publishedExportFonts;
  const fonts = hostedFonts ? hostedFonts.faces : document.querySelector("style").textContent.match(/@font-face\s*\{[^}]+\}/g) || [];
  const style = doc.createElement("style");
  style.textContent = document.getElementById("student-styles").textContent;
  head.append(style);
  const license = doc.createElement("script");
  license.type = "text/plain";
  license.textContent = hostedFonts ? hostedFonts.licence : $("font-licenses").textContent;
  head.append(license);
  const supplied = suppliedRule(tree);
  const main = makeElement("main"),
    header = makeElement("header", editionBrand),
    intro = makeElement("small", d.short + (supplied
      ? uiText(` · Beispielregel «${supplied.label}»`) : uiText(" · Meine bearbeitete Regel"))),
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
  function functionSource(name, result) {
    return [
      "function " + name + "(" + args.join(", ") + ") {",
      "  const vorschlag = " + Number(note().value) + ";",
      ...tree.declarations.map(line => "  " + line),
      "  return " + result + ";",
      "}",
    ].join("\n");
  }
  const declaration = functionSource("regel", tree.resultJS);
  const traceFunction = functionSource("rechenschritte", "[" + tree.steps.map(step => step.name).join(", ") + "]");
  const stepLabels = tree.steps.map(step => stepCaption(w, step));
  const trace = makeElement("section", undefined, "calculations");
  trace.id = "calculations";
  trace.hidden = !stepLabels.length;
  const traceList = makeElement("dl", undefined, "calculation-list");
  for (const label of stepLabels) {
    const row = makeElement("div");
    row.append(makeElement("dt", label), makeElement("dd"));
    traceList.append(row);
  }
  trace.append(makeElement("h2", uiText("So rechnet deine App")), traceList);
  code.textContent = declaration;
  source.append(makeElement("summary", uiText("Mein JavaScript")), code);
  main.append(
    fields,
    trace,
    result,
    source,
    makeElement("p", w.reflection, "reflect"),
  );
  const compare = makeElement("details", undefined, "example-comparison");
  compare.id = "compare-examples";
  const hold = makeElement("button", uiText("Dieses Beispiel merken"));
  hold.id = "hold-example";
  const clear = makeElement("button", uiText("Vergleich löschen"));
  clear.id = "clear-example";
  clear.hidden = true;
  const actions = makeElement("div", undefined, "compare-actions");
  actions.append(hold, clear);
  const table = makeElement("table");
  table.id = "comparison-table";
  table.hidden = true;
  const headings = table.createTHead().insertRow();
  for (const label of [uiText("Wert"), uiText("Gemerkt"), uiText("Aktuell")]) {
    const th = makeElement("th", label);
    th.scope = "col";
    headings.append(th);
  }
  const tbody = table.createTBody();
  for (const label of [...w.fields.map(f => f.label), ...stepLabels, uiText("Antwort meiner App")]) {
    const row = tbody.insertRow();
    const th = makeElement("th", label);
    th.scope = "row";
    row.append(th);
    row.insertCell();
    row.insertCell();
  }
  compare.append(makeElement("summary", uiText("Zwei Beispiele vergleichen")),
    makeElement("p", uiText("Merke dir ein Beispiel. Ändere dann oben eine Zahl und vergleiche die Ergebnisse.")), actions, table);
  main.append(compare);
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
  const reference = makeElement("p", uiText("Recht zum Unterrichtsfall · "), "reflect");
  reference.append(link(d.sources[d.law_refs[0]]));
  main.append(reference);
  body.append(main);
  const run = doc.createElement("script");
  // The generated file is parsed as HTML again when the learner opens it.
  const scriptData = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
  const check = w.input_check;
  const config = {
    ranges: w.fields.map(fieldRangeMessage),
    crossCheck: check ? {left: args.indexOf(check.left), right: args.indexOf(check.right), message: check.message} : null,
    ownTest,
    yes: yesNo(true),
    no: yesNo(false),
    matches: uiText("Der Code gibt die Antwort, die ich gewählt habe."),
    differs: uiText("Der Code gibt eine andere Antwort als ich."),
    keep: uiText("Dieses Beispiel merken"),
    replace: uiText("Gemerktes Beispiel ersetzen"),
  };
  run.textContent = [declaration, traceFunction, "(" + startStudentApp.toString() + ")(" + scriptData(config) + ", regel, rechenschritte);"].join("\n");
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
  const offlineFonts = await Promise.all(fonts.map(standaloneFontFace));
  style.textContent = offlineFonts.join("\n") + "\n" + style.textContent;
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
  if (!ruleTree || welcomeShowing || !canUseLabCase(pick.dossier)) return;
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
