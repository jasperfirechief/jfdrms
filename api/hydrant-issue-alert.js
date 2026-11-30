const SUPABASE_URL = "https://audgtwcctdoiptuekqvn.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_oiWaymVcSB3UuhzNsO5kSg_ghVfnOwz";
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function supa(path, opts = {}) {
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
  if (!r.ok) throw new Error(data?.message || data?.hint || String(data || "Supabase request failed"));
  return data;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    if (process.env.RMS_EMAILS_ENABLED !== "true") {
      return res.status(200).json({ ok: true, skipped: true, reason: "Automatic RMS emails are disabled." });
    }
    if (!SUPABASE_ANON_KEY || !SUPABASE_SERVICE_KEY) throw new Error("Supabase email service is not configured.");
    const token = String(req.headers.authorization || "").replace(/^Bearer\\s+/i, "");
    if (!token) return res.status(401).json({ error: "Authentication required." });
    const auth = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token }
    });
    if (!auth.ok) return res.status(401).json({ error: "Invalid session." });
    const user = await auth.json();
    const inspectionId = String(req.body?.inspection_id || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(inspectionId)) return res.status(400).json({ error: "A valid hydrant inspection ID is required." });
    const rows = await supa("hydrant_inspections?select=id,hydrant_id,inspected_at,inspector,condition,operational,deficiencies,corrective_action,notes,checklist,follow_up_status,created_by,notification_status,notified_at&id=eq." + encodeURIComponent(inspectionId) + "&created_by=eq." + encodeURIComponent(user.id));
    const inspection = rows?.[0];
    if (!inspection) return res.status(404).json({ error: "Hydrant inspection not found for this user." });
    const failed = Object.entries(inspection.checklist || {}).filter(([k,v]) => !k.endsWith("_remarks") && v === false);
    const hasIssue = failed.length > 0 || String(inspection.condition || "").toLowerCase() === "needs attention";
    if (!hasIssue) {
      await supa("hydrant_inspections?id=eq." + encodeURIComponent(inspectionId), { method: "PATCH", body: JSON.stringify({ notification_status: "not_required" }) });
      return res.status(200).json({ ok: true, skipped: true, reason: "Inspection passed; no issue notification required." });
    }
    if (inspection.notification_status === "sent" || inspection.notified_at) {
      return res.status(200).json({ ok: true, already_sent: true });
    }
    const itemLabels = {
      accessible: "Accessible / visible", caps_gaskets: "Caps and gaskets",
      barrel_valve: "Barrel and valve", flushed: "Flushed until clear",
      drain: "Drain working", lubricated: "Threads, gaskets and valve lubricated",
      pressure_test: "Pressure test conducted"
    };
    const issueLines = failed.map(([key]) => {
      const remark = inspection.checklist?.[key + "_remarks"];
      return "- " + (itemLabels[key] || key.replaceAll("_", " ")) + (remark ? ": " + remark : "");
    });
    if (inspection.deficiencies) issueLines.push("- Deficiencies: " + inspection.deficiencies);
    if (inspection.corrective_action) issueLines.push("- Corrective action noted: " + inspection.corrective_action);
    if (inspection.notes) issueLines.push("- Inspector notes: " + inspection.notes);
    const key = process.env.BREVO_API_KEY, from = process.env.BREVO_FROM_EMAIL;
    if (!key || !from) throw new Error("Brevo email is not configured.");
    const payload = {
      sender: { email: from, name: "Jasper Fire Department RMS" },
      to: [{ email: "firechief@jaspercity.com" }, { email: "jfdtraining@jaspercity.com" }],
      subject: "HYDRANT INSPECTION ISSUE - Hydrant " + inspection.hydrant_id,
      textContent: [
        "A hydrant inspection was submitted with one or more deficiencies requiring follow-up.",
        "",
        "Hydrant: " + inspection.hydrant_id,
        "Inspection date: " + inspection.inspected_at,
        "Inspector: " + (inspection.inspector || "Not recorded"),
        "Condition: " + (inspection.condition || "Needs attention"),
        "Operational: " + (inspection.operational === false ? "NO — treat as potentially out of service pending verification" : "Not marked non-operational"),
        "",
        "FAILED ITEMS / ISSUE DETAILS",
        ...issueLines,
        "",
        "Follow-up status: " + (inspection.follow_up_status || "Open"),
        "",
        "Please review and coordinate repair or referral to the water department as appropriate."
      ].join("\n")
    };
    await supa("hydrant_inspections?id=eq." + encodeURIComponent(inspectionId), { method: "PATCH", body: JSON.stringify({ notification_status: "pending" }) });
    const sent = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify(payload)
    });
    if (!sent.ok) throw new Error("Brevo delivery failed: " + await sent.text());
    await supa("hydrant_inspections?id=eq." + encodeURIComponent(inspectionId), {
      method: "PATCH", body: JSON.stringify({ notification_status: "sent", notified_at: new Date().toISOString() })
    });
    return res.status(200).json({ ok: true, notified: ["firechief@jaspercity.com", "jfdtraining@jaspercity.com"] });
  } catch (error) {
    console.error("Hydrant issue notification failed:", error);
    return res.status(500).json({ error: error?.message || "Hydrant issue notification failed." });
  }
}