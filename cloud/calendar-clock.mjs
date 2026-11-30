// Zurich is UTC+1 throughout this November/December exhibition.
const firstDoor = Date.parse("2026-12-01T00:00:00+01:00");
const dayMs = 86400000;
export function calendarStatus(now = Date.now()) {
  const openDoors = Math.min(24, Math.max(0, Math.floor((now - firstDoor) / dayMs) + 1));
  const preview = now >= firstDoor - dayMs && now < firstDoor;
  const phase = openDoors === 24 ? "complete" : openDoors ? "advent" : preview ? "preview" : "before";
  const today = now >= firstDoor && now < firstDoor + 24 * dayMs ? openDoors : 0;
  return {openDoors, preview, phase, today, now, nextUnlockAt: openDoors === 24 ? null : firstDoor + openDoors * dayMs};
}
