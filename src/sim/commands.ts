import { clone } from "./clone";
import type { DoorId, RoomId } from "./deck";
import { canDispatchDrone, launchDrone } from "./drones";
import type { Watch } from "./watch";

export type Command =
  | { type: "toggleDoor"; doorId: DoorId }
  | { type: "toggleRoomPower"; roomId: RoomId }
  // The first docked drone heads for the breach.
  | { type: "dispatchDrone" };

// Applies a player's command at once, without time passing, so it works while
// paused too. A command that can't apply returns the same watch.
export function issue(watch: Watch, command: Command): Watch {
  if (watch.failure !== null) {
    return watch;
  }

  if (command.type === "dispatchDrone" && !canDispatchDrone(watch)) {
    return watch;
  }

  const draft = clone(watch);

  switch (command.type) {
    case "toggleDoor": {
      const door = draft.doors[command.doorId];

      door.open = !door.open;

      break;
    }
    case "toggleRoomPower": {
      const room = draft.rooms[command.roomId];

      room.powered = !room.powered;

      break;
    }
    case "dispatchDrone": {
      launchDrone(draft);

      break;
    }
  }

  return draft;
}
