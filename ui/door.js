const shortDoorPanels = ["door-opening", "door-perspectives", "door-grounding"];
const shortDoorHeadings = ["door-visit-title", "door-voices-title", "door-law-title"];
let shortDoorIndex = -1, shortDoorStep = -1;
function publicDoorSource(source) {
  if (!source || typeof source.label !== "string" || !source.label.trim()) return false;
  try { return new URL(source.url).protocol === "https:"; } catch { return false; }
}

function applyDoorAge(index = shortDoorIndex) {
  const d = corpus.dossiers[index];
  if (!d) return;
  const young = pick.age <= 7, adult = pick.age === 19;
  $("door-young-hint").hidden = !young;
  const youngBox = $("door-young");
  if (!youngBox.hidden) {
    youngBox.open = young;
    youngBox.classList.toggle("is-active-age", young);
  }
  const hasAdult = adult && Boolean(d.adult_angle);
  $("door-adult-angle").hidden = !hasAdult;
  text("door-adult-text", hasAdult ? d.adult_angle : "");
  const trail = d.door_explore;
  if (!$("door-explore").hidden && trail) {
    text("door-explore-action", pick.age <= 12 ? trail.action : (trail.task || trail.action));
  }
  text(
    "door-unlocked-copy",
    young
      ? uiText("Hört die Geschichte gemeinsam, wählt zwischen zwei Ideen und druckt ein Vorlese-Arbeitsblatt.")
      : adult
        ? uiText("Teste eigene Regeln, prüfe Originalquellen, debattiere im KI-Coach und drucke das Dossier.")
        : uiText("Probiere eigene Regeln aus, tausche Rollen, prüfe Originalquellen und drucke ein Arbeitsblatt zu dieser Frage."),
  );
}

