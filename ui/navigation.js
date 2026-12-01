const coreStages = ["fall", "regel", "wechsel", "coach", "quellen", "abschluss"];
const stagePanels = new Map([...document.querySelectorAll("main > [data-stage]")].map(panel => [panel.id, panel]));
const chapters = [...document.querySelectorAll(".chapter-menu a")].map(link => ({link, label:link.textContent}));
const stageActions = {
  regel: uiText("Meine Regel setzen"),
  wechsel: uiText("Drei verschiedene Sichtweisen"),
  coach: uiText("Begründung schreiben"),
  quellen: uiText("Quellen lesen"),
  abschluss: uiText("Meinen Entscheid prüfen"),
};
function stageTarget(hash) {
  if (!hash || hash === "#main") return null;
  let target;
  try {
    target = $(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
  const panel = target?.closest("[data-stage]");
  return panel ? {panel, target} : null;
}
function currentStage() {
  return stagePanels.has(note().stage) ? note().stage : "fall";
}
const lessonSkipLabel = $("skip-link").textContent;
function setLandingView(view) {
  calendarShowing = view === "calendar";
  doorShowing = view === "door";
  welcomeShowing = view !== "lesson";
  document.documentElement.dataset.view = view;
  $("calendar").hidden = !calendarShowing;
  $("door-visit").hidden = !doorShowing;
  $("main").hidden = welcomeShowing;
  $("mast-menu").hidden = welcomeShowing;
  $("skip-link").href = calendarShowing ? "#kalender" : doorShowing ? "#door-visit-title" : "#main";
  $("skip-link").textContent = welcomeShowing ? uiText("Zum Inhalt") : lessonSkipLabel;
  $("brand-link").setAttribute("aria-label", editionBrand + " · " + uiText("Adventskalender"));
  if (calendarShowing) document.title = editionTemplate.dataset.calendarTitle || editionBrand + " | " + uiText("Adventskalender");
}
function stopLessonActivity() {
  closeJourneyDialogs();
  stopVoice();
  stopDictation();
  window.speechSynthesis?.cancel();
  pendingState?.abort();
  ++revision;
}
function renderJourney() {
  const stage = currentStage();
  const young = pick.age <= 7, stages = young ? familyStages : coreStages;
  const index = stages.indexOf(stage);
  const optional = index < 0;
  const cover = stage === "fall";
  const final = stage === "abschluss";
  for (const [id, panel] of stagePanels) panel.hidden = id !== stage;
  $("cover-context").hidden = !cover;
  $("case-end").hidden = !final;
  $("journey-progress").hidden = optional;
  $("journey-progress").max = stages.length;
  $("journey-progress").value = optional ? 5 : index + 1;
  const aside = stage === "quellen" ? uiText("Quellen und Recherche") :
    stage === "coach" ? uiText("Darüber sprechen") : uiText("Zusatz · Regelwerkstatt");
  text("journey-count", optional ? aside : uiText(`Schritt ${index + 1} von ${stages.length}`));
  const back = optional ? (stage === "werkstatt" ? "quellen" : "wechsel") : stages[index - 1];
  const next = optional ? "abschluss" : stages[index + 1];
  $("journey-back").hidden = !back;
  $("journey-next").hidden = !next;
  if (back) $("journey-back").href = "#" + back;
  if (next) {
    $("journey-next").href = "#" + next;
    text("journey-next-label", (young && familyActions[next]) || stageActions[next]);
  }
  $("journey-extra").hidden = stage !== "quellen";
  const mount = cover ? $("cover-actions") : $("stage-actions");
  if ($("journey-controls").parentElement !== mount) mount.append($("journey-controls"));
  for (const {link, label} of chapters) {
    link.textContent = (young && familyActions[link.hash.slice(1)]) || label;
    if (link.hash === "#" + stage) link.setAttribute("aria-current", "step");
    else link.removeAttribute("aria-current");
  }
  renderFamily();
  if (final && !young) {
    const n = note(), reason = n.argument.trim(), alternative = ownAlternative(n);
    $("finish-recap").hidden = !n.touched && !alternative && !reason;
    $("finish-choice-row").hidden = !n.touched && !alternative;
    $("finish-reason-row").hidden = !reason;
    $("finish-edit-reason").hidden = !reason;
    text("finish-edit-rule", n.touched || alternative ? uiText("Regel überdenken") : uiText("Meinen Vorschlag wählen"));
    text("finish-title", n.touched || alternative ? uiText("Bleibst du bei deiner Regel?") : uiText("Entscheid und Arbeitsblatt"));
    text("finish-choice-label", alternative ? uiText("Mein eigener Vorschlag") : proposalQuestion(active.dossier));
    text("finish-choice", alternative || (n.touched ? (n.first !== null && n.first !== n.value
      ? uiText(`Zuerst wählte ich «${unit(n.first)}». Jetzt wähle ich «${unit(n.value)}».`) : unit(n.value)) : ""));
    text("finish-reason", reason);
  }
}
function renderNavigation(dossier, folio) {
  text("nav-case", uiText(`Dossier ${folio} · ${doorTitle(dossier)}`));
  document.title = uiText(`${dossier.short} | GERECHT? Schweizer Demokratielabor`);
  renderJourney();
}
function writeLocation(push = false, hash) {
  const address = new URL(location.href);
  const stage = currentStage();
  if (location.protocol !== "file:") {
    if (hash === "#kalender") {
      if (requestedDoor !== null) address.searchParams.set("dossier", requestedDoor);
      else address.searchParams.delete("dossier");
    }
    else address.searchParams.set("dossier", pick.dossier);
    if (pageLanguage) address.searchParams.delete("lang");
    else if (editionLanguage !== "de") address.searchParams.set("lang", editionLanguage);
    // Retain an explicitly shared profile until the pupil chooses a different one.
    for (const key of ["age", "bfs"])
      if (address.searchParams.has(key) && (Number(address.searchParams.get(key)) !== pick[key] || (key === "bfs" && !placeChosen)))
        address.searchParams.delete(key);
  }
  if (hash !== undefined) address.hash = hash;
  else if (push || (address.hash !== "#main" && (address.hash || stage !== "fall") && stageTarget(address.hash)?.panel.id !== stage))
    address.hash = stage;
  const state = { ...history.state, routeSession, pendingLabRoute, calendarTarget:requestedDoor, calendarStage:requestedTarget, gerecht: { ...pick, stage, placeChosen } };
  const method = push ? "pushState" : "replaceState";
  try {
    history[method](state, "", address.href);
  } catch {
    try { history[method](state, ""); } catch { /* Restricted file viewer. */ }
  }
}
function focusStage(target = stagePanels.get(currentStage())) {
  const panel = stagePanels.get(currentStage());
  if (!panel.contains(target)) target = panel;
  if (target !== panel) {
    let ancestor = target.parentElement;
    while (ancestor && ancestor !== panel) {
      if (ancestor.tagName === "DETAILS" && !ancestor.hidden) ancestor.open = true;
      ancestor = ancestor.parentElement;
    }
    if (target.tagName === "DETAILS" && !target.hidden) {
      target.open = true;
      target = target.querySelector("summary") || target;
    }
  }
  if (target === panel || !target.getClientRects().length) {
    window.scrollTo({top: 0, behavior: "instant"});
    target = [...panel.querySelectorAll("h1, h2")].find(el => el.getClientRects().length) || panel;
  } else {
    target.scrollIntoView({block: "start", behavior: "instant"});
  }
  if (!target.matches("a[href],button,input,textarea,select,summary")) target.tabIndex = -1;
  target.focus({preventScroll: true});
}
function closeJourneyDialogs() {
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
}
function navigateTo(hash) {
  const route = stageTarget(hash);
  if (!route || welcomeShowing || !canUseLabCase(pick.dossier)) return;
  closeJourneyDialogs();
  if (currentStage() !== route.panel.id) {
    stopDictation();
    window.speechSynthesis?.cancel();
  }
  note().stage = route.panel.id;
  renderJourney();
  save();
  if (location.hash !== hash) writeLocation(true, hash);
  focusStage(route.target);
}
function restoreJourney() {
  const hash = location.hash;
  if (stageTarget(hash)) {
    captureDoorIntent();
    const record = history.state?.gerecht;
    const index = history.state?.routeSession === routeSession && record ? record.dossier : requestedDoor ?? pick.dossier;
    if (canUseLabCase(index)) { openLabCase(index, true, hash); return; }
    stopLessonActivity();
    if (Number.isInteger(index) && corpus.dossiers[index]) requestCalendarDoor(index, hash);
    else showCalendar(true);
    return;
  }
  captureDoorIntent();
  const index = linkedDoor(hash);
  if (index !== null && canOpenDoor(index)) openDoor(index, true, hash);
  else { stopLessonActivity(); showCalendar(true); }
}
function setupNavigation() {
  const original = location.hash;
  captureDoorIntent();
  const index = requestedDoor;
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  setLandingView("calendar");
  renderCalendar();
  calendarReady.then(() => {
    if (location.hash !== original || !calendarShowing) return;
    if (stageTarget(original) && canUseLabCase(index ?? pick.dossier)) openLabCase(index ?? pick.dossier, true, original);
    else if (linkedDoor(original) !== null && canOpenDoor(index)) openDoor(index, true, original);
    else showCalendar();
  });
  $("calendar-lab").onclick = openFullLab;
  $("lab-age").onchange = () => {
    const value = Number($("lab-age").value);
    if (!validAge(value) || !labAvailable()) return;
    pick.age = value;
    save();
    buildLibrary();
    if (doorShowing) {
      applyDoorAge();
      syncDoorProfile("", false);
    }
    if (!welcomeShowing) change(false);
  };
  $("calendar-retry").onclick = async () => {
    await refreshCalendarPolicy();
    if (doorLoadError && canOpenDoor(requestedDoor)) openDoor(requestedDoor);
  };
  $("calendar-resume").onclick = () => openDoor(lastDoor);
  const mast = document.querySelector(".mast");
  const resize = () => document.documentElement.style.setProperty("--mast-height", Math.ceil(mast.getBoundingClientRect().height) + "px");
  resize();
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(mast);
  $("nav-open").onclick = () => {
    $("nav-open").focus({preventScroll: true});
    $("navigation").showModal();
  };
  // WebKit does not focus pointer-activated buttons on every platform.
  // Give the native dialog a visible opener to restore on Escape.
  document.addEventListener("click", event => {
    const opener = event.target.closest('button[aria-haspopup="dialog"]');
    if (opener?.getClientRects().length) opener.focus({preventScroll: true});
  }, true);
  document.addEventListener("click", event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    if (link.hash === "#kalender") { event.preventDefault(); visitCalendar(); return; }
    const door = linkedDoor(link.hash);
    if (door !== null) { event.preventDefault(); openDoor(door); return; }
    if (link.hash === "#door-visit-title" && doorShowing) { event.preventDefault(); $(shortDoorHeadings[doorStep]).focus(); return; }
    if (link.hash === "#main") { event.preventDefault(); if (!welcomeShowing && canUseLabCase(pick.dossier)) focusStage(); return; }
    if (!stageTarget(link.hash)) return;
    event.preventDefault();
    navigateTo(link.hash);
  });
  for (const button of document.querySelectorAll("[data-nav-tool]"))
    button.onclick = () => {
      $("navigation").close();
      $("nav-open").focus({preventScroll: true});
      $(button.dataset.navTool).click();
    };
  $("end-library").onclick = openLibrary;
  window.addEventListener("popstate", restoreJourney);
  window.addEventListener("pageshow", event => {
    if (welcomeShowing) return;
    const linked = stageTarget(location.hash);
    const openingStage = currentStage();
    requestAnimationFrame(() => {
      if (currentStage() !== openingStage) return;
      if (linked && linked.target !== linked.panel) focusStage(linked.target);
      else window.scrollTo({top: 0, behavior: "instant"});
    });
  });
}
