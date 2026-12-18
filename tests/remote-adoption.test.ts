import test from 'node:test';
import assert from 'node:assert/strict';
import {mayAdoptRemote} from '../src/html-runtime/stage-remote-adoption.ts';
const clean={hasDraft:false,conflict:false,writing:false,online:true,editing:false};
test('clean online views receive verified remote updates',()=>assert.equal(mayAdoptRemote(clean),true));
test('unsaved edits, conflicts, ongoing writes and offline sessions are protected',()=>{for(const key of ['hasDraft','conflict','writing','editing'] as const)assert.equal(mayAdoptRemote({...clean,[key]:true}),false);assert.equal(mayAdoptRemote({...clean,online:false}),false);});

import {StageOfflineJournal, mergeStageRows, sameLedgerRows, snapshotHash, draftKey, recoveryDraftPrefix} from '../src/html-runtime/stage-offline.ts';
import {projectStageWorkspace} from '../src/html-runtime/auth-stage.ts';
import {buildStageCandidate} from '../src/html-runtime/stage-persistence.ts';
import type {Transaction} from '../src/types/finance.ts';
const owner={id:'rebase-fixture',email:'rebase@example.invalid',user_metadata:{}};
const a:Transaction={id:'a',date:'2026-12-18',createdAt:1,type:'cash_added',category:'Cash Added',amount:1000,paymentMethod:'Cash',notes:'fixture'};
const b:Transaction={...a,id:'b',createdAt:2,amount:300};
const rows=(...transactions:Transaction[])=>({transactions,lendItems:[]});
test('rebase keeps independent edits, remote adds, and local deletes',()=>{
  const base=rows(a,b),local=rows({...a,amount:1200}),remote=rows(a,b,{...a,id:'c',createdAt:3});
  const merged=mergeStageRows(base,local,remote);
  assert.ok(merged);assert.deepEqual(merged.transactions.map(t=>[t.id,t.amount]),[['a',1200],['c',1000]]);
});
test('rebase refuses conflicting edits or delete versus edit of one record',()=>{
  assert.equal(mergeStageRows(rows(a),rows({...a,amount:1200}),rows({...a,amount:1300})),null);
  assert.equal(mergeStageRows(rows(a),rows(),rows({...a,amount:1300})),null);
});
test('verified row equality does not depend on order',()=>{
  assert.equal(sameLedgerRows(rows(a,b),rows(b,a)),true);
});
test('journal rebases a metadata-only cloud change and keeps the unsaved edit',async()=>{
  const initial=projectStageWorkspace(owner,null),cloud=buildStageCandidate(owner,null,{...initial,...rows(a)},1);
  const mem=new Map<string,string>(),storage={getItem:(k:string)=>mem.get(k)??null,setItem:(k:string,v:string)=>{mem.set(k,v)},removeItem:(k:string)=>{mem.delete(k)}};
  const journal=new StageOfflineJournal(owner,cloud,await snapshotHash(cloud),storage);
  journal.save({...initial,...rows({...a,amount:1200})});
  const newer={...cloud,updatedAt:2};
  const rebased=new StageOfflineJournal(owner,newer,await snapshotHash(newer),storage);
  assert.equal(rebased.conflict,false);assert.equal(rebased.hasDraft,true);
  assert.equal(rebased.restore(projectStageWorkspace(owner,newer)).transactions[0].amount,1200);
});
test('legacy conflict is retained exactly; recovery never deletes it without a verified copy',async()=>{
  const initial=projectStageWorkspace(owner,null),cloud=buildStageCandidate(owner,null,{...initial,...rows(a)},1);
  const mem=new Map<string,string>(),storage={getItem:(k:string)=>mem.get(k)??null,setItem:(k:string,v:string)=>{mem.set(k,v)},removeItem:(k:string)=>{mem.delete(k)}};
  const raw=JSON.stringify({version:1,ownerId:owner.id,baseHash:'0'.repeat(64),savedAt:1,...rows({...a,amount:1200})});
  mem.set(draftKey(owner.id),raw);
  const journal=new StageOfflineJournal(owner,cloud,await snapshotHash(cloud),storage);
  assert.equal(journal.conflict,true);assert.equal(mem.get(draftKey(owner.id)),raw);
  const key=journal.archive();assert.ok(key.startsWith(recoveryDraftPrefix(owner.id)));assert.equal(mem.get(key),raw);assert.equal(mem.has(draftKey(owner.id)),false);
});