function renderDoorVisit(index, step, focus = false) {
  const d = corpus.dossiers[index];
  if (!d || !Number.isInteger(step) || step < 0 || step > 2) return;
  const changed = index !== shortDoorIndex;
  shortDoorIndex = index;
  shortDoorStep = step;

  if (changed) {
    text("door-visit-title", d.door_question || d.title);
    text("door-story", d.quick_opening || "");
    text("door-day", uiText(`Tür ${index + 1} von 24`));
    text("door-subject", d.short);
    artwork($("door-image"), index);
    $("door-image").setAttribute("aria-label", d.image_alt);
    text("door-image-caption", d.caption || "");
    $("door-image-caption").hidden = !d.caption;
    artwork($("door-voices-art"), index);
    artwork($("door-flap-art"), index);
    const voices = d.door_voices || [];
    $("door-voices").replaceChildren(...voices.map(speaker => {
      const card = document.createElement("li");
      card.append(makeElement("h2", speaker.name), makeElement("p", speaker.line));
      return card;
    }));
    text("door-discussion", d.door_discussion || uiText("Wähle eine Person. Was möchtest du sie fragen?"));
    text("door-law", d.door_law || d.law_simple || "");
    const ruling = publicDoorSource(d.door_ruling) ? d.door_ruling : null;
    $("door-ruling").hidden = !ruling;
    text("door-ruling-summary", ruling?.summary || "");
    $("door-ruling-summary").hidden = !ruling?.summary;
    const sources = d.door_sources || (d.law_refs || []).map(i => d.sources[i]);
    const reading = d.door_source_trail;
    const selected = reading?.source === "ruling" ? ruling : sources[reading?.source];
    const hasReading = Boolean(reading?.detail && reading?.question && publicDoorSource(selected));
    $("door-source-trail").hidden = !hasReading;
    $("door-trail-link").replaceChildren(...(hasReading ? [link(selected)] : []));
    text("door-trail-detail", hasReading ? reading.detail : "");
    text("door-trail-question", hasReading ? reading.question : "");
    const ruledLink = ruling && !(hasReading && selected.url === ruling.url);
    $("door-ruling-link").replaceChildren(...(ruledLink ? [link(ruling)] : []));
    const seen = new Set([ruling?.url, hasReading && selected.url]);
    const originals = sources.filter(source => {
      if (!publicDoorSource(source) || seen.has(source.url)) return false;
      seen.add(source.url);
      return true;
    });
    $("door-source-list").replaceChildren(...sourceLinks(originals));
    const trail = d.door_explore;
    const canExplore = publicDoorSource(trail) && publicDoorSource(trail.collection);
    $("door-explore").hidden = !canExplore;
    $("door-explore").open = false;
    if (canExplore) {
      text("door-explore-title", trail.label);
      text("door-explore-action", trail.action);
      $("door-explore-link").replaceChildren(...(seen.has(trail.url) ? [] : [link({label:trail.publisher, url:trail.url})]));
      $("door-directory-link").replaceChildren(link(trail.collection));
    }
    $("door-sources").hidden = !hasReading && !originals.length;
    $("door-sources").open = false;
    text("door-observation", d.door_detail || "");
    $("door-flap").hidden = !d.door_detail;
    $("door-flap").open = false;
    text("door-flap-title", d.door_reflect ? uiText("Ein neues Detail aufdecken") : uiText("Schau genau"));
    text("door-reflection", d.door_reflect || "");
    $("door-reflection").hidden = !d.door_reflect;
    $("door-young").hidden = !d.door_young;
    $("door-young").open = false;
    text("door-young-text", d.door_young || "");
  }

  shortDoorPanels.forEach((id, i) => { $(id).hidden = i !== step; });
  $("door-visit").setAttribute("aria-labelledby", shortDoorHeadings[step]);
  text("door-step-caption", uiText(`Schritt ${step + 1} von ${3}`));
  $("door-step-progress").value = step + 1;
  $("door-prev").hidden = step === 0;
  const final = step === 2, done = notes[index].completed;
  const next = $("door-next");
  const nextHome = step === 0 ? $("door-opening-action") : $("door-forward");
  if (next.parentElement !== nextHome) nextHome.insertBefore(next, step === 0 ? null : $("door-complete"));
  $("door-actions").hidden = step === 0;
  next.hidden = final;
  const grounding = d.door_reflect ? uiText("Ein neues Detail") : uiText("Was gilt?");
  text("door-law-title", grounding);
  if (!final) text("door-next", step === 0 ? uiText("Drei verschiedene Sichtweisen") : grounding);
  $("door-continue-calendar").hidden = !final;
  $("door-complete").hidden = !final || done;
  $("door-finished").hidden = !final || !done;
  $("door-lab").hidden = !final || !done;
  $("door-unlocked").hidden = !final || !done;
  applyDoorAge(index);
  if (final) syncDoorProfile("", true);
  if (focus) {
    window.scrollTo({top:0, behavior:"instant"});
    $(shortDoorHeadings[step]).focus({preventScroll:true});
  }
}
$("door-enlarge").addEventListener("click", event => {
  openIllustration(shortDoorIndex, event.currentTarget, corpus.dossiers[shortDoorIndex].door_question);
});
$("door-voices-art-btn").addEventListener("click", event => {
  openIllustration(shortDoorIndex, event.currentTarget, corpus.dossiers[shortDoorIndex].door_question);
});
$("door-prev").addEventListener("click", () => { goDoorStep(shortDoorStep - 1); });
$("door-next").addEventListener("click", () => { goDoorStep(shortDoorStep + 1); });
$("door-calendar-top").addEventListener("click", event => { event.preventDefault(); visitCalendar(); });
$("door-continue-calendar").addEventListener("click", () => { visitCalendar(); });
$("door-complete").addEventListener("click", () => finishDoorVisit());
$("door-deep-case").addEventListener("click", () => { if (commitDoorPlace(true) && canUseLabCase(shortDoorIndex)) openLabCase(shortDoorIndex); });
$("door-lab").addEventListener("click", () => { if (commitDoorPlace(true)) openFullLab(); });

let doorPrintState = null;
window.addEventListener("beforeprint", () => {
  if ($("door-visit").hidden || doorPrintState) return;
  doorPrintState = [$("door-sources"), $("door-explore"), $("door-flap"), $("door-young")].filter(detail => !detail.hidden && !detail.open);
  for (const detail of doorPrintState) detail.open = true;
});
window.addEventListener("afterprint", () => {
  for (const detail of doorPrintState || []) detail.open = false;
  doorPrintState = null;
});
