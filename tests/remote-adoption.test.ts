import test from 'node:test';
import assert from 'node:assert/strict';
import {mayAdoptRemote} from '../src/html-runtime/stage-remote-adoption.ts';
const clean={hasDraft:false,conflict:false,writing:false,online:true,editing:false};
test('clean online views receive verified remote updates',()=>assert.equal(mayAdoptRemote(clean),true));
test('unsaved edits, conflicts, ongoing writes and offline sessions are protected',()=>{for(const key of ['hasDraft','conflict','writing','editing'] as const)assert.equal(mayAdoptRemote({...clean,[key]:true}),false);assert.equal(mayAdoptRemote({...clean,online:false}),false);});
