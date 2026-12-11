const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const dataPath = process.env.DATA_FILE || path.join(__dirname, 'data', 'rooms.json');
let rooms = {};
try { rooms = JSON.parse(fs.readFileSync(dataPath, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const clients = new Map();
const isCloud = !!process.env.VERCEL;
async function readRoom(id, forWrite = false) {
 if (!/^[a-f0-9]{12}$/.test(id || '')) return {room:null};
 if (!isCloud) return {room:rooms[id]};
 const {get,head} = require('@vercel/blob');
 const before = forWrite ? await head(`rooms/${id}.json`).catch(e=>{if(e instanceof require('@vercel/blob').BlobNotFoundError)return null;throw e}) : null;
 if(forWrite && !before)return {room:null};
 const result = await get(`rooms/${id}.json`, {access:'private',useCache:false});
 if (!result || result.statusCode !== 200) return {room:null};
 const content=await new Response(result.stream).text();
 if (!forWrite) return {room:JSON.parse(content)};
 const after=await head(`rooms/${id}.json`);
 if(before.etag!==after.etag) throw new (require('@vercel/blob').BlobPreconditionFailedError)();
 return {room:JSON.parse(content),etag:after.etag};
}
async function saveRoom(id,room,etag) {
 if (!isCloud) { rooms[id]=room; persist(); return; }
 const {put} = require('@vercel/blob');
 await put(`rooms/${id}.json`,JSON.stringify(room),{access:'private',addRandomSuffix:false,contentType:'application/json',...(etag ? {ifMatch:etag} : {})});
}

function persist() { fs.mkdirSync(path.dirname(dataPath), { recursive: true }); const temp = dataPath + '.tmp'; fs.writeFileSync(temp, JSON.stringify(rooms), { mode: 0o600 }); fs.renameSync(temp, dataPath); }
function send(res, code, data) { res.writeHead(code, {'Content-Type':'application/json', 'Cache-Control':'no-store'}); res.end(JSON.stringify(data)); }
function token() { return crypto.randomBytes(24).toString('hex'); }
function publicRoom(room, role) {
 const {tokens, ...rest} = room;
 if (role === 'master') return {...rest, tokens};
 // Only operators and the moderator need drafts. Display links expose the live script only.
 if (role !== 'matador') rest.scripts = ['presenter','timer'].includes(role) ? room.scripts.filter(s => s.id === room.activeScriptId) : [];
 return rest;
}
function broadcast(id) { for (const c of clients.get(id) || []) c.res.write(`data: ${JSON.stringify(publicRoom(rooms[id], c.role))}\n\n`); }
function remaining(s) { return s.timer.running ? s.timer.remaining - (Date.now() - s.timer.startedAt) : s.timer.remaining; }
function validSessions(s) { return Array.isArray(s) && s.length <= 500 && s.every(x => x && typeof x.title === 'string' && x.title.length <= 300 && typeof x.speaker === 'string' && x.speaker.length <= 300 && typeof x.time === 'string' && x.time.length <= 30 && Number.isFinite(x.duration) && x.duration >= 1 && x.duration <= 86400); }
const roles = ['master','stage','call','presenter','timer','matador','clock'];
const handler = async (req,res) => {
 try {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
   let body = {};
   if (req.method === 'POST') { const origin=req.headers.origin; if(origin && origin !== `${req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')}://${req.headers.host}`) return send(res,403,{error:'Origin tidak diizinkan'}); let raw=''; for await (const part of req) { raw += part; if (raw.length > 1000000) return send(res,413,{error:'Data terlalu besar'}); } try { body = JSON.parse(raw || '{}'); if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error(); } catch { return send(res,400,{error:'JSON tidak valid'}); } }
   if (url.pathname === '/api/rooms' && req.method === 'POST') {
    const id = crypto.randomBytes(6).toString('hex'); const tokens = Object.fromEntries(roles.map(r => [r,token()]));
    const newRoom = {id, tokens, eventName:'Event Baru', sessions:[{time:'',title:'Sesi pertama',speaker:'',duration:600}], current:0, timer:{remaining:600000,running:false,startedAt:null}, message:'', scripts:[], activeScriptId:null, flash:null, updatedAt:Date.now()}; await saveRoom(id,newRoom); return send(res,201,{id,tokens});
   }
   const id = url.searchParams.get('room'), key = url.searchParams.get('token'); const {room,etag} = await readRoom(id, url.pathname === '/api/action' && req.method === 'POST'); const role = room && roles.find(r => room.tokens[r] === key);
   if (!role) return send(res,403,{error:'Tautan room tidak valid'});
   if (url.pathname === '/api/qr' && req.method === 'GET') {
    const target=url.searchParams.get('role');
    if (role !== 'master' || !roles.includes(target)) return send(res,403,{error:'Akses ditolak'});
    const origin=`${req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')}://${req.headers.host}`;
    const link=`${origin}/#room=${encodeURIComponent(id)}&token=${encodeURIComponent(room.tokens[target])}`;
    const svg=await require('qrcode').toString(link,{type:'svg',errorCorrectionLevel:'M',margin:2});
    res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"});return res.end(svg);
   }

   if (url.pathname === '/api/events' && req.method === 'GET' && !isCloud) { res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'}); res.write(`data: ${JSON.stringify(publicRoom(room,role))}\n\n`); const list=clients.get(id)||new Set(); const c={res,role}; list.add(c); clients.set(id,list); const heartbeat=setInterval(()=>res.write(': heartbeat\n\n'),15000); res.on('close',()=>{clearInterval(heartbeat);list.delete(c);if(!list.size)clients.delete(id)}); return; }
   if (url.pathname === '/api/state' && req.method === 'GET') return send(res,200,{role,state:publicRoom(room,role),streaming:!isCloud});
   if (url.pathname !== '/api/action' || req.method !== 'POST') return send(res,404,{error:'Tidak ditemukan'});
   const operator = ['master','stage','call'].includes(role); const master = role === 'master'; const a=body.action;
   if (['start','pause','reset','next','select','adjust','message','flash'].includes(a) && !operator) return send(res,403,{error:'Akses ditolak'});
   if (['rundown','load','settings'].includes(a) && !master) return send(res,403,{error:'Akses ditolak'});
   if (['saveScript','showScript','deleteScript','hideScript','scrollScript'].includes(a) && !['master','matador'].includes(role)) return send(res,403,{error:'Akses ditolak'});
   const reset=()=>{room.timer={remaining:(room.sessions[room.current]?.duration||600)*1000,running:false,startedAt:null};};
   switch(a) {
    case 'start': if(!room.timer.running){room.timer.startedAt=Date.now();room.timer.running=true;} break;
    case 'pause': if(room.timer.running){room.timer.remaining=remaining(room);room.timer.running=false;room.timer.startedAt=null;} break;
    case 'reset': reset(); break;
    case 'next': room.current=Math.min(room.current+1,room.sessions.length-1);reset();break;
    case 'select': if(!Number.isInteger(body.index)||body.index<0||body.index>=room.sessions.length) return send(res,400,{error:'Sesi tidak valid'});room.current=body.index;reset();break;
    case 'adjust': if(!Number.isFinite(body.ms)||Math.abs(body.ms)>3600000) return send(res,400,{error:'Penyesuaian tidak valid'});room.timer.remaining+=body.ms;break;
    case 'message': room.message=String(body.message||'').slice(0,300);break;
    case 'flash': room.flash={target:['stage','timer','matador'].includes(body.target)?body.target:'stage',kind:body.kind==='note'?'note':'timer',at:Date.now()};break;
    case 'rundown': { if(!validSessions(body.sessions)||!body.sessions.length) return send(res,400,{error:'Rundown tidak valid'});const oldDuration=room.sessions[room.current]?.duration;const keep=Number.isInteger(body.currentIndex)&&body.currentIndex>=0&&body.currentIndex<body.sessions.length&&body.sessions[body.currentIndex].duration===oldDuration;room.eventName=String(body.eventName||'Event Baru').slice(0,200);room.sessions=body.sessions.map(({time,title,speaker,duration})=>({time,title,speaker,duration}));room.current=keep?body.currentIndex:0;if(!keep)reset();break;}
    case 'settings': {const warning=Number(body.warning),critical=Number(body.critical);if(!Number.isFinite(warning)||!Number.isFinite(critical)||warning<0||critical<0||warning<critical||warning>1440)return send(res,400,{error:'Waktu peringatan tidak valid'});room.settings={warning,critical,blackout:!!body.blackout,showSession:!!body.showSession};break;}
    case 'saveScript': {let script=room.scripts.find(x=>x.id===body.id);if(!script){script={id:token().slice(0,12),owner:role};room.scripts.push(script);} if(script.owner!==role && !master) return send(res,403,{error:'Akses ditolak'});script.title=String(body.title||'Naskah').slice(0,180);script.text=String(body.text||'').slice(0,30000);break;}
    case 'showScript': if(!room.scripts.some(x=>x.id===body.id)) return send(res,400,{error:'Naskah tidak ditemukan'});room.activeScriptId=body.id;room.scroll={offset:0,running:false,startedAt:null,speed:30};break;
    case 'hideScript': room.activeScriptId=null;room.scroll=null;break;
    case 'scrollScript': {if(!room.activeScriptId)return send(res,400,{error:'Pilih teks terlebih dahulu'});const scroll=room.scroll||{offset:0,running:false,startedAt:null,speed:30};const now=Date.now();const current=scroll.offset+(scroll.running?(now-scroll.startedAt)*scroll.speed/1000:0);if(body.command==='start'){scroll.offset=current;scroll.startedAt=now;scroll.running=true}else if(body.command==='pause'){scroll.offset=current;scroll.startedAt=null;scroll.running=false}else if(body.command==='reset'){scroll.offset=0;scroll.startedAt=scroll.running?now:null}else if(body.command==='speed'){const speed=Number(body.speed);if(!Number.isFinite(speed)||speed<5||speed>120)return send(res,400,{error:'Kecepatan tidak valid'});scroll.offset=current;scroll.startedAt=scroll.running?now:null;scroll.speed=speed}else return send(res,400,{error:'Perintah gulir tidak valid'});room.scroll=scroll;break;}
    case 'deleteScript': {const script=room.scripts.find(x=>x.id===body.id);if(!script || (script.owner!==role && !master)) return send(res,403,{error:'Akses ditolak'});room.scripts=room.scripts.filter(x=>x.id!==body.id);if(room.activeScriptId===body.id){room.activeScriptId=null;room.scroll=null;}break;}
    case 'load': {const p=body.project;if(!p||!validSessions(p.sessions)||!p.sessions.length||!Array.isArray(p.scripts)||p.scripts.length>200)return send(res,400,{error:'Proyek tidak valid'});room.eventName=String(p.eventName||'Event Baru').slice(0,200);room.sessions=p.sessions;room.scripts=p.scripts.map(x=>({id:token().slice(0,12),owner:'master',title:String(x.title||'').slice(0,180),text:String(x.text||'').slice(0,30000)}));room.activeScriptId=null;room.current=0;room.message='';reset();break;}
    default:return send(res,400,{error:'Aksi tidak dikenal'});
   }
   room.updatedAt=Date.now();await saveRoom(id,room,etag);if(!isCloud) broadcast(id);return send(res,200,{ok:true,state:publicRoom(room,role)});
  }
  if(req.method!=='GET') return send(res,405,{error:'Method tidak didukung'});
  const file = url.pathname === '/app.js' ? 'app.js' : url.pathname === '/style.css' ? 'style.css' : 'index.html';
  res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});fs.createReadStream(path.join(__dirname,'public',file)).pipe(res);
 } catch(e) { console.error(e); if(!res.headersSent) send(res,e instanceof require('@vercel/blob').BlobPreconditionFailedError ? 409 : 500,{error:e instanceof require('@vercel/blob').BlobPreconditionFailedError ? 'Data berubah di perangkat lain. Coba lagi.' : 'Kesalahan server'}); else res.end(); }
};
const server = http.createServer(handler);
if(require.main===module) server.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Event Control ready'));
module.exports=server;
module.exports.handler=handler;
