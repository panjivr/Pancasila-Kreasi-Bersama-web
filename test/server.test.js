const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'pk-event-'));
process.env.DATA_FILE=path.join(dir,'rooms.json');
const server=require('../server');
let base;
before(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`});
after(async()=>{await new Promise(resolve=>server.close(resolve));fs.rmSync(dir,{recursive:true,force:true})});
async function post(url,body,headers={}) {const r=await fetch(base+url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});return {status:r.status,body:await r.json()}}
async function setup(){return (await post('/api/rooms',{})).body}
function url(room,role,route){return `/api/${route}?room=${room.id}&token=${room.tokens[role]}`}
async function getState(room,role){return (await (await fetch(base+url(room,role,'state'))).json()).state}
test('room controls, role permissions, and persistence',async()=>{const room=await setup();assert.equal((await post(url(room,'presenter','action'),{action:'start'})).status,403);assert.equal((await post(url(room,'master','action'),{action:'rundown',eventName:'Event',sessions:[{time:'09:00',title:'Opening',speaker:'MC',duration:60},{time:'09:01',title:'Talk',speaker:'A',duration:120}]})).status,200);await post(url(room,'stage','action'),{action:'start'});await new Promise(r=>setTimeout(r,40));await post(url(room,'call','action'),{action:'pause'});let state=await getState(room,'presenter');assert.equal(state.timer.running,false);assert(state.timer.remaining<60000);assert.equal(state.tokens,undefined);await post(url(room,'master','action'),{action:'next'});state=await getState(room,'timer');assert.equal(state.current,1);assert.equal(state.timer.remaining,120000);assert.equal(JSON.parse(fs.readFileSync(process.env.DATA_FILE)).hasOwnProperty(room.id),true)});
test('drafts are private to editors until shown',async()=>{const room=await setup();await post(url(room,'matador','action'),{action:'saveScript',title:'Draft',text:'private'});let master=await getState(room,'master');assert.equal(master.scripts.length,1);assert.deepEqual((await getState(room,'presenter')).scripts,[]);assert.deepEqual((await getState(room,'timer')).scripts,[]);await post(url(room,'master','action'),{action:'showScript',id:master.scripts[0].id});assert.equal((await getState(room,'presenter')).scripts[0].text,'private');assert.deepEqual((await getState(room,'timer')).scripts,[])});
test('rejects cross-origin requests and malformed actions',async()=>{const room=await setup();assert.equal((await post(url(room,'master','action'),{action:'start'},{origin:'https://example.com'})).status,403);assert.equal((await post(url(room,'master','action'),null)).status,400);assert.equal((await post(url(room,'master','action'),{action:'select',index:10})).status,400);assert.equal((await post(url(room,'master','action'),{action:'rundown',sessions:[]})).status,400);assert.equal((await fetch(base+'/api/state?room=bad&token=bad')).status,403)});
