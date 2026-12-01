import type { Watch } from "./watch";

// Air out wins over crew dead when both happen on the same tick.
export function checkFailure(draft: Watch): void {
  if (draft.resources.airReserve <= 0) {
    draft.failure = "air-out";

    return;
  }

  for (const member of draft.crew) {
    if (member.alive) {
      return;
    }
  }

  draft.failure = "crew-dead";
}
