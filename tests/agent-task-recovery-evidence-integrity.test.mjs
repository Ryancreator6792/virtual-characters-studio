import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {prepareAgentTaskEffect,transitionAgentTaskEffect} from "../src/agents/agent-task-effect-journal-store.js";
import {verifyAgentTaskRecoveryEvidence} from "../src/agents/agent-task-recovery-evidence-integrity.js";
const token="evidence-integrity-worker-000001", root=new URL("../migrations/agent-queue-durable-recovery-audit-proof-nonprod/",import.meta.url);
function fixture(){
 const sqlite=new DatabaseSync(":memory:"); sqlite.exec("PRAGMA foreign_keys=ON;");
 for(const file of ["0000_create_agent_task_legacy_baseline.sql","0006_durable_agent_task_recovery.sql","0007_durable_agent_task_queue_inbox.sql","0008_durable_agent_task_effect_journal.sql","0009_durable_task_recovery_audit.sql"]) sqlite.exec(fs.readFileSync(new URL(file,root),"utf8"));
 sqlite.exec(fs.readFileSync(new URL("../migrations/0010_atomic_recovery_audit_transition.sql",import.meta.url),"utf8"));
 sqlite.prepare("UPDATE agent_tasks SET agent_role='system_observer',status='processing',recovery_state='ready',attempts=1,lease_token=?,lease_generation=4,lease_expires_at='2026-12-22T00:45:00.000Z' WHERE id=102").run(token);
 const db={
  prepare(sql){
   return {
    bind(...values){
     return {
      async first(){return sqlite.prepare(sql).get(...values)??null;},
      async all(){return {results:sqlite.prepare(sql).all(...values)};},
      async run(){const result=sqlite.prepare(sql).run(...values);return {meta:{changes:Number(result.changes)}};}
     };
    }
   };
  }
 };
 return {sqlite,db};
}
async function seed(db){return prepareAgentTaskEffect({db,taskId:102,operationKey:"integrity:test:operation",operationType:"provider.request",requestFingerprint:"e".repeat(64),attemptGeneration:4,leaseToken:token,provider:"synthetic-provider",correlationId:"integrity-correlation-0001",now:"2026-12-22T00:30:00.000Z"});}
function audit(sqlite,decision="reclaim_ready"){
 const reason=decision==="awaiting_reconciliation"?"reconciliation_required":decision==="dead_letter"?"unspecified":"expired_lease_requires_side_effect_journal_and_retry_policy";
 sqlite.prepare("INSERT INTO agent_task_recovery_audit(event_id,task_id,agent_id,stage,decision,reason_code,observed_at) VALUES(?,102,'system_observer','recover',?,?,?)").run("f".repeat(32),decision,reason,"2026-12-22T01:00:00.000Z");
}
test("empty task evidence verifies and inspection is read-only",async()=>{const {sqlite,db}=fixture();try{const before=sqlite.prepare("SELECT status,recovery_state FROM agent_tasks WHERE id=102").get();const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,true);assert.deepEqual(sqlite.prepare("SELECT status,recovery_state FROM agent_tasks WHERE id=102").get(),before);assert.equal(r.effectCount,0);}finally{sqlite.close();}});
test("valid effect snapshot and append-only event lineage verify",async()=>{const {sqlite,db}=fixture();try{await seed(db);const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,true);assert.equal(r.effectCount,1);assert.deepEqual(r.issues,[]);}finally{sqlite.close();}});
test("tampered effect event history fails closed",async()=>{const {sqlite,db}=fixture();try{const e=await seed(db);sqlite.exec("DROP TRIGGER agent_task_effect_events_block_update");sqlite.prepare("UPDATE agent_task_effect_events SET to_state='dispatching' WHERE effect_id=?").run(e.effect.id);const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,false);assert.ok(r.issues.some(x=>["effect_event_initial_evidence_invalid","effect_snapshot_does_not_match_event_history"].includes(x.code)));}finally{sqlite.close();}});
test("recovery state without audit evidence is rejected",async()=>{const {sqlite,db}=fixture();try{sqlite.exec("UPDATE agent_tasks SET status='queued',recovery_state='retry_wait' WHERE id=102");const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,false);assert.ok(r.issues.some(x=>x.code==="recovery_state_missing_audit_evidence"));}finally{sqlite.close();}});
test("contradictory recovery audit decision is rejected",async()=>{const {sqlite,db}=fixture();try{sqlite.exec("UPDATE agent_tasks SET status='queued',recovery_state='retry_wait' WHERE id=102");audit(sqlite,"dead_letter");const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,false);assert.ok(r.issues.some(x=>x.code==="recovery_state_audit_decision_mismatch"));}finally{sqlite.close();}});
test("dangling atomic transition marker is reported",async()=>{const {sqlite,db}=fixture();try{sqlite.prepare("UPDATE agent_tasks SET recovery_transition_id=? WHERE id=102").run("a".repeat(32));const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,false);assert.ok(r.issues.some(x=>x.code==="recovery_transition_has_no_matching_audit"));}finally{sqlite.close();}});
test("matching recovery audit and canonical retry schedule verify",async()=>{const {sqlite,db}=fixture();try{sqlite.exec("UPDATE agent_tasks SET status='queued',recovery_state='retry_wait',next_attempt_at='2026-12-22T02:00:00.000Z' WHERE id=102");audit(sqlite);const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,true);assert.equal(r.auditCount,1);}finally{sqlite.close();}});

