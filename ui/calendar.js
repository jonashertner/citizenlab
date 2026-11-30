for (const painting of document.querySelectorAll(".calendar-village, .welcome-village")) {
  painting.setAttribute("aria-label", corpus.calendar_image_alt);
}
// The same numbered door can invite a different question at each reading level.
function doorTitle(d, age = pick.age) {
  const tier = age < 8 ? 0 : age < 10 ? 1 : age < 13 ? 2 : age < 16 ? 3 : age < 19 ? 4 : 5;
  const titles = d.door_titles || corpus.dossiers.find(item => item.slug === d.slug)?.door_titles;
  return titles?.[tier] || d.title;
}
function linkedDoor(hash) {
  const match = /^#tuer-([1-9]\d?)(?:\/(?:sichten|quellen))?$/.exec(hash);
  const index = match ? Number(match[1]) - 1 : -1;
  return corpus.dossiers[index] ? index : null;
}
const releaseHosted = editionBooks.hosted === true || (location.protocol !== "file:" && !localOrigin);
const releaseURL = "https://citizenlab-voice.jonashertner.workers.dev/api/calendar/status";
const adventStart = Date.UTC(2026, 10, 30, 23); // 1 December 2026, midnight in Zürich.
const dayMs = 86400000;
let release = {openDoors:0, today:0, phase:"before"};
let statusReceivedAt;
function calendarClockNow() {
  return releaseHosted && Number.isFinite(statusReceivedAt) ? release.now + performance.now() - statusReceivedAt : Date.now();
}
let policyPending = true, policyError = false, policyRefresh, calendarTimer;
let requestedDoor = null, requestedTarget = "", doorLoadError = false, opening = 0;
const routeSession = globalThis.crypto?.randomUUID?.() || String(Math.random());
function releasedDoors() { return release.openDoors; }
function canOpenDoor(index) {
  return Number.isInteger(index) && index >= 0 && index < releasedDoors() && Boolean(corpus.dossiers[index]);
}
function offlineCalendar(now) {
  const day = Math.floor((now - adventStart) / dayMs) + 1;
  const openDoors = Math.max(0, Math.min(24, day));
  const preview = day === 0;
  const phase = day < 0 ? "before" : preview ? "preview" : day < 24 ? "advent" : "complete";
  const nextUnlockAt = day < 0 ? adventStart - dayMs : day < 24 ? adventStart + openDoors * dayMs : null;
  return {openDoors, preview, phase, today:day >= 1 && day <= 24 ? day : 0, now, nextUnlockAt};
}
function validRelease(state) {
  if (!state || !Number.isInteger(state.openDoors) || state.openDoors < 0 || state.openDoors > 24 ||
      !Number.isInteger(state.today) || state.today < 0 || state.today > state.openDoors ||
      typeof state.preview !== "boolean" || !Number.isSafeInteger(state.now)) return false;
  const {openDoors, phase, nextUnlockAt} = state;
  if (openDoors === 24) return phase === "complete" && !state.preview && nextUnlockAt === null;
  if (!Number.isSafeInteger(nextUnlockAt) || nextUnlockAt <= state.now) return false;
  if (openDoors === 0) return phase === (state.preview ? "preview" : "before");
  return phase === "advent" && !state.preview && state.today === openDoors;
}
function updateReleaseViews() {
  if (calendarShowing) renderCalendar();
  else if ((doorShowing && !canOpenDoor(pick.dossier)) || (!welcomeShowing && !canUseLabCase(pick.dossier))) {
    requestCalendarDoor(pick.dossier);
  }
  else if (!welcomeShowing && active) renderNavigation(active.dossier, String(pick.dossier + 1).padStart(2, "0"));
  buildLibrary();
  showWorksheetPack();
}
function refreshCalendarPolicy() {
  if (policyRefresh) return policyRefresh;
  clearTimeout(calendarTimer);
  policyRefresh = (async () => {
    let timeout;
    try {
      let state;
      if (releaseHosted) {
        const abort = new AbortController();
        timeout = setTimeout(() => abort.abort(), 7000);
        const reply = await fetch(releaseURL, {signal:abort.signal, cache:"no-store", credentials:"omit", referrerPolicy:"no-referrer", redirect:"error"});
        if (!reply.ok) throw Error();
        state = await reply.json();
        if (!validRelease(state)) throw Error();
      } else state = offlineCalendar(Date.now());
      release = state;
      statusReceivedAt = performance.now();
      policyError = false;
    } catch {
      // Never use the device clock to increase the verified public release count.
      policyError = true;
    } finally {
      clearTimeout(timeout);
      policyPending = false;
    }
    updateReleaseViews();
    const boundary = release.nextUnlockAt ?? (release.today === 24 ? adventStart + 24 * dayMs : null);
    if (policyError || boundary !== null)
      calendarTimer = setTimeout(refreshCalendarPolicy, policyError ? 30000 : Math.max(250, Math.min(2147480000, boundary - release.now + 40)));
  })().finally(() => { policyRefresh = null; });
  return policyRefresh;
}
const calendarReady = Promise.resolve().then(refreshCalendarPolicy);
window.addEventListener("pageshow", event => { if (event.persisted) refreshCalendarPolicy(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshCalendarPolicy(); });
window.addEventListener("online", refreshCalendarPolicy);

let pendingLabRoute = null;
function captureDoorIntent() {
  const here = new URL(location.href);
  const raw = here.searchParams.get("dossier");
  const queryDoor = raw !== null && /^\d+$/.test(raw) && corpus.dossiers[Number(raw)] ? Number(raw) : null;
  const previous = history.state?.calendarTarget;
  requestedDoor = linkedDoor(here.hash) ?? queryDoor ?? (Number.isInteger(previous) && corpus.dossiers[previous] ? previous : null);
  if (requestedDoor === null && stageTarget(here.hash)) requestedDoor = pick.dossier;
  requestedTarget = stageTarget(here.hash) ? here.hash : (history.state?.calendarTarget === requestedDoor && stageTarget(history.state?.calendarStage) ? history.state.calendarStage : "");
  if (requestedDoor !== null && requestedTarget)
    pendingLabRoute = {index:requestedDoor, hash:requestedTarget};
  else if (history.state?.pendingLabRoute && stageTarget(history.state.pendingLabRoute.hash) &&
      corpus.dossiers[history.state.pendingLabRoute.index])
    pendingLabRoute = history.state.pendingLabRoute;
}
function requestCalendarDoor(index, target = "") {
  if (!Number.isInteger(index) || !corpus.dossiers[index]) return;
  requestedDoor = index;
  requestedTarget = stageTarget(target) ? target : "";
  if (!welcomeShowing) stopLessonActivity();
  showCalendar(true);
}
function dateForDoor(day) {
  const date = new Date(adventStart + ((day - 1) * dayMs) + dayMs / 2);
  if (editionLanguage === "rm") return day + " da december";
  const locale = editionLanguage === "en" ? "en-GB" : uiLocale;
  const formatted = new Intl.DateTimeFormat(locale, {timeZone:"Europe/Zurich", day:"numeric", month:"long"}).format(date);
  return (day === 1 && editionLanguage === "fr" ? formatted.replace(/^1\b/, "1er")
    : day === 1 && editionLanguage === "it" ? formatted.replace(/^1\b/, "1°") : formatted).replace(/ /g, " ");
}
const questionControl = $("calendar-questions"), calendarDoors = $("calendar-doors");
const phoneCalendar = matchMedia("(max-width: 599px), (pointer: coarse) and (max-width: 767px), (pointer: coarse) and (max-width: 1023px) and (max-height: 540px)");
let questionListRequested = false;
function inspectDoor(door) {
  calendarDoors.querySelector(".is-inspected")?.classList.remove("is-inspected");
  $("calendar-preview").hidden = !door;
  if (!door) return;
  door.classList.add("is-inspected");
  const day = Number(door.dataset.door);
  const state = door.querySelector(".door-status")?.textContent || (door.hasAttribute("href") ? uiText("Offen") : "");
  text("calendar-preview-meta", [uiText(`Tür ${day} von 24`), state].filter(Boolean).join(" · "));
  text("calendar-preview-title", door.querySelector(".door-name").textContent);
}
function applyCalendarLayout() {
  const allVisible = questionListRequested && !phoneCalendar.matches;
  $("calendar").toggleAttribute("data-phone", phoneCalendar.matches);
  $("calendar").classList.toggle("show-questions", allVisible);
  questionControl.setAttribute("aria-pressed", String(allVisible));
  inspectDoor(null);
}
applyCalendarLayout();
phoneCalendar.addEventListener("change", applyCalendarLayout);
questionControl.addEventListener("click", () => {
  questionListRequested = !questionListRequested;
  applyCalendarLayout();
});
calendarDoors.addEventListener("pointerover", event => {
  if (event.pointerType === "touch") return;
  const target = event.target.closest("[data-door]");
  if (target && !target.contains(event.relatedTarget)) inspectDoor(target);
});
calendarDoors.addEventListener("pointerleave", () => {
  if (!$("calendar-preview").hidden)
    inspectDoor(calendarDoors.contains(document.activeElement) ? document.activeElement.closest("[data-door]") : null);
});
calendarDoors.addEventListener("focusin", event => inspectDoor(event.target.closest("[data-door]")));
calendarDoors.addEventListener("focusout", event => {
  if (!calendarDoors.contains(event.relatedTarget)) inspectDoor(null);
});
$("calendar").addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("calendar-preview").hidden) {
    event.preventDefault();
    inspectDoor(null);
  }
});
calendarDoors.addEventListener("click", event => {
  const locked = event.target.closest("[data-door][aria-disabled=true]");
  if (locked) {
    locked.focus({preventScroll:true});
    inspectDoor(locked);
  }
});

