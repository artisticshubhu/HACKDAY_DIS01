// Rule-based credibility and duplicate analysis. Runs in the browser.
// To use a real model later, replace analyze() with a call to a Cloud Function (see README).

const STOP = new Set("the a an and or of to in on at is are was were be been it this that for with by from as has have had will not but they their there been into near over after about".split(" "));
const TRUSTED = ["ndma.gov.in","imd.gov.in","nidm.gov.in","pib.gov.in","usgs.gov","reliefweb.int","who.int","un.org","ifrc.org","redcross.org","gdacs.org","earthquake.usgs.gov","wmo.int","bbc.com","thehindu.com","reuters.com","apnews.com"];
const WEAK = ["bit.ly","t.co","wa.me","chat.whatsapp.com","t.me","tinyurl.com"];
const HYPE = ["shocking","forward this","share before","before it is deleted","100% true","they don't want you","media is hiding","miracle","conspiracy","urgent!!","breaking!!","spread this","going viral","you won't believe"];
const ATTRIB = ["according to","officials","confirmed by","press release","district administration","ndma","imd","sdrf","ndrf","collector","police said","met department"];

export const tokens = s => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g," ").split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)));
export function similarity(a, b){
  if(!a.size || !b.size) return 0;
  let hit = 0; a.forEach(w => b.has(w) && hit++);
  return hit / (a.size + b.size - hit);
}
const host = url => { try { return new URL(url).hostname.replace(/^www\./,""); } catch { return ""; } };

export function analyze(r, existing = []){
  const full = `${r.title}. ${r.text}`;
  const lower = full.toLowerCase();
  const signals = [];
  let score = 50;
  const add = (pts, msg) => { score += pts; signals.push({ pts, msg }); };

  // source
  const h = host(r.source);
  if(!r.source) add(-6, "No source link provided");
  else if(TRUSTED.some(d => h === d || h.endsWith("."+d))) add(30, `Source is a recognised agency or outlet (${h})`);
  else if(WEAK.some(d => h.endsWith(d))) add(-15, "Source is a shortened or messaging link");
  else add(4, `Source link provided (${h || "unknown host"})`);

  // specifics
  if(/\d/.test(full)) add(6, "Includes figures or measurements");
  if(/\b(\d{1,2}[:.]\d{2}|am|pm|today|yesterday|morning|evening|night|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}\/\d{1,2})\b/i.test(full)) add(6, "States when it happened");
  if(r.location && r.location.trim().length > 2) add(6, "Names a location");
  if(r.text.length >= 200) add(6, "Gives enough detail to check"); else if(r.text.length < 60) add(-10, "Very little detail");
  if(ATTRIB.some(a => lower.includes(a))) add(8, "Attributes information to officials or agencies");

  // red flags
  const hype = HYPE.filter(p => lower.includes(p));
  if(hype.length) add(-Math.min(25, hype.length * 9), `Viral-style wording: "${hype[0]}"`);
  const letters = full.replace(/[^a-z]/gi,"");
  const caps = letters ? (full.replace(/[^A-Z]/g,"").length / letters.length) : 0;
  if(caps > .3 && letters.length > 20) add(-10, "Mostly capital letters");
  if((full.match(/!/g) || []).length >= 3) add(-8, "Repeated exclamation marks");

  // duplicates
  const mine = tokens(full);
  let best = { sim: 0, id: null, title: "" };
  existing.forEach(e => {
    const s = similarity(mine, tokens(`${e.title}. ${e.text}`));
    if(s > best.sim) best = { sim: s, id: e.id, title: e.title };
  });
  const duplicate = best.sim >= 0.5 ? best : null;

  score = Math.max(5, Math.min(97, Math.round(score)));
  const label = score >= 72 ? "Likely reliable" : score >= 45 ? "Unconfirmed" : "Likely misleading";
  const strength = signals.length >= 5 && r.source ? "Moderate" : "Low";
  return { score, label, confidence: strength, signals, duplicate,
    caution: label === "Likely reliable"
      ? "This is an automated estimate. Confirm with an official source before acting on it."
      : label === "Unconfirmed"
      ? "Not enough evidence either way. Look for an official statement before sharing."
      : "Several warning signs. Do not forward this until an official source confirms it." };
}
