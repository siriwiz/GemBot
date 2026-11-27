import { PixelChart } from "./pixel-chart";
import { StudioTheme } from "./studio-theme";
import { chartColors } from "./chart-colors";
import { useContext, useEffect, useMemo, useState } from "react";
import { Activity, ArrowDownToLine, ChartNoAxesCombined, Clock3, Gauge, Layers3 } from "lucide-react";
import { download } from "../lib/workspace";
import { Button, PageHeading } from "./visuals";

const number = value => Number.isFinite(value) ? new Intl.NumberFormat().format(value) : "—";
const sum = (rows, key) => {
  const reported = rows.map(row => row[key]).filter(Number.isFinite);
  return reported.length ? reported.reduce((a, b) => a + b, 0) : undefined;
};
const dateKey = value => {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
const csvValue = value => '"' + String(value ?? "").replace(/"/g, '""').replace(/^[=+@-]/, match => "'" + match) + '"';

export default function UsagePanel({ usage, chats, agents, openChat }) {
  const colors = chartColors(useContext(StudioTheme));
  const [range, setRange] = useState("7");
  const [agent, setAgent] = useState("");
  const [room, setRoom] = useState("");
  const [model, setModel] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [page,setPage]=useState(0);
  useEffect(()=>setPage(0),[range,agent,room,model,start,end]);
  const models = [...new Set(usage.map(row => row.model).filter(Boolean))];
  const earliest = new Date();
  earliest.setDate(earliest.getDate() - Math.max(0, Number(range) - 1));
  const from = range === "all" ? "" : range === "custom" ? start : dateKey(earliest);
  const to = range === "custom" ? end : "";
  const rows = useMemo(() => usage.filter(row => {
    if (!Number.isFinite(row.at)) return false;
    const day = dateKey(row.at);
    return (!from || day >= from) && (!to || day <= to) && (!agent || row.agentId === agent)
      && (!room || row.chatId === room) && (!model || row.model === model);
  }), [usage, from, to, agent, room, model]);
  const pageCount=Math.max(1,Math.ceil(rows.length/30));
  const activePage=Math.min(page,pageCount-1);
  const days = new Map();
  for (const row of rows) {
    const day = dateKey(row.at);
    const data = days.get(day) || { input: 0, output: 0 };
    data.input += row.promptTokens || 0;
    data.output += row.completionTokens || 0;
    days.set(day, data);
  }
  if (from && range !== "custom") {
    const cursor = new Date(from + "T12:00:00");
    for (let index = 0; index < Number(range); index++) {
      if (!days.has(dateKey(cursor))) days.set(dateKey(cursor), { input: 0, output: 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
  }
  const series = [...days].sort(([a], [b]) => a.localeCompare(b)).slice(-60);
  const max = Math.max(1, ...series.map(([, day]) => day.input + day.output));
  const total = sum(rows, "totalTokens");
  const known = rows.filter(row => Number.isFinite(row.totalTokens)).length;
  const averageRate = rows.filter(row => row.decodeMs > 0 && row.tokensPerSecond > 0);
  const decodeMs = sum(averageRate, "decodeMs");
  const rate = decodeMs ? averageRate.reduce((total, row) => total + row.tokensPerSecond * row.decodeMs, 0) / decodeMs : undefined;
  const cards = [
    ["Total tokens", number(total), Layers3, known + " calls with totals"],
    ["Input tokens", number(sum(rows, "promptTokens")), ChartNoAxesCombined, "Includes cached input"],
    ["Output tokens", number(sum(rows, "completionTokens")), Activity, "Includes thinking when reported"],
    ["Decode rate", rate ? rate.toFixed(1) + " token/s" : "—", Gauge, rows.length + " model calls"],
  ];

  function exportRows() {
    const columns = ["at", "room", "agent", "model", "promptTokens", "completionTokens", "totalTokens", "cachedTokens", "reasoningTokens", "elapsedMs", "tokensPerSecond", "rateSource"];
    const data = rows.map(row => columns.map(key => csvValue(key === "at" ? new Date(row.at).toISOString() : row[key])).join(","));
    download("gembot-usage.csv", [columns.join(","), ...data].join("\r\n"), "text/csv;charset=utf-8");
  }

  return <section className="management advanced-page">
    <PageHeading title="Usage overview" detail="Token usage across rooms, agents and models." action={<Button disabled={!rows.length} onClick={exportRows}><ArrowDownToLine size={15} /> Export CSV</Button>} />
    <div className="studio-filters">
      <select aria-label="Usage date range" value={range} onChange={event => setRange(event.target.value)}><option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All time</option><option value="custom">Custom dates</option></select>
      {range === "custom" && <><input type="date" aria-label="Start date" value={start} onChange={event => setStart(event.target.value)} /><input type="date" aria-label="End date" value={end} onChange={event => setEnd(event.target.value)} /></>}
      <select aria-label="Filter usage by agent" value={agent} onChange={event => setAgent(event.target.value)}><option value="">All agents</option>{[...new Map([...usage.map(row => [row.agentId, row.agent]), ...agents.map(item => [item.id, item.name])]).entries()].filter(([id]) => id).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      <select aria-label="Filter usage by room" value={room} onChange={event => setRoom(event.target.value)}><option value="">All rooms</option>{[...new Map([...usage.map(row => [row.chatId, row.room]), ...chats.map(item => [item.id, item.title])]).entries()].filter(([id]) => id).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select>
      <select aria-label="Filter usage by model" value={model} onChange={event => setModel(event.target.value)}><option value="">All models</option>{models.map(item => <option key={item}>{item}</option>)}</select>
    </div>
    <div className="usage-cards">{cards.map(([label, value, Icon, note]) => <article className="panel usage-card" key={label}><Icon size={17} /><small>{label}</small><strong>{value}</strong><span>{note}</span></article>)}</div>
    <div className="panel usage-chart" style={{"--usage-input-color":colors[0],"--usage-output-color":colors[1]}}><div className="split"><h2>Daily activity</h2><span className="usage-legend"><i /> Input <i /> Output</span></div>
      {series.length ? <PixelChart><div className="usage-bars" role="img" aria-label="Daily input and output token totals">
        {series.map(([date, values], index) => <div className="usage-day" key={date} title={date + " · " + number(values.input) + " input · " + number(values.output) + " output"}>
          <div className="usage-stack"><span data-pixel-shape="rect" style={{height: (values.output / max * 100) + "%"}} /><span data-pixel-shape="rect" style={{height: (values.input / max * 100) + "%"}} /></div>
          <small>{series.length < 12 || index % Math.ceil(series.length / 8) === 0 ? date.slice(5) : ""}</small>
        </div>)}
      </div></PixelChart> : <p className="empty-small">Send a message to a model to start tracking usage.</p>}
    </div>
    <div className="panel usage-table"><div className="split"><h2>Model requests</h2><span>{rows.length} requests</span></div>
    {!rows.length ? <p className="empty-small">No model requests in this view.</p> : <><div className="table-scroll"><table><thead><tr><th>Time</th><th>Room / Agent</th><th>Model</th><th>Input</th><th>Output</th><th>Total</th><th>Elapsed</th></tr></thead>
      <tbody>{rows.slice(activePage*30,(activePage+1)*30).map(row => <tr key={row.id}><td>{new Date(row.at).toLocaleString()}</td><td><button className="text-btn" disabled={!chats.some(chat => chat.id === row.chatId)} onClick={() => openChat(row.chatId)}>{row.room}</button><small>{row.agent}</small></td><td>{row.model}</td><td>{number(row.promptTokens)}{Number.isFinite(row.cachedTokens) && <small>{number(row.cachedTokens)} cached</small>}</td><td>{number(row.completionTokens)}{Number.isFinite(row.reasoningTokens) && <small>{number(row.reasoningTokens)} thinking</small>}</td><td>{number(row.totalTokens)}</td><td>{Number.isFinite(row.elapsedMs) ? (row.elapsedMs / 1000).toFixed(1) + "s" : "—"}</td></tr>)}</tbody></table></div>
      <nav className="usage-pagination" aria-label="Usage pagination"><span>{activePage*30+1}–{Math.min((activePage+1)*30,rows.length)} of {rows.length}</span><div><Button disabled={activePage===0} onClick={()=>setPage(activePage-1)}>Previous</Button><span>Page {activePage+1} of {pageCount}</span><Button disabled={activePage>=pageCount-1} onClick={()=>setPage(activePage+1)}>Next page</Button></div></nav></>}
    </div>
  </section>;
}