function doorSignal(kind) {
  const paths = {
    locked: "M6 10V7a4 4 0 0 1 8 0v3 M4 10h12v8H4z",
    complete: "m3 10 4.5 4.5L17 5",
    viewed: "M1.5 10s3-5.5 8.5-5.5 8.5 5.5 8.5 5.5-3 5.5-8.5 5.5S1.5 10 1.5 10z M12 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
    today: "m10 2.1 2.4 4.85 5.35.78-3.88 3.78.92 5.34L10 14.33l-4.79 2.52.92-5.34-3.88-3.78 5.35-.78z"
  };
  const ns = "http://www.w3.org/2000/svg";
  const mark = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  mark.setAttribute("viewBox", "0 0 20 20");
  mark.setAttribute("aria-hidden", "true");
  path.setAttribute("d", paths[kind]);
  mark.append(path);
  return mark;
}

function renderCalendar() {
  const previousFocus = document.activeElement;
  const statusKnown = !releaseHosted || Number.isFinite(statusReceivedAt);
  const today = release.today, count = releasedDoors();
  $("calendar-guide").classList.toggle("preview-status", !policyPending && !policyError && release.phase === "preview");
  text("calendar-guide", policyPending ? uiText("Der Kalender lädt.")
    : policyError ? uiText("Der Kalender konnte die offenen Türen nicht laden.")
    : count === 24 ? uiText("Alle 24 Türen bleiben offen. Wähle eine Tür.")
    : release.phase === "preview" ? uiText("Die erste Tür öffnet am 1. Dezember um Mitternacht (Schweizer Zeit).")
    : count === 0 ? uiText("Vom 1. bis zum 24. Dezember öffnet jeden Tag eine Tür.")
    : count === 1 ? uiText("Eine Tür ist offen. Die nächste öffnet um Mitternacht (Schweizer Zeit).")
    : uiText(`${count} von 24 Türen sind offen. Die nächste öffnet um Mitternacht (Schweizer Zeit).`));
  $("calendar-retry").hidden = !policyError && !doorLoadError;
  $("calendar-request").hidden = requestedDoor === null && !doorLoadError;
  if (doorLoadError) text("calendar-request", uiText("Der Fall konnte nicht geladen werden. Versuche, die Tür noch einmal zu öffnen."));
  else if (requestedDoor !== null) {
    const day = requestedDoor + 1, title = corpus.dossiers[requestedDoor].door_question;
    const label = uiText(`Tür ${day} · ${title}`);
    if (canOpenDoor(requestedDoor)) {
      const link = document.createElement("a");
      link.href = "#tuer-" + day;
      link.textContent = uiText(`Tür ${day} öffnen · ${title}`);
      $("calendar-request").replaceChildren(link);
    } else text("calendar-request", statusKnown ? uiText(`${label} · Öffnet am ${dateForDoor(day)}.`) : label);
  }
  $("calendar-today").hidden = !today;
  if (today) {
    $("calendar-today").href = "#tuer-" + today;
    text("calendar-today", uiText(`Heute · Tür ${today}`));
  }
  const cards = corpus.dossiers.map((d, index) => {
    const day = index + 1, available = canOpenDoor(index);
    const item = document.createElement("li");
    const door = document.createElement(available ? "a" : "span");
    door.className = "calendar-door";
    door.dataset.door = day;
    if (available) door.href = "#tuer-" + day;
    else {
      door.classList.add("is-locked");
      door.setAttribute("role", "link");
      door.setAttribute("aria-disabled", "true");
      door.tabIndex = 0;
    }
    const number = document.createElement("span");
    number.className = "door-number";
    number.textContent = String(day).padStart(2, "0");
    const top = document.createElement("span"), picture = document.createElement("span");
    top.className = "door-top";
    picture.className = "door-picture";
    picture.setAttribute("aria-hidden", "true");
    artwork(picture, index);
    top.append(picture, number);
    const signals = document.createElement("span");
    signals.className = "door-signals";
    if (!available) signals.append(doorSignal("locked"));
    if (today === day) signals.append(doorSignal("today"));
    if (available && notes[index].completed) signals.append(doorSignal("complete"));
    else if (available && notes[index].visited) signals.append(doorSignal("viewed"));
    if (signals.childElementCount) top.append(signals);
    const name = document.createElement("span");
    name.className = "door-name";
    const title = d.door_question;
    name.textContent = title;
    const labels = [available ? uiText(`Tür ${day} öffnen · ${title}`) : uiText(`Tür ${day} · ${title}`)];
    const caption = document.createElement("span");
    caption.className = "door-caption";
    caption.append(name);
    door.append(top, caption);
    const flags = [];
    if (!available && statusKnown) flags.push(uiText(`Öffnet am ${dateForDoor(day)}`));
    if (index === requestedDoor) door.classList.add("is-requested");
    if (day === today) { door.setAttribute("aria-current", "date"); flags.push(uiText("Heute")); }
    if (available && notes[index].completed) {
      door.classList.add("is-opened", "is-complete");
      flags.push(uiText("Tür abgeschlossen."));
    } else if (available && notes[index].visited) {
      door.classList.add("is-opened");
      flags.push(uiText("Schon besucht"));
    }
    if (!flags.length && available && count < 24) flags.push(uiText("Offen"));
    if (flags.length) {
      const status = document.createElement("span");
      status.className = "door-status";
      status.textContent = flags.join(" · ");
      caption.append(status);
      labels.push(...flags);
    }
    door.setAttribute("aria-label", labels.join(" · "));
    item.append(door);
    return item;
  });
  const focusedDay = document.activeElement?.dataset.door;
  const inspectedDay = calendarDoors.querySelector(".is-inspected")?.dataset.door;
  calendarDoors.replaceChildren(...cards);
  if (inspectedDay) inspectDoor(calendarDoors.querySelector('[data-door="' + Number(inspectedDay) + '"]'));
  if (focusedDay) $("calendar-doors").querySelector('[data-door="' + Number(focusedDay) + '"]')?.focus({preventScroll:true});
  $("calendar-resume").hidden = !notes[lastDoor].visited || notes[lastDoor].completed ||
    lastDoor + 1 === today || !canOpenDoor(lastDoor);
  text("calendar-resume", uiText(`Weiter bei Tür ${lastDoor + 1}`));
  if (["calendar-retry", "calendar-today", "calendar-resume"].includes(previousFocus?.id) && previousFocus.hidden) {
    ($("calendar-request").querySelector("a") || $("calendar-doors").querySelector("a") || $("calendar-title")).focus({preventScroll:true});
  }
}
function showCalendar(focus = false, push = false) {
  ++opening;
  if (!calendarShowing) inspectDoor(null);
  setLandingView("calendar");
  writeLocation(push, "#kalender");
  renderCalendar();
  if (focus) {
    window.scrollTo({top:0, behavior:"instant"});
    $("calendar-title").focus({preventScroll:true});
  }
}
function visitCalendar() {
  const returnDay = doorShowing ? pick.dossier + 1 : null;
  stopLessonActivity();
  requestedDoor = null;
  requestedTarget = "";
  showCalendar(returnDay === null, !calendarShowing);
  if (returnDay !== null) {
    const door = calendarDoors.querySelector('[data-door="' + returnDay + '"]');
    door.focus({preventScroll:true});
    door.scrollIntoView({block:"nearest"});
  }
}
