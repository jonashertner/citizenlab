// Build a public link from the language and door only. Classroom notes stay in the tab.
function shareAddress(day) {
  const address = new URL("https://citizenlab.ch/");
  if (publicEdition) {
    address.pathname = "/s/" + editionLanguage + "/" + (day === null ? "" : day + "/");
  } else {
    address.searchParams.set("lang", editionLanguage);
    address.hash = day === null ? "kalender" : "tuer-" + day;
  }
  return address.href;
}

async function shareCalendar(day) {
  const address = shareAddress(day);
  const label = day === null ? editionBrand + " · " + uiText("Adventskalender") :
    uiText(`Tür ${day} · ${corpus.dossiers[day - 1].door_question}`);
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({title: label, url: address});
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  $("share-url").value = address;
  text("share-heading", day === null ? uiText("Kalender teilen") : uiText("Tür teilen"));
  text("share-status", "");
  $("share-panel").showModal();
  $("share-url").focus();
  $("share-url").select();
}

document.querySelector("[data-short-door-share]").onclick = () => shareCalendar(pick.dossier + 1);
$("calendar-share").onclick = () => shareCalendar(null);
for (const id of ["cover-share", "menu-share"]) {
  $(id).onclick = () => shareCalendar(pick.dossier + 1);
}
$("share-copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("share-url").value);
    text("share-status", uiText("Link kopiert."));
  } catch {
    $("share-url").focus();
    $("share-url").select();
    text("share-status", uiText("Du kannst den markierten Link kopieren."));
  }
};
