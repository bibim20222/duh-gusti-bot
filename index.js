
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage
} from "@whiskeysockets/baileys";

import pino from "pino";
import qrcode from "qrcode-terminal";
import sharp from "sharp";
import { startReminder } from "./reminder.js";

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
    if (qr) {
      qrcode.generate(qr, { small: true });
    }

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
      const text =
        message.conversation ||
        message.extendedTextMessage?.text ||
        message.imageMessage?.caption ||
        "";

      const command = text.trim().toLowerCase();

      if (command === ".menu") {
        await sock.sendMessage(jid, {
          text:
            "🤖 DUH GUSTI BOT\n\n" +
            ".menu - Menu bot\n" +
            ".ping - Cek bot\n" +
            ".stick - Foto jadi stiker"
        });
      }

      else if (command === ".ping") {
        await sock.sendMessage(jid, {
          text: "Pong! 🟢 Duh Gusti Bot aktif."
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
    }
  });
}

console.log("Duh Gusti Bot sedang dimulai...");
startBot();
