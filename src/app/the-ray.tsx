import { onSettled } from "solid-js";

import { ARCHIVE_RECORDS, type RoomId, type Ship } from "../sim";
import { ROOM_IDS } from "../sim/deck";
import "./the-ray.css";

type TheRayProps = {
  // The ship the ray left, which the first watch starts with.
  ship: Ship;
  onBegin: () => void;
};

const ROOM_PHRASES: Record<RoomId, string> = {
  quarters: "the quarters",
  galley: "the galley",
  hydroponics: "hydroponics",
  reactor: "the reactor",
  medbay: "the medbay",
  archive: "the archive",
  corridor: "the corridor",
};

const COUNT_WORDS = [
  "no",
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

// The run's opening: what the ray did, read before the first watch ticks. It
// takes focus on mount, so its heading carries the account as its description,
// like the quiet screen. The counts come from the ship, so retuning RAY's
// awake, offline or corrupted numbers keeps the account true.
export function TheRay(props: TheRayProps) {
  // Mount-bound: nothing changes the ship before the first watch.
  const account = describeTheRay(props.ship);
  let heading: HTMLHeadingElement | undefined;

  onSettled(() => {
    heading?.focus();
  });

  return (
    <section class="the-ray" aria-labelledby="ray-heading">
      <div class="ray-content">
        <h1
          id="ray-heading"
          class="ray-heading"
          tabindex="-1"
          aria-describedby="ray-account"
          ref={(element) => (heading = element)}
        >
          The ray
        </h1>
        <p id="ray-account" class="ray-account">
          {account}
        </p>
        <button type="button" class="ray-begin" onClick={() => props.onBegin()}>
          Take the first watch
        </button>
      </div>
    </section>
  );
}

function describeTheRay(ship: Ship): string {
  const sentences = [
    "A cosmic ray tore through First Morning while it slept.",
    `The ship woke ${countWord(ship.crew.length)} of its crew; ${countWord(ship.cryo.sleepers.length)} ${plural(ship.cryo.sleepers.length, "sleeper", "sleepers")} and ${ship.cryo.embryos} ${plural(ship.cryo.embryos, "embryo", "embryos")} wait in the cryo bank.`,
  ];
  const damagedPods = ship.cryo.sleepers.filter((sleeper) => sleeper.pod === "damaged").length;

  if (damagedPods > 0) {
    sentences.push(
      `The ray damaged ${countWord(damagedPods)} of their pods; a damaged pod can fail in any generation turn.`,
    );
  }

  const dark: string[] = [];

  for (const roomId of ROOM_IDS) {
    const isDark = ship.roomCondition[roomId].status !== "online";

    if (isDark) {
      dark.push(ROOM_PHRASES[roomId]);
    }
  }

  if (dark.length > 0) {
    sentences.push(
      `${capitalise(list(dark))} ${plural(dark.length, "is", "are")} dark until the crew repair ${plural(dark.length, "it", "them")}.`,
    );
  }

  const corrupted = ship.corrupted.length;

  if (corrupted > 0) {
    sentences.push(
      `${capitalise(countWord(corrupted))} of the archive's ${countWord(ARCHIVE_RECORDS.length)} records ${plural(corrupted, "is", "are")} corrupted.`,
    );
  }

  const isDriveDamaged = ship.systems.drive.status === "damaged";
  const isNavigationDamaged = ship.systems.navigation.status === "damaged";

  if (isDriveDamaged && isNavigationDamaged) {
    sentences.push("The drive and navigation are damaged.");
  } else if (isDriveDamaged) {
    sentences.push("The drive is damaged.");
  } else if (isNavigationDamaged) {
    sentences.push("Navigation is damaged.");
  }

  return sentences.join(" ");
}

function countWord(count: number): string {
  return COUNT_WORDS[count] ?? String(count);
}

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
