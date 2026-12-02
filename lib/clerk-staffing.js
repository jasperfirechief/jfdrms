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
function complete(rows,stations){
  const required=(stations||[]).map(x=>Number(x.station_id)).filter(Number.isFinite);
  if(!Array.isArray(rows)||!required.length)return false;
  return required.every(stationId=>{
    const units=rows.filter(x=>Number(x.station_id)===stationId);
    return units.length>0&&units.some(x=>(x.daily_personnel_assignments||[]).filter(p=>p.personnel?.role!=="clerk").length>=2);
  });
}
export async function handleClerkStaffing(req,res){
  try{
    if(req.method!=="GET")return res.status(405).json({error:"Method not allowed."});
    if(!SERVICE_KEY)throw new Error("Staffing viewer is not configured.");
    await authenticate(req);
    const action=String(req.query?.view||"");
    if(action==="month"){
      const from=String(req.query?.from||""),to=String(req.query?.to||"");
      if(!validDate(from)||!validDate(to)||from>to)return res.status(400).json({error:"A valid date range is required."});
      const rows=await supa("daily_staffing?select=staffing_id,staffing_date,shift,completed_at,completed_by_name&staffing_date=gte."+encodeURIComponent(from)+"&staffing_date=lte."+encodeURIComponent(to)+"&order=staffing_date");
      const ids=rows.map(x=>x.staffing_id).filter(Boolean);
      if(!ids.length)return res.status(200).json({rows:rows.map(row=>({...row,complete:false,event_count:0}))});
      const [assignments,events,activeStations]=await Promise.all([
        supa("daily_app_assignments?select=staffing_id,station_id,apparatus_id,daily_personnel_assignments(assignment_role,personnel(role))&staffing_id=in.("+ids.join(",")+")"),
        supa("daily_staffing_events?select=staffing_id,event_type,person:personnel!daily_staffing_events_personnel_id_fkey(role),replacement:personnel!daily_staffing_events_replacement_personnel_id_fkey(role)&staffing_id=in.("+ids.join(",")+")"),
        supa("stations?select=station_id&active=eq.true&order=station_id")
      ]);
      return res.status(200).json({rows:rows.map(row=>{
        const crew=(assignments||[]).filter(x=>Number(x.staffing_id)===Number(row.staffing_id));
        return {...row,complete:complete(crew,activeStations),event_count:(events||[]).filter(x=>Number(x.staffing_id)===Number(row.staffing_id)&&x.person?.role!=="clerk"&&x.replacement?.role!=="clerk").length};
      })});
    }
    if(action==="detail"){
      const date=String(req.query?.date||""),shift=String(req.query?.shift||"");
      if(!validDate(date)||!["A","B","C"].includes(shift))return res.status(400).json({error:"A valid date and shift are required."});
      const [staffing,stations,apparatus]=await Promise.all([
        supa("daily_staffing?select=staffing_id,staffing_date,shift,completed_at,completed_by_name&staffing_date=eq."+encodeURIComponent(date)+"&shift=eq."+shift),
        supa("stations?select=station_id,station_name&active=eq.true&order=station_id"),
        supa("apparatus?select=apparatus_id,unit_number,apparatus_type&active=eq.true&order=apparatus_id")
      ]);
      const record=staffing?.[0]||null;
      if(!record)return res.status(200).json({staffing:null,stations,apparatus,assignments:[],events:[]});
      const [rawAssignments,rawEvents]=await Promise.all([
        supa("daily_app_assignments?select=station_id,apparatus_id,daily_personnel_assignments(assignment_role,scheduled_start_time,scheduled_end_time,personnel(first_name,last_name,role))&staffing_id=eq."+record.staffing_id),
        supa("daily_staffing_events?select=event_id,event_type,leave_type,effective_date,leave_start_date,leave_end_date,notes,station_id,apparatus_id,person:personnel!daily_staffing_events_personnel_id_fkey(first_name,last_name,role),replacement:personnel!daily_staffing_events_replacement_personnel_id_fkey(first_name,last_name,role)&staffing_id=eq."+record.staffing_id+"&order=created_at")
      ]);
      const assignments=(rawAssignments||[]).map(x=>({...x,daily_personnel_assignments:(x.daily_personnel_assignments||[]).filter(p=>p.personnel?.role!=="clerk")}));
      const events=(rawEvents||[]).filter(x=>x.person?.role!=="clerk"&&x.replacement?.role!=="clerk");
      return res.status(200).json({staffing:record,stations,apparatus,assignments,events});
    }
    return res.status(400).json({error:"Unknown staffing viewer action."});
  }catch(error){return res.status(error.status||500).json({error:error.message||"Unable to load staffing."});}
}