test("missing append-only journal events fail closed",async()=>{const {sqlite,db}=fixture();try{const e=await seed(db);sqlite.exec("DROP TRIGGER agent_task_effect_events_block_delete");sqlite.prepare("DELETE FROM agent_task_effect_events WHERE effect_id=?").run(e.effect.id);const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,false);assert.ok(r.issues.some(x=>x.code==="effect_event_history_missing"));}finally{sqlite.close();}});
test("a regressed event generation fails closed",async()=>{const {sqlite,db}=fixture();try{const e=await seed(db);sqlite.exec("DROP TRIGGER agent_task_effect_events_block_update");sqlite.prepare("UPDATE agent_task_effect_events SET attempt_generation=3 WHERE effect_id=?").run(e.effect.id);const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,false);assert.ok(r.issues.some(x=>x.code==="effect_event_identity_or_generation_invalid"));}finally{sqlite.close();}});
test("an effect snapshot detached from its final event fails closed",async()=>{const {sqlite,db}=fixture();try{const e=await seed(db);sqlite.exec("DROP TRIGGER agent_task_effects_identity_immutable");sqlite.prepare("UPDATE agent_task_effects SET updated_at='2026-12-22T00:31:00.000Z' WHERE id=?").run(e.effect.id);const r=await verifyAgentTaskRecoveryEvidence({db,taskId:102});assert.equal(r.verified,false);assert.ok(r.issues.some(x=>x.code==="effect_snapshot_does_not_match_event_history"));}finally{sqlite.close();}});


test("unknown recovery audit decisions fail closed even when stored outside the schema constraint",async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("DROP TRIGGER agent_task_recovery_audit_block_update; DROP TRIGGER agent_task_recovery_audit_block_delete; DROP TABLE agent_task_recovery_audit;");
  sqlite.exec(`CREATE TABLE agent_task_recovery_audit (
   event_id TEXT PRIMARY KEY NOT NULL, task_id INTEGER NOT NULL REFERENCES agent_tasks(id),
   agent_id TEXT NOT NULL, stage TEXT NOT NULL, decision TEXT NOT NULL,
   reason_code TEXT NOT NULL, observed_at TEXT NOT NULL, created_at TEXT NOT NULL
  );`);
  sqlite.prepare("INSERT INTO agent_task_recovery_audit (event_id,task_id,agent_id,stage,decision,reason_code,observed_at,created_at) VALUES (?,102,'system_observer','preview','owner_identity_override','unspecified','2026-12-22T01:00:00.000Z','2026-12-22T01:00:00.000Z')").run("b".repeat(32));
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_audit_record_invalid"));
 }finally{sqlite.close();}
});



test("ready processing tasks require complete lease evidence",async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("UPDATE agent_tasks SET lease_token=NULL WHERE id=102");
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_processing_lease_invalid"));
 }finally{sqlite.close();}
});

