
import cron from "node-cron";
import fs from "fs";

const TIMEZONE = "Asia/Jakarta";
const FILE = "./reminders.json";
const API = "https://api.aladhan.com/v1/timingsByCity";

let reminderStarted = false;
let lastSent = new Set();

function loadData() {
  if (!fs.existsSync(FILE)) {
    fs.writeFileSync(FILE, JSON.stringify({
      groups: {},
      custom: []
    }, null, 2));
  }

  return JSON.parse(fs.readFileSync(FILE, "utf8"));
}

function saveData(data) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function getDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function getDay() {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TIMEZONE,
    weekday: "short"
  }).format(new Date());
}

function getTime() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date());
}

async function getPrayerTimes() {
  const date = getDate().split("-").reverse().join("-");

  const url =
    `${API}/${date}?city=Bogor&country=Indonesia&method=20`;

  const response = await fetch(url);
  if (!response.ok) throw new Error("Gagal mengambil jadwal salat");

  const result = await response.json();

  if (result.code !== 200) {
    throw new Error("Jadwal salat tidak tersedia");
  }

  const t = result.data.timings;

  return {
    Subuh: t.Fajr,
    Dzuhur: t.Dhuhr,
    Ashar: t.Asr,
    Maghrib: t.Maghrib,
    Isya: t.Isha
  };
}

function cleanTime(value) {
  return value?.match(/\d{2}:\d{2}/)?.[0];
}

export function addReminder(groupId, time, message, days = "*") {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error("Gunakan format HH:MM");
  }

  const data = loadData();

  data.custom.push({
    id: Date.now().toString(),
    groupId,
    time,
    message,
    days,
    active: true
  });

  saveData(data);
}

export function deleteReminder(id) {
  const data = loadData();
  data.custom = data.custom.filter(r => r.id !== id);
  saveData(data);
}

export function toggleReminder(id, active) {
  const data = loadData();
  const item = data.custom.find(r => r.id === id);

  if (!item) return false;

  item.active = active;
  saveData(data);
  return true;
}

export function listReminders(groupId) {
  return loadData().custom.filter(r => r.groupId === groupId);
}

export function setPrayerReminder(groupId, active = true) {
  const data = loadData();

  data.groups[groupId] = {
    prayer: active,
    morning: data.groups[groupId]?.morning ?? true,
    night: data.groups[groupId]?.night ?? true,
    friday: data.groups[groupId]?.friday ?? true
  };

  saveData(data);
}

export function startReminder(sock) {
  if (reminderStarted) return;
  reminderStarted = true;

  let prayerCache = {};
  let cacheDate = "";

  cron.schedule("* * * * *", async () => {
    const date = getDate();
    const time = getTime();
    const day = getDay();

    if (cacheDate !== date) {
      cacheDate = date;

      try {
        prayerCache = await getPrayerTimes();
        console.log("Jadwal salat Bogor berhasil diperbarui.");
      } catch (error) {
        console.error("Jadwal salat gagal diperbarui:", error.message);
      }
    }

    const data = loadData();

    for (const [groupId, settings] of Object.entries(data.groups)) {
      const send = async (key, message) => {
        const id = `${date}_${groupId}_${key}`;

        if (lastSent.has(id)) return;

        try {
          await sock.sendMessage(groupId, { text: message });
          lastSent.add(id);
        } catch (error) {
          console.error("Gagal mengirim reminder:", error.message);
        }
      };

      if (settings.prayer && prayerCache) {
        for (const [name, prayerTime] of Object.entries(prayerCache)) {
          if (cleanTime(prayerTime) === time) {
            await send(name, `🕌 WAKTU ${name.toUpperCase()} TELAH TIBA\n\nMari tunaikan salat tepat waktu.`);
          }
        }
      }

      if (settings.morning && time === "07:00") {
        await send("morning", "☀️ Selamat pagi! Semoga hari ini penuh kebaikan.");
      }

      if (settings.night && time === "20:00") {
        await send("night", "🌙 Selamat malam! Jangan lupa istirahat.");
      }

      if (settings.friday && day === "Fri" && time === "07:00") {
        await send("friday", "🕌 Selamat hari Jumat! Jangan lupa memperbanyak doa dan membaca Surah Al-Kahfi.");
      }
    }

    for (const r of data.custom) {
      if (!r.active || r.time !== time) continue;

      if (r.days !== "*" && !r.days.split(",").includes(day)) {
        continue;
      }

      const id = `${date}_custom_${r.id}`;

      if (lastSent.has(id)) continue;

      try {
        await sock.sendMessage(r.groupId, {
          text: r.message
        });

        lastSent.add(id);
      } catch (error) {
        console.error("Gagal mengirim jadwal custom:", error.message);
      }
    }

    // Batasi penyimpanan penanda pengiriman
    if (lastSent.size > 5000) lastSent.clear();

  }, {
    timezone: TIMEZONE
  });

  console.log("Sistem reminder WIB aktif.");
}
