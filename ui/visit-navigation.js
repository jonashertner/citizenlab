const doorSuffix = ["", "/sichten", "/quellen"];
function doorAddress(index, step) {
  return "#tuer-" + (index + 1) + doorSuffix[step];
}
function canUseLabCase(index) {
  return Number.isInteger(index) && Boolean(corpus.dossiers[index]) && labAvailable();
}
async function openDoor(index, back = false, target = "") {
  const attempt = ++opening;
  await calendarReady;
  if (attempt !== opening) return;
  if (!canOpenDoor(index)) { requestCalendarDoor(index); return; }
  const ready = await ensureCalendarCase(index);
  if (attempt !== opening) return;
  if (!ready || !canOpenDoor(index)) {
    doorLoadError = !ready;
    requestCalendarDoor(index);
    return;
  }
  stopLessonActivity();
  pick.dossier = index;
  lastDoor = index;
  requestedDoor = null;
  requestedTarget = "";
  doorLoadError = false;
  const n = note();
  const explicit = doorSuffix.findIndex(suffix => target === "#tuer-" + (index + 1) + suffix);
  doorStep = explicit < 0 ? (n.completed ? 0 : n.doorStep) : Math.min(explicit, n.doorReached);
  n.doorStep = doorStep;
  n.visited = true;
  setLandingView("door");
  document.title = corpus.dossiers[index].door_question + " | " + editionBrand;
  save();
  writeLocation(!back, doorAddress(index, doorStep));
  renderDoorVisit(index, doorStep, true);
}
function goDoorStep(step) {
  if (!doorShowing || !canOpenDoor(pick.dossier) || !Number.isInteger(step) ||
      step < 0 || step > 2 || Math.abs(step - doorStep) !== 1) return;
  doorStep = step;
  note().doorStep = step;
  note().doorReached = Math.max(note().doorReached, step);
  save();
  writeLocation(true, doorAddress(pick.dossier, step));
  renderDoorVisit(pick.dossier, step, true);
}
function finishDoorVisit() {
  if (!doorShowing || doorStep !== 2 || !note().visited || note().doorReached !== 2 || !canOpenDoor(pick.dossier)) return;
  note().completed = true;
  save();
  buildLibrary();
  renderDoorVisit(pick.dossier, doorStep);
  $("door-lab").focus();
}
function openFullLab() {
  if (labAvailable()) openLibrary();
}
async function openLabCase(index, back = false, target = "") {
  if (!canUseLabCase(index)) return;
  const attempt = ++opening;
  const ready = await ensureLabCase(index);
  if (attempt !== opening || !canUseLabCase(index)) return;
  if (!ready) {
    openLibrary();
    text("library-guide", uiText("Das Thema konnte nicht geladen werden. Wähle es noch einmal."));
    return;
  }
  stopLessonActivity();
  pick.dossier = index;
  requestedDoor = null;
  requestedTarget = "";
  if (!target && pendingLabRoute?.index === index) target = pendingLabRoute.hash;
  pendingLabRoute = null;
  const route = stageTarget(target);
  const stage = route?.panel.id || currentStage();
  const allowed = !(pick.age <= 7 && !familyStages.includes(stage));
  note().stage = allowed ? stage : "fall";
  setLandingView("lesson");
  change(false);
  writeLocation(!back, route && allowed ? target : "#" + note().stage);
  focusStage(route && allowed ? route.target : undefined);
}
