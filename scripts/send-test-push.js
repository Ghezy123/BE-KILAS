/**
 * Skrip uji push FCM (setara "Send test message" pada Firebase console, Modul 3 bagian 3.9).
 *
 * Pemakaian (dari folder Back End):
 *   node scripts/send-test-push.js --token <FID>        kirim langsung ke satu perangkat
 *   node scripts/send-test-push.js --user <username>    kirim ke semua perangkat milik user
 *   node scripts/send-test-push.js --list               tampilkan perangkat terdaftar
 *
 * Opsi tambahan: --type <type> --reportId <id> --title "..." --body "..."
 * Default type: pengingat_harian.
 */
const prisma = require('../src/lib/prisma');
const { getMessaging, sendPushToUser, buildMessage } = require('../src/services/push.service');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      args[key.slice(2)] = true;
    } else {
      args[key.slice(2)] = next;
      i += 1;
    }
  }
  return args;
}

function mask(token) {
  return token.length > 16 ? `${token.slice(0, 8)}…${token.slice(-6)}` : token;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.list) {
    const devices = await prisma.deviceToken.findMany({
      include: { user: { select: { username: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    if (devices.length === 0) console.log('Belum ada perangkat terdaftar.');
    for (const d of devices) {
      console.log(`${d.user.username}\t${d.platform}\t${mask(d.fcmToken)}\t${d.updatedAt.toISOString()}`);
    }
    return;
  }

  const payload = {
    title: args.title ?? 'Kampus hari ini aman-aman aja? 👀',
    body:
      args.body ??
      'Kamu belum lapor apa-apa hari ini. Nemu fasilitas rusak atau info penting di sekitar UNAND? ' +
        'Ayo Jepret & bagikan di KILAS!',
    data: { type: args.type ?? 'pengingat_harian', reportId: args.reportId },
  };

  if (getMessaging() === null) {
    throw new Error('Push FCM nonaktif. Periksa firebase-service-account.json.');
  }

  if (args.token) {
    const res = await getMessaging().sendEachForMulticast(buildMessage([args.token], payload));
    const r = res.responses[0];
    if (r.success) console.log(`Berhasil. message id: ${r.messageId}`);
    else console.log(`Gagal: ${r.error?.code} - ${r.error?.message}`);
    return;
  }

  if (args.user) {
    const user = await prisma.user.findUnique({ where: { username: args.user }, select: { id: true } });
    if (!user) throw new Error(`User "${args.user}" tidak ditemukan.`);
    console.log(await sendPushToUser(user.id, payload));
    return;
  }

  console.log('Gunakan --token <FID>, --user <username>, atau --list.');
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
