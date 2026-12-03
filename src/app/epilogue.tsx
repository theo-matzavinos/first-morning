import { For, onSettled, Show } from "solid-js";

import { isTeachable, teachingSources, type Archive } from "../generation";
import { formatFuel, formatShortfall } from "../generation/fuel-panel";
import { YEARS_PER_TURN } from "../generation/turn";
import {
  BAY_IDS,
  BRAKING_RESERVE,
  decelerationCheck,
  SKILLS,
  type Arrival,
  type LandingGrade,
  type ModuleKind,
  type Ship,
  type SkillKind,
} from "../sim";
import { colonyScore, type ColonyScore, type ScoreTerm } from "./colony-score";
import "./epilogue.css";

// The end of a voyage: the deceleration check's result, written in the design
// doc's voice from the ship and archive the last generation turn left. The
// text is a pure function so it can be read without the screen.

export type EpilogueText = {
  ending: Arrival["ending"];
  heading: string;
  paragraphs: string[];
  // The fuel the ship held at the check.
  fuel: number;
  // A landing with someone aboard founds a colony; null when no one landed or
  // the ship overshot.
  score: ColonyScore | null;
};

type EpilogueProps = {
  // The ship and archive the last generation turn returned.
  ship: Ship;
  archive: Archive;
  // The number of the turn that reached the star.
  turns: number;
  runSeed: number;
  onNewRun: () => void;
};

// How the ship braked into orbit, by grade; nothing here says anyone landed.
const ORBITS: Record<LandingGrade, string> = {
  clean: "a low orbit",
  rough: "a wide, slow orbit",
  hard: "a long, ragged orbit",
};

// What the lander managed, by grade, when someone was aboard to land.
const LANDINGS: Record<LandingGrade, string> = {
  clean: "The lander made every trip it needed.",
  rough: "The lander left some cargo aboard.",
  hard: "The lander came down hard, and not every trip was made.",
};

const TERM_NAMES: Record<ScoreTerm["kind"], string> = {
  crew: "Crew",
  skills: "Skills",
  archive: "Archive",
};

