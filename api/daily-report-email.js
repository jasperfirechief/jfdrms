import { makePdf } from "./report-pdf.js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { JFD_LOGO_JPG } from "./jfd-logo-data.js";
import sharp from "sharp";
import { handleSpecialEvents } from "../lib/special-events.js";
import { handleShiftCalendarEvents } from "../lib/shift-calendar-events.js";
import { handleClerkStaffing } from "../lib/clerk-staffing.js";

const SUPABASE_URL = "https://audgtwcctdoiptuekqvn.supabase.co";
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function sendDepartmentMail({to,bcc,subject,text,attachments=[]}) {
  const key=process.env.BREVO_API_KEY;
  const from=process.env.BREVO_FROM_EMAIL;
  if(!key||!from) throw new Error("Brevo email is not configured. Add BREVO_API_KEY and BREVO_FROM_EMAIL in Vercel.");
  const payload={
    sender:{email:from,name:"Jasper Fire Department"},
    to:(Array.isArray(to)?to:[to]).map(email=>({email})),
    subject,
    textContent:text
  };
  if(bcc?.length) payload.bcc=bcc.map(email=>({email}));
  if(attachments.length) payload.attachment=attachments.map(a=>({content:a.content,name:a.filename}));
  const response=await fetch("https://api.brevo.com/v3/smtp/email",{
    method:"POST",
    headers:{"api-key":key,"Content-Type":"application/json","accept":"application/json"},
    body:JSON.stringify(payload)
  });
  if(!response.ok) throw new Error("Brevo delivery failed: "+(await response.text()).slice(0,500));
  return response.json().catch(()=>null);
}

async function supa(path, opts = {}) {
  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const r = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
      ...opts,
      headers: {
        apikey: SUPABASE_SERVICE_KEY,
        Authorization: "Bearer " + SUPABASE_SERVICE_KEY,
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(opts.headers || {})
      }
    });
    const raw = await r.text();
    let data; try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
    if (r.ok) return data;
    const message = data?.message || data?.hint || data?.details || String(data || "Supabase request failed");
    const transientJwtClockError = r.status === 401 && /PGRST303|JWT issued at future/i.test(message);
    if (!transientJwtClockError || attempt === maxAttempts - 1) throw new Error(message);
    const waitMs = Math.min(1000 * (2 ** attempt), 8000);
    console.warn("Supabase Data API clock-skew rejection; retrying request", { attempt: attempt + 1, wait_ms: waitMs, path });
    await new Promise(resolve => setTimeout(resolve, waitMs));
  }
}

function chicagoParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(p => p.type !== "literal").map(p => [p.type, p.value]));
}
function chicagoDate(date = new Date()) {
  const p = chicagoParts(date); return p.year + "-" + p.month + "-" + p.day;
}
function chicagoHour(date = new Date()) { return Number(chicagoParts(date).hour); }
function previousDate(iso) {
  const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10);
}
function nextDate(iso) {
  const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10);
}
function zoned7amUtc(isoDate) {
  const naive = new Date(isoDate + "T07:00:00Z");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  }).formatToParts(naive);
  const v = Object.fromEntries(parts.filter(x => x.type !== "literal").map(x => [x.type, Number(x.value)]));
  const offsetMs = Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute, v.second) - naive.getTime();
  return new Date(Date.UTC(Number(isoDate.slice(0,4)), Number(isoDate.slice(5,7))-1, Number(isoDate.slice(8,10)), 7) - offsetMs);
}
function clean(v) { return String(v ?? "").replace(/\s+/g, " ").trim(); }
function fmtShiftDuration(event) {
  if (event.is_full_shift) return "Full shift";
  const start=String(event.start_time||"").slice(0,5),end=String(event.end_time||"").slice(0,5);
  const mins=v=>{const p=v.split(":").map(Number);return p.length===2&&p.every(Number.isFinite)?p[0]*60+p[1]:null};
  const a=mins(start),b=mins(end),hours=a===null||b===null?null:((b-a+1440)%1440)/60;
  return start+"–"+end+(hours===null?"":" ("+hours.toFixed(1)+" hrs)");
}
function fmtDate(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"2-digit",day:"2-digit",year:"numeric"}).format(new Date(iso));
}
function fmtDateTime(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"2-digit",day:"2-digit",year:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(iso));
}

async function embedJfdLogo(pdf) {
  const raw=String(JFD_LOGO_JPG||"");
  const encoded=(raw.includes(",")?raw.slice(raw.indexOf(",")+1):raw).replace(/[\s\u200B]+/g,"");
  const bytes=Buffer.from(encoded,"base64");
  if(bytes.length<8)throw new Error("JFD logo image data is empty or incomplete");
  try{return await pdf.embedJpg(bytes);}catch(jpgError){
    try{return await pdf.embedJpg(Buffer.concat([bytes,Buffer.from([0xff,0xd9])]));}catch(repairedJpgError){
      try{return await pdf.embedPng(await sharp(bytes).rotate().png().toBuffer());}
      catch(pngError){throw new Error("JFD department logo could not be embedded in the PDF.");}
    }
  }
}

async function makeTablePdf(title, sections) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await embedJfdLogo(pdf);
  const logoDims=logo.scaleToFit(64,48);
  const W=612,H=792,margin=40,contentW=W-margin*2;
  const red=rgb(.62,.04,.04),navy=rgb(.08,.14,.22),gray=rgb(.34,.39,.45),mid=rgb(.78,.82,.87),white=rgb(1,1,1);
  let page=pdf.addPage([W,H]),y=H-92;
  const drawHeader=()=>{
    page.drawRectangle({x:0,y:H-70,width:W,height:70,color:white});
    page.drawImage(logo,{x:margin,y:H-60+(48-logoDims.height)/2,width:logoDims.width,height:logoDims.height});
    page.drawText("JASPER FIRE DEPARTMENT",{x:margin+78,y:H-27,size:15,font:bold,color:navy});
    page.drawText("10 18th Street East · Jasper, Alabama 35501 · 205-221-8509",{x:margin+78,y:H-41,size:7.5,font:regular,color:gray});
    page.drawText(title,{x:margin+78,y:H-56,size:10,font:bold,color:red});
    page.drawLine({start:{x:margin,y:H-70},end:{x:W-margin,y:H-70},thickness:1,color:mid});
    y=H-92;
  };
  const footer=()=>{
    page.drawLine({start:{x:margin,y:35},end:{x:W-margin,y:35},thickness:.6,color:mid});
    page.drawText("JFD RMS • Jasper Fire Department",{x:margin,y:23,size:7,font:regular,color:gray});
    page.drawText("Page "+(pdf.getPages().indexOf(page)+1),{x:W-margin-42,y:23,size:7,font:regular,color:gray});
  };
  const newPage=()=>{footer();page=pdf.addPage([W,H]);drawHeader();};
  const ensure = (h=16) => { if(y-h<55){newPage();return true;} return false; };
  const wrap = (value,size=9,font=regular) => {
    const words=clean(value).split(/\s+/).filter(Boolean),lines=[];let line="";
    for(const w of words){const t=line?line+" "+w:w;if(font.widthOfTextAtSize(t,size)>contentW-125){if(line)lines.push(line);line=w;}else line=t;}
    if(line)lines.push(line);return lines;
  };
  drawHeader();
  for(const section of sections){
    if(section.newPage)newPage();
    ensure(28);page.drawText(clean(section.title),{x:margin,y,size:12,font:bold,color:red});y-=16;
    for(const row of section.rows||[]){
      const label=clean(row[0]),value=clean(row[1]);if(!value)continue;
      const lines=wrap(value);
      ensure(Math.max(16,14*lines.length));
      page.drawText(label,{x:margin,y,size:8,font:bold,color:gray});
      page.drawText(lines[0]||"",{x:margin+125,y,size:9,font:regular});y-=14;
      for(const more of lines.slice(1)){ensure(14);page.drawText(more,{x:margin+125,y,size:9,font:regular});y-=12;}
    }
  }
  footer();
  return pdf.save();
}

function incidentSections(incident) {
  const reports=Array.isArray(incident.reports)?incident.reports:[];
  const detail=Array.isArray(incident.incident_details)?incident.incident_details[0]:incident.incident_details||{};
  const cancelled=reports.find(r=>r?.report_type==="cancelled_en_route")?.data?.cancelledEnRoute||null;
  const rows=[
    ["CAD / Incident",incident.cad||incident.cad_number||incident.incident_number],
    ["Date",fmtDate(incident.dispatch_time||incident.incident_date||cancelled?.date)],
    ["Type",cancelled?"Cancelled En Route":reports[0]?.data?.rPrimaryIncidentType||incident.type||incident.incident_type],
    ["Location",incident.location||incident.address||incident.location_address||cancelled?.location],
    ...(cancelled?[["Disposition","CANCELLED EN ROUTE"],["Call / Dispatch Time",cancelled.dispatchTime],["Cancelled Time",cancelled.cancelledTime],["Cancelled Apparatus",(cancelled.apparatus||[]).map(a=>a.unit_number||a.name||a.unit).filter(Boolean).join(", ")],["Reason for Cancellation",cancelled.reason],["Verified By",cancelled.verifiedByName],["Verified At",cancelled.verifiedAt?fmtDate(cancelled.verifiedAt):""]]:[]),
    ["Narrative",reports.map(r=>r?.data?.rNarrative).filter(Boolean).join("\n\n")||detail.narrative||incident.narrative||""],
    ["NERIS Status",cancelled?"Not submitted · Cancelled En Route":reports.map(r=>r?.status).filter(Boolean).join(", ")]
  ];
  return [{title:cancelled?"CANCELLED EN ROUTE INCIDENT RECORD":"GENERAL INCIDENT REPORT",rows}];
}

