
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage
} from "@whiskeysockets/baileys";

import pino from "pino";
import qrcode from "qrcode-terminal";
import sharp from "sharp";

import {
  startReminder,
  addReminder,
  deleteReminder,
  listReminders,
  setPrayerReminder
} from "./reminder.js";

async function startBot() {
  const { state, saveCreds } =
    await useMultiFileAuthState("./auth_info");

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false
  });

  sock.ev.on("creds.update", saveCreds);

  let reminderStarted = false;

  sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (qr) qrcode.generate(qr, { small: true });

    if (connection === "open") {
      console.log("Duh Gusti Bot berhasil terhubung!");

      if (!reminderStarted) {
        startReminder(sock);
        reminderStarted = true;
      }
    }

    if (connection === "close") {
      const status = lastDisconnect?.error?.output?.statusCode;

      if (status !== DisconnectReason.loggedOut) {
        console.log("Menghubungkan ulang bot...");
        setTimeout(() => startBot(), 3000);
      } else {
        console.log("Sesi WhatsApp keluar. Perlu tautkan ulang.");
      }
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const jid = msg.key.remoteJid;
      if (!jid || jid === "status@broadcast") continue;

      const message = msg.message;

      const rawText =
        message.conversation ||
        message.extendedTextMessage?.text ||
        message.imageMessage?.caption ||
        "";

      const text = rawText.trim();
      const command = text.toLowerCase();

      try {
        if (command === ".menu") {
          await sock.sendMessage(jid, {
            text:
              "🤖 DUH GUSTI BOT\n\n" +
              "GENERAL\n" +
              ".menu - Menu bot\n" +
              ".ping - Cek bot\n" +
              ".stick - Foto jadi stiker\n\n" +
              "REMINDER\n" +
              ".reminder on - Aktifkan pengingat salat\n" +
              ".reminder off - Matikan pengingat salat\n" +
              ".jadwal - Lihat jadwal custom\n" +
              ".tambahjam 18:30 Pesan - Tambah jadwal\n" +
              ".hapusjam ID - Hapus jadwal"
          });
        }

        else if (command === ".ping") {
          await sock.sendMessage(jid, {
            text: "Pong! 🟢 Duh Gusti Bot aktif."
          });
        }

        else if (command === ".reminder on") {
          if (!jid.endsWith("@g.us")) {
            await sock.sendMessage(jid, {
              text: "Command ini digunakan di grup ya."
            });
            continue;
          }

          setPrayerReminder(jid, true);

          await sock.sendMessage(jid, {
            text: "🕌 Pengingat salat Bogor berhasil diaktifkan!"
          });
        }

        else if (command === ".reminder off") {
          if (!jid.endsWith("@g.us")) {
            await sock.sendMessage(jid, {
              text: "Command ini digunakan di grup ya."
            });
            continue;
          }

          setPrayerReminder(jid, false);

          await sock.sendMessage(jid, {
            text: "Pengingat salat berhasil dimatikan."
          });
        }

        else if (command === ".jadwal") {
          const reminders = listReminders(jid);

          if (reminders.length === 0) {
            await sock.sendMessage(jid, {
              text: "Belum ada jadwal custom di grup ini."
            });
            continue;
          }

          const list = reminders.map(r =>
            `ID: ${r.id}\nJam: ${r.time}\nPesan: ${r.message}\nStatus: ${r.active ? "Aktif" : "Nonaktif"}`
          ).join("\n\n");

          await sock.sendMessage(jid, {
            text: "📋 JADWAL CUSTOM\n\n" + list
          });
        }

        else if (command.startsWith(".tambahjam ")) {
          if (!jid.endsWith("@g.us")) {
            await sock.sendMessage(jid, {
              text: "Command ini digunakan di grup ya."
            });
            continue;
          }

          const input = text.slice(11).trim();
          const match = input.match(/^(\d{2}:\d{2})\s+([\s\S]+)$/);

          if (!match) {
            await sock.sendMessage(jid, {
              text: "Format: .tambahjam 18:30 Pesan pengingat"
            });
            continue;
          }

          addReminder(jid, match[1], match[2]);

          await sock.sendMessage(jid, {
            text: "✅ Jadwal custom berhasil ditambahkan!"
          });
        }

        else if (command.startsWith(".hapusjam ")) {
          const id = text.slice(10).trim();

          if (!id) {
            await sock.sendMessage(jid, {
              text: "Format: .hapusjam ID"
            });
            continue;
          }

          const existing = listReminders(jid);
          const found = existing.some(r => r.id === id);

          if (!found) {
            await sock.sendMessage(jid, {
              text: "ID jadwal tidak ditemukan."
            });
            continue;
          }

          deleteReminder(id);

          await sock.sendMessage(jid, {
            text: "🗑️ Jadwal berhasil dihapus!"
          });
        }

        else if (command === ".stick") {
          try {
            let target = msg;

            const context =
              message.extendedTextMessage?.contextInfo;

            if (context?.quotedMessage) {
              target = {
                key: {
                  remoteJid: jid,
                  id: context.stanzaId,
                  participant: context.participant
                },
                message: context.quotedMessage
              };
            }

            const media = await downloadMediaMessage(
              target,
              "buffer",
              {},
              { logger: pino({ level: "silent" }) }
            );

            const sticker = await sharp(media)
              .rotate()
              .resize(512, 512, {
                fit: "contain",
                background: { r: 0, g: 0, b: 0, alpha: 0 }
              })
              .webp()
              .toBuffer();

            await sock.sendMessage(jid, { sticker });

          } catch (error) {
            await sock.sendMessage(jid, {
              text: "Kirim atau balas foto dengan command .stick ya!"
            });
          }
        }

      } catch (error) {
        console.error("Command error:", error);

        await sock.sendMessage(jid, {
          text: "Maaf, command gagal dijalankan. Coba lagi ya."
        });
      }
    }
  });
}

console.log("Duh Gusti Bot sedang dimulai...");
startBot();
