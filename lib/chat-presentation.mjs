export function joinsPreviousMessage(previous,current){
 if(!previous||!current||previous.role!==current.role)return false;
 if(previous.missionRun||current.missionRun||previous.taskInspection||current.taskInspection||previous.error||current.error)return false;
 if(current.role==='assistant'&&previous.agentId!==current.agentId)return false;
 if(previous.missionReply?.taskId!==current.missionReply?.taskId)return false;
 if(!Number.isFinite(previous.at)||!Number.isFinite(current.at))return false;
 return current.at>=previous.at&&current.at-previous.at<=180000&&new Date(current.at).toDateString()===new Date(previous.at).toDateString();
}