async function makeIncidentPdf(incident) {
  const reports=Array.isArray(incident?.reports)?incident.reports:[];
  return makePdf(incident,reports);
}

function applyApprovedSwapOverlayToAssignments(assignments,events,people){
  const rows=(assignments||[]).map(a=>({...a,daily_personnel_assignments:[...(a.daily_personnel_assignments||[])]}));
  for(const event of events||[]){
    if(event.event_type!=="swap"||!event.personnel_id||!event.replacement_personnel_id)continue;
    const originalId=Number(event.personnel_id),replacementId=Number(event.replacement_personnel_id);
    const source=rows.find(a=>(a.daily_personnel_assignments||[]).some(p=>Number(p.personnel_id)===originalId));
    const original=source?.daily_personnel_assignments?.find(p=>Number(p.personnel_id)===originalId);
    const replacement=(people||[]).find(p=>Number(p.id)===replacementId);
    if(!source||!original||!replacement)continue;
    const stationId=Number(event.station_id||source.station_id),apparatusId=Number(event.apparatus_id||source.apparatus_id);
    const target=rows.find(a=>Number(a.station_id)===stationId&&Number(a.apparatus_id)===apparatusId)||source;
    if(rows.some(a=>(a.daily_personnel_assignments||[]).some(p=>Number(p.personnel_id)===replacementId)))continue;
    if(event.is_full_shift)source.daily_personnel_assignments=source.daily_personnel_assignments.filter(p=>Number(p.personnel_id)!==originalId);
    const substitute={...original,personnel_id:replacementId,personnel:replacement,swap_replacement:true,swap_original_id:originalId};
    if(!event.is_full_shift){substitute.scheduled_start_time=event.start_time||original.scheduled_start_time;substitute.scheduled_end_time=event.end_time||original.scheduled_end_time;}
    target.daily_personnel_assignments.push(substitute);
  }
  return rows;
}

async function makeStaffingPdf(date, rows, assignments, events, people, stations, apparatus, specialEvents=[]) {
  const sections=[];
  const isTestAccount=p=>["ff@test.com","officer@test.com"].includes(String(p&&p.email||"").trim().toLowerCase());
  const personName=id=>{const p=(people||[]).find(x=>Number(x.id)===Number(id));return p?[p.first_name,p.last_name].filter(Boolean).join(" "):"Unknown employee"};
  const stationName=id=>(stations||[]).find(x=>Number(x.station_id)===Number(id))?.station_name||("Station "+id);
  const apparatusName=id=>(apparatus||[]).find(x=>Number(x.apparatus_id)===Number(id))?.unit_number||("Apparatus "+id);
  let swapCount=0;
  const effectiveAssignedIds=new Set();
  const leaveCounts={sick:0,vacation:0,kelly_day:0,other:0};
  for(const r of rows||[]){
    const section={title:(r.shift||"SHIFT")+" SHIFT • "+date,rows:[]};
    section.rows.push(["Shift",r.shift],["Record",r.staffing_id],["Created",fmtDateTime(r.created_at)]);
    const apps=(assignments||[]).filter(a=>Number(a.staffing_id)===Number(r.staffing_id));
    const shiftEvents=(events||[]).filter(e=>Number(e.staffing_id)===Number(r.staffing_id));
    const effectiveApps=applyApprovedSwapOverlayToAssignments(apps,shiftEvents,people);
    const onDutyIds=new Set();
    const stationIds=[...new Set(effectiveApps.map(a=>Number(a.station_id)))].sort((a,b)=>a-b);
    section.rows.push(["ON-DUTY PERSONNEL • STATION / APPARATUS / ROLE",""]);
    for(const stationId of stationIds){
      const stationApps=effectiveApps.filter(a=>Number(a.station_id)===stationId);
      section.rows.push(["",stationName(stationId)]);
      for(const a of stationApps){
        const crew=(a.daily_personnel_assignments||[]).filter(p=>!isTestAccount(p.personnel));
        const roleOrder={driver:0,officer:1,firefighter:2};
        crew.sort((x,y)=>(roleOrder[x.assignment_role]??9)-(roleOrder[y.assignment_role]??9));
        const crewText=crew.map(p=>{
          if(p.personnel_id){onDutyIds.add(Number(p.personnel_id));effectiveAssignedIds.add(Number(p.personnel_id));}
          const role=String(p.assignment_role||"crew").replace(/^./,s=>s.toUpperCase());
          return role+": "+(p.personnel?.first_name||"")+" "+(p.personnel?.last_name||"");
        }).join(" | ");
        section.rows.push([apparatusName(a.apparatus_id),crewText||"No personnel assigned"]);
      }
    }
    if(!apps.length)section.rows.push(["Station / apparatus assignments","No station/apparatus assignments saved."]);
    const shiftRoster=(people||[]).filter(p=>p.active!==false&&!isTestAccount(p)&&String(p.shift||"").toUpperCase()===String(r.shift||"").toUpperCase());
    const ptRoster=(people||[]).filter(p=>{
      const isPartTime=String(p.shift||"").toLowerCase().includes("part");
      const assigned=onDutyIds.has(Number(p.id));
      const changed=shiftEvents.some(e=>Number(e.personnel_id)===Number(p.id)||Number(e.replacement_personnel_id)===Number(p.id));
      return isPartTime&&(assigned||changed);
    });
    const roster=[...shiftRoster,...ptRoster.filter(p=>!shiftRoster.some(q=>Number(q.id)===Number(p.id)))];
    const absent=roster.filter(p=>!onDutyIds.has(Number(p.id)));
    section.rows.push(["SHIFT MEMBERS NOT ON DUTY • REASON / COVERAGE",""]);
    for(const p of absent){
      const pEvents=shiftEvents.filter(e=>Number(e.personnel_id)===Number(p.id));
      const descriptions=pEvents.map(e=>{
        const type=e.event_type==="swap"?"Swap":String(e.leave_type||"Leave").replace(/_/g," ").toUpperCase();
        const replacement=e.replacement_personnel_id?personName(e.replacement_personnel_id):"No replacement recorded";
        return type+" · "+fmtShiftDuration(e)+" · "+replacement+(e.notes?" · "+e.notes:"");
      });
      section.rows.push([personName(p.id),descriptions.join("; ")||"No leave, swap, or absence reason recorded"]);
    }
    if(!absent.length)section.rows.push(["Result","All listed shift members were assigned on duty."]);
    section.rows.push(["PERSONNEL CHANGES & LEAVE • ALL ENTRIES",""]);
    for(const e of shiftEvents){
      if(e.event_type==="swap")swapCount++;else leaveCounts[e.leave_type]=(leaveCounts[e.leave_type]||0)+1;
      const person=personName(e.personnel_id);
      const replacement=e.replacement_personnel_id?personName(e.replacement_personnel_id):"";
      const kind=e.event_type==="swap"?"PERSONNEL SWAP":String(e.leave_type||"leave").replace(/_/g," ").toUpperCase();
      const duration=fmtShiftDuration(e);
      const replacementAssignment=e.event_type==="swap"?(effectiveApps.find(a=>(a.daily_personnel_assignments||[]).some(p=>Number(p.personnel_id)===Number(e.replacement_personnel_id)))):null;
      const locationStation=e.station_id||replacementAssignment?.station_id;
      const locationApparatus=e.apparatus_id||replacementAssignment?.apparatus_id;
      const location=[locationStation?stationName(locationStation):"",locationApparatus?apparatusName(locationApparatus):""].filter(Boolean).join(" / ");
      const details=[person,replacement?("Swapped / covered by: "+replacement):"",location,duration,e.notes||""].filter(Boolean).join(" | ");
      section.rows.push([kind,details]);
    }
    if(!shiftEvents.length)section.rows.push(["Personnel changes","No swaps or leave entries recorded."]);
    sections.push(section);
  }
  const summaryRows=[
    ["Assigned personnel (unique)",String(effectiveAssignedIds.size)],
    ["Personnel swaps",String(swapCount)],
    ["Sick leave entries",String(leaveCounts.sick)],
    ["Vacation leave entries",String(leaveCounts.vacation)],
    ["Kelly Day entries",String(leaveCounts.kelly_day)],
    ["Other leave entries",String(leaveCounts.other)]
  ];
  if((specialEvents||[]).length){
    const specialRows=[];
    for(const event of specialEvents){
      const signups=event.staffing_special_event_signups||[];
      specialRows.push(["EVENT",event.event_name]);
      specialRows.push(["Date / Location",event.event_date+" · "+event.location]);
      specialRows.push(["Time",String(event.start_time||"").slice(0,5)+"–"+String(event.end_time||"").slice(0,5)]);
      specialRows.push(["Personnel",signups.length+" assigned / "+event.personnel_needed+" needed"]);
      specialRows.push(["Event Personnel",signups.map(x=>[x.personnel?.first_name,x.personnel?.last_name].filter(Boolean).join(" ")+(x.signup_type==="admin_added"?" (admin assigned)":"")).join(", ")||"None assigned"]);
      if(event.details)specialRows.push(["Details",event.details]);
    }
    sections.push({title:"SPECIAL EVENTS PERSONNEL • NOT INCLUDED IN SHIFT STAFFING TOTALS",rows:specialRows});
  }
  sections.unshift({title:"SHIFT STAFFING SUMMARY • "+date,rows:summaryRows});
  if(!rows?.length)sections.unshift({title:"SHIFT STAFFING • "+date,rows:[["Result","No daily staffing record was recorded for this shift."]]});
  return makeTablePdf("DAILY STAFFING REPORT",sections);
}

