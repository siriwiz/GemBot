import { AtSign, Ellipsis, Hash, MessageSquare, Plus } from "lucide-react";
import { agentAccentClass } from "../lib/agent-colors.mjs";
import { PixelLoadingField } from "./agent-activity";
import { activityLabel } from "../lib/activity-phase.mjs";
import { AgentWorkStatus } from "./run-usage";
import { AgentAvatar } from "./agent-profile";
import { agentHandle } from "../lib/studio-data";
import { ArrowLabel, PageHeading } from "./visuals";
import { conversationSection } from "../lib/conversations.mjs";

export function MainChatList({ chats, active, select }) {
  const main = chats.filter(chat => !chat.parentId && conversationSection(chat, chats) === "chat");
  return <div className="history-list room-list" aria-label="Chat history">
    {main.map(chat => <ConversationBranch key={chat.id} chat={chat} chats={chats} active={active} select={select} />)}
    {!main.length && <small className="room-empty">No chats yet</small>}
  </div>;
}

function ConversationBranch({ chat, chats, active, select, renderActive, ancestors = [] }) {
  const lineage = [...ancestors, chat.id];
  const thread = ancestors.length > 0;
  const Icon = thread ? MessageSquare : chat.direct ? AtSign : chat.kind === "chat" ? MessageSquare : Hash;
  const children = chats.filter(item => item.parentId === chat.id && !lineage.includes(item.id));
  return <div>
    <button type="button" className={"nav-btn history-item " + (chat.id === active ? "current " : "") + (thread ? "thread-row" : chat.kind === "room" ? "room-row" : "")}
      aria-current={chat.id === active ? "page" : undefined} onClick={() => select(chat.id)}><Icon size={15} /><span>{chat.title}</span></button>
    {chat.id === active && renderActive?.(chat)}
    {children.map(item => <ConversationBranch key={item.id} chat={item} chats={chats} active={active} select={select} renderActive={renderActive} ancestors={lineage} />)}
  </div>;
}

function SidebarAgent({ agent, running }) {
  const active=running?.agentId === agent.id;
  return <>
    {active && <PixelLoadingField color={agent.color}/>}
    <AgentAvatar agent={agent} size="small" />
    <span className="agent-chat-identity"><strong><span className="agent-row-name">{agent.name}</span><AgentWorkStatus run={running} agent={agent} compact /></strong><small>{active ? activityLabel(running.phase) : "@" + agentHandle(agent)}</small></span>
  </>;
}

export function RoomList({ chats, groups, active, select, addGroup, editGroup, disabled, participants, openProfile, running }) {
  const rooms = chats.filter(chat => !chat.parentId && conversationSection(chat, chats) === "rooms");
  const collections = [
    ...groups.map(group => ({ ...group, items: rooms.filter(chat => chat.groupId === group.id) })),
    { id: "rooms", name: "Uncategorized", items: rooms.filter(chat => !groups.some(group => group.id === chat.groupId)) },
  ];
  function renderMembers(room) {
    if (!participants.length) return null;
    return <div className="room-member-list" role="group" aria-label={"Agents in " + room.title}>
      <span className="room-member-heading">Room agents</span>
      {participants.map(agent => <button key={agent.id} type="button" className={"nav-btn history-item agent-chat-link " + agentAccentClass(agent.color)}
        aria-label={"View " + agent.name + " profile"} onClick={() => openProfile(agent.id)}>
        <SidebarAgent agent={agent} running={running?.id === room.id ? running : null} />
      </button>)}
    </div>;
  }

  return <div className="history-list room-list" aria-label="Rooms">
    {collections.map(group => <div className="room-section" key={group.id}>
      <div className="sidebar-label room-category-heading">{group.name}{group.id !== "rooms" && <button type="button" className="sidebar-collapse" aria-label={"Manage category " + group.name} disabled={disabled} onClick={() => editGroup(group)}><Ellipsis size={15} /></button>}</div>
      {group.items.map(chat => <ConversationBranch key={chat.id} chat={chat} chats={chats} active={active} select={select} renderActive={renderMembers} />)}
      {!group.items.length && <small className="room-empty">No rooms yet</small>}
    </div>)}
    <button type="button" className="nav-btn history-item" onClick={addGroup}><Plus size={14} /> Add category</button>
  </div>;
}

export function AgentChatList({ agents, chats, active, select, open, running }) {
  const conversations = chats.filter(chat => chat.direct && !chat.parentId);
  const current = new Map(conversations.map(chat => [chat.agentId, chat]));
  const knownAgents = new Set(agents.map(agent => agent.id));
  const archived = conversations.filter(chat => !knownAgents.has(chat.agentId));
  return <div className="history-list room-list agent-chat-list" aria-label="Agent profiles">
    {agents.map(agent => {
      const conversation = current.get(agent.id);
      const selected = Boolean(conversation && conversation.id === active);
      return <div key={agent.id}>
        <button type="button" className={"nav-btn history-item agent-chat-link " + agentAccentClass(agent.color) + " " + (selected ? "current" : "")}
          aria-label={"Chat with " + agent.name} aria-current={selected ? "page" : undefined} onClick={() => open(agent.id)}>
          <SidebarAgent agent={agent} running={running} />
        </button>
        {conversation && chats.filter(item => item.parentId === conversation.id).map(thread =>
          <ConversationBranch key={thread.id} chat={thread} chats={chats} active={active} select={select} ancestors={[conversation.id]} />)}
      </div>;
    })}
    {archived.length > 0 && <div className="room-section"><div className="sidebar-label">Archived conversations</div>
      {archived.map(chat => <ConversationBranch key={chat.id} chat={chat} chats={chats} active={active} select={select} />)}
    </div>}
  </div>;
}

export function AgentChatDirectory({ agents, open, running }) {
  return <section className="management agent-chat-directory">
    <PageHeading title="Agent Chat" detail="Select an agent to open its conversation." />
    <div className="collection-grid">{agents.map(agent =>
      <button type="button" className="panel agent-chat-card" key={agent.id} aria-label={"Open chat with " + agent.name} onClick={() => open(agent.id)}>
        <AgentAvatar agent={agent} size="medium" />
        <span><strong>{agent.name}</strong><small>@{agentHandle(agent)}</small>{agent.detail && <span className="agent-chat-card-bio">{agent.detail}</span>}</span>
        {running?.agentId === agent.id ? <AgentWorkStatus run={running} agent={agent} /> : <ArrowLabel>Chat</ArrowLabel>}
      </button>)}</div>
  </section>;
}