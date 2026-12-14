# Crane controls: asset prompt

All four control caps come from one Figma AI image (`generate_image`, gpt-image-2.5-flare, 1024 x 1024, on flat
magenta), keyed out and cut square in code (each 336 x 336, transparent). The icons and words on them are drawn
live in code (js/core/control-art.js), white with a navy outline.

| File (assets/images/ui) | Cap colour | Used for | Drawn at (stage px) |
| --- | --- | --- | --- |
| `ctl-key-yellow.png` | yellow | the four direction keys | 124 |
| `ctl-action-orange.png` | orange | PICK, and DROP before the frame is on its spot | 216 |
| `ctl-action-green.png` | green | DROP when the frame stands on the spot | 216 |
| `ctl-action-grey.png` | grey, sunk | the action key while it can do nothing | 216 |

On every cap the face (above the lip) is centred at 46 % of the art's height (`FACE_Y`).

## Prompt

> Mobile game UI asset sheet: a 2 by 2 grid of four separate, identical-shape, large round push buttons, each
> centred in its own quarter of the image with wide empty space around it, on a perfectly flat solid pure magenta
> (#FF00FF) background with no gradient, no floor, no cast shadow on the background. Stylized 3D cartoon render in
> the style of a premium animated-film kids' game, toy-like and chunky. Each button is seen straight from the
> front: a glossy domed circular cap with a smooth vertical gradient (lighter at the top, richer at the bottom), a
> big soft white gloss highlight shaped like a wide pill across the upper third, a thick darker lip of the same hue
> showing as a band under the lower edge so the button looks raised and pushable, and a thick clean deep navy
> (#14305c) outline around the whole button including the lip. Completely blank faces: no text, no letters, no
> icons, no symbols. No bezel, no ring, no frame, no bolts, no screws, no rim decoration. Top-left button: sunny
> construction yellow (#FFC21A) with an orange-amber lip. Top-right button: bright tangerine orange (#FF7A1A) with
> a deep red-orange lip. Bottom-left button: fresh bright green (#3CCB4A) with a deep green lip. Bottom-right
> button: flat matte cool grey (#A3ACB8), pressed down low with only a very thin lip and no gloss highlight,
> looking disabled.
