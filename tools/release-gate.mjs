import {readFileSync} from "node:fs";
const read = p => JSON.parse(readFileSync(new URL("../"+p,import.meta.url),"utf8"));
const s=read("release-status.json"), {version}=read("package.json");
const required=["owner_approval","distribution_license","corresponding_source","browser_ci","pages_origin"];
const unmet=required.filter(id=>!s.requirements?.some(r=>r.id===id&&r.verified===true&&typeof r.evidence==="string"&&r.evidence.trim().length>0));
if(s.status!=="approved"||s.version!==version||unmet.length){
  console.error("PUBLIC RELEASE BLOCKED:",unmet.join(", ")||"status/version");
  process.exit(1);
}
console.log("Release conditions recorded for",version);
