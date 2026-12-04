# Glossary: First Morning

**Watch**: A real-time play session aboard the ship, between generation turns, with at least one incident, unless nothing raised one and no room could take the fallback (a ship whose side rooms are all lost, or an expedition with no side room online and switched on). Ends when the player ends it (not while an incident is pending or open, nor in an expedition watch while anyone alive is outside, so crew who died outside don't hold it open), or when the run fails.
_Avoid_: shift, round

**Expedition watch**: A watch where the target the generation turn chose comes in range and the player sends crew out on EVA. It never has a breach.
_Avoid_: breach watch (retired: a watch may or may not have a breach; say "a watch with a breach")

**Task**: Work on the deck with a lifecycle in the watch: an incident, or a live step. The player sends chosen crew to most tasks; nobody can be sent to a breach, which only a drone's patch clears. Sent crew put their needs on hold, walk to it and work it until they are released: it is done, escalates or is cleared, the player recalls them from it (a task's recall, not the EVA team's Recall) or sends them to another, they go on EVA, or their room loses air. Everyone else stays autonomous.
_Avoid_: order, job (a job is the turn's refit or repair)

**Incident**: A task with a clock. It escalates when the clock runs out, and End watch waits while one is pending (raised but not yet open) or open. Usually a problem the ship's state raises during a watch. It also closes, cleared, without anyone's work once what it is about is gone: a breach patched before its clock runs out, a sick patient gone or dead of something else, an alarming pod made sound or its sleeper gone, and likewise a room's commission once a breach has lost the room. A watch that nothing else gave one gets a breach, or on an expedition a power trip, when a room can take it; with no such room it has none.
_Avoid_: event, emergency

**Live step**: A task without a clock: the hands-on part of a generation turn's work, done aboard in the next watch. As a watch starts, the ship's state raises one for each thing waiting: a commission, or a splice for a repaired pod or a restore. Done, its effect shows in that watch: its condition changes in the snapshot where the work completes, and its fuel draw and air effects follow from the next tick. It never holds End watch; one left undone waits, and the next watch raises it again from no work. The exception is a room repair awaiting commissioning: if a breach runs out in that room, the room goes offline and the repair is lost, not waiting. Other steps worked from that room (a bay's commission, a pod splice) still wait. One nobody aboard can do waits too.

**Commission**: The live step that switches on a job the years finished: a module, a room repair or the drive's repair. An engineer of any level does it in 20 crew-seconds: a module from the room north of its bay, a room repair in its own room, the drive's from the reactor. Until then the job awaits commissioning: a module works not at all (no power draw, no places, no switch), a room stays offline, the drive can't burn.

**Splice**: The live step that finishes a pod repair or a restore. An engineer splices a repaired pod from the medbay in 15 crew-seconds, and the pod is sound. A historian splices a restored record in the archive room in 20 crew-seconds: the nav record brings navigation back at once, and any other record joins the archive as the next turn starts.

**Escalation**: What an incident becomes when its clock runs out, its kind's consequence; the incident is closed and its crew go back to their needs.

**Sickness**: An incident about one crew member, the patient, raised as a watch starts while a medic is aboard: 3 in 10, or 1 in 2 when the medbay isn't online. A medic, the patient too if they are one, treats it at a station in the medbay within 2:00; when the watch's breach is in the medbay, the station is in the quarters for the whole watch. The patient carries on as usual; if the clock runs out they die wherever they are: walking to the airlock, they never went; outside, they are lost with what they carried.
_Avoid_: illness, disease (in the UI, "died of illness outside" names the cause)

**Friction**: An incident: an earthborn not yet integrated quarrels in a side room. Raised as a watch starts when the crew holds two or more people, someone unintegrated and someone who can settle it, 1 in 4 for each unintegrated, up to 3 in 4. An integrated doctrine journeyman settles it within 1:00. While it is open its room is a halted room. If it runs out, the room stays halted for the rest of the watch and the quarrel spreads to another side room that has air, has had no quarrel and holds no unpatched breach, three rooms a watch at most, while two or more crew live and someone unintegrated is still aboard. Not a schism: it costs the watch, not the turn.
_Avoid_: quarrel (fine in prose, not as the term), conflict

**Halted room**: A room where friction stops every other task's work: while the quarrel there is open, and for the rest of the watch once it has run out. Crew on those tasks stay on them and keep the work done (those on their slot in air read "halted"; losing air still sends them off as anywhere); settling an open quarrel lets them go on.

**Fault**: An incident the ship's state raises in a watch: a drive that isn't working sparking in the reactor, a navigation that isn't working sparking in a side room, or a side room's power tripping. It only lands in a side room that is online, switched on, not the watch's breach and not already faulted. While it is open its room is tripped: dark whatever its switch says, with no life support and no needs served, and the switch refuses. Engineers clear it with 20 crew-seconds of work (two at work clear it in 10), counted only while they stand at their slots in a breathable room that no quarrel halts; it shorts the room if its 45-second clock, from when it opens, runs out first.

**Short**: A fault's escalation. The room loses its air at once, then stays dark and vents to space at the breach's rate for the rest of the watch. Crew inside head for a breathable room they can reach, and with none they suffocate there; closing its doors keeps the deck's air out of it. The short itself ends with the watch, but what it cost (air the deck lost into the room, crew who died) carries on.

**Pod alarm**: An incident on a cryo pod that isn't sound, raised as a watch starts: a 1 in 2 chance roll each watch, placed on one such pod still holding its sleeper, if there is one and the medbay isn't the watch's breach. Engineers or medics steady it at the medbay's south wall with 20 crew-seconds of work within 1:00; steadying only closes it, and the pod keeps its usual risk. If it runs out while the pod still isn't sound, the pod becomes a failing pod in the next generation turn whatever its roll, unless it is sound by then; the sidebar's Cryo line says so ("pod 3 fails next turn") while the pod isn't sound.
_Avoid_: pod hazard, cryo alarm

**Expedition**: A trip out to a target. The generation turn chooses it and burns fuel to meet the target; the next watch is the expedition watch.
_Avoid_: mission, away team

**Target**: What an expedition goes out to: a comet, a derelict probe or a debris field, offered in a generation turn and in range during the next watch.
_Avoid_: objective, destination (the voyage has the destination)

**EVA**: Crew working outside the ship. Up to three are picked and launched once a watch; they leave through the airlock, cross to the target, haul and come back.
_Avoid_: spacewalk, away team

**Airlock**: The hatch at the corridor's east end where EVA crew leave the ship and come back aboard.

**Suit air**: The air an EVA crew member carries outside. It runs down from the moment they leave the airlock until they are back aboard; at zero they die.
_Avoid_: oxygen, O2

**Haul**: What EVA crew gather at the target and carry back aboard: feedstock, water ice, or a derelict probe's archive record. Each member carries their own; it lands in the ship's stores when they are back aboard.
_Avoid_: loot, salvage

**Hazard**: Something at the target that strikes an EVA crew member and costs them suit air: ice fragments at a comet, a live reactor or hull collapse at a derelict probe, drifting debris.
_Avoid_: accident, event

**Cover**: A drone stationed by the EVA crew. It takes the next hazard in their place, then returns to dock.
_Avoid_: escort, shield

**Recall**: The order that turns the whole EVA team back: crew outside head for the airlock from where they are, and crew still walking to it stay aboard. Once a watch.
_Avoid_: retreat, abort

**Generation turn**: The screen between watches where the player sets policy (curriculum, archive, who wakes from the cryo bank, an answer for each failing pod, the crew size births refill to and whether births thaw embryos or are natural), then about 20 years pass: earthborn are integrated, crew age, die, are born and learn skills.
_Avoid_: time skip (that's only the passing of time within it), interlude

**Archive record**: One stored item in the ship AI's decaying memory: a technical manual for a skill, or a cultural or genealogical record. The player keeps a fixed number each generation turn. One that is lost can come back as a copy found on a derelict probe. A corrupted record isn't held (see corrupted record).
_Avoid_: file, memory

**Curriculum**: The share of the next generation's training given to each skill during a generation turn: 10 hours. Each earthborn left unintegrated takes 3 of them that turn, up to all 10, and that share of the apprentices grows up untrained (see integration).

**Breach**: An incident: a hull puncture that vents a side room's air to space from when it opens until it is patched. A damaged hull seeds it, more likely the more rooms aren't online, in a side room that is online or awaiting commissioning, never in an expedition watch. Only a drone's patch before the clock clears it; sealing contains it. If its 1:30 clock runs out first, the room is lost: it vents until patched and stays offline for the rest of the watch, for a generation turn to repair, losing a repair that awaited commissioning there.
_Avoid_: breach watch

**Seal**: Close every door of a breached room. The deck stops losing air through it, but the room keeps venting until it's patched, so anyone inside risks suffocating. It doesn't close the breach.

**Patch**: A drone's repair of a breach from outside the hull. It ends the venting and the room can refill; before the breach's clock runs out it also clears the breach and saves the room.

**Air reserve**: The ship's stored air, which life support draws on to refill rooms. When it runs out, the run fails.

**Deck**: One floor of the ship's habitat ring, the area a watch is played on. The skeleton has one.

**Journeyman**: A crew member whose skill level is at least 0.5. Only journeymen can teach their skill to apprentices, and an unintegrated earthborn journeyman teaches no one in a turn with a schism.
_Avoid_: teacher (that's the role, not the rank), expert

**Apprentice**: A person born during a generation turn, from an embryo or as a natural birth, who survives childhood and is trained in one skill by the turn's end, if the curriculum gave time to a skill that could be taught; otherwise untrained.
_Avoid_: kid, student

**Lost skill**: A skill nobody can be taught: no journeyman holds it and its manual is gone from the archive, or corrupted. It comes back only if a sleeper who holds it is woken, or its manual returns to the archive (an expedition brings a copy home, or its corrupted manual is restored and spliced) and the archive keeps it.
_Avoid_: forgotten skill

**Drone**: A craft that works from outside the hull: it patches a watch's breach, one dispatched at a time; in an expedition watch it covers the EVA team, one at a time.

**Run**: One voyage, opening after the ray: watches and generation turns in turn until a turn covers the last of the distance to the star (ten of each when the ship coasts all the way, as few as seven when it pushes) and it ends at the epilogue, fewer when a watch fails first and the ship goes quiet. Restart or New run begins a new run.
_Avoid_: game, playthrough

**Braking reserve**: The least fuel the ship must still hold after the last generation turn to land at the star (800). The deceleration check compares fuel against it and the landing grades above it: below the reserve the ship overshoots: it slows, but not enough, or with a dry tank not at all.
_Avoid_: safety margin, minimum fuel

**Distance**: How far the ship still has to go to the star, in light-years (4.0 from a fresh ship). Each generation turn covers part of it with its burn (0.4 coasting); the approach covers the rest. A watch covers none. Shown, with the turns left, only while navigation works.
_Avoid_: range, remaining

**Landing grade**: How well the ship lands, set by the fuel it holds at the star: clean (4100 or more, ×1), rough (2600, ×0.75) or hard (the braking reserve, 800, ×0.5). Below the reserve it overshoots. The multiplier scales the colony score.
_Avoid_: rating, rank

**Colony score**: What a landing with someone awake delivers to the new world, multiplied by the landing grade: 10 for each awake crew member, 30 for each skill (once per skill) that at least one living integrated journeyman holds (a skill only unintegrated earthborn hold scores nothing as a skill, though they count as crew), 60 for each archive record kept, 20 for each sleeper and 5 for each embryo still in the cryo bank at the star, the total rounded once after the multiplier. Shown in the epilogue; an overshoot or an arrival with nobody awake to land founds no colony, whatever is still in the cryo bank.
_Avoid_: points, high score

**Years' burn**: The fuel a generation turn burns over its twenty years: the rooms' standing charge (all seven, offline ones included) and the working modules that draw power (not one awaiting commissioning). Fuel only: the years add no food or air.
_Avoid_: upkeep, maintenance

**Epilogue**: The screen after the last generation turn that tells how the voyage ended: arrived (the landing grade, who landed, the skills, archive and modules they kept, naming a module that reaches the star awaiting commissioning as built but never commissioned, and, when someone awake is aboard to land, the colony score; an arrival with nobody awake to land founds no colony) or overshot (the star went by, no colony). Every ending says what was still in the cryo bank and which records were still corrupted.
_Avoid_: game over, victory screen

**Feedstock**: Raw mass the ship can build with. The ray leaves 40 salvaged; more arrives only through expeditions. Spent on refits and room repairs.
_Avoid_: materials, resources (resources is the wider set)

**Bay**: An empty frame in the deck where one module can be built. The deck has three.
_Avoid_: slot, empty room

**Module**: A buildable room fitted into a bay: hydroponics bay, air scrubber, school or archive vault.
_Avoid_: building, structure

**Refit**: Building a module into a bay. Planned in a generation turn, built by the crew over the following years, and working once commissioned in the next watch. It shares the crew's work with room repairs and the drive's repair: one new job a turn, in the turn screen's Work section.
_Avoid_: construction, upgrade

**Cryo bank**: The ship's frozen cargo: sleepers and embryos. It travels with the ship through watches, which change it only by splicing a repaired pod, or by a pod alarm left to run out, which marks its pod to fail next turn unless it is sound by then; a generation turn wakes sleepers from it, thaws an embryo for each embryo birth, and loses a sleeper whose failing pod is let go. What is still in it at the star counts toward the colony score, if someone awake lands the ship.
_Avoid_: cryo storage, freezer

**Sleeper**: An earthborn adult frozen in the cryo bank, a journeyman of one skill. Ages only once woken; woken in a generation turn, they join the crew as the turn starts, unintegrated, and age and can die that turn; they can teach their skill where the curriculum gives it hours, and build if they know engineering, unless a schism keeps them apart. A woken sleeper can't go back.
_Avoid_: frozen crew, colonist

**Embryo**: One unit of the cryo bank's embryo count. Every embryo birth thaws one and widens the gene pool; with none left, only natural births are possible.
_Avoid_: egg, gamete

**Life support capacity**: How many people can be awake after a generation turn's wakes and births: the online rooms' places plus those of each working hydroponics bay and air scrubber. An offline room, one being repaired or one awaiting commissioning gives none, nor does a module awaiting commissioning. Judged from the rooms and bays as the turn starts; not a watch rule (a watch's air and power don't read it).
_Avoid_: population cap, beds

**Refill target**: The crew size a generation turn's births refill to, set by the player each turn (10 by default, or the life support capacity if lower, so 7 at the ray's opening; 0 or 1 for no births, since anyone who survives meets 1, and 2 for no natural births, since their two parents already meet it), never above life support capacity. Births stop at it or at capacity, and embryo births also when the embryos run out; a child who dies in childhood counts toward it.
_Avoid_: population goal

**Gene pool**: How varied the crew's lineage is, a meter from 0 to 100 that starts at 60. Each embryo birth widens it by 4, up to 100, and each natural birth narrows it by 4, down to 0. Below 40 it is narrow and each natural birth has a 1 in 2 chance to die in childhood; below 20 it is failing, 3 in 4. The pool at the start of a generation turn sets that turn's risk. Waking a sleeper doesn't move it.
_Avoid_: genetic diversity, bloodline

**Natural birth**: A birth among the crew that thaws no embryo: it needs two adults who survive the years and narrows the gene pool. Chosen per generation turn instead of embryo births; below a gene pool of 40 the child may die in childhood.
_Avoid_: organic birth, pregnancy

**Cryo vault**: Where the deck shows the cryo bank in a watch: a sealed fitting south of the bays with one pod per sleeper, dark once its sleeper is woken or lost, amber glass with a crack while damaged, a mend band across that glass once repaired and awaiting its splice, and the embryo store. Like a module it is outside the room network; crew never enter it, and it draws no power.

**Damaged pod**: A cryo pod the ray damaged: three of the five. Its sleeper stays banked, but in every generation turn, the approach included, a damaged pod still holding its sleeper has a 1 in 2 chance to be failing. A pod repair makes it sound for good once spliced; until then it rolls like a damaged pod; a pod emptied by a wake or a sleeper let go is never failing again.

**Failing pod**: A damaged pod, or a repaired one awaiting its splice, that fails this generation turn. Before the years can pass it needs one answer: wake its sleeper now (under the same rules as any wake, so it needs a place in life support), a pod repair, or let the sleeper go, who leaves the cryo bank and never scores. Which pods fail is rolled per pod from the turn's seed, so the screen and the turn agree; it is never stored, except that a pod alarm that ran out in the watch before makes its pod fail without the roll, unless the pod is sound by the turn.

**Pod repair**: Mending a failing pod for 300 fuel, paid as the turn starts, before the expedition, the drive's burn and the years. The pod then awaits its splice in the next watch (on the approach none follows, and its sleeper reaches the star in it), and is sound for the rest of the voyage once spliced. If it fails again before then, repairing it costs nothing: it was paid for. Not a refit: no feedstock and no work over the years.
_Avoid_: cryo room, cryo bay

**The ray**: The cosmic-ray strike every run opens after, told on its own screen before the first watch. It leaves five of the crew awake (the rest aren't aboard), three of the cryo bank's five pods damaged, three rooms offline, three archive records corrupted, the drive and navigation damaged, and 40 feedstock salvaged.
_Avoid_: the accident, the disaster, the event

**Offline room**: A room out of action: put there by the ray, or lost when a breach runs out in it. Unpowered all watch, it can't be switched on, and it's drawn dark and striped on the deck. A room the ray took still holds air. A room lost to a breach vents until a drone patches the hole, and may stay without air after a late patch. Crew walk through an offline room like any other, under the usual air and door rules. The turn offers its repair like any offline room's. Its life support places don't count until it is repaired and commissioned.
_Avoid_: broken room, damaged room, switched-off room (that's a room with a working switch turned off)

**Room repair**: Bringing an offline room back online: 20 feedstock and half a module's work, planned in a generation turn as its one new job and built by the crew's engineers in the same queue as refits. While under way the room is repairing, and still unpowered. Once built it awaits commissioning, still offline: it comes online and switched on as soon as an engineer commissions it in a watch, and counts for life support from the next turn.
_Avoid_: fix, refit (that builds a module)

**Corrupted record**: An archive record the ray made unreadable. It isn't held, so it isn't kept, doesn't decay, doesn't teach and doesn't score, and a derelict probe never finds one. It waits until restored, and stays corrupted until its splice is done and the next turn admits it.
_Avoid_: damaged record, lost record (a lost one is gone from the archive)

**Restore**: Bring one corrupted record back into the archive, or bring navigation back from its nav record, chosen in a generation turn while the archive room works as the turn starts. Nothing changes that turn: the record awaits its splice in the next watch. Once spliced, the nav record brings navigation back at once, and any other record joins the held records as the next turn starts, so it counts toward that turn's keep; a restored manual, if kept, teaches. A restored record not kept is lost. The nav record never joins the held records. One at a time: while a restore awaits its splice, the turn offers no other, and the approach offers none, since no watch follows to splice it.
_Avoid_: recover (that's a probe's copy), repair (that's a room)

**Damaged system**: The drive or navigation, which the ray damaged. Navigation comes back through a restore of its nav record, once spliced; the drive through its repair, once navigation works, and its commissioning. While under way the drive is repairing, and until commissioned it still can't burn.

**Navigation**: The system that knows where the ship is. While it is damaged, the distance to the star and the turns left are unknown on every screen; only the approach still announces itself. Restoring the nav record brings it back once the record is spliced in the next watch: the distance shows at once.
_Avoid_: nav (in prose)

**Nav record**: Navigation's stored state, which the ray left unreadable. Restored through the archive like a corrupted record, but it is not an archive record: it isn't held, kept, lost or scored.

**Drive**: The ship's engine. Damaged, under repair or awaiting commissioning, the ship can only coast. Working, each turn before the approach can cruise or push. A drive repaired the turn before the approach has no turn left to burn in.

**Drive repair**: Bringing the drive back: 20 feedstock and half a module's work, planned in a generation turn as its one new job once navigation works (a nav record awaiting its splice doesn't count), in the same queue as refits and room repairs. A drive repaired in a turn awaits commissioning in the next watch, and can burn from the turn after.

**Burn**: What the drive does over a generation turn's twenty years: coast (0.4 ly, no extra fuel), cruise (0.6 ly for 300 fuel) or push (1.0 ly for 900 fuel). A paid burn is charged after the expedition and before the years' burn, and needs its full price in the fuel the expedition leaves; coast is always possible.

**Coast / Cruise / Push**: The three burns, slowest and cheapest first.

**Approach**: The generation turn that reaches the star: the one that starts 0.4 ly or less from it. It always coasts, offers no expedition, no births and no restore (no watch follows to splice it), and hands over to the deceleration check. What its years finish reaches the star awaiting its live step.
_Avoid_: last leg

**Shipborn**: Someone born aboard, or one of the crew the ship set out with. They hold the ship's doctrine and are always integrated.

**Earthborn**: A crew member woken from the cryo bank. Unintegrated when woken, until a generation turn integrates them; the roster tags them.

**Integration**: Taking earthborn into the ship's doctrine. Each integrated doctrine journeyman takes two in a generation turn, judged as the turn starts with that turn's wakes included: earlier wakes first, then the woken in bank order. A doctrine journeyman integrated this turn integrates others from the next, if still alive. Earthborn left over cost that turn's apprentices 3 curriculum hours each (about that share grows up untrained, rounded, and none when nobody is born or no hour is on a skill anyone can teach), risk a schism, and at the star their skills don't count toward the colony score.

**Schism**: A turn in which the unintegrated earthborn keep apart from the ship's doctrine: they teach no one and do no work that turn, so a refit, room repair or drive repair only they could build waits. One roll a turn, 1 in 4 for each earthborn left over, up to 3 in 4. A skill only they could teach is out of reach that turn, not lost: it can be taught again on a quiet turn.
