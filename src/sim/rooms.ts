import { eachRoom, type RoomId } from "./deck";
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

// The ship systems the ray damages. P3 only marks them; their repair and what
// they gate come later.
export type SystemId = "drive" | "navigation";

export type SystemCondition = "working" | "damaged";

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
