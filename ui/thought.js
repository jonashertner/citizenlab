// The two scenes and their question are an invitation to talk. Opening them never changes a decision.
$("thought-open").onclick = () => {
  if (!active || welcomeShowing || pick.age < 8 || !canUseLabCase(pick.dossier)) return;
  const {short, thought} = active.dossier;
  text("thought-case", short);
  for (const name of ["shared", "a", "b", "question"])
    text("thought-" + name, thought[name]);
  $("thought-open").focus({preventScroll: true});
  $("thought").showModal();
  $("thought").querySelector(".work-scroll").scrollTop = 0;
};
