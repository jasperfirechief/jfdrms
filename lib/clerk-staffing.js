const SUPABASE_URL="https://audgtwcctdoiptuekqvn.supabase.co";
const PUBLISHABLE_KEY="sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz";
const SERVICE_KEY=process.env.SUPABASE_SERVICE_ROLE_KEY;

async function supa(path){
  const r=await fetch(SUPABASE_URL+"/rest/v1/"+path,{headers:{apikey:SERVICE_KEY,Authorization:"Bearer "+SERVICE_KEY}});
  const raw=await r.text();let data;try{data=raw?JSON.parse(raw):null}catch{data=raw}
  if(!r.ok)throw new Error(data?.message||data?.details||data?.hint||String(data||"Database request failed."));
  return data;
}
async function authenticate(req){
  const token=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
  if(!token)throw Object.assign(new Error("Sign in required."),{status:401});
  const r=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:PUBLISHABLE_KEY,Authorization:"Bearer "+token}});
  if(!r.ok)throw Object.assign(new Error("Invalid session."),{status:401});
  const user=await r.json(),rows=await supa("users?select=app_role,active&user_id=eq."+encodeURIComponent(user.id)),profile=rows?.[0];
  if(!profile?.active||profile.app_role!=="clerk")throw Object.assign(new Error("Clerk access required."),{status:403});
  return user;
}
const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||""));
function applyApprovedSwapOverlay(assignments,events){
  const rows=(assignments||[]).map(a=>({...a,daily_personnel_assignments:[...(a.daily_personnel_assignments||[])]}));
  for(const event of events||[]){
    if(event.event_type!=="swap"||!event.personnel_id||!event.replacement_personnel_id)continue;
    const originalId=Number(event.personnel_id),replacementId=Number(event.replacement_personnel_id);
    const source=rows.find(a=>(a.daily_personnel_assignments||[]).some(p=>Number(p.personnel_id)===originalId));
    const original=source?.daily_personnel_assignments?.find(p=>Number(p.personnel_id)===originalId);
    const replacement=event.replacement||null;
    if(!source||!original||!replacement)continue;
    const stationId=Number(event.station_id||source.station_id),apparatusId=Number(event.apparatus_id||source.apparatus_id);
    const target=rows.find(a=>Number(a.station_id)===stationId&&Number(a.apparatus_id)===apparatusId)||source;
    if(rows.some(a=>(a.daily_personnel_assignments||[]).some(p=>Number(p.personnel_id)===replacementId)))continue;
    if(event.is_full_shift)source.daily_personnel_assignments=source.daily_personnel_assignments.filter(p=>Number(p.personnel_id)!==originalId);
    const substitute={...original,personnel_id:replacementId,personnel:{...replacement,id:replacementId},swap_replacement:true,swap_original_id:originalId};
    if(!event.is_full_shift){substitute.scheduled_start_time=event.start_time||original.scheduled_start_time;substitute.scheduled_end_time=event.end_time||original.scheduled_end_time;}
    target.daily_personnel_assignments.push(substitute);
  }
  return rows;
}
async function proxyClerkStaffingToRms(req,res){
  const authorization=String(req.headers.authorization||"").trim();
  if(!authorization.toLowerCase().startsWith("bearer ")||!authorization.slice(7).trim())return res.status(401).json({error:"Sign in required."});
  const url=new URL("https://jfdrms.vercel.app/api/daily-report-email");
  url.searchParams.set("action","clerk_staffing");
  for(const key of ["view","from","to","date","shift"]){
    const value=req.query?.[key];
    if(value!==undefined&&value!==null)url.searchParams.set(key,String(Array.isArray(value)?value[0]:value));
  }
  const headers={Authorization:authorization,Accept:"application/json"};
  const bypass=String(process.env.JFD_RMS_PROXY_BYPASS_SECRET||"").trim();
  if(bypass)headers["x-vercel-protection-bypass"]=bypass;
  const upstream=await fetch(url.toString(),{method:"GET",headers});
  const raw=await upstream.text();let body={};
  try{body=raw?JSON.parse(raw):{}}catch{body={error:"The RMS staffing service returned an unreadable response."};}
  if(!upstream.ok)return res.status(upstream.status).json({error:body?.error||"Unable to load the staffing calendar."});
  return res.status(200).json(body);
}
export async function handleClerkStaffing(req,res){
  try{
    if(req.method!=="GET")return res.status(405).json({error:"Method not allowed."});
    if(!SERVICE_KEY)return await proxyClerkStaffingToRms(req,res);
    await authenticate(req);
    const action=String(req.query?.view||"");
    if(action==="month"){
      const from=String(req.query?.from||""),to=String(req.query?.to||"");
      if(!validDate(from)||!validDate(to)||from>to)return res.status(400).json({error:"A valid date range is required."});
      const rows=await supa("daily_staffing?select=staffing_id,staffing_date,shift&staffing_date=gte."+encodeURIComponent(from)+"&staffing_date=lte."+encodeURIComponent(to)+"&order=staffing_date");
      const ids=rows.map(x=>x.staffing_id).filter(Boolean);
      if(!ids.length)return res.status(200).json({rows:rows.map(row=>({...row,assignments:[],events:[],event_count:0}))});
      const [rawAssignments,rawEvents]=await Promise.all([
        supa("daily_app_assignments?select=staffing_id,station_id,apparatus_id,daily_personnel_assignments:daily_personnel_assignments!daily_personnel_assignments_apparatus_assignment_id_fkey(personnel_id,assignment_role,scheduled_start_time,scheduled_end_time,personnel(id,first_name,last_name,role))&staffing_id=in.("+ids.join(",")+")"),
        supa("daily_staffing_events?select=event_id,staffing_id,event_type,leave_type,effective_date,leave_start_date,leave_end_date,notes,station_id,apparatus_id,personnel_id,replacement_personnel_id,is_full_shift,start_time,end_time,person:personnel!daily_staffing_events_personnel_id_fkey(id,first_name,last_name,role),replacement:personnel!daily_staffing_events_replacement_personnel_id_fkey(id,first_name,last_name,role)&staffing_id=in.("+ids.join(",")+")&order=created_at")
      ]);
      return res.status(200).json({rows:rows.map(row=>{
        const events=(rawEvents||[]).filter(x=>Number(x.staffing_id)===Number(row.staffing_id)&&x.person?.role!=="clerk"&&x.replacement?.role!=="clerk");
        const assignments=(rawAssignments||[]).filter(x=>Number(x.staffing_id)===Number(row.staffing_id)).map(x=>({...x,daily_personnel_assignments:(x.daily_personnel_assignments||[]).filter(p=>p.personnel?.role!=="clerk")}));
        return {...row,assignments:applyApprovedSwapOverlay(assignments,events),events,event_count:events.length};
      })});
    }
    if(action==="detail"){
      const date=String(req.query?.date||""),shift=String(req.query?.shift||"");
      if(!validDate(date)||!["A","B","C"].includes(shift))return res.status(400).json({error:"A valid date and shift are required."});
      const [staffing,stations,apparatus]=await Promise.all([
        // Fetch by date first, then normalize the shift in JavaScript. This avoids
        // silently missing an existing row because of a stored shift value's casing/whitespace.
        supa("daily_staffing?select=staffing_id,staffing_date,shift&staffing_date=eq."+encodeURIComponent(date)),
        supa("stations?select=station_id,station_name&active=eq.true&order=station_id"),
        supa("apparatus?select=apparatus_id,unit_number,apparatus_type&active=eq.true&order=apparatus_id")
      ]);
      const record=(staffing||[]).find(x=>String(x.shift||"").trim().toUpperCase()===shift)||null;
      if(!record)return res.status(200).json({staffing:null,stations,apparatus,assignments:[],events:[]});
      const [rawAssignments,rawEvents]=await Promise.all([
        supa("daily_app_assignments?select=station_id,apparatus_id,daily_personnel_assignments:daily_personnel_assignments!daily_personnel_assignments_apparatus_assignment_id_fkey(personnel_id,assignment_role,scheduled_start_time,scheduled_end_time,personnel(id,first_name,last_name,role))&staffing_id=eq."+record.staffing_id),
        supa("daily_staffing_events?select=event_id,event_type,leave_type,effective_date,leave_start_date,leave_end_date,notes,station_id,apparatus_id,personnel_id,replacement_personnel_id,is_full_shift,start_time,end_time,person:personnel!daily_staffing_events_personnel_id_fkey(first_name,last_name,role),replacement:personnel!daily_staffing_events_replacement_personnel_id_fkey(id,first_name,last_name,role)&staffing_id=eq."+record.staffing_id+"&order=created_at")
      ]);
      const events=(rawEvents||[]).filter(x=>x.person?.role!=="clerk"&&x.replacement?.role!=="clerk");
      const baseAssignments=(rawAssignments||[]).map(x=>({...x,daily_personnel_assignments:(x.daily_personnel_assignments||[]).filter(p=>p.personnel?.role!=="clerk")}));
      const assignments=applyApprovedSwapOverlay(baseAssignments,events);
      return res.status(200).json({staffing:record,stations,apparatus,assignments,events});
    }
    return res.status(400).json({error:"Unknown staffing viewer action."});
  }catch(error){return res.status(error.status||500).json({error:error.message||"Unable to load staffing."});}
}
