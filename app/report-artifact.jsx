import { PixelChart } from "./pixel-chart";
import { useContext, useMemo, useState } from "react";
import { BarChart } from "@mui/x-charts/BarChart";
import { Gauge } from "@mui/x-charts/Gauge";
import { LineChart } from "@mui/x-charts/LineChart";
import { PieChart } from "@mui/x-charts/PieChart";
import { RadarChart } from "@mui/x-charts/RadarChart";
import { ScatterChart } from "@mui/x-charts/ScatterChart";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import { ArrowUpRight, ChartNoAxesCombined, Download } from "lucide-react";
import { HtmlCodeBlock } from "./html-preview";
import { availableTypes, chartTypes, isChartLanguage, parseChartReport } from "../lib/chart-report.mjs";
import { compactNumber, fullNumber } from "../lib/report-data";
import { download } from "../lib/workspace";
import { Button } from "./visuals";
import { chartColors } from "./chart-colors";
import { StudioTheme } from "./studio-theme";


const csv = value => value == null ? "" : typeof value === "number" ? String(value) : '"' + value.replace(/^\s*[=+@-]/u, match => "'" + match).replaceAll('"', '""') + '"';

function dataTable(chart) {
  if (chart.type === "gauge") return { columns: ["Value", "Minimum", "Maximum"], rows: [[chart.value, chart.min, chart.max]] };
  if (chart.type === "scatter") return { columns: ["Series", chart.xLabel || "X", chart.yLabel || "Y"], rows: chart.series.flatMap(row => row.points.map(point => [row.label, point.x, point.y])) };
  return {
    columns: [chart.xLabel || "Category", ...chart.series.map(row => row.label)],
    rows: chart.labels.map((label, index) => [label, ...chart.series.map(row => row.values[index])]),
  };
}

function ChartView({ chart, type, title }) {
  const colors = chartColors(useContext(StudioTheme));
  const format = value => fullNumber(value) + (Number.isFinite(value) && chart.unit ? " " + chart.unit : "");
  const valueAxis = { label: chart.yLabel || chart.unit || undefined, width: chart.yLabel || chart.unit ? 71 : 54, valueFormatter: compactNumber };
  const shared = { skipAnimation: true, height: 272, colors, title, desc: chart.unit ? "Unit: " + chart.unit : undefined };

  if (type === "gauge") return <div className="inline-gauge"><Gauge sx={{ "& .MuiGauge-valueArc": { fill: colors[0] } }} width={180} height={164} value={chart.value} valueMin={chart.min} valueMax={chart.max} startAngle={-120} endAngle={120} text={format(chart.value)} /><small>{format(chart.min)} – {format(chart.max)}</small></div>;
  if (type === "scatter") return <ScatterChart {...shared} grid={{ horizontal: true, vertical: true }} xAxis={[{ label: chart.xLabel || undefined, valueFormatter: compactNumber }]} yAxis={[valueAxis]}
    series={chart.series.map((row, index) => ({ id: index, label: row.label, data: row.points, valueFormatter: point => point ? "(" + fullNumber(point.x) + ", " + format(point.y) + ")" : "—" }))} />;

  const series = chart.series.map((row, index) => ({ id: index, label: row.label, data: row.values, valueFormatter: format }));
  const category = { data: chart.labels, label: chart.xLabel || undefined, tickLabelInterval: (_, index) => index % Math.ceil(chart.labels.length / 8) === 0 };

  if (type === "radar") return <RadarChart {...shared} radar={{ metrics: chart.labels, max: Math.max(...chart.series.flatMap(row => row.values)) }} series={series.map(row => ({ ...row, fillArea: true }))} />;
  if (type === "pie" || type === "donut") {
    const total = chart.series[0].values.reduce((sum, value) => sum + value, 0);
    const share = value => (value / total * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }) + "%";
    const data = chart.labels.flatMap((label, index) => {
      const value = chart.series[0].values[index];
      return value > 0 ? [{ id: index, label, value, color: colors[index % colors.length] }] : [];
    });
    return <div className="inline-pie"><PieChart {...shared} series={[{ data, innerRadius: type === "donut" ? "54%" : 0, outerRadius: "90%", cornerRadius: 3, paddingAngle: 2,
      arcLabel: chart.showPercent ? item => share(item.value) : undefined, arcLabelMinAngle: 14,
      valueFormatter: item => format(item.value) + (chart.showPercent ? " · " + share(item.value) : "") }]} />
      {chart.showTotal && <div className="inline-pie-total"><small>ยอดรวม</small><strong>{format(total)}</strong></div>}</div>;
  }
  if (type === "line" || type === "area") return <LineChart {...shared} xAxis={[{ ...category, scaleType: "point" }]} yAxis={[valueAxis]} grid={{ horizontal: true }}
    series={series.map(row => ({ ...row, curve: "linear", showMark: chart.labels.length <= 16, area: type === "area" }))} />;

  const horizontal = type === "horizontal";
  const barCategory = { ...category, scaleType: "band", ...(series.length === 1 ? { colorMap: { type: "ordinal", colors } } : {}) };
  return <BarChart {...shared} height={horizontal ? Math.min(660, Math.max(260, chart.labels.length * 28)) : shared.height}
    layout={horizontal ? "horizontal" : "vertical"} xAxis={horizontal ? [{ ...valueAxis, width: undefined }] : [barCategory]}
    yAxis={horizontal ? [{ ...barCategory, width: 105, valueFormatter: (label, context) => context.location === "tick" && label.length > 16 ? label.slice(0, 15) + "…" : label }] : [valueAxis]}
    grid={horizontal ? { vertical: true } : { horizontal: true }} borderRadius={4} series={type === "stacked" ? series.map(row => ({ ...row, stack: "values", stackOffset: "diverging" })) : series} />;
}

