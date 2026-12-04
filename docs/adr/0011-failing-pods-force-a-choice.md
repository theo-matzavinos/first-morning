# Failing pods force a choice: wake, repair for fuel, or let go

Superseded in part by [ADR 0014](0014-live-steps-commission-the-turns-work.md): a repaired pod awaits an engineer's splice in the next watch and is sound only once spliced. Until then it rolls like a damaged pod, and repairing it again if it fails costs nothing. A watch now changes `pod`, through the splice alone.

The ray damages three of the cryo bank's five pods (`RAY.damagedPods`, `Sleeper.pod`, src/sim/ray.ts), from a stream of their own, so no other opening roll moves. In every generation turn, the approach included, each damaged pod still holding its sleeper fails with a 1 in 2 chance (`failingPods`, src/generation/pods.ts), or without its roll when its pod alarm ran out in the watch before (docs/adr/0016). Each pod rolls from its own salt off the turn seed, so one pod's answer never moves another's roll. A failing pod needs one explicit answer before the years can pass (`TurnChoices.pods`), and nothing is picked by default:

- **Wake them now.** The sleeper joins the wakes and goes through `wakeSleepers` with them, so they wake earthborn and unintegrated (docs/adr/0009), and the wake needs a place in life support like any other.
- **Repair the pod.** It costs 300 fuel, paid as the turn starts, before the expedition, the drive's burn and the years (docs/adr/0010). The pod is sound for the rest of the voyage.
- **Let them go.** The sleeper leaves the bank and never scores.

The turn refuses a draft that leaves a failing pod unanswered, answers a pod that isn't failing, names a failing pod's sleeper among the elective wakes, or repairs more than the fuel pays for (`podChoicesRefusal`). The screen uses the same rules for each radio. Between a pod repair and the expedition or the drive's burn, whichever is chosen first holds. A repair chosen later is refused with a reason naming what took the fuel ("the expedition takes 500 of 799"). A target or burn chosen later is refused at its own threshold ("needs 500 fuel", read on the fuel the repairs leave). Between the expedition and the burn, P4's rule stands: a target the fuel covers drops a drafted burn it leaves too little for to coast, and says so (docs/adr/0010). The turn report names each failing pod and what became of it. The vault draws a damaged pod with amber glass and a crack.

P7 found that with an integrated doctrine journeyman awake at the opening, banking every sleeper until the gated approach wake beat every early-wake policy held out (in moderate tuning, keeping doctrine led by 2.0); without one, waking the doctrine sleeper on turn 1 already led (docs/adr/0009). Failing pods are there to make banking cost something. Prototype 3's no-doctrine tie came from two scripts that made the same wakes, so it says nothing about P7's turn-1 doctrine wake under failing pods and doesn't replace P7's result there. The numbers come from prototype-1 to 3: fixed scripts choosing among four responses, on coasting voyages, over 200 tuning and 200 held-out seeds, with P7's integration on. They rank the scripts tested and are not an optimizing player.

- **Prototypes 1 and 2:** every banking run met a failing pod, and banking lost 42–61 mean points against a voyage with no pods, all openings pooled.
- **Prototype 3, with a doctrine journeyman awake at the opening:** careful play that wakes the damaged pods' sleepers early led never-wake by about 21 points, where without pods never-wake led by 23. In moderate play, each cohort's best response gave a near-tie (+1.8 tuning, −1.3 held out). Kept on the tuning cohort's response, the held-out deficit was 7.3.
- **Prototype 3, without opening doctrine (held out):** the best early and banking scripts tied, but only because the two leaders made the same wakes. The scripts that wake the damaged pods early trailed by 9.3 careful and 5.1 moderate.

P8 may retune the numbers by play.

## Considered options

- **A visible deadline instead of hidden odds** (a pod fails on a stated turn, or warns a turn ahead): it turns the risk into planning the wake turn. The prototype's deadline arm, at a 10-feedstock repair, didn't make that price enough in moderate play, but it used the deadline only to break ties, so how far a player could bank by planning to the last safe turn wasn't measured. Hidden odds, stated as "1 in 2 a turn", keep the same pressure on every turn.
- **A permanent repair for feedstock** (10 to 40): feedstock is the drive's and the rooms' repair stock, but at every price tried a permanent feedstock repair failed to pressure moderate banking (prototype-1 and 2), and at 30 or 40 it spent the opening salvage the room repairs need. Fuel at 300 met every pressure goal for the main careful and moderate scripts in both prototypes (prototype-2's held-out moderate run without a hydroponics bay missed the early-wake goal, 7.8 behind), and it trades against the landing grade (docs/adr/0005), which is the cost the cargo is weighed against.
- **A one-use 20-feedstock patch:** the strongest feedstock option. Its second failure is final, so moderate banking lost 20.2 tuning and 17.2 held out. Its moderate early-wake result met the target in tuning but missed it held out (7.9 behind banking), and closed the held-out gap only with a policy added after the first run, on reused seeds. It also asks the player to track which pods are patched, and with a full ship the second failure leaves only let go. A permanent fuel repair is simpler to read and pressured banking more (prototype-2's fuel control charged moderate banking 37–48).
- **The vault draws power and failing comes from power loss:** that would tie the cryo bank to the watch's power rules and the years' burn (docs/adr/0004), and would move the landing tiers. The vault stays outside the room network and draws nothing (docs/adr/0002, 0006).
- **A default answer, such as letting go when the player says nothing:** a sleeper could be lost without a decision. The turn screen's Pass waits for every answer instead.

## Consequences

- A pod fails on turn 1 in most runs (83–89% in the prototypes), and three can fail at once with only two places free, so the opening turn often forces a hard choice.
- Paying three repairs can drop a careful run from a clean to a rough landing. The fuel is the price, and P4's burns compete for it.
- Which pods failed is an outcome (`TurnOutcome.pods`), not ship state. A watch carries the bank unchanged, `pod` field included, except for a pod alarm that ran out: it flags the sleeper, and the next turn fails that pod without its roll (docs/adr/0016).
- Pod hazards in watches (until the pod alarm, docs/adr/0016), repairing a damaged pod before it fails, and an epilogue line for sleepers lost to pods are left out.