async function makeChecksPdf(date, rows, apparatusRows=[], personnelRows=[], itemRows=[]) {
  const itemById=new Map((itemRows||[]).map(x=>[String(x.item_id),x]));
  const unique=new Map();
  for(const row of rows||[]){
    const key=[row.apparatus_id,row.check_date,row.check_time,JSON.stringify(row.checklist||{}),String(row.notes||"")].join("|");
    if(!unique.has(key))unique.set(key,row);
  }
  const checks=[...unique.values()];
  const sections=checks.map((r,index)=>{
    const app=(apparatusRows||[]).find(x=>Number(x.apparatus_id)===Number(r.apparatus_id));
    const person=(personnelRows||[]).find(x=>String(x.auth_user_id)===String(r.performed_by));
    const raw=r.checklist||{};
    const entries=Array.isArray(raw)?raw:Object.entries(raw).filter(([key])=>/^\d+$/.test(key)).map(([item_id,status])=>({item_id,status,notes:raw[item_id+"_notes"]||raw[item_id+"__notes"]||""}));
    const details=entries.map(entry=>{
      const item=itemById.get(String(entry.item_id||entry.id||""))||{};
      const status=String(entry.status||entry.value||"").toLowerCase();
      return {...entry,item_text:entry.item_text||entry.label||item.item_text||"Checklist item",category:entry.category||item.category||"",status,notes:entry.notes||raw[String(entry.item_id||entry.id||"")+"_notes"]||""};
    });
    const attention=details.filter(x=>(x.status.includes("attention")||x.status.includes("issue"))&&!x.status.includes("resolved")&&!x.status.includes("fixed"));
    const resolved=details.filter(x=>x.status.includes("resolved")||x.status.includes("fixed"));
    const result=attention.length?"Items need attention":resolved.length?"Issues found and resolved":"All items checked OK";
    const issueLines=list=>list.map(x=>[x.category,x.item_text].filter(Boolean).join(" — ")+(x.notes?" · Notes: "+x.notes:"")).join("; ");
    const rowsOut=[["Apparatus",app?.unit_number||r.apparatus_name||"Apparatus"],["Performed By",person?[person.first_name,person.last_name].filter(Boolean).join(" "):r.inspector_name||"Name not recorded"],["Check Date",r.check_date||date],["Check Time",String(r.check_time||"").slice(0,5)],["Result",result]];
    if(attention.length)rowsOut.push(["Items needing attention",issueLines(attention)]);
    if(resolved.length)rowsOut.push(["Issues found and resolved",issueLines(resolved)]);
    if(!attention.length&&!resolved.length&&r.problem_count>0)rowsOut.push(["Details","Flagged checklist items were recorded, but their descriptions could not be resolved."]);
    if(r.notes)rowsOut.push(["Additional Notes",r.notes]);
    return {title:(app?.unit_number||r.apparatus_name||"APPARATUS CHECK")+" • "+(r.check_date||date),rows:rowsOut,newPage:index>0};
  });
  if(!checks.length)sections.push({title:"APPARATUS CHECKS • "+date,rows:[["Result","No apparatus checks were recorded for this shift."]]});
  return makeTablePdf("APPARATUS CHECKS REPORT",sections);
}

async function makeTrainingPdf(records) {
  const sections=(records||[]).map(r=>{
    const attendees=(r.training_attendees||[]).map(a=>{
      const name=a.personnel_name||[a.personnel?.first_name,a.personnel?.last_name].filter(Boolean).join(" ")||"Personnel";
      return name+(a.shift_at_training?" · "+a.shift_at_training+" Shift":"")+" ("+Number(a.hours||0).toFixed(2)+" hrs)";
    }).join(", ");
    const clockMinutes=value=>{const match=String(value||"").match(/^(\d{1,2}):(\d{2})/);return match?Number(match[1])*60+Number(match[2]):NaN;};
    const start=clockMinutes(r.start_time),end=clockMinutes(r.end_time);
    const hours=Number.isFinite(start)&&Number.isFinite(end)?Math.max(0,(end-start)/60):0;
    return {
      title:(r.shift?r.shift+" SHIFT":"TRAINING EVENT")+" • "+fmtDate(r.training_date),
      rows:[
        ["Type",r.category||""],["Report",r.record_type==="daily"?"Scheduled Daily Training":"Additional Training Event"],
        ["Subject",r.subject],["Lesson / Course",r.lesson||""],
        ["Time",String(r.start_time||"").slice(0,5)+" – "+String(r.end_time||"").slice(0,5)],["HOURS",hours.toFixed(2)],
        ["Location",r.location||""],["Instructor",r.instructor||""],
        ["Training Details",r.description||""],["Additional Notes",r.notes||""],
        ["Personnel Attending",attendees],["Officer Sign-off",r.signed_by_name||""],
        ["Signed At",fmtDateTime(r.signed_at)]
      ]
    };
  });
  return makeTablePdf("DAILY TRAINING REPORTS",sections.length?sections:[{title:"TRAINING",rows:[["Status","No completed training reports were submitted for this shift."]]}]);
}

async function makeStandaloneReportPdf(incident, report) {
  const synthetic={...incident, reports:[report]};
  return makeIncidentPdf(synthetic);
}

async function makeHydrantPdf(date, inspections, flowTests, peopleByAuth) {
  const rows = [];
  for (const x of inspections || []) {
    rows.push(["Hydrant inspection", x.hydrant_id || "Not recorded"]);
    rows.push(["Inspected at", x.inspected_at || fmtDateTime(x.created_at)]);
    rows.push(["Inspector", x.inspector || peopleByAuth.get(String(x.created_by)) || "Not recorded"]);
    rows.push(["Record time", fmtDateTime(x.created_at)]);
    rows.push(["", ""]);
  }
  for (const x of flowTests || []) {
    rows.push(["Flow test hydrant (T)", x.test_hydrant_id || x.hydrant_id || "Not recorded"]);
    rows.push(["Paired flow hydrant (F)", x.flow_hydrant_id || "Not recorded"]);
    rows.push(["Tested at", x.tested_at || fmtDateTime(x.created_at)]);
    rows.push(["Tester", x.tester || peopleByAuth.get(String(x.created_by)) || "Not recorded"]);
    rows.push(["Flow", (x.rate_gpm || x.calculated_flow_gpm) ? (x.rate_gpm || x.calculated_flow_gpm) + " GPM" : "Not recorded"]);
    rows.push(["Static / residual pressure", [x.static_pressure ? "Static " + x.static_pressure : "", x.residual_pressure ? "Residual " + x.residual_pressure : ""].filter(Boolean).join(" / ") || "Not recorded"]);
    rows.push(["", ""]);
  }
  if (!rows.length) rows.push(["Result", "No hydrant inspections or flow tests were recorded for this shift."]);
  return makeTablePdf("DAILY HYDRANT ACTIVITY REPORT", [{title:"HYDRANT INSPECTIONS AND FLOW TESTS • " + date, rows}]);
}

async function sendReportPdf(to, title, shiftStart, shiftEnd, body, pdf, filename) {
  await sendDepartmentMail({
    to,
    subject:"Jasper Fire Department - " + title + " - " + shiftStart + " to " + shiftEnd,
    text:body,
    attachments:[{content:Buffer.from(pdf).toString("base64"),filename}]
  });
}

async function sendEmail(attachments,shiftStart,shiftEnd,incidentCount,reportCount,activitySummary,trainingCount=0) {
  await sendDepartmentMail({
    to:"firechief@jaspercity.com",
    subject:"Jasper Fire Department - Daily Shift Reports - "+shiftStart+" to "+shiftEnd,
    text:"Daily shift package for the previous shift, "+shiftStart+" 7:00 AM through "+shiftEnd+" 7:00 AM Central.\\n\\n"+activitySummary+"\\n\\nIncidents: "+incidentCount+"\\nSubmitted reports: "+reportCount+(reportCount===0?"\\nNo incident or standalone reports were submitted for this shift.":"")+"\\nTraining reports: "+trainingCount+"\\nAttachments: "+attachments.length,
    attachments
  });
}

