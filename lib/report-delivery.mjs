import { chartReportDocument } from "./chart-report.mjs";
export function matchingReport(documents, report) {
 const chart=chartReportDocument(report);
 if(!chart)return null;
 return documents.find(doc=>doc.source?.kind==="report" && chartReportDocument(doc.content)?.content===chart.content)||null;
}
// Workspace documents are replaced on edit. Reuse their parsed chart while text streams.
const parsedReports = new WeakMap();
function presentationKey(doc) {
 if (!parsedReports.has(doc)) parsedReports.set(doc, chartReportDocument(doc.content)?.content);
 return parsedReports.get(doc);
}
// Presentation only: keep the first copy in a user turn. A new user message
// resets the scope, so a deliberate later request can show the same report again.
export function reportPresentation(messages, documents) {
 const docs=new Map(documents.map(doc=>[doc.id,doc])),seen=new Set(),visible=new Map();
 for(const [index,message] of messages.entries()) {
  if(message.role==="user")seen.clear();
  const ids=new Set();
  for(const id of new Set((message.events||[]).map(event=>event.documentId).filter(Boolean))) {
   const doc=docs.get(id);if(doc?.source?.kind!=="report")continue;
   const key=presentationKey(doc);if(!key)continue;
   if(!seen.has(key)){ids.add(id);seen.add(key);}
  }
  visible.set(index,ids);
 }
 return visible;
}
