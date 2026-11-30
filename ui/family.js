// A spoken first choice is independent of the older pupil's numerical model.
const familyStages = ["fall", "regel", "wechsel", "abschluss"];
const familyActions = {
  fall: uiText("Geschichte"),
  regel: uiText("Eine Idee wählen"),
  wechsel: uiText("Die andere Idee hören"),
  coach: uiText("Darüber sprechen"),
  abschluss: uiText("Noch einmal wählen"),
};
function restoreFamily(s) {
  const familyChoice = [0, 1, "unsure"].includes(s.familyChoice) ? s.familyChoice : null;
  const familyFinal = [0, 1].includes(s.familyFinal) ? s.familyFinal : null;
  const familyDecision = s.familyDecision === "help" ? "help" :
    s.familyDecision === "keep" && [0, 1].includes(familyChoice) ? "keep" :
    s.familyDecision === "change" && familyFinal !== null ? "change" : null;
  return {familyChoice, familyFinal, familyDecision};
}
function familyIdeas(dossier) {
  return dossier.early_choices || corpus.dossiers[pick.dossier].early_choices || [];
}
function familyFirst(dossier, n) {
  if (n.familyChoice === "unsure") return uiText("Ich überlege noch.");
  return familyIdeas(dossier)[n.familyChoice] || "";
}
function familyResult(dossier, n) {
  if (n.familyDecision === "help") return uiText("Ich möchte jemanden fragen.");
  if (n.familyDecision === "keep") return familyFirst(dossier, n);
  return n.familyDecision === "change" ? familyIdeas(dossier)[n.familyFinal] || "" : "";
}
function ownAlternative(n = note()) {
  const value = n.alternative || "";
  return hasWrittenAnswer(value) ? value.trim() : "";
}
function familyRadios(id, entries, selected) {
  const group = $(id);
  const signature = JSON.stringify(entries);
  if (group.dataset.content !== signature) {
    group.dataset.content = signature;
    group.replaceChildren(...entries.map(([value, title, caption]) => {
      const label = document.createElement("label"), input = document.createElement("input");
      input.type = "radio";
      input.name = id;
      input.value = String(value);
      const wording = document.createElement("span");
      if (caption) wording.append(makeElement("small", caption));
      wording.append(document.createTextNode(title));
      label.append(input, wording);
      return label;
    }));
  }
  for (const radio of group.querySelectorAll("input")) radio.checked = radio.value === String(selected);
}
function familyPair(label, value) {
  const row = document.createElement("div");
  row.append(makeElement("dt", label), makeElement("dd", value));
  return row;
}
function renderFamily() {
  const young = pick.age <= 7, d = corpus.dossiers[pick.dossier], n = note();
  for (const el of document.querySelectorAll("[data-family-only]")) el.hidden = !young;
  for (const el of document.querySelectorAll("[data-older-only]")) el.hidden = young;
  if (!young) {
    const proposal = ownAlternative(n) || (n.touched ? unit(n.value, active.dossier) : "");
    const role = d.roles[n.role];
    $("role-proposal").hidden = !proposal;
    $("role-proposal").querySelector("dd").textContent = proposal;
    $("argument-reminder").hidden = !proposal && !role;
    $("argument-proposal").hidden = !proposal;
    $("argument-proposal").querySelector("dd").textContent = proposal;
    $("argument-role").hidden = !role;
    $("argument-role").querySelector("dd").textContent = role ? role.name + " · " + role.question : "";
    if ($("alternative-rule").dataset.case !== d.slug) {
      $("alternative-rule").dataset.case = d.slug;
      $("alternative-rule").open = Boolean(n.alternative);
    }
    if ($("alternative").value !== n.alternative) $("alternative").value = n.alternative;
    return;
  }
  const ideas = familyIdeas(d), choices = ideas.map((idea, i) => [i, idea]);
  familyRadios("family-choices", [...choices, ["unsure", uiText("Ich überlege noch.")]], n.familyChoice);
  const first = familyFirst(d, n), concrete = n.familyChoice === 0 || n.familyChoice === 1;
  const comparison = $("family-compare");
  comparison.replaceChildren();
  if (concrete) {
    comparison.append(familyPair(uiText("Deine erste Idee"), first), familyPair(uiText("Eine andere Idee"), ideas[1 - n.familyChoice]));
  } else {
    const row = document.createElement("div");
    row.append(makeElement("dt", uiText("Zwei mögliche Ideen")), ...ideas.map(idea => makeElement("dd", idea)));
    comparison.append(row);
  }
  text("family-coach-first", first);
  $("family-coach-first").hidden = !first;
  const finals = choices.map(([i, idea]) => [i, idea,
    concrete ? (i === n.familyChoice ? uiText("Dabei bleiben") : uiText("Anders wählen")) : ""]);
  finals.push(["help", uiText("Ich möchte jemanden fragen.")]);
  const chosen = n.familyDecision === "help" ? "help" : n.familyDecision === "keep" ? n.familyChoice : n.familyFinal;
  familyRadios("family-final", finals, chosen);
  const result = familyResult(d, n);
  $("family-final-result").hidden = !result;
  text("family-final-result", result ? uiText("Mein Entscheid") + " · " + result : "");
  $("family-listen").hidden = !localVoice() || !("SpeechSynthesisUtterance" in window);
}
$("family-choices").onchange = event => {
  const n = note();
  n.familyChoice = event.target.value === "unsure" ? "unsure" : Number(event.target.value);
  n.familyDecision = null;
  n.familyFinal = null;
  renderFamily();
  sheet();
  save();
};
$("family-final").onchange = event => {
  const n = note(), value = event.target.value;
  n.familyFinal = value === "help" ? null : Number(value);
  n.familyDecision = value === "help" ? "help" : n.familyFinal === n.familyChoice ? "keep" : "change";
  renderFamily();
  sheet();
  save();
};
$("alternative").oninput = () => {
  note().alternative = $("alternative").value;
  renderRule();
  renderFamily();
  sheet();
  save();
};
$("family-listen").onclick = () => {
  const voice = localVoice();
  if (!voice || pick.age > 7) return;
  const d = corpus.dossiers[pick.dossier];
  const line = new SpeechSynthesisUtterance(d.read_aloud);
  line.voice = voice;
  line.lang = voice.lang;
  speechSynthesis.cancel();
  speechSynthesis.speak(line);
};
window.speechSynthesis?.addEventListener("voiceschanged", () => {
  if (active && pick.age <= 7 && !welcomeShowing) $("family-listen").hidden = !localVoice() || !("SpeechSynthesisUtterance" in window);
});
$("family-print").onclick = () => {
  if (welcomeShowing || !active || !canOpenDoor(pick.dossier)) return;
  sheet(); window.print();
};
