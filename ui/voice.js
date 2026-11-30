let voiceRun = 0,
  connection = null,
  media = null,
  voiceAbort = null,
  sessionTimer = null;
let recognition = null,
  dictationGeneration = 0;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function stopDictation() {
  ++dictationGeneration;
  if (recognition) {
    recognition.onresult = null;
    recognition.abort();
    recognition = null;
  }
}
if (
  SR &&
  "processLocally" in SR.prototype &&
  typeof SR.available === "function"
) {
  SR.available({ langs: [uiLocale], processLocally: true })
    .then((status) => {
      $("dictate").hidden = status !== "available";
    })
    .catch(() => {});
}
$("dictate").onclick = () => {
  stopDictation();
  const generation = dictationGeneration;
  const r = new SR();
  recognition = r;
  r.processLocally = true;
  r.lang = uiLocale;
  r.continuous = false;
  r.onresult = (e) => {
    if (generation !== dictationGeneration) return;
    $("argument").value = e.results[0][0].transcript.slice(0, 360);
    $("argument").dispatchEvent(new Event("input"));
    text("local-status", uiText("Diktat übernommen. Du kannst den Satz bearbeiten."));
  };
  r.onerror = () => {
    if (generation === dictationGeneration)
      text("local-status", uiText("Das lokale Diktat ist gerade nicht verfügbar."));
  };
  r.onend = () => {
    if (recognition === r) {
      recognition = null;
      if ($("local-status").textContent === uiText("Lokales Mikrofon hört zu …"))
        text("local-status", uiText("Diktat beendet."));
    }
  };
  try {
    r.start();
    text("local-status", uiText("Lokales Mikrofon hört zu …"));
  } catch {
    text("local-status", uiText("Das lokale Diktat konnte nicht starten."));
  }
};
function voiceEligible() {
  return Number.isInteger(pick.age) && pick.age >= 16 && pick.age <= 18 && canOpenDoor(pick.dossier);
}
function showVoiceTools() {
  for (const control of document.querySelectorAll("[data-live-debate]"))
    control.hidden = !voiceEligible();
  if (!voiceEligible() && $("voice").open) $("voice").close();
}
function stopVoice(message = "") {
  stopSponsoredVoice();
  ++voiceRun;
  clearTimeout(sessionTimer);
  sessionTimer = null;
  voiceAbort?.abort();
  voiceAbort = null;
  if (connection) {
    connection.onconnectionstatechange = null;
    connection.ontrack = null;
    connection.close();
    connection = null;
  }
  if (media) {
    media.getTracks().forEach((t) => t.stop());
    media = null;
  }
  $("audio").srcObject = null;
  $("api-key").value = "";
  $("voice-start").disabled = false;
  $("voice-stop").hidden = true;
  $("api-key").disabled = false;
  $("voice-consent").disabled = false;
  text("voice-state", message);
}
$("voice-open").onclick = () => {
  if (!voiceEligible()) return;
  stopDictation();
  stopVoice();
  $("voice-consent").checked = false;
  const enabled =
    self === top &&
    window.isSecureContext &&
    ((localOrigin && online) || publicEdition);
  $("voice-offline").hidden = enabled;
  if (!enabled) {
    const link = $("voice-offline").querySelector("a");
    const address = new URL(link.href);
    address.searchParams.set("lang", editionLanguage);
    address.searchParams.set("dossier", String(pick.dossier));
    address.searchParams.set("age", String(pick.age));
    address.hash = "coach";
    link.href = address.href;
  }
  $("debate-how").open = enabled && !publicEdition && matchMedia("(min-width: 720px) and (min-height: 820px)").matches;
  text("debate-case", uiText(`${active.dossier.short} · 16–18 Jahre · bis zu 5 Minuten`));
  $("voice-form").hidden = !enabled;
  $("api-key").required = !serverKey;
  text(
    "key-hint",
    publicEdition
      ? uiText("Der GERECHT?-Sprachdienst auf Cloudflare leitet deinen Schlüssel einmalig an OpenAI weiter und speichert ihn nicht.")
      : serverKey
        ? uiText("Leer lassen, um den auf diesem Rechner eingerichteten Schlüssel zu verwenden. Ein eingegebener Schlüssel gilt nur für dieses Gespräch.")
        : uiText("Der lokale Server tauscht den Schlüssel einmalig gegen eine kurzlebige Berechtigung. Das Labor speichert ihn nicht."),
  );
  $("voice-own").hidden = !enabled;
  $("voice-own").open = enabled && !publicEdition;
  $("voice").showModal();
  openSponsoredVoice();
  $("voice").scrollTop = 0;
};
$("voice").addEventListener("cancel", () => stopVoice());
$("voice").addEventListener("close", () => {
  stopVoice();
  $("voice-consent").checked = false;
});
$("voice-stop").onclick = () =>
  stopVoice(uiText("Gespräch beendet. Das Mikrofon ist aus. Welchen Einwand möchtest du festhalten?"));
