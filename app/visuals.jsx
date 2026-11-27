import { PrismAvatar } from "./prism-avatar";
import { defaultPrismAvatar } from "../lib/prism-avatar.mjs";
import { WorkspacePageActions } from "./workspace-page";
import { ArrowDownToLine, ArrowUpRight, AudioLines, Box, Braces, CheckCheck, ChevronRight, Code2, FileText, Layers3, Pencil, Plug2, Search, ShieldCheck, Sparkles, X } from "lucide-react";

import { agentAccent } from "../lib/agent-colors.mjs";

const icons = { spark: Sparkles, code: Code2, search: Search, pen: Pencil, file: FileText, plug: Plug2, box: Box, layers: Layers3, braces: Braces, wave: AudioLines, check: CheckCheck, shield: ShieldCheck };

export function Tile({ icon = "spark", color = "purple", className = "", accent }) {
  const Icon = icons[icon] || Sparkles;
  return <span data-agent-accent={accent ? agentAccent(accent).id : undefined} className={"tile " + color + " " + className}><Icon size={19} strokeWidth={1.85} /></span>;
}

export function Prism({ large = false, interactive = false }) {
 return <span className={"gembot-brandmark"+(large?" gembot-brandmark-large":"")} aria-hidden="true"><PrismAvatar value={defaultPrismAvatar} fitted interactive={interactive}/></span>;
}

export function PageHeading({ eyebrow, title, detail, action }) {
  return <header className="page-heading">
    <div className="page-heading-copy">{eyebrow && <span className="page-kicker">{eyebrow}</span>}<h1>{title}</h1><p>{detail}</p></div><div className="page-heading-actions"><WorkspacePageActions/>{action && <div className="page-primary-actions">{action}</div>}</div>
  </header>;
}

export function Dialog({ title, children, close, wide, className = "" }) {
  return <div className="overlay" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section className={"dialog " + (wide ? "dialog-wide" : "") + " " + className} role="dialog" aria-modal="true" aria-label={title}>
      <div className="dialog-title"><h2>{title}</h2><button type="button" className="icon-btn" aria-label="Close dialog" onClick={close}><X size={19} /></button></div>
      {children}
    </section>
  </div>;
}

export function Button({ children, onClick, variant = "secondary", type = "button", disabled = false }) {
  return <button type={type} onClick={onClick} className={"button " + variant} disabled={disabled}>{children}</button>;
}

export function Status({ message }) {
  if (!message?.text) return null;
  return <div className={"notice " + (message.error ? "notice-error" : "")} role="status">{message.text}</div>;
}

export function Idea({ idea, onClick }) {
  return <button className={"idea-card " + idea.color} onClick={onClick}>
    <Tile icon={idea.icon} color={idea.color} />
    <span className="idea-copy"><strong>{idea.title}</strong><span>{idea.detail}</span></span>
    <ArrowUpRight className="idea-arrow" size={16} />
  </button>;
}

export function ArrowLabel({ children }) {
  return <span className="arrow-label">{children}<ChevronRight size={15} /></span>;
}
