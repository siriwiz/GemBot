"use client";

import { copyText } from "../lib/copy-text";
import { prepareChatImage } from "../lib/chat-image.mjs";
import { ResponseStatus } from "./live-response-status";
import { languageDeliveryWarning } from "../lib/response-language.mjs";
import { StreamingMarkdown } from "./streaming-markdown";
import { workspaceBackup, backupReferences, restoreWorkspaceReferences } from "../lib/workspace-transfer.mjs";
import { WorkspaceFolder } from "./workspace-folder";
import {PinnedMessages} from "./pinned-messages";
import {AppConnections,appConnectionOwner,useAppConnectionSync} from "./app-connections";
import { planView } from "../lib/plan-view.mjs";
import { DesktopTitlebar } from "./desktop-titlebar";
import { ProviderUsageButtons, useProviderUsageAccounts } from "./provider-usage";
import {ContextButton} from "./workroom";
import { ConversationTasksPopup } from "./conversation-tasks-popup";
import {joinsPreviousMessage} from "../lib/chat-presentation.mjs";
import { ChatHeading } from "./chat-heading";
import { AgentTasksPopup, RoomMembers, ConversationDetails } from "./agent-surfaces";
import { WorkspacePageContext } from "./workspace-page";
import { taskRecoveryRunIds } from "../lib/run-message-state.mjs";

import { SettingsNavigation, isSettingsPage } from "./settings-navigation";
import { reportPresentation } from "../lib/report-delivery.mjs";
import { AgentActivityBadge, WorkforceIndicator, WorkspaceApprovalSwitch } from "./agent-activity";
import { activityLabel } from "../lib/activity-phase.mjs";
import { ActionMenu, MenuItem } from "./menus";
import { AgentAvatar, AgentProfile } from "./agent-profile";
import { Fragment, memo, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUp, Blocks, BookOpen, Brain, ChartNoAxesCombined, ChevronLeft, ChevronRight, ChevronsUpDown, CircleAlert, Clock3, Copy, Ellipsis, FileText, FolderOpen, Gauge, HardDrive, Hash, Layers3, ListChecks, Menu, MessageCircle, MessageSquare, PanelLeft, PanelRight, Paperclip, Pencil, Pin, Plug2, Plus, RotateCcw, Search, Settings, ShieldCheck, Sparkles, Square, Terminal, Trash2, UserRound, Users, Wrench, X } from "lucide-react";
import { PrismMarkdown } from "./markdown";
import { ChatAscii } from "./chat-ascii";
import { MentionInput, MentionText } from "./mentions";
import { agents as defaultAgents, ideas } from "../lib/catalog";
import { download, emptyWorkspace, hydrate, normalizeProfile, storageKey, thinkingLevels, toMarkdown } from "../lib/workspace";
import { agentHandle, loadStoredWorkspace, persistWorkspace } from "../lib/studio-data";
import { createStudioActions } from "./studio-actions";
import { RoomDialog } from "./rooms";
import { ToolApproval } from "./project-tools";
import { AskUserCard } from "./ask-user-card";
import { resolveQuestionAnswer } from "../lib/ask-user.mjs";
import { ChatDisclosure, ChatEditedFiles, ChatFiles, ChatMemory, ChatToolActivity } from "./chat-evidence";
import { AgentChatDirectory, AgentChatList, MainChatList, RoomList } from "./conversations";
import { conversationLabels, conversationSection, messageKey } from "../lib/conversations.mjs";
import { ChatSearch } from "./chat-search";
import { DrivePanel } from "./drive";
import { UserAvatar, UserProfileDialog } from "./user-profile";
import { LibraryDialog, LibraryPanel } from "./library";
import { MemoryLibrary } from "./memory-library";
import { containsMemorySecret, rememberLearned, restoreInstruction, reviewInstruction } from "../lib/memory-learning.mjs";
import { isDockTab, WorkspaceDock } from "./workspace-dock";
import { InlineReport, StudioCodeBlock } from "./report-artifact";
import { StudioTheme } from "./studio-theme";
import { HtmlArtifact, OpenHtmlCanvas } from "./html-preview";
import { chartDataKey, chartMarkdown, chartReportDocument } from "../lib/chart-report.mjs";
import { canvasSource, isHtmlDocument } from "../lib/canvas-format";
import UsagePanel from "./usage";
import Reports from "./reports";
import { ModelsPanel } from "./model-connections";
import { useRunCenter } from "./run-center-client";
import { localRouterProfile, routerOwner } from "./router-credentials";
import { RunCenter } from "./run-center";
import { TaskInspection } from "./task-plan";
import { ChatMission, MissionDialog } from "./mission";
import { HarnessEvals } from "./harness-evals";
import { nativeProvider } from "../lib/native-provider-config.mjs";
import { projectAccess } from "../lib/local-tool-catalog";
import { ComposerModelMenu } from "./composer-model-menu";
import { connectionFrom, defaultConnection, modelConfig, modelFor } from "../lib/model-connections";
import PentestPanel from "./pentest";
import { AgentDialog, AgentsPanel, ConnectorDialog, SettingsPanel, ToolsPanel } from "./panels";
import { Button, Dialog, Idea, PageHeading, Prism, Tile } from "./visuals";

const nav = [
  { id: "chat", label: "Chat", icon: MessageCircle },
  { id: "drive", label: "Drive", icon: HardDrive },
  { id: "memories", label: "Memory", icon: Brain },
  { id: "reports", label: "Reports", icon: ChartNoAxesCombined },
  { id: "agents", label: "Agents", icon: Sparkles },
];
const markdownOptions = {
  pre: StudioCodeBlock,
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  img: ({ alt }) => <span>[Image{alt ? ": " + alt : ""}]</span>,
};

const roomInitial = title => [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment((title || "Room").trim() || "Room")][0].segment.toLocaleUpperCase();

function Sidebar({ page, section, go, start, select, chats, active, hide, collapsed, disabled, groups, addGroup, editGroup, agents, participants, openProfile, openAgent, running, userProfile, editProfile }) {
  if (collapsed) return <aside className="sidebar sidebar-compact" aria-label="Workspace navigation">
    <button type="button" className="sidebar-rail-button rail-new-chat" aria-label={section === "rooms" ? "New room" : "New chat"} title={section === "rooms" ? "New room" : "New chat"} onClick={start} disabled={disabled}><Plus size={20}/></button>
    <div className="sidebar-rail-scroll">
    <nav className="sidebar-rail-nav" aria-label="Workspace pages">{nav.map(item => <button type="button" key={item.id} className={"sidebar-rail-button" + (page === item.id ? " current" : "")} aria-label={item.label} title={item.label} aria-current={page === item.id ? "page" : undefined} onClick={() => go(item.id)}><item.icon size={20} strokeWidth={1.8}/></button>)}</nav>
    <nav className="sidebar-rail-items" aria-label="All rooms">{chats.filter(item => conversationSection(item, chats) === "rooms").map(room => <button type="button" key={room.id} className={"sidebar-rail-button sidebar-room-initial" + (active === room.id && page === "rooms" ? " current" : "")} aria-label={"Open room " + room.title} title={room.title} aria-current={active === room.id && page === "rooms" ? "page" : undefined} onClick={() => select(room.id)}>{roomInitial(room.title)}</button>)}</nav>
    <nav className="sidebar-rail-items" aria-label="All agents">{agents.map(agent => {
      const selected = page === "agent-chats" && chats.some(item => item.id === active && item.direct && item.agentId === agent.id);
      return <button type="button" key={agent.id} className={"sidebar-rail-button sidebar-agent-icon" + (selected ? " current" : "")} aria-label={"Chat with " + agent.name} title={agent.name + " · @" + agentHandle(agent)} aria-current={selected ? "page" : undefined} onClick={() => openAgent(agent.id)}><AgentAvatar agent={agent} size="small"/></button>;
    })}</nav>
    </div>
    <footer className="sidebar-rail-footer"><button type="button" className={"sidebar-rail-button" + (isSettingsPage(page) ? " current" : "")} aria-label="Settings" title="Settings" onClick={() => go("settings")}><Settings size={20}/></button>
      <button type="button" className="sidebar-rail-button" aria-label="Edit your profile" title={userProfile.name} onClick={editProfile}><UserAvatar profile={userProfile}/></button></footer>
  </aside>;
  return <aside className="sidebar">
    <div className="brand"><Prism /><span><strong>GemBot</strong><small>AI WORKSPACE</small></span></div>
    <button className="new-chat" onClick={start} disabled={disabled}><Plus size={19} /><span>{section === "rooms" ? "New room" : "New chat"}</span><kbd>Ctrl N</kbd></button>
    <div className="sidebar-group">
      {nav.map(item => <button key={item.id} className={"nav-btn " + (page === item.id ? "current" : "")} onClick={() => go(item.id)}><item.icon size={18} strokeWidth={1.8} />{item.label}</button>)}
    </div>
    <div className="sidebar-group history">
      <div className="conversation-switch" role="group" aria-label="Conversation sections">
        <button type="button" aria-pressed={section === "rooms"} onClick={() => go("rooms")}><Hash size={14} /> Rooms</button>
        <button type="button" aria-pressed={section === "agent-chats"} onClick={() => go("agent-chats")}><UserRound size={14} /> Agent Chat</button>
      </div>
      {section === "rooms" ? <RoomList chats={chats} groups={groups} active={page === section ? active : null} select={select}
        addGroup={addGroup} editGroup={editGroup} disabled={disabled} participants={participants} openProfile={openProfile} running={running} />
        : section === "agent-chats" ? <AgentChatList agents={agents} chats={chats} active={page === section ? active : null} select={select} open={openAgent} running={running} />
        : <MainChatList chats={chats} active={page === section ? active : null} select={select} />}
    </div>
    <div className="sidebar-footer">
      <button className={"nav-btn " + (isSettingsPage(page) ? "current" : "")} onClick={() => go("settings")}><Settings size={18} strokeWidth={1.8} />Settings</button>
      <button type="button" className="profile user-profile-button" aria-label="Edit your profile" onClick={editProfile}><UserAvatar profile={userProfile} /><div><strong>{userProfile.name}</strong><span>{userProfile.handle ? "@" + userProfile.handle : "Your profile"}</span></div><ChevronsUpDown size={14} /></button>
    </div>
  </aside>;
}

function elapsedLabel(ms) {
  const seconds = ms / 1000;
  return seconds >= 60 ? Math.floor(seconds / 60) + "m " + Math.floor(seconds % 60) + "s" : seconds.toFixed(1) + "s";
}

const roomTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const roomDate = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const messageDate = message => Number.isFinite(message?.at) && Math.abs(message.at) <= 8.64e15 ? new Date(message.at) : null;

function sameReportSelection(previous, next) {
  if (previous === next) return true;
  if (!previous || !next || previous.size !== next.size) return false;
  for (const id of previous) if (!next.has(id)) return false;
  return true;
}

