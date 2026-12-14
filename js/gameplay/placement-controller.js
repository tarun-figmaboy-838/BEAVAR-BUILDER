import { CRANE_LAYOUT } from '../data/layout.js';
import { BRIDGE_GEOMETRY, stageById } from '../data/bridge-geometry.js';
import { frontToScreen } from './depth-projection.js';

/** The load counts as out over the bridge from this depth (0 = over the yard, 1 = over the deck). */
export const BRIDGE_DEPTH = 0.95;

/**
 * Tolerances in stage px, each with a floor in CSS px so a small screen is never fussier than a large one
 * (`cssScale` = CSS px per stage px: on a phone 60 stage px are only about 20 px of glass).
 *   pick: the hook is over a frame's top corner (x) and inside the corridor above it (y)
 *   place: the carried frame's centre is over the spot (x) and its foot is on the deck (y)
 */
const PICK = Object.freeze({ x: 60, minCssX: 22, above: 110, minCssAbove: 34, below: 30, margin: 24 });
const PLACE = Object.freeze({ x: 40, minCssX: 14, y: 16, minCssY: 6 });

const reach = (stagePx, minCss, cssScale) => Math.max(stagePx, minCss / Math.max(cssScale, 0.05));

/**
 * Where the crane must be to seat `carried` with its centroid over stage x `spotX`, when the load is
 * drawn at `scale`: the trolley x, and the claw-top y that stands the frame's foot on the road.
 */
export function bridgeSeatTarget(carried, spotX, scale) {
  const centroidFromGrab = (carried.centroid[0] - carried.grabX * carried.width) * scale;
  const footBelowClawTop = (CRANE_LAYOUT.gripOffsetY - carried.grabY + 2 + carried.baseOffset) * scale;
  return { x: spotX - centroidFromGrab, y: BRIDGE_GEOMETRY.deckY - footBelowClawTop };
}

/** Where the carried frame is on stage: its centre x, the line it would stand on, and its drawn scale. */
export function loadOnStage(carried, { x, y, depth }) {
  const claw = frontToScreen({ x, y, z: depth });
  return {
    centreX: claw.x + (carried.centroid[0] - carried.grabX * carried.width) * claw.scale,
    footY: claw.y + (CRANE_LAYOUT.gripOffsetY - carried.grabY + 2 + carried.baseOffset) * claw.scale,
    scale: claw.scale,
  };
}

/**
 * The one place that decides whether the hook can pick a frame and whether a carried frame can be placed.
 * The highlight, the green spot and the action button all read these two predicates, so they can never
 * disagree. Every target is computed from the frame's own geometry (grab corner, centroid, foot) and the
 * bridge geometry, never from fixed screen positions.
 */
export function createPlacementController({ triangles, cssScale = () => 1 }) {
  let activeStage = null;

  return {
    setActiveStage(stageId) {
      activeStage = stageById(stageId);
    },
    get activeStage() {
      return activeStage;
    },
    /** The crane position that seats `carried` on the active task's spot (see bridgeSeatTarget). */
    bridgeTarget(carried, scale) {
      return bridgeSeatTarget(carried, activeStage.socket.x, scale);
    },
    /**
     * With an empty hook at `position` { x, y (claw top), depth }:
     *   option  the frame PICK would lift now, or null. It is the frame whose top corner is nearest the hook,
     *           within reach sideways, with the hook's grip inside the corridor above that corner; when a
     *           second frame is almost as near, none is chosen (never the wrong neighbour), and a tie goes
     *           to the lower slot, so the result never depends on timing.
     *   over    the frame the hook is over sideways (even when it is still too high or too low), or null
     *   gap     how far the hook's grip is above that frame's top corner (stage px; negative: below it)
     */
    pickState({ x, y, depth = 0 }) {
      if (depth > CRANE_LAYOUT.pickDepthReach) return { option: null, over: null, gap: 0 };
      const scale = cssScale();
      const reachX = reach(PICK.x, PICK.minCssX, scale);
      const ranked = triangles.allOptions()
        .map((option) => ({ option, grab: triangles.grabPointOf(option) }))
        .map((entry) => ({ ...entry, distance: Math.abs(x - entry.grab.x) }))
        .sort((a, b) => a.distance - b.distance || a.option.slotIndex - b.option.slotIndex);
      const [best, second] = ranked;
      if (!best || best.distance > reachX) return { option: null, over: null, gap: 0 };
      if (second && second.distance - best.distance < PICK.margin) return { option: null, over: null, gap: 0 };
      const gap = best.grab.y - (y + CRANE_LAYOUT.gripOffsetY);
      const inCorridor = gap <= reach(PICK.above, PICK.minCssAbove, scale) && gap >= -PICK.below;
      return { option: inCorridor ? best.option : null, over: best.option, gap };
    },
    /**
     * With `carried` on the hook at `position`:
     *   overBridge  the load is out over the deck (it can be let go)
     *   overSpot    its centre is over the active spot
     *   onDeck      its foot is down on the road
     *   ready       all three: this is the only thing that turns the spot and DROP green. It says the frame
     *               can physically be set down here, never whether it is the right triangle.
     *   dx, dy      how far the centre is from the spot and the foot above the deck (stage px)
     */
    placeState(carried, position) {
      const none = { overBridge: false, overSpot: false, onDeck: false, ready: false, dx: 0, dy: 0 };
      if (!carried || !activeStage) return none;
      const overBridge = position.depth >= BRIDGE_DEPTH;
      if (!overBridge) return none;
      const scale = cssScale();
      const load = loadOnStage(carried, position);
      const dx = load.centreX - activeStage.socket.x;
      const dy = BRIDGE_GEOMETRY.deckY - load.footY;
      const overSpot = Math.abs(dx) <= reach(PLACE.x, PLACE.minCssX, scale);
      const onDeck = Math.abs(dy) <= reach(PLACE.y, PLACE.minCssY, scale);
      return { overBridge, overSpot, onDeck, ready: overSpot && onDeck, dx, dy };
    },
  };
}
