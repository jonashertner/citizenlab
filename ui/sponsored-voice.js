// The grant, conversation context and last exchange live only in this dialog.
const sponsorRoot =
  "https://citizenlab-voice.jonashertner.workers.dev/api/sponsored/";
let sponsorRun = 0,
  sponsorAvailable = false,
  sponsorSession = "",
  sponsorContext = "";
let sponsorExpiry = 0,
  sponsorLimit = 15,
  sponsorInterval,
  sponsorTimeout;
let sponsorCapture = null,
  sponsorRequest = null,
  sponsorAudioURL = "",
  sponsorPhase = "idle";
function sponsorFetch(path, init = {}) {
  return fetch(sponsorRoot + path, {
    ...init,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
}
function sponsorHeaders(session) {
  const headers = { "X-Gerecht-Voice": "1" };
  if (session) headers.Authorization = "Bearer " + session;
  return headers;
}
function closeSponsoredSession(session) {
  if (session)
    sponsorFetch("stop", {
      method: "POST",
      headers: sponsorHeaders(session),
      keepalive: true,
    }).catch(() => {});
}
function cancelCapture() {
  clearTimeout(sponsorTimeout);
  const capture = sponsorCapture;
  sponsorCapture = null;
  if (!capture) return;
  if (capture.processor) {
    capture.processor.onaudioprocess = null;
    capture.processor.disconnect();
  }
  capture.source?.disconnect();
  capture.mute?.disconnect();
  capture.stream?.getTracks().forEach((track) => {
    track.onended = null;
    track.stop();
  });
  if (capture.audio && capture.audio.state !== "closed")
    Promise.resolve(capture.audio.close()).catch(() => {});
}
function clearSponsoredReply() {
  const audio = $("sponsor-audio");
  audio.pause();
  if (sponsorAudioURL) {
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(sponsorAudioURL);
    sponsorAudioURL = "";
  }
  text("sponsor-words", "");
  text("sponsor-reply", "");
  $("sponsor-transcript").hidden = true;
}
function stopSponsoredVoice(message = "") {
  ++sponsorRun;
  clearInterval(sponsorInterval);
  sponsorRequest?.abort();
  sponsorRequest = null;
  cancelCapture();
  closeSponsoredSession(sponsorSession);
  sponsorSession = sponsorContext = "";
  sponsorExpiry = 0;
  sponsorPhase = "idle";
  clearSponsoredReply();
  $("sponsor-live").hidden = true;
  $("sponsor-form").hidden = !sponsorAvailable;
  $("sponsor-start").disabled = false;
  $("sponsor-consent").disabled = $("sponsor-consent").checked = false;
  text("sponsor-state", message);
}
function sponsorProblem(reason) {
  if (reason === "daily_limit")
    return uiText(
      "Das gemeinsame Tagesbudget ist für heute ausgeschöpft. Du kannst den Fall schriftlich fortsetzen.",
    );
  if (reason === "turn_limit")
    return uiText(
      "Für dieses Gespräch sind alle Beiträge aufgebraucht. Du kannst deine Überlegungen schriftlich festhalten.",
    );
  if (reason === "rate_limit")
    return uiText(
      "Es gab zu viele Anfragen in kurzer Zeit. Versuche es später noch einmal oder arbeite schriftlich weiter.",
    );
  if (reason === "sponsor_closed")
    return uiText(
      "Das finanzierte Angebot ist beendet. Du kannst den Fall schriftlich fortsetzen.",
    );
  if (reason === "session_expired")
    return uiText(
      "Deine Gesprächszeit ist vorbei. Das Mikrofon ist aus. Welchen Einwand möchtest du festhalten?",
    );
  if (reason === "turn_busy")
    return uiText(
      "Der Coach verarbeitet noch einen Beitrag. Warte kurz und versuche es erneut.",
    );
  if (reason === "no_speech")
    return uiText(
      "Der Coach hat keine Stimme erkannt. Nimm deinen Satz noch einmal auf oder arbeite schriftlich weiter.",
    );
  if (reason === "invalid_audio")
    return uiText(
      "Der Coach konnte die Aufnahme nicht lesen. Nimm einen kurzen Beitrag noch einmal auf.",
    );
  return uiText(
    "Das finanzierte Gespräch ist gerade nicht verfügbar. Du kannst schriftlich weiterarbeiten.",
  );
}
async function sponsorFailure(response) {
  const error = await response.json().catch(() => ({}));
  const reason = error.error || error.reason;
  return typeof reason === "string"
    ? reason
    : response.status === 429
      ? "daily_limit"
      : response.status === 410
        ? "session_expired"
        : "";
}
async function openSponsoredVoice() {
  sponsorAvailable = false;
  const enabled =
    publicEdition && self === top && window.isSecureContext && voiceEligible();
  $("sponsored").hidden = !enabled;
  $("sponsor-form").hidden = true;
  if (!enabled) return;
  const run = sponsorRun;
  const supported =
    navigator.mediaDevices?.getUserMedia &&
    (window.AudioContext || window.webkitAudioContext);
  if (!supported) {
    text(
      "sponsor-state",
      uiText(
        "Dieser Browser kann hier keine Stimme aufnehmen. Du kannst schriftlich weiterarbeiten.",
      ),
    );
    return;
  }
  const controller = new AbortController();
  sponsorRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 8000);
  text("sponsor-state", uiText("Verfügbarkeit wird geprüft …"));
  try {
    const res = await sponsorFetch("status", { signal: controller.signal });
    const data = res.ok
      ? await res.json()
      : { reason: await sponsorFailure(res) };
    if (run !== sponsorRun) return;
    sponsorAvailable = data.available === true;
    $("sponsor-form").hidden = !sponsorAvailable;
    text("sponsor-state", sponsorAvailable ? "" : sponsorProblem(data.reason));
  } catch {
    if (run === sponsorRun) text("sponsor-state", sponsorProblem(""));
  } finally {
    clearTimeout(timeout);
    if (sponsorRequest === controller) sponsorRequest = null;
  }
}
function setSponsorPhase(phase, message) {
  sponsorPhase = phase;
  const rec = $("sponsor-record"),
    send = $("sponsor-send");
  rec.hidden = phase === "recording";
  rec.disabled = phase !== "ready";
  send.hidden = phase !== "recording";
  text("sponsor-state", message);
}
function updateSponsorClock() {
  const seconds = Math.max(0, Math.ceil((sponsorExpiry - calendarClockNow()) / 1000));
  text(
    "sponsor-time",
    Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0"),
  );
  if (!seconds) stopSponsoredVoice(sponsorProblem("session_expired"));
}
$("sponsor-form").onsubmit = async (e) => {
  e.preventDefault();
  if (
    !publicEdition ||
    !voiceEligible() ||
    !sponsorAvailable ||
    !$("sponsor-consent").checked ||
    $("sponsor-start").disabled
  )
    return;
  // Stop a personal-key session before using a funded one.
  stopVoice();
  $("voice-own").open = false;
  $("sponsor-consent").disabled = $("sponsor-consent").checked = true;
  $("sponsor-start").disabled = true;
  const run = sponsorRun,
    controller = new AbortController();
  sponsorPhase = "starting";
  sponsorRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 10000);
  text("sponsor-state", uiText("Gespräch wird geöffnet …"));
  try {
    const query = new URLSearchParams({
      lang: editionLanguage,
      dossier: String(pick.dossier),
      age: String(pick.age),
    });
    const response = await sponsorFetch("start?" + query, {
      method: "POST",
      headers: sponsorHeaders(),
      signal: controller.signal,
    });
    if (!response.ok) {
      const reason = await sponsorFailure(response);
      if (run === sponsorRun) {
        if (reason === "daily_limit" || reason === "sponsor_closed")
          sponsorAvailable = false;
        stopSponsoredVoice(sponsorProblem(reason));
      }
      return;
    }
    const result = await response.json();
    if (run !== sponsorRun) {
      closeSponsoredSession(result.session);
      return;
    }
    if (
      !result.session ||
      !Number.isFinite(result.expiresAt) ||
      result.expiresAt <= calendarClockNow()
    ) {
      closeSponsoredSession(result.session);
      throw Error();
    }
    sponsorSession = result.session;
    sponsorExpiry = Math.min(result.expiresAt, calendarClockNow() + 300000);
    sponsorLimit = Math.min(15, Math.max(1, Number(result.maxSeconds) || 15));
    $("sponsor-form").hidden = true;
    $("sponsor-live").hidden = false;
    setSponsorPhase(
      "ready",
      uiText(
        "Du kannst jetzt einen Beitrag aufnehmen. Das Mikrofon ist noch aus.",
      ),
    );
    updateSponsorClock();
    sponsorInterval = setInterval(updateSponsorClock, 1000);
    $("sponsor-record").focus();
  } catch {
    if (run === sponsorRun) stopSponsoredVoice(sponsorProblem(""));
  } finally {
    clearTimeout(timeout);
    if (sponsorRequest === controller) sponsorRequest = null;
  }
};
// Browsers may choose the microphone's hardware sample rate. Average input samples
// into 16 kHz bins and write signed little-endian PCM without a container header.
function appendSponsorSamples(capture, samples) {
  for (let i = 0; i < samples.length && capture.length < capture.max; i++) {
    capture.sum += samples[i];
    capture.count++;
    capture.phase += 16000;
    if (capture.phase < capture.rate) continue;
    capture.phase -= capture.rate;
    const value = Math.max(-1, Math.min(1, capture.sum / capture.count));
    capture.samples.setInt16(
      capture.length * 2,
      Math.round(value * (value < 0 ? 32768 : 32767)),
      true,
    );
    capture.length++;
    capture.sum = capture.count = 0;
  }
}
$("sponsor-record").onclick = async () => {
  if (
    sponsorPhase !== "ready" ||
    !sponsorSession ||
    !voiceEligible() ||
    calendarClockNow() >= sponsorExpiry
  )
    return;
  const run = sponsorRun;
  $("sponsor-audio").pause();
  const max = Math.floor(sponsorLimit * 16000);
  const capture = {
    max,
    samples: new DataView(new ArrayBuffer(max * 2)),
    length: 0,
    sum: 0,
    count: 0,
    phase: 0,
  };
  sponsorCapture = capture;
  setSponsorPhase("permission", uiText("Bitte erlaube den Mikrofonzugriff."));
  sponsorTimeout = setTimeout(() => {
    if (sponsorCapture === capture)
      stopSponsoredVoice(
        uiText(
          "Die Mikrofonfreigabe dauerte zu lange. Das Gespräch ist beendet.",
        ),
      );
  }, 20000);
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    capture.audio = new Audio();
    // Unlock sound processing in the trusted button gesture (also on mobile Safari).
    const resumed = Promise.resolve(capture.audio.resume()).then(
      () => true,
      () => false,
    );
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true },
      video: false,
    });
    if (run !== sponsorRun || sponsorCapture !== capture) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    capture.stream = stream;
    if (!(await resumed)) throw Error();
    if (run !== sponsorRun || sponsorCapture !== capture) return;
    const ctx = capture.audio;
    capture.rate = ctx.sampleRate;
    if (capture.rate < 16000) throw Error();
    capture.source = ctx.createMediaStreamSource(stream);
    capture.processor = ctx.createScriptProcessor(2048, 1, 1);
    capture.mute = ctx.createGain();
    capture.mute.gain.value = 0;
    capture.source.connect(capture.processor);
    capture.processor.connect(capture.mute);
    capture.mute.connect(ctx.destination);
    capture.processor.onaudioprocess = (e) => {
      if (sponsorCapture !== capture) return;
      appendSponsorSamples(capture, e.inputBuffer.getChannelData(0));
      if (capture.length === max) finishSponsorTurn();
    };
    stream.getTracks().forEach((t) => {
      t.onended = () => {
        if (sponsorCapture === capture)
          stopSponsoredVoice(
            uiText("Das Mikrofon wurde getrennt. Das Gespräch ist beendet."),
          );
      };
    });
    clearTimeout(sponsorTimeout);
    sponsorTimeout = setTimeout(finishSponsorTurn, sponsorLimit * 1000);
    setSponsorPhase(
      "recording",
      uiText(
        "Mikrofon an. Sprich jetzt. Mit «Senden» beendest du die Aufnahme.",
      ),
    );
    $("sponsor-send").focus();
  } catch {
    if (run === sponsorRun) {
      cancelCapture();
      setSponsorPhase(
        "ready",
        uiText(
          "Das Mikrofon ist aus. Prüfe die Mikrofonfreigabe oder arbeite schriftlich weiter.",
        ),
      );
      $("sponsor-record").focus();
    }
  }
};
function playSponsorReply(result) {
  clearSponsoredReply();
  text("sponsor-words", result.transcript);
  text("sponsor-reply", result.text);
  $("sponsor-transcript").hidden = false;
  const bytes = Uint8Array.from(atob(result.audio), (char) =>
    char.charCodeAt(0),
  );
  sponsorAudioURL = URL.createObjectURL(
    new Blob([bytes], { type: "audio/mpeg" }),
  );
  const player = $("sponsor-audio");
  player.src = sponsorAudioURL;
  player.play().catch(() => {}); // Native audio controls allow manual playback.
}
async function finishSponsorTurn() {
  const capture = sponsorCapture;
  if (sponsorPhase !== "recording" || !capture) return;
  cancelCapture();
  if (capture.length < 4000) {
    setSponsorPhase("ready", sponsorProblem("invalid_audio"));
    return;
  }
  const run = sponsorRun,
    controller = new AbortController();
  sponsorRequest = controller;
  setSponsorPhase(
    "sending",
    uiText("Mikrofon aus. Der Coach bereitet seine Antwort vor …"),
  );
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const headers = {
      ...sponsorHeaders(sponsorSession),
      "Content-Type": "application/octet-stream",
    };
    if (sponsorContext) headers["X-Sponsor-Context"] = sponsorContext;
    const response = await sponsorFetch("turn", {
      method: "POST",
      headers,
      body: capture.samples.buffer.slice(0, capture.length * 2),
      signal: controller.signal,
    });
    if (!response.ok) {
      const reason = await sponsorFailure(response);
      if (run !== sponsorRun) return;
      if (
        ["invalid_audio", "no_speech", "turn_busy", "rate_limit"].includes(
          reason,
        )
      )
        setSponsorPhase("ready", sponsorProblem(reason));
      else {
        if (reason === "daily_limit" || reason === "sponsor_closed")
          sponsorAvailable = false;
        stopSponsoredVoice(sponsorProblem(reason));
      }
      return;
    }
    const result = await response.json();
    if (run !== sponsorRun) return;
    if (
      typeof result.text !== "string" ||
      typeof result.transcript !== "string" ||
      typeof result.context !== "string" ||
      typeof result.audio !== "string" ||
      !result.audio ||
      result.audio.length > 4000000
    )
      throw Error();
    if (Number.isFinite(result.expiresAt))
      sponsorExpiry = Math.min(sponsorExpiry, result.expiresAt);
    if (calendarClockNow() >= sponsorExpiry) {
      stopSponsoredVoice(sponsorProblem("session_expired"));
      return;
    }
    sponsorContext = result.context;
    playSponsorReply(result);
    setSponsorPhase(
      "ready",
      uiText(
        "Antwort bereit. Du kannst sie anhören, lesen oder eine Gegenfrage aufnehmen.",
      ),
    );
    $("sponsor-record").focus();
  } catch {
    if (run === sponsorRun) stopSponsoredVoice(sponsorProblem(""));
  } finally {
    clearTimeout(timeout);
    if (sponsorRequest === controller) sponsorRequest = null;
  }
}
$("sponsor-send").onclick = finishSponsorTurn;
$("sponsor-end").onclick = () => {
  stopSponsoredVoice(
    uiText(
      "Gespräch beendet. Das Mikrofon ist aus. Welchen Einwand möchtest du festhalten?",
    ),
  );
  $("sponsor-written").focus();
};
$("sponsor-written").onclick = () => {
  $("voice").close();
  navigateTo("#coach");
  $("argument").focus({ preventScroll: true });
};
$("voice-own").addEventListener("toggle", () => {
  if ($("voice-own").open && (sponsorSession || sponsorPhase !== "idle"))
    stopSponsoredVoice();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && (sponsorSession || sponsorCapture || sponsorRequest))
    stopSponsoredVoice();
});
