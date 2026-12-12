/** Selisih WIB (UTC+7) dalam milidetik. */
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Bagian tanggal [date] menurut waktu WIB. `month` dimulai dari 0, `weekday` 0 = Senin. */
function toWibParts(date) {
  const wib = new Date(new Date(date).getTime() + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = wib.getUTCMonth(); // 0..11
  const day = wib.getUTCDate(); // 1..31
  const weekday = (wib.getUTCDay() + 6) % 7; // 0 = Senin .. 6 = Minggu
  const dateKey = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, weekday, dateKey };
}

module.exports = { WIB_OFFSET_MS, toWibParts };
