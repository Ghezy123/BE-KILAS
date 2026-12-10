/**
 * Prisma `contains` pada MySQL diterjemahkan menjadi `LIKE '%term%'` tanpa
 * meng-escape karakter wildcard. Akibatnya kata kunci "_" atau "%" cocok
 * dengan semua baris. Fungsi ini meng-escape `\`, `%`, dan `_` agar dicari
 * sebagai karakter biasa (escape default LIKE di MySQL adalah backslash).
 */
function escapeLike(term) {
  return String(term).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

module.exports = { escapeLike };
