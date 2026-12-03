/**
 * Authenticated integration evidence for the Laytime review.
 * Run against the loopback review stack and its disposable clone only.
 * LAYTIME_REVIEW_AUTH supplies the temporary test account as JSON.
 */
import 'dotenv/config';
import mysql from 'mysql2/promise';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const base='http://127.0.0.1:3208';
const clone='zafira_laytime_options_remediation';
const db=await mysql.createConnection({host:'127.0.0.1',port:3306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:clone});
const user = JSON.parse(process.env.LAYTIME_REVIEW_AUTH || '{}');
async function request(url,{token,body,expect=200,pdf=false}={}){
  const res=await fetch(base+url,{
    ...(body && {method:'POST',body:JSON.stringify(body)}),
    headers:{...(token&&{authorization:'Bearer '+token}),...(body&&{'content-type':'application/json'})},
  });
  if(pdf&&res.status===200){
    return execFileSync('pdftotext',['-layout','-','-'],{input:Buffer.from(await res.arrayBuffer()),encoding:'utf8'});
  }
  const data=await res.json();
  assert.equal(res.status,expect,url+' '+JSON.stringify(data).slice(0,300));
  return expect >= 400 ? { ...data, error: data.error || data.message } : data;
}
const mid=(h)=>String(Math.floor(h/24)+1).padStart(2,'0')+'-06-2026 '+String(h%24).padStart(2,'0')+':00';
const row=(h,note='Counted review activity')=>({activity:note, start:mid(0), end:mid(h), ltCounts:true, ltNoCounts:false, ltPartial:'100'});
const dateFields=(h)=>({vesselArrived:mid(0),norTendered:mid(0),loadCommenced:mid(0),loadCompleted:mid(h),vesselSailed:mid(h),stowageQty:'1000'});
const physical=['LP','DP'];
const portPath='/api/internal-user/vc/ops/laytime';
try{
 const [[m]]=await db.query('SELECT DATABASE() db, @@port port, @@datadir datadir');
 assert.equal(m.db,clone);assert.equal(m.port,3306);assert.equal(m.datadir.toLowerCase(),'c:\\xampp\\mysql\\data\\');
 const health=await request('/healthz');
 assert.equal(health.ok,true);
 assert.match(user.username, /^laytime-review-[a-f0-9]{8}$/);
 const [[actor]] = await db.query(
   "SELECT LOGINID FROM login WHERE USERNAME = ? AND CONTACT_PERSON = 'Laytime Review'", [user.username]);
 const {token, user: authenticated} = await request('/api/auth/login', { body: user });
 assert.ok(token && actor);
 assert.equal(String(authenticated.id), String(actor.LOGINID));
 const get=async (id)=>{const f=await request(portPath+'?comid='+id,{token});return f.ports.filter(p=>physical.includes(p.portType));};
 const save=(id,p,overrides,expect=200)=>request(portPath,{token,expect,body:{
   comId:id, portType:p.portType, portId:p.portId, randomId:p.randomId, expectedLaytimeVersion:p.saveVersion,
   submitId:0, ...dateFields(48), loadedQty:'1000', loadedRate:'1000', turnTimeToAdd:'0',
   laytimeAllowed:'999', demurrageRate:'1200', despatchRate:'600',
   activities:[row(48)], deductions:[], entityRows:[], reversible:0, detention:0,
   ttlDemurrageManual:'0.00', ttlDespatchManual:'0.00',
   ...overrides,
 }});
 const report=(id,p)=>request(portPath+'/pdf?comid='+id+(p?'&portType='+p.portType+'&portId='+p.portId+'&randomId='+p.randomId:''),{token,pdf:true});
 const reopen=(id,p,expect=200)=>request(portPath+'/open',{token,expect,body:{
   comId:id,portType:p.portType,portId:p.portId,randomId:p.randomId,
 }});
 const totals=(p)=>[p.laytimeAllowed,p.actualLaytime,p.ttlDemurrage,p.ttlDespatch].map(Number);
 const id=9;
 let [a,b]=await get(id);
 if (b.locked) await reopen(id,b);
 if (a.locked) await reopen(id,a);
 [a,b]=await get(id);
 await save(id,a,{loadedQty:'3000',reversible:1});
 [a,b]=await get(id);
 assert.deepEqual(totals(a),[3,2,0,600]);
 await save(id,b,{activities:[row(30)]});
 [a,b]=await get(id);
 assert.deepEqual(totals(b),[4,3.25,0,450]);
 assert.match(await report(id,b),/Despatch Amount\s+450(?:\.00)?\s+USD/);
 console.log('PASS authenticated Dry carry save, reload and port PDF: 96 h allowed, 78 h used, 450 USD despatch.');
 await save(id,b,{detention:1,activities:[row(30)]});
 [a,b]=await get(id);
 assert.deepEqual(totals(b),[4,3.25,3900,0]);
 const detentionAfterA=await save(id,b,{detention:1,submitId:5,activities:[row(30)]},409);
 assert.match(detentionAfterA.error,/Close every preceding reversible/i);
 await save(id,b,{activities:[row(30)]});
 [a,b]=await get(id);
 console.log('PASS Dry Detention draft charges pooled actual. Close waits for the reversible predecessor.');
 const earlyClose=await save(id,b,{submitId:5,activities:[row(30)]},409);
 assert.match(earlyClose.error,/Close every preceding reversible/i);
 // Simulate a legacy early Close. Production no longer permits creating this state.
 const [earlySnapshot]=await db.query("UPDATE laytime_master SET SUBMITID=5 WHERE COMID=? AND LAYTIME_ID=? AND MODULEID=6 AND MCOMPANYID=1",[id,b.laytimeId]);
 assert.equal(earlySnapshot.affectedRows,1);
 [a,b]=await get(id);
 for(const submitId of [0,5]) {
  const upstreamChange=await save(id,a,{loadedQty:'3000',reversible:0,submitId},409);
  assert.match(upstreamChange.error,/downstream Laytime port is closed/i);
 }
 [a,b]=await get(id);
 assert.equal(a.reversible,'1');
 assert.equal(a.locked,false);
 assert.equal(b.locked,true);
 assert.deepEqual(totals(b),[4,3.25,0,450]);
 await reopen(id,b);
 [a,b]=await get(id);
 await save(id,a,{loadedQty:'3000',reversible:1,submitId:5});
 const staleClosingB=await save(id,b,{submitId:5,activities:[row(30)]},409);
 assert.match(staleClosingB.error,/Laytime changed/i);
 [a,b]=await get(id);
 await save(id,b,{submitId:5,activities:[row(30)]});
 [a,b]=await get(id);
 const blockedReopen=await reopen(id,a,409);
 assert.match(blockedReopen.error,/downstream Laytime port is closed/i);
 const pooledInvoice=await request('/api/internal-user/vc/ops/freight-invoice?comid='+id,{token});
 const portAmount=(port)=>Number(pooledInvoice.demurrageRows.find(r=>r.port===port.portType && String(r.portId)===String(port.portId))?.amount||0);
 assert.equal(portAmount(a),0);
 assert.equal(portAmount(b),-450);
 console.log('PASS Dry Close requires settled upstream carry. A legacy early Close blocks upstream Save/Close. A proper B Close blocks reopening A and invoices only the USD 450 credit.');
 await reopen(id,b);
 await reopen(id,a);
 [a,b]=await get(id);
 const staleB=b;
 await save(id,a,{loadedQty:'3000'});
 await save(id,staleB,{activities:[row(30)]},409);
 [a,b]=await get(id);
 assert.equal(Number(b.laytimeAllowed),1);
 await save(id,b,{activities:[row(30)]});
 [a,b]=await get(id);
 assert.deepEqual(totals(b),[1,1.25,300,0]);
 console.log('PASS predecessor mode change rejects stale version; Dry B reload/save becomes 24/30 h and 300 USD.');
 const conflict=await save(id,a,{loadedQty:'3000',detention:1,reversible:1},400);
 assert.match(conflict.error,/both Detention and Reversible/);
 const [historical]=await db.query("UPDATE laytime_master SET REVERSIBLE=1,DETENTION=1 WHERE COMID=? AND LAYTIME_ID=? AND MODULEID=6 AND MCOMPANYID=1",[id,a.laytimeId]);
 assert.equal(historical.affectedRows,1);
 [a,b]=await get(id);
 assert.match(b.carryError,/preceding reversible port also has Detention/i);
 assert.deepEqual(totals(b),[1,1.25,300,0]);
 const dependent=await save(id,b,{activities:[row(30)]},422);
 assert.match(dependent.error,/preceding reversible port also has Detention/i);
 for(const p of [a,b,undefined]){
  const pdf=await report(id,p);
  const plain=pdf.replace(/\s+/g,' ');
  assert.ok(/both Detention and Reversible|preceding reversible port also has Detention/.test(plain),'PDF conflict warning missing');
  assert.ok(/Stored totals \(historical, not recalculated\)/.test(plain),'Missing stored totals');
  if(p===b) assert.ok(/USD 300(?:\.00)?\s*\/\s*0(?:\.00)?/.test(plain),'Missing stored successor amount');
  if(p===undefined) assert.ok(/preceding reversible port also has Detention/.test(plain),'Missing consolidated successor warning');
 }
 console.log('PASS conflicting historical predecessor blocks GET/Save calculation; port and consolidated PDFs keep stored figures and warning.');
 const [lockedConflict]=await db.query("UPDATE laytime_master SET SUBMITID=5 WHERE COMID=? AND LAYTIME_ID=? AND MODULEID=6 AND MCOMPANYID=1",[id,a.laytimeId]);
 assert.equal(lockedConflict.affectedRows,1);
 [a,b]=await get(id);
 assert.equal(a.locked,true);
 assert.equal(a.canEdit,false);
 assert.deepEqual([a.detention,a.reversible,...totals(a)],['1','1',3,2,0,600]);
 const lockedPdf=(await report(id,a)).replace(/\s+/g,' ');
 assert.ok(/both Detention and Reversible/i.test(lockedPdf),'Locked conflict warning missing');
 assert.ok(/USD 0(?:\.00)?\s*\/\s*600(?:\.00)?/.test(lockedPdf),'Locked conflict figures missing');
 console.log('PASS locked historical conflict stays read-only and keeps both saved amounts on GET and PDF.');
 const dry=10;
 let [d]=await get(dry);
 if (d.locked) {
  await request(portPath + '/open', { token, body: {
   comId: dry, portType: d.portType, portId: d.portId, randomId: d.randomId,
  } });
  [d] = await get(dry);
 }
 await save(dry,d,{loadedQty:'3000',reversible:0,detention:0,ttlDespatchManual:'55.00'});
 [d]=await get(dry);
 const noDes=await save(dry,d,{loadedQty:'3000',detention:1,submitId:5,ttlDespatchManual:undefined},422);
 assert.match(noDes.error,/manual despatch/i);
 await save(dry,d,{loadedQty:'3000',detention:1,deductions:[{...row(8,'Weather'),ltPartial:'50'}]});
 [d]=await get(dry);
 assert.deepEqual(totals(d),[3,2,2200,0]);
 assert.equal(Number(d.timeToDemurrage),1.8333);
 await save(dry,d,{loadedQty:'3000',detention:1});
 [d]=await get(dry);
 assert.deepEqual(totals(d),[3,2,2400,0]);
 assert.match(await report(dry,d),/Detention Amount\s+2400(?:\.00)?\s+USD/);
 await save(dry,d,{loadedQty:'3000',detention:1,submitId:5});
 [d]=await get(dry);
 assert.equal(d.locked,true);
 assert.deepEqual(totals(d),[3,2,2400,0]);
 assert.match(await report(dry,d),/Detention Amount\s+2400(?:\.00)?\s+USD/);
 const invoice=await request('/api/internal-user/vc/ops/freight-invoice?comid='+dry,{token});
 const line=invoice.demurrageRows.find(p=>p.port===d.portType && String(p.portId)===String(d.portId));
 assert.ok(line,'Dry Detention closed port missing from invoice');
 assert.equal(Number(line.amount),2400);
 console.log('PASS Dry Detention draft, Close, PDF and invoice: 2,400 USD. A 4 h weighted deduction gives 2,200 USD. Stale manual despatch is blocked.');
 const tanker=2;
 let [s,t]=await get(tanker);
 if(t.locked) await reopen(tanker,t);
 if(s.locked) await reopen(tanker,s);
 [s,t]=await get(tanker);
 t=s;
 await save(tanker,t,{...dateFields(100),loadedRate:null,laytimeAllowed:'72',demurrageRate:'20000',activities:[row(100)],deductions:[{...row(4,'Weather'),ltCounts:undefined,ltNoCounts:undefined}]});
 [t]=await get(tanker);
 assert.deepEqual(totals(t),[72,96,20000,0]);
 assert.equal(Number(t.timeToDemurrage),24);
 assert.match(await report(tanker,t),/Demurrage Amount\s+20000(?:\.00)?\s+USD/);
 console.log('PASS Tanker Standard Save, reload and PDF: 100 − 4 = 96 h used, 24 h over 72 h / 20,000 USD.');

 await save(tanker,t,{detention:1,laytimeAllowed:'72',submitId:5});
 let [lp,dp]=await get(tanker);
 assert.equal(lp.locked,true);
 assert.deepEqual(totals(lp),[72,48,2400,0]);
 assert.match(await report(tanker,lp),/Detention Amount\s+2400(?:\.00)?\s+USD/);
 const invoiceAmount = async (port) => {
  const form=await request('/api/internal-user/vc/ops/freight-invoice?comid='+tanker,{token});
  return Number(form.demurrageRows.find(row=>row.port===port.portType && String(row.portId)===String(port.portId))?.amount);
 };
 assert.equal(await invoiceAmount(lp),2400);
 await reopen(tanker,lp);
 [lp,dp]=await get(tanker);
 const terminal=await save(tanker,dp,{reversible:1,laytimeAllowed:'24'},422);
 assert.match(terminal.error,/following cargo port/i);
 await save(tanker,lp,{reversible:1,laytimeAllowed:'72',deductions:[{...row(4,'Weather'),ltPartial:'50'}]});
 [lp,dp]=await get(tanker);
 assert.equal(dp.reversibleAvailable,false);
 assert.equal(lp.reversibleAvailable,true);
 assert.equal(dp.previousCargoKey,lp.key);
 const dpFields={laytimeAllowed:'24',demurrageRate:'600',activities:[row(30)]};
 const stale=await save(tanker,dp,{...dpFields,laytimeAllowed:'96',laytimeAllowedOwn:'24'},409);
 assert.match(stale.error,/reload the worksheet/i);
 await save(tanker,dp,{...dpFields,laytimeAllowed:'96'});
 [lp,dp]=await get(tanker);
 assert.deepEqual(totals(dp),[96,76,0,500]);
 await save(tanker,dp,dpFields);
 [lp,dp]=await get(tanker);
 assert.deepEqual(totals(dp),[24,76,1300,0]);
 assert.equal(Number(dp.timeToDemurrage),52);
 const dpDraftPdf = await report(tanker,dp);
 assert.match(dpDraftPdf,/Demurrage Amount\s+1300(?:\.00)?\s+USD/);
 await save(tanker,dp,{...dpFields,submitId:5},409);
 await save(tanker,lp,{reversible:1,laytimeAllowed:'72',deductions:[{...row(4,'Weather'),ltPartial:'50'}],submitId:5});
 [lp,dp]=await get(tanker);
 await save(tanker,dp,{...dpFields,submitId:5});
 [lp,dp]=await get(tanker);
 assert.equal(await invoiceAmount(lp),0);
 assert.equal(await invoiceAmount(dp),1300);
 await reopen(tanker,lp,409);
 await reopen(tanker,dp);
 [lp,dp]=await get(tanker);
 await save(tanker,dp,{...dpFields,demurrageRate:'1200',detention:1,submitId:5,deductions:[{...row(8,'Operations'),ltPartial:'50'}]});
 [lp,dp]=await get(tanker);
 assert.deepEqual(totals(dp),[24,76,3600,0]);
 assert.equal(Number(dp.timeToDemurrage),72);
 assert.equal(await invoiceAmount(lp),0);
 assert.equal(await invoiceAmount(dp),3600);
 assert.match(await report(tanker),/Detention Amount\s+3600(?:\.00)?\s+USD/);
 console.log('PASS Tanker carries 46 h net actual (48 − 2 h deduction) into 76 h. Entering 96 h gives 500 USD despatch, and entering 24 h gives 1,300 USD demurrage through Save, reload, PDF and invoice. Detention charges 72 h / 3,600 USD exactly once.');
}finally{await db.end();}
