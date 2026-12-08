/* TASK 7: prove a registration posted by index.html reaches Leads in the right
   columns, and that the admin panel can read it back. Uses the REAL payloads
   captured from the browser in payloads.json. */
const fs=require('fs'), path=require('path');
const { makeEnv } = require('/home/claude/proj_in/mock_gas.js');
const A=(c,m)=>{console.log((c?'  PASS  ':'  FAIL  ')+m); if(!c) FAILED++;};
let FAILED=0;

const payloads=JSON.parse(fs.readFileSync('/home/claude/scripts/payloads.json','utf8'));
const env=makeEnv(['Code.gs','Pooling.gs','Ops.gs','Routes.gs']);

console.log('== TASK 7a: every posted payload is accepted by doPost ==');
payloads.forEach(p=>{
  const r=env.post(p);
  A(r && r.ok===true, 'status "'+p.status+'" accepted (reply: '+JSON.stringify(r).slice(0,80)+')');
});

console.log('\n== TASK 7b: one rider = one Leads row (no duplicates across 5 posts) ==');
const leads=env.rows('Leads');
A(leads.length===1,'Leads has exactly 1 row after 5 posts (got '+leads.length+')');
const row=leads[0]||{};

console.log('\n== TASK 7c: posted key -> Leads column, value by value ==');
const rich=payloads[payloads.length-1];
const MAP={ ref:'Ref', name:'Name', phone:'WhatsApp', pickup:'Home', pickupPin:'Home pin',
  pickupLink:'Home (Google Maps)', office:'Office', officePin:'Office pin',
  officeLink:'Office (Google Maps)', company:'Company', refBy:'Friend Ref',
  ecName:'Emergency name', ecPhone:'Emergency phone', reach:'Login time',
  leave:'Logout time', days:'Days', other:'Other timings', ride:'Ride',
  seater:'Seater', week:'Week total', seat:'Seat', utr:'UTR', status:'Status', step:'Step' };
const FALLBACK_ONLY=['id','refId'];   // consumed as alternatives for Ref, by design

console.log('  key'.padEnd(14)+'-> column'.padEnd(26)+'posted / stored');
Object.keys(MAP).forEach(k=>{
  const colName=MAP[k], posted=rich[k], stored=row[colName];
  if(posted===''||posted===undefined||posted===null){
    A(colName in row, k.padEnd(12)+'-> '+colName.padEnd(24)+'(empty, column exists)');
    return;
  }
  const same=String(stored)===String(posted);
  A(same, k.padEnd(12)+'-> '+colName.padEnd(24)+JSON.stringify(posted).slice(0,34)+' / '+JSON.stringify(stored).slice(0,34));
});

console.log('\n== TASK 7d: unmapped keys (reported, not silently dropped) ==');
const allKeys=new Set(); payloads.forEach(p=>Object.keys(p).forEach(k=>allKeys.add(k)));
const unmapped=[...allKeys].filter(k=>!(k in MAP));
console.log('  posted keys with no Leads column of their own: '+JSON.stringify(unmapped));
A(unmapped.every(k=>FALLBACK_ONLY.includes(k)),
  'every unmapped key is a documented Ref fallback, not a lost field');
A(String(row['Ref'])===String(rich.ref),'Ref came from d.ref, not from the fallbacks ('+row['Ref']+')');

console.log('\n== TASK 7e: no posted value landed in the WRONG column ==');
const vals={};
Object.keys(row).forEach(c=>{ const v=String(row[c]||''); if(v) (vals[v]=vals[v]||[]).push(c); });
let wrong=[];
Object.keys(MAP).forEach(k=>{
  const posted=rich[k]; if(posted===''||posted==null) return;
  const where=vals[String(posted)]||[];
  const extra=where.filter(c=>c!==MAP[k]);
  // a value can legitimately repeat (e.g. two identical strings); only flag if it
  // appears ONLY in a column it was not addressed to
  if(where.length && !where.includes(MAP[k])) wrong.push(k+' -> '+where.join(','));
});
A(wrong.length===0,'no value found only in an unintended column '+(wrong.length?JSON.stringify(wrong):''));

console.log('\n== TASK 7f: per-timing days and "Other timings" are written ==');
A(String(row['Days']||'')!=='','Days column written: "'+row['Days']+'"');
A(String(row['Other timings']||'')!=='','Other timings column written: "'+String(row['Other timings']).slice(0,70)+'"');
A(/Reach office/.test(String(row['Other timings']))||/Leave office/.test(String(row['Other timings'])),
  'Other timings carries the per-timing detail with its days');
A(String(row['Login time'])==='11:00 AM','the dial time reached the sheet: Login time = '+row['Login time']);

console.log('\n== TASK 7g: the admin endpoint returns this rider ==');
const sync=env.get('adminPools') || {};
A(sync.ok!==false,'adminPools answered (ok='+sync.ok+(sync.error?', error: '+sync.error:'')+')');
const blob=JSON.stringify(sync);
A(blob.indexOf(rich.ref)>=0,'the rider ref '+rich.ref+' appears in the adminPools payload');
A(blob.indexOf('Asha Rao')>=0,'the rider name appears in the adminPools payload');
console.log('  adminPools top-level keys: '+Object.keys(sync).join(', '));
const regs=sync.leads||sync.regs||sync.riders||[];
console.log('  rider-carrying array length: '+(Array.isArray(regs)?regs.length:'n/a'));

console.log('\n'+(FAILED?('TASK 7: '+FAILED+' FAILED'):'TASK 7: ALL PASSED'));
process.exit(FAILED?1:0);
