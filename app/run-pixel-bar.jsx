"use client";
import { useContext } from "react";
import { StudioTheme } from "./studio-theme";
import { agentAccent } from "../lib/agent-colors.mjs";
import { PixelChart } from "./pixel-chart";

// Use the chart renderer itself: identical square geometry, wave and pointer response.
export function RunPixelBar({ segments = [], state = "completed", label, className = "" }) {
 const theme = useContext(StudioTheme);
 let remaining = 1;
 const parts = segments.map((part,index) => {
  const value = Math.min(remaining,Math.max(0,Number(part.value)||0));remaining -= value;
  return <span key={index} data-pixel-shape="rect" style={{width:`${value*100}%`,background:agentAccent(part.color||"blue")[theme==="dark"?"dark":"light"]}}/>;
 });
 return <div className={"rc-pixel-bar "+className} data-state={state} role="img" aria-label={label}>
  <PixelChart><div className="rc-chart-track">{parts}{remaining>0&&<span data-pixel-shape="rect" data-empty-track="true" style={{width:`${remaining*100}%`,background:theme==="dark"?"#626a76":"#a3abb7"}}/>}</div></PixelChart>
 </div>;
}
