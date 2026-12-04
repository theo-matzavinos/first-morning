import { eachRoom, type RoomId } from "./deck";
import { isRoomTripped } from "./fault";
import type { Watch } from "./watch";

// The damage a room and a ship system can carry. The ray (ray.ts) leaves some
// rooms offline; a generation turn repairs them through the refit queue, and
// a watch only reads their condition. An offline or repairing room is
// unpowered all watch, as if switched off for good: it still holds air and
// crew can cross it, but it tops up nothing and serves no need.

export type RoomCondition =
  | { status: "online" }
  | { status: "offline" }
  // Planned in a generation turn and built over the following years; progress
  // is the work done so far, up to REPAIR_WORK.
  | { status: "repairing"; progress: number };

// The work a room repair takes, half a module's (a module is 1): a whole turn
// for one journeyman engineer at refit.ts's rate. Here so a watch can say how
// far a repair has come; the generation turn's REPAIR (refit.ts) prices it.
export const REPAIR_WORK = 0.5;

// The ship systems the ray damages. Navigation comes back when a generation
// turn restores its record through the archive; the drive is repaired in the
// work queue, like a room. Until navigation works the distance to the star is
// unknown; until the drive works every turn coasts.
export type SystemId = "drive" | "navigation";

export type SystemCondition =
  | { status: "working" }
  | { status: "damaged" }
  // The drive's repair, planned in a generation turn and built over the
  // following years; progress is the work done so far, up to DRIVE_WORK.
  | { status: "repairing"; progress: number };

// The work the drive's repair takes: half a module's, like a room's.
export const DRIVE_WORK = 0.5;

export function isWorking(condition: SystemCondition): boolean {
  return condition.status === "working";
}

export function isOnline(condition: RoomCondition): boolean {
  return condition.status === "online";
}

export function onlineRooms(): Record<RoomId, RoomCondition> {
  return eachRoom(() => ({ status: "online" }));
}

// An online room has a power switch; an offline or repairing one stays off.
export function canSwitchRoom(watch: Watch, roomId: RoomId): boolean {
  return isOnline(watch.roomCondition[roomId]);
}

// The switch flips: the room has one, and no fault holds it tripped (fault.ts).
// The power button and `issue` share it.
export function canToggleRoomPower(watch: Watch, roomId: RoomId): boolean {
  return canSwitchRoom(watch, roomId) && !isRoomTripped(watch, roomId);
}
