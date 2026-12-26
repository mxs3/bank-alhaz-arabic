
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, "public")));
const rooms = new Map();
const cities = [
 ["البداية","start",0],["القاهرة","property",600],["صندوق الحظ","chance",0],["الإسكندرية","property",700],
 ["ضريبة","tax",200],["محطة مصر","station",500],["الجيزة","property",800],["فرصة ذهبية","chance",0],
 ["الأقصر","property",900],["زيارة السجن","jail",0],["أسوان","property",1000],["صندوق الحظ","chance",0],
 ["السويس","property",1100],["محطة القطار","station",500],["الإسماعيلية","property",1200],["ضريبة","tax",300],
 ["شرم الشيخ","property",1400],["فرصة ذهبية","chance",0],["الغردقة","property",1500],["السجن","jail",0],
 ["طنطا","property",1600],["صندوق الحظ","chance",0],["المنصورة","property",1700],["محطة الميناء","station",500],
 ["بورسعيد","property",1800],["ضريبة","tax",400],["دمياط","property",1900],["فرصة ذهبية","chance",0],
 ["العلمين","property",2100],["استراحة","rest",0],["مكة المكرمة","property",2400],["المدينة المنورة","property",2600]
];
const colors=["#ff6464","#4f9cff","#36c98b","#b47cff"];
function fresh(settings){
 return {settings, players:[], turn:0, round:1, started:false, log:["أهلاً بك في بنك الحظ العربية!"], owners:{}, houses:{}, finished:false};
}
function pub(room){
 return {...room, players:room.players.map(p=>({...p, socketId:undefined}))};
}
function addLog(r,s){r.log.unshift(s);r.log=r.log.slice(0,12);}
function nextTurn(r){
 if(!r.players.length)return;
 let tries=0;
 do {r.turn=(r.turn+1)%r.players.length; tries++;} while(r.players[r.turn].bankrupt && tries<r.players.length);
 if(r.turn===0)r.round++;
}
function roll(r,p){
 if(!r.started||r.finished||r.players[r.turn]?.id!==p.id||p.bankrupt)return;
 const a=1+Math.floor(Math.random()*6),b=1+Math.floor(Math.random()*6),steps=a+b;
 const old=p.pos;p.pos=(p.pos+steps)%cities.length;
 if(p.pos<old){p.money+=Number(r.settings.passMoney);addLog(r,`مرّ ${p.name} من البداية وحصل على ${r.settings.passMoney} جنيه.`);}
 const [name,type,price]=cities[p.pos];
 addLog(r,`${p.name} رمى ${a} + ${b} وتحرك إلى ${name}.`);
 if(type==="property"||type==="station"){
  const owner=r.owners[p.pos];
  if(!owner && p.money>=price){p.pending=p.pos;addLog(r,`${name} متاحة للشراء مقابل ${price} جنيه.`);}
  else if(owner && owner!==p.id){
   const other=r.players.find(x=>x.id===owner);
   const rent=Math.round(price*(type==="station"?0.18:0.12));
   p.money-=rent;if(other)other.money+=rent;
   addLog(r,`دفع ${p.name} إيجاراً قدره ${rent} جنيه إلى ${other?.name||"المالك"}.`);
  }
 } else if(type==="tax"){
  p.money-=price;addLog(r,`دفع ${p.name} ضريبة ${price} جنيه.`);
 } else if(type==="chance"){
  const n=Math.floor(Math.random()*4), vals=[300,-250,500,-150], msg=["مكافأة!","غرامة مفاجئة!","هدية من البنك!","إصلاحات طارئة!"];
  p.money+=vals[n];addLog(r,`${msg[n]} ${p.name}: ${vals[n]>0?"+":""}${vals[n]} جنيه.`);
 } else if(type==="jail"){p.jailed=1;addLog(r,`${p.name} دخل السجن، وسيفوّت دوره القادم.`);}
 if(p.money<0){p.bankrupt=true;addLog(r,`${p.name} أعلن إفلاسه!`);}
 if(r.players.filter(x=>!x.bankrupt).length<=1){r.finished=true;addLog(r,"انتهت المباراة!");}
}
function broadcast(code){const r=rooms.get(code);if(r)io.to(code).emit("state",pub(r));}
io.on("connection",socket=>{
 socket.on("create",({name,settings},cb)=>{
  let code=Math.random().toString(36).slice(2,7).toUpperCase();
  while(rooms.has(code))code=Math.random().toString(36).slice(2,7).toUpperCase();
  const r=fresh(settings||{});rooms.set(code,r);joinRoom(socket,code,name||"اللاعب الأول",cb);
 });
 socket.on("join",({code,name},cb)=>joinRoom(socket,(code||"").toUpperCase(),name||"لاعب",cb));
 function joinRoom(sock,code,name,cb){
  const r=rooms.get(code);if(!r)return cb?.({error:"الغرفة غير موجودة."});
  if(r.started)return cb?.({error:"المباراة بدأت بالفعل."});
  if(r.players.length>=Number(r.settings.maxPlayers||4))return cb?.({error:"الغرفة مكتملة."});
  const p={id:sock.id,name:String(name).slice(0,18),money:Number(r.settings.startMoney||5000),pos:0,color:colors[r.players.length],bankrupt:false,jailed:0,pending:null};
  r.players.push(p);sock.join(code);sock.data.room=code;addLog(r,`${p.name} انضم إلى الغرفة.`);cb?.({code,id:p.id});broadcast(code);
 }
 socket.on("bot",({code},cb)=>{
  const r=rooms.get((code||"").toUpperCase());if(!r)return cb?.({error:"الغرفة غير موجودة."});
  if(r.started)return cb?.({error:"المباراة بدأت."});
  if(r.players.length>=Number(r.settings.maxPlayers||4))return cb?.({error:"الغرفة مكتملة."});
  r.players.push({id:"bot-"+Math.random().toString(36).slice(2),name:"الكمبيوتر "+(r.players.filter(p=>p.id.startsWith("bot-")).length+1),money:Number(r.settings.startMoney||5000),pos:0,color:colors[r.players.length],bankrupt:false,bot:true,jailed:0,pending:null});
  addLog(r,"تمت إضافة لاعب آلي.");broadcast(code);cb?.({ok:true});
 });
 socket.on("start",({code},cb)=>{
  const r=rooms.get((code||"").toUpperCase());if(!r)return cb?.({error:"الغرفة غير موجودة."});
  if(r.started)return cb?.({error:"المباراة بدأت بالفعل."});
  if(r.players.length<2)return cb?.({error:"أضف لاعباً آخر أو بوتاً أولاً."});
  r.started=true;addLog(r,"بدأت المباراة!");broadcast(code);cb?.({ok:true});
 });
 socket.on("roll",({code},cb)=>{
  const r=rooms.get((code||"").toUpperCase());if(!r)return;
  const p=r.players.find(x=>x.id===socket.id);if(!p)return cb?.({error:"لاعب غير معروف."});
  if(r.players[r.turn]?.id!==p.id)return cb?.({error:"ليس دورك الآن."});
  if(p.jailed){p.jailed=0;addLog(r,`${p.name} خرج من السجن بعد تفويت دور.`);}
  else roll(r,p);
  nextTurn(r);broadcast(code);cb?.({ok:true});
  runBots(code);
 });
 socket.on("buy",({code},cb)=>{
  const r=rooms.get((code||"").toUpperCase()),p=r?.players.find(x=>x.id===socket.id);if(!p||p.pending==null)return;
  const pos=p.pending,price=cities[pos][2];
  if(r.players[r.turn]?.id!==p.id)return cb?.({error:"ليس دورك الآن."});
  if(p.money>=price){p.money-=price;r.owners[pos]=p.id;addLog(r,`${p.name} اشترى ${cities[pos][0]}!`);}
  p.pending=null;nextTurn(r);broadcast(code);cb?.({ok:true});runBots(code);
 });
 socket.on("passBuy",({code})=>{const r=rooms.get(code),p=r?.players.find(x=>x.id===socket.id);if(p){p.pending=null;nextTurn(r);broadcast(code);runBots(code);}});
 socket.on("settings",({code,settings},cb)=>{
  const r=rooms.get(code);if(!r||r.started)return cb?.({error:"لا يمكن تعديل الإعدادات بعد بدء المباراة."});
  r.settings={...r.settings,...settings};broadcast(code);cb?.({ok:true});
 });
 socket.on("disconnect",()=>{
  const code=socket.data.room,r=rooms.get(code);if(!r)return;
  const p=r.players.find(x=>x.id===socket.id);if(p){p.disconnected=true;addLog(r,`${p.name} انقطع اتصاله.`);broadcast(code);}
 });
});
function runBots(code){
 const r=rooms.get(code);if(!r||!r.started)return;
 const p=r.players[r.turn];if(!p?.bot||r.finished)return;
 setTimeout(()=>{
  const live=rooms.get(code);if(!live||live.players[live.turn]?.id!==p.id)return;
  if(p.pending!=null){const pos=p.pending,price=cities[pos][2];if(p.money>price*1.5){p.money-=price;live.owners[pos]=p.id;addLog(live,`${p.name} اشترى ${cities[pos][0]}.`);}p.pending=null;}
  else if(p.jailed)p.jailed=0;else roll(live,p);
  nextTurn(live);broadcast(code);runBots(code);
 },850);
}
server.listen(process.env.PORT||3000,()=>console.log("Bank AlHaz running"));