const ChatMessage = memo(function ChatMessage({ visibleReports, message, author, onProfile, onCopy, renderActions, run, pending, channel, workroom, grouped, openHtmlCanvas, documents, openDocument, userProfile, anchor, highlighted, mentionAgents, openMentionProfile, onMissionReply, onOpenPlan }) {
  const user = message.role === "user";
  const actions = renderActions?.();
  const liveEvent = message.events?.findLast(event => ["Running", "Awaiting approval"].includes(event.status) && event.tool);
  const activeMessage = !user && (Boolean(run) || Boolean(message.taskLive));
  const finalMetrics = activeMessage ? null : message.metrics;
  const activePhase = run?.phase || (liveEvent?.status === "Awaiting approval" ? "approval" : liveEvent ? "tools" : message.content ? "answering" : message.thought ? "thinking" : "waiting");
  const timestamp = (channel || workroom) && messageDate(message);
  const name = user ? userProfile.name : author.name;
  const artifacts = [...new Set((message.events || []).map(event => event.documentId).filter(Boolean))]
    .map(id => documents.get(id)).filter(Boolean);
  const fileArtifacts = [...new Map(artifacts
    .filter(file => file.source?.kind !== "report" && file.language !== "html")
    .map(file => [file.source?.path || file.id, file])).values()];
  const fileExports = (message.events || []).flatMap(event => event.artifact ? [event.artifact] : []);
  const charts = new Map();
  for (const artifact of artifacts) {
    if (artifact?.source?.kind !== "report" || visibleReports && !visibleReports.has(artifact.id)) continue;
    const chart = chartReportDocument(artifact.content);
    if (chart) charts.set(chartDataKey(chart.report), { artifact, report: chart.report });
  }
  const activityExtras = <>
      {message.missionReply?.checks?.map((check, index) => <p className="mission-reply-proof" key={index}><Terminal size={13} />
        <span>{check.detail || check.name} · exit {check.exitCode}{check.agent ? " · Ran by " + check.agent : ""}</span></p>)}

    <ChatFiles attachments={message.files} />
    <ChatEditedFiles events={message.events?.filter(event=>!event.fileChanges?.length || event.fileChanges.some(change=>change.path!==event.detail))}/>
    <ChatMemory references={message.memoryReferences}/><ChatMemory references={message.memorySaved} saved/>
    {!!message.skills?.length && <ChatDisclosure icon={ListChecks} label="Skills loaded" count={message.skills.length}><ul className="chat-memory-list">{message.skills.map((title,index)=><li key={index}>{title}</li>)}</ul></ChatDisclosure>}
    {!!message.missionReply?.files?.filter(path=>!message.events?.some(event=>event.detail===path)).length && <ChatDisclosure icon={FileText} label="Task files" count={message.missionReply.files.filter(path=>!message.events?.some(event=>event.detail===path)).length}><ul>{message.missionReply.files.filter(path=>!message.events?.some(event=>event.detail===path)).map(file=><li key={file}>{file}</li>)}</ul></ChatDisclosure>}
  </>;
  const hasActivityExtras = Boolean(message.missionReply?.checks?.length || message.files?.length || message.events?.some(event=>event.fileChanges?.length) || message.memoryReferences?.length || message.memorySaved?.length || message.skills?.length || message.missionReply?.files?.length);
  const diagnostics = !user && <ChatToolActivity livePhase={activeMessage ? activePhase : undefined} events={message.events} thought={message.thought} thoughtMs={message.thoughtMs} thoughtSegments={message.thoughtSegments} thoughtTruncated={message.thoughtTruncated} hasExtras={hasActivityExtras} documents={documents} task={message.missionReply} onReply={onMissionReply} openDocument={openDocument} openTask={id=>{const [runId,taskId]=id.split(':');onOpenPlan(runId,taskId);}}>{activityExtras}</ChatToolActivity>;
  return <article data-message-key={anchor} tabIndex={highlighted ? -1 : undefined} className={"message " + (channel ? "channel-message " : "") + (user ? "message-user" : "message-assistant") + (highlighted ? " message-highlight" : "") + (grouped && !activeMessage ? " message-continuation" : "")}>
    {user ? (channel || workroom) && <UserAvatar profile={userProfile} className="channel-user-avatar" />
      : onProfile ? <button type="button" className="avatar-trigger" aria-label={"View " + name + " profile"} onClick={onProfile}><AgentAvatar agent={author} /></button> : <AgentAvatar agent={author} />}
    <div className="message-body">
      {user && !channel && !workroom ? <div className="message-heading personal-message-heading"><UserAvatar profile={userProfile} /><span className="message-name">{name}</span>{actions && <div className="message-menu">{actions}</div>}</div> : <div className="message-heading" data-working={activeMessage ? activePhase : undefined}>
        {!user && onProfile ? <button type="button" className="message-name profile-link" onClick={onProfile}>{name}</button> : <span className="message-name">{name}</span>}
        {activeMessage && <AgentActivityBadge agent={author} phase={activePhase} name={name} open={event => { const runId = message.missionReply?.runId || run?.runId; if (runId) onOpenPlan(runId, message.missionReply?.taskId || null); else event.currentTarget.closest("article")?.querySelector(".chat-tools")?.setAttribute("open", ""); }} />}
        {timestamp && <time className="channel-message-time" dateTime={timestamp.toISOString()}>{roomTime.format(timestamp)}</time>}
        {actions && <div className="message-menu">{actions}</div>}
      </div>}
      {!activeMessage && message.taskStatusLabel && <div className="response-status task-status" role="status">{message.taskStatusLabel}</div>}
      {activeMessage && activePhase !== "question" && <>
        {diagnostics}
        <ResponseStatus phase={activePhase} startedAt={message.taskLive ? message.at : run?.startedAt ?? message.at} />
      </>}
      {!user && message.events?.filter(event => event?.approval?.id && !event.approval.automatic && event.approval.id !== pending?.id).map(event => <ToolApproval key={event.approval.id} request={event.approval} pending={pending} agent={author} />)}
      {message.missionReply && ["blocked","failed","changes_requested","needs_input","unverified"].includes(message.missionReply.result) && <p className="chat-task-alert" role="status"><CircleAlert size={14}/>{message.missionReply.result.replaceAll("_"," ")}</p>}
      <div className="markdown">
        {user ? <p className="user-text"><MentionText text={message.content} agents={mentionAgents} openProfile={openMentionProfile} linkify /></p> : message.content && (
          isHtmlDocument(message.content)
            ? <HtmlArtifact source={message.content} onCanvas={() => openHtmlCanvas(message.content)} />
            : <OpenHtmlCanvas.Provider value={openHtmlCanvas}>
              {message.deliveryWarning ? <><p className="message-error" role="status">{message.deliveryWarning.reason === "language_repair_failed" ? languageDeliveryWarning : message.deliveryWarning.message}</p><details className="chat-disclosure"><summary>Original model reply</summary><PrismMarkdown components={markdownOptions} mentionAgents={mentionAgents}>{chartMarkdown(message.content)}</PrismMarkdown></details></> : <StreamingMarkdown streaming={activeMessage} components={markdownOptions} mentionAgents={mentionAgents}>{chartMarkdown(message.content)}</StreamingMarkdown>}
            </OpenHtmlCanvas.Provider>
        )}
        {[...charts.values()].map(({ artifact, report }) => <InlineReport key={artifact.id} report={report} onCanvas={() => openDocument(artifact.id)} />)}
        {artifacts.filter(file => file.language === "html" && file.source?.kind !== "report").map(file => <HtmlArtifact key={file.id}
          source={file.content} title={file.title} onCanvas={() => openDocument(file.id)} />)}
        {message.error && <div className="message-error"><CircleAlert size={16} /> {message.error}</div>}
      </div>
      {user ? <ChatFiles attachments={message.files} /> :
        <ChatFiles files={fileArtifacts} exports={fileExports} openDocument={openDocument} />}
      {!activeMessage && diagnostics}
      {!user && (message.content || finalMetrics) && <div className="response-footer">
        {message.content && <button className="message-copy icon-btn" title="Copy response" aria-label="Copy response" onClick={() => onCopy(message.content)}><Copy size={15} /></button>}
        {Number.isFinite(finalMetrics?.elapsedMs) && <span title="Total time from send to finish"><Clock3 size={13} />{elapsedLabel(finalMetrics.elapsedMs)}</span>}
        {Number.isFinite(finalMetrics?.tokensPerSecond) && <span title={message.metrics.rateSource === "openrouter" ? "Output tokens divided by OpenRouter generation time" : message.metrics.rateSource === "estimated" ? "Approximate token/s from streamed text; the API has not reported live token counts" : message.metrics.rateSource === "stream" ? "API output tokens divided by observed stream time (approximate)" : message.metrics.rateSource === "mixed" ? "Estimated output rate across model calls using available timings" : "Decode speed reported by the model server"}><Gauge size={14} />{["stream", "mixed", "estimated"].includes(message.metrics.rateSource) ? "≈ " : ""}{message.metrics.tokensPerSecond.toFixed(1)} token/s</span>}
        {Number.isFinite(finalMetrics?.completionTokens) && <span title="Output tokens reported by the model server">{finalMetrics.completionTokens.toLocaleString("en-US")} tokens</span>}
      </div>}
    </div>
  </article>;
}, (prev, next) => (
  prev.message === next.message &&
  Boolean(prev.run) === Boolean(next.run) &&
  prev.run?.runId === next.run?.runId &&
  prev.run?.phase === next.run?.phase &&
  prev.run?.startedAt === next.run?.startedAt &&
  prev.grouped === next.grouped &&
  prev.highlighted === next.highlighted &&
  prev.channel === next.channel &&
  prev.workroom === next.workroom &&
  prev.pending?.id === next.pending?.id &&
  sameReportSelection(prev.visibleReports, next.visibleReports) &&
  prev.roomPins === next.roomPins &&
  prev.roomTitle === next.roomTitle &&
  prev.anchor === next.anchor &&
  prev.documents === next.documents &&
  prev.mentionAgents === next.mentionAgents &&
  prev.userProfile === next.userProfile &&
  prev.author?.name === next.author?.name &&
  prev.author?.icon === next.author?.icon &&
  prev.author?.color === next.author?.color &&
  prev.author?.avatarMode === next.author?.avatarMode &&
  prev.author?.prismAvatar === next.author?.prismAvatar &&
  prev.author?.avatar === next.author?.avatar &&
  prev.author?.mascot === next.author?.mascot
));

const roomPageSize = 60;
const roomPageStep = 45;

