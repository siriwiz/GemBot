import { useState } from "react";
import { Search, BookOpen, Layers3, Plug2, Settings } from "lucide-react";
export const settingsSections=[
 {id:"settings",label:"General",detail:"Profile, appearance & preferences",icon:Settings},
 {id:"models",label:"Models",detail:"Providers & account connections",icon:Layers3},
 {id:"tools",label:"Tools & integrations",detail:"Capabilities & connected services",icon:Plug2},
 {id:"skills",label:"Skills",detail:"Reusable agent instructions",icon:BookOpen},
];
export const isSettingsPage=page=>settingsSections.some(item=>item.id===page);
export function SettingsNavigation({page,select}) {
 const [query,setQuery]=useState("");
 return <aside className="settings-hub" aria-label="Workspace settings">
  <header><h1>Your settings</h1></header>
  <label className="settings-rail-search"><Search size={14}/><input aria-label="Search settings" placeholder="Search settings…" value={query} onChange={event=>setQuery(event.target.value)}/></label>
  <nav className="settings-sections" aria-label="Settings sections">{settingsSections.filter(item=>(item.label+" "+item.detail).toLowerCase().includes(query.toLowerCase())).map(item=><button key={item.id} type="button" aria-label={item.label} aria-current={page===item.id?"page":undefined} onClick={()=>select(item.id)}><item.icon size={16}/><span><strong>{item.label}</strong></span></button>)}</nav>
  <footer>GemBot<span>Your workspace, your team.</span></footer>
 </aside>;
}
