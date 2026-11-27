import { PixelChart } from "./pixel-chart";
import { useContext, useEffect, useMemo, useState } from "react";
import { BarChart } from "@mui/x-charts/BarChart";
import { PieChart } from "@mui/x-charts/PieChart";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import { Activity, ArrowDownToLine, ArrowUpRight, ChartNoAxesCombined, Cpu, Timer } from "lucide-react";
import { compactNumber, dayKey, fullNumber, reportRange, tokenTotal, totals } from "../lib/report-data";
import { download } from "../lib/workspace";
import { chartColors } from "./chart-colors";
import { StudioTheme } from "./studio-theme";
import { Button, PageHeading } from "./visuals";


const csv = value => '"' + String(value ?? "").replace(/^\s*[=+@-]/u, match => "'" + match).replaceAll('"', '""') + '"';

function summarize(rows, dates) {
  const daily = new Map(dates.map(date => [date, { input: 0, output: 0, calls: 0 }]));
  const models = new Map();
  const elapsed = [];
  for (const row of rows) {
    const point = daily.get(dayKey(row.at));
    if (point) {
      if (Number.isFinite(row.promptTokens)) point.input += row.promptTokens;
      if (Number.isFinite(row.completionTokens)) point.output += row.completionTokens;
      point.calls++;
    }
    const label = row.connection || row.model || row.provider || "Unknown";
    const group = models.get(label) || { label, provider: row.provider, requests: 0, tokens: 0, known: 0 };
    group.requests++;
    const tokens = tokenTotal(row);
    if (Number.isFinite(tokens)) { group.tokens += tokens; group.known++; }
    models.set(label, group);
    if (Number.isFinite(row.elapsedMs)) elapsed.push(row.elapsedMs);
  }
  const groups = [...models.values()].sort((a, b) => b.tokens - a.tokens || b.requests - a.requests);
  elapsed.sort((a, b) => a - b);
  const p95 = elapsed[Math.ceil(elapsed.length * .95) - 1];
  return { daily: [...daily.values()], groups, p95, ...totals(rows) };
}

