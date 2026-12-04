# The breach is an incident seeded by hull damage

Until W3 every watch but an expedition watch was built around one breach, scheduled on the watch stream whatever the ship's state, and sealing its doors released the breach's own hold on End watch (docs/adr/0001). A breach sealed and never patched crossed End watch as `Ship.breachedRoom`: the generation turn repaired it, and only a caller starting a watch straight from End watch met it again, open at once. W1 gave watches incidents with clocks (docs/adr/0013), and W4 and W5 gave them kinds the ship's state raises (docs/adr/0016, 0017). W3 makes the breach one of those incidents: the ship's damage seeds it, its clock runs through W1's framework, and a breach left to run out costs the room.

## The incident

- **Seeding.** `startWatch` rolls the breach first on the task stream (`rollBreach`, src/sim/breach.ts): 1 in 5, plus 1 in 10 for each room that isn't online (offline, repairing or awaiting commissioning), so the ray's ship breaches about half its watches. A hit takes a side room that is online or awaiting commissioning and an opening 30 to 90 seconds in; with no such room nothing is placed. An expedition watch never breaches and draws nothing for it. `startWatch(ship, seed, { breach: true })` forces the roll, for tests and the parity replay.
- **Hole and incident.** `watch.breach` keeps the hole, `{ roomId, taskId, patched }`; the `BREACH` task (`TASK_KINDS.breach`) holds the clock and lifecycle. The hole vents its room from the task's `opensAt` until a drone patches it, sealed or not, whether or not its incident has run out. Nobody can be sent to it (`canWork` is false).
- **Closing.** Only a drone's patch before the clock runs out clears it (`cleared`: `watch.breach.patched`). Sealing keeps the deck's air but closes nothing, so End watch waits for the patch or the clock like any incident; `canEndWatch` no longer reads the doors.
- **Running out.** At 90 seconds unpatched (`escalate`), the room is set offline and unpowered for the rest of the watch, its switch refused. It keeps venting until patched; a late patch stops the leak but the task stays escalated and the room stays offline. The incident is closed, so its hold on End watch ends (other incidents still hold it), and the turn offers the room's repair like any offline room. A repair awaiting commissioning there is lost.
- **Nothing carried.** `Ship.breachedRoom` is gone, and with it the turn's "crew patched the hull breach" line: the only breach fact that crosses End watch is the lost room's condition.

## External closure

