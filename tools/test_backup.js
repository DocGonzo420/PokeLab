// Checks that the Poke Lab backup file carries the Collections page's collections and binders and the Art Gallery's picks.
// Run: node tools/test_backup.js   (reads those helpers straight out of index.html)
"use strict";
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const src = html.slice(html.indexOf("const COLLECT_KEY"), html.indexOf("async function makeBackup"));
const mem = {}; globalThis.localStorage = { getItem: k => k in mem ? mem[k] : null, setItem: (k, v) => { mem[k] = String(v); } };
const { collectForBackup, restoreCollect } = new Function(src + "\nreturn { collectForBackup, restoreCollect };")();
const assert=require("assert");
assert.strictEqual(collectForBackup(),null,"nothing saved yet");
mem["pokelab-collect-v1"]=JSON.stringify({v:1,colls:[{id:"a1",kind:"set",key:"me5",name:"Pitch Black",star:true,checked:{"me5-1":1}},{id:"b1",kind:"list",binder:true,name:"Blue",ids:["x",null,"y"],cols:4,rows:3}],fx:{rate:1.1,at:1}});
mem["pokelab-art-v1"]=JSON.stringify({picks:["me5-1","me5-2"],aTier:""});
const bk=JSON.parse(JSON.stringify(collectForBackup()));assert.strictEqual(bk.colls.length,2);assert.deepStrictEqual(bk.picks,["me5-1","me5-2"]);
// a fresh phone
for(const k in mem)delete mem[k];
assert.strictEqual(restoreCollect(bk),2);const S=JSON.parse(mem["pokelab-collect-v1"]);
assert.deepStrictEqual(S.colls[1].ids,["x",null,"y"]);assert.strictEqual(S.colls[0].star,true);assert.deepStrictEqual(S.colls[0].checked,{"me5-1":1});
assert.deepStrictEqual(JSON.parse(mem["pokelab-art-v1"]).picks,["me5-1","me5-2"]);
assert.strictEqual(restoreCollect(bk),0,"loading the same file twice adds nothing");
assert.strictEqual(JSON.parse(mem["pokelab-art-v1"]).picks.length,2);
assert.strictEqual(restoreCollect(undefined),0,"older backups have no collections");
assert.strictEqual(restoreCollect({v:1,colls:[{id:"../x",kind:"set",name:"x"},{id:"ok",kind:"weird",name:"x"},{id:"ok2",kind:"list",name:5}]}),0,"junk is skipped");
console.log("backup collections: ok");