export default function Reports({ usage, openUsage }) {
 const [chartHeight,setChartHeight]=useState(230);
 useEffect(()=>{const resize=()=>setChartHeight(Math.min(270,Math.max(170,window.innerHeight-610)));resize();window.addEventListener("resize",resize);return()=>window.removeEventListener("resize",resize);},[]);
  const mode = useContext(StudioTheme);
  const colors = chartColors(mode);
  const [days, setDays] = useState(7);
  const [provider, setProvider] = useState("");
  const [metric, setMetric] = useState("tokens");
  const { dates, start } = useMemo(() => reportRange(days), [days, usage]);
  const rows = useMemo(() => usage.filter(row => row.at >= start && (!provider || row.provider === provider)), [usage, provider, start]);
  const report = useMemo(() => summarize(rows, dates), [rows, dates]);
  const muiTheme = useMemo(() => createTheme({ palette: { mode, primary: { main: mode === "dark" ? "#dedede" : "#252525" } }, typography: { fontFamily: "Inter Variable, Noto Sans Thai, sans-serif" } }), [mode]);
  const providers = [...new Set(usage.map(row => row.provider).filter(Boolean))];
  const pieMetric = metric === "tokens" ? "tokens" : "requests";
  const pieGroups = report.groups.filter(item => item[pieMetric] > 0);
  const pie = pieGroups.slice(0, 5).map((item, index) => ({ id: item.label, label: item.label, value: item[pieMetric], color: colors[index] }));
  if (pieGroups.length > 5) pie.push({ id: "other-group", label: "Other", value: pieGroups.slice(5).reduce((sum, item) => sum + item[pieMetric], 0), color: colors[5] });

  function exportReport() {
    const keys = ["at", "connection", "provider", "model", "agent", "room", "promptTokens", "completionTokens", "totalTokens", "elapsedMs", "tokensPerSecond", "rateSource"];
    download("gembot-report.csv", [keys.join(","), ...rows.map(row => keys.map(key => csv(key === "at" ? new Date(row.at).toISOString() : key === "totalTokens" ? tokenTotal(row) : row[key])).join(","))].join("\r\n"), "text/csv;charset=utf-8");
  }

  function printReport() {
    document.querySelector(".studio")?.classList.add("printing-report");
    try { window.print(); }
    finally { document.querySelector(".studio")?.classList.remove("printing-report"); }
  }

  return <ThemeProvider theme={muiTheme}><section className="management report-page">
    <PageHeading title="Reports" detail="Measure token usage, request volume and latency from your GemBot activity." action={<div className="action-row"><Button disabled={!rows.length} onClick={exportReport}><ArrowDownToLine size={16} /> CSV</Button><Button disabled={!rows.length} onClick={printReport}>Print / PDF</Button></div>} />
    <div className="report-filters"><div className="segmented" role="group" aria-label="Report period">{[1, 7, 30, 90].map(value => <button key={value} className={days === value ? "selected" : ""} onClick={() => setDays(value)}>{value === 1 ? "Today" : value + " days"}</button>)}</div>
      <select aria-label="Report provider" value={provider} onChange={event => setProvider(event.target.value)}><option value="">All providers</option>{providers.map(id => <option key={id}>{id}</option>)}</select>
      <Button onClick={openUsage}>Request log <ArrowUpRight size={14} /></Button>
    </div>
    <div className="report-stats">
      {[[ChartNoAxesCombined, "Reported tokens", fullNumber(report.tokens), report.known + " requests with totals"], [Activity, "Model requests", fullNumber(report.requests), "In the selected period"], [Timer, "P95 latency", Number.isFinite(report.p95) ? (report.p95 / 1000).toFixed(2) + " s" : "—", "95% of measured requests at or below this"], [Cpu, "Models / connections", fullNumber(report.groups.length), "With recorded requests"]].map(([Icon, label, value, note]) =>
        <article className="panel report-stat" key={label}><Icon size={18} /><span>{label}</span><strong>{value}</strong><small>{note}</small></article>)}
    </div>
    {!rows.length ? <div className="panel reports-empty"><ChartNoAxesCombined size={28} /><strong>No activity in this period</strong><p>Send a message to a connected model or change the filters.</p></div> : <>
      <div className="report-grid">
        <article className="panel report-chart"><header><div><h2>Daily activity</h2><small>{dates[0]} – {dates.at(-1)}</small></div><div className="segmented" role="group" aria-label="Chart metric"><button className={metric === "tokens" ? "selected" : ""} onClick={() => setMetric("tokens")}>Tokens</button><button className={metric === "calls" ? "selected" : ""} onClick={() => setMetric("calls")}>Requests</button></div></header>
          <PixelChart><BarChart skipAnimation height={chartHeight} xAxis={[{ scaleType: "band", data: dates.map(date => date.slice(5)), tickLabelInterval: (_, index) => index % Math.ceil(days / 8) === 0 }]} yAxis={[{ width: 58, valueFormatter: compactNumber }]} grid={{ horizontal: true }} borderRadius={4} colors={colors}
            series={metric === "tokens" ? [{ label: "Input", data: report.daily.map(point => point.input), stack: "tokens" }, { label: "Output", data: report.daily.map(point => point.output), stack: "tokens" }] : [{ label: "Requests", data: report.daily.map(point => point.calls) }]} /></PixelChart>
        </article>
        <article className="panel report-chart"><header><div><h2>Model share</h2><small>{metric === "tokens" ? "Share of reported tokens" : "Share of model requests"}</small></div></header>
          {pie.length ? <><PixelChart><PieChart skipAnimation height={Math.max(150,chartHeight-60)} hideLegend series={[{ data: pie, innerRadius: "55%", outerRadius: "90%", paddingAngle: 3, cornerRadius: 4, valueFormatter: item => fullNumber(item.value) }]} margin={{ left: 6, right: 6, top: 6, bottom: 6 }} /></PixelChart><div className="report-legend">{pie.map(item => <div key={item.id}><i style={{ background: item.color }} /><span title={item.label}>{item.label}</span><strong>{compactNumber(item.value)}</strong></div>)}</div></> : <p className="empty-small">These requests did not report token totals.</p>}
        </article>
      </div>
      <div className="panel usage-table report-model-table"><div className="split"><h2>Model breakdown</h2></div><div className="table-scroll"><table><thead><tr><th>Model / Connection</th><th>Provider</th><th>Requests</th><th>Reported tokens</th></tr></thead><tbody>{report.groups.map(item => <tr key={item.label}><td>{item.label}</td><td>{item.provider}</td><td>{fullNumber(item.requests)}</td><td>{fullNumber(item.known ? item.tokens : undefined)}</td></tr>)}</tbody></table></div></div>
    </>}
  </section></ThemeProvider>;
}
