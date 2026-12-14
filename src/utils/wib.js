const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function toWibParts(date) {
  const wib = new Date(new Date(date).getTime() + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = wib.getUTCMonth();
  const day = wib.getUTCDate();
  const weekday = (wib.getUTCDay() + 6) % 7;
  const dateKey = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, weekday, dateKey };
}

module.exports = { WIB_OFFSET_MS, toWibParts };
