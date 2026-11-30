const coreStages = ["fall", "regel", "wechsel", "coach", "quellen", "abschluss"];
const stagePanels = new Map([...document.querySelectorAll("main > [data-stage]")].map(panel => [panel.id, panel]));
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
function renderJourney() {
  const stage = currentStage();
  const optional = stage === "werkstatt";
  const index = coreStages.indexOf(stage);
  const cover = stage === "fall";
  const final = stage === "abschluss";
  for (const [id, panel] of stagePanels) panel.hidden = id !== stage;
  $("cover-context").hidden = !cover;
  $("case-end").hidden = !final;
  $("journey-progress").hidden = optional;
  $("journey-progress").value = optional ? 5 : index + 1;
  text("journey-count", optional ? uiText("Zusatz · Regelwerkstatt") : uiText(`Schritt ${index + 1} von ${coreStages.length}`));
  const back = optional ? "quellen" : coreStages[index - 1];
  const next = optional ? "abschluss" : coreStages[index + 1];
  $("journey-back").hidden = !back;
  $("journey-next").hidden = !next;
  if (back) $("journey-back").href = "#" + back;
  if (next) {
    $("journey-next").href = "#" + next;
    text("journey-next-label", stageActions[next]);
  }
  $("journey-extra").hidden = stage !== "quellen";
  const mount = cover ? $("cover-actions") : $("stage-actions");
  if ($("journey-controls").parentElement !== mount) mount.append($("journey-controls"));
  for (const link of document.querySelectorAll(".chapter-menu a")) {
    if (link.hash === "#" + stage) link.setAttribute("aria-current", "step");
    else link.removeAttribute("aria-current");
  }
  if (final) {
    const n = note(), reason = n.argument.trim();
    $("finish-recap").hidden = !n.touched && !reason;
    $("finish-choice-row").hidden = !n.touched;
    $("finish-reason-row").hidden = !reason;
    $("finish-edit-reason").hidden = !reason;
    text("finish-edit-rule", n.touched ? uiText("Regel überdenken") : uiText("Meinen Vorschlag wählen"));
    text("finish-title", n.touched ? uiText("Bleibst du bei deiner Regel?") : uiText("Entscheid und Arbeitsblatt"));
    text("finish-choice-label", proposalQuestion(active.dossier));
    text("finish-choice", n.touched ? (n.first !== null && n.first !== n.value
      ? uiText(`Zuerst wählte ich «${unit(n.first)}». Jetzt wähle ich «${unit(n.value)}».`) : unit(n.value)) : "");
    text("finish-reason", reason);
  }
}
function renderNavigation(dossier, folio) {
  text("nav-case", uiText(`Dossier ${folio} · ${dossier.short}`));
  const next = corpus.dossiers[pick.dossier + 1];
  $("end-next").hidden = !next;
  text("end-next-name", next?.short ?? "");
  document.title = uiText(`${dossier.short} | GERECHT? Schweizer Demokratielabor`);
  renderJourney();
}
function writeLocation(push = false, hash) {
  const address = new URL(location.href);
  const stage = currentStage();
  if (location.protocol !== "file:") {
    address.searchParams.set("dossier", pick.dossier);
    if (editionLanguage !== "de") address.searchParams.set("lang", editionLanguage);
    // Retain an explicitly shared profile until the pupil chooses a different one.
    for (const key of ["age", "bfs"])
      if (address.searchParams.has(key) && Number(address.searchParams.get(key)) !== pick[key])
        address.searchParams.delete(key);
  }
  if (hash !== undefined) address.hash = hash;
  else if (push || (address.hash !== "#main" && (address.hash || stage !== "fall") && stageTarget(address.hash)?.panel.id !== stage))
    address.hash = stage;
  const state = { ...history.state, gerecht: { ...pick, stage } };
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
    target = panel.querySelector("h1, h2");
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
  if (!route) return;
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
function selectCase(index, focus = false) {
  if (!Number.isInteger(index) || !corpus.dossiers[index]) return;
  if (index !== pick.dossier) {
    pick.dossier = index;
    change("push");
  }
  if (focus) focusStage();
}
function restoreJourney() {
  const previous = history.state?.gerecht, params = new URL(location.href).searchParams;
  const read = key => previous?.[key] ?? (params.has(key) ? Number(params.get(key)) : pick[key]);
  const bfs = read("bfs"), age = read("age"), dossier = read("dossier");
  if (!directory.has(bfs) || !Number.isInteger(age) || age < 8 || age > 18 || !Number.isInteger(dossier) || !corpus.dossiers[dossier]) return;
  const changed = dossier !== pick.dossier || bfs !== pick.bfs || age !== pick.age;
  const route = stageTarget(location.hash);
  const stage = route?.panel.id || (stagePanels.has(previous?.stage) ? previous.stage : notes[dossier].stage);
  closeJourneyDialogs();
  stopDictation();
  window.speechSynthesis?.cancel();
  Object.assign(pick, {bfs, age, dossier});
  note().stage = stagePanels.has(stage) ? stage : "fall";
  if (changed) change(false);
  else { renderJourney(); save(); }
  writeLocation(false);
  focusStage(route?.target);
  const restoredURL = location.href;
  requestAnimationFrame(() => {
    if (location.href === restoredURL && currentStage() === stage && document.activeElement === document.body)
      focusStage(route?.target);
  });
}
function setupNavigation() {
  const route = stageTarget(location.hash);
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  if (route) note().stage = route.panel.id;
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
    if (link.hash === "#main") { event.preventDefault(); focusStage(); return; }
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
    if (stageTarget(location.hash)?.panel.id !== currentStage() || !history.state?.gerecht)
      restoreJourney();
  });
  window.addEventListener("pageshow", () => {
    const linked = stageTarget(location.hash);
    const openingStage = currentStage();
    requestAnimationFrame(() => {
      if (currentStage() !== openingStage) return;
      if (linked && linked.target !== linked.panel) focusStage(linked.target);
      else window.scrollTo({top: 0, behavior: "instant"});
    });
  });
}