async function handleDepartmentEmail(req,res) {
  try {
    if(!SUPABASE_SERVICE_KEY||!process.env.BREVO_API_KEY||!process.env.BREVO_FROM_EMAIL)throw new Error("Email service is not configured.");
    const token=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
    if(!token)return res.status(401).json({error:"Sign in required."});
    const auth=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:"sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz",Authorization:"Bearer "+token}});
    if(!auth.ok)return res.status(401).json({error:"Invalid session."});
    const user=await auth.json();
    const profiles=await supa("users?select=app_role,active&user_id=eq."+encodeURIComponent(user.id));
    const profile=profiles?.[0];
    if(!profile?.active||!["admin","officer"].includes(profile.app_role))return res.status(403).json({error:"Administrator or officer access required."});
    const {audience,shift,subject,message}=req.body||{};
    if(!["shift","part_time","admins","officers","everyone"].includes(audience)||!String(subject||"").trim()||!String(message||"").trim())return res.status(400).json({error:"Choose recipients and enter a subject and message."});
    let recipients=[];
    if(audience==="shift"){
      if(!["A","B","C"].includes(shift))return res.status(400).json({error:"Select a valid shift."});
      recipients=await supa("personnel?select=email&active=eq.true&shift=eq."+shift+"&email=not.is.null");
    }else if(audience==="part_time"){
      recipients=await supa("personnel?select=email&active=eq.true&shift=ilike.Part%20Time&email=not.is.null");
    }else if(audience==="admins"){
      recipients=await supa("users?select=email&active=eq.true&app_role=eq.admin&email=not.is.null");
    }else if(audience==="officers"){
      recipients=await supa("users?select=email&active=eq.true&app_role=in.(officer,admin)&email=not.is.null");
    }else{
      const [personnelRecipients,userRecipients]=await Promise.all([
        supa("personnel?select=email&active=eq.true&email=not.is.null"),
        supa("users?select=email&active=eq.true&email=not.is.null")
      ]);
      recipients=[...(personnelRecipients||[]),...(userRecipients||[])];
    }
    const senderEmail=String(user.email||"").trim().toLowerCase();
    const emails=[...new Set([...(recipients||[]).map(x=>String(x.email||"").trim().toLowerCase()),senderEmail].filter(x=>/^[^\s@]+@[^\s@]+\\.[^\s@]+$/.test(x)))];
    if(!emails.length)return res.status(400).json({error:"No active recipients with valid email addresses were found."});
    await sendDepartmentMail({
      to:emails[0],bcc:emails.slice(1),
      subject:"Jasper Fire Department: "+String(subject).trim().slice(0,180),
      text:String(message).trim().slice(0,20000)
    });
    return res.status(200).json({ok:true,recipient_count:emails.length,sender_copy_included:true});
  }catch(e){return res.status(500).json({error:e.message||"Email failed."})}
}
async function handleStaffingEmail(req,res){
  try{
    if(!SUPABASE_SERVICE_KEY||!process.env.BREVO_API_KEY||!process.env.BREVO_FROM_EMAIL)throw new Error("Email service is not configured.");
    const token=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
    if(!token)return res.status(401).json({error:"Sign in required."});
    const auth=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:"sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz",Authorization:"Bearer "+token}});
    if(!auth.ok)return res.status(401).json({error:"Invalid session."});
    const user=await auth.json();
    const profiles=await supa("users?select=app_role,active&user_id=eq."+encodeURIComponent(user.id));
    const profile=profiles?.[0];
    if(!profile?.active||!["admin","officer"].includes(profile.app_role))return res.status(403).json({error:"Administrator or officer access required."});
    const {date,subject,message}=req.body||{};
    if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(String(date||""))||!String(subject||"").trim()||!String(message||"").trim())return res.status(400).json({error:"Select a valid date and enter a subject and message."});
    const today=chicagoDate();
    const allowed=new Set();
    for(let offset=-3;offset<=1;offset++){const d=new Date(today+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+offset);allowed.add(d.toISOString().slice(0,10));}
    if(!allowed.has(date))return res.status(403).json({error:"Email is limited to today, the previous three shift dates, or the next shift date."});
    const d=new Date(date+"T12:00:00Z"),anchor=new Date("2027-01-01T12:00:00Z"),delta=Math.round((d-anchor)/86400000),cycle=((delta%3)+3)%3,shift=["C","A","B"][cycle];
    const staffing=await supa("daily_staffing?select=staffing_id&staffing_date=eq."+encodeURIComponent(date)+"&shift=eq."+shift);
    if(!staffing?.length)return res.status(404).json({error:"No staffing roster is saved for this date."});
    const staffingId=staffing[0].staffing_id;
    const assignments=await supa("daily_app_assignments?select=daily_personnel_assignments(personnel_id)&staffing_id=eq."+encodeURIComponent(staffingId));
    const events=await supa("daily_staffing_events?select=personnel_id,replacement_personnel_id&staffing_id=eq."+encodeURIComponent(staffingId));
    const ids=new Set();
    for(const row of assignments||[])for(const p of row.daily_personnel_assignments||[])if(p.personnel_id)ids.add(String(p.personnel_id));
    for(const e of events||[]){if(e.personnel_id)ids.add(String(e.personnel_id));if(e.replacement_personnel_id)ids.add(String(e.replacement_personnel_id));}
    if(!ids.size)return res.status(400).json({error:"No personnel are recorded for this shift."});
    const people=await supa("personnel?select=email&id=in.("+[...ids].map(encodeURIComponent).join(",")+")");
    const senderEmail=String(user.email||"").trim().toLowerCase();
    const emails=[...new Set([...(people||[]).map(p=>String(p.email||"").trim().toLowerCase()),senderEmail].filter(e=>/^[^\s@]+@[^\s@]+\\.[^\s@]+$/.test(e)))];
    if(!emails.length)return res.status(400).json({error:"No valid email addresses found for this shift."});
    await sendDepartmentMail({to:emails[0],bcc:emails.slice(1),subject:"Jasper Fire Department: "+String(subject).trim().slice(0,180),text:String(message).trim().slice(0,20000)});
    return res.status(200).json({ok:true,recipient_count:emails.length,sender_copy_included:true,staffing_date:date,shift});
  }catch(e){return res.status(500).json({error:e.message||"Staffing email failed."})}
}
async function handleTestEmail(req,res) {
  try {
    if(!SUPABASE_SERVICE_KEY||!process.env.BREVO_API_KEY||!process.env.BREVO_FROM_EMAIL)throw new Error("Email service is not configured.");
    const token=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
    if(!token)return res.status(401).json({error:"Sign in required."});
    const auth=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:"sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz",Authorization:"Bearer "+token}});
    if(!auth.ok)return res.status(401).json({error:"Invalid session."});
    const user=await auth.json();
    if(String(user.email||"").toLowerCase()!=="firechief@jaspercity.com")return res.status(403).json({error:"Only the Fire Chief may send this test email."});
    const profiles=await supa("users?select=app_role,active&user_id=eq."+encodeURIComponent(user.id));
    const profile=profiles?.[0];
    if(!profile?.active||profile.app_role!=="admin")return res.status(403).json({error:"Active administrator access required."});
    await sendDepartmentMail({
      to:"firechief@jaspercity.com",
      subject:"JFDRMS Test Email",
      text:"This is a test email from the Jasper Fire Department RMS. The department email service is working. The test is addressed only to the Fire Chief.\\n\\nJasper Fire Department"
    });
    return res.status(200).json({ok:true,recipient:"firechief@jaspercity.com"});
  }catch(e){return res.status(500).json({error:e.message||"Test email failed."})}
}

async function sendSpecialEventReminders(now=new Date()){
 if(!SUPABASE_SERVICE_KEY||!process.env.BREVO_API_KEY||!process.env.BREVO_FROM_EMAIL)return {sent:0,skipped:0};
 const d=new Date(chicagoDate(now)+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+1);const tomorrow=d.toISOString().slice(0,10);
 const events=await supa("staffing_special_events?select=event_id,event_name,event_date,location,personnel_needed,created_by_email,day_before_notified_at,staffing_special_event_signups(signup_id)&event_date=eq."+tomorrow+"&cancelled_at=is.null&day_before_notified_at=is.null");
 let sent=0,skipped=0;
 for(const e of events||[]){
  const count=(e.staffing_special_event_signups||[]).length;
  if(count>=Number(e.personnel_needed)){skipped++;continue}
  try{
   await sendDepartmentMail({to:e.created_by_email,subject:"Jasper Fire Department: Special Event Staffing Update — Tomorrow",
    text:"Your special staffing event is scheduled for tomorrow and is not yet fully staffed.\n\nEvent: "+e.event_name+"\nDate: "+e.event_date+"\nLocation: "+e.location+"\nPersonnel assigned: "+count+" of "+e.personnel_needed+"\nStill needed: "+(Number(e.personnel_needed)-count)+"\n\nPlease review the event in the JFDRMS Staffing Calendar."});
   await supa("staffing_special_events?event_id=eq."+encodeURIComponent(e.event_id),{method:"PATCH",body:JSON.stringify({day_before_notified_at:new Date().toISOString()})});sent++;
  }catch(error){console.error("Special event reminder failed",e.event_id,error)}
 }
 return {sent,skipped,checked:(events||[]).length};
}