export default function Studio() {
  const [workspace, setWorkspace] = useState(emptyWorkspace);
  const [loaded, setLoaded] = useState(false);
  const [page, setPage] = useState("chat");
  const [sidebar, setSidebar] = useState(true);
  const navigation = useRef({entries:[],index:-1});
  const [,setNavigationVersion]=useState(0);
  useEffect(()=>{if(!loaded)return;const route={page,id:conversationLabels[page]?workspace.active:null};const history=navigation.current,current=history.entries[history.index];if(current?.page===route.page&&current?.id===route.id)return;history.entries=history.entries.slice(0,history.index+1);history.entries.push(route);history.index=history.entries.length-1;setNavigationVersion(v=>v+1);},[loaded,page,workspace.active]);
  const [mobile, setMobile] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [agentId, setAgentId] = useState("prism");
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState([]);
  const [keys, setKeys] = useState({});
  const [chatModelDraft, setChatModelDraft] = useState({});
  const [connectorKeys, setConnectorKeys] = useState({});
  const [token, setToken] = useState("");
  const [transientRun, setRunning] = useState(null);
  const [memoryAgent, setMemoryAgent] = useState("");
  const [transientApproval, setPending] = useState(null);
  const [transientQuestion, setTransientQuestion] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState({ runId:null, taskId:null });
  const [profileId, setProfileId] = useState(null);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [runDetailRequest,setRunDetailRequest]=useState(null);
  const [jump, setJump] = useState(null);
  const [roomPage, setRoomPage] = useState(null);
  const lastBySection = useRef({});
  const [toast, setToast] = useState("");
  const [storageError, setStorageError] = useState("");
  const [inspector, setInspector] = useState(null);
  const conversationTasksAnchor = useRef(null);
  const [previewState, setPreviewState] = useState({ tabs: [], activeId: null });
  const [dockWidth, setDockWidth] = useState(null);
  const [previewWidth, setPreviewWidth] = useState(null);
  const [artexToken, setArtexToken] = useState("");
  const storageRef = useRef(null);
  const latestWorkspace = useRef(workspace);
  latestWorkspace.current = workspace;
  const abortRef = useRef(null);
  const inputRef = useRef(null);
  const uploadRef = useRef(null);
  const importRef = useRef(null);
  const transcriptScroll = useRef(null);
  const followTranscript = useRef(true);
  const roomPageAnchor = useRef(null);
  const toastTimer = useRef(null);

  const { config, chats, connectors, active, theme, builtins, thinking, profile: userProfile } = workspace;
  const agents = useMemo(() => {
    const savedAgents = new Map(workspace.agents.map(item => [item.id, item]));
    return [...defaultAgents.map(item => ({ ...item, ...savedAgents.get(item.id) })),
      ...workspace.agents.filter(item => !defaultAgents.some(original => original.id === item.id))];
  }, [workspace.agents]);
  const activeChat = chats.find(item => item.id === active);
  const section = conversationLabels[page] ? page : conversationSection(activeChat, chats);
  const chat = activeChat && conversationSection(activeChat, chats) === page ? activeChat : undefined;
  const inConversation = page === "chat" || Boolean(chat);
  const isNewChat = page === "chat" && !chat;
  const roomAgent = agents.find(item => item.id === (chat?.agentId || agentId));
  const agent = roomAgent || agents[0];
  const profile = inspector === "profile" ? agents.find(item => item.id === profileId) : null;
  const viewingOwnProfile = Boolean(profile && chat?.direct && chat.agentId === profile.id);
  const channel = Boolean(chat && page === "rooms");
  const messageCount = chat?.messages.length || 0;
  const roomEnd = roomPage && roomPage.chatId === chat?.id ? roomPage.end : null;
  const visibleEnd = channel ? Math.min(roomEnd ?? messageCount, messageCount) : messageCount;
  const visibleStart = channel ? Math.max(0, visibleEnd - roomPageSize) : 0;
  const reportVisibility = useMemo(()=>reportPresentation((chat?.messages||[]).slice(visibleStart,visibleEnd),workspace.documents),[chat?.messages,visibleStart,visibleEnd,workspace.documents]);
  const canRunMission = Boolean(channel && chat.mode === "local" && chat.projectFolder);
  const mentionAgents = useMemo(() => inConversation ? new Map(agents.map(item => [agentHandle(item), item])) : null, [inConversation, agents]);
  const chatModelOptions = chat || chatModelDraft;
  const selectedModel = modelFor(workspace, chatModelOptions, agent, keys);
  const missingDm = Boolean(chat?.direct && !roomAgent);
  const localAccess = projectAccess(agent);
  const connectedForLocalWork = selectedModel.provider !== "demo";
  const localSetup = !chat?.projectFolder ? "folder" : !connectedForLocalWork ? "model" : localAccess === "off" ? "agent" : null;
  const documents = useMemo(() => new Map(workspace.documents.map(item => [item.id, item])), [workspace.documents]);
  const openPreviews = useMemo(() => previewState.tabs.flatMap(tab => {
    if (tab.file) return [tab];
    const document = documents.get(tab.documentId);
    return document ? [{ ...tab, document }] : [];
  }), [previewState.tabs, documents]);
  const activePreview = openPreviews.find(tab => tab.id === previewState.activeId) || openPreviews[0];
  const previewVisible = inspector === "canvas" && Boolean(activePreview);
  const parent = chats.find(item => item.id === chat?.parentId);
  const lastContext = chat?.messages.findLast(message => Number.isFinite(message.contextTokens ?? message.contextEstimate));
  const contextTokens = lastContext?.contextTokens ?? lastContext?.contextEstimate;

  function flash(text) {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3300);
  }

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1000px)");
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadStoredWorkspace(storageKey).then(({ database, data }) => {
      if (cancelled) { database?.close(); return; }
      storageRef.current = database;
      if (data) {
        const restored = hydrate(data);
        setWorkspace(restored);
        setPage(conversationSection(restored.chats.find(item => item.id === restored.active), restored.chats));
      }
      setLoaded(true);
    }).catch(() => { if (!cancelled) setStorageError("The saved workspace could not be loaded. Import a backup in Settings to restore it."); });
    return () => { cancelled = true; storageRef.current?.close(); };
  }, []);

  const activeStreamingRef = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    let current = true;
    let idleHandle = null;
    const save = () => persistWorkspace(storageRef.current, storageKey, latestWorkspace.current).then(() => { if (current) setStorageError(""); }).catch(() => { if (current) setStorageError("Workspace storage is unavailable. Export a backup in Settings."); });
    const delayMs = activeStreamingRef.current ? 2800 : 80;
    const timer = setTimeout(() => {
      if (activeStreamingRef.current && typeof window.requestIdleCallback === "function") {
        idleHandle = window.requestIdleCallback(save, { timeout: 1500 });
      } else {
        save();
      }
    }, delayMs);
    window.addEventListener("pagehide", save);
    return () => {
      current = false;
      clearTimeout(timer);
      if (idleHandle !== null && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idleHandle);
      window.removeEventListener("pagehide", save);
    };
  }, [workspace, loaded, transientRun]);

  useEffect(() => {
    followTranscript.current = true;
    if (chat) lastBySection.current[page] = chat.id;
  }, [page, active]);

  useLayoutEffect(() => {
    const scroller = transcriptScroll.current;
    if (!scroller) return;
    const anchor = roomPageAnchor.current;
    roomPageAnchor.current = null;
    if (anchor?.chatId === chat?.id && anchor?.key) {
      const target = [...scroller.querySelectorAll("[data-message-key]")].find(node => node.dataset.messageKey === anchor.key);
      target?.scrollIntoView({ block: anchor.block, inline: "nearest" });
    } else if (!jump && roomEnd === null && followTranscript.current) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }, [page, active, messageCount, jump, roomEnd]);

  useEffect(() => {
    const scroller = transcriptScroll.current;
    const transcript = scroller?.querySelector('.transcript');
    if (!transcript || jump || roomEnd !== null) return;
    let frame;
    const observer = new ResizeObserver(() => {
      if (!followTranscript.current) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (followTranscript.current) scroller.scrollTop = scroller.scrollHeight; });
    });
    observer.observe(transcript);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [page, active, jump, roomEnd]);

  useEffect(() => {
    if (!jump || jump.chatId !== chat?.id) return;
    const target = [...(transcriptScroll.current?.querySelectorAll("[data-message-key]") || [])].find(node => node.dataset.messageKey === jump.key);
    if (!target) return;
    followTranscript.current = false;
    target.scrollIntoView({ block: "center", inline: "nearest" });
    target.focus({ preventScroll: true });
  }, [chat?.id, jump]);

  const patchWorkspace = patch => setWorkspace(previous => ({ ...previous, ...patch }));
  function navigateHistory(direction) {
    const history=navigation.current,index=history.index+direction,target=history.entries[index];
    if(!target)return;
    const apply=()=>{history.index=index;setNavigationVersion(v=>v+1);if(conversationLabels[target.page])select(target.id,undefined,target.page);else go(target.page);};
    apply();
  }
  function go(next) {
    setTasksOpen(false);
    if (next === page) { setMobile(false); return; }
    if (conversationLabels[next]) {
      const previous = chats.find(item => item.id === lastBySection.current[next] && conversationSection(item, chats) === next);
      const first = next === "rooms" ? chats.find(item => !item.parentId && conversationSection(item, chats) === next) : null;
      select(previous?.id || first?.id || null, undefined, next);
      return;
    }
    setPage(next);
    setMobile(false);
    setInspector(null);
  }
  const search = () => setDialog({ type: "search" });
  function showPreview(tab) {
    setPreviewState(current => {
      const index = current.tabs.findIndex(item => item.id === tab.id);
      return {
        tabs: index < 0 ? [...current.tabs, tab] : tab.file ? current.tabs.with(index, tab) : current.tabs,
        activeId: tab.id,
      };
    });
    setInspector("canvas");
  }
  function openFile(path, content, language, chatId) {
    const id = "file:" + JSON.stringify([chatId, path.replaceAll("\\", "/")]);
    showPreview({ id, file: { path, content, language, chatId } });
  }
  function openCanvas(id) {
    showPreview({ id: "document:" + id, documentId: id });
  }
  function closePreview(id) {
    setPreviewState(current => {
      const index = current.tabs.findIndex(item => item.id === id);
      if (index < 0) return current;
      const tabs = current.tabs.filter(item => item.id !== id);
      const activeId = current.activeId === id ? (tabs[index] || tabs.at(-1))?.id || null : current.activeId;
      return { tabs, activeId };
    });
  }
  function configureProject() {
    setDialog({ type: "room", item: chat || { title: "New chat", kind: "chat", agentId }, parent, mode: "local", projectSetup: true });
  }
  const editProfile = () => setDialog({ type: "user-profile" });
  function select(id, key, destination) {
    setTasksOpen(false);
    const chats = latestWorkspace.current.chats;
    const item = chats.find(row => row.id === id);
    patchWorkspace({ active: item?.id || null });
    if (chat?.id !== item?.id || !key) {
      setInspector(item?.mode === "pentest" && !key ? "pentest" : null);
    }
    if (item?.id !== chat?.id || !key) { setDraft(""); setFiles([]); }
    setDialog(null);
    const nextPage = destination || conversationSection(item, chats);
    const targetIndex = key && item && nextPage === "rooms" ? item.messages.findIndex((message, index) => messageKey(message, index) === key) : -1;
    const jumpEnd = targetIndex >= 0 ? Math.max(roomPageSize, targetIndex + Math.ceil(roomPageSize / 2)) : null;
    setRoomPage(jumpEnd !== null && jumpEnd < item.messages.length ? { chatId: item.id, end: jumpEnd } : null);
    if (!key) followTranscript.current = true;
    setJump(key && item ? { chatId: item.id, key } : null);
    setPage(nextPage);
    setMobile(false);
  }
  function pageRoom(direction) {
    const end = direction === "earlier"
      ? Math.max(roomPageSize, visibleEnd - roomPageStep)
      : direction === "newer" ? Math.min(messageCount, visibleEnd + roomPageStep) : messageCount;
    if (direction === "latest") {
      followTranscript.current = true;
    } else {
      const index = direction === "earlier" ? visibleStart : visibleEnd - 1;
      roomPageAnchor.current = { chatId: chat.id, key: messageKey(chat.messages[index], index), block: direction === "earlier" ? "end" : "start" };
      followTranscript.current = false;
    }
    setJump(null);
    setRoomPage(end === messageCount ? null : { chatId: chat.id, end });
  }
  function startConversation() {
    if (section === "rooms") { setDialog({ type: "room" }); return; }
    lastBySection.current.chat = null;
    setAgentId("prism");
    setChatModelDraft({});
    select(null, undefined, "chat");
  }

  useEffect(() => {
    function shortcut(event) {
      const control = event.ctrlKey || event.metaKey;
      if (control && event.key.toLowerCase() === "k") { event.preventDefault(); setDialog({ type: "search" }); }
      if (control && event.key.toLowerCase() === "n" && !abortRef.current) { event.preventDefault(); startConversation(); }
      if (event.key === "Escape" && !event.defaultPrevented) { setDialog(null); setMobile(false); }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });

  const api = useCallback(async function api(data, signal) {
    const response = await fetch("/api/agent", { method: "POST", signal, headers: { "Content-Type": "application/json", ...(token ? { "x-prism-access": token } : {}) }, body: JSON.stringify(data) });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || "Request failed (" + response.status + ").");
    }
    return response.headers.get("Content-Type")?.includes("application/x-ndjson") ? response : response.json();
  }, [token]);

  async function syncSkillFolder(path, { add = false, useDefault = false, signal } = {}) {
    const result = await api({ action: "local_work", operation: "skills_scan", folder: path, useDefault }, signal);
    if (signal?.aborted) return result;
    const { folder, skills } = result;
    setWorkspace(previous => {
      const registered = previous.skillFolders.some(item => item.id === folder.id);
      if (!useDefault && !registered && (!add || previous.skillFolders.filter(item => !item.isDefault).length >= 20)) return previous;
      const folderIds = new Set([folder.id]);
      if (useDefault) {
        for (const item of previous.skillFolders) if (item.isDefault) folderIds.add(item.id);
      }
      const existing = new Map(previous.skills.filter(item => item.folderId === folder.id).map(item => [item.id, item]));
      const linked = skills.map(item => ({
        ...item, enabled: existing.get(item.id)?.enabled ?? true,
      }));
      return {
        ...previous,
        skillFolders: useDefault ? [folder, ...previous.skillFolders.filter(item => !folderIds.has(item.id))]
          : registered ? previous.skillFolders : [...previous.skillFolders, folder],
        skills: [...previous.skills.filter(item => !folderIds.has(item.folderId)), ...linked],
      };
    });
    return result;
  }

  const refreshSavedSkillFolders = useEffectEvent(signal => {
    void syncSkillFolder(undefined, { useDefault: true, signal }).catch(() => {});
    for (const folder of workspace.skillFolders) {
      if (!folder.isDefault) void syncSkillFolder(folder.path, { signal }).catch(() => {});
    }
  });

  useEffect(() => {
    if (!loaded) return;
    const controller = new AbortController();
    refreshSavedSkillFolders(controller.signal);
    return () => controller.abort();
  }, [loaded, api]);

  function unlinkSkillFolder(folderId) {
    setWorkspace(previous => ({
      ...previous,
      skillFolders: previous.skillFolders.filter(item => item.id !== folderId),
      skills: previous.skills.filter(item => item.folderId !== folderId),
    }));
  }

  useEffect(() => {
    if (!loaded || !localRouterProfile()) return;
    const ids = [{ ...workspace.config, id: defaultConnection }, ...workspace.modelConnections]
      .filter(item => item.provider === "openrouter" && item.auth === "oauth").map(item => item.id);
    if (!ids.length) return;
    const controller = new AbortController();
    Promise.resolve().then(() => api({ action: "openrouter_credentials", operation: "load", owner: routerOwner(), ids }, controller.signal))
      .then(result => { if (!controller.signal.aborted) setKeys(previous => ({ ...result.keys, ...previous })); })
      .catch(() => {});
    return () => controller.abort();
  }, [api, loaded, workspace.config, workspace.modelConnections]);

  useEffect(() => {
    if (!loaded || !localRouterProfile()) return;
    const connections = [{ ...workspace.config, id: defaultConnection }, ...workspace.modelConnections]
      .filter(item => item.provider !== "demo" && !nativeProvider(item.provider) && item.auth !== "oauth" && item.url)
      .map(({ id, provider, url }) => ({ id, provider, url }));
    if (!connections.length) return;
    const controller = new AbortController();
    api({ action: "model_credentials", operation: "load", owner: routerOwner(), connections }, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setKeys(previous => ({ ...result.keys, ...previous }));
        if (result.errors?.length) flash("Some saved model keys could not be restored. Save them again in Models.");
      })
      .catch(error => { if (!controller.signal.aborted) flash(error.message); });
    return () => controller.abort();
  }, [api, loaded, workspace.config, workspace.modelConnections]);

  const syncAppAccounts=useAppConnectionSync({api,loaded,setWorkspace});
  useEffect(()=>{if(!loaded)return;let stopped=false;api({action:"app_connections",operation:"list",owner:appConnectionOwner()}).then(value=>{if(!stopped)syncAppAccounts(value.accounts);}).catch(()=>{});return()=>{stopped=true;};},[api,loaded,syncAppAccounts]);
  const recoverIds = useMemo(() => taskRecoveryRunIds(workspace, chat?.id), [workspace.chats, workspace.runSync, chat?.id]);
  const runCenter = useRunCenter({ api, loaded, chatId: chat?.id, setWorkspace, flash, recoverIds });
  activeStreamingRef.current = Boolean(transientRun || runCenter.active);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const approvalBootstrap = useRef(false);
  const approvalReady = Boolean(runCenter.approval?.configured);
  const approvalMode = runCenter.approval?.configured ? runCenter.approval.mode : workspace.approvalMode;
  useEffect(() => {
    if (!loaded || !runCenter.approval) return;
    if (runCenter.approval.configured) {
      setWorkspace(previous => previous.approvalMode === runCenter.approval.mode ? previous : { ...previous, approvalMode: runCenter.approval.mode });
      return;
    }
    if (approvalBootstrap.current) return;
    approvalBootstrap.current = true;
    runCenter.act("set_approval_mode", { mode: workspace.approvalMode || "auto", initialize: true }).catch(()=>{approvalBootstrap.current=false;});
  }, [loaded, runCenter.approval?.configured, runCenter.approval?.mode]);
  async function changeApprovalMode(mode) {
    setApprovalBusy(true);
    try { await runCenter.act("set_approval_mode", { mode }); }
    catch { /* The shared control reports the failure through Run Center. */ }
    finally { setApprovalBusy(false); }
  }
  const durable = runCenter.active;
  const waitingRun = runCenter.runs.find(run => run.chatId === chat?.id && run.status === "approval" && run.pending) || durable;
  const waiting = waitingRun?.pending;
  const liveAnswerId = transientRun ? transientRun.answerId : durable?.answer?.id;
  const running = transientRun || (durable ? { ...durable, runId: durable.id, id: durable.chatId, phase: durable.questions?.some(question => question.agentId === durable.agentId) ? "question" : durable.phase || "waiting" } : null);
  const pending = transientApproval || (waiting && { ...waiting, delegation: null, finish: (approved, reason, delegate) => runCenter.act("decide", { id: waitingRun.id, approvalId: waiting.id, approved, reason, delegate }).catch(() => {}) });
  const questions = runCenter.runs.filter(run => run.chatId === chat?.id).flatMap(run =>
    (run.questions || []).map(question => ({ question, runId: run.id })));
  if (transientQuestion && transientQuestion.chatId === chat?.id) questions.push({ question: transientQuestion });

  const participantIds = channel ? new Set([agent.id, ...(chat.memberAgentIds || chat.messages.filter(message => message.role === "assistant").map(message => message.agentId)), ...(running?.id === chat.id ? [running.agentId] : [])]) : new Set();
  const participants = agents.filter(item => participantIds.has(item.id));

  useEffect(() => {
    if (!pending || pending.chatId !== chat?.id) return;
    const card = [...(transcriptScroll.current?.querySelectorAll("[data-approval-id]") || [])].find(node => node.dataset.approvalId === pending.id);
    card?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pending?.id, chat?.id]);

  function updateChat(id, change) {
    setWorkspace(previous => ({ ...previous, chats: previous.chats.map(item => item.id === id ? change(item) : item) }));
  }

  function requestUserAnswer(request, signal) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      function clear() {
        signal.removeEventListener("abort", stop);
        setTransientQuestion(current => current?.id === request.id ? null : current);
        setRunning(current => current?.phase === "question" ? { ...current, phase: "tools" } : current);
      }
      function stop() {
        clear();
        reject(signal.reason);
      }
      signal.addEventListener("abort", stop, { once: true });
      setTransientQuestion({ ...request, finish(input) {
        signal.throwIfAborted();
        const answer = resolveQuestionAnswer(request, input);
        clear();
        resolve(answer);
      } });
      setRunning(current => current ? { ...current, phase: "question" } : current);
    });
  }

  function requestApproval(tool, args, signal, request) {
    if (approvalMode === "auto" && tool.name !== "delete_file") return Promise.resolve({ approved: true, request: { ...request, automatic: true } });
    return new Promise(resolve => {
      let settled = false;
      function finish(approved, reason = "", automatic = false) {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", stop);
        setPending(current => current?.id === request.id ? null : current);
        setRunning(current => current?.phase === "approval" ? { ...current, phase: "tools" } : current);
        const note = typeof reason === "string" && !containsMemorySecret.test(reason) ? reason.trim().slice(0, 400) : "";
        if (!approved && !signal.aborted && workspace.memoryLearning !== false) {
          const member = agents.find(item => item.id === request.agentId);
          const room = chats.find(item => item.id === request.chatId) || { id: request.chatId };
          if (member && member.memory !== "off") {
            const lesson = note ? "The user declined **" + request.title + "**. Reason: " + note : "The user declined **" + request.title + "**. Ask before retrying this action in this conversation.";
            setWorkspace(previous => previous.memoryLearning === false ? previous : rememberLearned(previous, { allowProposal: Boolean(note), notes: [{ kind: "lesson", title: request.title + " declined", content: lesson, tags: "approval" }] }, member, room, { chatId: request.chatId, messageId: request.messageId }));
          }
        }
        resolve({ approved, reason: note, ...(automatic ? { request: { ...request, automatic: true } } : {}) });
      }
      function stop() { finish(false); }
      if (signal.aborted) return resolve({ approved: false });
      signal.addEventListener("abort", stop, { once: true });
      setPending({ ...request, tool, args, finish });
      setRunning(current => current ? { ...current, phase: "approval" } : current);
    });
  }

  useEffect(() => {
    if (approvalMode === "auto" && transientApproval?.tool?.name !== "delete_file" && transientApproval?.finish) transientApproval.finish(true, "", true);
  }, [approvalMode, transientApproval?.id]);

  const actions = createStudioActions({ runCenter, workspace, chat, agent, agents, draft, files, keys, connectorKeys, chatModelDraft, abortRef, api, requestApproval, requestUserAnswer, setWorkspace, setRunning, setDraft, setFiles, setPage, setInspector, openDocument: openCanvas, setDialog, flash });
  const createCanvas = actions.createDocument;
  function openPlan(runId, taskId) {
    setDockWidth(Math.min(880, window.innerWidth - 32));
    setSelectedPlan({ runId, taskId });
    setInspector("plans");
  }

  async function copyTaskId(id) {
    try { await copyText(id); flash("Task ID copied"); }
    catch { flash("Clipboard unavailable"); }
  }

  async function openMissionRun(id) {
    try {
      const { run } = await runCenter.act("get", { id });
      runCenter.setDetail(run);
      setRunDetailRequest({id:run.id,nonce:crypto.randomUUID()});
      go("runs");
    } catch { /* The run request reports its own error. */ }
  }

  function submit(retry) {
    if (!loaded || missingDm || running || (selectedModel.provider !== "demo" && !approvalReady) || (!retry && !draft.trim() && !files.length)) return;
    if (selectedModel.provider !== "demo" && !nativeProvider(selectedModel.provider) && !selectedModel.model) {
      flash("Choose a model from the chat composer.");
      return;
    }
    if (channel) {
      setRoomPage(null);
      setJump(null);
      followTranscript.current = true;
    }
    void actions.submit(retry);
  }

  function openProfile(id) {
    if (!id) return;
    setProfileId(id);
    setInspector("profile");
    setMobile(false);
  }

  function cloneAgent(item) {
    setDialog({ type: "agent", item: { ...item, id: undefined, name: item.name + " copy", handle: agentHandle(item) + "-copy" } });
  }

  function openAgentChat(id) {
    if (chat?.direct && chat.agentId === id) { openProfile(id); return; }
    const existing = chats.find(item => item.direct && item.agentId === id);
    if (existing) { select(existing.id); return; }
    actions.saveRoom({ direct: true, title: agents.find(item => item.id === id)?.name || "Agent chat", agentId: id, mode: "chat" });
    setMobile(false);
  }

  function messageActions(message, index) {
    const id = message.id || "legacy:" + index;
    const pinned = (chat.pins || []).includes(id);
    return <ActionMenu label="Message actions" trigger={<Ellipsis size={17} />} className="message-trigger" align="end">
      <MenuItem onClick={() => setDialog({ type: "room", parent: chat, source: { chatId: chat.id, messageId: id }, seed: message.content })}><MessageSquare size={15} />Start thread</MenuItem>
      <MenuItem onClick={() => actions.updateRoom(chat.id, { pins: pinned ? chat.pins.filter(item => item !== id) : [...(chat.pins || []), id] })}><Pin size={15} />{pinned ? "Unpin message" : "Pin message"}</MenuItem>
      <MenuItem onClick={() => {
        const source = canvasSource(message.content);
        createCanvas("Message in " + chat.title, source.content, source.language);
      }}><FileText size={15} />Open in Canvas</MenuItem>
      <MenuItem onClick={() => actions.remember({ title: "", content: message.content.slice(0, 12000), source: { chatId: chat.id, messageId: id } })}><Brain size={15} />Remember this</MenuItem>
    </ActionMenu>;
  }

  async function attach(event) {
    const selected = Array.from(event.target.files);
    event.target.value = "";
    if (selected.length) await attachFiles(selected);
  }

  async function attachFiles(incomingFiles) {
    const selected = incomingFiles.slice(0, Math.max(0, 4 - files.length));
    try {
      if (!selected.length) { flash("You can attach up to four files per message."); return; }
      const incoming = await Promise.all(selected.map(async file => {
        if (file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(file.name)) return prepareChatImage(file);
        if (/\.(pdf|docx|xlsx)$/i.test(file.name)) {
          if (file.size > 5_000_000) throw new Error("Choose a PDF, DOCX or XLSX file up to 5 MB.");
          const response = await fetch("/api/agent?document=" + encodeURIComponent(file.name), { method: "POST", headers: { "Content-Type": "application/octet-stream", ...(token ? { "x-prism-access": token } : {}) }, body: file, signal: AbortSignal.timeout(60000) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Could not read this document.");
          return { name: file.name, text: data.text, document: true };
        }
        if (file.size > 96_000 || !/\.(txt|md|csv|tsv|json|log|xml|yaml|yml|js|jsx|ts|tsx|py|html|css)$/i.test(file.name)) throw new Error("Choose text, code, CSV or JSON files up to 96 KB each.");
        return { name: file.name, text: await file.text() };
      }));
      setFiles(previous => [...previous, ...incoming.filter(file => !previous.some(item => item.name === file.name))].slice(0, 4));
      inputRef.current?.focus();
    } catch (error) { flash(error.message); }
  }

  async function importBackup(event) {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > 100_000_000) throw new Error("This backup exceeds the import size limit.");
      const backup = JSON.parse(await file.text());
      const incoming = hydrate(backup);
      setDialog({ type: "import", incoming, references: backupReferences(backup) });
    } catch (error) { flash(error.message); }
  }

  async function restoreBackup() {
    const {incoming, references} = dialog;
    try {
      await restoreWorkspaceReferences(references, localStorage, () => persistWorkspace(storageRef.current, storageKey, incoming));
      latestWorkspace.current = incoming;
      setWorkspace(incoming);
      // Reload cached Run Center / account identities before making more requests.
      location.reload();
    } catch (error) { flash("Workspace import failed: " + error.message); }
  }

  function saveAgent(draft) {
    const item = { ...draft, name: draft.name.trim(), id: draft.id || crypto.randomUUID(), custom: !defaultAgents.some(agent => agent.id === draft.id) };
    item.handle = agentHandle(item);
    if (!item.handle || agents.some(agent => agent.id !== item.id && agentHandle(agent) === item.handle)) { flash("Choose a unique agent handle."); return; }
    if (!item.name || !item.prompt.trim()) return;
    setWorkspace(previous => ({ ...previous, agents: [...previous.agents.filter(agent => agent.id !== item.id), item] }));
    setDialog(null);
    flash("Agent saved");
  }

  function saveConnector(draft, key) {
    const item = { ...draft, name: draft.name.trim(), id: draft.id || crypto.randomUUID() };
    if (!item.name) return;
    setWorkspace(previous => ({ ...previous, connectors: [...previous.connectors.filter(connector => connector.id !== item.id), item] }));
    setConnectorKeys(previous => ({ ...previous, [item.id]: key }));
    setDialog(null);
    flash("Connector saved");
  }

  function removeRouterKey(id) {
    if (!localRouterProfile()) return;
    Promise.resolve().then(() => api({ action: "openrouter_credentials", operation: "remove", owner: routerOwner(), id }))
      .catch(error => flash(error.message));
  }

  async function saveModel(draft, secret, useNow) {
    const base = draft.id === defaultConnection;
    const config = modelConfig(draft);
    const savedRouter = config?.provider === "openrouter" && config.auth === "oauth" && secret?.startsWith("prism-router:");
    if (!config || (config.provider !== "demo" && !nativeProvider(config.provider) && (!config.url || (!config.model && !secret && !["strata", "ollama", "lmstudio", "custom"].includes(config.provider)))) || (config.auth === "oauth" && !secret)) return null;
    const item = base ? { ...config, id: defaultConnection } : connectionFrom({ ...draft, id: draft.id || crypto.randomUUID() });
    if (!item) return null;
    const former = base ? workspace.config : workspace.modelConnections.find(row => row.id === item.id);
    if (localRouterProfile()) {
      if (config.provider !== "demo" && !nativeProvider(config.provider) && config.auth !== "oauth") {
        await api({ action: "model_credentials", operation: "save", owner: routerOwner(), connection: { id: item.id, provider: config.provider, url: config.url }, key: secret || "" });
      } else {
        await api({ action: "model_credentials", operation: "remove", owner: routerOwner(), id: item.id });
      }
    }
    if (former?.provider === "openrouter" && former.auth === "oauth" && !savedRouter) removeRouterKey(item.id);
    setKeys(previous => ({ ...previous, [item.id]: secret }));
    const changedAccount = Boolean(former && (former.provider !== config.provider || former.url !== config.url || keys[item.id] !== secret));
    setWorkspace(previous => ({
      ...previous,
      ...(base ? { config } : { modelConnections: [item, ...previous.modelConnections.filter(row => row.id !== item.id)], defaultModelId: useNow ? item.id : previous.defaultModelId }),
      ...(changedAccount ? {
        modelCapabilities: previous.modelCapabilities.filter(row => row.connectionId !== item.id),
        chats: previous.chats.map(room => room.modelCapability?.connectionId === item.id ? { ...room, modelCapability: undefined } : room),
      } : {}),
    }));
    return item;
  }
  async function removeModel(id) {
    if (localRouterProfile()) await api({ action: "model_credentials", operation: "remove", owner: routerOwner(), id });
    const former = workspace.modelConnections.find(row => row.id === id);
    if (former?.provider === "openrouter" && former.auth === "oauth") removeRouterKey(id);
    setWorkspace(previous => ({ ...previous, defaultModelId: previous.defaultModelId === id ? null : previous.defaultModelId, modelCapabilities: previous.modelCapabilities.filter(item => item.connectionId !== id), modelConnections: previous.modelConnections.filter(item => item.id !== id), agents: previous.agents.map(item => item.modelConnectionId === id ? { ...item, modelConnectionId: undefined } : item), chats: previous.chats.map(item => item.modelConnectionId === id ? { ...item, modelConnectionId: undefined, modelOverride: undefined, modelEffort: undefined, modelCapability: undefined } : item) }));
    setChatModelDraft(previous => previous.modelConnectionId === id ? {} : previous);
    setKeys(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== id)));
  }
  function saveCapability(item, replace = true) {
    setWorkspace(previous => {
      const entries = previous.modelCapabilities || [];
      if (!replace && entries.some(row => row.id === item.id)) return previous;
      return { ...previous, modelCapabilities: [item, ...entries.filter(row => row.id !== item.id)].slice(0, 300) };
    });
  }

  function recordProbeUsage(row) {
    setWorkspace(previous => ({ ...previous, usage: [row, ...previous.usage].slice(0, 50000) }));
  }

  function updateChatModel(values) {
    if (chat) actions.updateRoom(chat.id, values);
    else setChatModelDraft(previous => ({ ...previous, ...values }));
  }

  const label = page === "runs" ? "Run history" : page === "evals" ? "Evals" : page === "usage" ? "Usage" : conversationLabels[page] || (isSettingsPage(page) ? "Settings" : nav.find(item => item.id === page)?.label);
  const closeDialog = () => setDialog(null);
  const lastMessage = chat?.messages.at(-1);

  function renderProfile() {
    return <AgentProfile key={profile.id} agent={profile} config={modelFor(workspace, null, profile, keys)} thinking={thinking} connectors={connectors} skills={workspace.skills} builtins={builtins}
      embedded={page === "agents"} floating={!inConversation && page !== "agents"} activeDm={viewingOwnProfile} run={running?.agentId === profile.id ? running : runCenter.runs.find(item=>item.agentId===profile.id && ["running","approval"].includes(item.status))} onBack={channel ? ()=>setInspector("members") : undefined} onClose={() => setInspector(null)}
      onMessage={() => openAgentChat(profile.id)} onEdit={() => setDialog({ type: "agent", item: profile })} onClone={() => cloneAgent(profile)} onMemory={() => { setMemoryAgent(profile.id); go("memories"); }} />;
  }

  function openWorkroom(kind) {
    const next=inspector===kind?null:kind;
    setInspector(next);
  }

  function renderWorkforce() {
    return <WorkforceIndicator agents={agents} runs={runCenter.runs} fallback={transientRun && { ...transientRun, agent: agents.find(item => item.id === transientRun.agentId)?.name }} overview={()=>setTasksOpen(true)}/>;
  }
  const managementControls = <>
    {renderWorkforce()}
    <button type="button" className="icon-btn mobile-menu" aria-label="Open menu" onClick={() => setMobile(!mobile)}><Menu size={20}/></button>
    
  </>;

  const previewDock = activePreview && <WorkspaceDock tab="canvas" hidden={!previewVisible} width={previewWidth} setWidth={setPreviewWidth}
    previews={openPreviews} activePreview={activePreview.id} selectPreview={id => setPreviewState(current => ({ ...current, activeId: id }))}
    closePreview={closePreview} create={createCanvas} close={() => setInspector(null)}
    save={item => actions.saveItem("documents", item)} remember={actions.remember} />;
  const workspaceDock = inspector !== "room" && inspector !== "canvas" && isDockTab(inspector) && <WorkspaceDock run={running?.id === chat?.id ? running : null} tab={inspector} width={dockWidth} setWidth={setDockWidth} close={() => setInspector(null)} project={chat || activeChat} api={api} openFile={openFile} configure={inConversation && !chat?.direct ? configureProject : undefined} chat={chat} livePlans={{ agents, openDocument:openCanvas, runs: [...new Map([...(chat || activeChat)?.messages.flatMap(message => message.missionRun ? [message.missionRun] : []) || [], ...runCenter.runs.filter(run => run.chatId === (chat || activeChat)?.id && run.teamPlan).map(run => ({ ...run, mission: run.teamPlan }))].map(run => [run.id, run])).values()].reverse().map(planView).filter(Boolean), loadTask: taskId => runCenter.request("get_task", { taskId, chatId: (chat || activeChat)?.id }), replyTask: actions.followTask, selectedRun: selectedPlan.runId, selectedTask: selectedPlan.taskId, select:(runId,taskId) => setSelectedPlan({runId,taskId}), openRun:openMissionRun, copy:copyTaskId }} jump={select} details={chat && <>
      <div className="action-row"><Button onClick={() => actions.remember({})}><Plus size={15} /> Memory</Button></div>
      {channel && <section className="channel-participants" aria-label="Agents in this conversation">
        <h3>Agents in this conversation</h3>
        {participants.map(item => <button type="button" className="agent-card-identity" key={item.id} onClick={() => openProfile(item.id)}><AgentAvatar agent={item} size="small" /><span><strong>{item.name}</strong><small>@{agentHandle(item)}</small></span></button>)}
      </section>}
      <h3>Pinned messages</h3>{chat.messages.filter((message, index) => chat.pins?.includes(message.id || "legacy:" + index)).map((message, index) => <p className="pentest-record" key={message.id || index}><Pin size={13} /> {message.content.slice(0, 360)}</p>)}
            <h3>Threads</h3>{chats.filter(item => item.parentId === chat.id).map(item => <button className="text-btn" key={item.id} onClick={() => select(item.id)}>{item.title}</button>)}
    </>} />;

  const quotaAccounts = useProviderUsageAccounts(api, loaded, page === "models");
  const quotaConnections = useMemo(() => [{ ...workspace.config, id: defaultConnection }, ...workspace.modelConnections]
    .filter(item => ["anthropic", "gemini"].includes(item.provider) && Boolean(keys[item.id])), [workspace.config, workspace.modelConnections, keys]);
  const providerUsage = {
    usage: workspace.usage, provider: selectedModel.provider, connectionId: selectedModel.id,
    model: selectedModel.model, quotaConnections, ...quotaAccounts, openModels: () => go("models"),
  };

  return <StudioTheme.Provider value={theme === "black" ? "dark" : theme === "white" ? "light" : theme}><div className="studio" data-theme={theme}><DesktopTitlebar theme={theme} title={inConversation ? (isNewChat ? null : chat?.direct ? agent.name : chat?.title) : label} context={inConversation && <ContextButton chat={chat}/>} usage={<ProviderUsageButtons {...providerUsage}/>} /><button type="button" className="window-sidebar-toggle" aria-label={sidebar ? "Collapse sidebar" : "Expand sidebar"} title={sidebar ? "Collapse sidebar" : "Expand sidebar"} aria-expanded={sidebar} onClick={() => { setSidebar(value => !value); setMobile(false); }}><PanelLeft size={18}/></button><nav className="window-history-controls" aria-label="Navigation history"><button type="button" aria-label="Go back" title="Go back" disabled={navigation.current.index<=0} onClick={()=>navigateHistory(-1)}><ChevronLeft size={18}/></button><button type="button" aria-label="Go forward" title="Go forward" disabled={navigation.current.index>=navigation.current.entries.length-1} onClick={()=>navigateHistory(1)}><ChevronRight size={18}/></button></nav>
    <input type="file" ref={uploadRef} hidden multiple onChange={attach} accept=".txt,.md,.csv,.tsv,.json,.log,.xml,.yaml,.yml,.js,.jsx,.ts,.tsx,.py,.html,.css,.pdf,.docx,.xlsx,image/png,image/jpeg,image/webp" />
    <input type="file" ref={importRef} hidden onChange={importBackup} accept=".json,application/json" />
    {mobile && <button className="mobile-scrim" aria-label="Close sidebar" onClick={() => setMobile(false)} />}
    <div className={"sidebar-shell " + (!sidebar ? "sidebar-collapsed " : "") + (mobile ? "mobile-open" : "")}>
      <Sidebar collapsed={!sidebar && !mobile} page={page} section={section} go={next => { if (next === "memories") setMemoryAgent(""); go(next); }} start={startConversation} userProfile={userProfile} editProfile={editProfile} select={select} chats={chats} groups={workspace.groups} agents={agents} participants={participants} openProfile={openProfile} addGroup={() => setDialog({ type: "group", name: "" })} editGroup={group => setDialog({ type: "group", name: group.name, group })} running={running} active={active} disabled={Boolean(running)} openAgent={openAgentChat} hide={() => { if (mobile) setMobile(false); else setSidebar(value => !value); }} />
    </div>
    <main className={"main " + (inConversation ? "conversation-shell" : "main-manage") + (previewVisible ? " main-with-preview" : "")}>
      {inConversation && !isNewChat && <header className={"topbar workspace-topbar" + (inConversation ? " conversation-header" : "") + (channel ? " channel-topbar" : "")}>
        <div className="breadcrumb"><button className="icon-btn mobile-menu" aria-label="Open menu" onClick={() => setMobile(!mobile)}><Menu size={20} /></button>
          {inConversation ? <ChatHeading chat={chat} channel={channel} agent={roomAgent ? agent : null} participants={participants} open={() => chat?.direct && roomAgent ? openProfile(agent.id) : channel ? setInspector(inspector === "members" ? null : "members") : chat ? setInspector(inspector === "room" ? null : "room") : undefined} /> : <><span className="crumb-home">Workspace</span><span className="crumb-slash">/</span><strong>{label}</strong></>}
        </div>
        <div className="top-actions">
          {renderWorkforce()}
          {chat && <><PinnedMessages chat={chat} agents={agents} profile={userProfile} jump={select} update={values=>actions.updateRoom(chat.id,values)}/><ProviderUsageButtons {...providerUsage} web/><ContextButton chat={chat} className="web-context-button"/><button ref={conversationTasksAnchor} type="button" className="icon-btn workroom-tasks-button" aria-label="Conversation tasks" title="Conversation tasks" aria-haspopup="dialog" aria-expanded={inspector==="workroom"} onClick={()=>openWorkroom("workroom")}><ListChecks size={18}/></button></>}
          {chat && <button type="button" className="global-workspace-search chat-header-search" aria-label="Search chats" title="Search this conversation" onClick={() => setDialog({ type: "search", scope: "current" })}><Search size={18}/></button>}
          {chat && <button type="button" className="icon-btn chat-members-action" aria-label={chat.direct ? "Agent profile" : channel ? "Members" : "Conversation details"} title={chat.direct ? "Agent profile" : channel ? "Members" : "Conversation details"} aria-expanded={chat.direct ? profile?.id === agent.id : inspector === (channel ? "members" : "room")} onClick={() => chat.direct && roomAgent ? (profile?.id === agent.id ? setInspector(null) : openProfile(agent.id)) : setInspector(inspector === (channel ? "members" : "room") ? null : channel ? "members" : "room")}>
            {chat.direct ? <UserRound size={18}/> : <Users size={18}/>}
          </button>}
          {activePreview && <button type="button" className="icon-btn chat-preview-toggle" aria-pressed={previewVisible} aria-label={previewVisible ? "Hide preview tabs" : "Show preview tabs"} title={previewVisible ? "Hide preview tabs" : "Show preview tabs"} onClick={() => setInspector(previewVisible ? null : "canvas")}><PanelRight size={18}/></button>}
          {chat && <ActionMenu label="Chat actions" trigger={<Ellipsis size={21} />} className="icon-btn" align="end">
            {canRunMission && <MenuItem onClick={() => setDialog({ type: "mission" })}><ListChecks size={15} /> Mission settings</MenuItem>}
            <MenuItem onClick={() => setInspector(inspector === "room" ? null : "room")}><UserRound size={15} />{inspector === "room" ? "Hide details" : channel ? "Room details" : "Conversation details"}</MenuItem>
            <MenuItem onClick={() => go("settings")}><ShieldCheck size={15} />Action approvals</MenuItem>
            {chat.mode === "pentest" && <MenuItem onClick={() => setInspector(inspector === "pentest" ? null : "pentest")}><ShieldCheck size={15} />{inspector === "pentest" ? "Hide Pentest panel" : "Open Pentest panel"}</MenuItem>}
            <MenuItem disabled={Boolean(running)} onClick={() => setDialog({ type: "room", item: chat, parent })}><Pencil size={15} />{channel ? "Room settings" : "Conversation settings"}</MenuItem>
            <MenuItem disabled={Boolean(running) || !chat.messages.length || selectedModel.provider === "demo"} onClick={() => void actions.summarizeMemory(chat).catch(error => flash(error.message))}><Brain size={15} />Summarize to Memory</MenuItem>
            <MenuItem onClick={() => setDialog({ type: "search", scope: "current" })}><Search size={15} />Search this conversation</MenuItem>
            <MenuItem onClick={() => download("prism-chat.md", toMarkdown(chat, userProfile.name), "text/markdown")}><ArrowDownToLine size={15} />Export Markdown</MenuItem>
            <MenuItem disabled={Boolean(running)} danger onClick={() => setDialog({ type: "delete", id: chat.id })}><Trash2 size={15} />Delete chat</MenuItem>
          </ActionMenu>}
        </div>
      </header>}
      {storageError && <div className="storage-error" role="status">{storageError}</div>}
      <div className="workspace-body">
      {inConversation ? <div className="conversation-body"><div className={"chat-page" + (chat?.direct ? " workroom-chat" : "") + (channel ? " channel-page" : "") + (isNewChat ? " new-chat-page" : "")}>
        {isNewChat && <>
          <div className="new-chat-nav" role="group" aria-label="Navigation">
            <button type="button" className="icon-btn mobile-menu" aria-label="Open menu" onClick={() => setMobile(!mobile)}><Menu size={20}/></button>
            
          </div>
          <ChatAscii />
        </>}
        <div className="chat-scroll" ref={transcriptScroll} onScroll={event => {
          const scroller = event.currentTarget;
          followTranscript.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 40;
        }}>
          {chat ? <div className="transcript">
            
            {parent && <button className="text-btn" onClick={() => select(parent.id)}>← #{parent.title}</button>}
            {!chat.messages.length && <div className="room-intro">
              <span className="chat-eyebrow">{chat.direct ? "A conversation with" : channel ? "Your team, in one conversation" : "A fresh start"}</span>
              {chat.direct && roomAgent ? <button type="button" className="avatar-trigger" aria-label={"View " + agent.name + " profile"} onClick={() => openProfile(agent.id)}><AgentAvatar agent={agent} size="large" /></button>  : channel ? <Hash size={24} /> : <MessageCircle size={24} />}
              <h1>{chat.direct && roomAgent ? agent.name : chat.title}</h1>
              <p>{missingDm ? "This agent has been removed." : chat.direct ? "Agent chat · @" + agentHandle(agent) : chat.mode === "pentest" ? "Ask about evidence or open the Pentest panel to run a scoped task." : "Send a message or mention an agent to get started."}</p>
            </div>}
            {visibleStart > 0 && <div className="transcript-navigation"><button type="button" className="text-btn" onClick={() => pageRoom("earlier")}>Show earlier messages</button></div>}
            {chat.messages.slice(visibleStart, visibleEnd).map((message, offset) => {
              const index = visibleStart + offset;
              if (message.taskInspection) return <article className="message channel-message mission-message" key={message.id} data-message-key={message.id}>
                <TaskInspection task={message.taskInspection} openPlan={openPlan} copy={copyTaskId} />
              </article>;
              if (message.missionRun) {
                const highlighted = jump?.chatId === chat.id && jump.key === messageKey(message, index);
                return <article className={"message channel-message mission-message" + (highlighted ? " message-highlight" : "")} key={message.id} data-message-key={messageKey(message, index)} tabIndex={highlighted ? -1 : undefined}>
                  <ChatMission run={message.missionRun} openDocument={openCanvas} openRun={openMissionRun} openPlan={() => openPlan(message.missionRun.id, null)}
                    act={(operation, params) => runCenter.act(operation, operation === "resume" ? { ...params, keys, connectorKeys } : params)} />
                </article>;
              }
              const member = message.agentId ? agents.find(item => item.id === message.agentId) : roomAgent;
              const author = { ...(member || { icon: message.agentIcon, color: message.agentColor }), name: member?.name || message.agentName || chat.title };
              const date = channel && messageDate(message);
              const previousDate = date && messageDate(chat.messages[index - 1]);
              const startsDay = date && (index === visibleStart || date.toDateString() !== previousDate?.toDateString());
              return <Fragment key={message.id || index}>
                {startsDay && <div className="channel-day"><time dateTime={date.toISOString()}>{roomDate.format(date)}</time></div>}
                <ChatMessage roomPins={chat.pins} roomTitle={chat.title} visibleReports={reportVisibility.get(offset)} channel={channel} workroom={Boolean(chat.direct)} grouped={index>visibleStart && joinsPreviousMessage(chat.messages[index-1],message)} mentionAgents={mentionAgents} openMentionProfile={openProfile} message={message} author={author} userProfile={userProfile} anchor={messageKey(message, index)} highlighted={jump?.chatId === chat.id && jump.key === messageKey(message, index)} onProfile={member ? () => openProfile(member.id) : undefined}
                documents={documents} openDocument={openCanvas} pending={pending?.chatId === chat.id ? pending : null}
                openHtmlCanvas={source => actions.openMessageHtml(message.id || "legacy:" + index, source)}
                renderActions={message.content ? () => messageActions(message, index) : null}
                onMissionReply={key => select(chat.id, key)} onOpenPlan={openPlan}
                run={running?.id === chat.id && message.agentId === running.agentId && liveAnswerId && message.id === liveAnswerId ? running : null}
                onCopy={async text => { try { await copyText(text); flash("Response copied"); } catch { flash("Clipboard unavailable"); } }} />
              </Fragment>;
            })}
            {pending?.chatId === chat.id && <section className="room-approval" aria-label="อนุมัติงานในแชต">
              <ToolApproval key={pending.id} request={pending} pending={pending} agent={{ name: waitingRun?.agent || agent.name }} />
            </section>}
            {visibleEnd < messageCount && <div className="transcript-navigation">
              <button type="button" className="text-btn" onClick={() => pageRoom("newer")}>Show newer messages</button>
              <button type="button" className="text-btn" onClick={() => pageRoom("latest")}>Back to latest</button>
            </div>}
            {visibleEnd === messageCount && !running && !lastMessage?.missionRun && !lastMessage?.taskInspection && lastMessage?.role === "assistant" && <button className="text-btn retry" onClick={() => submit(true)}><RotateCcw size={15} /> Regenerate response</button>}
          </div> : <section className="welcome">
            <Prism large interactive />
            <div className="welcome-head"><h1>What are we working on?</h1><p>Think it through. Build it together.</p></div>
          </section>}
        </div>
        <div className="composer-wrap">
          {!!questions.length && <section className="ask-user-dock" aria-label="Questions from agents">
            {questions.map(({ question, runId }) => <AskUserCard key={question.id} request={question}
              onAnswer={runId ? input => runCenter.act("answer_question", { id: runId, questionId: question.id, ...input }) : question.finish} />)}
          </section>}
          {chat?.mode === "local" && localSetup && <div className="project-capability">
            <Wrench size={13} />
            {localSetup === "folder" && <><span>Link a project folder to use local tools.</span><button type="button" onClick={configureProject} disabled={Boolean(running)}>Link folder</button></>}
            {localSetup === "model" && <><span>Choose a model that supports workspace tools.</span><button type="button" onClick={() => go("models")}>Manage models</button></>}
            {localSetup === "agent" && <><span>This agent can reply in chat. Enable access for project files or commands.</span><button type="button" disabled={Boolean(running)} onClick={() => setDialog({ type: "agent", item: agent })}>Agent access</button></>}
          </div>}
          <form className="composer" onSubmit={event => { event.preventDefault(); void submit(); }}>
            {!!files.length && <div className="attachments composer-files">{files.map(file => <span className="tag" key={file.name}>{file.image ? <img className="composer-image-thumb" src={file.image} alt="" /> : <FileText size={14} />}{file.name}<button type="button" aria-label={"Remove " + file.name} onClick={() => setFiles(previous => previous.filter(item => item.name !== file.name))}><X size={13} /></button></span>)}</div>}
            <MentionInput inputRef={inputRef} agents={mentionAgents} aria-label="Message" rows={1} maxLength={30000} value={draft} onChange={event => setDraft(event.target.value)} onPaste={event => {
              const images = Array.from(event.clipboardData.files).filter(file => file.type.startsWith("image/"));
              if (!images.length) return;
              event.preventDefault();
              void attachFiles(images.map(file => new File([file], "Pasted image " + crypto.randomUUID().slice(0, 6) + "." + (file.type.split("/")[1] || "png"), { type: file.type })));
            }} disabled={missingDm} placeholder={missingDm ? "This agent has been removed" : chat?.direct ? "Message " + agent.name + "…" : chat?.mode === "pentest" ? "Ask about scope, traffic or findings…" : channel ? "Message #" + chat.title + "…" : "Message " + agent.name + "…"} onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
            }} />
            <div className="composer-actions">
              <div className="composer-left">
                <button type="button" className="icon-btn attach-btn" title="Attach images, documents, data or code" aria-label="Attach a file" onClick={() => uploadRef.current?.click()}><Paperclip size={18} /></button>
                {chat?.direct ? null :
                  <ActionMenu label="Select the default agent" placement="above" caret disabled={Boolean(running)} className="composer-option agent-option" trigger={<><AgentAvatar agent={agent} size="tiny" /><span>{agent.name}</span></>}>
                    {agents.map(item => <MenuItem key={item.id} selected={item.id === agent.id} onClick={() => { if (chat) actions.updateRoom(chat.id, { agentId: item.id }); else setAgentId(item.id); }}><AgentAvatar agent={item} size="small" /><span className="menu-agent-label"><strong>{item.name}</strong><small>@{agentHandle(item)}</small></span></MenuItem>)}
                    <MenuItem onClick={() => openProfile(agent.id)}><UserRound size={15} />View current agent profile</MenuItem>
                  </ActionMenu>}
              </div>
              <div className="composer-right">
                <ComposerModelMenu key={chat?.id || "new-chat"} workspace={workspace} room={chatModelOptions} agent={agent}
                  current={selectedModel} keys={keys} api={api} change={updateChatModel} saveCapability={saveCapability} recordProbeUsage={recordProbeUsage} manage={() => go("models")} disabled={Boolean(running) || missingDm} />
                {running ? <button type="button" className="send-btn" aria-label="Stop generating" onClick={() => { if (running.runId) void runCenter.act("stop", { id: running.runId }).catch(() => {}); else abortRef.current?.abort(); }}><Square size={16} fill="currentColor" /></button> : <button type="submit" className="send-btn" aria-label="Send message" disabled={!loaded || missingDm || (selectedModel.provider !== "demo" && !approvalReady) || (!draft.trim() && !files.length)}><ArrowUp size={21} /></button>}
              </div>
            </div>
          </form>
          <div className="composer-footer">
            {chat?.mode === "pentest" ? <span className="composer-folder"><ShieldCheck size={14}/>Scoped Pentest</span> : <WorkspaceFolder key={chat?.id || "new-chat"} folder={chat?.projectFolder} chats={chats} api={api} disabled={Boolean(running)} select={root => {
              if (chat) actions.updateRoom(chat.id, { projectFolder: root, mode: "local" });
              else { actions.saveRoom({ title: "New chat", kind: "chat", agentId, mode: "local", projectFolder: root, ...chatModelDraft }); setDraft(draft); setFiles(files); }
            }}/>}
            <span className="composer-keyboard"><kbd>Enter</kbd> to send · <kbd>Shift Enter</kbd> for a new line</span>
            {isNewChat ? <ContextButton className="new-chat-context-button"/> : <span>{Number.isFinite(contextTokens) ? (lastContext.contextTokens === undefined ? "Estimated prompt · " : "Last prompt · ") + contextTokens.toLocaleString() + " tokens" : "Saved on this device"}</span>}
          </div>
          {isNewChat && <div className="idea-grid">{ideas.map(idea => <Idea key={idea.title} idea={idea} onClick={() => {
            setAgentId(idea.agent);
            setDraft(idea.prompt);
            if (idea.attachment) uploadRef.current?.click();
            else inputRef.current?.focus();
          }} />)}</div>}
        </div>
      </div>
        {profile && renderProfile()}
        {inspector === "members" && channel && <RoomMembers agents={participants} profile={userProfile} close={()=>setInspector(null)} openAgent={openProfile} editUser={editProfile} manage={()=>setDialog({type:"room",item:chat,parent})}/>}
      </div> : <WorkspacePageContext.Provider value={{ settings:isSettingsPage(page), controls:managementControls }}><div className={"management-scroll" + (isSettingsPage(page) ? " settings-scroll" : "")}>
        {isSettingsPage(page) && <SettingsNavigation page={page} select={go}/>}
        {page === "models" && <ModelsPanel workspace={workspace} keys={keys} api={api} recordProbeUsage={recordProbeUsage} save={saveModel} activate={id => patchWorkspace({ defaultModelId: id === defaultConnection ? null : id })} remove={removeModel} />}
        {page === "rooms" && <section className="management"><PageHeading title="Rooms" detail="Create a room for a topic, team, or project." action={<Button variant="primary" onClick={startConversation}><Plus size={16} /> Create room</Button>}/></section>}
        {page === "drive" && <DrivePanel agents={agents} api={api} chats={chats} current={activeChat} documents={workspace.documents} openDocument={openCanvas} openFile={openFile} />}
        {page === "agent-chats" && <AgentChatDirectory agents={agents} open={openAgentChat} running={running} />}
        {page === "agents" && <AgentsPanel agents={agents} running={running} start={openAgentChat} edit={item => setDialog({ type: "agent", item })} openProfile={id => profile?.id === id ? setInspector(null) : openProfile(id)} selectedProfileId={profile?.id} profilePanel={profile && renderProfile()} />}
        {page === "reports" && <Reports usage={workspace.usage} openUsage={() => go("usage")} />}
        {page === "usage" && <UsagePanel usage={workspace.usage} chats={chats} agents={agents} openChat={select} />}
        {["documents", "skills"].includes(page) && <LibraryPanel key={page} kind={page} items={workspace[page]} chats={chats}
          skillFolders={workspace.skillFolders} syncSkillFolder={syncSkillFolder} unlinkSkillFolder={unlinkSkillFolder} api={api} open={openCanvas} openChat={select} remove={id => actions.removeItem(page, id)} edit={item => page === "documents" ? createCanvas("Untitled document") : setDialog({ type: "library", kind: page, item })} />}
        {page === "runs" && <RunCenter memories={workspace.memories} replyTask={actions.followTask} copyTask={copyTaskId} center={runCenter} openRequest={runDetailRequest} consumeOpenRequest={()=>setRunDetailRequest(null)} agents={agents} openChat={select} openDocument={openCanvas} createCanvas={createCanvas} keys={keys} connectorKeys={connectorKeys} runEval={() => go("evals")} />}
        {page === "evals" && <HarnessEvals api={api} openRuns={() => go("runs")} />}
        {page === "tools" && <ToolsPanel appConnections={<AppConnections api={api} sync={syncAppAccounts} connectors={connectors} toggleConnector={id=>setWorkspace(previous=>({...previous,connectors:previous.connectors.map(item=>item.id===id?{...item,enabled:!item.enabled}:item)}))}/>} connectors={connectors} builtins={builtins} toggleBuiltins={() => patchWorkspace({ builtins: !builtins })} edit={item => setDialog({ type: "connector", item })} toggleConnector={id => setWorkspace(previous => ({ ...previous, connectors: previous.connectors.map(item => item.id === id ? { ...item, enabled: !item.enabled } : item) }))} />}
        {page === "memories" && <MemoryLibrary key={memoryAgent} items={workspace.memories} proposals={workspace.memoryProposals} agents={agents} chats={chats} groups={workspace.groups} initialAgent={memoryAgent}
          edit={item => setDialog({ type: "library", kind: "memories", item })} save={item => actions.saveItem("memories", item)} openChat={select}
          review={(id, approved, value) => { const result = reviewInstruction(workspace, id, approved, value, defaultAgents); if (result === workspace) { flash("Review the instruction text before accepting."); return; } setWorkspace(previous => reviewInstruction(previous, id, approved, value, defaultAgents)); }}
          restore={id => setWorkspace(previous => restoreInstruction(previous, id, defaultAgents))} />}
        {page === "settings" && <SettingsPanel embedded approvalControl={<WorkspaceApprovalSwitch mode={approvalMode} busy={approvalBusy} ready={approvalReady} change={changeApprovalMode}/>} memoryLearning={workspace.memoryLearning} setMemoryLearning={memoryLearning => patchWorkspace({ memoryLearning })} profile={userProfile} editProfile={editProfile} theme={theme} setTheme={theme => patchWorkspace({ theme })} token={token} setToken={setToken} exportData={() => download("gembot-workspace.json", JSON.stringify(workspaceBackup(workspace, localStorage), null, 2), "application/json")} importData={() => importRef.current?.click()} />}
      </div></WorkspacePageContext.Provider>}
      {inConversation && chat && inspector==="workroom" && <ConversationTasksPopup key={chat.id} chat={chat} runs={runCenter.runs} agents={agents} anchor={conversationTasksAnchor} load={id=>runCenter.request("get",{id})} openPlan={openPlan} openRun={openMissionRun} close={()=>setInspector(null)} openRunCenter={()=>{setInspector(null);go("runs");}}/>}
      </div>
      {previewDock}
    </main>
    {profile && !inConversation && page !== "agents" && renderProfile()}
    {tasksOpen && <AgentTasksPopup runs={runCenter.runs} fallback={transientRun} agents={agents} close={()=>setTasksOpen(false)} load={id=>runCenter.request("get",{id})} stop={run=>runCenter.act("stop",{id:run.id})} openChat={id=>select(id)} openRunCenter={id=>{setTasksOpen(false);if(id)void openMissionRun(id);else go("runs");}}/>}
    {inspector === "pentest" && chat?.mode === "pentest" && <PentestPanel key={chat.id} chat={chat} update={values => actions.updateRoom(chat.id, values)} api={api} token={artexToken} setToken={setArtexToken} close={() => setInspector(null)} openCanvas={createCanvas} />}
    {inspector === "room" && chat && <ConversationDetails chat={chat} room={channel} agents={participants} chats={chats} close={()=>setInspector(null)} settings={()=>{setInspector(null);setDialog({type:"room",item:chat,parent});}} openAgent={openProfile} openChat={select}/>}
    {workspaceDock}

    {dialog?.type === "room" && <RoomDialog item={dialog.item} parent={dialog.parent} initialMode={dialog.mode} projectSetup={dialog.projectSetup} api={api} groups={workspace.groups} agents={agents} close={closeDialog} save={values => {
      if (dialog.projectSetup && values.id && values.id === chat?.id) {
        const { messages, ...settings } = values;
        actions.updateRoom(values.id, settings);
        closeDialog();
        inputRef.current?.focus();
        return;
      }
      const inherited = dialog.seed ? [{ id: crypto.randomUUID(), role: "user", content: "Thread started from this message:\n\n" + dialog.seed }] : [];
      actions.saveRoom({ ...(dialog.seed ? { messages: inherited } : {}), ...values }, dialog.parent, dialog.source); setMobile(false);
    }} />}
    {dialog?.type === "group" && <Dialog title={dialog.group ? "Edit category" : "Add category"} close={closeDialog}>
      <form className="dialog-form" onSubmit={event => {
        event.preventDefault();
        if (!dialog.name.trim()) return;
        actions.saveItem("groups", { ...dialog.group, name: dialog.name.trim() });
        closeDialog();
      }}>
        <label>Category name<input autoFocus required maxLength={60} value={dialog.name} onChange={event => setDialog({ ...dialog, name: event.target.value })} /></label>
        <div className="dialog-actions">{dialog.group && <Button variant="danger" disabled={Boolean(running)} onClick={() => setDialog({ ...dialog, type: "delete-group" })}>Delete category</Button>}<div className="push" /><Button type="submit" variant="primary">{dialog.group ? "Save category" : "Add category"}</Button></div>
      </form>
    </Dialog>}
    {dialog?.type === "delete-group" && <Dialog title="Delete category?" close={closeDialog}>
      <p className="dialog-copy">Rooms in {dialog.group.name} will move to Uncategorized. Category memories will be archived for review.</p>
      <div className="dialog-actions"><div className="push" /><Button onClick={closeDialog}>Cancel</Button><Button variant="danger" disabled={Boolean(running)} onClick={() => {
        const id = dialog.group.id;
        setWorkspace(previous => ({ ...previous, groups: previous.groups.filter(group => group.id !== id),
          chats: previous.chats.map(room => room.groupId === id ? { ...room, groupId: "" } : room),
          memories: previous.memories.map(note => note.scope === "group" && note.scopeId === id ? { ...note, archived: true } : note),
        }));
        closeDialog();
      }}>Delete category</Button></div>
    </Dialog>}
    {dialog?.type === "library" && <LibraryDialog kind={dialog.kind} item={dialog.item} defaultScopeId={dialog.item?.scopeId} chats={chats} agents={agents} groups={workspace.groups} close={closeDialog} save={item => { actions.saveItem(dialog.kind, item); closeDialog(); }} remove={id => { actions.removeItem(dialog.kind, id); closeDialog(); }} />}
    {dialog?.type === "agent" && <AgentDialog agent={dialog.item} models={workspace.modelConnections} baseModel={workspace.config} connectors={connectors} skills={workspace.skills} close={closeDialog} save={saveAgent} remove={id => { setWorkspace(previous => ({ ...previous, agents: previous.agents.filter(item => item.id !== id) })); closeDialog(); }} />}
    {dialog?.type === "connector" && <ConnectorDialog connector={dialog.item} initialKey={connectorKeys[dialog.item?.id]} api={api} close={closeDialog} save={saveConnector} remove={id => { setWorkspace(previous => ({ ...previous, connectors: previous.connectors.filter(item => item.id !== id) })); setConnectorKeys(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== id))); closeDialog(); }} />}
    {dialog?.type === "mission" && chat?.projectFolder && <MissionDialog room={chat} draft={draft} agents={agents} close={closeDialog}
      plan={async (form, team) => (await actions.mission("plan_mission", form, team)).tasks}
      start={async (form, team) => {
        await actions.mission("start_mission", form, team);
        setRoomPage(null);
        setJump(null);
        followTranscript.current = true;
        setDraft("");
        closeDialog();
      }} />}
    {dialog?.type === "search" && <ChatSearch chats={chats} current={chat} initialScope={dialog.scope} userName={userProfile.name} close={closeDialog} open={select} />}
    {dialog?.type === "user-profile" && <UserProfileDialog profile={userProfile} close={closeDialog} save={value => { patchWorkspace({ profile: normalizeProfile(value) }); closeDialog(); flash("Profile saved"); }} />}
    {dialog?.type === "rename" && <Dialog title="Rename chat" close={closeDialog}><form className="dialog-form" onSubmit={event => { event.preventDefault(); if (dialog.title.trim()) { updateChat(dialog.id, item => ({ ...item, title: dialog.title.trim() })); closeDialog(); } }}><label>Chat name<input autoFocus required maxLength={80} value={dialog.title} onChange={event => setDialog({ ...dialog, title: event.target.value })} /></label><div className="dialog-actions"><div className="push" /><Button onClick={closeDialog}>Cancel</Button><Button type="submit" variant="primary">Save name</Button></div></form></Dialog>}
    {dialog?.type === "delete" && <Dialog title="Delete this chat?" close={closeDialog}><p className="dialog-copy">This removes the conversation from this workspace.</p><div className="dialog-actions"><div className="push" /><Button onClick={closeDialog}>Cancel</Button><Button variant="danger" onClick={() => { setWorkspace(previous => ({ ...previous, chats: previous.chats.filter(item => item.id !== dialog.id).map(item => item.parentId === dialog.id ? { ...item, parentId: undefined } : item), active: null })); closeDialog(); }}>Delete chat</Button></div></Dialog>}
    {dialog?.type === "import" && <Dialog title="Import workspace?" close={closeDialog}><p className="dialog-copy">This replaces your current chats, agents and connectors with the backup.</p><div className="dialog-actions"><div className="push" /><Button onClick={closeDialog}>Cancel</Button><Button variant="primary" disabled={Boolean(running)} onClick={restoreBackup}>Import backup</Button></div></Dialog>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div></StudioTheme.Provider>;
}
