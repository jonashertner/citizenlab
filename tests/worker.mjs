import assert from "node:assert/strict";
import test from "node:test";
import { handle as workerHandle } from "../cloud/voice.mjs";
import titles from "../cloud/titles.json" with { type: "json" };
const handle = (request, send) => workerHandle(request, send, Date.parse("2026-12-25T12:00:00Z"));
const root = "https://worker.example/api/realtime/session?dossier=11&age=16";
const base = {
  Origin: "https://citizenlab.ch",
  "X-Gerecht-Voice": "1",
  Authorization: "Bearer fixture-only",
};
const req = (headers = base, method = "POST") =>
  new Request(root, { method, headers });
test("public exchange uses the participant's key and returns only the temporary token", async () => {
  const response = await handle(req(), async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/realtime/client_secrets");
    assert.equal(init.headers.Authorization, base.Authorization);
    assert.match(
      JSON.parse(init.body).session.instructions,
      /Wer liest die Bewerbung/,
    );
    return Response.json({ value: "short-lived", unused: "omit" });
  });
  assert.deepEqual(await response.json(), { value: "short-lived" });
  assert.equal(
    response.headers.get("access-control-allow-origin"),
    base.Origin,
  );
  assert.equal(response.headers.get("cache-control"), "no-store");
});
test("preflight, missing key, origin, upstream refusal and oversized response", async () => {
  assert.equal((await handle(req(base, "OPTIONS"))).status, 204);
  assert.equal((await handle(req({ ...base, Authorization: "" }))).status, 401);
  assert.equal(
    (await handle(req({ ...base, Origin: "https://elsewhere.example" })))
      .status,
    403,
  );
  assert.equal(
    (await handle(req(), async () => new Response(null, { status: 429 })))
      .status,
    429,
  );
  assert.equal(
    (await handle(req(), async () => new Response("a".repeat(33000)))).status,
    502,
  );
});

test("voice requires HTTPS and the published classroom origin", async () => {
  assert.equal(
    (
      await handle(
        new Request(root.replace("https:", "http:"), {
          method: "POST",
          headers: base,
        }),
      )
    ).status,
    400,
  );
  assert.equal((await handle(req({ ...base, Origin: "null" }))).status, 403);
  const healthy = await handle(new Request("https://worker.example/health"));
  assert.equal((await healthy.json()).cases, 24);
  assert.match(healthy.headers.get("Strict-Transport-Security"), /max-age=/);
});

test("the public coach receives the chosen teaching language and localised case", async () => {
  const languages = { de: "Schweizer Hochdeutsch", fr: "Französisch", it: "Italienisch", rm: "Rumantsch Grischun", en: "Englisch" };
  for (const [lang, name] of Object.entries(languages)) {
    const request = new Request(root.replace("dossier=11", "dossier=23") + "&lang=" + lang, { method: "POST", headers: base });
    const response = await handle(request, async (_, init) => {
      const instructions = JSON.parse(init.body).session.instructions;
      assert.ok(instructions.includes("auf " + name + "."));
      assert.ok(instructions.includes("«" + titles[lang][23] + "»"));
      return Response.json({ value: "temporary" });
    });
    assert.equal(response.status, 200);
  }
  const invalid = new Request(root + "&lang=unknown", { method: "POST", headers: base });
  assert.equal((await handle(invalid)).status, 400);
});

test("only explicit oldest-tier profiles can exchange a voice credential", async () => {
  for (const age of [null, "", "8", "15", "19", "16.5"]) {
    const url = new URL(root);
    if (age === null) url.searchParams.delete("age");
    else url.searchParams.set("age", age);
    let contacted = false;
    const result = await handle(new Request(url, {method: "POST", headers: base}), () => { contacted = true; });
    assert.equal(contacted, false);
    assert.deepEqual(await result.json(), {error:"voice_age"});
    assert.equal(result.status, 403);
  }
  for (const age of [16,17,18]) {
    const url = new URL(root);
    url.searchParams.set("age", age);
    const response = await handle(new Request(url, {method:"POST", headers:base}), (_, init) => {
      const prompt = JSON.parse(init.body).session.instructions;
      assert.match(prompt, /sokratisches Streitgespräch/);
      assert.match(prompt, /Gedankenexperiment:/);
      return Response.json({value:"temporary"});
    });
    assert.equal(response.status, 200);
  }
});
