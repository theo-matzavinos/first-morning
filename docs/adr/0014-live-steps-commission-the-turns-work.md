# Live steps commission the turn's work

A generation turn's work used to take effect on its own. A module or a room repair worked from the next watch, the drive burned from the next turn, a restored record joined the archive as the turn started, and a repaired pod was sound for good. Now a finished job, a chosen restore or a paid pod repair ends in a hands-on part that the crew do aboard in the next watch, when one follows: a **live step**. It is a task (docs/adr/0013) without a clock. The player sends the right crew to it, it never holds End watch, and once it is done its effect shows in that watch. Its done hook changes the condition in the snapshot where the work completes, and a commissioned room is also switched on (the only step that sets a switch). On a fuelled ship that room or module reads as powered in that snapshot; its fuel draw and air effects start on the next tick, and a dry reactor powers nothing. The years do the rest.

- **Commission** (src/sim/commission.ts). This step switches on a job the years finished. `buildRefits` no longer completes a job: at full work it writes `"awaiting-commission"`. A module keeps its kind in its bay, and a room repair and the drive's repair write it as their condition (`Bay`, `RoomCondition`, `SystemCondition`). The next watch raises one commission for each waiting job. An engineer of any level does it in 20 crew-seconds:
  - a module works at once;
  - a room comes online and is switched on (`rooms[id].powered`, which End watch hands back as the switch);
  - the drive works.

  A module is commissioned from the room north of its bay (bay 1 the reactor, bay 2 the medbay, bay 3 the archive room), a room repair in its own room, and the drive in the reactor. A waiting job takes no crew capacity in a turn and can't be planned again.
