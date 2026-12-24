import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { issueOwnerManualResumeAuthorization, revokeOwnerManualResumeAuthorization, consumeOwnerManualResumeAuthorization } from "../src/agents/owner-manual-resume-authorization-store.js";
const owner={authenticated:true,type:"owner",id:"owner"}, digest="a".repeat(64);
const now="2026-12-22T15:01:00.000Z", expiry="2026-12-22T15:10:00.000Z";
function fixture(){
 const sqlite=new DatabaseSync(":memory:"); sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE agent_tasks(id INTEGER PRIMARY KEY); INSERT INTO agent_tasks VALUES(73);");
 sqlite.exec(fs.readFileSync(new URL("../migrations/0016_manual_resume_authorization.sql",import.meta.url),"utf8"));
 sqlite.exec(fs.readFileSync(new URL("../migrations/0017_manual_resume_audit_invariants.sql",import.meta.url),"utf8"));
 const db={prepare(sql){return{bind(...v){return{first(){return sqlite.prepare(sql).get(...v)??null;},run(){const r=sqlite.prepare(sql).run(...v);return{meta:{changes:Number(r.changes)}};}};}};},async batch(items){sqlite.exec("BEGIN IMMEDIATE");try{const r=items.map(x=>x.run());sqlite.exec("COMMIT");return r;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
 return{sqlite,db};
}
const issue=(db,extra={})=>issueOwnerManualResumeAuthorization({db,principal:owner,authorizationId:"manual-resume-auth-0001",auditEventId:"manual-resume-event-0001",taskId:73,inspectionDigest:digest,issuedAt:"2026-12-22T15:00:00.000Z",expiresAt:expiry,...extra});
const action=(db,event,extra={})=>({db,principal:owner,authorizationId:"manual-resume-auth-0001",auditEventId:event,taskId:73,inspectionDigest:digest,now,...extra});
test("issues a bounded owner-only authorization with an immutable issued receipt",async()=>{const{sqlite,db}=fixture();try{const r=await issue(db);assert.equal(r.issued,true);assert.equal(r.executionInvoked,false);assert.equal(sqlite.prepare("SELECT scope FROM owner_manual_resume_authorizations").get().scope,"manual_resume");assert.equal(sqlite.prepare("SELECT event_type FROM owner_manual_resume_authorization_audit").get().event_type,"issued");}finally{sqlite.close();}});
test("rejects non-owner, invalid digest, and excessive lifetime",async()=>{const{sqlite,db}=fixture();try{await assert.rejects(()=>issue(db,{principal:{authenticated:true,type:"agent",id:"owner"}}),/verified owner/);await assert.rejects(()=>issue(db,{expiresAt:"2026-12-22T15:16:00.000Z"}),/within 15 minutes/);await assert.rejects(()=>issue(db,{inspectionDigest:"bad"}),/SHA-256/);assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM owner_manual_resume_authorizations").get().n,0);}finally{sqlite.close();}});
test("consumes once and audit receipt does not resume or execute task",async()=>{const{sqlite,db}=fixture();try{await issue(db);const r=await consumeOwnerManualResumeAuthorization(action(db,"manual-resume-event-0002"));assert.equal(r.consumed,true);assert.equal(r.taskResumed,false);assert.equal(r.executionInvoked,false);const replay=await consumeOwnerManualResumeAuthorization(action(db,"manual-resume-event-0003"));assert.equal(replay.consumed,false);assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM owner_manual_resume_authorization_audit WHERE event_type='consumed'").get().n,1);}finally{sqlite.close();}});
test("revocation prevents later consumption",async()=>{const{sqlite,db}=fixture();try{await issue(db);const r=await revokeOwnerManualResumeAuthorization(action(db,"manual-resume-event-0002"));assert.equal(r.revoked,true);const c=await consumeOwnerManualResumeAuthorization(action(db,"manual-resume-event-0003"));assert.equal(c.consumed,false);assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM owner_manual_resume_authorization_audit WHERE event_type='revoked'").get().n,1);}finally{sqlite.close();}});
test("expiry and tuple mismatch fail closed",async()=>{const{sqlite,db}=fixture();try{await issue(db);const expired=await consumeOwnerManualResumeAuthorization(action(db,"manual-resume-event-0002",{now:"2026-12-22T15:10:00.000Z"}));assert.equal(expired.consumed,false);const wrong=await consumeOwnerManualResumeAuthorization(action(db,"manual-resume-event-0003",{inspectionDigest:"b".repeat(64)}));assert.equal(wrong.consumed,false);assert.equal(sqlite.prepare("SELECT consumed_at FROM owner_manual_resume_authorizations").get().consumed_at,null);}finally{sqlite.close();}});
test("audit and authorization identity are immutable",async()=>{const{sqlite,db}=fixture();try{await issue(db);assert.throws(()=>sqlite.exec("UPDATE owner_manual_resume_authorization_audit SET event_type='revoked'"));assert.throws(()=>sqlite.exec("UPDATE owner_manual_resume_authorizations SET inspection_digest='"+ "b".repeat(64)+"'"));}finally{sqlite.close();}});
test("failed audit insertion rolls back issuance",async()=>{const{sqlite,db}=fixture();try{sqlite.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON owner_manual_resume_authorization_audit BEGIN SELECT RAISE(ABORT,'audit failure'); END");await assert.rejects(()=>issue(db),/audit failure/);assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM owner_manual_resume_authorizations").get().n,0);}finally{sqlite.close();}});

test("database rejects lifecycle timestamps outside the authorization validity window",async()=>{const{sqlite,db}=fixture();try{await issue(db);assert.throws(()=>sqlite.exec("UPDATE owner_manual_resume_authorizations SET revoked_at='2026-12-22T14:59:59.000Z' WHERE authorization_id='manual-resume-auth-0001'"),/out-of-window/);assert.throws(()=>sqlite.exec("UPDATE owner_manual_resume_authorizations SET consumed_at='2026-12-22T15:10:00.000Z', consumed_by='owner' WHERE authorization_id='manual-resume-auth-0001'"),/out-of-window/);assert.equal(sqlite.prepare("SELECT revoked_at,consumed_at FROM owner_manual_resume_authorizations").get().revoked_at,null);}finally{sqlite.close();}});
test("database rejects audit receipts with mismatched owner, task, digest, or lifecycle time",async()=>{const{sqlite,db}=fixture();try{await issue(db);assert.throws(()=>sqlite.prepare("INSERT INTO owner_manual_resume_authorization_audit (event_id,authorization_id,owner_id,task_id,inspection_digest,event_type,event_at) VALUES (?,?,?,?,?,?,?)").run("manual-resume-event-forged-0001","manual-resume-auth-0001","owner",74,digest,"issued",now),/does not match/);assert.throws(()=>sqlite.prepare("INSERT INTO owner_manual_resume_authorization_audit (event_id,authorization_id,owner_id,task_id,inspection_digest,event_type,event_at) VALUES (?,?,?,?,?,?,?)").run("manual-resume-event-forged-0002","manual-resume-auth-0001","owner",73,"b".repeat(64),"issued",now),/does not match/);assert.throws(()=>sqlite.prepare("INSERT INTO owner_manual_resume_authorization_audit (event_id,authorization_id,owner_id,task_id,inspection_digest,event_type,event_at) VALUES (?,?,?,?,?,?,?)").run("manual-resume-event-forged-0003","manual-resume-auth-0001","owner",73,digest,"issued","2026-12-22T15:00:01.000Z"),/does not match/);}finally{sqlite.close();}});
test("database permits only one receipt per lifecycle event and blocks audit deletion",async()=>{const{sqlite,db}=fixture();try{await issue(db);await revokeOwnerManualResumeAuthorization(action(db,"manual-resume-event-0002"));assert.throws(()=>sqlite.prepare("INSERT INTO owner_manual_resume_authorization_audit (event_id,authorization_id,owner_id,task_id,inspection_digest,event_type,event_at) VALUES (?,?,?,?,?,?,?)").run("manual-resume-event-duplicate-0001","manual-resume-auth-0001","owner",73,digest,"revoked",now),/UNIQUE constraint failed/);assert.throws(()=>sqlite.exec("DELETE FROM owner_manual_resume_authorization_audit"),/append-only/);}finally{sqlite.close();}});

test("concurrent consumption at the same timestamp returns one success and one controlled replay",async()=>{
 const{sqlite,db}=fixture();
 try{
  await issue(db);
  const outcomes=await Promise.allSettled([
   consumeOwnerManualResumeAuthorization(action(db,"manual-resume-event-concurrent-0001")),
   consumeOwnerManualResumeAuthorization(action(db,"manual-resume-event-concurrent-0002"))
  ]);
  const fulfilled=outcomes.filter(x=>x.status==="fulfilled").map(x=>x.value);
  assert.equal(fulfilled.filter(x=>x.consumed===true).length,1);
  assert.equal(fulfilled.filter(x=>x.consumed===false).length,1);
  assert.equal(outcomes.filter(x=>x.status==="rejected").length,0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM owner_manual_resume_authorization_audit WHERE event_type='consumed'").get().n,1);
  assert.equal(sqlite.prepare("SELECT consumed_by FROM owner_manual_resume_authorizations").get().consumed_by,"owner");
 }finally{sqlite.close();}
});
