"use client";
import { useContext, useEffect, useRef } from "react";
import { StudioTheme } from "./studio-theme";

const shapeSelector = ".MuiBarChart-element,.MuiLineChart-area,.MuiLineChart-line,.MuiLineChart-mark,.MuiPieChart-arc,.MuiScatterChart-marker,.MuiRadarChart-seriesArea,.MuiRadarChart-seriesMark,.MuiGauge-valueArc,[data-pixel-shape=rect]";
const hash = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return v - Math.floor(v); };

function localPath(node) {
  const p = new Path2D();
  const get = (name, fallback = 0) => Number(node.getAttribute(name) ?? fallback);
  switch (node.tagName.toLowerCase()) {
    case "path": return new Path2D(node.getAttribute("d") || "");
    case "rect": p.rect(get("x"), get("y"), get("width"), get("height")); break;
    case "circle": p.arc(get("cx"), get("cy"), get("r"), 0, Math.PI * 2); break;
    case "ellipse": p.ellipse(get("cx"), get("cy"), get("rx"), get("ry"), 0, 0, Math.PI * 2); break;
    case "polygon": case "polyline": {
      const points = (node.getAttribute("points") || "").trim().split(/[ ,]+/).map(Number);
      for (let i = 0; i + 1 < points.length; i += 2) i ? p.lineTo(points[i], points[i + 1]) : p.moveTo(points[i], points[i + 1]);
      if (node.tagName.toLowerCase() === "polygon") p.closePath(); break;
    }
    default: return null;
  }
  return p;
}

