import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AgentAvatar } from "./agent-profile";
import { agentHandle } from "../lib/agent-identity.mjs";
import { chatLinkParts, completeMention, mentionAt } from "../lib/chat-composer.mjs";
import { canonicalMentionText } from "../lib/agent-identity.mjs";
import { agentMentions } from "../lib/studio-data";

import { agentAccent } from "../lib/agent-colors.mjs";

function mentionClass(agent) {
  return "agent-mention " + agentAccent(agent.color).id;
}

function mentionParts(text, agents, render) {
  const parts = [];
  let offset = 0;
  for (const match of agentMentions(text)) {
    const agent = agents.get(match.handle);
    if (!agent) continue;
    parts.push(text.slice(offset, match.start), render(text.slice(match.start, match.end), agent, match.start));
    offset = match.end;
  }
  parts.push(text.slice(offset));
  return parts;
}

export function MentionText({ text, agents, openProfile, linkify = false }) {
  const render = content => !agents ? content : mentionParts(content, agents, (label, agent, key) => openProfile
    ? <button key={key} type="button" className={mentionClass(agent)} onClick={() => openProfile(agent.id)} title={agent.name}>{label}</button>
    : <mark key={key} className={mentionClass(agent)}>{label}</mark>);
  return linkify ? chatLinkParts(text).map((part, index) => part.type === "link"
    ? <a key={index} href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a>
    : <span key={index}>{render(part.text)}</span>) : render(text);
}
const skipNodes = new Set(["link", "linkReference", "code", "inlineCode", "html", "math", "inlineMath"]);

export function remarkAgentMentions(agents) {
  return tree => {
    function markMentions(node) {
      if (!node.children || skipNodes.has(node.type)) return;
      // Remove a redundant (inline-code handle) only when it matches a known mention.
      for (let i=0;i<node.children.length-2;i++) {
        const [before,code,after] = node.children.slice(i,i+3);
        if (before.type !== "text" || code.type !== "inlineCode" || after.type !== "text" || !/^\)/.test(after.value)) continue;
        const member = agents.get(code.value);
        if (!member) continue;
        const canonical = canonicalMentionText(before.value,agents);
        if (!canonical.endsWith("@" + code.value + " (")) continue;
        before.value = canonical.slice(0,-2); code.value = ""; after.value = after.value.slice(1);
        node.children.splice(i+1,1);
      }
      node.children = node.children.flatMap(child => {
        if (child.type !== "text") {
          markMentions(child);
          return [child];
        }
        if (!child.value.includes("@")) return [child];
        child.value = canonicalMentionText(child.value, agents);
        const parts = mentionParts(child.value, agents, (label, agent) => ({
          type: "agentMention",
          data: { hName: "mark", hProperties: { className: mentionClass(agent).split(" ") } },
          children: [{ type: "text", value: label }],
        }));
        return parts.filter(Boolean).map(part => typeof part === "string" ? { type: "text", value: part } : part);
      });
    }
    markMentions(tree);
  };
}

