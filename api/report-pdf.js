import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

// Standard Helvetica uses WinAnsi encoding. Normalize incoming report text before
// drawing so clinical notation such as CO₂/O₂ cannot break the entire PDF.
function safePdfText(value) {
  return String(value ?? "").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2080-\u2089]/g, ch => String(ch.codePointAt(0) - 0x2080))
    .replace(/[\u2070\u00B9\u00B2\u00B3\u2074-\u2079]/g, ch => ({"⁰":"0","¹":"1","²":"2","³":"3","⁴":"4","⁵":"5","⁶":"6","⁷":"7","⁸":"8","⁹":"9"}[ch] || ch));
}
function safeDrawText(page, value, options) {
  return page["drawText"](safePdfText(value), options);
}
function signatureValue(patient, witness=false) {
  const keys = witness
    ? ["witnessSignature","witness_signature","witnessSignatureDataUrl","witness_signature_data_url","witnessSignatureImage","witness_signature_image"]
    : ["signature","signatureData","signature_data","signatureDataUrl","signature_data_url","signatureImage","signature_image","patientSignature","patient_signature","patientSignatureDataUrl","patient_signature_data_url","refusalSignature","refusal_signature","refusalSignatureDataUrl","refusal_signature_data_url","signatureUrl","signature_url"];
  for (const key of keys) {
    let value = patient?.[key];
    if (value && typeof value === "object" && !Buffer.isBuffer(value)) {
      value = value.dataUrl || value.dataURL || value.src || value.url || value.base64 || value.data || value.image || value.value || "";
    }
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}
async function embedSignature(pdf, value) {
  if (!value) return null;
  let raw = String(value).trim();
  let bytes;
  const dataUrl = raw.match(/^data:image\\/[^;,]+;base64,([\\s\\S]+)$/i);
  if (dataUrl) bytes = Buffer.from(dataUrl[1].replace(/\\s/g,""), "base64");
  else if (/^[A-Za-z0-9+/=\\s]+$/.test(raw) && raw.replace(/\\s/g,"").length > 100) {
    bytes = Buffer.from(raw.replace(/\\s/g,""), "base64");
  } else return null;
  if (!bytes?.length || bytes.length > 2 * 1024 * 1024) return null;
  try {
    const png = await sharp(bytes, { limitInputPixels: 4000000 }).rotate().png().toBuffer();
    return await pdf.embedPng(png);
  } catch (error) {
    console.warn("Unable to decode saved PCR signature image:", error?.message || error);
    return null;
  }
}
import { JFD_LOGO_JPG } from "./jfd-logo-data.js";
import sharp from "sharp";


async function embedJfdLogoSafely(pdf){
  const raw=String(JFD_LOGO_JPG||"");
  const encoded=(raw.includes(",")?raw.slice(raw.indexOf(",")+1):raw).replace(/[\s\u200B]+/g,"");
  const bytes=Buffer.from(encoded,"base64");
  if(bytes.length<8)throw new Error("JFD logo image data is empty or incomplete");
  // Try the original image, then repair a missing JPEG end marker before using
  // the optional image converter. Never silently omit the department logo.
  try{return await pdf.embedJpg(bytes);}catch(jpgError){
    try{return await pdf.embedJpg(Buffer.concat([bytes,Buffer.from([0xff,0xd9])]));}catch(repairedJpgError){
      try{
        const png=await sharp(bytes).rotate().png().toBuffer();
        return await pdf.embedPng(png);
      }catch(pngError){
        console.error("JFD logo could not be embedded:",jpgError?.message||jpgError,repairedJpgError?.message||repairedJpgError,pngError?.message||pngError);
        throw new Error("JFD department logo could not be embedded in the PDF.");
      }
    }
  }
}
const SUPABASE_URL="https://audgtwcctdoiptuekqvn.supabase.co";
const SUPABASE_KEY="sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz";
async function requireAdmin(req){
 const auth=req.headers.authorization||"";if(!auth.startsWith("Bearer "))throw new Error("Authentication required.");
 const authCtl=new AbortController();const authTimer=setTimeout(()=>authCtl.abort(),10000);let ur;try{ur=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:SUPABASE_KEY,Authorization:auth},signal:authCtl.signal})}finally{clearTimeout(authTimer)}if(!ur.ok)throw new Error("Invalid or expired session.");
 const u=await ur.json();const permCtl=new AbortController();const permTimer=setTimeout(()=>permCtl.abort(),10000);let pr;try{pr=await fetch(SUPABASE_URL+"/rest/v1/users?select=app_role,active&user_id=eq."+encodeURIComponent(u.id),{headers:{apikey:SUPABASE_KEY,Authorization:auth},signal:permCtl.signal})}finally{clearTimeout(permTimer)}if(!pr.ok)throw new Error("Unable to verify RMS permissions.");
 const rows=await pr.json();if(rows?.[0]?.active!==true||rows?.[0]?.app_role!=="admin")throw new Error("Administrator access required for PDF reports.");return u;
}
async function fetchIncidentForPdf(cad,auth){
 const safeCad=String(cad||"").trim();
 if(!safeCad)throw new Error("Incident CAD number is required.");
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);
 let response;
 try{
  response=await fetch(SUPABASE_URL+"/rest/v1/incidents?select=*&cad=eq."+encodeURIComponent(safeCad),{
   headers:{apikey:SUPABASE_KEY,Authorization:auth},
   signal:ctl.signal
  });
 }finally{clearTimeout(timer)}
 if(!response.ok)throw new Error("Unable to retrieve the saved incident reports.");
 const rows=await response.json(),incident=rows?.[0];
 if(!incident)throw new Error("Incident report not found or access denied.");
 return incident;
}
async function requirePdfAccess(req,body){
  const auth=req.headers.authorization||"";
  const action=String(body?.action||"");
  const clerkActions=["download_incident","email_incident","download_all","email_all"];
  if(clerkActions.includes(action)){
    if(!auth.startsWith("Bearer "))throw new Error("Authentication required.");
    const userCtl=new AbortController(),userTimer=setTimeout(()=>userCtl.abort(),10000);
    let ur;
    try{ur=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:SUPABASE_KEY,Authorization:auth},signal:userCtl.signal})}
    finally{clearTimeout(userTimer)}
    if(!ur.ok)throw new Error("Invalid or expired session.");
    const user=await ur.json();
    const roleCtl=new AbortController(),roleTimer=setTimeout(()=>roleCtl.abort(),10000);
    let pr;
    try{pr=await fetch(SUPABASE_URL+"/rest/v1/users?select=app_role,active&user_id=eq."+encodeURIComponent(user.id),{headers:{apikey:SUPABASE_KEY,Authorization:auth},signal:roleCtl.signal})}
    finally{clearTimeout(roleTimer)}
    if(!pr.ok)throw new Error("Unable to verify RMS permissions.");
    const profile=(await pr.json())?.[0];
    if(profile?.active!==true)throw new Error("This RMS account is inactive.");
    if(profile.app_role==="admin"){
      const cad=String(body?.cad||body?.incident?.cad||"").trim();
      const incident=await fetchIncidentForPdf(cad,auth);
      return {user,incident,reports:Array.isArray(incident.reports)?incident.reports.filter(r=>r&&r.report_type):[]};
    }
    if(profile.app_role!=="clerk"){
      if(action==="email_all"&&(body?.incident?.incident_id||body?.cad||body?.incident?.cad)){
        // Preserve the existing on-duty officer self-report email permission below.
      }else throw new Error("Administrator or Clerk access required.");
    }
    if(profile.app_role==="clerk"){
    if(body.archiveType)throw new Error("Clerk access is limited to incident report PDFs.");
    const cad=String(body?.cad||body?.incident?.cad||"").trim();
    if(!cad)throw new Error("Incident CAD number is required.");
    const safeCtl=new AbortController(),safeTimer=setTimeout(()=>safeCtl.abort(),15000);
    let safeResponse;
    try{safeResponse=await fetch(SUPABASE_URL+"/rest/v1/rpc/clerk_search_incident_reports",{method:"POST",headers:{apikey:SUPABASE_KEY,Authorization:auth,"Content-Type":"application/json"},body:"{}",signal:safeCtl.signal})}
    finally{clearTimeout(safeTimer)}
    if(!safeResponse.ok)throw new Error("Unable to verify the incident report.");
    const rows=await safeResponse.json(),incident=(rows||[]).find(x=>String(x.cad)===cad);
    if(!incident)throw new Error("Incident report not found or access denied.");
    const requested=new Set((Array.isArray(body.reports)?body.reports:[]).map(x=>String(x?.report_id||"")).filter(Boolean));
    const trusted=(incident.reports||[]).filter(x=>requested.size===0||requested.has(String(x?.report_id||""))).filter(x=>!String(x?.report_type||"").startsWith("pcr_")&&!x?.data?.isPatientCareReport&&x?.status!=="draft");
    if(!trusted.length)throw new Error("No authorized incident reports were selected.");
    return {user,incident,reports:trusted};
    }
  }
  if(action==="email_all"){
    if(!auth.startsWith("Bearer "))throw new Error("Authentication required.");
    const userCtl=new AbortController(),userTimer=setTimeout(()=>userCtl.abort(),8000);
    let ur;
    try{ur=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:SUPABASE_KEY,Authorization:auth},signal:userCtl.signal})}
    finally{clearTimeout(userTimer)}
    if(!ur.ok)throw new Error("Invalid or expired session.");
    const user=await ur.json();
    const cad=String(body?.cad||body?.incident?.cad||"").trim();
    const incident=await fetchIncidentForPdf(cad,auth);
    const url=SUPABASE_URL+"/rest/v1/incident_details?select=status,report_by&incident_id=eq."+encodeURIComponent(incident.incident_id);
    const qCtl=new AbortController(),qTimer=setTimeout(()=>qCtl.abort(),8000);
    let q;
    try{q=await fetch(url,{headers:{apikey:SUPABASE_KEY,Authorization:auth},signal:qCtl.signal})}
    finally{clearTimeout(qTimer)}
    if(!q.ok)throw new Error("Unable to verify incident completion.");
    const rows=await q.json(),d=rows?.[0];
    if(String(d?.status||"")!=="awaiting_neris"||String(d?.report_by||"")!==String(user.id)){
      throw new Error("This completed incident package is not authorized for the current user.");
    }
    return {user,incident,reports:Array.isArray(incident.reports)?incident.reports.filter(r=>r&&r.report_type):[]};
  }
  return {user:await requireAdmin(req)};
}

