// Explicit links take precedence over this browser's saved language preference.
const editionBooks = JSON.parse(document.getElementById("curriculum").textContent);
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
const editionLanguage = [linkedLanguage, preferredLanguage, lessonLanguage, ...browserLanguages, "de"]
  .find(supportedLanguage);
try { sessionStorage.setItem("gerecht-session-language", editionLanguage); } catch {}
const editionTemplate = document.getElementById("edition-" + editionLanguage);
const editionBrand = editionTemplate.dataset.brand;
document.documentElement.lang = editionTags[editionLanguage];
document.title = editionTemplate.dataset.title;
document.body.prepend(editionTemplate.content.cloneNode(true));
const editionCorpus = { ...editionBooks.editions[editionLanguage], municipalities: editionBooks.municipalities };
function editionText(index, ...values) {
  return editionBooks.messages[editionLanguage][index].replace(/\{(\d+)\}/g, (_, n) => String(values[n]));
}
function switchEdition(event) {
  const lang = event.target.value;
  if (!Object.hasOwn(editionTags, lang)) return;
  try { localStorage.setItem("gerecht-language", lang); } catch {}
  const address = new URL(location.href);
  address.searchParams.set("lang", lang);
  if (welcomeShowing) saveWelcomeDraft();
  if (welcomeAccepted) {
    address.searchParams.set("dossier", pick.dossier);
    for (const key of ["age", "bfs"])
      if (address.searchParams.has(key) && Number(address.searchParams.get(key)) !== pick[key])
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
