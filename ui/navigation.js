const chapterLinks = [...document.querySelectorAll(".chapter-menu a")];
const chapters = chapterLinks.map((a) =>
  document.getElementById(a.hash.slice(1)),
);

let chosenChapter = null;

function writeLocation(push = false) {
  const address = new URL(location.href);
  if (location.protocol !== "file:") {
    address.searchParams.set("dossier", pick.dossier);
    if (editionLanguage !== "de") address.searchParams.set("lang", editionLanguage);
    // Keep a deliberately shared profile, but do not add a pupil's new profile to a link.
    for (const key of ["age", "bfs"])
      if (
        address.searchParams.has(key) &&
        Number(address.searchParams.get(key)) !== pick[key]
      )
        address.searchParams.delete(key);
  }
  if (push) {
    address.hash = "";
    chosenChapter = null;
  }
  const state = { ...history.state, gerecht: { ...pick } };
  const method = push ? "pushState" : "replaceState";
  try {
    history[method](state, "", address.href);
  } catch {
    /* Some file viewers only permit an entry at the current URL. */
    try {
      history[method](state, "");
    } catch {
      /* Navigation still works without history. */
    }
  }
}

function restoreLocation(event) {
  const previous = event.state?.gerecht;
  const params = new URL(location.href).searchParams;
  const read = (key) =>
    previous?.[key] ?? (params.has(key) ? Number(params.get(key)) : pick[key]);
  const bfs = read("bfs"),
    age = read("age"),
    dossier = read("dossier");
  if (
    !directory.has(bfs) ||
    !Number.isInteger(age) ||
    age < 8 ||
    age > 18 ||
    !Number.isInteger(dossier) ||
    !corpus.dossiers[dossier]
  )
    return;
  if (bfs === pick.bfs && age === pick.age && dossier === pick.dossier) return;
  for (const dialog of document.querySelectorAll("dialog[open]"))
    dialog.close();
  Object.assign(pick, { bfs, age, dossier });
  change(false);
}

function markChapter() {
  const threshold =
    document.querySelector(".mast").getBoundingClientRect().height +
    Math.min(innerHeight * 0.22, 130);
  let index = 0;
  for (let i = 1; i < chapters.length; i++) {
    if (chapters[i].getBoundingClientRect().top > threshold) break;
    index = i;
  }
  if (
    scrollY > 0 &&
    scrollY + innerHeight >= document.documentElement.scrollHeight - 3
  )
    index = chapters.length - 1;
  if (chosenChapter && Math.abs(chosenChapter.scroll - scrollY) > 3)
    chosenChapter = null;
  const hash = chosenChapter?.hash || chapterLinks[index].hash;
  for (const link of [
    ...chapterLinks,
    ...document.querySelectorAll(".topnav a"),
  ]) {
    if (link.hash === hash) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

function renderNavigation(dossier, folio) {
  text("nav-case", uiText(`Dossier ${folio} · ${dossier.short}`));
  const next = corpus.dossiers[pick.dossier + 1];
  $("end-next").hidden = !next;
  text("end-next-name", next?.short ?? "");
  document.title = uiText(`${dossier.short} | GERECHT? Schweizer Demokratielabor`);
}

function setupNavigation() {
  const mast = document.querySelector(".mast");
  const resize = () =>
    document.documentElement.style.setProperty(
      "--mast-height",
      `${Math.ceil(mast.getBoundingClientRect().height)}px`,
    );
  resize();
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(mast);
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(markChapter, {
      rootMargin: "-12% 0px -60% 0px",
    });
    for (const section of chapters) observer.observe(section);
  }
  $("nav-open").onclick = () => {
    markChapter();
    $("nav-open").focus({ preventScroll: true });
    $("navigation").showModal();
  };
  function jumpToChapter(hash, focus) {
    const section = chapters.find((node) => "#" + node.id === hash);
    if (!section) return;
    section.scrollIntoView({ behavior: "instant", block: "start" });
    if (focus) {
      const heading = section.querySelector("h1, h2");
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    chosenChapter = { hash, scroll: scrollY };
    markChapter();
  }
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    if (!chapterLinks.some((chapter) => chapter.hash === link.hash)) continue;
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      event.preventDefault();
      if ($("navigation").open) $("navigation").close();
      if (location.hash !== link.hash) {
        try {
          history.pushState({ gerecht: { ...pick } }, "", link.hash);
        } catch {
          location.hash = link.hash;
        }
      }
      jumpToChapter(link.hash, true);
    });
  }
  window.addEventListener("pageshow", () => {
    if (location.hash)
      requestAnimationFrame(() => jumpToChapter(location.hash, false));
  });
  for (const button of document.querySelectorAll("[data-nav-tool]"))
    button.onclick = () => {
      $("navigation").close();
      $(button.dataset.navTool).click();
    };
  $("end-library").onclick = () => $("library-open").click();
  $("end-next").onclick = () => selectCase(pick.dossier + 1, true);
  window.addEventListener("popstate", (event) => {
    chosenChapter = null;
    restoreLocation(event);
    if (location.hash)
      requestAnimationFrame(() => jumpToChapter(location.hash, true));
  });
  window.addEventListener("hashchange", () => writeLocation());
}
