const judgmentLabels = {
  keep: uiText("In B bleibe ich bei meinem Entscheid"),
  revise: uiText("In B entscheide ich anders"),
  open: uiText("Mir fehlt eine Tatsache"),
};
function restoreThought(data) {
  const saved = data && typeof data === "object" ? data : {};
  const str = (name) =>
    typeof saved[name] === "string" ? saved[name].slice(0, 150) : "";
  const choice = ["keep", "revise", "open"].includes(saved.choice)
    ? saved.choice
    : "";
  return {
    principle: str("principle"),
    counter: str("counter"),
    reason: str("reason"),
    choice,
    revealed: !!saved.revealed,
    complete:
      saved.complete === true &&
      !!choice &&
      !!str("principle") &&
      !!str("reason") &&
      !!str("counter"),
  };
}
function showThoughtNote() {
  const t = note().thought;
  $("thought-note").hidden = !t.complete;
  text(
    "thought-note",
    t.complete ? uiText("Dein Urteil · ") + judgmentLabels[t.choice] : "",
  );
  $("thought-jump").hidden = !t.complete || (note().touched && t.choice !== "revise");
  text("thought-jump", note().touched ? uiText("Meinen Vorschlag überdenken") : uiText("Meinen Vorschlag wählen"));
  $("thought-open").firstElementChild.textContent = t.complete
    ? (pick.age <= 12 ? uiText("Deinen Vergleich ansehen") : uiText("Gedankenexperiment ansehen"))
    : t.revealed
      ? (pick.age <= 12 ? uiText("Vergleich fortsetzen") : uiText("Gedankenexperiment fortsetzen"))
      : pick.age <= 12 ? uiText("Zwei Situationen vergleichen") : uiText("Gedankenexperiment öffnen");
}
function printThought(t) {
  document
    .querySelector(".print-sheet")
    .classList.toggle("with-thought", t.complete);
  $("p-counter").hidden = !t.complete;
  text(
    "p-counter",
    t.complete
      ? uiText(`Mein Entscheid in A · ${t.principle} / Mein stärkster Einwand · ${t.counter} / ${judgmentLabels[t.choice]}. ${t.reason}`)
      : "",
  );
}
function thoughtStage() {
  const t = note().thought;
  $("reveal").hidden = t.revealed;
  $("variation").hidden = !t.revealed;
  $("reconsider").hidden = !t.revealed;
  $("thought-pair").classList.toggle("single", !t.revealed);
  $("counter").required = $("reason").required = t.revealed;
  for (const r of $("thought-form").querySelectorAll("[name=judgment]"))
    r.required = t.revealed;
  text(
    "reason-label",
    t.choice === "open"
      ? uiText("Was müsstest du noch wissen? Wie könntest du es herausfinden?")
      : t.choice === "revise" ? uiText("Was entscheidest du in B anders? Warum?")
      : t.choice === "keep" ? uiText("Warum passt dein Entscheid aus A auch in B?")
      : uiText("Wähle deine Antwort und begründe sie."),
  );
}
$("thought-open").onclick = () => {
  const d = active.dossier,
    t = note().thought;
  const comparing = pick.age <= 12;
  text("thought-case", comparing ? d.short : d.short + uiText(" · Gedankenexperiment"));
  $("thought").querySelector("[data-close]").setAttribute("aria-label",
    comparing ? uiText("Vergleich schliessen") : uiText("Gedankenexperiment schliessen"));
  text("thought-proposal", note().touched ? proposalCaption() : uiText("Du kannst A und B vergleichen, bevor du einen Vorschlag wählst."));
  $("thought-choose").hidden = note().touched;
  text("principle-label", learnerPrompt("principle"));
  text("counter-label", learnerPrompt("objection"));
  for (const key of ["shared", "a", "b", "question"])
    text("thought-" + key, d.thought[key]);
  for (const key of ["principle", "counter", "reason"]) {
    $(key).value = t[key];
    $(key).setCustomValidity("");
  }
  for (const r of $("thought-form").querySelectorAll("[name=judgment]"))
    r.checked = r.value === t.choice;
  $("thought-form").querySelector("[name=judgment]").setCustomValidity("");
  thoughtStage();
  $("thought").showModal();
  $("thought").querySelector(".work-scroll").scrollTop = 0;
};
$("thought-choose").onclick = () => $("thought").close();
$("reveal").onclick = () => {
  const value = $("principle").value.trim();
  $("principle").setCustomValidity(
    hasWrittenAnswer(value) ? "" : uiText("Wie entscheidest du in A? Schreib deinen Grund in dieses Feld."),
  );
  if (!$("principle").reportValidity()) {
    $("principle").focus();
    return;
  }
  if (note().touched) note().first ??= note().value;
  note().thought.revealed = true;
  thoughtStage();
  showThoughtNote();
  save();
  $("thought-question").setAttribute("tabindex", "-1");
  $("thought-question").focus({ preventScroll: true });
  $("variation").scrollIntoView({ block: "nearest" });
};
for (const key of ["principle", "counter", "reason"])
  $(key).oninput = () => {
    const t = note().thought;
    t[key] = $(key).value;
    t.complete = false;
    $(key).setCustomValidity("");
    showThoughtNote();
    sheet();
    save();
  };
for (const r of $("thought-form").querySelectorAll("[name=judgment]"))
  r.onchange = () => {
    $("thought-form").querySelector("[name=judgment]").setCustomValidity("");
    note().thought.choice = r.value;
    note().thought.complete = false;
    thoughtStage();
    showThoughtNote();
    sheet();
    save();
  };
$("thought-form").onsubmit = (e) => {
  e.preventDefault();
  if (!note().thought.revealed) {
    $("reveal").click();
    return;
  }
  for (const key of ["principle", "counter", "reason"]) {
    $(key).setCustomValidity(
      hasWrittenAnswer($(key).value)
        ? ""
        : uiText("Schreib deinen Gedanken in dieses Feld."),
    );
    if (!$(key).reportValidity()) {
      $(key).focus();
      return;
    }
  }
  const firstChoice = $("thought-form").querySelector("[name=judgment]");
  firstChoice.setCustomValidity(note().thought.choice ? "" : uiText("Wähle, wie du in B entscheidest."));
  if (!firstChoice.reportValidity()) {
    firstChoice.focus();
    return;
  }
  note().thought.complete = true;
  save();
  sheet();
  showThoughtNote();
  $("thought").close();
};
