import { memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Background, Controls, Handle, MiniMap, Panel, Position, ReactFlow } from "@xyflow/react";
import { ArrowUpRight, BookOpen, Brain, Compass, FileText, Folder, Hash, Lightbulb, Network, Pause, Play, RotateCcw, Waypoints } from "lucide-react";
import { memoryKind, memoryKinds, titleKey, wikiLinks } from "../lib/memory-learning.mjs";
import { createMemoryPhysics } from "./memory-physics";
import { StudioTheme } from "./studio-theme";
import { Button } from "./visuals";

const colors = { decision: "#f7bc75", fact: "#6edaba", preference: "#9ab2ff", lesson: "#72cbed", note: "#bbbfc7", scope: "#eeeef4", tag: "#f38ea4" };
const lightColors = { decision: "#a55216", fact: "#15745f", preference: "#4058b6", lesson: "#175f86", note: "#5f6270", scope: "#22242a", tag: "#a33a59" };
const icons = { scope: Folder, tag: Hash, fact: BookOpen, decision: Waypoints, preference: Compass, lesson: Lightbulb };
const fitOptions = { padding: .16, minZoom: .04, maxZoom: 1.3 };

const GraphNode = memo(function GraphNode({ data, selected }) {
  const Icon = icons[data.kind] || FileText;
  const scope = data.kind === "scope";
  const tag = data.kind === "tag";
  return <div className="memory-node-card" data-kind={data.kind} data-selected={selected} title={data.label}
    style={{ "--node-color": data.color }}>
    <Handle type="target" id="left" position={Position.Left} isConnectable={false} />
    <Handle type="source" id="left" position={Position.Left} isConnectable={false} />
    <span className="memory-node-icon"><Icon size={tag ? 13 : 16} strokeWidth={1.8} /></span>
    <div className="memory-node-text">
      {!tag && <small>{scope ? data.count + (data.count === 1 ? " memory" : " memories") : memoryKinds[data.kind]}</small>}
      <strong>{tag ? data.label.slice(1) : data.label}</strong>
    </div>
    <Handle type="target" id="right" position={Position.Right} isConnectable={false} />
    <Handle type="source" id="right" position={Position.Right} isConnectable={false} />
  </div>;
});
const nodeTypes = { memory: GraphNode };

