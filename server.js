const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

// [الاسم، النوع، السعر، مجموعة اللون]
const cities = [
  ["البداية", "start", 0, null],
  ["القاهرة", "property", 600, "oasis"],
  ["صندوق الحظ", "chance", 0, null],
  ["الإسكندرية", "property", 700, "oasis"],
  ["ضريبة", "tax", 200, null],
  ["محطة مصر", "station", 500, "transport"],
  ["الجيزة", "property", 800, "upper"],
  ["فرصة ذهبية", "chance", 0, null],
  ["الأقصر", "property", 900, "upper"],
  ["زيارة السجن", "jail", 0, null],
  ["أسوان", "property", 1000, "delta"],
  ["صندوق الحظ", "chance", 0, null],
  ["السويس", "property", 1100, "delta"],
  ["محطة القطار", "station", 500, "transport"],
  ["الإسماعيلية", "property", 1200, "canal"],
  ["ضريبة", "tax", 300, null],
  ["شرم الشيخ", "property", 1400, "canal"],
  ["فرصة ذهبية", "chance", 0, null],
  ["الغردقة", "property", 1500, "tourism"],
  ["السجن", "jail", 0, null],
  ["طنطا", "property", 1600, "tourism"],
  ["صندوق الحظ", "chance", 0, null],
  ["المنصورة", "property", 1700, "luxury"],
  ["محطة الميناء", "station", 500, "transport"],
  ["بورسعيد", "property", 1800, "luxury"],
  ["ضريبة", "tax", 400, null],
  ["دمياط", "property", 1900, "vip"],
  ["فرصة ذهبية", "chance", 0, null],
  ["العلمين", "property", 2100, "vip"],
  ["استراحة", "rest", 0, null],
  ["مكة المكرمة", "property", 2400, "royal"],
  ["المدينة المنورة", "property", 2600, "royal"]
];

const colors = ["#ff6464", "#4f9cff", "#36c98b", "#b47cff"];

function fresh(settings) {
  return {
    settings: {
      startMoney: 5000,
      passMoney: 1000,
      maxPlayers: 4,
      ...settings
    },
    players: [],
    turn: 0,
    round: 1,
    started: false,
    log: ["أهلاً بك في بنك الحظ العربية!"],
    owners: {},
    houses: {}, // { tileIndex: count (0-5) }
    finished: false
  };
}

function pub(room) {
  return {
    ...room,
    players: room.players.map(p => ({ ...p, socketId: undefined }))
  };
}

function addLog(r, s) {
  r.log.unshift(s);
  r.log = r.log.slice(0, 15);
}

function nextTurn(r) {
  if (!r.players.length) return;
  let tries = 0;
  do {
    r.turn = (r.turn + 1) % r.players.length;
    tries++;
  } while (r.players[r.turn].bankrupt && tries < r.players.length);
  if (r.turn === 0) r.round++;
}

function ownsColorGroup(r, playerId, group) {
  if (!group) return false;
  let count = 0;
  cities.forEach((c, idx) => {
    if (c[3] === group && r.owners[idx] === playerId) count++;
  });
  return count >= 2;
}

function roll(r, p) {
  if (!r.started || r.finished || r.players[r.turn]?.id !== p.id || p.bankrupt) return;
  const a = 1 + Math.floor(Math.random() * 6);
  const b = 1 + Math.floor(Math.random() * 6);
  const steps = a + b;
  const old = p.pos;
  p.pos = (p.pos + steps) % cities.length;

  if (p.pos < old) {
    const passVal = Number(r.settings.passMoney || 1000);
    p.money += passVal;
    addLog(r, `مرّ ${p.name} من البداية وحصل على ${passVal} جنيه.`);
  }

  const [name, type, price] = cities[p.pos];
  addLog(r, `${p.name} رمى ${a} + ${b} وتحرك إلى ${name}.`);

  if (type === "property" || type === "station") {
    const owner = r.owners[p.pos];
    if (!owner && p.money >= price) {
      p.pending = p.pos;
      addLog(r, `${name} متاحة للشراء مقابل ${price} جنيه.`);
    } else if (owner && owner !== p.id) {
      const other = r.players.find(x => x.id === owner);
      const h = r.houses[p.pos] || 0;
      const baseRent = Math.round(price * (type === "station" ? 0.18 : 0.12));
      const rent = baseRent + h * Math.round(price * 0.2);
      p.money -= rent;
      if (other) other.money += rent;
      addLog(r, `دفع ${p.name} إيجاراً قدره ${rent} جنيه إلى ${other?.name || "المالك"}.`);
    }
  } else if (type === "tax") {
    p.money -= price;
    addLog(r, `دفع ${p.name} ضريبة ${price} جنيه.`);
  } else if (type === "chance") {
    const n = Math.floor(Math.random() * 4);
    const vals = [300, -250, 500, -150];
    const msg = ["مكافأة!", "غرامة مفاجئة!", "هدية من البنك!", "إصلاحات طارئة!"];
    p.money += vals[n];
    addLog(r, `${msg[n]} ${p.name}: ${vals[n] > 0 ? "+" : ""}${vals[n]} جنيه.`);
  } else if (type === "jail") {
    p.jailed = 1;
    addLog(r, `${p.name} دخل السجن، وسيفوّت دوره القادم.`);
  }

  if (p.money < 0) {
    p.bankrupt = true;
    addLog(r, `${p.name} أعلن إفلاسه!`);
  }
  if (r.players.filter(x => !x.bankrupt).length <= 1) {
    r.finished = true;
    addLog(r, "انتهت المباراة!");
  }
}

