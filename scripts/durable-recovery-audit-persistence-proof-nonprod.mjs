import assert from "node:assert/strict";
const account="a1e4daaab4f7530b73066d440323d390";
const database="f0c1976f-c4ac-4fc9-bd74-20450c85b465";
const token=process.env.CLOUDFLARE_DURABLE_RECOVERY_AUDIT_PROOF_TOKEN;
assert.ok(token,"Protected Nonprod D1 token required");
const base=`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}`;
async function api(path,init={}) {
  const r=await fetch(base+path,{...init,headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json",...(init.headers??{})}});
  const p=await r.json();
  assert.equal(r.ok,true,`Cloudflare HTTP ${r.status}: ${JSON.stringify(p.errors??[])}`);
  assert.equal(p.success,true,`Cloudflare API failure: ${JSON.stringify(p.errors??[])}`);
  return p;
}
async function q(sql) {
  const p=await api("/query",{method:"POST",body:JSON.stringify({sql})});
  const first=Array.isArray(p.result)?p.result[0]:p.result;
  assert.ok(first,"Missing D1 query result");
  return first.results??[];
}
const identity=await api("");
assert.equal(identity.result?.name,"vcs-durable-recovery-audit-proof-nonprod");
assert.equal(identity.result?.uuid,database);
const baseline=await q("SELECT id, agent_role, status FROM agent_tasks ORDER BY id");
assert.deepEqual(baseline.map(x=>x.id),[101,102,103,104]);
assert.ok(baseline.every(x=>x.agent_role==="scriptwriter"));
const stamp="2026-12-22T00:00:00.000Z";
const expected=[
["a1000000000000000000000000000001",101,"scriptwriter","dry_run","skip","task_not_recovery_eligible",stamp],
["a1000000000000000000000000000002",102,"scriptwriter","dry_run","defer","lease_active",stamp],
["a1000000000000000000000000000003",103,"scriptwriter","dry_run","skip","task_not_recovery_eligible",stamp],
["a1000000000000000000000000000004",104,"scriptwriter","dry_run","dead_letter","recovery_failed_closed",stamp]
].sort((a,b)=>a[0].localeCompare(b[0]));
const select="SELECT event_id,task_id,agent_id,stage,decision,reason_code,observed_at FROM agent_task_recovery_audit ORDER BY event_id";
const current=await q(select);
if(current.length===0){
  const values=expected.map(x=>"("+x.map(v=>typeof v==="number"?v:"'"+v+"'").join(",")+")").join(",");
  await q("INSERT INTO agent_task_recovery_audit (event_id,task_id,agent_id,stage,decision,reason_code,observed_at) VALUES "+values);
}else{
  assert.deepEqual(current.map(x=>[x.event_id,x.task_id,x.agent_id,x.stage,x.decision,x.reason_code,x.observed_at]),expected,"Unexpected or partial audit state; refusing write");
}
const actual=await q(select);
assert.deepEqual(actual.map(x=>[x.event_id,x.task_id,x.agent_id,x.stage,x.decision,x.reason_code,x.observed_at]),expected);
assert.deepEqual(await q("SELECT id,agent_role,status FROM agent_tasks ORDER BY id"),baseline);
assert.deepEqual((await q("PRAGMA foreign_key_check")).length,0);
const triggers=await q("SELECT name FROM sqlite_schema WHERE type='trigger' AND name IN ('agent_task_recovery_audit_block_update','agent_task_recovery_audit_block_delete') ORDER BY name");
assert.deepEqual(triggers.map(x=>x.name),["agent_task_recovery_audit_block_delete","agent_task_recovery_audit_block_update"]);
console.log("PASS: four synthetic audit rows persisted/read back; baseline unchanged; append-only triggers and foreign keys verified.");
console.log("No recovery execution, Worker, Queue, Cron, Production, provider, or paid operation invoked.");
