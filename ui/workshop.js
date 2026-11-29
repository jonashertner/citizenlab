const makeElement = (name, value, css) => {
  const el = document.createElement(name);
  if (value !== undefined) el.textContent = value;
  if (css) el.className = css;
  return el;
};
const yesNo = (value) => (value ? "Ja" : "Nein");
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
function testView(tests) {
  $("work-edit").hidden = tests;
  $("work-tests").hidden = !tests;
  $("edit-view").setAttribute("aria-pressed", String(!tests));
  $("test-view").setAttribute("aria-pressed", String(tests));
  if (tests) $("trials").querySelector("input")?.focus({ preventScroll: true });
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
    text("work-answer", "Code prüfen");
    return;
  }
  const inputs = [...$("work-inputs").querySelectorAll("input")];
  const invalid = inputs.some((el) => el.value === "" || !el.validity.valid);
  text(
    "work-answer",
    invalid
      ? "Eingaben prüfen"
      : yesNo(
          ruleTree.calculate(
            exampleInput(inputs.map((el) => el.valueAsNumber)),
          ),
        ),
  );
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
  for (const id of ["start-trials", "test-view", "export-app", "run-trials"])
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
    t.values.map((v) =>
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
          .map((f, i) => f.name + " = " + exampleValues[index][i])
          .join(" · "),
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
  text(
    "work-proposal",
    "Dein Vorschlag · " +
      unit(n.value) +
      (d.format === "options" ? " (Wert " + n.value + " im Code)" : ""),
  );
  text(
    "work-guide",
    pick.age <= 12
      ? "Klicke auf einen der beiden Startpunkte. Ändere dann ein Zeichen oder eine Zahl und probiere die App aus."
      : "Wähle eine Vorlage oder schreibe einen eigenen Vergleich. Prüfe, was sich durch ein anderes Zeichen ändert.",
  );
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
    ["vorschlag", "Dein Entscheid als Zahl (" + n.value + ")."],
    ...w.fields.map((f) => [f.name, f.label]),
  ];
  $("work-variables").replaceChildren(
    ...parameters.map(([name, label]) => {
      const line = makeElement("p");
      line.append(makeElement("code", name), " · " + label);
      return line;
    }),
  );
  $("work-inputs").replaceChildren(
    ...w.fields.map((f) => {
      const label = makeElement("label", f.label),
        input = makeElement("input");
      input.type = "number";
      input.min = f.min;
      input.max = f.max;
      input.step = 1;
      input.value = f.value;
      input.required = true;
      input.oninput = previewAnswer;
      input.name = f.name;
      label.append(input);
      return label;
    }),
  );
  buildTrials(w);
  resetPredictions();
  compileDraft();
  testView(false);
  $("work-reflection").textContent = w.reflection;
  $("workshop").showModal();
  $("workshop").querySelector(".work-scroll").scrollTop = 0;
};
$("work-code").oninput = () => editProgram($("work-code").value);
$("edit-view").onclick = () => testView(false);
$("test-view").onclick = $("start-trials").onclick = () => {
  if (ruleTree) testView(true);
};
$("run-trials").onclick = () => {
  const missing = guesses.indexOf(null);
  if (missing >= 0) {
    text("trial-status", "Wähle für jede Situation zuerst Ja oder Nein.");
    $("trials").children[missing].querySelector("input").focus();
    return;
  }
  let agreements = 0;
  for (const [i, values] of exampleValues.entries()) {
    const actual = ruleTree.calculate(exampleInput(values)),
      same = actual === guesses[i];
    if (same) agreements++;
    $("trials").children[i].querySelector(".trial-verdict").textContent =
      "Die App sagt " +
      yesNo(actual) +
      ". " +
      (same
        ? "Das hast du erwartet."
        : "Du hattest " + yesNo(guesses[i]) + " erwartet.");
  }
  text(
    "trial-status",
    agreements === 3
      ? "Alle drei Antworten entsprechen deiner Vorhersage."
      : "Bei " +
          (3 - agreements) +
          (agreements === 2
            ? " Situation antwortet"
            : " Situationen antwortet") +
          " die App anders als erwartet.",
  );
  $("work-reflection").hidden = false;
};
/* A complete local HTML document containing the pupil's readable JavaScript
   function. Only parsed literals, approved field names and operators form code. */
function studentApp(d, tree, values) {
  const w = d.workshop,
    doc = document.implementation.createHTMLDocument(w.question);
  doc.documentElement.lang = "de-CH";
  const meta = (name, value) => {
    const m = doc.createElement("meta");
    m.setAttribute(
      name === "charset" ? "charset" : "name",
      name === "charset" ? value : name,
    );
    if (name !== "charset") m.content = value;
    doc.head.append(m);
  };
  meta("charset", "utf-8");
  meta("viewport", "width=device-width,initial-scale=1");
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content =
    "default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  doc.head.prepend(policy);
  const rawStyle = document.querySelector("style").textContent;
  const style = doc.createElement("style"),
    fonts = rawStyle.match(/@font-face\s*\{[^}]+\}/g) || [];
  style.textContent = fonts.join("\n");
  style.textContent +=
    "\n" + document.getElementById("student-styles").textContent;
  doc.head.append(style);
  const license = doc.createElement("script");
  license.type = "text/plain";
  license.textContent = $("font-licenses").textContent;
  doc.head.append(license);
  const main = makeElement("main"),
    header = makeElement("header", "GERECHT?"),
    intro = makeElement("small", d.short + " · Meine Regel-App"),
    h = makeElement("h1", w.question);
  main.append(
    header,
    intro,
    h,
    makeElement("p", w.context),
    makeElement("p", "Mein Vorschlag · " + unit(note().value), "proposal"),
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
  result.append(makeElement("span", "Antwort meiner App"), answer);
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
  source.append(makeElement("summary", "Mein JavaScript"), code);
  main.append(
    fields,
    result,
    source,
    makeElement("p", w.reflection, "reflect"),
  );
  doc.body.append(main);
  const run = doc.createElement("script");
  run.textContent =
    declaration +
    "\nconst inputs=Array.from(document.querySelectorAll('input'));\nfunction anzeigen() {\n  const gueltig=inputs.every(f=>f.value!=='' && f.validity.valid);\n  document.getElementById('answer').textContent=gueltig ? (regel(...inputs.map(f=>f.valueAsNumber)) ? 'Ja' : 'Nein') : 'Eingaben prüfen';\n}\nfor (const feld of inputs) feld.addEventListener('input', anzeigen);\nanzeigen();\n";
  doc.body.append(run);
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}
$("export-app").onclick = () => {
  if (!ruleTree) return;
  const d = active.dossier;
  const values = [...$("work-inputs").querySelectorAll("input")].map((f, i) =>
    f.value !== "" && f.validity.valid
      ? f.valueAsNumber
      : d.workshop.fields[i].value,
  );
  const blob = new Blob([studentApp(d, ruleTree, values)], {
    type: "text/html;charset=utf-8",
  });
  const path = URL.createObjectURL(blob),
    a = makeElement("a");
  a.href = path;
  a.download = "Meine-Regel-" + d.slug + ".html";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(path), 10000);
};