const t=v=>String(v??"").replace(/\s+/g," ").trim();
const val=v=>t(v)||"—";
const JFD_TIME_ZONE="America/Chicago";
const centralWallIso=v=>{const s=String(v??"").trim();if(!s)return "";if(/^\\d{4}-\\d{2}-\\d{2}$/.test(s))return s;const m=s.match(/^(\\d{4}-\\d{2}-\\d{2})T(\\d{2}):(\\d{2})(?::(\\d{2}))?$/);if(!m)return "";const target=Date.UTC(Number(m[1].slice(0,4)),Number(m[1].slice(5,7))-1,Number(m[1].slice(8,10)),Number(m[2]),Number(m[3]),Number(m[4]||0));const parts=d=>{const x=new Intl.DateTimeFormat("en-US",{timeZone:JFD_TIME_ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(new Date(d));const o={};x.forEach(p=>{if(p.type!=="literal")o[p.type]=p.value});return o};let guess=target;for(let i=0;i<3;i++){const p=parts(guess),shown=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);guess+=target-shown}return new Date(guess).toISOString()};
const centralDateParts=v=>{if(!v)return null;const s=String(v).trim();const wall=s.match(/^(\\d{4}-\\d{2}-\\d{2})(?:T\\d{2}:\\d{2}(?::\\d{2})?)?$/);if(wall){const p=wall[1].split("-");return {year:p[0],month:p[1],day:p[2]}}const d=new Date(s);if(Number.isNaN(d.getTime()))return null;const parts=new Intl.DateTimeFormat("en-US",{timeZone:JFD_TIME_ZONE,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d),o={};parts.forEach(p=>{if(p.type!=="literal")o[p.type]=p.value});return o};
const centralTimeParts=v=>{if(!v)return null;const s=String(v).trim();const wall=s.match(/^\\d{4}-\\d{2}-\\d{2}T(\\d{2}):(\\d{2})(?::(\\d{2}))?$/);if(wall)return {hour:wall[1],minute:wall[2]};const d=new Date(s);if(Number.isNaN(d.getTime()))return null;const parts=new Intl.DateTimeFormat("en-US",{timeZone:JFD_TIME_ZONE,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d),o={};parts.forEach(p=>{if(p.type!=="literal")o[p.type]=p.value});return o};
const date=v=>{const p=centralDateParts(v);return p?p.month+"/"+p.day+"/"+p.year:String(v??"")};
const time=v=>{const p=centralTimeParts(v);return p?p.hour+":"+p.minute:String(v??"")};

function mvaReportData(incident={},reports=[]){
 const report=(reports||[]).find(r=>String(r?.report_type||"").startsWith("fire_"));
 const d=report?.data||{};
 const call=String(d.rCallType||d.rCall||incident.call_type||incident.type||"").trim().toUpperCase();
 const primary=String(d.rPrimaryIncidentType||d.rIncidentType||"").toUpperCase();
 return {d,report,isMva:/\\bMVA\\b|MOTOR[_ ]VEHICLE|COLLISION|CRASH/.test(call+" "+primary)};
}
async function makeMvaPdf(incident={},reports=[]){
 const {d,report}=mvaReportData(incident,reports);
 const pdf=await PDFDocument.create();
 const reg=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const W=612,H=792,m=40,usable=W-2*m,bottom=50,F={reg,bold};
 const NAVY=rgb(.08,.14,.22),RED=rgb(.62,.04,.04),SLATE=rgb(.34,.39,.45),LIGHT=rgb(.94,.96,.98),MID=rgb(.78,.82,.87),WHITE=rgb(1,1,1);
 const logo=await embedJfdLogoSafely(pdf);
 const logoDims=logo?logo.scaleToFit(64,48):{width:0,height:0};
 let page,y,pageNo=0,currentTitle=d?.rUnifiedIncidentReport?"INCIDENT REPORT":"MOTOR VEHICLE ACCIDENT REPORT";
 const clean=v=>String(v??"").replace(/\\s+/g," ").trim();
 const has=v=>v!==undefined&&v!==null&&clean(v)!==""&&clean(v)!=="—";
 const first=(...v)=>v.find(has);
 const pretty=v=>{
   if(!has(v))return "—";
   if(typeof v==="boolean")return v?"Yes":"No";
   if(Array.isArray(v))return v.length?v.map(pretty).filter(x=>x!=="—").join(", ")||"—":"—";
   if(typeof v==="object")return Object.entries(v).filter(([,x])=>has(x)).map(([k,x])=>k.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").replace(/\\b\\w/g,c=>c.toUpperCase())+": "+pretty(x)).join(" • ")||"—";
   return clean(v).replace(/\\|\\|/g," / ").replace(/_/g," ");
 };
 const dateText=v=>{if(!has(v))return "—";const s=clean(v),m=s.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);return m?m[2]+"/"+m[3]+"/"+m[1]:s};
 const timeText=v=>{if(!has(v))return "—";const s=clean(v),m=s.match(/T(\\d{2}):(\\d{2})/);return m?m[1]+":"+m[2]:s};
 const wrap=(v,font,size,max)=>{const words=String(v??"").split(/\\s+/).filter(Boolean),out=[];let line="";for(const w of words){const n=line?line+" "+w:w;if(line&&font.widthOfTextAtSize(n,size)>max){out.push(line);line=w}else line=n}if(line)out.push(line);return out.length?out:["—"]};
 const footer=()=>{page.drawLine({start:{x:m,y:35},end:{x:W-m,y:35},thickness:.6,color:MID});safeDrawText(page,"JFD RMS • Jasper Fire Department",{x:m,y:23,font:reg,size:7,color:SLATE});safeDrawText(page,"Page "+pageNo,{x:W-m-42,y:23,font:reg,size:7,color:SLATE});};
 const newPage=()=>{page=pdf.addPage([W,H]);pageNo++;page.drawRectangle({x:0,y:H-70,width:W,height:70,color:WHITE});if(logo)page.drawImage(logo,{x:m,y:H-60+(48-logoDims.height)/2,width:logoDims.width,height:logoDims.height});safeDrawText(page,"JASPER FIRE DEPARTMENT",{x:m+78,y:H-27,font:bold,size:15,color:NAVY});safeDrawText(page,"10 18th Street East · Jasper, Alabama 35501 · 205-221-8509",{x:m+78,y:H-41,font:reg,size:7.5,color:SLATE});safeDrawText(page,currentTitle,{x:m+78,y:H-56,font:bold,size:10,color:RED});page.drawLine({start:{x:m,y:H-70},end:{x:W-m,y:H-70},thickness:1,color:MID});y=H-92;};
 const ensure=n=>{if(y-n<bottom){footer();newPage();}};
 const section=title=>{ensure(32);page.drawRectangle({x:m,y:y-20,width:usable,height:22,color:LIGHT,borderWidth:.5,borderColor:MID});safeDrawText(page,title.toUpperCase(),{x:m+9,y:y-14,font:bold,size:8.5,color:NAVY});y-=30;};
 const field=(label,value)=>{const lines=wrap(pretty(value),reg,8.2,usable-166),h=Math.max(20,lines.length*11+7);ensure(h+2);safeDrawText(page,label,{x:m+7,y:y-12,font:bold,size:7.4,color:SLATE});lines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+160,y:y-12-i*11,font:reg,size:8.2,color:NAVY}));page.drawLine({start:{x:m,y:y-h},end:{x:m+usable,y:y-h},thickness:.35,color:MID});y-=h;};
 const two=(a,b)=>{const gap=12,col=(usable-gap)/2,lw=102;const draw=(x,z)=>{const ls=wrap(pretty(z[1]),reg,8,col-lw-12),h=Math.max(21,ls.length*10.5+7);return{x,ls,h,label:z[0]}};const A=draw(m,a),B=draw(m+col+gap,b),h=Math.max(A.h,B.h);ensure(h+2);for(const q of [A,B]){page.drawRectangle({x:q.x,y:y-h,width:col,height:h,borderWidth:.35,borderColor:MID});safeDrawText(page,q.label,{x:q.x+7,y:y-12,font:bold,size:7.1,color:SLATE});q.ls.forEach((ln,i)=>safeDrawText(page,ln,{x:q.x+lw,y:y-12-i*10.5,font:reg,size:8,color:NAVY}));}y-=h+4;};
 const units=[];const seen=new Map();
 for(const r of reports||[]){for(const u of (Array.isArray(r?.data?.responding_apparatus)?r.data.responding_apparatus:[])){const key=String(u?.apparatus_id??u?.unit_number??"");if(!key)continue;if(!seen.has(key))seen.set(key,{...u,crew:Array.isArray(u.crew)?u.crew.slice():[]});else{const p=seen.get(key);p.times={...(p.times||{}),...(u.times||{})};if((!p.crew||!p.crew.length)&&Array.isArray(u.crew))p.crew=u.crew.slice();} }} units.push(...seen.values());
 const responseTable=()=>{section("Response / Apparatus");if(!units.length){field("Responding Apparatus","None recorded");return;}const cols=[76,68,104,112,112,88],xs=[m,m+76,m+144,m+248,m+360,m+472],labs=["Unit","Station","Crew","Dispatch","Response","Disposition"];ensure(35);page.drawRectangle({x:m,y:y-23,width:usable,height:23,color:NAVY});labs.forEach((s,i)=>safeDrawText(page,s,{x:xs[i]+5,y:y-15,font:bold,size:6.8,color:WHITE}));y-=23;for(const u of units){const z=u.times||{},crew=Array.isArray(u.crew)?u.crew.map(x=>typeof x==="object"?(x.name||x.full_name||x.role||"") : x).filter(Boolean).join(", "):u.crew;const vals=[u.unit_number||u.unit,u.station,crew,timeText(z.dispatch),[z.enroute&&("En route "+timeText(z.enroute)),z.on_scene&&("On scene "+timeText(z.on_scene))].filter(Boolean).join(" • "),[z.cancelled&&("Cancelled "+timeText(z.cancelled)),(z.in_service||z.clear)&&("In service "+timeText(z.in_service||z.clear))].filter(Boolean).join(" • ")];const ls=vals.map((v,i)=>wrap(pretty(v),reg,7,cols[i]-10)),rows=Math.max(...ls.map(x=>x.length)),rh=Math.max(20,rows*9+8);ensure(rh+2);page.drawRectangle({x:m,y:y-rh,width:usable,height:rh,borderWidth:.35,borderColor:MID});ls.forEach((arr,i)=>arr.forEach((ln,j)=>safeDrawText(page,ln,{x:xs[i]+5,y:y-12-j*9,font:reg,size:7,color:NAVY})));y-=rh;}};
 newPage();
 section("Incident Information");
 two(["CAD / Incident Number",first(d.rCad,incident.cad)],["Incident Date",dateText(first(d.rDate,incident.incident_date,incident.dispatch_time))]);
 two(["Primary Incident Type",first(d.rPrimaryIncidentType,d.rIncidentType,incident.type)],["Call Type",first(d.rCallType,d.rCall,incident.call_type,incident.type)]);
 field("Location",first(d.rLocation,incident.location));
 two(["Location Type",d.rLocationType],["Shift",first(d.rShift,incident.shift)]);
 field("Completed By",first(d.rCompletedBy,report?.completed_by,report?.completed_by_name,d.report_completed_by,d.completedBy));
 const narrative=first(d.rNarrative,incident.narrative);
 if(has(narrative)){section("Narrative");field("Narrative",narrative);}
 responseTable();
 newPage();
 section("MVA / Scene Details");
 two(["Latitude",first(d.rLatitude,incident.latitude)],["Longitude",first(d.rLongitude,incident.longitude)]);
 two(["Primary Use",d.rPrimaryUse],["Location In Use",d.rLocationInUse]);
 two(["People Present",d.rPeoplePresent],["Used As Intended",d.rUsedAsIntended]);
 two(["Action Taken",d.action_taken],["No Action Taken",d.no_action_taken]);
 const incidentTypes=first(d.incident_types,d.rPrimaryIncidentType);
 field("Incident Type(s)",incidentTypes);
 if((Array.isArray(d.vehicles)&&d.vehicles.length)||has(d.rVehicle1)||has(d.rMake1)||has(d.rModel1)||has(d.rYear1)){section("Vehicles Involved");(d.vehicles||[]).forEach((v,i)=>{field("Vehicle "+(i+1),[v.year,v.make,v.model,v.vehicle,v.description].filter(has).join(" "));if(has(v.owner)||has(v.owner_name)||has(v.insurance)||has(v.insurance_company))two(["Owner",first(v.owner,v.owner_name)],["Insurance",first(v.insurance,v.insurance_company)]);if(has(v.vin)||has(v.license)||has(v.license_plate))field("License / VIN",first(v.vin,v.license,v.license_plate));});}
 const hazards=Array.isArray(d.hazards)?d.hazards:[],exposures=Array.isArray(d.exposures)?d.exposures:[],casualties=Array.isArray(d.casualties)?d.casualties:[];
 if(hazards.length||exposures.length||casualties.length||has(d.rHazmat)){section("Scene Conditions / Outcomes");if(hazards.length||has(d.rHazmat))field("Hazards",first(d.hazards,d.rHazmat));if(exposures.length)field("Exposures",d.exposures);if(casualties.length)field("Casualties / Rescues",d.casualties);}
 const aids=[...(Array.isArray(d.aid_records)?d.aid_records:[]),...(Array.isArray(d.nonfd_aid_records)?d.nonfd_aid_records:[])];if(aids.length)field("Mutual Aid / Other Agencies",aids);
 if(Array.isArray(d.additional_personnel)&&d.additional_personnel.length)field("Additional Personnel",d.additional_personnel);
 two(["Injuries",first(d.injuries_count,incident.injuries_count,0)],["Fatalities",first(d.fatalities_count,incident.fatalities_count,0)]);
 if(has(d.rDispatchIncidentNumber)||has(d.jasper_validation_version)){section("Record / NERIS Identification");if(has(d.rDispatchIncidentNumber))field("Dispatch Incident Number",d.rDispatchIncidentNumber);if(has(d.jasper_validation_version))field("Jasper Validation Version",d.jasper_validation_version);}
 footer();
 return pdf.save({objectsPerTick:Infinity});
}

