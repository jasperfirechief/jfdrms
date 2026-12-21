const SUPABASE_URL="https://audgtwcctdoiptuekqvn.supabase.co";
const SUPABASE_ANON_KEY="sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz";
const SUPABASE_SERVICE_KEY=process.env.SUPABASE_SERVICE_ROLE_KEY;
const RECIPIENT="fireclerk@jaspercity.com";
async function supa(path,options={}){
  const response=await fetch(SUPABASE_URL+"/rest/v1/"+path,{...options,headers:{apikey:SUPABASE_SERVICE_KEY,Authorization:"Bearer "+SUPABASE_SERVICE_KEY,"Content-Type":"application/json",Prefer:"return=representation",...(options.headers||{})}});
  const raw=await response.text();let data;try{data=raw?JSON.parse(raw):null;}catch{data=raw;}
  if(!response.ok)throw new Error(data?.message||"Supabase request failed ("+response.status+").");
  return data;
}
function dateText(value){if(!value)return"Not recorded";const d=new Date(value+"T12:00:00");return Number.isNaN(d.getTime())?value:d.toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"long",day:"numeric",year:"numeric"});}
function timeText(full,start,end){return full?"Full 24-hour shift":String(start||"").slice(0,5)+"–"+String(end||"").slice(0,5);}
function hoursText(minutes){return (Number(minutes||0)/60).toFixed(2)+" hours";}
export default async function handler(req,res){
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed."});}
  try{
    if(!SUPABASE_SERVICE_KEY||!process.env.BREVO_API_KEY||!process.env.BREVO_FROM_EMAIL)throw new Error("Email service is not configured.");
    const token=String(req.headers.authorization||"").replace(/^Bearer\\s+/i,"");if(!token)return res.status(401).json({error:"Sign in required."});
    const auth=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:SUPABASE_ANON_KEY,Authorization:"Bearer "+token}});
    if(!auth.ok)return res.status(401).json({error:"Invalid session."});
    const user=await auth.json();const profiles=await supa("users?select=app_role,active&user_id=eq."+encodeURIComponent(user.id));
    if(!profiles?.[0]?.active||profiles[0].app_role!=="admin")return res.status(403).json({error:"Administrator approval is required."});
    const swapId=String(req.body?.swap_id||"");if(!/^[0-9a-f-]{36}$/i.test(swapId))return res.status(400).json({error:"A valid swap ID is required."});
    const rows=await supa("shift_swap_requests?select=*&swap_id=eq."+encodeURIComponent(swapId)+"&status=eq.approved");
    const swap=rows?.[0];if(!swap)return res.status(409).json({error:"The shift swap is not approved."});
    if(swap.approval_email_status==="sent")return res.status(200).json({ok:true,already_sent:true});
    const claimed=await supa("shift_swap_requests?swap_id=eq."+encodeURIComponent(swapId)+"&status=eq.approved&approval_email_status=eq.not_sent",{method:"PATCH",body:JSON.stringify({approval_email_status:"sending",approval_email_started_at:new Date().toISOString(),approval_email_error:null})});
    if(!claimed?.length)return res.status(409).json({error:"The notification is already being processed or has already been attempted. No duplicate email was sent."});
    try{
      const ids=[swap.member_one_id,swap.member_two_id].map(Number);
      const people=await supa("personnel?select=id,first_name,last_name&id=in.("+ids.join(",")+")");
      const name=id=>{const p=people.find(x=>Number(x.id)===Number(id));return p?[p.first_name,p.last_name].filter(Boolean).join(" "):"Unknown member";};
      const approvedAt=swap.approved_at||swap.reviewed_at||new Date().toISOString();
      const subject="Jasper Fire Department — Shift Swap Approved";
      const body=[
        "A shift swap has been approved and added to the JFD staffing calendar.",
        "",
        "Member 1: "+name(swap.member_one_id),
        "Regular date / shift: "+dateText(swap.member_one_regular_date)+" / "+swap.member_one_regular_shift,
        "Will cover: "+dateText(swap.member_two_regular_date)+" / "+swap.member_two_regular_shift,
        "Hours: "+hoursText(swap.member_one_minutes)+" ("+timeText(swap.member_one_full_shift,swap.member_one_start_time,swap.member_one_end_time)+")",
        "",
        "Member 2: "+name(swap.member_two_id),
        "Regular date / shift: "+dateText(swap.member_two_regular_date)+" / "+swap.member_two_regular_shift,
        "Will cover: "+dateText(swap.member_one_regular_date)+" / "+swap.member_one_regular_shift,
        "Hours: "+hoursText(swap.member_two_minutes)+" ("+timeText(swap.member_two_full_shift,swap.member_two_start_time,swap.member_two_end_time)+")",
        "",
        "Reason: "+(swap.reason||"Not provided"),
        "Approved: "+new Date(approvedAt).toLocaleString("en-US",{timeZone:"America/Chicago"}),
        "Swap ID: "+swapId
      ].join("\\n");
      const sent=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":process.env.BREVO_API_KEY,"Content-Type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{email:process.env.BREVO_FROM_EMAIL,name:"Jasper Fire Department"},to:[{email:RECIPIENT}],subject,textContent:body})});
      if(!sent.ok)throw new Error("Brevo delivery failed ("+sent.status+"): "+(await sent.text()).slice(0,300));
      await supa("shift_swap_requests?swap_id=eq."+encodeURIComponent(swapId),{method:"PATCH",body:JSON.stringify({approval_email_status:"sent",approval_email_sent_at:new Date().toISOString(),approval_email_error:null})});
      return res.status(200).json({ok:true});
    }catch(error){
      try{await supa("shift_swap_requests?swap_id=eq."+encodeURIComponent(swapId),{method:"PATCH",body:JSON.stringify({approval_email_status:"failed",approval_email_error:String(error.message||error).slice(0,500)})});}catch(updateError){console.error("Could not record shift swap email failure",updateError);}
      throw error;
    }
  }catch(error){console.error("Shift swap approval email failed",error);return res.status(500).json({error:error.message||"Email notification failed."});}
}