async function sendReinspectionReminders(now = new Date()) {
  if (!SUPABASE_SERVICE_KEY || !process.env.BREVO_API_KEY || !process.env.BREVO_FROM_EMAIL) {
    return {inspector_sent:0,property_representative_sent:0,skipped:0,reason:"Email service is not configured."};
  }
  const d=new Date(chicagoDate(now)+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+1);
  const tomorrow=d.toISOString().slice(0,10);
  const [items,people]=await Promise.all([
    supa("inspections?select=inspection_id,inspector_user_id,occupancy_name,address,contact_name,email,reinspection_date,reinspection_time,reinspection_reminder_sent_at,property_representative_reminder_sent_at&reinspection_date=eq."+tomorrow),
    supa("personnel?select=auth_user_id,email,active&active=eq.true&auth_user_id=not.is.null")
  ]);
  const inspectorEmails=new Map((people||[]).map(p=>[String(p.auth_user_id),String(p.email||"").trim()]));
  const validEmail=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value||"").trim());
  let inspectorSent=0,representativeSent=0,skipped=0,failed=0;
  const send=async(email,subject,textContent)=>{
    await sendDepartmentMail({to:email,subject,text:textContent});
  };
  for(const item of items||[]){
    const dateLabel=fmtDate(item.reinspection_date+"T12:00:00Z");
    const clock=String(item.reinspection_time||"").slice(0,5);
    let timeLabel="Time not recorded";
    if(/^\d{2}:\d{2}$/.test(clock)){
      const [h,m]=clock.split(":").map(Number);
      timeLabel=(h%12||12)+":"+String(m).padStart(2,"0")+" "+(h>=12?"PM":"AM");
    }
    const appointment="Reinspection: "+dateLabel+" at "+timeLabel;
    const property="Occupancy: "+(item.occupancy_name||"Not recorded")+"\nAddress: "+(item.address||"Not recorded");
    if(!item.reinspection_reminder_sent_at){
      const inspectorEmail=inspectorEmails.get(String(item.inspector_user_id))||"";
      const internalRecipients=[...new Set(["deputyfirechief@jaspercity.com",inspectorEmail].map(x=>String(x||"").trim().toLowerCase()).filter(validEmail))];
      if(internalRecipients.length){
        try{
          await send(internalRecipients,"Jasper Fire Department: Reinspection Tomorrow",
            "This is a reminder of a scheduled fire reinspection tomorrow.\n\n"+property+"\n"+appointment+"\n\nPlease review the prior inspection report in JFDRMS before the appointment.\n\nJasper Fire Department");
          await supa("inspections?inspection_id=eq."+encodeURIComponent(item.inspection_id),{
            method:"PATCH",body:JSON.stringify({reinspection_reminder_sent_at:new Date().toISOString()})
          });
          inspectorSent++;
        }catch(error){failed++;console.error("Internal reinspection reminder failed",item.inspection_id,error);}
      }else skipped++;
    }
    if(!item.property_representative_reminder_sent_at){
      const email=String(item.email||"").trim();
      if(validEmail(email)){
        try{
          const greeting=item.contact_name?"Hello "+item.contact_name+",\n\n":"";
          await send(email,"Jasper Fire Department: Reinspection Tomorrow",
            greeting+"This is a courtesy reminder that a fire reinspection is scheduled for tomorrow.\n\n"+property+"\n"+appointment+"\n\nIf you have questions about the appointment, please contact the Jasper Fire Department.\n\nJasper Fire Department");
          await supa("inspections?inspection_id=eq."+encodeURIComponent(item.inspection_id),{
            method:"PATCH",body:JSON.stringify({property_representative_reminder_sent_at:new Date().toISOString()})
          });
          representativeSent++;
        }catch(error){failed++;console.error("Property representative reinspection reminder failed",item.inspection_id,error);}
      }else skipped++;
    }
  }
  return {inspector_sent:inspectorSent,property_representative_sent:representativeSent,skipped,failed,checked:(items||[]).length};
}


function parsePackageTimestamp(value){
  let raw=String(value||"").trim();if(!raw)return NaN;
  raw=raw.replace(" ","T");
  if(/[+-]\d{2}$/.test(raw))raw+=":00";
  if(!/(?:Z|[+-]\d{2}:\d{2})$/i.test(raw))raw+="Z";
  return Date.parse(raw);
}
function incidentsForShift(rows,startUtc,endUtc){
  const start=Date.parse(startUtc),end=Date.parse(endUtc);
  return (rows||[]).filter(row=>{const at=parsePackageTimestamp(row.dispatch_time);return Number.isFinite(at)&&at>=start&&at<end;});
}
function completedIncidentReports(incident){
  return (Array.isArray(incident?.reports)?incident.reports:[]).filter(report=>{
    const status=String(report?.status||"").toLowerCase();
    return status==="ready_for_neris"||status==="submitted_to_neris"||(["complete","finished"].includes(status)&&!!(report.finished_at||report.completed_at||report.validation?.ok===true));
  });
}
function completedStandaloneReports(rows){
  return (rows||[]).filter(report=>["ready_for_neris","complete","finished"].includes(String(report?.status||"").toLowerCase()));
}

async function handleManualShiftPackage(req,res,mode="email") {
  try {
    if(!SUPABASE_SERVICE_KEY||!process.env.BREVO_API_KEY||!process.env.BREVO_FROM_EMAIL)throw new Error("Report package service is not configured.");
    const token=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
    if(!token)return res.status(401).json({error:"Sign in required."});
    const auth=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:"sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz",Authorization:"Bearer "+token}});
    if(!auth.ok)return res.status(401).json({error:"Invalid session."});
    const user=await auth.json();
    const profiles=await supa("users?select=app_role,active&user_id=eq."+encodeURIComponent(user.id));
    const profile=profiles?.[0];
    if(!profile?.active||profile.app_role!=="admin")return res.status(403).json({error:"Administrator access required."});
    const body=req.body||{},date=String(body.date||""),shift=String(body.shift||"").toUpperCase();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!["A","B","C"].includes(shift))return res.status(400).json({error:"Choose a valid shift date and A, B, or C shift."});
    const startUtc=zoned7amUtc(date).toISOString(),endUtc=zoned7amUtc(nextDate(date)).toISOString();
    const staffing=await supa("daily_staffing?select=*&staffing_date=eq."+encodeURIComponent(date)+"&shift=eq."+shift);
    const staffingIds=(staffing||[]).map(x=>x.staffing_id).filter(Boolean);
    const staffingFilter=staffingIds.length?"&staffing_id=in.("+staffingIds.join(",")+")":"";
    const [staffAssignments,staffEvents,staffPeople,staffStations,staffApparatus]=staffingIds.length?await Promise.all([
      supa("daily_app_assignments?select=staffing_id,station_id,apparatus_id,daily_personnel_assignments(assignment_role,personnel_id,personnel(first_name,last_name,email))"+staffingFilter),
      supa("daily_staffing_events?select=*"+staffingFilter+"&order=created_at"),
      supa("personnel?select=id,first_name,last_name,shift,email,active"),
      supa("stations?select=station_id,station_name"),
      supa("apparatus?select=apparatus_id,unit_number")
    ]):[[],[],[],[],[]];
    const [specialEventRows,checks,training,incidents,standalone,hydrantInspections,hydrantFlowTests,activityPersonnel,inspections]=await Promise.all([
      supa("staffing_special_events?select=event_id,event_date,event_name,location,start_time,end_time,details,personnel_needed,staffing_special_event_signups(personnel_id,signup_type,personnel(first_name,last_name))&event_date=eq."+encodeURIComponent(date)+"&cancelled_at=is.null&order=start_time"),
      supa("apparatus_checks?select=*&check_date=eq."+encodeURIComponent(date)+"&order=apparatus_id,check_time"),
      supa("training_records?select=*,training_attendees(hours,personnel_name,shift_at_training,personnel(first_name,last_name))&training_date=eq."+encodeURIComponent(date)+"&shift=eq."+shift+"&conducted=eq.true&order=shift"),
      supa("incidents?select=*&or=(dispatch_time.like."+encodeURIComponent(date)+"*,dispatch_time.like."+encodeURIComponent(nextDate(date))+"*)&order=dispatch_time"),
      supa("standalone_reports?select=*&created_at=gte."+encodeURIComponent(startUtc)+"&created_at=lt."+encodeURIComponent(endUtc)+"&order=created_at"),
      supa("hydrant_inspections?select=hydrant_id,inspected_at,inspector,created_by,created_at&created_at=gte."+encodeURIComponent(startUtc)+"&created_at=lt."+encodeURIComponent(endUtc)+"&order=created_at"),
      supa("hydrant_flow_tests?select=hydrant_id,test_hydrant_id,flow_hydrant_id,tested_at,tester,created_by,created_at,static_pressure,residual_pressure,calculated_flow_gpm,rate_gpm&created_at=gte."+encodeURIComponent(startUtc)+"&created_at=lt."+encodeURIComponent(endUtc)+"&order=created_at"),
      supa("personnel?select=id,first_name,last_name,auth_user_id"),
      supa("inspections?select=*&inspection_date=eq."+encodeURIComponent(date)+"&order=inspection_time")
    ]);
    const peopleByAuth=new Map((activityPersonnel||[]).filter(p=>p.auth_user_id).map(p=>[String(p.auth_user_id),[p.first_name,p.last_name].filter(Boolean).join(" ")]));
    const [checkApparatus,checkItems]=await Promise.all([
      supa("apparatus?select=apparatus_id,unit_number"),
      supa("apparatus_check_items?select=item_id,apparatus_id,category,item_text,sort_order&order=apparatus_id,sort_order,item_id")
    ]);
    const packageIncidents=incidentsForShift(incidents,startUtc,endUtc).map(i=>({...i,reports:completedIncidentReports(i)})).filter(i=>i.reports.length);
    const packageStandalone=completedStandaloneReports(standalone);
    const preplans=await supa("preincident_plans?select=id,title,address,property_name,created_at,updated_at,created_by,updated_by");
    const withinShift=value=>!!value&&String(value)>=startUtc&&String(value)<endUtc;
    const preplanActivity=[];
    for(const p of preplans||[]){
      if(withinShift(p.created_at))preplanActivity.push({plan:p,action:"Created",at:p.created_at,person:peopleByAuth.get(String(p.created_by))||""});
      else if(withinShift(p.updated_at)&&String(p.updated_at)>String(p.created_at||""))preplanActivity.push({plan:p,action:"Updated",at:p.updated_at,person:peopleByAuth.get(String(p.updated_by))||""});
    }
    const pdfs=[];
    const addPdf=async(name,bytes)=>pdfs.push({name,bytes});
    await addPdf("01 - Daily Staffing Report.pdf",await makeStaffingPdf(date,staffing||[],staffAssignments||[],staffEvents||[],staffPeople||[],staffStations||[],staffApparatus||[],specialEventRows||[]));
    await addPdf("02 - Apparatus Checks.pdf",await makeChecksPdf(date,checks||[],checkApparatus||[],activityPersonnel||[],checkItems||[]));
    await addPdf("03 - Training Reports.pdf",await makeTrainingPdf(training||[]));
    await addPdf("04 - Hydrant Activity Report.pdf",await makeHydrantPdf(date,hydrantInspections||[],hydrantFlowTests||[],peopleByAuth));
    const inspectionSections=(inspections||[]).map(x=>({title:(x.occupancy_name||"Fire Inspection")+" • "+date,rows:[
      ["Address",x.address],["Inspector",x.inspector_name],["Inspection time",x.inspection_time],["Inspection type",x.inspection_type],["Occupancy type",x.occupancy_type],["Square footage",x.square_footage],["Contact",x.contact_name],["Contact phone",x.contact_phone],["Contact email",x.email],["Status",x.status],
      ["Checklist results",x.results?JSON.stringify(x.results):JSON.stringify(x.checklist||{})],["Acceptance tests",x.acceptance_tests?JSON.stringify(x.acceptance_tests):""],["Remarks",x.remarks||x.notes],["Reinspection date",x.reinspection_date],["Representative signature date",x.representative_signature_date]
    ]}));
    await addPdf("05 - Fire Inspection Reports.pdf",await makeTablePdf("FIRE INSPECTION REPORTS",inspectionSections.length?inspectionSections:[{title:"FIRE INSPECTIONS • "+date,rows:[["Result","No fire inspection reports were recorded for this shift date."]]}]));
    let n=6,reportCount=0;
    for(const incident of packageIncidents){
      await addPdf(String(n++).padStart(2,"0")+" - "+clean(incident.cad||incident.cad_number||"Incident")+" - Incident Report.pdf",await makeIncidentPdf(incident));
      reportCount+=incident.reports.length;
    }
    for(const report of packageStandalone){
      const label=String(report?.report_type||"").startsWith("pcr_")?"PCR":"Fire Report";
      await addPdf(String(n++).padStart(2,"0")+" - Standalone - "+label+".pdf",await makeStandaloneReportPdf({},report));
      reportCount++;
    }
    const activityRows=[
      ["Hydrant inspections",String((hydrantInspections||[]).length)],
      ["Hydrant flow tests",String((hydrantFlowTests||[]).length)],
      ["Preplans created / updated",String(preplanActivity.length)],
      ...preplanActivity.map(x=>[(x.action+" · "+(x.plan.property_name||x.plan.title||"Preplan")),((x.plan.address||"Address not recorded")+" · "+fmtDateTime(x.at)+" · "+(x.person||"Personnel not recorded"))])
    ];
    await addPdf(String(n++).padStart(2,"0")+" - Shift Activity Summary.pdf",await makeTablePdf("SHIFT ACTIVITY SUMMARY",[{title:"PREPLANS AND HYDRANT ACTIVITY • "+date,rows:activityRows}]));
    const merged=await PDFDocument.create();
    for(const item of pdfs){
      const source=await PDFDocument.load(item.bytes);
      const pages=await merged.copyPages(source,source.getPageIndices());
      pages.forEach(page=>merged.addPage(page));
    }
    const combined=await merged.save(),filename="JFD Daily Report Package - "+date+" - "+shift+" Shift.pdf";
    if(mode==="download"){
      res.setHeader("Content-Type","application/pdf");
      res.setHeader("Content-Disposition",'attachment; filename="'+filename.replace(/"/g,"")+'"');
      res.setHeader("Content-Length",String(combined.length));
      return res.status(200).send(Buffer.from(combined));
    }
    const recipient=String(user.email||"").trim().toLowerCase();
    const to=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)?recipient:"firechief@jaspercity.com";
    await sendDepartmentMail({to,subject:"Jasper Fire Department - Daily Report Package - "+date+" - "+shift+" Shift",text:"Attached is the complete daily report package for "+date+" "+shift+" Shift (0700 through 0700 Central).\n\nIncluded PDFs: "+pdfs.length+"\nIncident / standalone reports: "+reportCount+"\nApparatus checks: "+(checks||[]).length+"\nTraining reports: "+(training||[]).length+"\nHydrant inspections: "+(hydrantInspections||[]).length+"\nHydrant flow tests: "+(hydrantFlowTests||[]).length+"\n\nJasper Fire Department RMS",attachments:[{content:Buffer.from(combined).toString("base64"),filename}]});
    return res.status(200).json({ok:true,recipient:to,date,shift,pdf_count:pdfs.length,incident_report_count:reportCount,apparatus_checks:(checks||[]).length,training_reports:(training||[]).length,hydrant_inspections:(hydrantInspections||[]).length,hydrant_flow_tests:(hydrantFlowTests||[]).length});
  }catch(error){console.error("Manual shift report package failed",error);return res.status(500).json({error:error?.message||"Could not generate the shift report package."});}
}