async function makeSandboxIncidentPdf(incident={},report={}){
 const d=report?.data?.sandboxRecord||{};
 const pdf=await PDFDocument.create();
 const reg=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const W=612,H=792,m=42,usable=W-2*m,bottom=54;
 const ink=rgb(.10,.15,.22),red=rgb(.58,.05,.08),muted=rgb(.38,.42,.48),light=rgb(.94,.96,.98),line=rgb(.82,.85,.89),white=rgb(1,1,1);
 const logo=await embedJfdLogoSafely(pdf),logoDims=logo?logo.scaleToFit(48,42):{width:0,height:0};
 let page,y,pageNo=0;
 const clean=v=>String(v??"").replace(/\s+/g," ").trim();
 const has=v=>v!==undefined&&v!==null&&clean(v)!==""&&clean(v)!=="—";
 const first=(...xs)=>xs.find(has);
 const labelOf=k=>clean(k).replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());
 const human=v=>{
   if(v===undefined||v===null||v==="")return "";
   if(typeof v==="boolean")return v?"Yes":"No";
   if(Array.isArray(v))return v.map(human).filter(Boolean).join(", ");
   if(typeof v==="object")return "";
   return clean(v).replace(/\|\|/g," / ").replace(/_/g," ").replace(/\s*\/\s*/g," / ");
 };
 const prettyType=v=>human(v).replace(/\b[a-z]+(?: [a-z]+)*\b/gi,word=>word.split(" ").map(w=>w.length<=3&&w===w.toUpperCase()?w:w.charAt(0).toUpperCase()+w.slice(1).toLowerCase()).join(" "));
 const wrap=(v,font,size,maxWidth)=>{
   const words=String(v??"").split(/\s+/).filter(Boolean),out=[];let row="";
   for(const word of words){const next=row?row+" "+word:word;if(row&&font.widthOfTextAtSize(next,size)>maxWidth){out.push(row);row=word}else row=next}
   if(row)out.push(row);return out.length?out:[""];
 };
 const newPage=()=>{
   page=pdf.addPage([W,H]);pageNo++;
   page.drawRectangle({x:0,y:H-8,width:W,height:8,color:red});
   if(logo)page.drawImage(logo,{x:m,y:H-57+(42-logoDims.height)/2,width:logoDims.width,height:logoDims.height});
   safeDrawText(page,"JASPER FIRE DEPARTMENT",{x:m+60,y:H-27,size:15,font:bold,color:ink});
   safeDrawText(page,"10 18th Street East · Jasper, Alabama 35501 · 205-221-8509",{x:m+60,y:H-41,size:7.5,font:reg,color:muted});
   safeDrawText(page,"INCIDENT REPORT",{x:m+60,y:H-56,size:10,font:bold,color:red});
   page.drawLine({start:{x:m,y:H-70},end:{x:W-m,y:H-70},thickness:1,color:red});
   y=H-91;
 };
 const ensure=need=>{if(y-need<bottom)newPage()};
 const section=name=>{
   ensure(32);
   page.drawRectangle({x:m,y:y-19,width:usable,height:21,color:light});
   safeDrawText(page,String(name).toUpperCase(),{x:m+8,y:y-13,size:8.2,font:bold,color:ink});
   y-=27;
 };
 const field=(label,value,opts={})=>{
   const text=opts.raw?clean(value):human(value);
   if(!has(text))return;
   const labelW=opts.labelW||142,fs=opts.size||8.2,lh=opts.lineHeight||10.5;
   const lines=wrap(text,reg,fs,usable-labelW-12),h=Math.max(18,lines.length*lh+6);
   ensure(h+2);
   safeDrawText(page,String(label),{x:m+6,y:y-11,size:7.3,font:bold,color:muted});
   lines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+labelW,y:y-11-i*lh,size:fs,font:reg,color:ink}));
   page.drawLine({start:{x:m,y:y-h},end:{x:m+usable,y:y-h},thickness:.35,color:line});
   y-=h;
 };
 const two=(a,b)=>{
   const gap=10,col=(usable-gap)/2,labelW=82,fs=7.8,lh=10;
   const make=(x,item)=>{const value=human(item[1]);if(!has(value))return null;const lines=wrap(value,reg,fs,col-labelW-10);return{x,label:item[0],lines,h:Math.max(20,lines.length*lh+7)}};
   const A=make(m,a),B=make(m+col+gap,b);if(!A&&!B)return;
   const h=Math.max(A?.h||0,B?.h||0);ensure(h+2);
   for(const q of [A,B])if(q){page.drawRectangle({x:q.x,y:y-h,width:col,height:h,borderWidth:.35,borderColor:line});safeDrawText(page,q.label,{x:q.x+6,y:y-12,size:6.8,font:bold,color:muted});q.lines.forEach((ln,i)=>safeDrawText(page,ln,{x:q.x+labelW,y:y-12-i*lh,size:fs,font:reg,color:ink}));}
   y-=h+4;
 };
 const table=(headers,rows,widths)=>{
   rows=rows.filter(row=>row.some(has));if(!rows.length)return;
   const xs=[m];for(let i=0;i<widths.length;i++)xs.push(xs[i]+widths[i]);
   const drawHeader=()=>{page.drawRectangle({x:m,y:y-21,width:usable,height:21,color:ink});headers.forEach((h,i)=>safeDrawText(page,h,{x:xs[i]+4,y:y-13,size:6.6,font:bold,color:white}));y-=21};
   ensure(30);drawHeader();
   for(const row of rows){
     const lines=row.map((v,i)=>wrap(human(v),reg,7,widths[i]-8));
     const count=Math.max(1,...lines.map(x=>x.length)),rh=Math.max(20,count*8.7+7);
     ensure(rh+22);if(y===H-91)drawHeader();
     page.drawRectangle({x:m,y:y-rh,width:usable,height:rh,borderWidth:.35,borderColor:line});
     lines.forEach((arr,i)=>arr.forEach((txt,j)=>safeDrawText(page,txt,{x:xs[i]+4,y:y-11-j*8.7,size:7,font:reg,color:ink})));
     y-=rh;
   }
   y-=5;
 };
 const personName=p=>{
   if(typeof p==="string")return p;
   if(!p||typeof p!=="object")return "";
   return first(p.name,p.full_name,[p.first_name,p.last_name].filter(Boolean).join(" "),p.personnel_name,p.display_name,p.label)||"";
 };
 const asEntries=v=>Array.isArray(v)?v.filter(x=>x&&typeof x==="object"): [];
 const countSummary=(items,singular)=>items.length?items.length+" "+(items.length===1?singular:singular+"s"):"";
 newPage();
 const inc=d.incident||{};
 section("Incident Information");
 two(["CAD / Incident Number",first(inc.cad,incident.cad)],["Incident Date",first(inc.date,incident.incident_date)]);
 two(["Shift",inc.shift],["Call Type",inc.callType]);
 field("Primary Incident Type",prettyType(inc.primaryIncidentType));
 if(Array.isArray(inc.secondaryIncidentTypes)&&inc.secondaryIncidentTypes.length)field("Secondary Incident Types",inc.secondaryIncidentTypes.map(prettyType).join("; "));
 field("Incident Location",first(inc.location,incident.location));
 two(["Location Type",inc.locationType],["Report Status",first(d.status,report.status)]);
 const times=d.times||{};
 if(Object.values(times).some(has)){
   section("Dispatch & Incident Times");
   two(["Dispatch",times.dispatch],["En Route",times.enRoute]);
   two(["On Scene",times.onScene],["In Service",times.inService]);
   if(has(times.cancelled))field("Cancelled",times.cancelled);
 }
 const response=d.response||{},units=Array.isArray(response.apparatus)?response.apparatus:[];
 if(units.length){
   section("Responding Apparatus");
   table(["UNIT","STATION","DRIVER","OFFICER"],units.map(u=>[
     first(u.name,u.unit_number,u.unit),first(u.station_name,u.station),personName(u.driver)||u.driver,personName(u.officer)||u.officer
   ]),[128,100,125,175]);
   const unitTimes=units.filter(u=>[u.dispatch,u.enroute,u.onscene,u.service,u.cancelled].some(has));
   if(unitTimes.length){
     table(["UNIT","DISPATCH","EN ROUTE","ON SCENE","IN SERVICE / CANCELLED"],unitTimes.map(u=>[
       first(u.name,u.unit_number,u.unit),u.dispatch,u.enroute,u.onscene,first(u.service,u.cancelled)
     ]),[100,85,85,85,173]);
   }
 }
 const otherPersonnel=Array.isArray(response.otherPersonnel)?response.otherPersonnel:[];
 if(otherPersonnel.length){
   section("Additional Personnel");
   const names=otherPersonnel.map(personName).filter(Boolean);
   if(names.length)field("Personnel",names.join(", "));
 }
 const aid=response.mutualAid;
 const aidRows=[];
 if(Array.isArray(aid))aidRows.push(...aid);
 else if(aid&&typeof aid==="object"){
   for(const [kind,list] of Object.entries(aid))if(Array.isArray(list))list.forEach(a=>aidRows.push({...a,_direction:a.direction||kind}));
 }
 if(aidRows.length){
   section("Mutual Aid / Other Agencies");
   table(["DIRECTION","AGENCY","AID TYPE","DETAILS"],aidRows.map(a=>[
     first(a.direction,a._direction),first(a.agency,a.name,a.department,a.organization),first(a.typeLabel,a.type,a.aidType),first(a.details,a.description,a.notes)
   ]),[76,145,112,195]);
 }
 const ld=d.locationDetails||{},owner=ld.owner||{},occupant=ld.occupant||{};
 if(Object.values(ld).some(v=>has(v)||(v&&typeof v==="object"&&Object.values(v).some(has)))){
   section("Property & Occupant Information");
   two(["Primary Use",ld.primaryUse],["Secondary Use",ld.secondaryUse]);
   two(["Location In Use",ld.locationInUse],["People Present",ld.peoplePresent]);
   two(["Used As Intended",ld.usedAsIntended],["Vacancy",ld.vacancy]);
   const ownerValues=[owner.name,owner.address,owner.phone,owner.insuranceCompany,owner.insurancePolicy].some(has);
   if(ownerValues){field("Owner Name",owner.name);field("Owner Address",owner.address);two(["Owner Phone",owner.phone],["Insurance Company",owner.insuranceCompany]);field("Insurance Policy",owner.insurancePolicy);}
   const occupantValues=[occupant.name,occupant.address,occupant.phone,occupant.insuranceCompany,occupant.insurancePolicy].some(has);
   if(occupantValues&&!occupant.sameAsOwner){field("Occupant Name",occupant.name);field("Occupant Address",occupant.address);two(["Occupant Phone",occupant.phone],["Insurance Company",occupant.insuranceCompany]);field("Insurance Policy",occupant.insurancePolicy);}
 }
 // Patient identities, assessments, vitals, and guardian details are deliberately
 // excluded from the initial incident report. They appear only on PCR pages.
 const vehicles=Array.isArray(d.vehicles)?d.vehicles:[];
 if(vehicles.length){
   section("Vehicles Involved");
   table(["YEAR / MAKE / MODEL","LICENSE","VIN","AIRBAG","SEATBELT","EXTRICATION"],vehicles.map(v=>[
     [v.year,v.make,v.model].filter(has).join(" "),v.license,v.vin,v.airbag,v.seatbelt,v.extrication
   ]),[110,54,110,64,72,118]);
   vehicles.forEach((v,i)=>{
     const details=[["Owner",v.owner],["Insurance Company",v.insurance],["Policy Number",v.policy]].filter(x=>has(x[1]));
     if(details.length){field("Vehicle "+(i+1)+" Ownership / Insurance","");details.forEach(([k,val])=>field(k,val));}
   });
 }
 const casualties=Array.isArray(d.casualties)?d.casualties:[];
 if(casualties.length){
   section("Casualties / Rescues");
   // Do not expose patient identities on the initial incident-report pages.
   table(["PERSON TYPE","OUTCOME","DESCRIPTION"],casualties.map(c=>[
     first(c.personTypeLabel,c.personType),first(c.outcomeLabel,c.outcome),c.description
   ]),[120,120,288]);
 }
 const exposures=Array.isArray(d.exposures)?d.exposures:[];
 if(exposures.length){
   section("Exposures");
   table(["TYPE","ITEM","DAMAGE","LOCATION","PEOPLE DISPLACED"],exposures.map(e=>[
     first(e.typeLabel,e.type),first(e.itemLabel,e.item),e.damage,e.location,e.displaced
   ]),[70,75,115,115,153]);
 }
 const hazards=Array.isArray(d.hazards)?d.hazards:[];
 if(hazards.length){
   section("Hazards / Hazardous Materials");
   table(["HAZARD / TYPE","MATERIAL","UN / ID","CLASS","AMOUNT","RELEASED"],hazards.map(h=>[
     first(h.typeLabel,h.type),h.material,h.un,h.class,h.amount,h.released
   ]),[100,95,60,65,65,143]);
 }
 const protective=Array.isArray(d.mitigationProtectiveActions)?d.mitigationProtectiveActions:[];
 if(protective.length){
   section("Mitigation / Protective Actions");
   protective.forEach((a,i)=>{field("Action "+(i+1),first(a.tacticLabel,a.tactic));field("Details",a.details);});
 }
 const consequences=Array.isArray(d.hazmatExposureConsequences)?d.hazmatExposureConsequences:[];
 if(consequences.length){
   section("Hazmat Exposure Consequences");
   consequences.forEach((a,i)=>{field("Exposure "+(i+1),first(a.typeLabel,a.type));two(["Exposed Item",a.itemLabel||a.item],["People Affected",a.peopleAffected]);field("Damage / Consequence",first(a.damage,a.consequence));field("Exposure Location",a.location);});
 }
 const rescues=Array.isArray(d.rescues)?d.rescues:[];
 if(rescues.length){
   section("Rescue / Evacuation");
   rescues.forEach((r,i)=>{field("Rescue / Evacuation "+(i+1),first(r.typeLabel,r.type));two(["Persons Rescued",r.rescued],["Persons Removed From Danger",r.removed]);two(["Persons Evacuated",r.evacuated],["Persons Sheltered in Place",r.sheltered]);field("Details",r.details);});
 }
 const actions=Array.isArray(d.actions)?d.actions:[];
 if(actions.length){section("Actions / Tactics");field("Actions Taken",actions.map(prettyType).join(", "));}
 if(has(d.narrative)){
   section("Incident Narrative");
   const lines=wrap(d.narrative,reg,9,usable-14),lh=13;
   for(const ln of lines){ensure(lh+2);safeDrawText(page,ln,{x:m+7,y:y-10,size:9,font:reg,color:ink});y-=lh;}
 }
 if(Array.isArray(d.validationAcknowledgements)&&d.validationAcknowledgements.length){section("Completion Acknowledgments");field("Required Information Acknowledged as Unavailable",d.validationAcknowledgements);}
 const completedBy=first(d.rCompletedBy,report.completed_by,report.completed_by_name,d.report_completed_by,d.completedBy,d.reportCompletedBy,report.report_by);
 if(has(completedBy)){section("Report Completion");field("Report Completed By",completedBy);}
 for(const p of pdf.getPages()){
   p.drawLine({start:{x:m,y:34},end:{x:W-m,y:34},thickness:.5,color:line});
   safeDrawText(p,"Jasper Fire Department · Official Incident Record",{x:m,y:21,size:7,font:reg,color:muted});
   safeDrawText(p,"Page "+(pdf.getPages().indexOf(p)+1),{x:W-m-35,y:21,size:7,font:reg,color:muted});
 }
 return pdf.save({objectsPerTick:Infinity});
}
async function makeCancelledEnRoutePdf(incident={},report={}){
 const c=report?.data?.cancelledEnRoute||{};
 const pdf=await PDFDocument.create(),reg=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const W=612,H=792,m=44,usable=W-2*m,red=rgb(.58,.05,.08),ink=rgb(.10,.15,.22),muted=rgb(.38,.42,.48),line=rgb(.82,.85,.89),light=rgb(.94,.96,.98);
 const logo=await embedJfdLogoSafely(pdf),dims=logo?logo.scaleToFit(48,42):{width:0,height:0};
 let page,y,no=0;
 const clean=v=>String(v??"").replace(/\\s+/g," ").trim();
 const wrap=(v,font,size,width)=>{const words=String(v??"").split(/\\s+/).filter(Boolean),out=[];let row="";for(const w of words){const n=row?row+" "+w:w;if(row&&font.widthOfTextAtSize(n,size)>width){out.push(row);row=w}else row=n}if(row)out.push(row);return out.length?out:[""]};
 const next=()=>{page=pdf.addPage([W,H]);no++;page.drawRectangle({x:0,y:H-8,width:W,height:8,color:red});if(logo)page.drawImage(logo,{x:m,y:H-57+(42-dims.height)/2,width:dims.width,height:dims.height});safeDrawText(page,"JASPER FIRE DEPARTMENT",{x:m+60,y:H-27,size:15,font:bold,color:ink});safeDrawText(page,"10 18th Street East · Jasper, Alabama 35501 · 205-221-8509",{x:m+60,y:H-41,size:7.5,font:reg,color:muted});safeDrawText(page,"CANCELLED EN ROUTE",{x:m+60,y:H-57,size:10,font:bold,color:red});page.drawLine({start:{x:m,y:H-70},end:{x:W-m,y:H-70},thickness:1,color:red});y=H-94;};
 const section=t=>{if(y<100)next();page.drawRectangle({x:m,y:y-20,width:usable,height:21,color:light});safeDrawText(page,t.toUpperCase(),{x:m+8,y:y-13,size:8,font:bold,color:ink});y-=30;};
 const field=(label,value)=>{const v=clean(value);if(!v)return;const lines=wrap(v,reg,9,usable-155),h=Math.max(22,lines.length*12+7);if(y-h<58)next();safeDrawText(page,label,{x:m+7,y:y-12,size:7.5,font:bold,color:muted});lines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+155,y:y-12-i*12,size:9,font:reg,color:ink}));page.drawLine({start:{x:m,y:y-h},end:{x:W-m,y:y-h},thickness:.4,color:line});y-=h;};
 const two=(a,b)=>{const gap=10,w=(usable-gap)/2;for(const [x,label,value] of [[m,a[0],a[1]],[m+w+gap,b[0],b[1]]]){const v=clean(value);page.drawRectangle({x,y:y-30,width:w,height:28,borderWidth:.5,borderColor:line});safeDrawText(page,label,{x:x+6,y:y-11,size:6.8,font:bold,color:muted});safeDrawText(page,v||"—",{x:x+6,y:y-23,size:8.5,font:reg,color:ink});}y-=36;if(y<90)next();};
 next();
 section("Incident Information");
 two(["CAD / Incident",incident.cad||c.cad],["Incident Date",c.date||incident.incident_date]);
 two(["Shift",c.shift],["Call Type",c.callType]);
 field("Incident Type",c.incidentType);field("Location",c.location||incident.location);
 section("Cancellation Details");
 two(["Call / Dispatch Time",c.dispatchTime],["Cancelled Time",c.cancelledTime]);
 field("Cancelled Apparatus",(c.apparatus||[]).map(a=>a.unit_number||a.name||a.unit||"Apparatus").join(", "));
 field("Reason for Cancellation",c.reason);
 section("Verification");
 field("Verified By",c.verifiedByName||report.completed_by||report.created_by);
 field("Verified At",c.verifiedAt?new Date(c.verifiedAt).toLocaleString("en-US",{timeZone:"America/Chicago"}):report.finished_at);
 for(const p of pdf.getPages()){p.drawLine({start:{x:m,y:34},end:{x:W-m,y:34},thickness:.5,color:line});safeDrawText(p,"Jasper Fire Department · Official Incident Record",{x:m,y:21,size:7,font:reg,color:muted});safeDrawText(p,"Page "+(pdf.getPages().indexOf(p)+1),{x:W-m-35,y:21,size:7,font:reg,color:muted});}
 return pdf.save({objectsPerTick:Infinity});
}
export async function makePdf(incident={},reports=[]){
 const cancelledReport=(reports||[]).find(r=>r?.report_type==="cancelled_en_route");
 if(cancelledReport)return makeCancelledEnRoutePdf(incident,cancelledReport);
 const sandboxReport=(reports||[]).find(r=>r?.data?.sandboxRecord);
 if(sandboxReport){
    const baseBytes=await makeSandboxIncidentPdf(incident,sandboxReport);
    const allReports=Array.isArray(reports)?reports:[];
    const nestedPatients=allReports.flatMap(r=>{
      const d=r?.data||{},sandbox=d.sandboxRecord||{};
      const p=Array.isArray(d.patients)&&d.patients.length?d.patients:sandbox.patients;
      const completedBy=r?.completed_by||r?.completed_by_name||r?.report_by_name||r?.created_by_name||d.rCompletedBy||d.completedBy||d.reportCompletedBy||sandbox.rCompletedBy||"";
      return Array.isArray(p)?p.map(patient=>({...patient,_pdfReportCompletedBy:patient?._pdfReportCompletedBy||completedBy})):[];
    });
    const pcrReports=allReports.filter(r=>String(r?.report_type||"").startsWith("pcr_"));
    const patientRecords=nestedPatients.length?nestedPatients:pcrReports.map(r=>r?.data||{});
    if(!patientRecords.length)return baseBytes;
    // Render each patient using the same two-page summary/protected-record
    // template as normal incident PDFs, then append every patient page to the
    // sandbox incident PDF. Do not rely on separate PCR report cards existing.
    const patientOnlyReport={report_type:"fire_neris_v2",status:"ready_for_neris",data:{
      rUnifiedIncidentReport:true,rCad:incident.cad||sandboxReport.data?.rCad||"",
      rLocation:incident.location||sandboxReport.data?.rLocation||"",
      rDate:incident.dispatch_time||sandboxReport.data?.rDate||"",
      patients:patientRecords
    }};
    const pcrBytes=await makePdf(incident,[patientOnlyReport]);
    const basePdf=await PDFDocument.load(baseBytes),pcrPdf=await PDFDocument.load(pcrBytes);
    const pcrPageIndices=pcrPdf.getPageIndices().slice(1);
    if(!pcrPageIndices.length)return baseBytes;
    const pages=await basePdf.copyPages(pcrPdf,pcrPageIndices);
    pages.forEach(p=>basePdf.addPage(p));
    return basePdf.save({objectsPerTick:Infinity});
  }
 const startedAt=Date.now();
 const mva=mvaReportData(incident,reports);
 if(mva.isMva&&!(reports||[]).some(r=>r?.data?.rUnifiedIncidentReport))return makeMvaPdf(incident,reports);
 const pdf=await PDFDocument.create();
 const reg=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const W=612,H=792,m=40,usable=W-(m*2),bottom=48,headerH=92;
 const F={reg,bold},NAVY=rgb(.08,.14,.22),RED=rgb(.62,.04,.04),SLATE=rgb(.34,.39,.45),LIGHT=rgb(.94,.96,.98),MID=rgb(.78,.82,.87),WHITE=rgb(1,1,1);
let page,y,pageNo=0;
 const pages=[];
 const clean=v=>String(v??"").replace(/\s+/g," ").trim();
 const prettyKey=k=>clean(k).replace(/^r/,"").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());
 const pretty=v=>{
   if(v===undefined||v===null||v==="")return "—";
   if(typeof v==="boolean")return v?"Yes":"No";
   if(Array.isArray(v))return v.length?v.map(pretty).filter(x=>x!=="—").join(", ")||"—":"—";
   if(typeof v==="object")return Object.entries(v).filter(([,x])=>x!==undefined&&x!==null&&x!=="").map(([k,x])=>prettyKey(k)+": "+pretty(x)).join(" • ")||"—";
   let s=clean(v).replace(/\|\|/g," / ").replace(/\b[A-Z0-9_]+_[A-Z0-9_]+\b/g,x=>x.replace(/_/g," ")).replace(/_/g," ");
   return s||"—";
 };
 const dateText=v=>{const d=date(v);return d&&d!==String(v??"")?d:pretty(v)};
 const timeText=v=>{const z=time(v);return z&&z!==String(v??"")?z:pretty(v)};
 const wrapLines=(value,font,size,maxWidth)=>{
   const words=String(value??"").split(/\s+/).filter(Boolean);const lines=[];let line="";
   for(const word of words){const next=line?line+" "+word:word;if(font.widthOfTextAtSize(next,size)>maxWidth&&line){lines.push(line);line=word}else line=next}
   if(line)lines.push(line);return lines.length?lines:["—"];
 };
 const logo=await embedJfdLogoSafely(pdf);
 const logoDims=logo?logo.scaleToFit(58,50):{width:0,height:0};
 const drawHeader=title=>{
   page.drawRectangle({x:0,y:H-70,width:W,height:70,color:WHITE});
   if(logo)page.drawImage(logo,{x:m,y:H-61+((50-logoDims.height)/2),width:logoDims.width,height:logoDims.height});
   safeDrawText(page,"JASPER FIRE DEPARTMENT",{x:m+72,y:H-27,font:F.bold,size:15,color:NAVY});
   safeDrawText(page,"10 18th Street East · Jasper, Alabama 35501 · 205-221-8509",{x:m+72,y:H-41,font:F.reg,size:7.5,color:SLATE});
   safeDrawText(page,title,{x:m+72,y:H-56,font:F.bold,size:10,color:RED});
   page.drawLine({start:{x:m,y:H-70},end:{x:W-m,y:H-70},thickness:1,color:MID});
 };
 const drawFooter=()=>{
   page.drawLine({start:{x:m,y:35},end:{x:W-m,y:35},thickness:.6,color:MID});
   safeDrawText(page,"JFD RMS • Jasper Fire Department",{x:m,y:23,font:F.reg,size:7,color:SLATE});
   safeDrawText(page,"Page "+pageNo,{x:W-m-42,y:23,font:F.reg,size:7,color:SLATE});
 };
 const newPage=(title="JFD RMS REPORT")=>{
   page=pdf.addPage([W,H]);pageNo++;pages.push(page);drawHeader(title);y=H-headerH;
 };
 const ensure=n=>{if(y-n<bottom){drawFooter();newPage(currentTitle)}};
 let currentTitle="JFD RMS REPORT";
 const section=title=>{
   ensure(30);
   page.drawRectangle({x:m,y:y-19,width:usable,height:21,color:LIGHT,borderWidth:.5,borderColor:MID});
   safeDrawText(page,String(title).toUpperCase(),{x:m+9,y:y-13,font:F.bold,size:8.5,color:NAVY});
   y-=29;
 };
 const field=(label,value,opts={})=>{
   const text=pretty(value),fs=opts.size||8.2,lh=opts.lh||11,labelW=opts.labelW||154,valueW=usable-labelW-12;
   const lines=wrapLines(text,F.reg,fs,valueW),h=Math.max(19,lines.length*lh+7);
   ensure(h+2);
   safeDrawText(page,String(label),{x:m+7,y:y-12,font:F.bold,size:7.4,color:SLATE});
   lines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+labelW,y:y-12-(i*lh),font:F.reg,size:fs,color:NAVY}));
   page.drawLine({start:{x:m,y:y-h},end:{x:m+usable,y:y-h},thickness:.35,color:rgb(.87,.89,.92)});
   y-=h;
 };
 const fullText=(label,value)=>{
   const text=pretty(value),fs=8.4,lh=12,lines=wrapLines(text,F.reg,fs,usable-14),h=24+lines.length*lh;
   ensure(h+4);
   safeDrawText(page,String(label),{x:m+7,y:y-12,font:F.bold,size:7.5,color:SLATE});
   lines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+7,y:y-27-(i*lh),font:F.reg,size:fs,color:NAVY}));
   page.drawRectangle({x:m,y:y-h+3,width:usable,height:h,borderWidth:.5,borderColor:MID});
   y-=h+5;
 };
 const twoCol=(left,right)=>{
   const labelW=112,gap=12,col=(usable-gap)/2;
   const draw=(x,item)=>{
     const text=pretty(item[1]),lines=wrapLines(text,F.reg,8,col-labelW-10),h=Math.max(20,lines.length*10.5+7);
     return {x,text,lines,h,label:item[0]};
   };
   let a=draw(m,left),b=draw(m+col+gap,right),h=Math.max(a.h,b.h);ensure(h+2);
   page.drawRectangle({x:m,y:y-h,width:col,height:h,borderWidth:.35,borderColor:MID});
   page.drawRectangle({x:m+col+gap,y:y-h,width:col,height:h,borderWidth:.35,borderColor:MID});
   safeDrawText(page,a.label,{x:m+7,y:y-12,font:F.bold,size:7.2,color:SLATE});a.lines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+labelW,y:y-12-i*10.5,font:F.reg,size:8,color:NAVY}));
   safeDrawText(page,b.label,{x:m+col+gap+7,y:y-12,font:F.bold,size:7.2,color:SLATE});b.lines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+col+gap+labelW,y:y-12-i*10.5,font:F.reg,size:8,color:NAVY}));
   y-=h+4;
 };
 const responseTable=units=>{
   if(!units.length){field("Responding Apparatus","None recorded");return}
   const cols=[70,80,92,115,105,102],xs=[m,m+70,m+150,m+242,m+357,m+462],labels=["Unit","Station","Crew","Dispatch","Response","Disposition"];
   ensure(34);page.drawRectangle({x:m,y:y-22,width:usable,height:22,color:NAVY});
   labels.forEach((s,i)=>safeDrawText(page,s,{x:xs[i]+5,y:y-14,font:F.bold,size:6.8,color:WHITE}));y-=22;
   for(const u of units){
     const z=u.times||{},crew=Array.isArray(u.crew)?u.crew.map(x=>{if(typeof x!=="object")return x;const role=String(x.role||"").toLowerCase();const tag=role==="driver"?"Driver":role==="officer"?"Officer":(x.role||"");return (x.name||x.full_name||"")+(tag?" ("+tag+")":"");}).filter(Boolean).join(", "):u.crew;
     const dispatch=z.dispatch&&timeText(z.dispatch);
     const response=[z.enroute&&("En route "+timeText(z.enroute)),z.on_scene&&("On scene "+timeText(z.on_scene))].filter(Boolean).join(" • ");
     const disp=[z.cancelled&&("Cancelled "+timeText(z.cancelled)),(z.in_service||z.clear)&&("In service "+timeText(z.in_service||z.clear))].filter(Boolean).join(" • ");
     const vals=[pretty(u.unit_number||u.unit),pretty(u.station),pretty(crew),dispatch||"—",response||"—",disp||"—"];
     const lines=vals.map((v,i)=>wrapLines(v,F.reg,7.0,cols[i]-10));const rows=Math.max(...lines.map(a=>a.length));const rh=Math.max(18,rows*9+7);ensure(rh+2);
     page.drawRectangle({x:m,y:y-rh,width:usable,height:rh,borderWidth:.35,borderColor:MID});
     lines.forEach((ls,i)=>ls.forEach((ln,j)=>safeDrawText(page,ln,{x:xs[i]+5,y:y-11-j*9,font:F.reg,size:7.0,color:NAVY})));y-=rh;
   }
   y-=5;
 };
 const fire=(reports||[]).filter(r=>String(r?.report_type||"").startsWith("fire_"));
 const pcr=(reports||[]).filter(r=>String(r?.report_type||"").startsWith("pcr_"));
 const fd=fire[0]?.data||{};
 const report=fire[0]||pcr[0]||{};
 const patients=(reports||[]).flatMap(r=>{const d=r?.data||{},completedBy=r?.completed_by||r?.completed_by_name||r?.report_by_name||r?.created_by_name||d.rCompletedBy||d.completedBy||d.reportCompletedBy||"";if(Array.isArray(d.patients)&&d.patients.length)return d.patients.map(p=>({...p,_pdfReportCompletedBy:p?._pdfReportCompletedBy||completedBy}));return String(r?.report_type||"").startsWith("pcr_")?[{...d,_pdfReportCompletedBy:completedBy}]:[];});
 const unitMap=new Map();
  for(const r of (reports||[])){
    const arr=Array.isArray(r?.data?.responding_apparatus)?r.data.responding_apparatus:[];
    for(const u of arr){
      const key=String(u?.apparatus_id??u?.unit_number??u?.unit_number_snapshot??"");
      if(!key)continue;
      const prev=unitMap.get(key);
      if(!prev){unitMap.set(key,{...u,crew:Array.isArray(u.crew)?u.crew.slice():u.crew});continue;}
      if((!prev.crew||!prev.crew.length)&&Array.isArray(u.crew))prev.crew=u.crew.slice();
      prev.times={...(prev.times||{}),...(u.times||{})};
      if(u.station&&!prev.station)prev.station=u.station;
    }
  }
  const units=[...unitMap.values()];
 
 const callType=String(fd.rCall||fd.rCallType||incident.type||"").trim();
 const primaryType=String(fd.rPrimaryIncidentType||fd.primary_incident_type||fd.rIncidentType||"").toUpperCase();
 const isMva=/\bMVA\b|MOTOR[_ ]VEHICLE|COLLISION|CRASH/.test((callType+" "+primaryType).toUpperCase());
 const isFireLike=!isMva && /FIRE|STRUCTURE|ALARM|SMOKE|EXPLOS|WILDFIRE/.test((callType+" "+primaryType).toUpperCase());
 const hasVal=v=>v!==undefined&&v!==null&&String(v).trim()!==""&&String(v).trim()!=="—";
 const firstVal=(...vs)=>vs.find(hasVal);
 const nonEmptyObject=o=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.values(o).some(hasVal);
 const vehicleList=Array.isArray(fd.vehicles)?fd.vehicles:[];
 const legacyVehicle=[fd.rVehicle1,fd.rYear1,fd.rMake1,fd.rModel1].filter(hasVal).join(" ");
 const hasVehicles=vehicleList.length>0||!!legacyVehicle;
 const hasNarrative=hasVal(fd.rNarrative)||hasVal(incident.narrative);
 const hasOwner=hasVal(fd.rOwnerName)||hasVal(fd.owner_name)||hasVal(fd.rOwnerPhone)||hasVal(fd.owner_phone)||hasVal(fd.rOwnerAddress)||hasVal(fd.owner_address);
 const hasOccupant=hasVal(fd.rOccupantName)||hasVal(fd.rOccName)||hasVal(fd.occupant_name)||hasVal(fd.rOccPhone)||hasVal(fd.occupant_phone)||hasVal(fd.rOccupantAddress)||hasVal(fd.occupant_address);
 const aids=[...(Array.isArray(fd.aid_records)?fd.aid_records:[]),...(Array.isArray(fd.nonfd_aid_records)?fd.nonfd_aid_records:[])];
 const hasAid=aids.length>0;
 const hasFireConditions=isFireLike && [
   fd.rFireLoc,fd.fire_location,fd.rCondition,fd.condition,fd.rSmokePresence,fd.rSmoke,fd.rSmokeWorking,fd.rSmokeAlarmWorking,
   fd.rFireAlarm,fd.rOtherAlarm,fd.rSuppression,fd.rCookingSuppression,fd.rWater,fd.water_supply,fd.rInvestigation,fd.investigation
 ].some(hasVal);
 const hasActions=[
   fd.rActionTaken,fd.action_taken,fd.rNoActionTaken,fd.no_action_taken,fd.rActionsTaken,fd.actions_taken
 ].some(hasVal);
 const hasFindings=[fd.rCause,fd.cause,fd.rDamageType,fd.damage_type,fd.rDamageEstimate,fd.damage_estimate,fd.rFloor,fd.floor_of_origin,fd.rRoom,fd.room_type].some(hasVal);
 const hasExposure=[fd.exposures,fd.casualties,fd.hazards,fd.rescues,fd.rHazmat].some(hasVal);
 const hasInsurance=[fd.rInsuranceCompany,fd.rOwnerInsurance,fd.rOccInsurance,fd.insurance_company,fd.rInsurancePhone,fd.insurance_phone,fd.rInsurancePolicy,fd.insurance_policy,fd.rDamageType,fd.damage_type,fd.rDamageEstimate,fd.damage_estimate].some(hasVal);

 currentTitle=fd.rUnifiedIncidentReport?"INCIDENT REPORT":isMva?"MOTOR VEHICLE ACCIDENT REPORT":"FIRE INCIDENT REPORT";newPage(currentTitle);
 section("Incident Summary");
 twoCol(["Incident / CAD Number",firstVal(incident.cad,fd.rCad)],["Incident Date",dateText(firstVal(fd.rDate,incident.dispatch_time,incident.incident_date))]);
 field("Incident Location",firstVal(fd.rLocation,incident.location));
 twoCol(["Call Type",callType],["Location Type",firstVal(fd.rLocationType,incident.location_type)]);
 const primaryDisplay=pretty(firstVal(fd.rPrimaryIncidentType,fd.primary_incident_type,fd.rIncidentType));
 if(hasVal(fd.rPrimaryIncidentType)||hasVal(fd.primary_incident_type)||hasVal(fd.rIncidentType))field("Primary Incident Type",primaryDisplay);
 if(hasVal(fd.rShift)||hasVal(fd.shift)||hasVal(incident.shift))twoCol(["Shift",firstVal(fd.rShift,fd.shift,incident.shift)],["Property Use / Occupancy",firstVal(fd.rPrimaryUse,fd.rOccupancy)]);
 else if(hasVal(fd.rPrimaryUse)||hasVal(fd.rOccupancy))field("Property Use / Occupancy",firstVal(fd.rPrimaryUse,fd.rOccupancy));

 if(hasOwner||hasOccupant){
   section("Owner / Occupant Information");
   if(hasOwner){
     twoCol(["Owner Name",firstVal(fd.rOwnerName,fd.owner_name)],["Owner Phone",firstVal(fd.rOwnerPhone,fd.owner_phone)]);
     if(hasVal(fd.rOwnerAddress)||hasVal(fd.owner_address))field("Owner Address",firstVal(fd.rOwnerAddress,fd.owner_address));
   }
   if(hasOccupant){
     twoCol(["Occupant Name",firstVal(fd.rOccupantName,fd.rOccName,fd.occupant_name)],["Occupant Phone",firstVal(fd.rOccPhone,fd.occupant_phone)]);
     if(hasVal(fd.rOccupantAddress)||hasVal(fd.occupant_address))field("Occupant Address",firstVal(fd.rOccupantAddress,fd.occupant_address));
   }
 }

 currentTitle=fd.rUnifiedIncidentReport?"INCIDENT REPORT":isMva?"MOTOR VEHICLE ACCIDENT REPORT":"FIRE INCIDENT REPORT";
 section("Response / Apparatus & Department Times");
 const dispatchTimes=[["Dispatch",fd.rDispatch],["En Route",fd.rEnRoute],["On Scene",fd.rOnScene],["Cancelled",fd.rCancelled],["In Service",fd.rInService]];
 const activeTimes=dispatchTimes.filter(x=>hasVal(x[1]));
 if(activeTimes.length){
   for(let i=0;i<activeTimes.length;i+=2)twoCol(activeTimes[i],activeTimes[i+1]||["",""]);
 }else if(units.length) field("Incident Times","See responding apparatus times below");
 else field("Incident Times","No incident times recorded");
 responseTable(units);
 if(hasVal(fd.additional_personnel))field("Additional Personnel",fd.additional_personnel);
 if(hasAid)field("Mutual Aid / Other Agencies",aids);

 if(hasVehicles){
   section(isMva?"Vehicles Involved":"Vehicles / Property Involved");
   if(vehicleList.length){
     vehicleList.forEach((v,i)=>{
       field("Vehicle "+(i+1),[v.year,v.make,v.model,v.vehicle,v.description].filter(hasVal).join(" "));
       const owner=firstVal(v.owner,v.owner_name),insurance=firstVal(v.insurance,v.insurance_company);
       if(hasVal(owner)||hasVal(insurance))twoCol(["Owner",owner],["Insurance",insurance]);
       const vin=firstVal(v.vin,v.license,v.license_vin,v.license_plate);
       if(hasVal(vin))field("License / VIN",vin);
     });
   }else field("Vehicle Involved",legacyVehicle);
 }

 if(hasFireConditions){
   section("Fire / Alarm Conditions");
   twoCol(["Fire Location",firstVal(fd.rFireLoc,fd.fire_location)],["Arrival Condition",firstVal(fd.rCondition,fd.condition)]);
   twoCol(["Smoke Presence",firstVal(fd.rSmokePresence,fd.rSmoke)],["Smoke Alarm Working",firstVal(fd.rSmokeWorking,fd.rSmokeAlarmWorking)]);
   twoCol(["Fire Alarm",fd.rFireAlarm],["Other Alarm",fd.rOtherAlarm]);
   twoCol(["Suppression System",fd.rSuppression],["Cooking Suppression",fd.rCookingSuppression]);
   twoCol(["Water Supply",firstVal(fd.rWater,fd.water_supply)],["Fire Investigation",firstVal(fd.rInvestigation,fd.investigation)]);
 }

 if(hasActions||hasFindings){
   section("Incident Actions / Findings");
   if(hasVal(fd.rActionTaken)||hasVal(fd.action_taken)||hasVal(fd.rNoActionTaken)||hasVal(fd.no_action_taken))twoCol(["Action Taken",firstVal(fd.rActionTaken,fd.action_taken)],["No Action Taken",firstVal(fd.rNoActionTaken,fd.no_action_taken)]);
   if(hasVal(fd.rActionsTaken)||hasVal(fd.actions_taken))field("Actions / Tactics",Array.isArray(fd.actions_taken)?fd.actions_taken:fd.rActionsTaken);
   if(hasFindings){
     if(hasVal(fd.rCause)||hasVal(fd.cause)||hasVal(fd.rDamageType)||hasVal(fd.damage_type))twoCol(["Cause",firstVal(fd.rCause,fd.cause)],["Damage Type",firstVal(fd.rDamageType,fd.damage_type)]);
     if(hasVal(fd.rDamageEstimate)||hasVal(fd.damage_estimate)||hasVal(fd.rFloor)||hasVal(fd.floor_of_origin)||hasVal(fd.rRoom)||hasVal(fd.room_type))twoCol(["Damage Estimate",firstVal(fd.rDamageEstimate,fd.damage_estimate)],["Floor / Area",[firstVal(fd.rFloor,fd.floor_of_origin),firstVal(fd.rRoom,fd.room_type)].filter(hasVal).join(" / ")]);
   }
 }

 if(hasExposure){
   section("Exposures / Casualties / Hazards");
   if(hasVal(fd.exposures))field("Exposures",fd.exposures);
   if(hasVal(fd.casualties))field("Casualties",fd.casualties);
   if(hasVal(fd.rescues))field("Rescues / Evacuations",fd.rescues);
   if(hasVal(fd.hazards)||hasVal(fd.rHazmat))field("Hazards / HAZMAT",firstVal(fd.hazards,fd.rHazmat));
 }

 if(hasInsurance){
   section("Insurance / Loss");
   if(hasVal(fd.rInsuranceCompany)||hasVal(fd.rOwnerInsurance)||hasVal(fd.rOccInsurance)||hasVal(fd.insurance_company))twoCol(["Insurance Company",firstVal(fd.rInsuranceCompany,fd.rOwnerInsurance,fd.rOccInsurance,fd.insurance_company)],["Insurance Phone",firstVal(fd.rInsurancePhone,fd.insurance_phone)]);
   if(hasVal(fd.rInsurancePolicy)||hasVal(fd.insurance_policy)||hasVal(fd.rDamageType)||hasVal(fd.damage_type))twoCol(["Policy Number",firstVal(fd.rInsurancePolicy,fd.insurance_policy)],["Loss / Damage Type",firstVal(fd.rDamageType,fd.damage_type)]);
   if(hasVal(fd.rDamageEstimate)||hasVal(fd.damage_estimate))field("Estimated Damage",firstVal(fd.rDamageEstimate,fd.damage_estimate));
 }

 if(hasNarrative){
   section("Narrative");
   fullText("Incident Narrative",firstVal(fd.rNarrative,incident.narrative));
 }

 if(hasVal(fd.rCompletedBy)||hasVal(fd.completedBy)||hasVal(fd.report_completed_by)){
   section("Report Completion");
   field("Person Completing Report",firstVal(fd.rCompletedBy,fd.completedBy,fd.report_completed_by));
 }

 const hasPcrRecords=patients.length>0;
 if(hasPcrRecords){
   for(let i=0;i<patients.length;i++){
     const p=patients[i]||{};
     const careValue=String(p.care??p.careProvided??p.evaluation??"").trim().toLowerCase();
     const dispositionValue=String(p.transportDisposition||p.transport||p.disposition||"").trim().toLowerCase();
     const refusedByDisposition=/^refused/.test(dispositionValue);
     const hasSignedRefusal=!!(p.signature||p.signatureName||p.patientSignatureName) && !!(p.risksExplained||p.refusedCare||p.refusedTransport||p.refusal||p.refusalType||careValue==="no"||careValue==="false"||refusedByDisposition);
     const isRefusal=!!(p.refusalRequired||p.refusedCare||p.refusedTransport||p.minorRefusal||p.refusal||p.refusalType||careValue==="no"||careValue==="false"||refusedByDisposition||hasSignedRefusal);
     const refusalType=p.refusalType||(dispositionValue==="refused treatment/transport"?"Refused Treatment and Transport":[p.refusedCare?"Refused Care":"",p.refusedTransport?"Refused Transport":"",p.minorRefusal?"Minor Refusal":"",(!p.refusedCare&&!p.refusedTransport&&!p.minorRefusal&&(careValue==="no"||careValue==="false"))?"Care declined / not provided":""].filter(Boolean).join(", ")||"Patient Refusal");
     currentTitle="PATIENT CARE REPORT";newPage(currentTitle);
     section("Patient Care / Disposition Summary");
     twoCol(["Incident / CAD",firstVal(incident.cad,fd.rCad)],["Incident Date",dateText(firstVal(fd.rDate,incident.dispatch_time))]);
     field("Incident Location",firstVal(fd.rLocation,incident.location));
     twoCol(["Response Unit",firstVal(p.vehicle,p.assignedVehicle,p.unit,fd.responding_unit)],["Disposition",firstVal(p.transportDisposition,p.transport,p.disposition)]);
     const patientCondition=firstVal(p.status,p.patientStatus);
     if(hasVal(patientCondition))field("Patient Condition",({"Unchanged":"Remained the Same","Worse":"Worsened"})[patientCondition]||patientCondition);
     if(hasVal(p.transportAgency)||hasVal(p.transportUnit)||hasVal(p.vehicle)||hasVal(p.destination))twoCol(["Transport Agency / Unit",firstVal(p.transportAgency,p.transportUnit,p.vehicle)],["Destination",p.destination]);
     if(hasVal(p.chief)||hasVal(p.complaint))field("Chief Complaint / Reason for Response",firstVal(p.chief,p.complaint));
     if(hasVal(p.chiefOther))field("Other Chief Complaint Details",p.chiefOther);
     if(hasVal(p.injuryOther))field("Other Injury / Mechanism Details",p.injuryOther);

     if(isRefusal){
       section("Patient Refusal / Release");
       field("Refusal Type",refusalType);
       if(hasVal(p.recommendedCare)||hasVal(p.refusalRecommendations)||hasVal(p.refusedServices))field("Recommended Care / Transport",firstVal(p.recommendedCare,p.refusalRecommendations,p.refusedServices));
       if(p.signatureRefused||p.patientRefusedSignature)field("Signature Status","Patient / representative unable to sign; witness documentation follows when entered.");
       // Keep the approved refusal disclaimer and signature together as one readable block.
       const refusalDisclaimer="By signing below, I acknowledge that the recommended medical evaluation, treatment, and/or transportation was explained to me; that I was advised of the potential risks and consequences of refusing, including worsening illness or injury, permanent disability, or death; and that I had an opportunity to ask questions. I understand that the patient’s condition may worsen and that I may call 911 if the condition changes or I reconsider. I voluntarily refuse the recommended care and/or transportation.";
       const disclaimerLines=wrapLines(refusalDisclaimer,F.reg,8.4,usable-28);
       const extraRisk=firstVal(p.risksExplained,p.risksAcknowledged,p.refusalExplanation);
       const extraRiskLines=hasVal(extraRisk)&&typeof extraRisk!=="boolean"&&!/^(yes|no|true|false)$/i.test(String(extraRisk).trim())&&String(extraRisk).trim().toLowerCase()!==refusalDisclaimer.toLowerCase()?wrapLines(pretty(extraRisk),F.reg,8.1,usable-28):[];
       const signer=firstVal(p.refusalSigner,p.patientSigner,p.guardianName,p.name,"Not recorded");
       const relationship=firstVal(p.guardianRelationship,p.signerRelationship,"Patient");
       const minorPatientLines=Array.isArray(p.minorPatients)?p.minorPatients.filter(x=>hasVal(x?.name)||hasVal(x?.dob)).map(x=>[x.name,dateText(x.dob)].filter(hasVal).join(" — ")):[];
       const cardHeight=22+disclaimerLines.length*11+(extraRiskLines.length?24+extraRiskLines.length*10:0)+(minorPatientLines.length?22+minorPatientLines.length*10:0)+28+57+14+(p.signatureRefused?52:0);
       ensure(cardHeight+8);
       const cardTop=y;
       page.drawRectangle({x:m,y:cardTop-cardHeight,width:usable,height:cardHeight,color:rgb(.985,.989,.994),borderWidth:.8,borderColor:MID});
       safeDrawText(page,"REFUSAL ACKNOWLEDGMENT",{x:m+10,y:cardTop-15,font:F.bold,size:8,color:NAVY});
       safeDrawText(page,"DISCLAIMER",{x:m+10,y:cardTop-31,font:F.bold,size:7,color:SLATE});
       disclaimerLines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+10,y:cardTop-44-i*11,font:F.reg,size:8.4,color:NAVY}));
       let cardY=cardTop-44-disclaimerLines.length*11-5;
       if(extraRiskLines.length){
         safeDrawText(page,"Additional risks / recommendations",{x:m+10,y:cardY-7,font:F.bold,size:7,color:SLATE});
         extraRiskLines.forEach((ln,i)=>safeDrawText(page,ln,{x:m+10,y:cardY-19-i*10,font:F.reg,size:8.1,color:NAVY}));
         cardY-=extraRiskLines.length*10+24;
       }
       safeDrawText(page,"REFUSING PARTY",{x:m+10,y:cardY-8,font:F.bold,size:7,color:SLATE});
       safeDrawText(page,pretty(signer),{x:m+94,y:cardY-8,font:F.reg,size:8.2,color:NAVY});
       safeDrawText(page,"RELATIONSHIP",{x:m+330,y:cardY-8,font:F.bold,size:7,color:SLATE});
       safeDrawText(page,pretty(relationship),{x:m+404,y:cardY-8,font:F.reg,size:8.2,color:NAVY});
       cardY-=20;
       if(minorPatientLines.length){
         safeDrawText(page,"MINOR PATIENT(S)",{x:m+10,y:cardY-2,font:F.bold,size:7,color:SLATE});
         minorPatientLines.forEach((line,j)=>safeDrawText(page,line,{x:m+105,y:cardY-2-j*10,font:F.reg,size:8,color:NAVY}));
         cardY-=minorPatientLines.length*10+14;
       }
       safeDrawText(page,"PATIENT / GUARDIAN SIGNATURE",{x:m+10,y:cardY-2,font:F.bold,size:7,color:SLATE});
       page.drawLine({start:{x:m+10,y:cardY-42},end:{x:m+usable-10,y:cardY-42},thickness:.5,color:MID});
       const patientSignature=await embedSignature(pdf,signatureValue(p,false));
       if(patientSignature){const dims=patientSignature.scale(1);const scale=Math.min(210/dims.width,30/dims.height);page.drawImage(patientSignature,{x:m+12,y:cardY-39+(30-dims.height*scale)/2,width:dims.width*scale,height:dims.height*scale});}
       else safeDrawText(page,firstVal(p.signatureName,p.refusalSigner,p.patientSignatureName,"Signature image unavailable") ,{x:m+12,y:cardY-25,font:F.reg,size:8.5,color:NAVY});
       if(p.signatureRefused||p.patientRefusedSignature){cardY-=52;safeDrawText(page,"WITNESS",{x:m+10,y:cardY-7,font:F.bold,size:7,color:SLATE});safeDrawText(page,pretty(p.witnessName||"Not recorded"),{x:m+94,y:cardY-7,font:F.reg,size:8.2,color:NAVY});const witnessImage=await embedSignature(pdf,signatureValue(p,true));if(witnessImage){const wd=witnessImage.scale(1),ws=Math.min(190/wd.width,27/wd.height);page.drawImage(witnessImage,{x:m+12,y:cardY-42+(27-wd.height*ws)/2,width:wd.width*ws,height:wd.height*ws});}}
       y=cardTop-cardHeight-8;
     }else if(hasVal(p.dispositionNarrative)||hasVal(p.transferNarrative)||hasVal(p.patientSignatureName)||hasVal(p.signatureName)||hasVal(p.provider)||hasVal(p.signature)){
       section("Disposition / Transfer");
       if(hasVal(p.dispositionNarrative)||hasVal(p.transferNarrative))field("Disposition Narrative",firstVal(p.dispositionNarrative,p.transferNarrative));
       if(hasVal(p.patientSignatureName)||hasVal(p.signatureName)||hasVal(p.provider))twoCol(["Patient / Representative",firstVal(p.patientSignatureName,p.signatureName)],["Provider",p.provider]);
       const dispositionSignature=await embedSignature(pdf,signatureValue(p,false));if(dispositionSignature){ensure(54);section("Patient / Representative Touchpad Signature");const dd=dispositionSignature.scale(1),ds=Math.min(210/dd.width,30/dd.height);page.drawImage(dispositionSignature,{x:m+8,y:y-42+(30-dd.height*ds)/2,width:dd.width*ds,height:dd.height*ds});y-=50;}else if(hasVal(signatureValue(p,false)))field("Patient / Representative Signature","Saved signature image could not be decoded.");
     }
     section("Report Identification");
     twoCol(["Patient Record","Patient "+(i+1)+" of "+patients.length],["Completed By",firstVal(p.completedBy,p.reportCompletedBy,p.completed_by,p.completed_by_name,p._pdfReportCompletedBy,fd.rCompletedBy,fd.report_completed_by,report.completed_by,report.completed_by_name,report.report_by_name,fd.completedBy)]);
     if(Array.isArray(fd.validationAcknowledgements)&&fd.validationAcknowledgements.length)field("Required Information Acknowledged as Unavailable",fd.validationAcknowledgements);

     currentTitle="PATIENT CARE REPORT";
     section("Patient Identification");
     twoCol(["Patient",p.name],["Date of Birth",dateText(p.dob)]);
     twoCol(["Age",firstVal(p.age,(()=>{const dob=String(p.dob||"").slice(0,10),incidentDate=String(fd.rDate||incident.incident_date||incident.dispatch_time||"").slice(0,10);if(!dob||!incidentDate)return "";const b=new Date(dob+"T12:00:00"),d=new Date(incidentDate+"T12:00:00");if(Number.isNaN(b.getTime())||Number.isNaN(d.getTime()))return "";return Math.max(0,d.getFullYear()-b.getFullYear()-((d.getMonth()<b.getMonth()||(d.getMonth()===b.getMonth()&&d.getDate()<b.getDate()))?1:0))})())],["Sex",firstVal(p.gender,p.sex)]);
     if(hasVal(p.address))field("Patient Address",p.address);
     if(hasVal(p.phone)||hasVal(incident.cad)||hasVal(fd.rCad))twoCol(["Patient Phone",p.phone],["Incident / CAD",firstVal(incident.cad,fd.rCad)]);
     section("Patient Information");
     if(hasVal(p.chief)||hasVal(p.complaint))field("Chief Complaint / Reason for Response",firstVal(p.chief,p.complaint));
     if(hasVal(p.injury)||hasVal(p.complaint))field("Injury / Medical Complaint",firstVal(p.injury,p.complaint));
     if(hasVal(p.presentation))fullText("Presentation / Brief Narrative",p.presentation);
     if(hasVal(p.careNarrative))field("Treatment / Care Provided",p.careNarrative);
     else if(p.careProvided===true||p.careProvided===false||hasVal(p.evaluation))field("Care Provided",p.careProvided===true?"Care provided":p.careProvided===false?"No care provided":p.evaluation);
     const vitals=p.vitals||{};
     if(vitals && Object.keys(vitals).length){
       const rawRows=Array.isArray(vitals)?vitals:
         Object.values(vitals).some(v=>v&&typeof v==="object"&&!Array.isArray(v))?
           Object.entries(vitals).filter(([,v])=>v&&typeof v==="object"&&!Array.isArray(v)).map(([k,v])=>({reading:k,...v})):
           [vitals];
       const vitalRows=rawRows.map(v=>{
         const value=(...keys)=>firstVal(...keys.map(k=>v?.[k]));
         const rawTime=value("time","readingTime","takenAt","timestamp","reading","label");
         const timeText=rawTime===undefined||rawTime===null?"":String(rawTime).trim();
         const formattedTime=/^\d{4}$/.test(timeText)?timeText.slice(0,2)+":"+timeText.slice(2):timeText;
         return [
           formattedTime,
           value("bp","bloodPressure","blood_pressure","bloodPressureValue"),
           value("pulse","heartRate","heart_rate","hr"),
           value("resp","respiration","respirations","respiratory","respiratoryRate","respiratory_rate","rr"),
           value("spo2","SpO2","oxygenSaturation","oxygen_saturation","o2")
         ];
       }).filter(row=>row.some(hasVal));
       if(vitalRows.length){
         section("Vital Signs");
         const headers=["TIME","BP","PULSE","RESP","SpO₂"];
         const widths=Array(headers.length).fill(usable/headers.length),xs=[m];
         for(let j=0;j<widths.length;j++)xs.push(xs[j]+widths[j]);
         const drawVitalsHeader=()=>{ensure(28);page.drawRectangle({x:m,y:y-19,width:usable,height:19,color:LIGHT,borderWidth:.4,borderColor:MID});headers.forEach((h,j)=>safeDrawText(page,h,{x:xs[j]+3,y:y-12,font:F.bold,size:6.5,color:NAVY}));y-=19;};
         drawVitalsHeader();
         for(const row of vitalRows){
           const vals=row.map(v=>hasVal(v)?pretty(v):"—");
           const wrapped=vals.map((v,j)=>wrapLines(v,F.reg,7,widths[j]-6));
           const rh=Math.max(18,Math.max(...wrapped.map(a=>a.length))*8+6);
           ensure(rh+2);
           page.drawRectangle({x:m,y:y-rh,width:usable,height:rh,borderWidth:.35,borderColor:MID});
           wrapped.forEach((arr,j)=>arr.forEach((txt,k)=>safeDrawText(page,txt,{x:xs[j]+3,y:y-10-k*8,font:F.reg,size:7,color:NAVY})));
           y-=rh;
         }
         y-=4;
       }
     }
     if(hasVal(p.medicalHistory)||hasVal(p.history))field("Medical History",firstVal(p.medicalHistory,p.history));
     if(hasVal(p.medications)||hasVal(p.meds))field("Current Medications",firstVal(p.medications,p.meds));
     if(hasVal(p.allergies))field("Medical Allergies",p.allergies);
     const care=Array.isArray(p.methodsOfCare)?p.methodsOfCare:Array.isArray(p.careMethods)?p.careMethods:Array.isArray(p.methods)?p.methods:[];
     if(care.length||hasVal(p.oxygen)||hasVal(p.oxygenMethod)||hasVal(p.medicationsAdministered)||hasVal(p.medicationsGiven)||hasVal(p.interventions)||hasVal(p.procedures)||hasVal(p.patientResponse)||hasVal(p.responseToTreatment)){
       section("Treatment / Interventions");
       if(care.length)field("BLS Methods of Care",care);
       if(hasVal(p.oxygen)||hasVal(p.oxygenMethod))field("Oxygen",firstVal(p.oxygen,p.oxygenMethod));
       if(hasVal(p.medicationsAdministered)||hasVal(p.medicationsGiven))field("Medications Administered",firstVal(p.medicationsAdministered,p.medicationsGiven));
       if(hasVal(p.interventions)||hasVal(p.procedures))field("Procedures / Interventions",firstVal(p.interventions,p.procedures));
       if(hasVal(p.patientResponse)||hasVal(p.responseToTreatment))field("Patient Response",firstVal(p.patientResponse,p.responseToTreatment));
     }
     if(hasVal(p.transportDisposition)||hasVal(p.transport)||hasVal(p.disposition)||hasVal(p.transportAgency)||hasVal(p.transportUnit)||hasVal(p.destination)||hasVal(p.transportTime)||hasVal(p.transportNotes)||hasVal(p.dispositionNarrative)||hasVal(p.transferNarrative)){
       section("Disposition / Transfer Details");
       if(hasVal(p.transportDisposition)||hasVal(p.transport)||hasVal(p.disposition))field("Disposition",firstVal(p.transportDisposition,p.transport,p.disposition));
       if(hasVal(p.transportAgency)||hasVal(p.transportUnit)||hasVal(p.vehicle)||hasVal(p.destination))twoCol(["Transporting Agency / Unit",firstVal(p.transportAgency,p.transportUnit,p.vehicle)],["Destination",p.destination]);
       if(hasVal(p.transportTime))field("Transport Time",p.transportTime);
       if(hasVal(p.transportNotes)||hasVal(p.dispositionNarrative)||hasVal(p.transferNarrative))field("Transport Notes / Disposition Narrative",firstVal(p.transportNotes,p.dispositionNarrative,p.transferNarrative));
       if(hasVal(p.vehicleInfo)||hasVal(p.vehicleInsurance)||hasVal(p.insurance)||hasVal(p.equipmentUsed)||hasVal(p.equipmentReplaced)||hasVal(p.equipment))twoCol(["Vehicle / Insurance",firstVal(p.vehicleInfo,p.vehicleInsurance,p.insurance)],["Equipment Used / Replaced",firstVal(p.equipmentUsed,p.equipmentReplaced,p.equipment)]);
     }
     if(hasVal(p.narrative)||hasVal(p.comments)||hasVal(p.completedBy)||hasVal(p.reportCompletedBy)||hasVal(p.provider)||hasVal(p.crew)){
       section("Clinical Narrative / Completion");
       if(hasVal(p.narrative)||hasVal(p.comments))fullText("Narrative",firstVal(p.narrative,p.comments));
       if(hasVal(p.completedBy)||hasVal(p.reportCompletedBy)||hasVal(p.provider))field("Person Completing Report",firstVal(p.completedBy,p.reportCompletedBy,p.provider));
       if(hasVal(p.provider)||hasVal(p.crew))field("Provider / Crew",firstVal(p.provider,p.crew));
     }
     safeDrawText(page,"Patient "+(i+1)+" of "+patients.length,{x:W-m-65,y:23,font:F.bold,size:7,color:SLATE});
   }
 }

 const investigationRows=fire.flatMap(r=>{
   const d=r?.data||{};
   return [
     ["Investigation Required",d.rInvestigation],["Investigation Type",d.rInvestigationType],["Cause",d.rCause||d.cause],
     ["Origin Floor",d.rFloor||d.floor_of_origin],["Origin Room / Area",d.rRoom||d.room_type],["Arrival Condition",d.rCondition||d.condition],
     ["Damage Type",d.rDamageType||d.damage_type],["Damage Estimate",d.rDamageEstimate||d.damage_estimate],["Fire Location",d.rFireLoc||d.fire_location],
     ["Water Supply",d.rWater||d.water_supply],["Smoke Alarm Presence",d.rSmokePresence||d.smoke_alarm_presence],["Smoke Alarm Working",d.rSmokeWorking||d.smoke_alarm_working],
     ["Fire Alarm",d.rFireAlarm||d.fire_alarm],["Other Alarm",d.rOtherAlarm||d.other_alarm],["Suppression System",d.rSuppression||d.suppression_system],
     ["Cooking Fire Suppression",d.rCookingSuppression||d.cooking_suppression]
   ];
 }).filter(x=>hasVal(x[1]));
 const nerisObjects=fire.flatMap(r=>{const d=r?.data||{};const n=d.neris_investigation||d.nerisInvestigation||d.investigation_details||d.neris?.investigation;return n&&typeof n==="object"?Object.entries(n).filter(([,v])=>hasVal(v)).map(([k,v])=>[prettyKey(k),v]):[]});
 if(isFireLike && (investigationRows.length||nerisObjects.length)){
   currentTitle="NERIS INVESTIGATION DETAILS";newPage(currentTitle);
   section("Investigation");
   investigationRows.forEach(x=>field(x[0],x[1]));
   if(nerisObjects.length){section("Additional NERIS Investigation Data");nerisObjects.forEach(x=>field(x[0],x[1]));}
 }
 for(const p of pages){} // pages retained for final footer pass
 pages.forEach((pg,idx)=>{
   // Footer is drawn during page transitions; the final page needs one too.
   if(idx===pages.length-1) { page=pg;drawFooter(); }
 });
 const bytes=await pdf.save({objectsPerTick:Infinity});
 console.info("[report-pdf] incident PDF generated",{cad:String(incident?.cad||""),reportCount:Array.isArray(reports)?reports.length:0,pageCount:pdf.getPages().length,bytes:bytes.length,durationMs:Date.now()-startedAt});
 return bytes;
}

