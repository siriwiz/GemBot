import { Cpu, Plug, Sparkles } from "lucide-react";
import { resolveModelLogo } from "../lib/model-logos.mjs";

export function ModelLogo({ provider, model, size = 16 }) {
  const logo = resolveModelLogo(provider, model);
  const Fallback = provider === "demo" ? Sparkles : provider === "custom" ? Plug : Cpu;
  return logo
    ? <img className={"model-logo" + (logo.monochrome ? " model-logo-mono" : "")} src={"/model-logos/" + logo.slug + "." + logo.extension} width={size} height={size} alt="" />
    : <Fallback className="model-logo" size={size} aria-hidden="true" />;
}
