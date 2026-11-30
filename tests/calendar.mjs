import test from "node:test";
import assert from "node:assert/strict";
import { calendarRequest } from "../cloud/calendar.mjs";
import { calendarStatus } from "../cloud/calendar-clock.mjs";
import worker, { handle } from "../cloud/voice.mjs";
const t = Date.parse("2026-11-30T23:00:00Z"), day = 86400000;
const root = "https://worker.example/api/calendar/";
test("Zurich opening boundaries and perpetual availability", () => {
  assert.equal(calendarStatus(t-day-1).phase,"before");
  assert.equal(calendarStatus(t-day).phase,"preview");
  for (let i=0;i<24;i++) {
    assert.equal(calendarStatus(t+i*day-1).openDoors,i);
    assert.equal(calendarStatus(t+i*day).openDoors,i+1);
  }
  assert.equal(calendarStatus(Date.parse("2028-02-02")).openDoors,24);
});
const lightOnly = ["door_question", "quick_opening", "door_voices", "door_detail", "door_law", "door_ruling", "door_sources", "door_source_trail", "door_explore", "door_discussion"];
test("both the short calendar and its Democracy Lab case wait for the door's date", async () => {
  for (let i = 1; i <= 24; i++) for (const lang of ["de", "fr", "it", "rm", "en"]) {
    const calendar = new Request(root + "cases/" + i + "?lang=" + lang + "&now=9999999999999");
    const locked = calendarRequest(calendar, t + (i - 1) * day - 1);
    assert.equal(locked.status, 423);
    assert.deepEqual(await locked.json(), {error:"door_locked", day:i});
    const deepLocked = calendarRequest(new Request(calendar.url.replace("/calendar/", "/lab/")), t + (i - 1) * day - 1);
    assert.equal(deepLocked.status, 423);
    assert.deepEqual(await deepLocked.json(), {error:"door_locked", day:i});
    const opened = calendarRequest(calendar, t + (i - 1) * day);
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get("cache-control"), "no-store");
    const door = await opened.json();
    assert.equal(door.door_titles.length, 6);
    for (const field of lightOnly.filter(key => key !== "door_ruling")) {
      assert.ok(door[field], "missing " + lang + "/" + i + " " + field);
    }
    const illustrated = [4,5,10,15,16,17,20].includes(i);
    assert.equal(Boolean(door.landscape_art), illustrated);
    for (const field of ["door_young", "door_reflect"]) assert.ok(door[field], "missing " + lang + "/" + i + " " + field);
    const trail = door.door_source_trail;
    assert.ok(trail.detail.trim() && trail.question.trim());
    const original = trail.source === "ruling" ? door.door_ruling : door.door_sources[trail.source];
    assert.ok(original.label && original.url.startsWith("https://"));
    assert.ok(door.door_explore.action && door.door_explore.publisher);
    assert.ok(door.door_explore.url.startsWith("https://"));
    assert.ok(door.door_explore.collection.url.startsWith("https://"));
    if (door.door_ruling) assert.ok(door.door_ruling.url.startsWith("https://"));
    for (const field of ["workshop", "stories", "roles", "thought", "early_choices"])
      assert.equal(Object.hasOwn(door, field), false);
    const deep = calendarRequest(new Request(calendar.url.replace("/calendar/", "/lab/")), t + (i - 1) * day);
    assert.equal(deep.status, 200);
    const lab = await deep.json();
    assert.equal(lab.slug, door.slug);
    assert.deepEqual(lab.door_titles, door.door_titles);
    assert.equal(lab.stories.length, 4);
    assert.equal(lab.roles.length, 3);
    assert.equal(lab.workshop.seeds.length, 2);
    for (const field of [...lightOnly, "door_young", "door_reflect"]) assert.equal(Object.hasOwn(lab, field), false, field);
  }
});
test("public Worker routes the lab through the same constrained read-only handler", async () => {
  const url = "https://worker.example/api/lab/cases/24";
  const liveStatus = calendarStatus().openDoors >= 24 ? 200 : 423;
  assert.equal((await worker.fetch(new Request(url))).status, liveStatus);
  for (const invalid of [url + "?lang=constructor", url + "?lang=xx"]) {
    assert.equal((await worker.fetch(new Request(invalid))).status, liveStatus === 423 ? 423 : 400);
    assert.equal(calendarRequest(new Request(invalid), t + 23 * day).status, 400);
  }
  for (const invalid of ["0", "25", "1/extra", "01", "-1", "1.1"]) {
    assert.equal((await worker.fetch(new Request(url.replace("24", invalid)))).status, 404);
  }
  assert.equal((await worker.fetch(new Request(url, {method:"POST"}))).status, 405);
  assert.equal((await worker.fetch(new Request(url.replace("https:", "http:")))).status, 400);
  const head = calendarRequest(new Request(url, {method:"HEAD"}), t + 23 * day);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});
test("full worksheet packs wait for the last door; future paid voice routes reject before any provider call", async () => {
  const pack=new Request(root+"worksheets/arbeitsblaetter-en-4-7.pdf");
  assert.equal(calendarRequest(pack,t+23*day-1).status,423);
  for (const language of ["", "-fr", "-it", "-rm", "-en"]) {
    for (const level of ["", "-4-7", "-8-9", "-13-15", "-16-18", "-adult"]) {
      const file = "arbeitsblaetter" + language + level + ".pdf";
      const download = calendarRequest(new Request(root + "worksheets/" + file),t+23*day);
      assert.equal(download.status,302);
      assert.equal(download.headers.get("location"),"https://raw.githubusercontent.com/jonashertner/citizenlab/v2.2.2/public/" + file);
    }
  }
  const voice=new Request("https://worker.example/api/realtime/session?age=17&dossier=23",{method:"POST",headers:{Origin:"https://citizenlab.ch","X-Gerecht-Voice":"1"}});
  assert.equal((await handle(voice,()=>assert.fail("Unexpected provider call"),t)).status,423);
});
