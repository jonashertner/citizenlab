import assert from "node:assert/strict";
import test from "node:test";
import { handle } from "../cloud/voice.mjs";
const root = "https://worker.example/api/realtime/session?dossier=11";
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
  assert.equal((await healthy.json()).cases, 12);
  assert.match(healthy.headers.get("Strict-Transport-Security"), /max-age=/);
});
