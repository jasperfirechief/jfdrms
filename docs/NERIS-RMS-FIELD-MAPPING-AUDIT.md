# JFDRMS to NERIS Field Mapping Audit

Audit basis: the current `buildNerisPayload(data)` mapper in `index.html`, the local preflight function `validateIncidentForNeris(...)`, and the server-side `/api/neris` validation call.

## Mapped fields

| JFDRMS source | NERIS destination | Notes |
|---|---|---|
| CAD / incident number | `base.incident_number` and `dispatch.incident_number` | Uses the incident CAD number unless a dispatch incident number is explicitly supplied. |
| Incident location, location type, coordinates | `base.location`, `dispatch.location`, optional `point` | Location is normalized by `buildNerisLocation`. |
| Primary and secondary NERIS incident types | `incident_types[].type` | Primary flag is set on the selected primary type. |
| CAD dispatch timestamp | `dispatch.call_arrival`, `call_answered`, `call_create` | Current JFD mapper intentionally uses the CAD dispatch timestamp for all three call-level timestamps. |
| Responding apparatus and recorded times | `dispatch.unit_responses[]` | Maps dispatch, en-route, on-scene, canceled-en-route, and unit-clear timestamps. |
| Incident narrative | `base.outcome_narrative` | Included when present. |
| PCR care evaluation | `medical_details[].patient_care_evaluation` | Maps the RMS care/evaluation value through the existing care map. |
| PCR patient status | `medical_details[].patient_status` | Maps the patient outcome/status when present. |
| PCR transport disposition | `medical_details[].transport_disposition` | Maps RMS disposition values to NERIS transport values when present. |
| PCR record identifier | `medical_details[].patient_care_report_id` | Uses the care report identifier or incident identifier fallback. |
| Fire, HazSit, exposures, casualty/rescue, and mutual-aid entries | Corresponding NERIS detail objects | Conditional mappings are built only when their related report data exists and meets the mapper's prerequisites. |

## RMS documentation fields not currently mapped to NERIS

The current medical mapper does **not** send patient medical history, current medications, medical allergies, vital-sign readings, patient phone, patient address, or transport method. These remain RMS/PCR documentation fields and should not be labeled as NERIS-required solely because the RMS captures them.

## Required-field policy

1. The local RMS patient-documentation requirements are: patient name; either DOB or age; care provided (yes/no); treatment/care documentation; and transport disposition. Each missing item is individually presented with **Skip** or **Back**. Skip records the intentional omission for that completion attempt; Back returns to the report.
2. Any time value that is entered must be valid 24-hour `HH:MM`. An entered malformed time is a correction error, not skippable missing data.
3. The local cross-field preflight is not proof that a field is mandatory in the NERIS schema. The authenticated NERIS `/incident/{department_id}/validate` response remains the authoritative schema/business-rule gate. A NERIS rejection must prevent NERIS submission even if the RMS user acknowledged a missing field.
4. Before changing the remaining local preflight rules, compare each rule against actual validator responses for representative incident types and conditional details. Do not promote a field to mandatory based only on its presence in the RMS form or on an RMS-only convenience rule.

## Known follow-up for verification

The mapping audit is source-code based. The associated application changes were deployed to Production on 2026-12-07. The live NERIS test validator was not invoked as part of that release. Before relying on the updated mapping for submissions, run representative test validations for EMS/medical, MVA/HazSit, fire, rescue, and no-emergency incidents, then reconcile each validator error with the mapping table above.