async function makeArchivePdf(kind,data){
 const pdf=await PDFDocument.create(),reg=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold),logo=await embedJfdLogoSafely(pdf),dims=logo.scaleToFit(68,48);
 const W=612,H=792,m=42,usable=W-2*m,bottom=52,N=rgb(.08,.14,.22),R=rgb(.62,.04,.04),S=rgb(.34,.39,.45),L=rgb(.94,.96,.98),M=rgb(.78,.82,.87),WHITE=rgb(1,1,1);
 let page,y,pageNo=0;const title=({staffing:"DAILY STAFFING REPORT",check:"APPARATUS CHECK REPORT",inspection:"FIRE INSPECTION REPORT",training:"TRAINING REPORT",hydrant:"HYDRANT REPORT",preplan:"PREPLAN REPORT"})[kind]||"ADMINISTRATIVE REPORT";
 const clean=v=>String(v??"").replace(/\s+/g," ").trim();
 const show=v=>{if(v===null||v===undefined||clean(v)==="")return "—";if(typeof v==="boolean")return v?"Yes":"No";if(Array.isArray(v))return v.map(show).filter(z=>z!=="—").join(", ")||"—";if(typeof v==="object")return Object.entries(v).filter(([,z])=>z!=null&&clean(z)!=="").map(([k,z])=>k.replace(/[_-]/g," ")+": "+show(z)).join(" • ")||"—";return clean(v);};
 const lines=(v,font,size,max)=>{let out=[],line="";for(const word of String(v??"—").split(/\s+/)){const test=line?line+" "+word:word;if(line&&font.widthOfTextAtSize(test,size)>max){out.push(line);line=word;}else line=test;}if(line)out.push(line);return out.length?out:["—"];};
 const footer=()=>{page.drawLine({start:{x:m,y:35},end:{x:W-m,y:35},thickness:.6,color:M});safeDrawText(page,"JFD RMS • Jasper Fire Department",{x:m,y:22,font:reg,size:7,color:S});safeDrawText(page,"Page "+pageNo,{x:W-m-42,y:22,font:reg,size:7,color:S});};
 const fresh=()=>{page=pdf.addPage([W,H]);pageNo++;page.drawImage(logo,{x:m,y:H-60+(48-dims.height)/2,width:dims.width,height:dims.height});safeDrawText(page,"JASPER FIRE DEPARTMENT",{x:m+82,y:H-27,font:bold,size:15,color:N});safeDrawText(page,"10 18th Street East · Jasper, Alabama 35501 · 205-221-8509",{x:m+82,y:H-41,font:reg,size:7.5,color:S});safeDrawText(page,title,{x:m+82,y:H-56,font:bold,size:10,color:R});page.drawLine({start:{x:m,y:H-70},end:{x:W-m,y:H-70},thickness:1,color:M});y=H-91;};
 const ensure=h=>{if(y-h<bottom){footer();fresh();}};
 const section=t=>{ensure(30);page.drawRectangle({x:m,y:y-20,width:usable,height:22,color:L,borderWidth:.5,borderColor:M});safeDrawText(page,String(t).toUpperCase(),{x:m+8,y:y-14,font:bold,size:8.2,color:N});y-=29;};
 const field=(k,v)=>{const ls=lines(show(v),reg,8.2,usable-150),h=Math.max(21,ls.length*11+7);ensure(h+2);safeDrawText(page,k,{x:m+7,y:y-12,font:bold,size:7.4,color:S});ls.forEach((z,i)=>safeDrawText(page,z,{x:m+148,y:y-12-i*11,font:reg,size:8.2,color:N}));page.drawLine({start:{x:m,y:y-h},end:{x:m+usable,y:y-h},thickness:.35,color:M});y-=h;};
 const two=(a,b)=>{const gap=12,col=(usable-gap)/2,lw=86,arr=[{x:m,k:a[0],v:a[1]},{x:m+col+gap,k:b[0],v:b[1]}].map(q=>({...q,ls:lines(show(q.v),reg,7.8,col-lw-12)}));const h=Math.max(21,...arr.map(q=>q.ls.length*10+7));ensure(h+3);arr.forEach(q=>{page.drawRectangle({x:q.x,y:y-h,width:col,height:h,borderWidth:.35,borderColor:M});safeDrawText(page,q.k,{x:q.x+6,y:y-12,font:bold,size:6.9,color:S});q.ls.forEach((z,i)=>safeDrawText(page,z,{x:q.x+lw,y:y-12-i*10,font:reg,size:7.8,color:N}));});y-=h+3;};
 const x=data||{};fresh();
 if(kind==="training"){
  section("Training information");two(["Training date",date(x.training_date)],["Record type",x.record_type==="daily"?"Scheduled Daily Training":"Additional Training Event"]);two(["Shift",x.shift?x.shift+" Shift":"—"],["Category",x.category]);field("Subject",x.subject);field("Lesson / Course",x.lesson);two(["Start time",time(x.start_time)],["End time",time(x.end_time)]);
  const mins=v=>{const q=String(v||"").match(/^(\d{1,2}):(\d{2})/);return q?+q[1]*60+(+q[2]):NaN;},st=mins(x.start_time),en=mins(x.end_time);
  two(["Total hours",Number.isFinite(st)&&Number.isFinite(en)?Math.max(0,(en-st)/60).toFixed(2):"0.00"],["Location",x.location]);field("Instructor",x.instructor);field("Training description",x.description);if(x.notes){section("Additional notes");field("Notes",x.notes);}
  section("Completion and officer sign-off");two(["Status",x.signed_at?"Completed / signed":"Draft"],["Officer sign-off",x.signed_by_name]);field("Signed at",x.signed_at?date(x.signed_at)+" "+time(x.signed_at):"—");
  section("Personnel attendance");const attendees=Array.isArray(x.training_attendees)?x.training_attendees:[];
  if(!attendees.length)field("Attendance","No personnel recorded.");
  else{const widths=[usable*.55,usable*.2,usable*.25],xs=[m,m+usable*.55,m+usable*.75],head=23;ensure(head+2);page.drawRectangle({x:m,y:y-head,width:usable,height:head,color:N});["Personnel","Shift","Training hours"].forEach((z,i)=>safeDrawText(page,z,{x:xs[i]+7,y:y-15,font:bold,size:7.5,color:WHITE}));y-=head;
   attendees.forEach(q=>{const nm=q.personnel_name||[q.personnel?.first_name,q.personnel?.last_name].filter(Boolean).join(" ")||"Personnel",vals=[nm,q.shift_at_training||"—",Number(q.hours||0).toFixed(2)],ls=vals.map((v,i)=>lines(v,reg,8,widths[i]-14)),h=Math.max(24,Math.max(...ls.map(z=>z.length))*10+9);ensure(h+2);page.drawRectangle({x:m,y:y-h,width:usable,height:h,borderWidth:.4,borderColor:M});ls.forEach((z,i)=>z.forEach((line,j)=>safeDrawText(page,line,{x:xs[i]+7,y:y-14-j*10,font:reg,size:8,color:N})));y-=h;});
  }
 }else if(kind==="check"){
  section("Apparatus check information");two(["Apparatus",x.apparatus_name||"Apparatus"],["Performed by",x.inspector_name||"Name not recorded"]);two(["Check date",date(x.check_date)],["Check time",time(x.check_time)]);
  const catalog=new Map((x.checklist_items||[]).map(q=>[String(q.item_id),q])),raw=x.checklist||{},entries=Array.isArray(raw)?raw:Object.entries(raw).filter(([k])=>/^\d+$/.test(k)).map(([item_id,status])=>({item_id,status,notes:raw[item_id+"_notes"]||""})),details=entries.map(q=>{const z=catalog.get(String(q.item_id||q.id||""))||{};return {...q,item_text:q.item_text||q.label||z.item_text||"Checklist item",category:q.category||z.category||"",status:String(q.status||q.value||"").toLowerCase(),notes:q.notes||raw[String(q.item_id||q.id||"")+"_notes"]||""};}),attention=details.filter(q=>(q.status.includes("attention")||q.status.includes("issue"))&&!q.status.includes("resolved")&&!q.status.includes("fixed")),resolved=details.filter(q=>q.status.includes("resolved")||q.status.includes("fixed"));
  field("Result",attention.length?"Items need attention":resolved.length?"Issues found and resolved":"All items checked OK");if(attention.length){section("Items needing attention");attention.forEach(q=>field(q.category?q.category+" — "+q.item_text:q.item_text,q.notes||q.status));}if(resolved.length){section("Issues found and resolved");resolved.forEach(q=>field(q.category?q.category+" — "+q.item_text:q.item_text,q.notes||q.status));}if(x.notes)field("Additional notes",x.notes);
 }else{
  section("Report information");for(const [k,v] of Object.entries(x)){if(v==null||v==="")continue;if(["training_attendees","checklist_items","checklist"].includes(k))continue;if(Array.isArray(v)||typeof v==="object"){section(k.replace(/[_-]/g," "));field("Details",JSON.stringify(v,null,2));}else field(k.replace(/[_-]/g," "),v);}
  if(kind==="staffing"&&Array.isArray(x.assignments)){section("Personnel assignments");x.assignments.forEach((q,i)=>field(q.personnel_name||"Assignment "+(i+1),[q.station,q.apparatus_name,q.shift].filter(Boolean).join(" · ")));}
  if(kind==="hydrant"&&Array.isArray(x.hydrants)){section("Hydrant details");x.hydrants.forEach((q,i)=>field(q.hydrant_number||"Hydrant "+(i+1),JSON.stringify(q)));}
 }
 footer();return pdf.save({objectsPerTick:Infinity});
}
function crc32(buf){let table=crc32.table;if(!table){table=crc32.table=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);table[n]=c>>>0;}}let crc=0xffffffff;for(const b of buf)crc=table[(crc^b)&255]^(crc>>>8);return(crc^0xffffffff)>>>0;}
function zipStore(entries){const locals=[],central=[];let offset=0;for(const entry of entries){const name=Buffer.from(String(entry.name),"utf8"),data=Buffer.from(entry.data),crc=crc32(data),lh=Buffer.alloc(30);lh.writeUInt32LE(0x04034b50,0);lh.writeUInt16LE(20,4);lh.writeUInt16LE(0x800,6);lh.writeUInt32LE(crc,14);lh.writeUInt32LE(data.length,18);lh.writeUInt32LE(data.length,22);lh.writeUInt16LE(name.length,26);locals.push(lh,name,data);const ch=Buffer.alloc(46);ch.writeUInt32LE(0x02014b50,0);ch.writeUInt16LE(20,4);ch.writeUInt16LE(20,6);ch.writeUInt16LE(0x800,8);ch.writeUInt32LE(crc,16);ch.writeUInt32LE(data.length,20);ch.writeUInt32LE(data.length,24);ch.writeUInt16LE(name.length,28);ch.writeUInt32LE(offset,42);central.push(ch,name);offset+=lh.length+name.length+data.length;}const body=Buffer.concat(locals),cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(body.length,16);return Buffer.concat([body,cd,end]);}
async function makeIncidentPdfs(incident,reports){const out=[];for(let i=0;i<reports.length;i++){const r=reports[i],pdf=await makePdf(incident,[r]),kind=r?.data?.rUnifiedIncidentReport?"Incident Report":r?.data?.rUnifiedIncidentReport?"Incident Report":String(r?.report_type||"").startsWith("pcr_")?"Patient Care Report":"Fire Incident Report";out.push({pdf,name:String(i+1).padStart(2,"0")+"_"+kind.replace(/[^A-Za-z0-9_-]+/g,"_")+".pdf"});}return out;}