function InlineChart({ chart, reportTitle, number, multiple }) {
  const [selection, setSelection] = useState(null);
  const types = availableTypes(chart);
  const type = types.includes(selection) ? selection : chart.type;
  const table = dataTable(chart);
  const title = chart.title || (multiple ? "Chart " + number : reportTitle);
  function exportData() {
    download("prism-chart-" + number + ".csv", [table.columns, ...table.rows].map(row => row.map(csv).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  }
  return <div className="inline-chart">
    <div className="inline-chart-toolbar">
      {multiple && <strong>{title}</strong>}
      {chart.unit && <span className="pill">{chart.unit}</span>}
      {types.length > 1 ? <select aria-label={"Chart type " + number} value={type} onChange={event => setSelection(event.target.value)}>{types.map(item => <option key={item} value={item}>{chartTypes[item]}</option>)}</select>
        : <span className="pill">{chartTypes[type]}</span>}
      <Button onClick={exportData}><Download size={14} /> CSV</Button>
    </div>
    <div className="inline-chart-plot" data-chart-type={type}><PixelChart><ChartView key={type} chart={chart} type={type} title={title} /></PixelChart></div>
    <details><summary>Chart data</summary><div className="table-scroll"><table><thead><tr>{table.columns.map((column, index) => <th key={index}>{column}</th>)}</tr></thead>
      <tbody>{table.rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value == null ? "—" : typeof value === "number" ? fullNumber(value) : value}</td>)}</tr>)}</tbody></table></div></details>
  </div>;
}

export function InlineReport({ report, onCanvas }) {
  const mode = useContext(StudioTheme);
  const theme = useMemo(() => createTheme({ palette: { mode, primary: { main: mode === "dark" ? "#dedede" : "#252525" } }, typography: { fontFamily: "Inter Variable, Noto Sans Thai, sans-serif" } }), [mode]);
  return <ThemeProvider theme={theme}><section className="inline-report pixel-card" aria-label={report.title}>
    <header><ChartNoAxesCombined size={18} aria-hidden="true" /><strong>{report.title}</strong></header>
    {report.summary && <p>{report.summary}</p>}
    {!!report.metrics.length && <div className="inline-report-metrics">{report.metrics.map((row, index) => <div key={index}><small>{row.label}</small><strong>{typeof row.value === "number" ? fullNumber(row.value) : row.value}</strong></div>)}</div>}
    {report.charts.map((chart, index) => <InlineChart key={index} chart={chart} reportTitle={report.title} number={index + 1} multiple={report.charts.length > 1} />)}
  </section></ThemeProvider>;
}

export function StudioCodeBlock({ node, children, ...props }) {
  const block = children?.props;
  const language = block?.className?.split(" ").find(value => value.startsWith("language-"))?.slice(9);
  const report = block && isChartLanguage(language) ? parseChartReport(block.children) : null;
  return report ? <InlineReport report={report} /> : <HtmlCodeBlock node={node} {...props}>{children}</HtmlCodeBlock>;
}