async function proxyStaffingReadToRms(req,res,action) {
  const authorization=String(req.headers.authorization||"");
  if(!/^Bearer\s+\S+/i.test(authorization))return res.status(401).json({error:"Sign in required."});
  const allowed=action==="clerk_staffing"?["view","from","to","date","shift"]:["from","to"];
  const target=new URL("https://jfdrms.vercel.app/api/daily-report-email");
  target.searchParams.set("action",action);
  for(const key of allowed){
    const value=req.query?.[key];
    if(typeof value==="string"&&value)target.searchParams.set(key,value);
  }
  try{
    const upstream=await fetch(target.toString(),{method:"GET",headers:{Authorization:authorization,Accept:"application/json"}});
    const body=await upstream.text();
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Content-Type",upstream.headers.get("content-type")||"application/json");
    return res.status(upstream.status).send(body);
  }catch(error){
    console.error("RMS staffing read proxy failed",action,error);
    return res.status(502).json({error:"The RMS staffing service could not be reached."});
  }
}


function swapDateText(value){if(!value)return "Not recorded";return new Date(String(value).slice(0,10)+"T18:00:00Z").toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"long",day:"numeric",year:"numeric"});}
async function handleShiftSwapApprovalEmail(req,res) {
  try {
    if(!SUPABASE_SERVICE_KEY||!process.env.BREVO_API_KEY||!process.env.BREVO_FROM_EMAIL)throw new Error("Email service is not configured.");
    const token=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
    if(!token)return res.status(401).json({error:"Sign in required."});
    const auth=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:"sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz",Authorization:"Bearer "+token}});
    if(!auth.ok)return res.status(401).json({error:"Invalid session."});
    const user=await auth.json();
    const profiles=await supa("users?select=app_role,active&user_id=eq."+encodeURIComponent(user.id));
    if(!profiles?.[0]?.active||profiles[0].app_role!=="admin")return res.status(403).json({error:"Administrator approval is required."});
    const requestedId=String(req.body?.swap_id||"");
    const bulk=req.body?.action==="bulk_approved_shift_swap_emails";
    if(!bulk&&!/^[0-9a-f-]{36}$/i.test(requestedId))return res.status(400).json({error:"A valid swap ID is required."});
    const swaps=bulk
      ? await supa("shift_swap_requests?select=*&status=eq.approved&approval_email_status=in.(not_sent,failed)&order=approved_at.asc")
      : await supa("shift_swap_requests?select=*&swap_id=eq."+encodeURIComponent(requestedId)+"&status=eq.approved");
    if(!bulk&&!swaps?.length)return res.status(409).json({error:"The shift swap is not approved."});
    const results=[];
    for(const swap of swaps||[]){
      const swapId=String(swap.swap_id);
      if(swap.approval_email_status==="sent"){results.push({swap_id:swapId,status:"already_sent"});continue;}
      const claimed=await supa("shift_swap_requests?swap_id=eq."+encodeURIComponent(swapId)+"&status=eq.approved&approval_email_status=in.(not_sent,failed)",{
        method:"PATCH",body:JSON.stringify({approval_email_status:"sending",approval_email_started_at:new Date().toISOString(),approval_email_error:null})
      });
      if(!claimed?.length){results.push({swap_id:swapId,status:"skipped",reason:"Already processing or previously attempted."});continue;}
      try{
        const ids=[swap.member_one_id,swap.member_two_id].map(Number);
        const people=await supa("personnel?select=id,first_name,last_name&id=in.("+ids.join(",")+")");
        const name=id=>{const p=(people||[]).find(x=>Number(x.id)===Number(id));return p?[p.first_name,p.last_name].filter(Boolean).join(" "):"Unknown member";};
        const approvedAt=swap.approved_at||swap.reviewed_at||new Date().toISOString();
        const subject="Jasper Fire Department — Shift Swap Approved";
        const body=[
          "A shift swap has been approved and added to the JFD staffing calendar.","",
          "Member 1: "+name(swap.member_one_id),
          "Regular date / shift: "+swapDateText(swap.member_one_regular_date)+" / "+swap.member_one_regular_shift,
          "Will cover: "+swapDateText(swap.member_two_regular_date)+" / "+swap.member_two_regular_shift,
          "Hours: "+(Number(swap.member_one_minutes||0)/60).toFixed(2)+" hours ("+(swap.member_one_full_shift?"Full 24-hour shift":String(swap.member_one_start_time||"").slice(0,5)+"–"+String(swap.member_one_end_time||"").slice(0,5))+")","",
          "Member 2: "+name(swap.member_two_id),
          "Regular date / shift: "+swapDateText(swap.member_two_regular_date)+" / "+swap.member_two_regular_shift,
          "Will cover: "+swapDateText(swap.member_one_regular_date)+" / "+swap.member_one_regular_shift,
          "Hours: "+(Number(swap.member_two_minutes||0)/60).toFixed(2)+" hours ("+(swap.member_two_full_shift?"Full 24-hour shift":String(swap.member_two_start_time||"").slice(0,5)+"–"+String(swap.member_two_end_time||"").slice(0,5))+")","",
          "Reason: "+(swap.reason||"Not provided"),
          "Approved: "+new Date(approvedAt).toLocaleString("en-US",{timeZone:"America/Chicago"}),
          "Swap ID: "+swapId
        ].join("\n");
        const response=await sendDepartmentMail({to:"fireclerk@jaspercity.com",subject,text:body});
        await supa("shift_swap_requests?swap_id=eq."+encodeURIComponent(swapId),{method:"PATCH",body:JSON.stringify({approval_email_status:"sent",approval_email_sent_at:new Date().toISOString(),approval_email_error:null})});
        results.push({swap_id:swapId,status:"sent",message_id:response?.messageId||null});
      }catch(error){
        try{await supa("shift_swap_requests?swap_id=eq."+encodeURIComponent(swapId),{method:"PATCH",body:JSON.stringify({approval_email_status:"failed",approval_email_error:String(error.message||error).slice(0,500)})});}catch(updateError){console.error("Could not record shift swap email failure",swapId,updateError);}
        results.push({swap_id:swapId,status:"failed",error:String(error.message||error)});
      }
    }
    return res.status(200).json({ok:results.every(x=>x.status==="sent"||x.status==="already_sent"),total:results.length,sent:results.filter(x=>x.status==="sent").length,failed:results.filter(x=>x.status==="failed").length,results});
  }catch(error){console.error("Shift swap approval email failed",error);return res.status(500).json({error:error.message||"Email notification failed."});}
}

