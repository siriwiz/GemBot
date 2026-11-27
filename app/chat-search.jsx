import { useDeferredValue, useMemo, useState } from "react";
import { ArrowDown, ArrowUpRight, Hash, MessageCircle, Search, UserRound } from "lucide-react";
import { conversationLabels, conversationSection, findChatMatches } from "../lib/conversations.mjs";
import { Button, Dialog } from "./visuals";

function Highlight({ snippet }) {
  return <>{snippet.before}<mark>{snippet.match}</mark>{snippet.after}</>;
}

export function ChatSearch({ chats, current, initialScope, userName, close, open }) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState(initialScope === "current" && current ? "current" : "all");
  const [limit, setLimit] = useState(40);
  const deferred = useDeferredValue(query);
  const { titles, messages } = useMemo(() => findChatMatches(chats, deferred, scope === "current" ? current?.id : null), [chats, deferred, scope, current?.id]);
  const pending = deferred !== query;
  const date = at => Number.isFinite(at) ? new Date(at).toLocaleDateString() : "";
  const icons = { chat: MessageCircle, rooms: Hash, "agent-chats": UserRound };
  return <Dialog title="Search chats" close={close} wide className="chat-search-dialog">
    <div className="chat-search">
      <div className="search-box"><Search size={19} /><input autoFocus type="search" maxLength={240} placeholder="Search for words or a phrase…" aria-label="Search message text" value={query} onChange={event => { setQuery(event.target.value); setLimit(40); }} /></div>
      <div className="search-scopes segmented" role="group" aria-label="Search scope">
        <button type="button" className={scope === "all" ? "selected" : ""} aria-pressed={scope === "all"} onClick={() => { setScope("all"); setLimit(40); }}>All chats</button>
        {current && <button type="button" className={scope === "current" ? "selected" : ""} aria-pressed={scope === "current"} title={current.title} onClick={() => { setScope("current"); setLimit(40); }}>This conversation</button>}
      </div>
      <p className="search-count" role="status">{!query.trim() ? scope === "current" ? "Search messages in " + current?.title : "Search messages and titles across Chat, Rooms and Agent Chat." : pending ? "Searching…" : messages.length.toLocaleString() + (messages.length === 1 ? " matching message" : " matching messages") + (titles.length ? " · " + titles.length + (titles.length === 1 ? " title" : " titles") : "")}</p>
      <div className="search-results message-search-results" aria-busy={pending}>
        {messages.slice(0, limit).map(hit => {
          const section = conversationSection(hit.chat, chats);
          const Icon = icons[section];
          return <button type="button" className="search-hit" key={hit.chat.id + ":" + hit.index} onClick={() => open(hit.chat.id, hit.key)}>
            <Icon size={17} /><span className="search-hit-copy">
              <span className="search-hit-title"><strong>{hit.chat.title}</strong><small>{conversationLabels[section]}</small></span>
              <span className="search-hit-snippet"><Highlight snippet={hit.snippet} /></span>
              <small>{hit.message.role === "user" ? userName : hit.message.agentName || "Agent"}{date(hit.message.at) ? " · " + date(hit.message.at) : ""}</small>
            </span><ArrowUpRight className="search-hit-arrow" size={16} />
          </button>;
        })}
        {messages.length > limit && <Button onClick={() => setLimit(limit + 40)}><ArrowDown size={15} /> Show more messages</Button>}
        {!!titles.length && <div className="search-title-section"><h3>Conversation titles</h3>
          {titles.map(({ chat, snippet }) => <button type="button" key={chat.id} onClick={() => open(chat.id)}><MessageCircle size={16} /><span><Highlight snippet={snippet} /></span><small>{conversationLabels[conversationSection(chat, chats)]}</small></button>)}
        </div>}
      </div>
    </div>
  </Dialog>;
}
