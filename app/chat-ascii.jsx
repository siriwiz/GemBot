import { useEffect, useRef } from "react";

const spacing = 5;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (from, to, amount) => from + (to - from) * amount;
const palettes = {
  light: ["#d3d3d3", "#b9b9b9", "#a1a1a1", "#838383", "#696969"],
  dark: ["#292929", "#3c3c3c", "#575757", "#787878", "#9b9b9b"],
};

function noise(x, y) {
  const seed = Math.imul(x + 17, 73856093) ^ Math.imul(y + 31, 19349663);
  const mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
}

function drawPrismMask(ctx, w, h, compact) {
  const radius = Math.min(w * (compact ? .255 : .135), h * .145, 27);
  const centerX = Math.min(w * (compact ? .77 : .87), w - radius * 1.08);
  const centerY = compact ? h * .86 : h * .80;
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(-.17);
  ctx.scale(radius, radius);

  const outer = new Path2D();
  outer.moveTo(-.14, -.82);
  outer.quadraticCurveTo(0, -1.04, .15, -.81);
  outer.lineTo(.81, .46);
  outer.quadraticCurveTo(.93, .67, .66, .68);
  outer.lineTo(-.7, .68);
  outer.quadraticCurveTo(-.94, .67, -.81, .43);
  outer.closePath();

  const facets = new Path2D();
  facets.moveTo(0, -.94);
  facets.lineTo(-.02, .13);
  facets.lineTo(.77, .64);
  facets.moveTo(-.02, .13);
  facets.lineTo(-.78, .62);

  const tone = ctx.createLinearGradient(-.86, -.72, .66, .64);
  tone.addColorStop(0, "#ffffff2e");
  tone.addColorStop(.46, "#ffffff8f");
  tone.addColorStop(1, "#fff");
  ctx.strokeStyle = tone;
  ctx.lineJoin = "round";
  ctx.lineWidth = .13;
  ctx.stroke(outer);
  ctx.lineWidth = .085;
  ctx.stroke(facets);
  ctx.restore();
}

function centralClearance(x, y, compact) {
  // Leave a transparent area around the welcome and composer in both themes.
  const width = compact ? .58 : .385;
  const height = compact ? .26 : .235;
  const distance = Math.hypot((x - .5) / width, (y - .485) / height);
  return clamp((distance - 1) * 2.5, 0, 1);
}

function buildParticles(width, height) {
  const mask = document.createElement("canvas");
  const columns = Math.max(1, Math.ceil(width / spacing));
  const rows = Math.max(1, Math.ceil(height / spacing));
  const compact = width < 640;
  mask.width = columns;
  mask.height = rows;
  const ctx = mask.getContext("2d", { willReadFrequently: true });
  drawPrismMask(ctx, columns, rows, compact);
  const image = ctx.getImageData(0, 0, columns, rows).data;
  const particles = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const u = col / columns;
      const v = row / rows;
      const clearance = centralClearance(u, v, compact);
      if (clearance <= .12) continue;
      const chance = noise(col, row);
      const prism = image[(row * columns + col) * 4 + 3] / 255;
      const arc = .16 + .24 * Math.cos((u + .03) * 4.3);
      const upper = Math.max(0, 1 - Math.abs(v - arc) / .118) * Math.max(0, 1 - u * 1.32);
      const lower = Math.max(0, 1 - Math.abs(v - (.99 - .25 * u ** 2)) / .17) * u;
      const haze = Math.max(upper, lower);
      const density = Math.max(prism * 1.37, haze * .52 + .018) * clearance;
      if (chance >= density) continue;

      const jitter = prism > .14 ? 1.1 : 3.4;
      particles.push({
        x: (col + .5) * spacing + (noise(col + 811, row) - .5) * jitter,
        y: (row + .5) * spacing + (noise(col, row + 877) - .5) * jitter,
        tone: prism > .14 ? 1 + Math.floor(prism * 3.95) : Number(haze > .49 && chance < .12),
        cross: prism > .38 && noise(col + 941, row + 921) > .81,
      });
    }
  }
  return particles;
}

