import { prefersReducedMotion } from '../core/motion.js';

const CONFETTI_COLORS = ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa'];

function random(min, max) {
  return min + Math.random() * (max - min);
}

/** Short-lived effects: hot-metal sparks, glows and smoke (CSS), splashes (ripple sprites), confetti. */
// The game's colours for a spot burst: gold and navy first, then bright pops.
const BURST_COLORS = ['#ffc83d', '#2d69ad', '#ffffff', '#43c06b', '#ffb000', '#ff7a3d', '#3aa6ff', '#ff5fa2'];

export function createConstructionFx({ fxLayer }) {
  function spawn(className, x, y, { tag = 'div', src, lifetime = 1000, vars = {} } = {}) {
    const element = document.createElement(tag);
    element.className = className;
    if (src) {
      element.src = src;
      element.alt = '';
      element.draggable = false;
    }
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    for (const [name, value] of Object.entries(vars)) element.style.setProperty(name, value);
    fxLayer.appendChild(element);
    setTimeout(() => element.remove(), lifetime);
    return element;
  }

  /**
   * Real hot-metal sparks: tiny white-hot points thrown up and out that arc over and fall under gravity,
   * cooling from white to orange as they fly. Each spark is two layers: the outer one carries the
   * sideways drift at a steady speed, the inner one rises then falls (an eased up-and-down = a parabola).
   */
  function sparkShower(x, y, { count = 12, spread = 1, power = 1 } = {}) {
    for (let i = 0; i < count; i += 1) {
      const angle = (-90 + random(-85, 85) * spread) * (Math.PI / 180);   // mostly upward, fanned out wide
      const speed = random(70, 160) * power;
      const ms = random(520, 900);
      const outer = spawn('fx-spark-x', x, y, {
        lifetime: ms + 60,
        vars: { '--dx': `${(Math.cos(angle) * speed).toFixed(1)}px`, '--ms': `${ms.toFixed(0)}ms` },
      });
      const dot = document.createElement('i');
      dot.className = 'fx-spark-dot';
      dot.style.setProperty('--up', `${(Math.sin(angle) * speed * 0.55).toFixed(1)}px`);
      dot.style.setProperty('--fall', `${random(45, 95).toFixed(0)}px`);
      dot.style.setProperty('--size', `${random(3, 6).toFixed(1)}px`);
      outer.appendChild(dot);
    }
  }

  return {
    /** A few sparks where a beam is fixed in place (no sticker, no twinkle). */
    sparks(x, y, { small = false } = {}) {
      if (prefersReducedMotion()) return;
      spawn('fx-weld-core fx-weld-core--small', x, y, { lifetime: 320 });
      sparkShower(x, y, { count: small ? 4 : 7, power: small ? 0.6 : 0.8 });
    },
    /**
     * The fit: a weld at a joint. A small white-hot point, the joint glowing yellow then cooling to orange,
     * a shower of falling sparks and a thin wisp of smoke. Transform/opacity only.
     */
    weld(x, y) {
      if (prefersReducedMotion()) {
        spawn('fx-weld-glow fx-weld-glow--still', x, y, { lifetime: 600 });
        return;
      }
      spawn('fx-weld-core', x, y, { lifetime: 320 });
      spawn('fx-weld-glow fx-weld-glow--hot', x, y, { lifetime: 700 });
      spawn('fx-weld-glow fx-weld-glow--warm', x, y, { lifetime: 1300 });
      sparkShower(x, y, { count: 13 });
      setTimeout(() => spawn('fx-smoke', x + random(-6, 6), y - 6, { lifetime: 1500 }), 140);
    },
    /**
     * A welder's arc held at (x, y) for `ms`: a white-blue point flickering at the torch tip, its light thrown on
     * the steel and the welder, sparks spraying from it and falling, curls of smoke; when it stops, the fresh bead
     * glows orange as it cools. `sputter`: the weld will not take, the arc spits and drops out, a puff of smoke.
     */
    arc(x, y, { ms = 1100, sputter = false } = {}) {
      if (prefersReducedMotion()) {
        spawn('fx-weld-glow fx-weld-glow--still', x, y, { lifetime: 600 });
        return;
      }
      const flicker = sputter ? ' fx-arc--sputter' : '';
      spawn(`fx-arc-light${flicker}`, x, y, { lifetime: ms });
      spawn(`fx-arc-core${flicker}`, x, y, { lifetime: ms });
      const spray = setInterval(() => sparkShower(x, y, { count: sputter ? 1 : 3, power: 0.75 }), sputter ? 150 : 75);
      const smoke = setInterval(() => spawn('fx-smoke', x + random(-5, 5), y - 4, { lifetime: 1500 }), 420);
      setTimeout(() => {
        clearInterval(spray);
        clearInterval(smoke);
        if (sputter) {
          spawn('fx-smoke', x, y - 6, { lifetime: 1500 });
          return;
        }
        spawn('fx-weld-glow fx-weld-glow--warm', x, y, { lifetime: 1300 });
      }, ms);
    },
    /** Comic cartoon puff: three round cloud lobes that burst outward from a point and fade. */
    puff(x, y, { drift = 0 } = {}) {
      if (prefersReducedMotion()) return;
      const element = spawn('fx-puff', x, y, { lifetime: 760, vars: { '--drift': `${drift}px` } });
      element.innerHTML = '<i></i><i></i><i></i><i></i>';
    },
    dust(x, y) {
      if (prefersReducedMotion()) return;
      spawn('fx-dust', x + random(-14, 14), y + random(-6, 6), { lifetime: 800 });
    },
    splash(x, y) {
      spawn('fx-ripple', x, y, { tag: 'img', src: 'assets/images/fx/ripple-1.png', lifetime: 1000 });
      setTimeout(() => spawn('fx-ripple', x + random(-20, 20), y + 6, { tag: 'img', src: 'assets/images/fx/ripple-2.png', lifetime: 1000 }), 140);
      if (prefersReducedMotion()) return;
      for (let i = 0; i < 7; i += 1) {
        spawn('fx-drop', x + random(-30, 30), y - 6, { lifetime: 800, vars: { '--dx': `${random(-34, 34)}px` } });
      }
    },
    /** Spot confetti: paper bits, dots and stars thrown up out of one point (a frame locks in), falling back. */
    burst(x, y, { count = 30, spread = 190 } = {}) {
      if (prefersReducedMotion()) return;
      const shapes = ['', '', 'fx-bit--dot', 'fx-bit--star'];
      for (let i = 0; i < count; i += 1) {
        const bit = document.createElement('i');
        bit.className = `fx-bit ${shapes[i % shapes.length]}`;
        const paper = !bit.className.includes('--');
        const w = paper ? random(10, 15) : random(11, 17);
        bit.style.cssText = `left:${x}px;top:${y}px;width:${w.toFixed(1)}px;height:${(paper ? random(16, 24) : w).toFixed(1)}px;background:${BURST_COLORS[i % BURST_COLORS.length]}`;
        fxLayer.appendChild(bit);
        const angle = -Math.PI / 2 + random(-1.35, 1.35);
        const dist = spread * random(0.5, 1.1);
        const dx = Math.cos(angle) * dist;
        const dy = Math.sin(angle) * dist;
        const spin = random(-600, 600);
        bit.animate([
          { transform: 'translate(-50%, -50%) scale(0.3)', opacity: 1 },
          { transform: `translate(calc(-50% + ${(dx * 0.85).toFixed(1)}px), calc(-50% + ${(dy * 0.85).toFixed(1)}px)) rotate(${(spin / 2).toFixed(0)}deg)`, opacity: 1, offset: 0.35 },
          { transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${(dy + spread).toFixed(1)}px)) rotate(${spin.toFixed(0)}deg) scale(0.7)`, opacity: 0 },
        ], { duration: random(900, 1300), easing: 'cubic-bezier(0.15, 0.75, 0.35, 1)', fill: 'forwards' }).onfinish = () => bit.remove();
      }
    },
    confetti(count = 110) {
      if (prefersReducedMotion()) return;
      for (let i = 0; i < count; i += 1) {
        const piece = spawn('fx-confetti', random(0, 1920), -30, {
          lifetime: 6200,
          vars: { '--dur': `${random(2600, 4400)}ms`, '--delay': `${random(0, 1600)}ms` },
        });
        piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
        piece.style.transform = `rotate(${random(0, 360)}deg)`;
      }
    },
    clear() {
      fxLayer.replaceChildren();
    },
  };
}
