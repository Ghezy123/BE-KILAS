const { toPublicUrl } = require('./publicUrl');

function toOwnUser(user) {
  return {
    user_id: user.id,
    email: user.email,
    username: user.username,
    nama: user.nama,
    bio: user.bio,
    foto_profil: toPublicUrl(user.fotoProfil),
    fakultas: user.fakultas,
    jurusan: user.jurusan,
    pengingat_aktif: user.pengingatAktif,
  };
}

module.exports = { toOwnUser };
