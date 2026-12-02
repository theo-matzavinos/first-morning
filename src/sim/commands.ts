import type { BayId } from "./bays";
import { clone } from "./clone";
import type { DoorId, RoomId } from "./deck";
import { canDispatchDrone, launchDrone } from "./drones";
import { canSwitchModule } from "./modules";
import type { Watch } from "./watch";

export type Command =
  | { type: "toggleDoor"; doorId: DoorId }
  | { type: "toggleRoomPower"; roomId: RoomId }
  // Only a built module that draws power has a switch.
  | { type: "toggleModulePower"; bayId: BayId }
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

  if (command.type === "toggleModulePower" && !canSwitchModule(watch, command.bayId)) {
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
    case "toggleModulePower": {
      draft.modulePower[command.bayId] = !draft.modulePower[command.bayId];

      break;
    }
    case "dispatchDrone": {
      launchDrone(draft);

      break;
    }
  }

  return draft;
}
