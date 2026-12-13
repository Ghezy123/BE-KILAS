/** Identitas aplikasi Android KILAS, dipakai untuk membuka tautan laporan langsung di aplikasi. */
module.exports = {
  ANDROID_PACKAGE: 'com.example.pemob_kilas',

  // SHA-256 kunci penanda tangan APK. APK yang di-build di laptop lain memakai kunci
  // berbeda: tambahkan sidik jarinya di sini (keytool -list -v -keystore ~/.android/debug.keystore
  // -storepass android) agar tautan juga terbuka otomatis di APK tersebut.
  ANDROID_SHA256_FINGERPRINTS: [
    '23:7C:D3:BE:C2:E9:4F:91:5E:43:E2:D3:BA:AB:5D:74:A4:3D:E5:D1:E8:90:17:16:54:02:FF:19:5A:52:D6:63',
  ],

  DOWNLOAD_URL: 'https://github.com/Zakkyaulia/pemobKilas/releases/latest',
};
