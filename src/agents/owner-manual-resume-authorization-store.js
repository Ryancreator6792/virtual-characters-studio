function validateDatabase(db) {
 if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") throw new Error("A D1 database with prepared statements and batch support is required.");
}
function requiredText(v, field, min=1, max=128) {
 if (typeof v !== "string" || v.trim().length < min || v.trim().length > max) throw new Error(field + " is invalid.");
 return v.trim();
}
function positiveId(v) { if (!Number.isSafeInteger(v) || v < 1) throw new Error("taskId must be a positive integer."); return v; }
function validDigest(v) { if (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v)) throw new Error("inspectionDigest must be a lowercase SHA-256 digest."); return v; }
function iso(v, field) { const d=v instanceof Date?v:new Date(v); if(!Number.isFinite(d.getTime())) throw new Error(field+" must be a valid timestamp."); return d.toISOString(); }
function changes(r) { return Number(r?.meta?.changes ?? 0); }
function assertOwner(p) { if(!p || p.authenticated!==true || p.type!=="owner" || p.id!=="owner") throw new Error("A verified owner principal is required."); }
function auditInsert(db, id, eventId, task, digest, type, at) {
 const sql = [
 "INSERT INTO owner_manual_resume_authorization_audit (event_id,authorization_id,owner_id,task_id,inspection_digest,event_type,event_at)",
 "SELECT ?,authorization_id,owner_id,task_id,inspection_digest,?,? FROM owner_manual_resume_authorizations",
 "WHERE authorization_id=? AND owner_id='owner' AND task_id=? AND inspection_digest=?",
 "AND (?='issued' OR (?='revoked' AND revoked_at=? AND consumed_at IS NULL) OR (?='consumed' AND consumed_at=? AND revoked_at IS NULL))",
 "AND NOT EXISTS (SELECT 1 FROM owner_manual_resume_authorization_audit WHERE event_id=?)",
 "AND NOT EXISTS (SELECT 1 FROM owner_manual_resume_authorization_audit WHERE authorization_id=? AND event_type=?)"
 ].join(" ");
 return db.prepare(sql).bind(eventId,type,at,id,task,digest,type,type,at,type,at,eventId,id,type);
}
/** Persistence primitive only: no authentication, task inspection, execution, retry, lease, queue, or provider operation. */
export async function issueOwnerManualResumeAuthorization({db,principal,authorizationId,auditEventId,taskId,inspectionDigest,issuedAt=Date.now(),expiresAt}={}) {
 validateDatabase(db); assertOwner(principal);
 const id=requiredText(authorizationId,"authorizationId",16), ev=requiredText(auditEventId,"auditEventId",16);
 const task=positiveId(taskId), digest=validDigest(inspectionDigest), issued=iso(issuedAt,"issuedAt"), expires=iso(expiresAt,"expiresAt");
 const lifetime=Date.parse(expires)-Date.parse(issued);
 if(lifetime<=0 || lifetime>900000) throw new Error("Manual resume authorization must expire within 15 minutes.");
 const insert=db.prepare("INSERT INTO owner_manual_resume_authorizations (authorization_id,owner_id,task_id,scope,inspection_digest,issued_at,expires_at) VALUES (?,'owner',?,'manual_resume',?,?,?)").bind(id,task,digest,issued,expires);
 const audit=auditInsert(db,id,ev,task,digest,"issued",issued);
 const r=await db.batch([insert,audit]);
 if(changes(r?.[0])!==1 || changes(r?.[1])!==1) throw new Error("Manual resume authorization issuance was not fully audited.");
 return Object.freeze({issued:true,authorizationId:id,taskId:task,scope:"manual_resume",inspectionDigest:digest,issuedAt:issued,expiresAt:expires,executionInvoked:false});
}
export async function revokeOwnerManualResumeAuthorization({db,principal,authorizationId,auditEventId,taskId,inspectionDigest,now=Date.now()}={}) {
 validateDatabase(db); assertOwner(principal);
 const id=requiredText(authorizationId,"authorizationId",16), ev=requiredText(auditEventId,"auditEventId",16);
 const task=positiveId(taskId), digest=validDigest(inspectionDigest), at=iso(now,"now");
 const update=db.prepare("UPDATE owner_manual_resume_authorizations SET revoked_at=? WHERE authorization_id=? AND owner_id='owner' AND task_id=? AND inspection_digest=? AND expires_at>? AND revoked_at IS NULL AND consumed_at IS NULL").bind(at,id,task,digest,at);
 const audit=auditInsert(db,id,ev,task,digest,"revoked",at), r=await db.batch([update,audit]);
 const changed=changes(r?.[0])===1, recorded=changes(r?.[1])===1;
 if(!changed) return {revoked:false,reason:"authorization_not_current"};
 if(!recorded) throw new Error("Manual resume authorization revocation audit is inconsistent.");
 return {revoked:true,authorizationId:id,revokedAt:at,executionInvoked:false};
}
export async function consumeOwnerManualResumeAuthorization({db,principal,authorizationId,auditEventId,taskId,inspectionDigest,expectedTaskSnapshot,now=Date.now()}={}) {
 validateDatabase(db); assertOwner(principal);
 const id=requiredText(authorizationId,"authorizationId",16), ev=requiredText(auditEventId,"auditEventId",16);
 const task=positiveId(taskId), digest=validDigest(inspectionDigest), at=iso(now,"now");
 let updateSql="UPDATE owner_manual_resume_authorizations SET consumed_at=?,consumed_by='owner' WHERE authorization_id=? AND owner_id='owner' AND task_id=? AND scope='manual_resume' AND inspection_digest=? AND expires_at>? AND revoked_at IS NULL AND consumed_at IS NULL";
 const updateValues=[at,id,task,digest,at];
 if(expectedTaskSnapshot!==undefined){
  const snapshot=expectedTaskSnapshot;
  if(!snapshot || snapshot.taskId!==task || typeof snapshot.status!=="string" || !snapshot.status ||
     typeof snapshot.recoveryState!=="string" || !snapshot.recoveryState ||
     !Number.isSafeInteger(snapshot.leaseGeneration) || snapshot.leaseGeneration<0 ||
     typeof snapshot.updatedAt!=="string" || !Number.isFinite(Date.parse(snapshot.updatedAt)) ||
     new Date(snapshot.updatedAt).toISOString()!==snapshot.updatedAt) {
   throw new Error("expectedTaskSnapshot is invalid.");
  }
  updateSql+=" AND EXISTS (SELECT 1 FROM agent_tasks WHERE id=? AND status=? AND recovery_state=? AND lease_generation=? AND updated_at=?)";
  updateValues.push(task,snapshot.status,snapshot.recoveryState,snapshot.leaseGeneration,snapshot.updatedAt);
 }
 const update=db.prepare(updateSql).bind(...updateValues);
 const audit=auditInsert(db,id,ev,task,digest,"consumed",at), r=await db.batch([update,audit]);
 const changed=changes(r?.[0])===1, recorded=changes(r?.[1])===1;
 if(!changed) return {consumed:false,reason:"authorization_not_current_or_tuple_mismatch"};
 if(!recorded) throw new Error("Manual resume authorization consumption audit is inconsistent.");
 return Object.freeze({consumed:true,authorizationId:id,taskId:task,consumedAt:at,auditRecorded:true,executionInvoked:false,taskResumed:false});
}