function paint(ctx, width, height, particles, pointer, palette) {
  ctx.clearRect(0, 0, width, height);
  const paths = palette.map(() => new Path2D());
  const reach = width < 640 ? 72 : 111;
  for (const particle of particles) {
    let { x, y } = particle;
    let moved = 0;
    if (pointer.energy > 0) {
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      if (Math.abs(dx) < reach && Math.abs(dy) < reach) {
        const distance = Math.hypot(dx, dy);
        if (distance < reach) {
          const falloff = 1 - distance / reach;
          moved = falloff ** 2 * pointer.energy;
          const scale = moved * 22 / Math.max(distance, 4);
          x += dx * scale;
          y += dy * scale;
          if (centralClearance(x / width, y / height, width < 640) <= .12) continue;
        }
      }
    }

    const path = paths[particle.tone];
    const left = Math.round(x);
    const top = Math.round(y);
    if (particle.cross && moved < .19) {
      path.rect(left - 1, top, 3, 1);
      path.rect(left, top - 1, 1, 3);
    } else {
      const size = particle.tone >= 3 && moved < .19 ? 2 : 1;
      path.rect(left, top, size, size);
    }
  }
  paths.forEach((path, index) => {
    ctx.fillStyle = palette[index];
    ctx.fill(path);
  });
}

export function ChatAscii() {
  const canvas = useRef(null);

  useEffect(() => {
    const element = canvas.current;
    const host = element.closest(".chat-page");
    const studio = element.closest(".studio");
    const ctx = element.getContext("2d");
    if (!host || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: 0, y: 0, energy: 0 };
    const target = { ...pointer };
    let frame = 0;
    let width = 1;
    let height = 1;
    let palette = palettes.light;
    let particles = [];

    function render() {
      paint(ctx, width, height, particles, pointer, palette);
    }

    function animate() {
      frame = 0;
      pointer.x = lerp(pointer.x, target.x, .27);
      pointer.y = lerp(pointer.y, target.y, .27);
      pointer.energy = lerp(pointer.energy, target.energy, .19);
      if (pointer.energy < .01 && !target.energy) pointer.energy = 0;
      render();
      const settling = pointer.energy > 0 && Math.hypot(pointer.x - target.x, pointer.y - target.y) > .2;
      if (settling || Math.abs(pointer.energy - target.energy) > .008) schedule();
    }

    function schedule() {
      if (!frame && !reduce.matches && !document.hidden) frame = requestAnimationFrame(animate);
    }

    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      pointer.energy = 0;
      target.energy = 0;
      render();
    }

    function updateTheme() {
      palette = ["black", "dark"].includes(studio?.dataset.theme) ? palettes.dark : palettes.light;
      render();
    }

    function resize() {
      const bounds = element.getBoundingClientRect();
      const nextWidth = Math.max(1, Math.round(bounds.width));
      const nextHeight = Math.max(1, Math.round(bounds.height));
      if (width === nextWidth && height === nextHeight && particles.length) return;
      width = element.width = nextWidth;
      height = element.height = nextHeight;
      particles = buildParticles(width, height);
      updateTheme();
    }

    function track(event) {
      if (event.pointerType === "touch" || reduce.matches) return;
      const bounds = element.getBoundingClientRect();
      target.x = event.clientX - bounds.left;
      target.y = event.clientY - bounds.top;
      target.energy = 1;
      if (!pointer.energy) {
        pointer.x = target.x;
        pointer.y = target.y;
      }
      schedule();
    }

    function release() {
      target.energy = 0;
      schedule();
    }

    const resizeObserver = new ResizeObserver(resize);
    const themeObserver = new MutationObserver(updateTheme);
    resize();
    resizeObserver.observe(element);
    if (studio) themeObserver.observe(studio, { attributes: true, attributeFilter: ["data-theme"] });
    host.addEventListener("pointermove", track);
    host.addEventListener("pointerleave", release);
    reduce.addEventListener("change", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      host.removeEventListener("pointermove", track);
      host.removeEventListener("pointerleave", release);
      reduce.removeEventListener("change", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, []);

  return <canvas ref={canvas} className="chat-ascii" aria-hidden="true" />;
}
