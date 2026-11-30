for (const painting of document.querySelectorAll(".calendar-village")) {
  painting.setAttribute("aria-label", corpus.calendar_image_alt);
}
// The same numbered door can invite a different question at each reading level.
function doorTitle(d, age = pick.age) {
  const tier = age < 8 ? 0 : age < 10 ? 1 : age < 13 ? 2 : age < 16 ? 3 : age < 19 ? 4 : 5;
  const titles = d.door_titles || corpus.dossiers.find(item => item.slug === d.slug)?.door_titles;
  return titles?.[tier] || d.title;
}
function linkedDoor(hash) {
  const match = /^#tuer-([1-9]\d?)$/.exec(hash);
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
  else if (!welcomeShowing && !canOpenDoor(pick.dossier)) {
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

function captureDoorIntent() {
  const here = new URL(location.href);
  const raw = here.searchParams.get("dossier");
  const queryDoor = raw !== null && /^\d+$/.test(raw) && corpus.dossiers[Number(raw)] ? Number(raw) : null;
  const previous = history.state?.calendarTarget;
  requestedDoor = linkedDoor(here.hash) ?? queryDoor ?? (Number.isInteger(previous) && corpus.dossiers[previous] ? previous : null);
  if (requestedDoor === null && (stageTarget(here.hash) || (welcomeAccepted && note().visited))) requestedDoor = pick.dossier;
  requestedTarget = stageTarget(here.hash) ? here.hash : (history.state?.calendarTarget === requestedDoor && stageTarget(history.state?.calendarStage) ? history.state.calendarStage : "");
}
function requestCalendarDoor(index, target = "") {
  if (!Number.isInteger(index) || !corpus.dossiers[index]) return;
  requestedDoor = index;
  requestedTarget = stageTarget(target) ? target : "";
  if (!welcomeShowing) stopLessonActivity();
  if (!welcomeAccepted) { prepareWelcome(); return; }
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
function renderCalendar() {
  const previousFocus = document.activeElement;
  const statusKnown = !releaseHosted || Number.isFinite(statusReceivedAt);
  document.documentElement.dataset.audience = pick.age < 8 ? "together" : pick.age === 19 ? "adult" : "school";
  text("calendar-profile-value", directory.get(pick.bfs)[1] + " · " + ageCaption(pick.age));
  const today = release.today, count = releasedDoors();
  text("calendar-guide", policyPending ? uiText("Die offenen Türen werden geladen.")
    : policyError ? uiText("Die Verbindung zum Kalender ist unterbrochen. Versuch es noch einmal, um die offenen Türen zu sehen.")
    : count === 24 ? uiText("Alle 24 Türen sind offen und bleiben es. Wähle eine Frage, die dich neugierig macht.")
    : release.phase === "preview" ? uiText("Heute ist Vorschau. Die erste Tür öffnet am 1. Dezember um Mitternacht (Zürcher Zeit).")
    : count === 0 ? uiText("Die erste Tür öffnet am 1. Dezember. Bis zum 24. Dezember kommt jeden Tag eine dazu.")
    : uiText(`Offene Türen · ${count} von 24. Die nächste öffnet um Mitternacht (Zürcher Zeit).`));
  $("calendar-retry").hidden = !policyError && !doorLoadError;
  $("calendar-offline").hidden = releaseHosted;
  $("calendar-request").hidden = requestedDoor === null && !doorLoadError;
  if (doorLoadError) text("calendar-request", uiText("Der Fall konnte nicht geladen werden. Versuche, die Tür noch einmal zu öffnen."));
  else if (requestedDoor !== null) {
    const day = requestedDoor + 1, title = doorTitle(corpus.dossiers[requestedDoor]);
    const label = uiText(`Tür ${day} · ${title}`);
    if (canOpenDoor(requestedDoor)) {
      const link = document.createElement("a");
      link.href = "#tuer-" + day;
      link.textContent = uiText(`Vorgemerkt · ${label}`);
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
    }
    const number = document.createElement("span");
    number.className = "door-number";
    number.textContent = String(day).padStart(2, "0");
    const top = document.createElement("span"), picture = document.createElement("span");
    top.className = "door-top";
    picture.className = "door-picture";
    picture.setAttribute("aria-hidden", "true");
    artwork(picture, index);
    top.append(number, picture);
    const name = document.createElement("span");
    name.className = "door-name";
    const title = doorTitle(d);
    name.textContent = title;
    const labels = [uiText(`Tür ${day} · ${title}`)];
    door.append(top, name);
    const flags = [];
    if (!available && statusKnown) flags.push(uiText(`Öffnet am ${dateForDoor(day)}`));
    if (index === requestedDoor) { door.classList.add("is-requested"); flags.push(uiText("Vorgemerkt")); }
    if (day === today) { door.setAttribute("aria-current", "date"); flags.push(uiText("Heute")); }
    if (available && notes[index].visited) { door.classList.add("is-opened"); flags.push(uiText("Bereits geöffnet")); }
    if (flags.length) {
      const status = document.createElement("span");
      status.className = "door-status";
      status.textContent = flags.join(" · ");
      door.append(status);
      labels.push(...flags);
    }
    door.setAttribute("aria-label", labels.join(" · "));
    item.append(door);
    return item;
  });
  const focusedDay = document.activeElement?.dataset.door;
  $("calendar-doors").replaceChildren(...cards);
  if (focusedDay) $("calendar-doors").querySelector('[data-door="' + Number(focusedDay) + '"]')?.focus({preventScroll:true});
  $("calendar-resume").hidden = !welcomeAccepted || !note().visited || !canOpenDoor(pick.dossier);
  text("calendar-resume", uiText(`Weiter bei Tür ${pick.dossier + 1}`));
  if (["calendar-retry", "calendar-today", "calendar-resume"].includes(previousFocus?.id) && previousFocus.hidden) {
    ($("calendar-request").querySelector("a") || $("calendar-doors").querySelector("a") || $("calendar-title")).focus({preventScroll:true});
  }
}
function showCalendar(focus = false, push = false) {
  ++opening;
  setLandingView("calendar");
  writeLocation(push, "#kalender");
  renderCalendar();
  if (focus) {
    window.scrollTo({top:0, behavior:"instant"});
    $("calendar-title").focus({preventScroll:true});
  }
}
function visitCalendar() {
  if (!welcomeAccepted) { $("welcome-title").focus({preventScroll:true}); return; }
  if (!calendarShowing) {
    if (welcomeShowing) saveWelcomeDraft();
    else stopLessonActivity();
    showCalendar(true, true);
  } else showCalendar(true);
}
async function openDoor(index, back = false, target = "") {
  if (!Number.isInteger(index) || !corpus.dossiers[index]) return;
  const attempt = ++opening;
  await calendarReady;
  if (attempt !== opening) return;
  if (!canOpenDoor(index) || !welcomeAccepted) { requestCalendarDoor(index, target); return; }
  const fetched = await ensureCalendarCase(index);
  if (attempt !== opening) return;
  if (!fetched || !canOpenDoor(index)) { doorLoadError = !fetched; requestCalendarDoor(index, target); return; }
  const route = stageTarget(target || (requestedDoor === index ? requestedTarget : ""));
  closeJourneyDialogs();
  pick.dossier = index;
  if (route) note().stage = route.panel.id;
  requestedDoor = null;
  requestedTarget = "";
  doorLoadError = false;
  setLandingView("lesson");
  change(false);
  writeLocation(!back, route ? "#" + route.target.id : "#" + currentStage());
  focusStage(route?.target);
}
