/**
 * Stage-space layout constants (1920 x 1080 master composition).
 * CSS mirrors the structural values in styles/tokens.css.
 */
export const STAGE = Object.freeze({ width: 1920, height: 1080, centerX: 960, centerY: 540 });

/** The kit's tower crane, standing on the left quay; the jib is tiled across the canal. Kit pixels × KIT_SCALE. */
export const KIT_SCALE = 0.68;
export const CRANE_RIG = Object.freeze({
  /** The tower is the kit sprite cut in three, with extra mast sections so the jib runs along the top edge. */
  tower: Object.freeze({
    left: -140,
    top: 15.5,
    width: 148.5,
    topSrc: 'assets/images/crane-kit/tower-top.png', topHeight: 318.2,
    mastSrc: 'assets/images/crane-kit/tower-mast-v2.png', mastHeight: 92.3, mastSections: 6,
    baseSrc: 'assets/images/crane-kit/tower-base-v2.png', baseHeight: 136,
  }),
  jibTile: Object.freeze({ src: 'assets/images/crane-kit/jib-tile-v2.png', width: 83, height: 82 }),
  jibStartX: 172,
  jibTiles: 22,
  jibTip: Object.freeze({ src: 'assets/images/crane-kit/jib-tip-v2.png', width: 102.5, height: 82 }),
  trolley: Object.freeze({ src: 'assets/images/crane-kit/trolley-v2.png', width: 200, height: 98.4, top: -0.8 }),
  /**
   * The operator cabin (art 600 x 546, shown at 300 x 273), hung under the jib on a steel mount, its
   * dark back plate over the mast lattice and its roof beacon clear of the jib. `operator-cabin-seatless`
   * is the supplied cabin with its dashboard painted out: the operator's own joystick box is the control.
   */
  cabin: Object.freeze({ src: 'assets/images/crane-v2/operator-cabin-seatless.png', frontSrc: 'assets/images/crane-v2/operator-cabin-front-v2.png', left: -12.1, top: 94, width: 300, height: 273 }),   // body flush with the screen's left edge
  /** Steel mount from the jib down to the cabin's back plate. */
  cabinMount: Object.freeze({ left: 132, top: 92, width: 38, height: 42 }),
  /** The seated operator (2 x 2 atlas cells): back against the seat back, feet and joystick box on the cab floor. */
  cabWindow: Object.freeze({ left: 23, top: 165.4, width: 170.7, height: 170.7 }),   // the operator sits on the seat (his joystick box on a floor post)
  /** A glow centred on the beacon painted on the cab roof; it pulses while the crane moves. */
  cabBeacon: Object.freeze({ left: -6.3, top: 63.5, size: 90 }),
  claw: Object.freeze({
    states: Object.freeze([
      Object.freeze({ id: 'open', src: 'assets/images/crane-kit/claw-open-v2.png', width: 169, height: 198 }),
      Object.freeze({ id: 'half', src: 'assets/images/crane-kit/claw-half-v2.png', width: 126, height: 198 }),
      Object.freeze({ id: 'closed', src: 'assets/images/crane-kit/claw-closed-v2.png', width: 92, height: 198 }),
    ]),
  }),
});

export const CRANE_LAYOUT = Object.freeze({
  pivotY: 93.7,         // where the cable leaves the trolley's sheave: the pendulum pivot
  minX: 330,
  maxX: 1690,
  homeX: 1660,
  parkX: 1660,
  restY: 236,         // claw top when fully raised: below the task sign, so the claw is never hidden behind it
  maxY: 760,           // claw top when fully lowered: reaches the apex of the flattest frame
  maxSpeed: 500,       // px per second along the jib (empty hook)
  carrySpeed: 400,     // px per second with a frame on the hook: it feels heavier
  hoistSpeed: 460,     // px per second up/down (scripted: the claw's height is automatic)
  depthSpeed: 0.55,    // depth units per second with UP / DOWN (0 = over the yard, 1 = over the bridge deck)
  pickDepthReach: 0.08,  // the claw can only pick while it is this close to the yard's plane
  gripOffsetY: 176,    // distance from claw top to the point held between the jaws
  clawHeight: 198,
  optionTolerance: 72, // horizontal forgiveness when picking
  homeTolerance: 72,   // horizontal forgiveness when returning a frame to its slot
});

export const PLATFORM_LAYOUT = Object.freeze({
  src: 'assets/images/bridge/yard-platform-v2.png', // the floating steel work pontoon (1901 x 320 art)
  left: 380,           // 1160 px wide, centred on the stage: leaves room for the large direction pad
  top: 896,
  width: 1160,
  deckLeft: 483,       // usable plate surface (inside the yellow end caps)
  deckRight: 1437,
  slotXs: Object.freeze([632, 960, 1288]),
  baseY: 950,          // where frames stand: centred on the grey plate
  pileXs: Object.freeze([561, 780, 951, 1149, 1355]),   // the yard frames, evenly spaced on the plate
  pileBaseY: 950,
  optionScale: 1,
  pileScale: 0.72,
});

/**
 * The control pad (bottom-left): four arrow keys on a cross plate, PICK in its centre socket.
 * 280 px keeps the pad clear of the yard platform's left end cap (x 310). DROP sits bottom-right.
 * A tap holds its direction at least `tapMs`, so a quick tap is a small, controlled nudge.
 */
export const CONTROLS_LAYOUT = Object.freeze({
  padSize: 280,
  tapMs: 120,
});

export const WATER_LINE_Y = 761;   // the canal's waterline at the bridge's depth (piers, quay corners)

/**
 * The bridge deck (sliced art): a thick concrete slab (road on top, a pale 40 px front face) spanning the canal between the two stone
 * abutments' inner corners (x 224 / 1696 in the backdrop). The abutments' tops are level with its road surface and
 * carry the same road slab on to the stage edges, so the road runs straight off the bridge onto land.
 * Art rows: slab top 316, frame-standing line 370 (the slab's front edge), slab bottom 478. The navy truss stands on it,
 * so the steel reads against pale concrete (a navy girder under a navy truss merged into one flat band).
 */
export const DECK_LAYOUT = Object.freeze({
  x1: 224, x2: 1696,
  scale: 0.37,
  art: Object.freeze({ top: 316, stand: 370, beamBottom: 478 }),   // slab top, front edge (frames stand), slab bottom (712 on stage)
  /** The deck ends flush at the abutments' corners, where the same road slab carries on (painted on the backdrop):
   *  so its end sections are plain girder sections, with no end cap or bearing standing up on the corner. */
  left: Object.freeze({ src: 'assets/images/bridge/deck-tile-v2.png', width: 224, height: 162 }),
  tile: Object.freeze({ src: 'assets/images/bridge/deck-tile-v2.png', width: 224, height: 162 }),
  right: Object.freeze({ src: 'assets/images/bridge/deck-tile-v2.png', width: 224, height: 162 }),
})

/** The three square concrete piers in the canal, carrying the slab under the truss's bottom-chord nodes B1, the centre and B4.
 *  Each shows its side face toward the canal's centre line (the right one mirrored); the middle one is seen head-on. */
export const PIER_LAYOUT = Object.freeze({
  src: 'assets/images/bridge/pier-v2.png', srcFront: 'assets/images/bridge/pier-front.png', artWidth: 276, artHeight: 450,
  xs: Object.freeze([440, 960, 1480]), width: 92, topY: 712,      // pressed to the slab's underside (no bearing gap)
  waterY: 761,          // the waterline at the deck's depth: below it the concrete fades into the canal
})
