import test from "node:test";
import assert from "node:assert/strict";
import { calendarRequest } from "../cloud/calendar.mjs";
import { calendarStatus } from "../cloud/calendar-clock.mjs";
import { handle } from "../cloud/voice.mjs";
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
test("served lesson content follows the server clock for all 24 doors and all five languages", async () => {
  for (let i=1;i<=24;i++) for (const lang of ["de","fr","it","rm","en"]) {
    const req=new Request(root+"cases/"+i+"?lang="+lang+"&now=9999999999999");
    const before=calendarRequest(req,t+(i-1)*day-1);
    assert.equal(before.status,423);
    assert.deepEqual(await before.json(),{error:"door_locked",day:i});
    const after=calendarRequest(req,t+(i-1)*day);
    assert.equal(after.status,200);
    assert.equal((await after.json()).door_titles.length,6);
    assert.equal(after.headers.get("cache-control"),"no-store");
  }
});
test("full worksheet packs wait for the last door; future paid voice routes reject before any provider call", async () => {
  const pack=new Request(root+"worksheets/arbeitsblaetter-en-4-7.pdf");
  assert.equal(calendarRequest(pack,t+23*day-1).status,423);
  assert.equal(calendarRequest(pack,t+23*day).status,302);
  const voice=new Request("https://worker.example/api/realtime/session?age=17&dossier=23",{method:"POST",headers:{Origin:"https://citizenlab.ch","X-Gerecht-Voice":"1"}});
  assert.equal((await handle(voice,()=>assert.fail("Unexpected provider call"),t)).status,423);
});
