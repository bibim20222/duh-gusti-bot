
import cron from "node-cron";
import fs from "fs";

const TIMEZONE = "Asia/Jakarta";
const FILE = "./reminders.json";

function loadReminders() {
  if (!fs.existsSync(FILE)) {
    fs.writeFileSync(FILE, JSON.stringify([]));
  }
  return JSON.parse(fs.readFileSync(FILE, "utf8"));
}

function saveReminders(data) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

// Tambah jadwal custom
export function addReminder(groupId, time, message, days = "*") {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error("Format jam harus HH:MM");
  }

  const data = loadReminders();

  data.push({
    id: Date.now().toString(),
    groupId,
    time,
    message,
    days,
    active: true
  });

  saveReminders(data);
}

// Hapus jadwal
export function deleteReminder(id) {
  const data = loadReminders().filter(r => r.id !== id);
  saveReminders(data);
}

// Aktif/nonaktifkan jadwal
export function toggleReminder(id, active) {
  const data = loadReminders();
  const item = data.find(r => r.id === id);

  if (!item) return false;

  item.active = active;
  saveReminders(data);
  return true;
}

// Lihat semua jadwal
export function listReminders(groupId) {
  return loadReminders().filter(r => r.groupId === groupId);
}

// Pengingat otomatis
export function startReminder(sock) {
  cron.schedule("* * * * *", async () => {
    const now = new Date();

    const hour = new Intl.DateTimeFormat("en-GB", {
      timeZone: TIMEZONE,
      hour: "2-digit",
      hourCycle: "h23"
    }).format(now);

    const minute = new Intl.DateTimeFormat("en-GB", {
      timeZone: TIMEZONE,
      minute: "2-digit"
    }).format(now);

    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: TIMEZONE,
      weekday: "short"
    }).format(now);

    const currentTime = `${hour}:${minute}`;

    for (const r of loadReminders()) {
      if (!r.active || r.time !== currentTime) continue;

      if (r.days !== "*") {
        const allowedDays = r.days.split(",");
        if (!allowedDays.includes(weekday)) continue;
      }

      try {
        await sock.sendMessage(r.groupId, {
          text: r.message
        });
      } catch (error) {
        console.error("Gagal mengirim reminder:", error);
      }
    }
  }, {
    timezone: TIMEZONE
  });
}