- **Pod splice** (src/sim/pod-splice.ts). A pod repair is still paid in the turn (300 fuel, docs/adr/0011), but it leaves the pod `"awaiting-splice"`, not sound. The next watch raises a splice for each such pod still holding its sleeper. An engineer does it from the medbay, the room nearest the vault, in 15 crew-seconds, and the pod is sound at once. Until then the pod rolls in every turn like a damaged one (`failingPods` rolls every pod that isn't sound). If it fails again, repairing it costs nothing, because it was already paid for (`podRepairCost`), and it waits for its splice again.
- **Record splice** (src/sim/record-splice.ts). A restore chosen in a turn sets `Ship.restoring` to `{ record, spliced: false }`. Nothing else changes that turn: the held list, the keep count, teaching, navigation and the drive's refusal stay as they were. The next watch raises a splice in the archive room. A historian of any level does it in 20 crew-seconds:
  - **The nav record:** navigation works at once (the distance shows) and `restoring` clears.
  - **Any other record:** it is marked spliced. It stays in `corrupted`, so a probe never recovers it, until the next turn admits it as the turn starts (`turnStart` in src/generation/expedition.ts). The probe's record is recovered first, then the spliced record joins the held archive in archive order. So it counts toward that turn's keep and, if kept, teaches (ADR 0008's rule, a turn later). The turn screen and `passGeneration` both call `turnStart` once and read the offer, the refusal, the radio handler and Pass's validation from its ship.
- **One restore at a time; none on the approach.** While a restore awaits its splice, the turn offers no other (`restoreRefusal`: "the history manual awaits its splice"). The approach refuses a restore ("no watch follows to splice it"). A record spliced in the last watch still joins the approach's keep. Jobs and pod repairs on the approach are offered as before: what they finish reaches the star awaiting its step, and the epilogue names a module "built but never commissioned".
- **A missed step waits, from no work.** A live step left undone at End watch carries over in the ship's state, and the next watch raises it again at 0 work (W1 drops tasks at End watch). Since W3 (docs/adr/0015), a room's commission doesn't carry over when a breach runs out in that room: the room goes offline, the commission clears, and the repair is lost, not missed. A watch never creates waiting work. So whatever waits as a turn starts was missed by the last watch, and the turn screen and report say so from the incoming ship.
- **Seeding draws nothing.** Live steps open as the watch starts, at fixed spots, from the ship's state alone, so the task stream and parity are unchanged. Live steps are seeded after the incidents (`TASK_KINDS` order: sickness, friction, fault, pod alarm; since W3, docs/adr/0015, the breach comes first and the pod alarm after the commission and pod splice, so a splice clears its alarm on the tick it finishes, and a room's commission clears when a breach runs out there, losing that repair). A quarrel halts a live step in its room like any other task (docs/adr/0017).

The watch draws the waiting state:
- A waiting module stands dimmed in its bay, labelled "air-scrubber · awaits commissioning", and takes no switch.
- A waiting room keeps its offline stripes, and its HUD switch reads "Awaits commissioning · send an engineer".
- A waiting pod keeps its amber cracked glass with a mend band across it.
- The sidebar's Bays and Cryo lines name what waits.

Bays and the vault redraw when their value changes (`baySignature`, `vaultSignature`), not on every snapshot.

## Considered options

- **Take effect at End watch.** One rule for every step, but the player would see nothing for doing it until the next screen. Taking effect at once makes the step's payoff visible where it is played: the room lights, the distance appears, the pod's glass clears.
- **Pay again for a pod whose splice was missed.** That would make a missed splice cost 300 fuel and push the player to splice first. But it charges twice for one repair, and the fuel was already the price (docs/adr/0011). The repeat repair is free, and the turn's risk stays.
- **Let both a waiting restore and a new one stand.** Two restores could overlap, but the archive room holds one splice task and the screen one waiting line. A missed splice should cost its turn, not double up the next.
- **Splice at landing.** Letting the approach restore with an automatic splice at the star would bring back the last-turn escape that ADR 0008 closed: a record that never faces a keep. The approach refuses instead.
- **One list of waiting steps on the Ship.** A single `pending: LiveStep[]` would describe every step the same way. But every reader of bays, rooms, systems and pods would then have to consult a second source to know a thing's real state. Keeping the state in place (an extra status on each, plus `restoring`) keeps one owner per fact.

## Consequences

- Supersedes in part ADR 0008 (a restore no longer joins in its own turn; one waits at a time; the screen's one restore/keep draft is gone), ADR 0010 (navigation and the drive's repair come a turn later), and ADR 0011 (a repaired pod is sound only once spliced; a repeat repair is free).
- The pacing shifts (high / certain, intended):
  - With navigation restored, the drive can't be repaired until the turn after its splice.
  - A restored manual teaches a turn later.
  - A missed step costs a turn.

  The earliest arrival moves later, and the P8 baselines (docs/adr/0012) no longer hold. W6 re-measures.
- The years' burn charges a module from its commissioning (docs/adr/0004). Life support counts a repaired room once it is commissioned (docs/adr/0006).
- A watch now changes bays, rooms, systems and `restoring` only through these three kinds' done hooks, and, since W3, a breach that runs out, which sets its room offline (docs/adr/0015). The cryo bank has two writers in a watch: a splice's hook sets `pod` to sound, and a pod alarm that runs out sets `alarmRanOut` on a pod that isn't sound (docs/adr/0016). Either order ends the same for the turn: the spliced pod is sound, and a sound pod's flag is ignored.
- A step nobody aboard can do (no engineer, no historian) waits. The turn screen warns when a restore is chosen with nobody who knows history. Partial work is lost at End watch.
- A pod alarm (docs/adr/0016) left to run out sets its sleeper's `alarmRanOut` and never overwrites `pod`: the next turn fails that pod without its roll unless it is sound by then. A splice sets the pod sound whichever comes first, and its hook does nothing for a sleeper who has left the bank. Before W3 the splice never closed the alarm, which held End watch until steadied or run out. Since W3 (docs/adr/0015) a pod alarm clears once its pod is sound, so a splice clears its alarm on the tick it finishes, even on the alarm's last tick. Nor does the alarm change the price: a forced failure's repair costs nothing only when the pod already awaits its splice, and 300 fuel when it is still damaged.
- Work amounts (20, 15 and 20 crew-seconds) are first guesses for W6.
