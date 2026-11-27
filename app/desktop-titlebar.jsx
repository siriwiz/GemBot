"use client";
import { useEffect, useState } from "react";

export function DesktopTitlebar({ theme, title, context, workforce, usage }) {
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    if (!window.prismTitlebar) return;
    setDesktop(true);
    const studio = document.querySelector(".studio");
    studio.classList.add("studio-desktop");
    const toHex = value => {
      const channels = value.match(/[\d.]+/g)?.slice(0, 3);
      return channels?.length === 3 ? "#" + channels.map(channel => Math.round(Number(channel)).toString(16).padStart(2, "0")).join("") : "#f3f3f3";
    };
    function update() {
      const sidebar = studio.querySelector(".sidebar");
      const style = getComputedStyle(sidebar || studio);
      studio.style.setProperty("--desktop-chrome", style.backgroundColor);
      window.prismTitlebar.setColors(toHex(style.backgroundColor), toHex(style.color));
    }
    const observer = new MutationObserver(update);
    observer.observe(studio, { attributes: true, attributeFilter: ["data-theme"] });
    const frame = requestAnimationFrame(update);
    // Theme surfaces can finish their CSS transition after the React update.
    const settled = setTimeout(update, 350);
    return () => { observer.disconnect();cancelAnimationFrame(frame);clearTimeout(settled); };
  }, [theme]);

  if (!desktop) return null;
  return <div className="desktop-titlebar" aria-label="GemBot window title bar"><div className="desktop-context-path" aria-hidden="true"/><div className="desktop-titlebar-actions">{workforce}{context}{usage}</div></div>;
}
