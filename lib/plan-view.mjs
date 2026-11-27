// One read-only projection for the chat inspector and Run Center.
export function planView(run) {
 const plan=run?.teamPlan?.tasks?.length?run.teamPlan:run?.mission;
 if(!Array.isArray(plan?.tasks)||!plan.tasks.length)return null;
 return {...run,mission:{...plan,goal:plan.goal||run.missionTitle||run.roomTitle||"Plan",tasks:plan.tasks.map(task=>({...task,
  dependsOn:Array.isArray(task.dependsOn)?task.dependsOn:[],agentName:task.agentName||run.agent||"Agent",status:task.status||"pending",
  files:Array.isArray(task.files)?task.files:[],evidence:Array.isArray(task.evidence)?task.evidence:[]
 }))}};
}
