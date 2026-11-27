import test from "node:test";
import assert from "node:assert/strict";
import {planView} from "../lib/plan-view.mjs";
test("team and legacy mission runs project into the same viewer without mutations",()=>{
 for(const key of ["teamPlan","mission"]){const run={id:"r",roomTitle:"Deliver report",agent:"Builder",[key]:{tasks:[{id:"build",title:"Build",status:"completed"},{id:"qa",parentTaskId:"build",title:"QA",dependsOn:["build"]}]}};const before=JSON.stringify(run),view=planView(run);assert.equal(view.mission.goal,"Deliver report");assert.deepEqual(view.mission.tasks[0].dependsOn,[]);assert.deepEqual(view.mission.tasks[1].dependsOn,["build"]);assert.equal(view.mission.tasks[1].parentTaskId,"build");assert.equal(JSON.stringify(run),before);}
});
test("ordinary runs have no artificial plan and team data keeps priority",()=>{assert.equal(planView({answer:{content:"Hi"}}),null);assert.equal(planView({teamPlan:{goal:"Team",tasks:[{id:"a"}]},mission:{goal:"Legacy",tasks:[{id:"b"}]}}).mission.goal,"Team");});