export function MentionInput({ inputRef, agents, value, ...props }) {
  const backdrop = useRef(null);
  const list = useRef(null);
  const listId = useId();
  const [cursor, setCursor] = useState({ start: 0, end: 0 });
  const [focused, setFocused] = useState(false);
  const [composing, setComposing] = useState(false);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(null);
  const highlighted = Boolean(agents);
  const token = focused && !composing && !props.disabled ? mentionAt(value, cursor.start, cursor.end) : null;
  const queryKey = token ? token.start + ":" + cursor.start + ":" + value : null;
  const members = useMemo(() => [...new Map([...(agents?.values() || [])].map(agent => [agent.id, agent])).values()], [agents]);
  const options = useMemo(() => {
    const query = token?.query.toLocaleLowerCase() || "";
    return members.filter(agent => (agentHandle(agent) + " " + agent.name).toLocaleLowerCase().includes(query))
      .sort((a, b) => Number(agentHandle(b).startsWith(query)) - Number(agentHandle(a).startsWith(query))).slice(0, 12);
  }, [members, token?.query]);
  const show = Boolean(token && queryKey !== dismissed && highlighted);
  const selected = Math.min(active, Math.max(0, options.length - 1));
  useEffect(() => setActive(0), [queryKey]);
  useEffect(() => { if (show) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [selected, show]);

  function track(input) { setCursor({ start: input.selectionStart, end: input.selectionEnd }); }
  function choose(agent) {
    if (!token) return;
    const next = completeMention(value, token, agentHandle(agent));
    props.onChange?.({ target: { value: next.value } });
    setDismissed(null);
    setCursor({ start: next.caret, end: next.caret });
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(next.caret, next.caret); });
  }
  function syncScroll(event) {
    if (backdrop.current) {
      backdrop.current.scrollTop = event.currentTarget.scrollTop;
      backdrop.current.scrollLeft = event.currentTarget.scrollLeft;
    }
    props.onScroll?.(event);
  }
  useLayoutEffect(() => {
    const input = inputRef.current, layer = backdrop.current;
    if (!input) return;
    if (!CSS.supports("field-sizing", "content")) {
      input.style.height = "auto";
      input.style.height = input.scrollHeight + "px";
    }
    if (!layer) return;
    function sync() {
      const style = getComputedStyle(input);
      for (const key of ["font", "lineHeight", "letterSpacing", "padding", "textIndent", "boxSizing", "wordBreak"]) layer.style[key] = style[key];
      layer.style.width = input.clientWidth + "px";
      layer.style.height = input.clientHeight + "px";
      layer.scrollTop = input.scrollTop;
      layer.scrollLeft = input.scrollLeft;
    }
    const observer = new ResizeObserver(sync);
    observer.observe(input); sync();
    return () => observer.disconnect();
  }, [highlighted, inputRef, value]);

  const field = <textarea {...props} ref={inputRef} value={value} onScroll={syncScroll}
    aria-autocomplete={highlighted ? "list" : undefined} aria-expanded={show} aria-controls={show ? listId : undefined}
    aria-activedescendant={show && options.length ? listId + "-" + selected : undefined}
    onChange={event => { setDismissed(null); track(event.currentTarget); props.onChange?.(event); }}
    onSelect={event => { track(event.currentTarget); props.onSelect?.(event); }}
    onFocus={event => { setFocused(true); setDismissed(null); track(event.currentTarget); props.onFocus?.(event); }}
    onBlur={event => { setFocused(false); props.onBlur?.(event); }}
    onCompositionStart={event => { setComposing(true); props.onCompositionStart?.(event); }}
    onCompositionEnd={event => { setComposing(false); track(event.currentTarget); props.onCompositionEnd?.(event); }}
    onKeyDown={event => {
      if (composing || event.nativeEvent.isComposing) return;
      if (show) {
        if (["ArrowDown", "ArrowUp"].includes(event.key) && options.length) {
          event.preventDefault(); setActive((selected + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length); return;
        }
        if (["Enter", "Tab"].includes(event.key) && options.length) { event.preventDefault(); choose(options[selected]); return; }
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDismissed(queryKey); return; }
      }
      props.onKeyDown?.(event);
    }} />;
  if (!highlighted) return field;
  return <div className="mention-input">
    <div ref={backdrop} className="mention-input-backdrop" aria-hidden="true"><MentionText text={value} agents={agents} />{"\n"}</div>
    {field}
    {show && <div className="mention-suggestions">
      <div className="mention-suggestions-heading"><strong>Mention an agent</strong><span>↑ ↓ <kbd>Enter</kbd></span></div>
      <div id={listId} ref={list} className="mention-suggestions-list" role="listbox" aria-label="Agent suggestions">
        {options.map((agent, index) => <button type="button" role="option" id={listId + "-" + index} key={agent.id} aria-selected={index === selected} tabIndex={-1}
          onPointerDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(agent)}>
          <AgentAvatar agent={agent} size="small"/><span><strong>{agent.name}</strong><small>@{agentHandle(agent)}</small></span><span className="mention-insert-key" aria-hidden="true">↵</span>
        </button>)}
        {!options.length && <p>No agents found.</p>}
      </div>
    </div>}
  </div>;
}