test("retry_wait tasks require a canonical next-attempt timestamp",async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("UPDATE agent_tasks SET status='queued',recovery_state='retry_wait' WHERE id=102");
  audit(sqlite,"reclaim_ready");
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_retry_schedule_invalid"));
 }finally{sqlite.close();}
});

test("recovery states require their corresponding legacy task status",async()=>{
 const retry=fixture();
 try{
  retry.sqlite.exec("UPDATE agent_tasks SET status='failed',recovery_state='retry_wait' WHERE id=102");
  audit(retry.sqlite,"reclaim_ready");
  const result=await verifyAgentTaskRecoveryEvidence({db:retry.db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_state_status_mismatch"&&issue.recoveryState==="retry_wait"&&issue.status==="failed"));
 }finally{retry.sqlite.close();}
 const reconciliation=fixture();
 try{
  reconciliation.sqlite.exec("UPDATE agent_tasks SET status='queued',recovery_state='awaiting_reconciliation' WHERE id=102");
  audit(reconciliation.sqlite,"awaiting_reconciliation");
  const result=await verifyAgentTaskRecoveryEvidence({db:reconciliation.db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_state_status_mismatch"&&issue.recoveryState==="awaiting_reconciliation"&&issue.status==="queued"));
 }finally{reconciliation.sqlite.close();}
});


test("ready recovery state requires a processing task",async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("UPDATE agent_tasks SET status='queued',recovery_state='ready' WHERE id=102");
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_state_status_mismatch"&&issue.recoveryState==="ready"&&issue.status==="queued"));
 }finally{sqlite.close();}
});

test("retry_wait recovery state requires a queued task",async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("UPDATE agent_tasks SET status='processing',recovery_state='retry_wait' WHERE id=102");
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_state_status_mismatch"&&issue.recoveryState==="retry_wait"&&issue.status==="processing"));
 }finally{sqlite.close();}
});

test("unknown persisted task recovery states fail closed even if database constraints were bypassed",async()=>{
 const {sqlite,db}=fixture();
 try{
  const guardedDb={
   prepare(sql){
    const statement=db.prepare(sql);
    return {bind(...values){
     const bound=statement.bind(...values);
     return {
      async first(){
       const row=await bound.first();
       if(sql.includes("SELECT id,agent_role,status,recovery_state,recovery_transition_id")) return {...row,recovery_state:"retry_later_unreviewed"};
       return row;
      },
      all:()=>bound.all()
     };
    }};
   }
  };
  const result=await verifyAgentTaskRecoveryEvidence({db:guardedDb,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_state_invalid"&&issue.recoveryState==="retry_later_unreviewed"));
 }finally{sqlite.close();}
});

test("malformed recovery transition identifiers fail closed before audit matching",async()=>{
 const {sqlite,db}=fixture();
 try{
  const guardedDb={
   prepare(sql){
    const statement=db.prepare(sql);
    return {bind(...values){
     const bound=statement.bind(...values);
     return {
      async first(){
       const row=await bound.first();
       if(sql.includes("SELECT id,agent_role,status,recovery_state,recovery_transition_id")) return {...row,recovery_transition_id:"not-a-canonical-event-id"};
       return row;
      },
      all:()=>bound.all()
     };
    }};
   }
  };
  const result=await verifyAgentTaskRecoveryEvidence({db:guardedDb,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_transition_id_invalid"));
 }finally{sqlite.close();}
});


test("a stale atomic transition marker cannot be validated by an older audit receipt",async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("UPDATE agent_tasks SET status='queued',recovery_state='retry_wait',recovery_transition_id='ffffffffffffffffffffffffffffffff' WHERE id=102");
  sqlite.prepare("INSERT INTO agent_task_recovery_audit(event_id,task_id,agent_id,stage,decision,reason_code,observed_at,created_at) VALUES(?,102,'system_observer','recover','reclaim_ready','expired_lease_requires_side_effect_journal_and_retry_policy',?,?)")
   .run("f".repeat(32),"2026-12-22T01:00:00.000Z","2026-12-22T01:00:00.000Z");
  sqlite.prepare("INSERT INTO agent_task_recovery_audit(event_id,task_id,agent_id,stage,decision,reason_code,observed_at,created_at) VALUES(?,102,'system_observer','recover','reclaim_ready','expired_lease_requires_side_effect_journal_and_retry_policy',?,?)")
   .run("a".repeat(32),"2026-12-22T01:01:00.000Z","2026-12-22T01:01:00.000Z");
  sqlite.prepare("UPDATE agent_tasks SET recovery_transition_id=? WHERE id=102").run("f".repeat(32));
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="recovery_transition_does_not_match_latest_audit"&&issue.eventId==="f".repeat(32)&&issue.latestEventId==="a".repeat(32)));
 }finally{sqlite.close();}
});