`TaskKindSpec.cleared?(watch, task)` closes a pending or open task as `"cleared"`, before its work and clock that tick, releasing its crew with no hook. Four kinds use it: the breach (patched in time), sickness (the patient is gone or dead of something else), the pod alarm (its pod is sound, so W2's splice clears it, or its sleeper has left the bank) and W2's commission (a room's job, once the room no longer awaits commissioning; its `done` hook acts only while the room still awaits). The task panel announces "… cleared" only for a task the player saw open.

## Order

`startWatch` puts the breach first in the task list, ahead of every seeded kind, so a breach that runs out is seen by the rest of the tick: a commission of its room clears rather than finishing. The registry lists the splice before the pod alarm, so a splice finishing on its alarm's last tick clears it. The kinds see this watch's breach room through `seed(ship, source, { breachRoom })` and avoid it with the rules they applied to a carried breach: faults and friction skip it, the pod alarm isn't placed when it is the medbay, and sickness treats in the quarters.

## Every watch has an incident

If nothing seeded has a clock, `startWatch` tries each kind's `fallback(ship, source, context)` in registry order and keeps the first that places one: the breach's (a forced roll, placed first) and, on an expedition, the fault's (`forcedTrip`, a power trip in a side room that is online, switched on and not the breach's). Only those two kinds have a fallback. The drill never counts. So a watch has none only when nothing raised one and neither fallback has a room: a ship with no side room online or awaiting commissioning, or an expedition with no side room online and switched on (its rooms awaiting commissioning take no trip). The ray's ship reaches the first by letting three breaches run out.

## The sidebar

The status block's Breach line carries the room, `lost` once run out, `venting`, `sealed` or `patched`, the clock while open, and the living crew inside while unpatched: "Galley · venting · 1:12 left · 2 inside". The live line adds "The galley breach ran out; the galley is lost and sealed" and "The galley breach is patched; the galley is lost". The Tasks panel and the deck's task markers skip the breach; its red marker and Dispatch drone stay.

The chance, the clock and the fallback are first guesses for W6.

## Considered options

- **Sealing or patching closes the breach**, with a wider tear on expiry: keeps today's seal-and-end, but the clock would mean little once sealed. loozo chose patch before the clock.
- **Crew patch from inside** in suits: a new mechanic. Left out.
- **Seeded by voyage age or pushing speed:** needs a new ship field. loozo chose hull damage, accepting that a lost room raises the next watch's chance until a turn repairs it.
- **Any side room, a repair restarting or kept:** a paid repair would be lost to a breach the player couldn't prevent. loozo chose online rooms, then widened it to rooms awaiting commissioning with W2 ("breach wins"): leaving one unanswered loses the repair.
- **Venting stops at expiry**, or the room must be sealed to end: loozo chose that it vents until patched and no longer holds End watch.
- **A task only, with no hole** (a `patchedBreach` flag): the hole and the incident have different lifetimes, since a late patch stops a leak whose incident has closed.
- **A registry kind that seeds itself** after seeing what was seeded so far: the breach must be seen by every kind's seeding, so `startWatch` rolls it first.
- **Closing calls at each site** instead of a kind predicate, or reusing `done` for a cleared task: one predicate per kind keeps one owner; `done` would run a hook nobody earned.
- **A power trip everywhere** or an answerable kind as the fallback: loozo chose a breach, else a trip. The fallback adds breaches beyond what damage seeds (4.8% and 7.0% of scripted watches in prototype-2's two cohorts, below; W6 tunes it), and an expedition without an engineer can get a trip that shorts.
- **Overlap** with the other kinds: they already avoided a carried breach; loozo kept that.
- **Doors that refuse to seal on someone**, or scripts only: loozo chose to show who is inside.
- **The breach as a Tasks row:** nobody can be sent to it. loozo chose the sidebar line.
- **Parity:** retire it, or keep the old hashes behind a legacy mode. loozo chose to regenerate it at W3.

## Consequences

- Sealing no longer ends a watch, so scripts dispatch a drone at once and seal the room once nobody alive is inside, or 15 seconds after it opens: `respondToBreach` (src/sim/testing.ts, first in `respondToIncidents`) and the preview's `answerIncidents`. In a paired comparison over the same watches (prototype-1), sealing once empty instead of at once took sealed-room deaths from 2,304 to 0 and failed runs from 28 to 0; the wait was 3 seconds at the median, 4.4 at most. A player who seals at once still loses whoever is inside.
- An expired hole left unsealed drains the reserve while another incident holds the watch.
- Damage raises the seeded chance (while a side room can still take the breach), not always the breaches a player meets: the fallback fills watches nothing else seeded, and some damage seeds other incidents. Sampled over seeds 1–400, `startWatch(ship, seed)`: the ship after the ray breached 206 times, and 248 with the galley or quarters also offline; a fresh ship (`createShip`, every room online, standing in for one whose ray rooms were repaired) breached 232 times, and 218 with only its medbay offline. Other ship states weren't sampled. loozo read "a damaged ship breaches more often" as the seeded chance and left the rest to W6.
- Over scripted watches (prototype-2), 49.9% breach naturally when no repair is ever bought, 37.9% when the first repairs are, plus 4.8% and 7.0% from the fallback; 9,000 of 9,000 scripted watches had an incident.
- The task stream draws the breach before the kinds, so every watch but an expedition's (which draws nothing for it) has its kinds draw differently from before W3; the watch stream no longer draws for the breach, so crew start where a pre-W3 watch without a breach put them.
- docs/adr/0001's seal-and-end, docs/adr/0013's Breach watch, docs/adr/0016's carried breach and fault overlap, and docs/adr/0017's dead patient and medbay breach are superseded here where they differ.
- The parity fixture is regenerated from W3: its scenarios force a breach. One leaves it venting to the end; one lets a sealed breach run out and patches the next watch's; the rest patch it in time with a drone, and regeneration refuses a run whose patch came too late.
