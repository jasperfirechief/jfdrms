/* Jasper Fire Department RMS-wide 24-hour time normalization.
   Accept HHMM and display/store HH:MM for every time input. */
(function(){
  "use strict";
  function isTimeField(el){
    if(!el || el.tagName!=="INPUT") return false;
    if(el.type==="time") return true;
    const meta=[el.name,el.id,el.placeholder,el.getAttribute("aria-label"),el.getAttribute("data-field"),el.getAttribute("autocomplete")].filter(Boolean).join(" ");
    if(/\b(time|timestamp|dispatch|call|answered|arrival|depart|en.?route|clear|available|vital.?time|assessment.?time|transport.?time)\b/i.test(meta)) return true;
    const label=el.labels && Array.from(el.labels).map(x=>x.textContent||"").join(" ");
    return /\b(time|dispatch|call|answered|arrival|depart|en.?route|clear|available)\b/i.test(label||"");
  }
  function normalize(el){
    if(!isTimeField(el)) return;
    const raw=String(el.value||"").trim();
    if(/^\d{4}$/.test(raw)){
      const hh=Number(raw.slice(0,2)), mm=Number(raw.slice(2,4));
      if(hh>=0 && hh<=23 && mm>=0 && mm<=59){
        const formatted=raw.slice(0,2)+":"+raw.slice(2,4);
        if(el.value!==formatted){
          el.value=formatted;
          el.dispatchEvent(new Event("input",{bubbles:true}));
          el.dispatchEvent(new Event("change",{bubbles:true}));
        }
      }
    }
  }
  document.addEventListener("focusout",e=>normalize(e.target),true);
  document.addEventListener("click",e=>{
    const control=e.target && e.target.closest && e.target.closest("button,input[type=submit]");
    if(!control) return;
    document.querySelectorAll("input").forEach(normalize);
  },true);
  document.addEventListener("submit",e=>{
    const form=e.target;
    if(form && form.querySelectorAll) form.querySelectorAll("input").forEach(normalize);
  },true);
})();