class VoiceServiceError extends Error {}
function providerMessage(status) {
  if (status === 401 || status === 403)
    return uiText("Der Schlüssel oder der Zugriff wurde abgelehnt. Prüfe deinen Schlüssel und seine Realtime-Berechtigung.");
  if (status === 429)
    return uiText("Der Sprachdienst ist belegt oder dein OpenAI-Limit ist erreicht. Versuche es später erneut.");
  if (status === 503)
    return uiText("Der Sprachdienst ist gerade nicht bereit. Prüfe, ob ein Schlüssel eingegeben wurde, oder versuche es später erneut.");
  return uiText("Der Sprachdienst ist gerade nicht erreichbar. Du kannst im Textfeld weiterarbeiten.");
}
$("voice-form").onsubmit = async (e) => {
  e.preventDefault();
  if (
    !voiceEligible() ||
    self !== top ||
    !window.isSecureContext ||
    !(publicEdition || (localOrigin && online)) ||
    !$("voice-consent").checked ||
    $("voice-start").disabled
  )
    return;
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
    stopVoice(uiText("Dieser Browser bietet hier keinen Mikrofonzugriff über WebRTC."));
    return;
  }
  stopSponsoredVoice();
  const run = ++voiceRun;
  const controller = new AbortController();
  voiceAbort = controller;
  $("voice-start").disabled = true;
  $("voice-stop").hidden = false;
  $("voice-consent").disabled = true;
  $("api-key").disabled = true;
  stopDictation();
  $("voice-stop").focus();
  text("voice-state", uiText("Bitte erlaube den Mikrofonzugriff."));
  let permanent = "";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (run !== voiceRun) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    media = stream;
    permanent = $("api-key").value.trim();
    $("api-key").value = "";
    const headers = { "X-Gerecht-Voice": "1" };
    if (permanent) headers.Authorization = `Bearer ${permanent}`;
    permanent = "";
    text("voice-state", uiText("Verbindung wird aufgebaut …"));
    sessionTimer = setTimeout(() => {
      if (run === voiceRun)
        stopVoice(
          uiText("Der Verbindungsaufbau dauerte zu lange. Das Mikrofon ist aus."),
        );
    }, 25000);
    const tokenRequest = fetch(
      `${publicEdition ? publicVoiceURL : "/api/realtime/session"}?dossier=${pick.dossier}&lang=${editionLanguage}&age=${pick.age}`,
      {
        method: "POST",
        headers,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      },
    );
    delete headers.Authorization;
    const tokenResponse = await tokenRequest;
    if (!tokenResponse.ok)
      throw new VoiceServiceError(providerMessage(tokenResponse.status));
    const data = await tokenResponse.json();
    if (typeof data.value !== "string" || !data.value)
      throw new VoiceServiceError(
        uiText("Die Verbindung zu OpenAI ist fehlgeschlagen. Starte das Gespräch noch einmal."),
      );
    if (run !== voiceRun) return;
    const pc = new RTCPeerConnection();
    connection = pc;
    pc.ontrack = ({ streams }) => {
      if (run === voiceRun && streams[0]) {
        $("audio").srcObject = streams[0];
        $("audio")
          .play()
          .catch(() => {});
      }
    };
    pc.onconnectionstatechange = () => {
      if (run !== voiceRun) return;
      if (pc.connectionState === "connected") {
        clearTimeout(sessionTimer);
        text(
          "voice-state",
          uiText("Mikrofon aktiv. Du beginnst. Welche Regel schlägst du vor, und warum?"),
        );
        sessionTimer = setTimeout(() => {
          if (run === voiceRun)
            stopVoice(
              uiText("Die fünf Gesprächsminuten sind vorbei. Das Mikrofon ist aus."),
            );
        }, 300000);
      } else if (
        ["failed", "disconnected", "closed"].includes(pc.connectionState)
      )
        stopVoice(uiText("Verbindung beendet. Das Mikrofon ist aus."));
    };
    for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
    pc.createDataChannel("oai-events");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const answer = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.value}`,
        "Content-Type": "application/sdp",
      },
      body: offer.sdp,
      signal: controller.signal,
      credentials: "omit",
      redirect: "error",
    });
    if (!answer.ok) throw new VoiceServiceError(providerMessage(answer.status));
    const sdp = await answer.text();
    if (run === voiceRun)
      await pc.setRemoteDescription({ type: "answer", sdp });
  } catch (err) {
    if (run !== voiceRun) return;
    const msg =
      err.name === "NotAllowedError"
        ? uiText("Mikrofonzugriff abgelehnt. Du kannst im Textfeld weiterarbeiten.")
        : err.name === "NotFoundError"
          ? uiText("Kein Mikrofon gefunden.")
          : err instanceof VoiceServiceError
            ? err.message
            : uiText("Die Sprachverbindung ist fehlgeschlagen. Prüfe Internetzugang und Mikrofon.");
    stopVoice(msg);
  } finally {
    permanent = "";
  }
};
window.addEventListener("pagehide", () => {
  stopVoice();
  stopDictation();
});
async function init() {
  buildLibrary();
  buildResearchLibrary();
  setupNavigation();
  if (!localOrigin) return;
  try {
    const r = await fetch("/api/municipalities", { cache: "no-store" });
    if (!r.ok) return;
    const rows = await r.json();
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      !rows.every(
        (row) =>
          Array.isArray(row) && row.length === 8 && Number.isInteger(row[0]),
      )
    )
      return;
    const previouslyLinked = directory.has(linkedBfs);
    entries = rows;
    directory = new Map(rows.map((row) => [row[0], row]));
    let changed = false;
    if (!directory.has(pick.bfs)) {
      pick.bfs = entries[0][0];
      placeChosen = false;
      changed = true;
    }
    if (!previouslyLinked && directory.has(linkedBfs) && !placeEdited) {
      pick.bfs = linkedBfs;
      placeChosen = true;
      changed = true;
    }
    if ($("profile").open || doorShowing) fillPlaces();
    if (changed) {
      save();
      if (doorShowing) syncDoorProfile("", true);
      if (!welcomeShowing && canUseLabCase(pick.dossier)) change();
    }
  } catch {
    /* The bundled register remains available. */
  }
}
init();
