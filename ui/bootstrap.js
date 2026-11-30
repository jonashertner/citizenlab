// Explicit links take precedence over this browser's saved language preference.
const editionBooks = typeof publishedCalendarData === "undefined"
  ? JSON.parse(document.getElementById("curriculum").textContent)
  : publishedCalendarData;
const pageLanguage = document.documentElement.dataset.calendarLanguage;
const editionTags = { de: "de-CH", fr: "fr-CH", it: "it-CH", rm: "rm-CH", en: "en" };
const linkedLanguage = new URL(location.href).searchParams.get("lang");
let preferredLanguage;
let lessonLanguage;
try {
  preferredLanguage = localStorage.getItem("gerecht-language");
  lessonLanguage = sessionStorage.getItem("gerecht-session-language");
  if (!lessonLanguage && sessionStorage.getItem("gerecht-labor-4")) lessonLanguage = "de";
} catch {
  // An explicit link and the browser language still work with storage disabled.
}
const browserLanguages = (navigator.languages?.length ? navigator.languages : [navigator.language])
  .map(tag => (tag || "").toLowerCase().split("-")[0])
  .map(lang => lang === "gsw" ? "de" : lang);
const supportedLanguage = lang => Object.hasOwn(editionTags, lang);
const editionLanguage = [pageLanguage, linkedLanguage, preferredLanguage, lessonLanguage, ...browserLanguages, "de"]
  .find(supportedLanguage);
try { sessionStorage.setItem("gerecht-session-language", editionLanguage); } catch {}
const editionTemplate = document.getElementById("edition-" + editionLanguage);
const editionBrand = editionTemplate.dataset.brand;
document.documentElement.lang = editionTags[editionLanguage];
document.title = editionTemplate.dataset.title;
document.body.prepend(editionTemplate.content.cloneNode(true));
const calendarDiscovery = document.getElementById("calendar-discovery");
if (calendarDiscovery) {
  const details = calendarDiscovery.querySelector("details");
  details.open = false;
  calendarDiscovery.setAttribute("role","region");
  calendarDiscovery.removeAttribute("aria-labelledby");
  calendarDiscovery.setAttribute("aria-label",details.querySelector("summary").textContent);
  document.querySelector(".site-credit")?.before(calendarDiscovery);
}
const editionCorpus = { ...editionBooks.editions[editionLanguage], municipalities: editionBooks.municipalities };
const pendingCases = new Map();
const loadedCases = new Set();
async function loadEditionCase(section, index) {
  const item = editionCorpus.dossiers[index];
  if (!item) return false;
  const classroom = section === "lab";
  const ready = record => classroom ? Array.isArray(record.stories) && Boolean(record.workshop)
    : typeof record.quick_opening === "string" && Boolean(record.quick_opening) && Boolean(record.door_question) &&
      Array.isArray(record.door_voices) && record.door_voices.length === 3 && Boolean(record.door_law) && Array.isArray(record.door_sources);
  if (!editionBooks.hosted) return ready(item);
  const key = section + "/" + index;
  if (loadedCases.has(key)) return true;
  if (pendingCases.has(key)) return pendingCases.get(key);
  const pending = (async () => {
    try {
      const url = "https://citizenlab-voice.jonashertner.workers.dev/api/" + section + "/cases/" + (index + 1) + "?lang=" + editionLanguage;
      const response = await fetch(url, {cache:"no-store", credentials:"omit", redirect:"error", referrerPolicy:"no-referrer", signal:AbortSignal.timeout(12000)});
      if (!response.ok) return false;
      const record = await response.json();
      if (record.slug !== item.slug || !ready(record)) return false;
      Object.assign(item, record);
      if (classroom) notes[index].ownTest = restoreOwnTest(item.workshop, notes[index].ownTest);
      loadedCases.add(key);
      return true;
    } catch { return false; }
  })();
  pendingCases.set(key, pending);
  try { return await pending; }
  finally { pendingCases.delete(key); }
}
function ensureLabCase(index) { return loadEditionCase("lab", index); }
function ensureCalendarCase(index) { return loadEditionCase("calendar", index); }
function editionText(index, ...values) {
  return editionBooks.messages[editionLanguage][index].replace(/\{(\d+)\}/g, (_, n) => String(values[n]));
}
function switchEdition(event) {
  const lang = event.target.value;
  if (!Object.hasOwn(editionTags, lang)) return;
  try { localStorage.setItem("gerecht-language", lang); } catch {}
  const address = new URL(location.href);
  if (editionBooks.hosted) {
    address.pathname = "/" + lang + "/";
    address.searchParams.delete("lang");
  } else address.searchParams.set("lang", lang);
  if (calendarShowing) {
    address.hash = requestedTarget || "#kalender";
    if (requestedDoor !== null) address.searchParams.set("dossier", requestedDoor);
    else address.searchParams.delete("dossier");
  }
  if (!calendarShowing) {
    address.searchParams.set("dossier", pick.dossier);
    for (const key of ["age", "bfs"])
      if (address.searchParams.has(key) && (Number(address.searchParams.get(key)) !== pick[key] || (key === "bfs" && !placeChosen)))
        address.searchParams.delete(key);
  }
  if (!welcomeShowing && event.target.id === "menu-language") {
    const chapter = document.querySelector(".chapter-menu a[aria-current]");
    if (chapter) address.hash = chapter.hash;
  }
  save();
  location.assign(address.href);
}
for (const control of document.querySelectorAll("[data-edition-picker]"))
  control.addEventListener("change", switchEdition);