function broadcast(code) {
  const r = rooms.get(code);
  if (r) io.to(code).emit("state", pub(r));
}

io.on("connection", socket => {
  socket.on("create", ({ name, settings }, cb) => {
    let code = Math.random().toString(36).slice(2, 7).toUpperCase();
    while (rooms.has(code)) code = Math.random().toString(36).slice(2, 7).toUpperCase();
    const r = fresh(settings || {});
    rooms.set(code, r);
    joinRoom(socket, code, name || "اللاعب الأول", cb);
  });

  socket.on("join", ({ code, name }, cb) =>
    joinRoom(socket, (code || "").toUpperCase(), name || "لاعب", cb)
  );

  function joinRoom(sock, code, name, cb) {
    const r = rooms.get(code);
    if (!r) return cb?.({ error: "الغرفة غير موجودة." });
    if (r.started) return cb?.({ error: "المباراة بدأت بالفعل." });
    if (r.players.length >= Number(r.settings.maxPlayers || 4))
      return cb?.({ error: "الغرفة مكتملة." });
    const p = {
      id: sock.id,
      name: String(name).slice(0, 18),
      money: Number(r.settings.startMoney || 5000),
      pos: 0,
      color: colors[r.players.length],
      bankrupt: false,
      jailed: 0,
      pending: null
    };
    r.players.push(p);
    sock.join(code);
    sock.data.room = code;
    addLog(r, `${p.name} انضم إلى الغرفة.`);
    cb?.({ code, id: p.id });
    broadcast(code);
  }

  socket.on("bot", ({ code }, cb) => {
    const r = rooms.get((code || "").toUpperCase());
    if (!r) return cb?.({ error: "الغرفة غير موجودة." });
    if (r.started) return cb?.({ error: "المباراة بدأت." });
    if (r.players.length >= Number(r.settings.maxPlayers || 4))
      return cb?.({ error: "الغرفة مكتملة." });
    r.players.push({
      id: "bot-" + Math.random().toString(36).slice(2),
      name: "الكمبيوتر " + (r.players.filter(p => p.id.startsWith("bot-")).length + 1),
      money: Number(r.settings.startMoney || 5000),
      pos: 0,
      color: colors[r.players.length],
      bankrupt: false,
      bot: true,
      jailed: 0,
      pending: null
    });
    addLog(r, "تمت إضافة لاعب آلي.");
    broadcast(code);
    cb?.({ ok: true });
  });

  socket.on("start", ({ code }, cb) => {
    const r = rooms.get((code || "").toUpperCase());
    if (!r) return cb?.({ error: "الغرفة غير موجودة." });
    if (r.started) return cb?.({ error: "المباراة بدأت بالفعل." });
    if (r.players.length < 2) return cb?.({ error: "أضف لاعباً آخر أو بوتاً أولاً." });
    r.started = true;
    addLog(r, "بدأت المباراة!");
    broadcast(code);
    cb?.({ ok: true });
  });

  socket.on("roll", ({ code }, cb) => {
    const r = rooms.get((code || "").toUpperCase());
    if (!r) return;
    const p = r.players.find(x => x.id === socket.id);
    if (!p) return cb?.({ error: "لاعب غير معروف." });
    if (r.players[r.turn]?.id !== p.id) return cb?.({ error: "ليس دورك الآن." });
    if (p.pending != null) return cb?.({ error: "اختر شراء أو تخطي المدينة أولاً." });

    if (p.jailed) {
      p.jailed = 0;
      addLog(r, `${p.name} خرج من السجن بعد تفويت دور.`);
      nextTurn(r);
    } else {
      roll(r, p);
      // لا تنقل الدور إذا كان لدى اللاعب قرار شراء معلق
      if (p.pending == null) nextTurn(r);
    }

    broadcast(code);
    cb?.({ ok: true });
    runBots(code);
  });

  socket.on("buy", ({ code }, cb) => {
    const r = rooms.get((code || "").toUpperCase());
    const p = r?.players.find(x => x.id === socket.id);
    if (!p || p.pending == null) return;
    const pos = p.pending;
    const price = cities[pos][2];
    if (r.players[r.turn]?.id !== p.id) return cb?.({ error: "ليس دورك الآن." });
    if (p.money >= price) {
      p.money -= price;
      r.owners[pos] = p.id;
      addLog(r, `${p.name} اشترى ${cities[pos][0]}!`);
    }
    p.pending = null;
    nextTurn(r);
    broadcast(code);
    cb?.({ ok: true });
    runBots(code);
  });

  socket.on("passBuy", ({ code }) => {
    const r = rooms.get((code || "").toUpperCase());
    const p = r?.players.find(x => x.id === socket.id);
    if (p && p.pending != null) {
      p.pending = null;
      nextTurn(r);
      broadcast(code);
      runBots(code);
    }
  });

  // حدث بناء البيوت (يشترط امتلاك مدينتين من نفس اللون)
  socket.on("build", ({ code, pos }, cb) => {
    const r = rooms.get((code || "").toUpperCase());
    const p = r?.players.find(x => x.id === socket.id);
    if (!r || !p) return;
    const city = cities[pos];
    if (!city || city[1] !== "property" || r.owners[pos] !== p.id)
      return cb?.({ error: "لا تملك هذه المدينة." });
    if (!ownsColorGroup(r, p.id, city[3]))
      return cb?.({ error: "امتلك مدينتين من نفس اللون للبناء." });
    const h = r.houses[pos] || 0;
    if (h >= 5) return cb?.({ error: "وصلت للحد الأقصى (فندق)." });
    const cost = Math.round(city[2] * 0.5);
    if (p.money < cost) return cb?.({ error: "رصيدك غير كافٍ للبناء." });
    p.money -= cost;
    r.houses[pos] = h + 1;
    addLog(r, `${p.name} بنى في ${city[0]}!`);
    broadcast(code);
    cb?.({ ok: true });
  });

  // حدث الشات داخل الجيم
  socket.on("chat", ({ code, text }) => {
    const roomCode = (code || socket.data.room || "").toUpperCase();
    const r = rooms.get(roomCode);
    const p = r?.players.find(x => x.id === socket.id);
    if (!r || !p || !text) return;
    const clean = String(text).trim().slice(0, 140);
    if (!clean) return;
    io.to(roomCode).emit("chat", {
      sender: p.name,
      color: p.color,
      text: clean,
      time: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })
    });
  });

  socket.on("settings", ({ code, settings }, cb) => {
    const r = rooms.get((code || "").toUpperCase());
    if (!r || r.started)
      return cb?.({ error: "لا يمكن تعديل الإعدادات بعد بدء المباراة." });
    r.settings = { ...r.settings, ...settings };
    broadcast(code);
    cb?.({ ok: true });
  });

  socket.on("disconnect", () => {
    const code = socket.data.room;
    const r = rooms.get(code);
    if (!r) return;
    const p = r.players.find(x => x.id === socket.id);
    if (p) {
      p.disconnected = true;
      addLog(r, `${p.name} انقطع اتصاله.`);
      broadcast(code);
    }
  });
});

function runBots(code) {
  const r = rooms.get(code);
  if (!r || !r.started) return;
  const p = r.players[r.turn];
  if (!p?.bot || r.finished) return;

  setTimeout(() => {
    const live = rooms.get(code);
    if (!live || live.players[live.turn]?.id !== p.id) return;

    if (p.pending != null) {
      const pos = p.pending;
      const price = cities[pos][2];
      if (p.money > price * 1.3) {
        p.money -= price;
        live.owners[pos] = p.id;
        addLog(live, `${p.name} اشترى ${cities[pos][0]}.`);
      }
      p.pending = null;
      nextTurn(live);
    } else if (p.jailed) {
      p.jailed = 0;
      nextTurn(live);
    } else {
      roll(live, p);
      if (p.pending == null) nextTurn(live);
    }

    broadcast(code);
    runBots(code);
  }, 850);
}

server.listen(process.env.PORT || 3000, () => console.log("Bank AlHaz running"));
