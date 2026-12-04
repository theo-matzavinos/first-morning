import { randomSpot } from "./crew";
import type { RoomId } from "./deck";
import { nextFloat, nextInt, pick } from "./rng";
import { isOnline } from "./rooms";
import type { Person } from "./ship";
import { releaseCrew, type TaskKindSpec, type TaskSeed } from "./tasks";
import { TICKS_PER_SECOND } from "./ticks";

const SICKNESS_ODDS = 0.3;
const SICKNESS_ODDS_WITHOUT_MEDBAY = 0.5;
const OPENS_FROM = 20 * TICKS_PER_SECOND;
const OPENS_BY = 120 * TICKS_PER_SECOND;

// Sickness (docs/adr/0017): someone aboard falls ill and a medic treats them at
// a station in the medbay, while the patient carries on as usual. When the
// clock runs out the patient dies, wherever they are; a patient who dies of
// something else first clears it (docs/adr/0015). A watch raises one at
// most, and only while a medic is aboard; a medbay that isn't online makes it
// likelier. The numbers are first guesses for the balance slice.
export const SICKNESS: TaskKindSpec = {
  name: "Sickness",
  label: (task, watch) => {
    const patient = watch.crew.find((member) => member.id === task.subject);

    if (patient === undefined) {
      return task.subject ?? "unknown";
    }

    if (!patient.alive) {
      return `${patient.name}, dead`;
    }

    return patient.name;
  },
  canWork: (member) => isMedic(member),
  cleared: (watch, task) => {
    const patient = watch.crew.find((member) => member.id === task.subject);

    return patient === undefined || !patient.alive;
  },
  work: 20 * TICKS_PER_SECOND,
  clock: 120 * TICKS_PER_SECOND,
  seed: (ship, source, { breachRoom }) => {
    if (!ship.crew.some((person) => isMedic(person))) {
      return [];
    }

    let odds = SICKNESS_ODDS_WITHOUT_MEDBAY;

    if (isOnline(ship.roomCondition.medbay)) {
      odds = SICKNESS_ODDS;
    }

    if (nextFloat(source) >= odds) {
      return [];
    }

    const patient = pick(source, ship.crew);
    // A medbay breached this watch is airless once the breach opens, so the
    // station goes to the quarters.
    let roomId: RoomId = "medbay";

    if (breachRoom === "medbay") {
      roomId = "quarters";
    }

    const seed: TaskSeed = {
      kind: "sickness",
      roomId,
      ...randomSpot(source, roomId),
      opensAt: nextInt(source, OPENS_FROM, OPENS_BY),
      subject: patient.id,
    };

    return [seed];
  },
  escalate: (draft, task) => {
    const patient = draft.crew.find((member) => member.id === task.subject);

    // A dead patient clears the sickness first; this stays as the total rule.
    if (patient === undefined || !patient.alive) {
      return;
    }

    patient.alive = false;

    if (patient.task !== null) {
      releaseCrew(patient);
    }

    const eva = patient.eva;

    if (eva === null) {
      return;
    }

    // Still walking to the airlock: they never went, as a recalled walker.
    // Past it (runEva lets a walker out on the tick they arrive) they are
    // lost outside with what they carried, like a suit death, but with suit
    // air left, which tells the two apart.
    if (eva.phase === "to-airlock") {
      patient.eva = null;
      releaseCrew(patient);

      return;
    }

    eva.carried = { feedstock: 0, water: 0, record: false };
  },
};

function isMedic(person: Pick<Person, "skill">): boolean {
  return person.skill?.kind === "medicine";
}