function graphFor(items, scopeLabel, palette) {
  const groups = new Map(), tags = new Map(), titles = new Map();
  const nodes = [], edges = [];
  for (const note of items) {
    const key = "scope:" + note.scope + ":" + (note.scopeId || "");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(note);
    const title = titleKey(note.title);
    if (!titles.has(title)) titles.set(title, note.id);
    for (const tag of new Set(String(note.tags || "").split(/[,#;]+/u).map(titleKey).filter(Boolean).slice(0, 8))) {
      if (!tags.has(tag)) tags.set(tag, []);
      tags.get(tag).push(note.id);
    }
  }
  const position = new Map();
  function add(id, kind, label, x, y, noteId, count) {
    const location = { x, y };
    position.set(id, location);
    nodes.push({ id, type: "memory", origin: [.5, .5], position: location, ariaLabel: label, data: { kind, label, noteId, count, color: palette[kind] } });
  }
  const edgeIds = new Set();
  function connect(source, target, kind, undirected = false) {
    if (source === target) return;
    const endpoints = undirected ? [source, target].sort() : [source, target];
    const id = JSON.stringify([kind, ...endpoints]);
    if (edgeIds.has(id)) return;
    edgeIds.add(id);
    const forward = position.get(source).x <= position.get(target).x;
    edges.push({ id, source, target, sourceHandle: forward ? "right" : "left", targetHandle: forward ? "left" : "right", type: "default", selectable: false, style: { stroke: palette[kind], strokeWidth: undirected ? 2 : 1.45, opacity: undirected ? .76 : .4, ...(kind === "tag" ? { strokeDasharray: "3 6" } : {}) } });
  }
  const columns = Math.ceil(Math.sqrt(groups.size));
  const largestCluster = Math.max(...[...groups.values()].map(notes => notes.length), 1);
  const clusterGap = largestCluster <= 3 ? 435 : 650 + Math.floor((largestCluster - 1) / 12) * 270;
  [...groups.entries()].forEach(([id, notes], index) => {
    const groupAngle = index * Math.PI * 2 / groups.size - (groups.size === 2 ? 0 : Math.PI / 2);
    const smallGraph = groups.size > 1 && groups.size <= 5 && largestCluster <= 3;
    const x = smallGraph ? Math.cos(groupAngle) * 285 : (index % columns) * clusterGap;
    const y = smallGraph ? Math.sin(groupAngle) * 222 : Math.floor(index / columns) * clusterGap;
    add(id, "scope", scopeLabel(notes[0]), x, y, undefined, notes.length);
    notes.forEach((note, i) => {
      const ring = Math.floor(i / 12);
      const count = Math.min(12, notes.length - ring * 12);
      const angle = ((i % 12) / count) * Math.PI * 2 + (smallGraph ? groupAngle : -Math.PI / 2) + ring * .17;
      const rx = (count < 4 ? 195 : 245) + ring * 145;
      const ry = (count < 4 ? 126 : 171) + ring * 110;
      const key = "note:" + note.id;
      add(key, memoryKind(note), note.title, x + Math.cos(angle) * rx, y + Math.sin(angle) * ry, note.id);
      connect(id, key, "scope");
    });
  });
  [...tags.entries()].filter(([, members]) => members.length > 1).slice(0, 48).forEach(([tag, members], index) => {
    const key = "tag:" + tag;
    const sum = members.reduce((acc, id) => {
      const { x, y } = position.get("note:" + id);
      return [acc[0] + x, acc[1] + y];
    }, [0, 0]);
    const angle = index * 2.39996;
    const radius = 100 + (index % 7) * 32;
    add(key, "tag", "#" + tag, sum[0] / members.length + Math.cos(angle) * radius, sum[1] / members.length + Math.sin(angle) * radius);
    members.forEach(id => connect(key, "note:" + id, "tag"));
  });
  items.forEach(note => wikiLinks(note.content).forEach(title => {
    const id = titles.get(title);
    if (id) connect("note:" + note.id, "note:" + id, "preference", true);
  }));
  return { nodes, edges };
}

function MemoryFlow({ graph, mode, motion, items, scopeLabel, openNote, palette }) {
  const [flow, setFlow] = useState(null);
  const [selected, setSelected] = useState(null);
  const physics = useRef(null);
  const dragging = useRef(false);
  const { nodes, edges } = graph;
  const active = nodes.find(node => node.id === selected);
  const nearby = new Set(edges.filter(edge => edge.source === selected || edge.target === selected)
    .flatMap(edge => [edge.source, edge.target]));
  const note = active?.data.noteId && items.find(item => item.id === active.data.noteId);
  const related = nodes.filter(node => nearby.has(node.id) && node.id !== selected && node.data.noteId);

  useEffect(() => {
    if (!flow) return;
    const controller = createMemoryPhysics(flow, graph);
    physics.current = controller;
    return () => {
      controller.dispose();
      physics.current = null;
    };
  }, [flow, graph]);

  useEffect(() => {
    if (motion && !dragging.current) physics.current?.settle();
    else physics.current?.pause();
  }, [flow, graph, motion]);

  useEffect(() => {
    if (!flow) return;
    const data = new Map(nodes.map(node => [node.id, node.data]));
    const connected = new Set();
    const styledEdges = edges.map(edge => {
      if (!selected) return edge;
      const highlight = edge.source === selected || edge.target === selected;
      if (highlight) {
        connected.add(edge.source);
        connected.add(edge.target);
      }
      return { ...edge, className: highlight ? "memory-edge-active" : undefined,
        style: { ...edge.style, opacity: highlight ? .94 : .13, ...(highlight ? { strokeWidth: 2.25 } : {}) } };
    });
    flow.setNodes(current => current.map(node => ({
      ...node, data: data.get(node.id), selected: node.id === selected,
      style: { opacity: selected && node.id !== selected && !connected.has(node.id) ? .34 : 1 },
    })));
    flow.setEdges(styledEdges);
  }, [flow, nodes, edges, selected]);

  function startDrag() {
    dragging.current = true;
    physics.current?.pause();
  }

  function endDrag(_event, node, moved) {
    dragging.current = false;
    const released = moved?.length ? moved : node ? [node] : [];
    physics.current?.release(released);
    if (motion) physics.current?.settle(released);
  }

  function openNode(node) {
    const item = items.find(entry => entry.id === node.data.noteId);
    if (item) openNote(item);
  }

  return <>
    <div className="memory-flow" data-motion={motion}>
      <ReactFlow defaultNodes={nodes} defaultEdges={edges} nodeTypes={nodeTypes} onInit={setFlow}
        nodesDraggable nodesConnectable={false} deleteKeyCode={null} onNodeDoubleClick={(_, node) => openNode(node)}
        onNodeDragStart={startDrag} onNodeDragStop={endDrag} onSelectionDragStart={startDrag}
        onSelectionDragStop={(event, moved) => endDrag(event, moved[0], moved)}
        fitView fitViewOptions={fitOptions} minZoom={.035} maxZoom={2.25} colorMode={mode}
        onNodeClick={(_, node) => setSelected(node.id)} onPaneClick={() => setSelected(null)}
        proOptions={{ hideAttribution: true }}>
        <Background color={mode === "light" ? "#46495632" : "#a7aebb38"} gap={24} size={1.35} />
        <Controls showInteractive={false} fitViewOptions={fitOptions} />
        <MiniMap pannable zoomable nodeColor={node => node.data.color} nodeBorderRadius={8} />
        <Panel position="top-left" className="memory-map-hint">Drag nodes · Scroll to zoom</Panel>
      </ReactFlow>
    </div>
    <footer className="memory-graph-footer">
      {active && <div className="memory-graph-selection"><div><strong>{active.data.label}</strong><span>{note ? memoryKinds[memoryKind(note)] + " · " + scopeLabel(note) : related.length + " connected notes"}</span></div>
        {note ? <Button onClick={() => openNote(note)}>Open note <ArrowUpRight size={14} /></Button> : related.slice(0, 10).map(node =>
          <Button key={node.id} onClick={() => setSelected(node.id)}>{node.data.label}</Button>)}</div>}
      <div className="memory-legend">{Object.entries(palette).map(([key, color]) => <span key={key}><i style={{ background: color }} />{memoryKinds[key] || key}</span>)}</div>
    </footer>
  </>;
}

export function MemoryGraph({ items, scopeLabel, openNote }) {
  const mode = useContext(StudioTheme);
  const palette = mode === "light" ? lightColors : colors;
  const [limit, setLimit] = useState(48);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [motionSetting, setMotionSetting] = useState(null);
  const [reduceMotion, setReduceMotion] = useState(true);
  const motion = motionSetting ?? !reduceMotion;
  const snapshot = useMemo(() => JSON.stringify(graphFor(items.slice(0, limit), scopeLabel, palette)), [items, limit, scopeLabel, palette]);
  const graph = useMemo(() => JSON.parse(snapshot), [snapshot]);
  const layoutKey = JSON.stringify([layoutVersion, graph.nodes.map(node => node.id), graph.edges.map(edge => edge.id)]);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduceMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  if (!items.length) return <div className="panel memory-empty"><Brain size={32} /><h2>No matching memories</h2><p>Add notes or change the filters to see their connections.</p></div>;
  return <div className="panel memory-map">
    <header className="memory-map-toolbar"><div><Network size={17} /><strong>Memory Graph</strong><span>{Math.min(items.length, limit)} memories · {graph.edges.length} links</span></div>
      <button type="button" className="button secondary memory-motion-button" aria-pressed={motion} onClick={() => setMotionSetting(!motion)}>
        {motion ? <Pause size={14} /> : <Play size={14} />} Motion <span>{motion ? "On" : "Off"}</span>
      </button>
      <Button onClick={() => setLayoutVersion(value => value + 1)}><RotateCcw size={14} /> Reset layout</Button>
      {items.length > limit && limit < 240 && <Button onClick={() => setLimit(limit + 48)}>Show more</Button>}
      {items.length > limit && limit >= 240 && <span>Filter to see more notes.</span>}
    </header>
    <MemoryFlow key={layoutKey} graph={graph} mode={mode} motion={motion}
      items={items} scopeLabel={scopeLabel} openNote={openNote} palette={palette} />
  </div>;
}