const COUNT_WORDS = [
  "no one",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

const MODULE_PHRASES: Record<ModuleKind, string> = {
  "hydroponics-bay": "a hydroponics bay",
  "air-scrubber": "an air scrubber",
  school: "a school",
  "archive-vault": "an archive vault",
};

// It takes focus from the turn it replaces, so its heading carries the first
// paragraph as its description, like the quiet screen.
export function Epilogue(props: EpilogueProps) {
  // Mount-bound: the voyage is over and its ship no longer changes.
  const epilogue = writeEpilogue(props.ship, props.archive, props.turns);
  let heading: HTMLHeadingElement | undefined;

  onSettled(() => {
    heading?.focus();
  });

  return (
    <section class="epilogue" aria-labelledby="epilogue-heading">
      <div class="epilogue-content">
        <h1
          id="epilogue-heading"
          class="epilogue-heading"
          tabindex="-1"
          aria-describedby="epilogue-first"
          ref={(element) => (heading = element)}
        >
          {epilogue.heading}
        </h1>
        <For each={epilogue.paragraphs}>
          {(paragraph, index) => (
            <p id={index() === 0 ? "epilogue-first" : undefined} class="epilogue-paragraph">
              {paragraph}
            </p>
          )}
        </For>
        <Show when={epilogue.score} fallback={<h2 class="epilogue-score-heading">No colony</h2>}>
          {(score) => (
            <section class="epilogue-score" aria-labelledby="epilogue-score-heading">
              <h2 id="epilogue-score-heading" class="epilogue-score-heading">
                Colony score {score().total}
              </h2>
              <dl class="epilogue-score-terms">
                <For each={score().terms}>
                  {(term) => (
                    <>
                      <dt>{TERM_NAMES[term.kind]}</dt>
                      <dd>
                        {term.count} × {term.each} = {term.points}
                      </dd>
                    </>
                  )}
                </For>
                <dt>Delivered</dt>
                <dd>
                  {score().delivered} × {score().multiplier}, {score().grade} landing
                </dd>
              </dl>
            </section>
          )}
        </Show>
        <p class="epilogue-facts">
          Fuel {formatFuel(epilogue.fuel)} · braking reserve {BRAKING_RESERVE} · run seed{" "}
          {props.runSeed}
        </p>
        <button type="button" class="epilogue-new-run" onClick={() => props.onNewRun()}>
          New run
        </button>
      </div>
    </section>
  );
}

// `turns`: the number of the turn that reached the star; the year is 20 × turns.
export function writeEpilogue(ship: Ship, archive: Archive, turns: number): EpilogueText {
  const result = decelerationCheck(ship);
  const survivors = ship.crew.length;
  const year = YEARS_PER_TURN * turns;

  if (result.ending === "arrived") {
    return arrival(ship, archive, survivors, year, result);
  }

  return overshoot(ship, archive, survivors, year);
}

function arrival(
  ship: Ship,
  archive: Archive,
  survivors: number,
  year: number,
  landed: Extract<Arrival, { ending: "arrived" }>,
): EpilogueText {
  const grade = landed.grade;
  const spare = ship.resources.fuel - BRAKING_RESERVE;
  let braked = `It braked into ${ORBITS[grade]} with ${formatFuel(spare)} to spare.`;

  if (spare === 0) {
    braked = `It braked into ${ORBITS[grade]} with nothing to spare.`;
  }

  const turned = `In year ${year} the ship turned and burned for the star, and the fuel held. ${braked}`;

  if (survivors === 0) {
    return {
      ending: "arrived",
      fuel: ship.resources.fuel,
      heading: "The ship arrived.",
      // The archive and the bays alone found no colony.
      score: null,
      paragraphs: [
        turned,
        "No one was left aboard to land.",
        archiveSentence(archive),
        baysSentence(ship, false),
        "It circles the star still.",
      ],
    };
  }

  return {
    ending: "arrived",
    fuel: ship.resources.fuel,
    heading: "They arrived.",
    score: colonyScore(ship, archive, landed),
    paragraphs: [
      turned,
      `They landed ${COUNT_WORDS[survivors] ?? String(survivors)}. ${LANDINGS[grade]}`,
      skillsSentence(ship, archive),
      archiveSentence(archive),
      baysSentence(ship, true),
      "The lander came down on the first morning.",
    ],
  };
}

function overshoot(ship: Ship, archive: Archive, survivors: number, year: number): EpilogueText {
  const fuel = ship.resources.fuel;
  let turned = `In year ${year} the ship turned to brake, ${formatShortfall(BRAKING_RESERVE - fuel)} fuel short. It slowed, but not enough.`;

  if (fuel === 0) {
    turned = `In year ${year} the ship turned to brake, and the tank was dry. It could not slow at all.`;
  }

  if (survivors === 0) {
    return {
      ending: "overshot",
      fuel,
      heading: "The star went by.",
      score: null,
      paragraphs: [
        turned,
        "No one was left aboard to see it pass.",
        archiveSentence(archive),
        baysSentence(ship, false),
        "The ship went on into the dark.",
      ],
    };
  }

  const watchers = capitalise(COUNT_WORDS[survivors] ?? String(survivors));

  return {
    ending: "overshot",
    fuel,
    heading: "The star went by.",
    score: null,
    paragraphs: [
      turned,
      `${watchers} aboard watched the star grow bright and fall behind.`,
      carriedSentence(ship, archive),
      "The ship went on, quiet, carrying them.",
    ],
  };
}

// Kept: a journeyman aboard or a kept manual can still teach it (the turn's
// rule for a lost skill, turned around).
function skillsSentence(ship: Ship, archive: Archive): string {
  const sources = teachingSources(ship.crew, archive);
  const living: SkillKind[] = [];
  const archiveOnly: SkillKind[] = [];
  const lost: SkillKind[] = [];

  for (const skill of SKILLS) {
    const source = sources[skill];

    if (source.journeymen > 0) {
      living.push(skill);
    } else if (isTeachable(source)) {
      archiveOnly.push(skill);
    } else {
      lost.push(skill);
    }
  }

  let kept = "They kept no skill anyone could still teach.";

  if (living.length > 0 && archiveOnly.length > 0) {
    kept = `They kept ${list(living)} in living hands, and ${list(archiveOnly)} in the archive alone.`;
  } else if (living.length > 0) {
    kept = `They kept ${list(living)} in living hands.`;
  } else if (archiveOnly.length > 0) {
    kept = `They kept ${list(archiveOnly)} in the archive alone.`;
  }

  // The skills as they stand at arrival: one lost on the way and brought back
  // by a recovered manual counts as kept.
  if (lost.length === 0) {
    return `${kept} Every skill could still be taught.`;
  }

  return `${kept} ${capitalise(list(lost))} did not reach the new world.`;
}

// The quiet ending's short version of the same split.
function carriedSentence(ship: Ship, archive: Archive): string {
  const sources = teachingSources(ship.crew, archive);
  const living: SkillKind[] = [];
  const archiveOnly: SkillKind[] = [];

  for (const skill of SKILLS) {
    const source = sources[skill];

    if (source.journeymen > 0) {
      living.push(skill);
    } else if (isTeachable(source)) {
      archiveOnly.push(skill);
    }
  }

  if (living.length > 0 && archiveOnly.length > 0) {
    return `They carried ${list(living)} on into the dark, and ${list(archiveOnly)} in the archive alone.`;
  }

  if (living.length > 0) {
    return `They carried ${list(living)} on into the dark.`;
  }

  if (archiveOnly.length > 0) {
    return `They carried ${list(archiveOnly)} on into the dark, in the archive alone.`;
  }

  return "They carried nothing they could still teach.";
}

function archiveSentence(archive: Archive): string {
  const manuals: SkillKind[] = [];

  for (const skill of SKILLS) {
    if (archive.includes(`manual:${skill}`)) {
      manuals.push(skill);
    }
  }

  const hasCulture = archive.includes("earth-culture");

  if (manuals.length === 0 && !hasCulture) {
    return "The archive kept nothing: no manual, and no songs of Earth.";
  }

  if (manuals.length === 0) {
    return "The archive kept the songs of Earth and no manual.";
  }

  const kept = `the ${list(manuals)} ${plural(manuals.length, "manual", "manuals")}`;

  if (hasCulture) {
    return `The archive kept ${kept} and the songs of Earth.`;
  }

  return `The archive kept ${kept} and lost the songs of Earth.`;
}

// With no one left the line speaks of the ship's fittings, not of who left them.
function baysSentence(ship: Ship, hasCrew: boolean): string {
  const built: string[] = [];
  const unfinished: string[] = [];

  for (const bayId of BAY_IDS) {
    const bay = ship.bays[bayId];

    if (bay.status === "built") {
      built.push(MODULE_PHRASES[bay.module]);
    } else if (bay.status === "refitting") {
      unfinished.push(`${MODULE_PHRASES[bay.module]} ${progressPhrase(bay.progress)}`);
    }
  }

  if (built.length === 0 && unfinished.length === 0) {
    return "The bays stood empty, as they had at launch.";
  }

  let opening = "In the bays stood";

  if (hasCrew) {
    opening = "In the bays they left";
  }

  if (unfinished.length === 0) {
    return `${opening} ${list(built)}.`;
  }

  if (built.length === 0) {
    return `${opening} ${list(unfinished)}.`;
  }

  return `${opening} ${list(built)}, and ${list(unfinished)}.`;
}

// Refits build in quarters (src/generation/refit.ts); 0 means no construction
// progress yet.
function progressPhrase(progress: number): string {
  if (progress === 0) {
    return "waiting for its builders";
  }

  if (progress === 0.25) {
    return "a quarter built";
  }

  if (progress === 0.5) {
    return "half built";
  }

  if (progress === 0.75) {
    return "three quarters built";
  }

  return `${Math.round(progress * 100)}% built`;
}

// "a", "a and b", "a, b and c".
function list(items: readonly string[]): string {
  if (items.length <= 1) {
    return items.join("");
  }

  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function plural(count: number, one: string, many: string): string {
  if (count === 1) {
    return one;
  }

  return many;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
