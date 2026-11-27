"use client";
import { useContext, useEffect, useRef } from "react";
import { agentAccent } from "../lib/agent-colors.mjs";
import { StudioTheme } from "./studio-theme";

export function PixelBanner({ color = "blue" }) {
  const host = useRef(null), canvas = useRef(null), mode = useContext(StudioTheme);
  useEffect(() => {
    const element = host.current, surface = canvas.current, ctx = surface?.getContext("2d");
    if (!element || !ctx) return;
    const accent = agentAccent(color), ink = mode === "dark" ? accent.dark : accent.light, target = element.parentElement || element;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, scale = 1, frame = 0, last = 0, visible = false, disposed = false, count = 0;
    const pointer = { x: -500, y: -500 };
    const noise = n => { const v = Math.sin(n * 127.1 + 49.3) * 43758.5453;return v-Math.floor(v); };
    function paint(now) {
      ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,width,height);ctx.fillStyle = ink;
      const t = reduced.matches ? 0 : now*.00028, step = width > 650 ? 7 : 6;
      for (let y = 2; y < height; y += step) for (let x = 2; x < width; x += step) {
        const n = noise(x*1.71+y*3.14), band = height*.33 + Math.sin(x/width*7-t*2.2)*height*.22;
        const density = Math.max(0,1-Math.abs(y-band)/(height*.65)) * (1-y/height*.85);
        const pulse = .55+.45*Math.sin(x*.031+y*.02-t*5+n*2);
        if (n > density*.9) continue;
        const dx=x-pointer.x,dy=y-pointer.y,d=Math.hypot(dx,dy),force=!reduced.matches&&d>0&&d<65?(1-d/65)*9:0;
        ctx.globalAlpha=(.14+.66*pulse)*density;
        ctx.fillRect(Math.round(x+(d?dx/d*force:0)),Math.round(y+(d?dy/d*force:0)),n>.9?3:2,2);
      }
      ctx.globalAlpha=1;surface.dataset.frame=String(++count);
    }
    function tick(now) { if(disposed||!visible||document.hidden)return;if(reduced.matches){sync();return;}if(now-last>=1000/24){paint(now);last=now;}frame=requestAnimationFrame(tick); }
    function sync(){cancelAnimationFrame(frame);if(disposed||!visible||document.hidden){element.dataset.motion="paused";return;}element.dataset.motion=reduced.matches?"static":"running";if(reduced.matches)paint(0);else frame=requestAnimationFrame(tick);}
    function size(){const r=element.getBoundingClientRect();width=r.width;height=r.height;scale=Math.min(devicePixelRatio||1,2);surface.width=Math.round(width*scale);surface.height=Math.round(height*scale);paint(0);}
    function move(event){const r=element.getBoundingClientRect();pointer.x=event.clientX-r.left;pointer.y=event.clientY-r.top;}
    function leave(){pointer.x=pointer.y=-500;}
    const resize=new ResizeObserver(size);resize.observe(element);
    const observer=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting===true;sync();});observer.observe(element);
    target.addEventListener("pointermove",move,{passive:true});target.addEventListener("pointerleave",leave);document.addEventListener("visibilitychange",sync);reduced.addEventListener("change",sync);size();
    return()=>{disposed=true;cancelAnimationFrame(frame);resize.disconnect();observer.disconnect();target.removeEventListener("pointermove",move);target.removeEventListener("pointerleave",leave);document.removeEventListener("visibilitychange",sync);reduced.removeEventListener("change",sync);};
  },[color,mode]);
  return <div ref={host} className="profile-pixel-banner" data-agent-accent={agentAccent(color).id} aria-hidden="true"><canvas ref={canvas}/></div>;
}