export default async function handler(req,res) {
  let emailRunId=null,runShiftStart=null,runShiftEnd=null;
  if(req.method!=="GET"&&req.method!=="POST") return res.status(405).json({error:"Method not allowed"});
  if(req.method==="GET"&&["clerk_staffing","special_events","shift_calendar_events"].includes(String(req.query?.action||""))&&!SUPABASE_SERVICE_KEY)return proxyStaffingReadToRms(req,res,String(req.query.action));
  if(req.method==="GET"&&req.query?.action==="clerk_staffing")return handleClerkStaffing(req,res);
  if(req.method==="GET"&&req.query?.action==="special_events")return handleSpecialEvents(req,res);
  if(req.method==="GET"&&req.query?.action==="shift_calendar_events")return handleShiftCalendarEvents(req,res);
  if(req.method==="POST"&&req.body?.action==="special_events")return handleSpecialEvents(req,res);
  if(req.method==="POST"&&req.body?.action==="shift_calendar_events")return handleShiftCalendarEvents(req,res);
  if(req.method==="POST"&&req.body?.action==="department_email")return handleDepartmentEmail(req,res);
  if(req.method==="POST"&&req.body?.action==="staffing_email")return handleStaffingEmail(req,res);
  if(req.method==="POST"&&req.body?.action==="test_email")return handleTestEmail(req,res);
  if(req.method==="POST"&&req.body?.action==="manual_shift_package")return handleManualShiftPackage(req,res,"email");
  if(req.method==="POST"&&req.body?.action==="manual_shift_package_download")return handleManualShiftPackage(req,res,"download");
  if(req.method==="POST"&&["shift_swap_approval_email","bulk_approved_shift_swap_emails"].includes(req.body?.action))return handleShiftSwapApprovalEmail(req,res);
  const testMva=req.query?.test==="mva-22608-jfd";
  if(process.env.CRON_SECRET && !testMva && (req.headers.authorization||"")!=="Bearer "+process.env.CRON_SECRET) return res.status(401).json({error:"Unauthorized"});
  if(testMva && (req.query?.cad||"")!=="2026-22608") return res.status(400).json({error:"Invalid test request"});
  try {
    const now=new Date();
    if(!testMva) {
      const utcHour=now.getUTCHours();
      const localHour=chicagoHour(now);
      const chicagoUtcOffset=(utcHour-localHour+24)%24;
      const expectedUtcHour=chicagoUtcOffset===6?15:chicagoUtcOffset===5?14:null;
      if(utcHour!==expectedUtcHour) return res.status(200).json({ok:true,skipped:true,reason:"Outside the scheduled UTC delivery window.",utc_hour:utcHour,chicago_utc_offset_hours:chicagoUtcOffset});
    }
    let reinspectionReminders={sent:0,skipped:0};
    let specialEventReminders={sent:0,skipped:0};
    if(!testMva){
      try {
        reinspectionReminders=await sendReinspectionReminders(now);
      } catch(error) {
        reinspectionReminders={sent:0,skipped:0,failed:1,error:error?.message||"Reinspection reminders failed."};
        console.error("Reinspection reminders failed; continuing with daily report package",error);
      }
      try {
        specialEventReminders=await sendSpecialEventReminders(now);
      } catch(error) {
        specialEventReminders={sent:0,skipped:0,failed:1,error:error?.message||"Special event reminders failed."};
        console.error("Special event reminders failed; continuing with daily report package",error);
      }
    }
    if(!testMva && process.env.RMS_EMAILS_ENABLED!=="true") return res.status(200).json({ok:true,shift_packet_skipped:true,reason:"Automatic RMS shift-package emails are disabled until the department authorizes go-live.",reinspection_reminders:reinspectionReminders,special_event_reminders:specialEventReminders});
    if(!SUPABASE_SERVICE_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel.");
    const shiftEnd=chicagoDate(now);
    const shiftStart=previousDate(shiftEnd);
    runShiftStart=shiftStart;runShiftEnd=shiftEnd;emailRunId=Date.now();
    await supa("daily_report_email_runs?on_conflict=shift_start,shift_end",{
      method:"POST",
      headers:{Prefer:"resolution=merge-duplicates,return=representation"},
      body:JSON.stringify({run_id:emailRunId,shift_start:shiftStart,shift_end:shiftEnd,status:"pending",incident_count:0,report_count:0,attachment_count:0,error_message:null})
    });
    const startUtc=zoned7amUtc(shiftStart).toISOString(),endUtc=zoned7amUtc(shiftEnd).toISOString();
    const staffing=await supa("daily_staffing?select=*&staffing_date=eq."+shiftStart+"&order=shift");
    const staffingIds=(staffing||[]).map(x=>x.staffing_id).filter(Boolean);
    const staffingFilter=staffingIds.length?"&staffing_id=in.("+staffingIds.join(",")+")":"";
    const [staffAssignments,staffEvents,staffPeople,staffStations,staffApparatus]=staffingIds.length?await Promise.all([
      supa("daily_app_assignments?select=staffing_id,station_id,apparatus_id,daily_personnel_assignments(assignment_role,personnel_id,personnel(first_name,last_name,email))"+staffingFilter),
      supa("daily_staffing_events?select=*"+staffingFilter+"&order=created_at"),
      supa("personnel?select=id,first_name,last_name,shift,email,active"),
      supa("stations?select=station_id,station_name"),
      supa("apparatus?select=apparatus_id,unit_number")
    ]):[[],[],[],[],[]];
    const specialEventRows=await supa("staffing_special_events?select=event_id,event_date,event_name,location,start_time,end_time,details,personnel_needed,staffing_special_event_signups(personnel_id,signup_type,personnel(first_name,last_name))&event_date=eq."+shiftStart+"&cancelled_at=is.null&order=start_time");
    const checks=await supa("apparatus_checks?select=*&check_date=eq."+shiftStart+"&order=apparatus_id,check_time");
    const training=await supa("training_records?select=*,training_attendees(hours,personnel_name,shift_at_training,personnel(first_name,last_name))&training_date=eq."+shiftStart+"&conducted=eq.true&order=shift");
    const incidents=await supa("incidents?select=*&or=(dispatch_time.like."+encodeURIComponent(shiftStart)+"*,dispatch_time.like."+encodeURIComponent(nextDate(shiftStart))+"*)&order=dispatch_time");
    const standalone=await supa("standalone_reports?select=*&created_at=gte."+encodeURIComponent(startUtc)+"&created_at=lt."+encodeURIComponent(endUtc)+"&order=created_at");
    const [hydrantInspections,hydrantFlowTests,preplans,activityPersonnel,inspections]=await Promise.all([
      supa("hydrant_inspections?select=hydrant_id,inspected_at,inspector,created_by,created_at&created_at=gte."+encodeURIComponent(startUtc)+"&created_at=lt."+encodeURIComponent(endUtc)+"&order=created_at"),
      supa("hydrant_flow_tests?select=hydrant_id,test_hydrant_id,flow_hydrant_id,tested_at,tester,created_by,created_at,static_pressure,residual_pressure,calculated_flow_gpm,rate_gpm&created_at=gte."+encodeURIComponent(startUtc)+"&created_at=lt."+encodeURIComponent(endUtc)+"&order=created_at"),
      supa("preincident_plans?select=id,title,address,property_name,created_at,updated_at,created_by,updated_by"),
      supa("personnel?select=id,first_name,last_name,auth_user_id"),
      supa("inspections?select=*&inspection_date=eq."+encodeURIComponent(shiftStart)+"&order=inspection_time")
    ]);
    const peopleByAuth=new Map((activityPersonnel||[]).filter(p=>p.auth_user_id).map(p=>[String(p.auth_user_id),[p.first_name,p.last_name].filter(Boolean).join(" ")]));
    const [checkApparatus,checkItems]=await Promise.all([
      supa("apparatus?select=apparatus_id,unit_number"),
      supa("apparatus_check_items?select=item_id,apparatus_id,category,item_text,sort_order&order=apparatus_id,sort_order,item_id")
    ]);
    const packageIncidents=incidentsForShift(incidents,startUtc,endUtc).map(i=>({...i,reports:completedIncidentReports(i)})).filter(i=>i.reports.length);
    const packageStandalone=completedStandaloneReports(standalone);
    const withinShift=value=>!!value&&String(value)>=startUtc&&String(value)<endUtc;
    const preplanActivity=[];
    for(const p of preplans||[]){
      if(withinShift(p.created_at))preplanActivity.push({plan:p,action:"Created",at:p.created_at,person:peopleByAuth.get(String(p.created_by))||""});
      else if(withinShift(p.updated_at)&&String(p.updated_at)>String(p.created_at||""))preplanActivity.push({plan:p,action:"Updated",at:p.updated_at,person:peopleByAuth.get(String(p.updated_by))||""});
    }
    const activityLines=[
      "HYDRANTS INSPECTED",
      ...(hydrantInspections||[]).length?(hydrantInspections||[]).map(x=>"- "+x.hydrant_id+" | "+(x.inspected_at||"")+" | "+(x.inspector||peopleByAuth.get(String(x.created_by))||"Personnel not recorded")+" | "+fmtDateTime(x.created_at)):["- None recorded"],
      "",
      "HYDRANTS FLOW-TESTED",
      ...(hydrantFlowTests||[]).length?(hydrantFlowTests||[]).map(x=>"- "+(x.test_hydrant_id||x.hydrant_id||"Hydrant not recorded")+" | Flow hydrant: "+(x.flow_hydrant_id||"Not recorded")+" | "+(x.tested_at||"")+" | "+(x.tester||peopleByAuth.get(String(x.created_by))||"Personnel not recorded")+" | "+([x.rate_gpm||x.calculated_flow_gpm?((x.rate_gpm||x.calculated_flow_gpm)+" GPM"):"",x.static_pressure?"Static "+x.static_pressure:"",x.residual_pressure?"Residual "+x.residual_pressure:""].filter(Boolean).join(", "))):["- None recorded"],
      "",
      "PREPLANS CREATED / UPDATED",
      ...preplanActivity.length?preplanActivity.map(x=>"- "+(x.plan.property_name||x.plan.title||"Property")+" | "+(x.plan.address||"Address not recorded")+" | "+x.action+" | "+(x.person||"Personnel not recorded")+" | "+fmtDateTime(x.at)):["- None recorded"]
    ];
    const activitySummary=activityLines.join("\\n");
    const attachments=[];
    const staffingPdf=await makeStaffingPdf(shiftStart,staffing||[],staffAssignments||[],staffEvents||[],staffPeople||[],staffStations||[],staffApparatus||[],specialEventRows||[]);
    attachments.push({content:Buffer.from(staffingPdf).toString("base64"),filename:"01 - Daily Staffing Report.pdf"});
    const checksPdf=await makeChecksPdf(shiftStart,checks||[],checkApparatus||[],activityPersonnel||[],checkItems||[]);
    attachments.push({content:Buffer.from(checksPdf).toString("base64"),filename:"02 - Apparatus Checks.pdf"});
    const trainingPdf=await makeTrainingPdf(training||[]);
    const hydrantPdf=await makeHydrantPdf(shiftStart,hydrantInspections||[],hydrantFlowTests||[],peopleByAuth);
    const inspectionSections=(inspections||[]).map(x=>({title:(x.occupancy_name||"Fire Inspection")+" • "+shiftStart,rows:[
      ["Address",x.address],["Inspector",x.inspector_name],["Inspection time",x.inspection_time],["Inspection type",x.inspection_type],["Occupancy type",x.occupancy_type],["Square footage",x.square_footage],["Contact",x.contact_name],["Contact phone",x.contact_phone],["Contact email",x.email],["Status",x.status],
      ["Checklist results",x.results?JSON.stringify(x.results):JSON.stringify(x.checklist||{})],["Acceptance tests",x.acceptance_tests?JSON.stringify(x.acceptance_tests):""],["Remarks",x.remarks||x.notes],["Reinspection date",x.reinspection_date],["Representative signature date",x.representative_signature_date]
    ]}));
    const inspectionPdf=await makeTablePdf("FIRE INSPECTION REPORTS",inspectionSections.length?inspectionSections:[{title:"FIRE INSPECTIONS • "+shiftStart,rows:[["Result","No fire inspection reports were recorded for this shift."]]}]);
    attachments.push({content:Buffer.from(hydrantPdf).toString("base64"),filename:"03 - Hydrant Activity Report.pdf"});
    attachments.push({content:Buffer.from(inspectionPdf).toString("base64"),filename:"04 - Fire Inspection Reports.pdf"});
    let reportCount=0,attachmentNumber=5;
    if((training||[]).length){
      attachments.push({content:Buffer.from(trainingPdf).toString("base64"),filename:"05 - Training Reports.pdf"});
      attachmentNumber=6;
    }
    for(const incident of packageIncidents){
      const pdf=await makeIncidentPdf(incident);
      attachments.push({
        content:Buffer.from(pdf).toString("base64"),
        filename:String(attachmentNumber++).padStart(2,"0")+" - "+clean(incident.cad||incident.cad_number||"Incident")+" - Incident Report.pdf"
      });
      reportCount+=incident.reports.length;
    }
    for(const report of packageStandalone){
      const pdf=await makeStandaloneReportPdf({},report);
      const label=String(report?.report_type||"report").startsWith("pcr_")?"PCR":"Fire Report";
      attachments.push({content:Buffer.from(pdf).toString("base64"),filename:String(attachmentNumber++).padStart(2,"0")+" - Standalone - "+label+".pdf"});
      reportCount++;
    }
    // Deliver each department report to its designated mailbox. Isolate failures so one
    // recipient's mail issue cannot prevent the Fire Chief's complete daily packet.
    const reportEmailResults = {};
    const deliverReport = async (key,to,title,body,pdf,filename) => {
      try {
        await sendReportPdf(to,title,shiftStart,shiftEnd,body,pdf,filename);
        reportEmailResults[key] = {sent:true,recipient:to};
      } catch(error) {
        reportEmailResults[key] = {sent:false,recipient:to,error:error?.message||"Delivery failed"};
        console.error("Department report email failed",key,to,error);
      }
    };
    await Promise.all([
      deliverReport("staffing","fireclerk@jaspercity.com","Daily Staffing Report","Attached is the daily staffing report for " + shiftStart + ".",staffingPdf,"01 - Daily Staffing Report.pdf"),
      deliverReport("apparatus_checks","deputyfirechief@jaspercity.com","Daily Apparatus Checks","Attached is the daily apparatus checks report for " + shiftStart + ".",checksPdf,"02 - Apparatus Checks.pdf"),
      deliverReport("training","jfdtraining@jaspercity.com","Daily Training Report","Attached is the daily training report for " + shiftStart + ". Training records included: " + (training||[]).length + ".",trainingPdf,"03 - Training Reports.pdf"),
      deliverReport("hydrants","jfdtraining@jaspercity.com","Daily Hydrant Report","Attached is the daily hydrant inspection and flow-test report for " + shiftStart + ". Inspections: " + (hydrantInspections||[]).length + "; flow tests: " + (hydrantFlowTests||[]).length + ".",hydrantPdf,"04 - Hydrant Activity Report.pdf")
    ]);
    // Always deliver the daily shift package to the Fire Chief, even when no incident or standalone reports exist.
    await sendEmail(attachments,shiftStart,shiftEnd,packageIncidents.length,reportCount,activitySummary,(training||[]).length);
    const partialDelivery=Object.values(reportEmailResults).some(x=>!x.sent);
    try {
      await supa("daily_report_email_runs?run_id=eq."+emailRunId,{method:"PATCH",body:JSON.stringify({status:partialDelivery?"partial":"sent",sent_at:new Date().toISOString(),incident_count:packageIncidents.length,report_count:reportCount,attachment_count:attachments.length,error_message:partialDelivery?JSON.stringify(reportEmailResults):null})});
    } catch(logError) { console.error("Daily report run-history update failed",logError); }
    return res.status(200).json({ok:true,shift_start:shiftStart,shift_end:shiftEnd,incidents:packageIncidents.length,reports:reportCount,training_reports:(training||[]).length,attachments:attachments.length,recipient:"firechief@jaspercity.com",department_report_emails:reportEmailResults,reinspection_reminders:reinspectionReminders,special_event_reminders:specialEventReminders});
  } catch(e) {
    console.error("Daily report email error",e);
    if(emailRunId!==null)try {
      await supa("daily_report_email_runs?run_id=eq."+emailRunId,{method:"PATCH",body:JSON.stringify({status:"error",error_message:String(e?.message||"Daily report email failed.").slice(0,2000)})});
    } catch(logError) { console.error("Daily report error-history update failed",logError); }
    return res.status(500).json({ok:false,error:e?.message||"Daily report email failed."});
  }
}
