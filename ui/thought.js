const judgmentLabels = {
  keep: uiText("Ich bleibe dabei"),
  revise: uiText("Ich ändere meine Regel"),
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
  $("thought-jump").hidden = !t.complete || t.choice !== "revise";
  $("thought-open").firstElementChild.textContent = t.complete
    ? uiText("Gedankenexperiment ansehen")
    : t.revealed
      ? uiText("Gedankenexperiment fortsetzen")
      : uiText("Gedankenexperiment öffnen");
}
function printThought(t) {
  document
    .querySelector(".print-sheet")
    .classList.toggle("with-thought", t.complete);
  $("p-counter").hidden = !t.complete;
  text(
    "p-counter",
    t.complete
      ? uiText(`Mein Grundsatz · ${t.principle} / Mein stärkster Einwand · ${t.counter} / ${judgmentLabels[t.choice]}. ${t.reason}`)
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
      ? uiText("Welche Tatsache fehlt dir und wie würdest du sie prüfen?")
      : t.choice === "revise"
        ? uiText("Welche Änderung folgt aus deinem Einwand?")
        : uiText("Was gibt für dich den Ausschlag?"),
  );
}
$("thought-open").onclick = () => {
  const d = active.dossier,
    t = note().thought;
  text("thought-case", d.short + uiText(" · Gedankenexperiment"));
  text("thought-proposal", proposalCaption());
  for (const key of ["shared", "a", "b", "question"])
    text("thought-" + key, d.thought[key]);
  for (const key of ["principle", "counter", "reason"]) {
    $(key).value = t[key];
    $(key).setCustomValidity("");
  }
  for (const r of $("thought-form").querySelectorAll("[name=judgment]"))
    r.checked = r.value === t.choice;
  thoughtStage();
  $("thought").showModal();
  $("thought").querySelector(".work-scroll").scrollTop = 0;
};
$("reveal").onclick = () => {
  const value = $("principle").value.trim();
  $("principle").setCustomValidity(
    value ? "" : uiText("Halte zuerst kurz deinen Grund fest."),
  );
  if (!$("principle").reportValidity()) return;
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
      $(key).value.trim()
        ? ""
        : uiText("Halte deinen Gedanken in ein paar Worten fest."),
    );
    if (!$(key).reportValidity()) return;
  }
  note().thought.complete = true;
  save();
  sheet();
  showThoughtNote();
  $("thought").close();
};
