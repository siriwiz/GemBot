const activeRuns=new Set(['queued','running','approval']);
const activeTasks=new Set(['running','waiting']);
export const taskMessageStateVersion=1;
export const runInProgress=run=>activeRuns.has(run?.status);
export function taskStopState(run,task) {
  if(task?.status==='completed')return 'completed';
  if(task?.status==='failed')return 'failed';
  if(run.status==='stopped')return 'stopped';
  if(run.status==='failed')return 'failed';
  return 'interrupted';
}
export const taskStateLabel=state=>({stopped:'หยุดแล้ว',failed:'งานไม่สำเร็จ',interrupted:'งานถูกขัดจังหวะ',completed:'เสร็จแล้ว'})[state]||'งานถูกขัดจังหวะ';
export function settleTaskMessage(message,state) {
  return {...message,taskLive:false,taskStatusLabel:taskStateLabel(state),
    events:message.events?.map(event=>['Running','Awaiting approval','Waiting for you'].includes(event.status)?{...event,status:state==='stopped'?'Stopped':'Interrupted'}:event),
    missionReply:message.missionReply?{...message.missionReply,result:state}:message.missionReply};
}
export function reconcileTaskMessages(messages,run) {
  const tasks=(run.mission||run.teamPlan)?.tasks||[];let changed=false;
  const next=messages.map(message=>{
    if(!message.taskLive || message.missionReply?.runId!==run.id)return message;
    const task=tasks.find(task=>task.id===message.missionReply.taskId);
    const sameAttempt=!task||message.missionReply.attempt===undefined||message.missionReply.attempt===task.attempts;
    if(runInProgress(run)&&sameAttempt&&(!task||activeTasks.has(task.status)))return message;
    changed=true;return settleTaskMessage(message,sameAttempt?taskStopState(run,task):'interrupted');
  });
  return changed?next:messages;
}
export function taskRecoveryRunIds(workspace,chatId) {
  const sync=new Map((workspace.runSync||[]).map(row=>[row.id,row]));
  const chat=workspace.chats.find(chat=>chat.id===chatId);
  return [...new Set((chat?.messages||[]).filter(message=>{
    if(!message.taskLive||!message.missionReply?.runId)return false;
    const saved=sync.get(message.missionReply.runId);
    return !saved||!runInProgress(saved)||saved.taskStateVersion!==taskMessageStateVersion;
  }).map(message=>message.missionReply.runId))];
}

export function mergeTaskReply(previous,next) {
  if(!previous)return next;
  const receipts=[...new Map([...(previous.memorySaved||[]),...(next.memorySaved||[])].map(note=>[note.id,note])).values()];
  const incoming=receipts.length?{...next,memorySaved:receipts}:next;
  if(next.taskLive || !next.taskStatusLabel)return incoming;
  return {...previous,...incoming,content:next.content||previous.content||"",thought:next.thought||previous.thought};
}
