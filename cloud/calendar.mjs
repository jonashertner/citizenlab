import books from "./calendar-cases.json" with {type:"json"};
import { calendarStatus } from "./calendar-clock.mjs";

// Catalogue metadata is shared. The door narrative and its editorial source selection
// are released by date, while the public classroom API serves all in-depth topics.
const sharedFields = ["slug", "short", "category", "title", "door_titles", "image_alt", "caption", "look_closer", "landscape_art"];
const calendarFields = [...sharedFields, "door_question", "quick_opening", "door_voices", "door_detail", "door_law", "door_ruling", "door_sources", "door_source_trail", "door_explore", "door_discussion", "door_reflect", "door_young"];
const classroomFields = [...sharedFields,
  "stories", "read_aloud", "adult_angle", "early_choices", "roles", "prompts", "thought", "workshop", "research",
  "slider_label", "slider_min", "slider_max", "slider_default", "step", "unit", "format", "options",
  "sources", "public_ref", "law_refs", "law_simple", "docket", "norm_primary", "norm_second", "feynman",
  "public_title", "public_text", "parl_title", "parl_pro", "parl_con", "politics", "politics_label", "law_type",
  "public_label", "argument_fact", "lit", "ocl_url", "olc_url", "court_value", "erwaegung", "temporal_status",
  "display_title", "keywords", "edge_questions", "export_slug",
];
function caseFields(record, fields) {
  return Object.fromEntries(fields.filter(field => Object.hasOwn(record, field)).map(field => [field, record[field]]));
}

const packMessages = {
  de: ["Der Klassensatz enthält alle 24 Türen und öffnet sich am 24. Dezember 2026.", "Zum Kalender"],
  fr: ["Ce dossier contient les 24 fiches et sera disponible le 24 décembre 2026.", "Retour au calendrier"],
  it: ["La raccolta contiene tutte le 24 schede e si apre il 24 dicembre 2026.", "Torna al calendario"],
  rm: ["La collecziun cuntegna tut ils 24 fegls e s’avra ils 24 da december 2026.", "Enavos al chalender"],
  en: ["This pack contains all 24 worksheets. It opens on 24 December 2026.", "Back to the calendar"]
};
export function calendarRequest(request, now = Date.now()) {
  const url = new URL(request.url);
  const h = {
    "Cache-Control":"no-store", "Content-Type":"application/json; charset=utf-8",
    "Strict-Transport-Security":"max-age=31536000", "Referrer-Policy":"no-referrer",
    "X-Content-Type-Options":"nosniff", "Access-Control-Allow-Origin":"*"
  };
  const reply = (body, status = 200) => request.method === "HEAD"
    ? new Response(null, {status, headers:h}) : Response.json(body, {status, headers:h});
  if (url.protocol !== "https:") return reply({error:"https"},400);
  if (request.method !== "GET" && request.method !== "HEAD") return reply({error:"method"},405);
  const state = calendarStatus(now);
  if (url.pathname === "/api/calendar/status") return reply(state);
  const pdf = /^\/api\/calendar\/worksheets\/(arbeitsblaetter(?:-(?:fr|it|rm|en))?(?:-(?:4-7|8-9|13-15|16-18|adult))?\.pdf)$/.exec(url.pathname);
  if (pdf) {
    if (state.openDoors < 24) {
      if ((request.headers.get("Accept") || "").includes("text/html")) {
        const locale = /arbeitsblaetter-(fr|it|rm|en)(?:-|\.)/.exec(pdf[1])?.[1] || "de";
        const [notice,back] = packMessages[locale];
        const page = `<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Citizenlab</title><main><h1>Citizenlab</h1><p>${notice}</p><p><a href="https://citizenlab.ch/?lang=${locale}#kalender">${back}</a></p></main></html>`;
        return new Response(page,{status:423,headers:{...h,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; base-uri 'none'; frame-ancestors 'none'"}});
      }
      return reply({error:"pack_locked", opensAt:"2026-12-24T00:00:00+01:00"},423);
    }
    // The immutable release contains the reviewed PDFs. Resolve only the fixed, allowlisted file.
    return new Response(null,{status:302,headers:{...h,Location:"https://raw.githubusercontent.com/jonashertner/citizenlab/v2.2.1/public/"+pdf[1]}});
  }
  const found = /^\/api\/(calendar|lab)\/cases\/([1-9]|1\d|2[0-4])$/.exec(url.pathname);
  if (!found) return reply({error:"not_found"},404);
  const calendar = found[1] === "calendar", day = Number(found[2]);
  if (calendar && day > state.openDoors) return reply({error:"door_locked",day},423);
  const lang = url.searchParams.get("lang") || "de";
  if (!Object.hasOwn(books,lang)) return reply({error:"language"},400);
  return reply(caseFields(books[lang][day-1], calendar ? calendarFields : classroomFields));
}
