const coreStages = ["fall", "regel", "wechsel", "coach", "quellen", "abschluss"];
const stagePanels = new Map([...document.querySelectorAll("main > [data-stage]")].map(panel => [panel.id, panel]));
const chapters = [...document.querySelectorAll(".chapter-menu a")].map(link => ({link, label:link.textContent}));
const stageActions = {
  regel: uiText("Meine Regel setzen"),
  wechsel: uiText("Eine Person kennenlernen"),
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
const welcomeDraftKey = SESSION + "-welcome";
const lessonSkipLabel = $("skip-link").textContent;
let welcomeReturnHash = "";
let welcomePlaceEdited = false;
let welcomePhase = "age", welcomeHasPreset = false;
function welcomeIntent() {
  const here = new URL(location.href);
  const presets = welcomeAccepted ? [] : [here.searchParams.get("bfs"), here.searchParams.get("age")];
  return [here.pathname, pick.dossier, ...presets, here.hash].join("|");
}
function saveWelcomeDraft() {
  try {
    sessionStorage.setItem(welcomeDraftKey, JSON.stringify({
      intent: welcomeIntent(), place: $("welcome-place").value, age: $("welcome-age").value,
      placeEdited: welcomePlaceEdited, target: welcomeReturnHash, phase: welcomePhase,
    }));
  } catch { /* The open form also works without session storage. */ }
}
function setLandingView(view) {
  calendarShowing = view === "calendar";
  welcomeShowing = view !== "lesson";
  document.documentElement.dataset.view = view;
  $("calendar").hidden = !calendarShowing;
  $("welcome").hidden = view !== "welcome";
  $("main").hidden = welcomeShowing;
  $("mast-menu").hidden = welcomeShowing;
  $("skip-link").href = calendarShowing ? "#kalender" : welcomeShowing ? "#willkommen" : "#main";
  $("skip-link").textContent = calendarShowing ? uiText("Adventskalender") : welcomeShowing ? $("welcome-title").textContent : lessonSkipLabel;
  $("brand-link").setAttribute("aria-label", editionBrand + " · " + uiText("Adventskalender"));
  if (welcomeShowing) document.title = editionBrand + " | " + uiText("Adventskalender");
}
function setWelcomePhase(phase, focus = false) {
  const place = phase === "place" && validAge(Number($("welcome-age").value));
  welcomePhase = place ? "place" : "age";
  $("welcome").dataset.phase = welcomePhase;
  $("welcome-age-step").hidden = place;
  $("welcome-place-step").hidden = !place;
  $("welcome-previous").hidden = !place;
  $("calendar-back").hidden = !welcomeAccepted;
  $("welcome-link-note").hidden = !welcomeHasPreset;
  const forCase = requestedDoor !== null;
  $("welcome-door").hidden = !place || !forCase;
  if (place && forCase) {
    const title = doorTitle(corpus.dossiers[requestedDoor], Number($("welcome-age").value));
    text("welcome-door", uiText(`Tür ${requestedDoor + 1} · ${title}`));
  }
  text("welcome-title", place ? uiText("Welchen Ort wählst du?") : uiText("Für welches Alter?"));
  text("skip-link", $("welcome-title").textContent);
  text("welcome-guide", place ? uiText("Dein Fall kann in jeder Schweizer Gemeinde spielen.") : uiText("Wähle ein Alter für dich oder deine Gruppe. Danach wählst du eine Gemeinde."));
  text("welcome-start-label", !place ? uiText("Weiter") : uiText("Kalender öffnen"));
  if (focus) {
    window.scrollTo({top:0, behavior:"instant"});
    $("welcome-title").focus({preventScroll:true});
  }
}
function prepareWelcome(target, phase) {
  setLandingView("welcome");
  fillPlaces();
  const params = new URL(location.href).searchParams;
  const linkedAge = Number(params.get("age")), linkedPlace = directory.get(Number(params.get("bfs")));
  let draft;
  try {
    const data = JSON.parse(sessionStorage.getItem(welcomeDraftKey));
    if (data?.intent === welcomeIntent()) draft = data;
  } catch { /* No draft for this link. */ }
  welcomePlaceEdited = draft?.placeEdited === true;
  const validTarget = hash => hash === "#kalender" || hash === "#main" || stageTarget(hash);
  welcomeReturnHash = target || (validTarget(draft?.target) ? draft.target : "") ||
    (requestedTarget || "#kalender");
  const row = welcomeAccepted ? directory.get(pick.bfs) : linkedPlace;
  $("welcome-place").value = draft?.place ?? (row ? placeName(row) : "");
  $("welcome-age").value = draft?.age ?? (welcomeAccepted ? pick.age : validAge(linkedAge) ? linkedAge : "");
  welcomeHasPreset = !welcomeAccepted && Boolean(linkedPlace || validAge(linkedAge));
  $("welcome-place").setCustomValidity("");
  $("welcome-age").setCustomValidity("");
  setWelcomePhase(phase || history.state?.welcomeStep || draft?.phase || "age");
}
function stopLessonActivity() {
  closeJourneyDialogs();
  stopVoice();
  stopDictation();
  window.speechSynthesis?.cancel();
  pendingState?.abort();
  ++revision;
}
function visitWelcome() {
  ++opening;
  if (!welcomeShowing || calendarShowing) {
    const target = calendarShowing ? "#kalender" : (location.hash === "#main" || stageTarget(location.hash) ? location.hash : "#" + currentStage());
    if (!calendarShowing) stopLessonActivity();
    writeLocation(true, "#willkommen");
    prepareWelcome(target, "age");
    saveWelcomeDraft();
  }
  window.scrollTo({top: 0, behavior: "instant"});
  $("welcome-title").focus({preventScroll: true});
}
function startWelcome(event) {
  event.preventDefault();
  if (welcomePhase === "age") {
    const field = $("welcome-age");
    if (!validAge(Number(field.value))) {
      field.setCustomValidity(uiText("Wähle ein Alter oder «Erwachsen»."));
      field.focus(); field.reportValidity();
      return;
    }
    try { history.pushState({...history.state, welcomeStep:"place"}, ""); } catch {}
    setWelcomePhase("place", true);
    saveWelcomeDraft();
    return;
  }
  const profile = readProfile($("welcome-place"), $("welcome-age"));
  if (!profile) return;
  Object.assign(pick, profile);
  welcomeAccepted = true;
  try { sessionStorage.removeItem(welcomeDraftKey); } catch {}
  save();
  showCalendar(true);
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
  const next = canOpenDoor(pick.dossier + 1) ? corpus.dossiers[pick.dossier + 1] : null;
  $("end-next").hidden = !next;
  text("end-next-name", next?.short ?? "");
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
    if (editionLanguage !== "de") address.searchParams.set("lang", editionLanguage);
    // Retain an explicitly shared profile until the pupil chooses a different one.
    for (const key of ["age", "bfs"])
      if (welcomeAccepted && address.searchParams.has(key) && Number(address.searchParams.get(key)) !== pick[key])
        address.searchParams.delete(key);
  }
  if (hash !== undefined) address.hash = hash;
  else if (push || (address.hash !== "#main" && (address.hash || stage !== "fall") && stageTarget(address.hash)?.panel.id !== stage))
    address.hash = stage;
  const state = { ...history.state, routeSession, calendarTarget:requestedDoor, calendarStage:requestedTarget, welcomeStep:null, gerecht: { ...pick, stage } };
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
  if (!route || welcomeShowing || !canOpenDoor(pick.dossier)) return;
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
function selectCase(index) { return openDoor(index); }
function restoreJourney() {
  ++opening;
  const hash = location.hash, previous = history.state?.gerecht;
  const route = stageTarget(hash);
  if (!welcomeAccepted || hash === "#willkommen") {
    if (!welcomeShowing) stopLessonActivity();
    captureDoorIntent();
    prepareWelcome(undefined, history.state?.welcomeStep || "age");
    return;
  }
  const trusted = history.state?.routeSession === routeSession && previous && route &&
    directory.has(previous.bfs) && validAge(previous.age) && canOpenDoor(previous.dossier);
  if (!trusted) {
    if (!welcomeShowing) stopLessonActivity();
    captureDoorIntent();
    showCalendar(true);
    return;
  }
  Object.assign(pick, {age:previous.age, bfs:previous.bfs});
  openDoor(previous.dossier, true, hash);
}
function setupNavigation() {
  captureDoorIntent();
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  if (welcomeAccepted && location.hash !== "#willkommen") showCalendar();
  else prepareWelcome();
  $("calendar-lab").onclick = () => { buildLibrary(); $("library").showModal(); };
  $("calendar-retry").onclick = async () => {
    await refreshCalendarPolicy();
    if (doorLoadError && canOpenDoor(requestedDoor)) openDoor(requestedDoor);
  };
  $("calendar-resume").onclick = () => openDoor(pick.dossier);
  $("calendar-profile").onclick = visitWelcome;
  $("welcome-previous").onclick = () => {
    if (history.state?.welcomeStep === "place") history.back();
    else { setWelcomePhase("age", true); saveWelcomeDraft(); }
  };
  document.addEventListener("visibilitychange", () => {
    if (calendarShowing && !document.hidden) renderCalendar();
  });
  $("welcome-form").addEventListener("input", event => {
    if (event.target.id === "welcome-place") welcomePlaceEdited = true;
    saveWelcomeDraft();
  });
  $("welcome-form").addEventListener("submit", startWelcome);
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
    if (link.hash === "#willkommen") { event.preventDefault(); visitWelcome(); return; }
    if (link.hash === "#main") { event.preventDefault(); if (!welcomeShowing && canOpenDoor(pick.dossier)) focusStage(); return; }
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
  $("end-library").onclick = () => $("library-open").click();
  $("end-next").onclick = () => selectCase(pick.dossier + 1, true);
  window.addEventListener("popstate", restoreJourney);
  window.addEventListener("hashchange", () => {
    if (welcomeShowing) return; // popstate already handled the pending destination.
    if (stageTarget(location.hash)?.panel.id !== currentStage() || !history.state?.gerecht)
      restoreJourney();
  });
  window.addEventListener("pageshow", event => {
    if (welcomeShowing) {
      if (event.persisted && !welcomeAccepted) {
        try {
          if (JSON.parse(sessionStorage.getItem(SESSION))?.welcomeAccepted) { location.reload(); return; }
        } catch {}
      }
      window.scrollTo({top: 0, behavior: "instant"});
      return;
    }
    const linked = stageTarget(location.hash);
    const openingStage = currentStage();
    requestAnimationFrame(() => {
      if (currentStage() !== openingStage) return;
      if (linked && linked.target !== linked.panel) focusStage(linked.target);
      else window.scrollTo({top: 0, behavior: "instant"});
    });
  });
}
