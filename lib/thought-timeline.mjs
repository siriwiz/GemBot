// Provider-reported thought text only. beforeEventIndex anchors it to recorded tool order.
export function createThoughtRecorder(answer, {clock=()=>performance.now(), wall=()=>Date.now()}={}) {
 let active, began=0, sourceStart;
 return {
  append(text,round,reportedMs){
   if(typeof text!=='string'||!text)return;
   if(!active){if(!text.trim())return;began=clock();sourceStart=reportedMs;active={id:answer.id+':think:'+((answer.thoughtSegments?.length||0)+1),round,beforeEventIndex:answer.events.length,text:'',startedAt:wall(),elapsedMs:0};(answer.thoughtSegments??=[]).push(active);}
   active.text+=text;active.elapsedMs=Math.max(0,clock()-began);
  },
  finish(status='completed',reportedMs){if(!active)return;active.elapsedMs=Number.isFinite(reportedMs)&&Number.isFinite(sourceStart)?Math.max(0,reportedMs-sourceStart):Math.max(0,clock()-began);active.endedAt=wall();active.status=status;active=undefined;},
 };
}
export function activityTimeline(events=[],segments=[]) {
 const rows=[],groups=new Map();
 for(const segment of segments){if(!segment?.text?.trim())continue;const at=Math.max(0,Math.min(events.length,Number.isInteger(segment.beforeEventIndex)?segment.beforeEventIndex:events.length));if(!groups.has(at))groups.set(at,[]);groups.get(at).push(segment);}
 for(let i=0;i<=events.length;i++){for(const thought of groups.get(i)||[])rows.push({kind:'thought',value:thought});if(i<events.length)rows.push({kind:'tool',value:events[i]});}
 return rows;
}
