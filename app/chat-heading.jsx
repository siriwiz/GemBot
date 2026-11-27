import { Hash, MessageCircle, Sparkles } from "lucide-react";
import { AgentAvatar } from "./agent-profile";
import { agentHandle } from "../lib/studio-data";

export function ChatHeading({ chat, channel, agent, participants = [], open }) {
  const direct = chat?.direct && agent;
  const title = direct ? agent.name : chat?.title || "New conversation";
  const subtitle = direct ? "@" + agentHandle(agent) : channel ? participants.length + (participants.length === 1 ? " agent" : " agents") + " · Shared conversation" : chat ? "Your conversation with Prism" : "A space for your next idea";
  const Icon = channel ? Hash : chat ? MessageCircle : Sparkles;
  const identity = <><span className={"chat-heading-glyph" + (direct ? " has-agent" : "")}>{direct ? <AgentAvatar agent={agent} size="small"/> : <Icon size={19} aria-hidden="true"/>}</span><span className="chat-heading-copy"><strong>{title}</strong><small>{subtitle}</small></span></>;
  return chat ? <button type="button" className="chat-heading-identity" title={title} aria-label={direct ? "View " + agent.name + " profile" : "View " + title + " details"} onClick={open}>{identity}</button> : <div className="chat-heading-identity">{identity}</div>;
}