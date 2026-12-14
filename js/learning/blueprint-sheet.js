/**
 * The blueprint's own drawing, under everything on the sheet: an engineer's double border with zone marks
 * (columns 1-8, rows A-D, as on any construction drawing), and a few faint construction sketches in the
 * margins (a truss elevation, a bolted gusset detail with its centre lines, a north arrow, a steel I-beam
 * section, a title block and a scale bar). White line work on the blue page, quiet enough never to compete
 * with the lesson. Pure markup in card px; nothing here moves or takes input.
 */
const ZONE_COLUMNS = 8;
const ZONE_ROWS = ['A', 'B', 'C', 'D'];
const OUTER = 14;          // the border's outer line, in from the paper's edge
const INNER = 26;          // its inner line: the zone marks sit in the band between the two

const round = (n) => Math.round(n * 10) / 10;

function zoneMarks(width, height) {
  const marks = [];
  const names = [];
  const innerW = width - 2 * INNER;
  const innerH = height - 2 * INNER;
  const middle = (OUTER + INNER) / 2;
  for (let c = 0; c <= ZONE_COLUMNS; c += 1) {
    const x = round(INNER + (innerW * c) / ZONE_COLUMNS);
    if (c > 0 && c < ZONE_COLUMNS) marks.push(`M${x} ${OUTER}V${INNER}M${x} ${height - INNER}V${height - OUTER}`);
    if (c < ZONE_COLUMNS) {
      const cx = round(INNER + (innerW * (c + 0.5)) / ZONE_COLUMNS);
      for (const y of [middle, height - middle]) names.push(`<text class="ws-sheet__zone-name" x="${cx}" y="${y}">${c + 1}</text>`);
    }
  }
  ZONE_ROWS.forEach((row, r) => {
    const y = round(INNER + (innerH * (r + 1)) / ZONE_ROWS.length);
    if (r < ZONE_ROWS.length - 1) marks.push(`M${OUTER} ${y}H${INNER}M${width - INNER} ${y}H${width - OUTER}`);
    const cy = round(INNER + (innerH * (r + 0.5)) / ZONE_ROWS.length);
    for (const x of [middle, width - middle]) names.push(`<text class="ws-sheet__zone-name" x="${x}" y="${cy}">${row}</text>`);
  });
  return `<path class="ws-sheet__zone" d="${marks.join('')}"/>${names.join('')}`;
}

/** Top left: a Warren truss elevation on its two bearings, with its overall dimension under it. */
function trussSketch() {
  const bottom = [44, 99, 154, 209, 264];
  const top = [71.5, 126.5, 181.5, 236.5];
  let zig = `M${bottom[0]} 118`;
  top.forEach((x, i) => { zig += `L${x} 72L${bottom[i + 1]} 118`; });
  const nodes = [...bottom.map((x) => [x, 118]), ...top.map((x) => [x, 72])]
    .map(([x, y]) => `<circle class="is-fine" cx="${x}" cy="${y}" r="2.6"/>`).join('');
  return `<g class="ws-sheet__sketch">
    <path d="M44 118H264M71.5 72H236.5${zig}"/>${nodes}
    <path class="is-fine" d="M44 118l-7 10h14zM264 118l-7 10h14z"/>
    <path class="is-fine" d="M44 134H264M44 129v10M264 129v10M50 131l-6 3 6 3M258 131l6 3-6 3"/>
  </g>`;
}

/** Top right: a bolted gusset plate (centre lines through it, six bolts on a pitch circle, a leader), and a north arrow. */
function gussetSketch() {
  const cx = 1404;
  const cy = 86;
  const bolts = [0, 1, 2, 3, 4, 5].map((k) => {
    const a = (Math.PI / 3) * k + Math.PI / 6;
    return `<circle class="is-fine" cx="${round(cx + 20 * Math.cos(a))}" cy="${round(cy + 20 * Math.sin(a))}" r="4.5"/>`;
  }).join('');
  return `<g class="ws-sheet__sketch">
    <circle cx="${cx}" cy="${cy}" r="34"/><circle class="is-fine" cx="${cx}" cy="${cy}" r="20"/>${bolts}
    <path class="is-fine is-dash" d="M${cx - 46} ${cy}H${cx + 46}M${cx} ${cy - 46}V${cy + 46}"/>
    <path class="is-fine" d="M${cx + 24} ${cy - 24}L${cx + 58} ${cy - 50}H${cx + 92}"/>
    <circle class="is-fine" cx="1534" cy="92" r="17"/>
    <path class="is-solid" d="M1534 70l6.5 27-6.5-5-6.5 5z"/>
  </g>`;
}

/** Bottom left: a steel I-beam section with its depth and width dimensioned. */
function beamSketch() {
  return `<g class="ws-sheet__sketch">
    <path d="M58 708H118V716H92V768H118V776H58V768H84V716H58Z"/>
    <path class="is-fine" d="M132 708V776M127 708h10M127 776h10M58 790H118M58 785v10M118 785v10"/>
    <path class="is-fine is-dash" d="M88 698V786"/>
  </g>`;
}

/** Bottom right: the drawing's title block (ruled, left blank) and a scale bar. */
function titleBlockSketch(width, height) {
  const x = width - INNER - 180;
  const y = height - INNER - 56;
  return `<g class="ws-sheet__sketch">
    <path d="M${x} ${y}h180v56h-180z"/>
    <path class="is-fine" d="M${x} ${y + 20}h180M${x} ${y + 38}h180M${x + 64} ${y}v56M${x + 128} ${y + 20}v36"/>
    <path class="is-fine" d="M${x} ${y - 16}h120M${x} ${y - 21}v10M${x + 120} ${y - 21}v10"/>
    <path class="is-solid" d="M${x} ${y - 19}h20v6h-20zM${x + 40} ${y - 19}h20v6h-20zM${x + 80} ${y - 19}h20v6h-20z"/>
  </g>`;
}

/** The sheet's markup, for a card `width` x `height` (card px). */
export function blueprintSheetSvg(width, height) {
  return `<svg class="workshop__sheet" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false">
    <rect class="ws-sheet__frame" x="${OUTER}" y="${OUTER}" width="${width - 2 * OUTER}" height="${height - 2 * OUTER}"/>
    <rect class="ws-sheet__frame ws-sheet__frame--inner" x="${INNER}" y="${INNER}" width="${width - 2 * INNER}" height="${height - 2 * INNER}"/>
    ${zoneMarks(width, height)}
    ${trussSketch()}${gussetSketch()}${beamSketch()}${titleBlockSketch(width, height)}
  </svg>`;
}
