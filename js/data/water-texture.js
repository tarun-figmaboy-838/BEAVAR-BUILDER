/**
 * The canal backdrop's water band, re-sampled by the moving-water shader (js/gameplay/water.js).
 * The pixels live in two small scripts loaded after start, so they never delay the first screen: AVIF where the
 * browser decodes it (probe below), else lossless WebP. Each holds a data URL (file:// safe for WebGL).
 */
export const WATER_TEXTURE = Object.freeze({
  top: 475.00,          // stage px where the band starts
  height: 605.00,       // stage px the band covers
  scripts: Object.freeze({
    avif: 'assets/images/background/water-texture.avif.js',
    webp: 'assets/images/background/water-texture.webp.js',
  }),
  avifProbe: 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAHAAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAJG1kYXQSAAoFGAAGBCAyERgACiiihAAAsAxh/Dpbow+A',
});