// The chart itself owns geometry, labels, hit targets and values. This layer only paints its shapes.
export function PixelChart({ children }) {
  const host = useRef(null), canvas = useRef(null);
  const mode = useContext(StudioTheme);
  useEffect(() => {
    const root = host.current, surface = canvas.current, ctx = surface?.getContext("2d");
    if (!root) return;
    if (!ctx || typeof Path2D === "undefined") {
      root.dataset.pixelReady = "fallback";
      return;
    }
    // Reveal native geometry if pixel rendering cannot initialize.
    const fallbackTimer = setTimeout(() => {
      if (root.dataset.pixelReady !== "true") root.dataset.pixelReady = "fallback";
    }, 1500);
    let regions = [], width = 0, height = 0, dpr = 1, frame = 0, buildTimer = 0, inView = false, disposed = false, lastFrame = 0, born = performance.now(), frames = 0;
    const pointer = { x: -1000, y: -1000 };
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    function paint(now) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);ctx.clearRect(0, 0, width, height);
      const t = reduced.matches ? 0 : now / 1000, intro = reduced.matches ? 1 : Math.min(1, Math.max(0, (now - born) / 800));
      let hovered = -1;
      for (let i = 0; i < regions.length; i++) {
        const r = regions[i];ctx.lineWidth = 10;
        if (r.stroke ? ctx.isPointInStroke(r.path, pointer.x*dpr, pointer.y*dpr) : ctx.isPointInPath(r.path, pointer.x*dpr, pointer.y*dpr)) hovered = i;
      }
      for (let i = 0; i < regions.length; i++) {
        const r = regions[i], focus = hovered < 0 || hovered === i ? 1 : .42;
        ctx.save();if (!r.stroke) ctx.clip(r.path);
        ctx.fillStyle = r.color;
        for (const cell of r.cells) {
          const wave = .5 + .5 * Math.sin(cell.x * .026 + cell.y * .034 - t * 1.35 + r.seed * 6);
          const visible = cell.seed < .43 + .42 * wave;
          let alpha = visible ? .36 + .62 * hash(cell.seed * 29 + 7) : .08;
          if (cell.seed > intro) alpha *= .12;
          const dx = cell.x - pointer.x, dy = cell.y - pointer.y, distance = Math.hypot(dx, dy);
          const repel = !reduced.matches && distance > 0 && distance < 38 ? (1 - distance / 38) * 4 : 0;
          const x = cell.x + (distance ? dx / distance * repel : 0), y = cell.y + (distance ? dy / distance * repel : 0);
          ctx.globalAlpha = alpha * focus;ctx.fillRect(Math.round(x), Math.round(y), cell.size, cell.size);
        }
        ctx.restore();ctx.strokeStyle = r.color;ctx.lineWidth = r.stroke ? 1 : 1.05;ctx.globalAlpha = (r.stroke ? .35 : .62) * focus;ctx.stroke(r.path);
      }
      ctx.globalAlpha = 1;surface.dataset.frame = String(++frames);
    }
    function tick(now) {
      if (disposed || !inView || document.hidden || reduced.matches) { frame = 0;return; }
      if (now - lastFrame >= 1000 / 24) { paint(now);lastFrame = now; }
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame);frame = 0;
      if (disposed || !inView || document.hidden) { root.dataset.pixelMotion = "paused";return; }
      const still = reduced.matches || !regions.some(region => region.cells.length);
      root.dataset.pixelMotion = still ? "static" : "running";
      if (still) paint(0);else frame = requestAnimationFrame(tick);
    }
    function collect() {
      if (disposed) return;
      const bounds = root.getBoundingClientRect();width = bounds.width;height = bounds.height;
      if (!width || !height) return;
      dpr = Math.min(devicePixelRatio || 1, 2);surface.width = Math.round(width * dpr);surface.height = Math.round(height * dpr);
      const probe = document.createElement("canvas").getContext("2d");
      const nodes = [...root.querySelectorAll(shapeSelector)];regions = [];
      for (const [index, node] of nodes.entries()) {
        try {
          const rect = node.getBoundingClientRect(), style = getComputedStyle(node), htmlRect = node.dataset.pixelShape === "rect";
          if (rect.width <= 0 || rect.height <= 0 || style.display === "none") continue;
          const stroke = !htmlRect && (node.classList.contains("MuiLineChart-line") || style.fill === "none");
          const color = htmlRect ? style.backgroundColor : stroke ? style.stroke : style.fill;
          if (!color || color === "none" || color === "rgba(0, 0, 0, 0)" || color.startsWith("url(")) continue;
          const mapped = new Path2D();
          if (htmlRect) mapped.rect(rect.left-bounds.left,rect.top-bounds.top,rect.width,rect.height);
          else {
            const matrix = node.getScreenCTM(), path = localPath(node);
            if (!path || !matrix) continue;
            mapped.addPath(path, new DOMMatrix([matrix.a,matrix.b,matrix.c,matrix.d,matrix.e-bounds.left,matrix.f-bounds.top]));
          }
          const cells = [], budget = Math.max(60, 8500 / Math.max(1, nodes.length));
          const step = Math.min(9, Math.max(4.5, stroke ? 4.5 : Math.sqrt(rect.width * rect.height / budget)));
          const left = Math.max(0,rect.left - bounds.left), top = Math.max(0,rect.top - bounds.top), right = Math.min(width,rect.right - bounds.left), bottom = Math.min(height,rect.bottom - bounds.top);
          probe.lineWidth = 8;
          for (let y = top + Math.min(step / 2, rect.height / 2); y < bottom; y += step) for (let x = left + Math.min(step / 2, rect.width / 2); x < right; x += step) {
            if (stroke ? probe.isPointInStroke(mapped,x,y) : probe.isPointInPath(mapped,x,y)) cells.push({x:x-1.5,y:y-1.5,size:Math.min(3,rect.width),seed:hash(x*1.31+y*7.11+index*37)});
          }
          regions.push({path:mapped,stroke,color,cells,seed:hash(index+1)});
        } catch { /* Keep the native SVG if a backend supplies unsupported geometry. */ }
      }
      born = performance.now();
      root.dataset.pixelShapes = String(regions.length);
      root.dataset.pixelCount = String(regions.reduce((sum, region) => sum + region.cells.length, 0));
      paint(reduced.matches ? 0 : born);
      if (regions.some(region => region.cells.length)) {
        clearTimeout(fallbackTimer);
        root.dataset.pixelReady = "true";
      }
      sync();
    }
    function schedule() { clearTimeout(buildTimer);buildTimer = setTimeout(collect,80); }
    function move(event) { const r = root.getBoundingClientRect();pointer.x = event.clientX-r.left;pointer.y = event.clientY-r.top; }
    function leave() { pointer.x = pointer.y = -1000; }
    const resize = new ResizeObserver(schedule);resize.observe(root);
    const changes = new MutationObserver(records => { if (records.some(record => {
      if (record.attributeName === "style") return record.target.matches?.("[data-pixel-shape=rect]");
      return record.target.ownerSVGElement || record.target.tagName?.toLowerCase() === "svg" || record.target.matches?.("[data-pixel-shape=rect]") || (record.type === "childList" && record.target.closest?.(".pixel-chart-native")) || [...record.addedNodes].some(node=>node.tagName?.toLowerCase()==="svg");
    })) schedule(); });
    changes.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:["d","x","y","width","height","transform","fill","stroke","style","data-pixel-shape"]});
    const visibility = new IntersectionObserver(entries=>{ inView = entries[0]?.isIntersecting === true;if (inView) schedule();sync(); },{threshold:0});visibility.observe(root);
    root.addEventListener("pointermove",move,{passive:true});root.addEventListener("pointerleave",leave);document.addEventListener("visibilitychange",sync);reduced.addEventListener("change",sync);schedule();
    return () => { disposed = true;clearTimeout(fallbackTimer);cancelAnimationFrame(frame);clearTimeout(buildTimer);resize.disconnect();changes.disconnect();visibility.disconnect();root.removeEventListener("pointermove",move);root.removeEventListener("pointerleave",leave);document.removeEventListener("visibilitychange",sync);reduced.removeEventListener("change",sync); };
  }, [mode]);
  return <div ref={host} className="pixel-chart-frame" data-pixel-ready="false"><div className="pixel-chart-native">{children}</div><canvas ref={canvas} className="pixel-chart-canvas" aria-hidden="true"/></div>;
}