async function makeCombinedIncidentPdf(incident,reports){
 const list=Array.isArray(reports)?reports:[];
 // A unified sandbox incident report already assembles its PCR pages. Render
 // the package once so legacy fire/PCR records do not create duplicate covers.
 if(list.some(r=>r?.data?.sandboxRecord)){
  const bytes=await makePdf(incident,list);
  return bytes;
 }
 const combined=await PDFDocument.create();
 for(const report of list){
  const bytes=await makePdf(incident,[report]);
  const source=await PDFDocument.load(bytes);
  const pages=await combined.copyPages(source,source.getPageIndices());
  pages.forEach(page=>combined.addPage(page));
 }
 return combined.save({objectsPerTick:Infinity});
}

export default async function handler(req,res){
 if(req.method!=="POST")return res.status(405).json({ok:false,error:"Method not allowed"});
 try{
  const body=typeof req.body==="string"?JSON.parse(req.body):req.body||{};
  const pdfAccess=await requirePdfAccess(req,body);
  if(pdfAccess?.incident){body.incident=pdfAccess.incident;body.reports=pdfAccess.reports;}
  if(body.archiveType){
    const pdf=await makeArchivePdf(body.archiveType,body.archiveData||{});
    if(body.action==="email"){
      const key=String(process.env.BREVO_API_KEY||""),from=String(process.env.BREVO_FROM_EMAIL||"");
      if(!key||!from)return res.status(503).json({ok:false,error:"Report email is not configured in Vercel."});
      const b64=Buffer.from(pdf).toString("base64"),name="JFD "+String(body.archiveType||"report")+" report.pdf";
      const archiveRecipients={staffing:["fireclerk@jaspercity.com"],check:["deputyfirechief@jaspercity.com"],training:["jfdtraining@jaspercity.com"],hydrant:["jfdtraining@jaspercity.com"],inspection:["deputyfirechief@jaspercity.com"]};
      const recipients=archiveRecipients[String(body.archiveType||"").toLowerCase()]||["firechief@jaspercity.com"];
      const emailCtl=new AbortController();const emailTimer=setTimeout(()=>emailCtl.abort(),30000);let er;try{er=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":key,"Content-Type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{email:from,name:"Jasper Fire Department"},to:recipients.map(email=>({email})),subject:"JFD "+String(body.archiveType||"Report")+" Report",textContent:"Attached is a Jasper Fire Department report generated by JFD RMS.",attachment:[{content:b64,name}]}),signal:emailCtl.signal})}finally{clearTimeout(emailTimer)}
      if(!er.ok)return res.status(502).json({ok:false,error:"Report email failed."});return res.status(200).json({ok:true});
    }
    res.setHeader("Cache-Control","no-store, no-cache, must-revalidate");res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Length",String(pdf.length));res.setHeader("Content-Disposition",'attachment; filename="JFD Administrative Report.pdf"');return res.status(200).end(Buffer.from(pdf));
  }
  const incident=body.incident||{},reports=Array.isArray(body.reports)?body.reports:[];
  if(body.action==="download_incident"){
    if(!reports.length)return res.status(400).json({ok:false,error:"No saved reports are available for this incident."});
    const pdf=await makeCombinedIncidentPdf(incident,reports);
    const safeCad=String(incident.cad||"incident").replace(/[^A-Za-z0-9_-]+/g,"_");
    res.setHeader("Cache-Control","no-store, no-cache, must-revalidate");res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Length",String(pdf.length));res.setHeader("Content-Disposition",'attachment; filename="'+safeCad+' - JFD Incident Package.pdf"');
    return res.status(200).end(Buffer.from(pdf));
  }
  if(body.action==="email_incident"){
    if(!reports.length)return res.status(400).json({ok:false,error:"No saved reports are available for this incident."});
    const pdf=await makeCombinedIncidentPdf(incident,reports),key=String(process.env.BREVO_API_KEY||""),from=String(process.env.BREVO_FROM_EMAIL||"");
    const to=Array.isArray(body.to)?body.to.filter(Boolean):body.to?[body.to]:["firechief@jaspercity.com"];
    if(!key||!from)return res.status(503).json({ok:false,error:"Report email is not configured in Vercel."});
    const safeCad=String(incident.cad||"incident").replace(/[^A-Za-z0-9_-]+/g,"_"),name=safeCad+" - JFD Incident Package.pdf";
    const emailCtl=new AbortController(),emailTimer=setTimeout(()=>emailCtl.abort(),30000);let er;
    try{er=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":key,"Content-Type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{email:from,name:"Jasper Fire Department"},to:to.map(email=>({email})),subject:"Jasper Fire Department Incident Package"+(incident.cad?" - "+incident.cad:""),textContent:"Attached is the combined Jasper Fire Department incident PDF. Each saved report, including Patient Care Reports, appears on its own pages in the same PDF.",attachment:[{content:Buffer.from(pdf).toString("base64"),name}]}),signal:emailCtl.signal})}
    catch(e){return res.status(502).json({ok:false,error:"Incident PDF email request failed.",details:e?.message||String(e)})}
    finally{clearTimeout(emailTimer)}
    const et=await er.text();let ed;try{ed=JSON.parse(et)}catch{ed={raw:et}};if(!er.ok)return res.status(502).json({ok:false,error:"Incident PDF email failed.",details:ed});
    return res.status(200).json({ok:true,email_id:ed?.messageId||null});
  }
  if(body.action==="download_all"){
    if(!reports.length)return res.status(400).json({ok:false,error:"No saved reports are available for this incident."});
    const generated=await makeIncidentPdfs(incident,reports),zip=zipStore(generated.map(x=>({name:x.name,data:x.pdf})));
    const safeCad=String(incident.cad||"incident").replace(/[^A-Za-z0-9_-]+/g,"_");
    res.setHeader("Cache-Control","no-store, no-cache, must-revalidate");res.setHeader("Content-Type","application/zip");res.setHeader("Content-Length",String(zip.length));res.setHeader("Content-Disposition",'attachment; filename="'+safeCad+' - JFD Incident Reports.zip"');
    return res.status(200).end(zip);
  }
  if(body.action==="email_all"){
    if(!reports.length)return res.status(400).json({ok:false,error:"No saved reports are available for this incident."});
    const generated=await makeIncidentPdfs(incident,reports),key=String(process.env.BREVO_API_KEY||""),from=String(process.env.BREVO_FROM_EMAIL||"");
    const to=Array.isArray(body.to)?body.to.filter(Boolean):body.to?[body.to]:["firechief@jaspercity.com"];
    if(!key||!from)return res.status(503).json({ok:false,error:"Report email is not configured in Vercel."});
    const attachments=generated.map(x=>({content:Buffer.from(x.pdf).toString("base64"),name:x.name}));
    const emailCtl=new AbortController(),emailTimer=setTimeout(()=>emailCtl.abort(),30000);let er;
    try{er=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":key,"Content-Type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{email:from,name:"Jasper Fire Department"},to:to.map(email=>({email})),subject:"Jasper Fire Department Incident Reports"+(incident.cad?" - "+incident.cad:""),textContent:"Attached are all Jasper Fire Department report PDFs for this incident. Each report is attached as a separate PDF.",attachment:attachments}),signal:emailCtl.signal})}catch(e){return res.status(502).json({ok:false,error:"Report email request failed.",details:e?.message||String(e)})}finally{clearTimeout(emailTimer)}
    const et=await er.text();let ed;try{ed=JSON.parse(et)}catch{ed={raw:et}};if(!er.ok)return res.status(502).json({ok:false,error:"Report email failed.",details:ed});
    return res.status(200).json({ok:true,email_id:ed?.messageId||null});
  }
  const pdf=await makePdf(incident,reports);
  if(body.action==="email"){
    const key=String(process.env.BREVO_API_KEY||""),from=String(process.env.BREVO_FROM_EMAIL||"");
    const to=Array.isArray(body.to)?body.to.filter(Boolean):body.to?[body.to]:["firechief@jaspercity.com"];
    if(!key||!from)return res.status(503).json({ok:false,error:"Report email is not configured in Vercel."});
    const b64=Buffer.from(pdf).toString("base64"),subject="Jasper Fire Department Incident Report"+(incident.cad?" - "+incident.cad:"");
    const emailCtl=new AbortController(),emailTimer=setTimeout(()=>emailCtl.abort(),30000);let er;
    try{er=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":key,"Content-Type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{email:from,name:"Jasper Fire Department"},to:to.map(email=>({email})),subject,textContent:"Attached is the Jasper Fire Department incident report generated by JFD RMS.",attachment:[{content:b64,name:(incident.cad||"incident")+" - JFD Report.pdf"}]}),signal:emailCtl.signal})}
    catch(e){return res.status(502).json({ok:false,error:"Report email request failed.",details:e?.message||String(e)})}
    finally{clearTimeout(emailTimer)}
    const et=await er.text();let ed;try{ed=JSON.parse(et)}catch{ed={raw:et}};if(!er.ok)return res.status(502).json({ok:false,error:"Report email failed.",details:ed});
    return res.status(200).json({ok:true,email_id:ed?.messageId||null});
  }
  res.setHeader("Cache-Control","no-store, no-cache, must-revalidate");res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Length",String(pdf.length));res.setHeader("Content-Disposition",'attachment; filename="JFD Incident Report.pdf"');
  return res.status(200).end(Buffer.from(pdf));
 }
 catch(e){console.error("JFD report PDF error",e);return res.status(500).json({ok:false,error:e?.message||"Report generation failed"})}
}