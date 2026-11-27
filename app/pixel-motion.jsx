"use client";
import { useContext, useEffect, useRef } from "react";
import { agentAccent } from "../lib/agent-colors.mjs";
import { StudioTheme } from "./studio-theme";

// Visible surfaces share one animation clock.
const painters = new Set();
let animationFrame = 0;
let lastPaint = 0;
function animate(now) {
  if (now - lastPaint >= 1000 / 24) {
    for (const paint of painters) paint(now);
    lastPaint = now;
  }
  animationFrame = painters.size ? requestAnimationFrame(animate) : 0;
}
function subscribe(paint) {
  painters.add(paint);
  if (!animationFrame) animationFrame = requestAnimationFrame(animate);
}
function unsubscribe(paint) {
  painters.delete(paint);
  if (!painters.size) { cancelAnimationFrame(animationFrame);animationFrame = 0; }
}

export function PixelMotion({ color = "blue", variant = "border" }) {
  const canvas = useRef(null);
  const theme = useContext(StudioTheme);
  useEffect(() => {
    const surface = canvas.current;
    const ctx = surface?.getContext("2d");
    if (!ctx) return;
    const colors = agentAccent(color);
    const ink = theme === "dark" ? colors.dark : colors.light;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, scale = 1, visible = false, frames = 0;
    const pointer = { x: -100, y: -100 };
    function paint(now) {
      if ((reduced.matches || document.hidden) && surface.dataset.motion === "running") { sync();return; }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = ink;
      const time = reduced.matches ? 0 : now / 1000;
      for (let y = 1; y < height - 1; y += 6) {
        for (let x = 1; x < width - 1; x += 6) {
          const edge = Math.min(x, y, width - x, height - y);
          const seed = Math.sin(x * 12.9 + y * 78.2) * 43758.54;
          const noise = seed - Math.floor(seed);
          const wave = .5 + .5 * Math.sin(x * .045 + y * .08 - time * 2.2);
          const distance = Math.hypot(x - pointer.x, y - pointer.y);
          const hover = Math.max(0, 1 - distance / 55);
          const alpha = variant === "border"
            ? edge <= 7 ? .12 + wave * .65 + hover * .2 : .06 + wave * .18 + hover * .12
            : .3 + wave * .7;
          ctx.globalAlpha = alpha * (.35 + noise * .65);
          ctx.fillRect(x, y, 3, 3);
        }
      }
      ctx.globalAlpha = 1;
      surface.dataset.frame = String(++frames);
    }
    function sync() {
      unsubscribe(paint);
      const running = visible && !document.hidden && !reduced.matches;
      surface.dataset.motion = running ? "running" : reduced.matches ? "static" : "paused";
      if (running) subscribe(paint);
      else if (visible) paint(0);
    }
    function resize() {
      const bounds = surface.getBoundingClientRect();
      width = bounds.width; height = bounds.height; scale = Math.min(devicePixelRatio || 1, 2);
      surface.width = Math.round(width * scale); surface.height = Math.round(height * scale);
      paint(0);
    }
    function move(event) { const bounds = surface.getBoundingClientRect();pointer.x = event.clientX - bounds.left;pointer.y = event.clientY - bounds.top; }
    function leave() { pointer.x = pointer.y = -100; }
    const parent = surface.parentElement;
    const size = new ResizeObserver(resize);size.observe(surface);
    const visibility = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting;sync(); });visibility.observe(surface);
    parent.addEventListener("pointermove", move, { passive: true });parent.addEventListener("pointerleave", leave);
    document.addEventListener("visibilitychange", sync);reduced.addEventListener("change", sync);resize();
    return () => {
      unsubscribe(paint);size.disconnect();visibility.disconnect();
      parent.removeEventListener("pointermove", move);parent.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", sync);reduced.removeEventListener("change", sync);
    };
  }, [color, variant, theme]);
  return <canvas ref={canvas} className={"square-pixel-motion pixel-motion-" + variant} aria-hidden="true"/>;
}

export function PixelStatus({ status, children, color = "blue" }) {
  const ink = status === "completed" ? "mint" : ["failed", "stopped"].includes(status) ? "coral" : color;
  return <span className="run-state pixel-status" data-state={status}>
    <span className="pixel-status-strip" aria-hidden="true"><PixelMotion color={ink} variant="status"/></span>
    <span>{children}</span>
  </span>;
}
