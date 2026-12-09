/* JFDRMS NERIS Actions & Tactics UI. Values sourced from the current official NERIS API enum. */
(function(){
"use strict";
const OPTIONS=[{"value":"COMMAND_AND_CONTROL||ACCOUNTABILITY_OFFICER_ASSIGNED","label":"Command And Control — Accountability Officer Assigned"},{"value":"COMMAND_AND_CONTROL||ESTABLISH_INCIDENT_COMMAND","label":"Command And Control — Establish Incident Command"},{"value":"COMMAND_AND_CONTROL||INCIDENT_ASSESSMENT_COMPLETED","label":"Command And Control — Incident Assessment Completed"},{"value":"COMMAND_AND_CONTROL||NOTIFY_OTHER_AGENCIES","label":"Command And Control — Notify Other Agencies"},{"value":"COMMAND_AND_CONTROL||PIO_ASSIGNED","label":"Command And Control — PIO Assigned"},{"value":"COMMAND_AND_CONTROL||RAPID_INTERVENTION_ESTABLISHED","label":"Command And Control — Rapid Intervention Established"},{"value":"COMMAND_AND_CONTROL||SAFETY_OFFICER_ASSIGNED","label":"Command And Control — Safety Officer Assigned"},{"value":"CONTAINMENT||OUTSIDE_FIRE_SUPPRESSION||DOZER_FUEL_BREAK","label":"Containment — Outside Fire Suppression — Dozer Fuel Break"},{"value":"CONTAINMENT||OUTSIDE_FIRE_SUPPRESSION||HAND_CREW_FUEL_BREAK","label":"Containment — Outside Fire Suppression — Hand Crew Fuel Break"},{"value":"CONTROL_UTILITIES","label":"Control Utilities"},{"value":"EMERGENCY_MEDICAL_CARE||NO_PATIENT_EMS_SUPPORT","label":"Emergency Medical Care — No Patient EMS Support"},{"value":"EMERGENCY_MEDICAL_CARE||PATIENT_ASSESSMENT","label":"Emergency Medical Care — Patient Assessment"},{"value":"EMERGENCY_MEDICAL_CARE||PATIENT_REFERRAL","label":"Emergency Medical Care — Patient Referral"},{"value":"EMERGENCY_MEDICAL_CARE||PROVIDE_ADVANCED_LIFE_SUPPORT","label":"Emergency Medical Care — Provide Advanced Life Support"},{"value":"EMERGENCY_MEDICAL_CARE||PROVIDE_BASIC_LIFE_SUPPORT","label":"Emergency Medical Care — Provide Basic Life Support"},{"value":"EMERGENCY_MEDICAL_CARE||PROVIDE_TRANSPORT","label":"Emergency Medical Care — Provide Transport"},{"value":"FORCIBLE_ENTRY","label":"Forcible Entry"},{"value":"HAZARDOUS_SITUATION_MITIGATION||ATMOSPHERIC_MONITORING_EXTERIOR_FENCELINE","label":"Hazardous Situation Mitigation — Atmospheric Monitoring Exterior Fenceline"},{"value":"HAZARDOUS_SITUATION_MITIGATION||ATMOSPHERIC_MONITORING_INTERIOR","label":"Hazardous Situation Mitigation — Atmospheric Monitoring Interior"},{"value":"HAZARDOUS_SITUATION_MITIGATION||DECONTAMINATION","label":"Hazardous Situation Mitigation — Decontamination"},{"value":"HAZARDOUS_SITUATION_MITIGATION||EARTH_STABILIZATION","label":"Hazardous Situation Mitigation — Earth Stabilization"},{"value":"HAZARDOUS_SITUATION_MITIGATION||LEAK_STOP","label":"Hazardous Situation Mitigation — Leak Stop"},{"value":"HAZARDOUS_SITUATION_MITIGATION||REMOVE_HAZARD","label":"Hazardous Situation Mitigation — Remove Hazard"},{"value":"HAZARDOUS_SITUATION_MITIGATION||SPILL_CONTROL","label":"Hazardous Situation Mitigation — Spill Control"},{"value":"HAZARDOUS_SITUATION_MITIGATION||STRUCTURE_STABILIZATION","label":"Hazardous Situation Mitigation — Structure Stabilization"},{"value":"HAZARDOUS_SITUATION_MITIGATION||TAKE_SAMPLES","label":"Hazardous Situation Mitigation — Take Samples"},{"value":"HAZARDOUS_SITUATION_MITIGATION||VEHICLE_ELECTRICAL_DISCONNECTION","label":"Hazardous Situation Mitigation — Vehicle Electrical Disconnection"},{"value":"HAZARDOUS_SITUATION_MITIGATION||VEHICLE_STABILIZATION","label":"Hazardous Situation Mitigation — Vehicle Stabilization"},{"value":"INFORMATION_ENFORCEMENT||ENFORCE_CODE_OR_LAW","label":"Information Enforcement — Enforce Code Or Law"},{"value":"INFORMATION_ENFORCEMENT||PROVIDE_PUBLIC_INFORMATION","label":"Information Enforcement — Provide Public Information"},{"value":"INFORMATION_ENFORCEMENT||REFER_TO_PROPER_AHJ","label":"Information Enforcement — Refer To Proper AHJ"},{"value":"INVESTIGATION","label":"Investigation"},{"value":"LADDERS||AERIAL_LADDER_USE","label":"Ladders — Aerial Ladder Use"},{"value":"LADDERS||GROUND_LADDER_USE","label":"Ladders — Ground Ladder Use"},{"value":"NON_STRUCTURE_SEARCH||BODY_RECOVERY","label":"Non Structure Search — Body Recovery"},{"value":"NON_STRUCTURE_SEARCH||SEARCH_AREA_OF_COLLAPSE","label":"Non Structure Search — Search Area Of Collapse"},{"value":"NON_STRUCTURE_SEARCH||SEARCH_UNDERGROUND_INFRASTRUCTURE","label":"Non Structure Search — Search Underground Infrastructure"},{"value":"NON_STRUCTURE_SEARCH||SEARCH_WATERWAY","label":"Non Structure Search — Search Waterway"},{"value":"NON_STRUCTURE_SEARCH||WIDE_AREA_OUTDOOR_SEARCH","label":"Non Structure Search — Wide Area Outdoor Search"},{"value":"PERSONNEL_CONTAMINATION_REDUCTION||CLEAN_CAB_TRANSPORT","label":"Personnel Contamination Reduction — Clean Cab Transport"},{"value":"PERSONNEL_CONTAMINATION_REDUCTION||ON_SCENE_CONTAMINATION_REDUCTION","label":"Personnel Contamination Reduction — On Scene Contamination Reduction"},{"value":"PERSONNEL_CONTAMINATION_REDUCTION||PPE_WASHED_POST_INCIDENT","label":"Personnel Contamination Reduction — Ppe Washed Post Incident"},{"value":"PROVIDE_EQUIPMENT||PROVIDE_DRONE_VIDEO_EQUIPMENT","label":"Provide Equipment — Provide Drone Video Equipment"},{"value":"PROVIDE_EQUIPMENT||PROVIDE_ELECTRICAL_POWER","label":"Provide Equipment — Provide Electrical Power"},{"value":"PROVIDE_EQUIPMENT||PROVIDE_LIGHT","label":"Provide Equipment — Provide Light"},{"value":"PROVIDE_EQUIPMENT||PROVIDE_SPECIAL_EQUIPMENT","label":"Provide Equipment — Provide Special Equipment"},{"value":"PROVIDE_EVACUATION_SUPPORT||CONNECTED_INTERIOR_SPACES","label":"Provide Evacuation Support — Connected Interior Spaces"},{"value":"PROVIDE_EVACUATION_SUPPORT||LARGE_AREA","label":"Provide Evacuation Support — Large Area"},{"value":"PROVIDE_EVACUATION_SUPPORT||NEARBY_BUILDINGS","label":"Provide Evacuation Support — Nearby Buildings"},{"value":"PROVIDE_EVACUATION_SUPPORT||REMOTE_INTERIOR_SPACES","label":"Provide Evacuation Support — Remote Interior Spaces"},{"value":"PROVIDE_SERVICES||ASSIST_ANIMAL","label":"Provide Services — Assist Animal"},{"value":"PROVIDE_SERVICES||ASSIST_UNINJURED_PERSON","label":"Provide Services — Assist Uninjured Person"},{"value":"PROVIDE_SERVICES||CONTROL_CROWD","label":"Provide Services — Control Crowd"},{"value":"PROVIDE_SERVICES||CONTROL_TRAFFIC","label":"Provide Services — Control Traffic"},{"value":"PROVIDE_SERVICES||DAMAGE_ASSESSMENT","label":"Provide Services — Damage Assessment"},{"value":"PROVIDE_SERVICES||ESTABLISH_LANDING_ZONE","label":"Provide Services — Establish Landing Zone"},{"value":"PROVIDE_SERVICES||PROVIDE_APPARATUS_WATER","label":"Provide Services — Provide Apparatus Water"},{"value":"PROVIDE_SERVICES||REMOVE_WATER","label":"Provide Services — Remove Water"},{"value":"PROVIDE_SERVICES||RESTORE_RESET_ALARM_SYSTEM","label":"Provide Services — Restore Reset Alarm System"},{"value":"PROVIDE_SERVICES||RESTORE_SPRINKLER_SYSTEM","label":"Provide Services — Restore Sprinkler System"},{"value":"PROVIDE_SERVICES||SECURE_PROPERTY","label":"Provide Services — Secure Property"},{"value":"PROVIDE_SERVICES||SHUT_DOWN_ALARM","label":"Provide Services — Shut Down Alarm"},{"value":"PROVIDE_SERVICES||SHUT_DOWN_SPRINKLER_SYSTEM","label":"Provide Services — Shut Down Sprinkler System"},{"value":"SALVAGE_AND_OVERHAUL","label":"Salvage And Overhaul"},{"value":"SEARCH_STRUCTURE||DOOR_INITIATED_SEARCH","label":"Search Structure — Door Initiated Search"},{"value":"SEARCH_STRUCTURE||DOOR_INITIATED_SEARCH||DURING_SUPPRESSION","label":"Search Structure — Door Initiated Search — During Suppression"},{"value":"SEARCH_STRUCTURE||DOOR_INITIATED_SEARCH||POST_SUPPRESSION","label":"Search Structure — Door Initiated Search — Post Suppression"},{"value":"SEARCH_STRUCTURE||DOOR_INITIATED_SEARCH||PRIOR_TO_SUPPRESSION","label":"Search Structure — Door Initiated Search — Prior To Suppression"},{"value":"SEARCH_STRUCTURE||WINDOW_INITIATED_SEARCH","label":"Search Structure — Window Initiated Search"},{"value":"SEARCH_STRUCTURE||WINDOW_INITIATED_SEARCH||DURING_SUPPRESSION","label":"Search Structure — Window Initiated Search — During Suppression"},{"value":"SEARCH_STRUCTURE||WINDOW_INITIATED_SEARCH||POST_SUPPRESSION","label":"Search Structure — Window Initiated Search — Post Suppression"},{"value":"SEARCH_STRUCTURE||WINDOW_INITIATED_SEARCH||PRIOR_TO_SUPPRESSION","label":"Search Structure — Window Initiated Search — Prior To Suppression"},{"value":"SUPPRESSION||OUTSIDE_FIRE_SUPPRESSION||BACKBURN","label":"Suppression — Outside Fire Suppression — Backburn"},{"value":"SUPPRESSION||OUTSIDE_FIRE_SUPPRESSION||CONFINEMENT","label":"Suppression — Outside Fire Suppression — Confinement"},{"value":"SUPPRESSION||OUTSIDE_FIRE_SUPPRESSION||ESTABLISH_FIRE_LINES","label":"Suppression — Outside Fire Suppression — Establish Fire Lines"},{"value":"SUPPRESSION||OUTSIDE_FIRE_SUPPRESSION||FIRE_CONTROL_EXTINGUISHMENT","label":"Suppression — Outside Fire Suppression — Fire Control Extinguishment"},{"value":"SUPPRESSION||OUTSIDE_FIRE_SUPPRESSION||FIRE_RETARDANT_DROP","label":"Suppression — Outside Fire Suppression — Fire Retardant Drop"},{"value":"SUPPRESSION||OUTSIDE_FIRE_SUPPRESSION||STRUCTURE_PROTECTION","label":"Suppression — Outside Fire Suppression — Structure Protection"},{"value":"SUPPRESSION||OUTSIDE_FIRE_SUPPRESSION||WATER_DROP","label":"Suppression — Outside Fire Suppression — Water Drop"},{"value":"SUPPRESSION||STRUCTURAL_FIRE_SUPPRESSION||EXTERIOR","label":"Suppression — Structural Fire Suppression — Exterior"},{"value":"SUPPRESSION||STRUCTURAL_FIRE_SUPPRESSION||EXTERIOR_AND_INTERIOR","label":"Suppression — Structural Fire Suppression — Exterior And Interior"},{"value":"SUPPRESSION||STRUCTURAL_FIRE_SUPPRESSION||INTERIOR","label":"Suppression — Structural Fire Suppression — Interior"},{"value":"VENTILATION||HORIZONTAL","label":"Ventilation — Horizontal"},{"value":"VENTILATION||HORIZONTAL||DURING_SUPPRESSION","label":"Ventilation — Horizontal — During Suppression"},{"value":"VENTILATION||HORIZONTAL||POST_SUPPRESSION","label":"Ventilation — Horizontal — Post Suppression"},{"value":"VENTILATION||HORIZONTAL||PRIOR_TO_SUPPRESSION","label":"Ventilation — Horizontal — Prior To Suppression"},{"value":"VENTILATION||HYDRAULIC","label":"Ventilation — Hydraulic"},{"value":"VENTILATION||HYDRAULIC||DURING_SUPPRESSION","label":"Ventilation — Hydraulic — During Suppression"},{"value":"VENTILATION||HYDRAULIC||POST_SUPPRESSION","label":"Ventilation — Hydraulic — Post Suppression"},{"value":"VENTILATION||HYDRAULIC||PRIOR_TO_SUPPRESSION","label":"Ventilation — Hydraulic — Prior To Suppression"},{"value":"VENTILATION||POSITIVE_PRESSURE","label":"Ventilation — Positive Pressure"},{"value":"VENTILATION||POSITIVE_PRESSURE||DURING_SUPPRESSION","label":"Ventilation — Positive Pressure — During Suppression"},{"value":"VENTILATION||POSITIVE_PRESSURE||POST_SUPPRESSION","label":"Ventilation — Positive Pressure — Post Suppression"},{"value":"VENTILATION||POSITIVE_PRESSURE||PRIOR_TO_SUPPRESSION","label":"Ventilation — Positive Pressure — Prior To Suppression"},{"value":"VENTILATION||VERTICAL","label":"Ventilation — Vertical"},{"value":"VENTILATION||VERTICAL||DURING_SUPPRESSION","label":"Ventilation — Vertical — During Suppression"},{"value":"VENTILATION||VERTICAL||POST_SUPPRESSION","label":"Ventilation — Vertical — Post Suppression"},{"value":"VENTILATION||VERTICAL||PRIOR_TO_SUPPRESSION","label":"Ventilation — Vertical — Prior To Suppression"}];
window.NERIS_ACTION_TACTICS=OPTIONS;
const byValue=new Set(OPTIONS.map(x=>x.value));
const esc=v=>typeof window.esc==="function"?window.esc(String(v??"")):String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const $=id=>document.getElementById(id);
const human=s=>String(s||"").split("_").map(w=>({PIO:"PIO",K9:"K9",AHJ:"AHJ",USAR:"USAR",EMS:"EMS"}[w]||w.charAt(0)+w.slice(1).toLowerCase())).join(" ");
const roots=[...new Set(OPTIONS.map(x=>x.value.split("||")[0]))].sort((a,b)=>human(a).localeCompare(human(b)));
const hasPrefix=(prefix)=>OPTIONS.some(x=>x.value.startsWith(prefix+"||"));
const children=(prefix)=>[...new Set(OPTIONS.filter(x=>x.value.startsWith(prefix+"||")).map(x=>x.value.slice(prefix.length+2).split("||")[0]))].sort((a,b)=>human(a).localeCompare(human(b)));
const isExact=value=>byValue.has(value);

window.jfdActionRows=[];
window.jfdActionRowInitializedForYes=false;
window.jfdLegacyActionsPending=[];
window.jfdNoActionReasonPending=false;
window.jfdAddNerisAction=function(){window.jfdActionRows.push({category:"",subaction:"",detail:"",automatic:false});window.jfdRenderActionControls();};
window.jfdRemoveNerisAction=function(i){window.jfdActionRows.splice(i,1);window.jfdRenderActionControls();};
window.jfdSetNerisActionPart=function(i,key,value){const row=window.jfdActionRows[i];if(!row)return;row[key]=value;if(key==="category"){row.subaction="";row.detail="";}if(key==="subaction")row.detail="";window.jfdRenderActionControls();};
window.jfdSetNerisActionCategoryFromLabel=function(i,label){const row=window.jfdActionRows[i];if(!row)return;const match=roots.find(v=>human(v).toLowerCase()===String(label||"").trim().toLowerCase());if(match){window.jfdSetNerisActionPart(i,"category",match);}else{row.category="";row.subaction="";row.detail="";window.jfdRenderActionControls();}};
window.jfdActionValue=function(row){return [row?.category,row?.subaction,row?.detail].filter(Boolean).join("||");};
window.jfdSetNerisActionValue=function(i,value){
 const row=window.jfdActionRows[i];if(!row)return;
 const option=OPTIONS.find(x=>x.value===String(value||""));
 if(!option)return;
 const parts=option.value.split("||");
 row.category=parts[0]||"";row.subaction=parts[1]||"";row.detail=parts[2]||"";
 row.automatic=false;
 window.jfdRenderActionControls();
};
window.jfdActionSearchMenu=function(){
 let menu=$("jfdNerisActionSearchMenu");
 if(!menu){
  menu=document.createElement("div");menu.id="jfdNerisActionSearchMenu";
  menu.style.cssText="position:fixed;display:none;z-index:2147483000;max-height:min(55vh,360px);overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;background:#fff;border:1px solid #94a3b8;border-radius:10px;box-shadow:0 12px 30px rgba(0,0,0,.22);padding:4px;";
  document.body.appendChild(menu);
 }
 return menu;
};
window.jfdCloseActionSearchMenu=function(){const m=$("jfdNerisActionSearchMenu");if(m)m.style.display="none";};
window.jfdPositionActionSearchMenu=function(input){
 const menu=window.jfdActionSearchMenu(),r=input.getBoundingClientRect();
 const width=Math.max(260,Math.min(r.width,window.innerWidth-16));
 const left=Math.max(8,Math.min(r.left,window.innerWidth-width-8));
 const maxHeight=Math.min(360,Math.max(140,window.innerHeight-r.bottom-16));
 menu.style.left=left+"px";menu.style.width=width+"px";
 menu.style.maxHeight=maxHeight+"px";
 menu.style.top=Math.min(r.bottom+4,window.innerHeight-maxHeight-8)+"px";
};
window.jfdShowActionSearchOptions=function(input){
 if(!input?.isConnected)return;
 const menu=window.jfdActionSearchMenu(),q=String(input.value||"").trim().toLowerCase();
 const matches=OPTIONS.filter(o=>!q||o.label.toLowerCase().includes(q)||o.value.toLowerCase().includes(q));
 menu.innerHTML=matches.length?matches.map(o=>'<button type="button" data-jfd-action-value="'+esc(o.value)+'" class="block w-full text-left rounded-md px-3 py-2 text-sm hover:bg-blue-50 focus:bg-blue-50">'+esc(o.label)+'</button>').join(""):'<div class="px-3 py-3 text-sm text-slate-500">No matching NERIS actions</div>';
 window.jfdPositionActionSearchMenu(input);menu.style.display="block";
};
window.jfdRenderActionControls=function(){
 const box=$("jfdActionControls");if(!box)return;
 const yes=$("rActionTaken")?.checked===true, no=$("rNoActionTaken")?.checked===true;
 if(yes&&no){$("rNoActionTaken").checked=false;}
 if(!yes){window.jfdActionRows=[];window.jfdActionRowInitializedForYes=false;}else if(!window.jfdActionRows.length&&!window.jfdActionRowInitializedForYes){window.jfdActionRows.push({category:"",subaction:"",detail:"",automatic:false});window.jfdActionRowInitializedForYes=true;}
 const rows=yes?window.jfdActionRows.map((row,i)=>{
  const value=window.jfdActionValue(row),selected=OPTIONS.find(o=>o.value===value);
  return '<div class="rounded-xl border p-3 bg-white space-y-2"><div class="flex justify-between items-center gap-2"><b>Action '+(i+1)+'</b><button type="button" onclick="jfdRemoveNerisAction('+i+')" class="text-red-700 font-bold text-sm">Remove</button></div><label class="block text-sm font-semibold">NERIS Action Taken<input id="jfdActionSearch_'+i+'" type="text" class="jfd-action-search w-full border rounded-lg p-3 mt-1 bg-white text-base" data-action-index="'+i+'" placeholder="Tap and type to search all NERIS actions..." autocomplete="off" autocapitalize="off" spellcheck="false" value="'+esc(selected?.label||"")+'"></label></div>';
 }).join(""):'<div class="text-sm text-slate-500">Select Yes if the department took one or more actions.</div>';
 const pending=window.jfdLegacyActionsPending.length?'<div class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm"><b>Previous action selections need review:</b> '+window.jfdLegacyActionsPending.map(esc).join(", ")+'. Select the actual NERIS action(s) above. Once you have reviewed and replaced these legacy selections, check the confirmation below.<label class="flex gap-2 items-start mt-3 font-semibold"><input id="jfdLegacyActionsReviewed" type="checkbox"> I reviewed the previous selections and selected the correct NERIS action(s).</label></div>':'';
 const noReason=no?'<label class="block text-sm font-semibold">Reason no action was taken<select id="rNoActionReason" class="w-full border rounded-lg p-2 mt-1 bg-white"><option value="">Select reason...</option><option value="CANCELLED">Cancelled — department never arrived on scene</option><option value="STAGED_STANDBY">Staged / Standby — available if needed</option><option value="NO_INCIDENT_FOUND">No Incident Found — arrived but found no emergency</option></select></label>':'';
 box.innerHTML=(yes?'<div class="space-y-3">'+rows+'<button type="button" onclick="jfdAddNerisAction()" class="border border-blue-300 text-blue-800 rounded-lg px-3 py-2 font-bold text-sm">+ Add Another Action</button></div>':'')+noReason+pending;
 if(no&&window.jfdSavedNoActionReason&&$("rNoActionReason"))$("rNoActionReason").value=window.jfdSavedNoActionReason;
 if(no&&window.jfdNoActionReasonPending&&!window.jfdSavedNoActionReason){$("rNoActionReason").value="";}
 if(pending&&window.jfdLegacyReviewed)$("jfdLegacyActionsReviewed").checked=true;
 box.querySelector("#jfdLegacyActionsReviewed")?.addEventListener("change",e=>{window.jfdLegacyReviewed=e.target.checked;});
 window.jfdCloseActionSearchMenu();
};
document.addEventListener("focusin",e=>{if(e.target?.matches?.(".jfd-action-search"))window.jfdShowActionSearchOptions(e.target);});
document.addEventListener("click",e=>{if(e.target?.matches?.(".jfd-action-search"))window.jfdShowActionSearchOptions(e.target);else if(!e.target?.closest?.("#jfdNerisActionSearchMenu"))window.jfdCloseActionSearchMenu();});
document.addEventListener("input",e=>{if(e.target?.matches?.(".jfd-action-search"))window.jfdShowActionSearchOptions(e.target);});
document.addEventListener("keydown",e=>{
 const input=e.target;if(!input?.matches?.(".jfd-action-search"))return;
 const menu=$("jfdNerisActionSearchMenu");if(!menu||menu.style.display==="none")return;
 const items=[...menu.querySelectorAll("button[data-jfd-action-value]")];
 if(e.key==="Escape"){window.jfdCloseActionSearchMenu();return;}
 if(e.key==="ArrowDown"&&items.length){e.preventDefault();items[0].focus();}
});
document.addEventListener("pointerdown",e=>{
 const option=e.target?.closest?.("#jfdNerisActionSearchMenu button[data-jfd-action-value]");
 if(!option)return;
 e.preventDefault();
 const input=document.activeElement?.matches?.(".jfd-action-search")?document.activeElement:null;
 const idx=Number(input?.dataset?.actionIndex);
 if(!Number.isInteger(idx))return;
 window.jfdSetNerisActionValue(idx,option.dataset.jfdActionValue);
});
window.addEventListener("resize",()=>window.jfdCloseActionSearchMenu());
window.addEventListener("scroll",e=>{const menu=$("jfdNerisActionSearchMenu");if(menu&&menu.contains(e.target))return;window.jfdCloseActionSearchMenu();},true);
window.jfdRenderNerisActionControls=window.jfdRenderActionControls;
window.jfdLoadLegacyNerisActions=function(data){
 data=data&&typeof data==="object"?data:{};
 window.jfdActionRows=[];window.jfdLegacyActionsPending=[];window.jfdLegacyReviewed=false;
 const old=Array.isArray(data.actions_taken)?data.actions_taken.filter(Boolean):[];
 const actionYes=data.action_taken===true||old.length>0;
 const actionNo=data.no_action_taken===true;
 if($("rActionTaken"))$("rActionTaken").checked=actionYes&&!actionNo;
 if($("rNoActionTaken"))$("rNoActionTaken").checked=actionNo;
 window.jfdSavedNoActionReason=String(data.rNoActionReason||"");
 window.jfdNoActionReasonPending=actionNo&&!window.jfdSavedNoActionReason;
 for(const raw of old){
   let value=String(raw);
   if(byValue.has(value)){
     const parts=value.split("||");
     window.jfdActionRows.push({category:parts[0],subaction:parts[1]||"",detail:parts[2]||"",automatic:false});
   }else window.jfdLegacyActionsPending.push(value+(value==="OTHER"&&data.other_action_text?": "+data.other_action_text:""));
 }
 if(actionYes&&!old.length)window.jfdLegacyActionsPending.push("No specific action was saved on the previous report");
 if(actionNo&&old.length)window.jfdLegacyActionsPending.push("The previous report recorded both No Action and these actions: "+old.join(", "));
 if(Array.isArray(data.action_selection_incomplete))window.jfdLegacyActionsPending.push(...data.action_selection_incomplete.map(x=>"Incomplete previous action selection: "+x));
 window.jfdRenderActionControls();
};
window.jfdCollectNerisActions=function(){
 const yes=$("rActionTaken")?.checked===true,no=$("rNoActionTaken")?.checked===true;
 const rawActions=yes?window.jfdActionRows.map(r=>[r.category,r.subaction,r.detail].filter(Boolean).join("||")):[];
 const actions=rawActions.filter(v=>byValue.has(v));
 const incomplete=rawActions.filter(v=>!byValue.has(v));
 const reviewed=$("jfdLegacyActionsReviewed")?.checked===true;
 return {action_taken:yes,no_action_taken:no,actions_taken:[...new Set(actions)],action_selection_incomplete:incomplete,rNoActionReason:no?String($("rNoActionReason")?.value||""):"",legacy_actions_unmapped:reviewed?[]:window.jfdLegacyActionsPending.slice(),legacy_actions_reviewed:reviewed};
};
const oldApply=window.applyPreviousReportValues;
if(typeof oldApply==="function")window.applyPreviousReportValues=function(data){oldApply(data);window.jfdLoadLegacyNerisActions(data||{});};
document.addEventListener("change",e=>{if(e.target?.id==="rPrimaryIncidentType"||e.target?.hasAttribute?.("data-patient-card"))window.jfdRenderActionControls();});
const oldBuild=window.buildNerisPayload;
if(typeof oldBuild==="function")window.buildNerisPayload=function(data,...args){const actionData=window.jfdCollectNerisActions();return oldBuild({...data,...actionData},...args);};
}
const bindJfdActionRadios=()=>{
 const yes=$("rActionTaken"),no=$("rNoActionTaken");
 if(yes&&!yes.dataset.jfdActionBound){yes.dataset.jfdActionBound="1";yes.addEventListener("change",()=>window.jfdRenderActionControls());}
 if(no&&!no.dataset.jfdActionBound){no.dataset.jfdActionBound="1";no.addEventListener("change",()=>window.jfdRenderActionControls());}
 window.jfdRenderActionControls();
};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bindJfdActionRadios,{once:true});else bindJfdActionRadios();
})();