test("the latest atomic recovery receipt remains valid when referenced by the task marker",async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("UPDATE agent_tasks SET status='queued',recovery_state='retry_wait',next_attempt_at='2026-12-22T02:00:00.000Z' WHERE id=102");
  audit(sqlite,"reclaim_ready");
  sqlite.prepare("UPDATE agent_tasks SET recovery_transition_id=? WHERE id=102").run("f".repeat(32));
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,true);
  assert.deepEqual(result.issues,[]);
 }finally{sqlite.close();}
});


test("effect event timestamps cannot regress across the append-only journal sequence",async()=>{
 const {sqlite,db}=fixture();
 try{
  const prepared=await seed(db);
  const transitioned=await transitionAgentTaskEffect({
   db,taskId:102,effectId:prepared.effect.id,leaseToken:token,leaseGeneration:4,
   expectedState:"prepared",nextState:"dispatching",now:"2026-12-22T00:31:00.000Z"
  });
  assert.equal(transitioned.transitioned,true);
  sqlite.exec("DROP TRIGGER agent_task_effect_events_block_update");
  sqlite.prepare("UPDATE agent_task_effect_events SET created_at=? WHERE effect_id=? AND to_state='dispatching'")
   .run("2026-12-22T00:29:00.000Z",prepared.effect.id);
  sqlite.prepare("UPDATE agent_task_effects SET updated_at=? WHERE id=?")
   .run("2026-12-22T00:29:00.000Z",prepared.effect.id);
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="effect_event_timestamp_regression"&&issue.effectId===prepared.effect.id));
 }finally{sqlite.close();}
});


test("effect event correlation identifiers must match the immutable effect identity",async()=>{
 const {sqlite,db}=fixture();
 try{
  const prepared=await seed(db);
  sqlite.exec("DROP TRIGGER agent_task_effect_events_block_update");
  sqlite.prepare("UPDATE agent_task_effect_events SET correlation_id=? WHERE effect_id=?")
   .run("forged-correlation-id",prepared.effect.id);
  const result=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(result.verified,false);
  assert.ok(result.issues.some(issue=>issue.code==="effect_event_identity_or_generation_invalid"&&issue.effectId===prepared.effect.id));
 }finally{sqlite.close();}
});


test("recovery evidence fingerprint binds the validated task snapshot without exposing lease credentials",async()=>{
 const {sqlite,db}=fixture();
 try{
  const initial=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(initial.verified,true);
  const parsed=JSON.parse(initial.fingerprintInput);
  assert.equal(parsed.schema,"agent-task-recovery-evidence:v2");
  assert.deepEqual(parsed.task,{
   id:102,agentRole:"system_observer",status:"processing",recoveryState:"ready",
   recoveryTransitionId:null,leaseGeneration:4,
   leaseExpiresAt:"2026-12-22T00:45:00.000Z",nextAttemptAt:null
  });
  assert.equal(initial.fingerprintInput.includes(token),false);
  sqlite.exec("UPDATE agent_tasks SET lease_expires_at='2026-12-22T00:46:00.000Z' WHERE id=102");
  const changed=await verifyAgentTaskRecoveryEvidence({db,taskId:102});
  assert.equal(changed.verified,true);
  assert.notEqual(changed.fingerprintInput,initial.fingerprintInput);
 }finally{sqlite.close();}
});
