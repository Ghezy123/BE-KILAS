const { z } = require('zod');

// Normalisasi kategori dari label UI atau enum database
const categorySchema = z.string().transform((val, ctx) => {
  const normalized = val.trim().toLowerCase().replace(/\s+/g, '_');
  if (normalized === 'kondisi_kampus' || normalized === 'kondisikampus') {
    return 'kondisi_kampus';
  }
  if (
    normalized === 'informasi_penting' ||
    normalized === 'informasipenting' ||
    normalized === 'info_penting' ||
    normalized === 'infopenting'
  ) {
    return 'informasi_penting';
  }
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: 'Kategori harus berupa "Kondisi Kampus" atau "Informasi Penting"',
  });
  return z.NEVER;
});

const createReport = z.object({
  category: categorySchema,
  title: z
    .string({ required_error: 'Judul laporan wajib diisi' })
    .trim()
    .min(3, 'Judul minimal 3 karakter')
    .max(120, 'Judul maksimal 120 karakter'),
  description: z
    .string({ required_error: 'Keterangan laporan wajib diisi' })
    .trim()
    .min(5, 'Keterangan minimal 5 karakter')
    .max(1500, 'Keterangan maksimal 1500 karakter'),
  latitude: z.coerce
    .number({ required_error: 'Koordinat latitude wajib ada' })
    .min(-90, 'Latitude tidak valid')
    .max(90, 'Latitude tidak valid'),
  longitude: z.coerce
    .number({ required_error: 'Koordinat longitude wajib ada' })
    .min(-180, 'Longitude tidak valid')
    .max(180, 'Longitude tidak valid'),
  location_name: z
    .string()
    .trim()
    .max(150, 'Nama lokasi maksimal 150 karakter')
    .optional()
    .nullable(),
});

// Edit laporan: hanya teks & kategori. Media tidak dapat diubah setelah laporan dibuat.
const updateReport = z
  .object({
    category: categorySchema.optional(),
    title: z
      .string()
      .trim()
      .min(3, 'Judul minimal 3 karakter')
      .max(120, 'Judul maksimal 120 karakter')
      .optional(),
    description: z
      .string()
      .trim()
      .min(5, 'Keterangan minimal 5 karakter')
      .max(1500, 'Keterangan maksimal 1500 karakter')
      .optional(),
  })
  .refine((d) => d.title !== undefined || d.description !== undefined || d.category !== undefined, {
    message: 'Tidak ada perubahan yang dikirim',
  });

const getReportsQuery = z
  .object({
    category: z.enum(['kondisi_kampus', 'informasi_penting']).optional(),
    // Rentang waktu (ISO 8601). Contoh "hari ini" WIB: from=2026-11-19T17:00:00.000Z
    from: z.coerce.date({ error: 'Format tanggal "from" tidak valid' }).optional(),
    to: z.coerce.date({ error: 'Format tanggal "to" tidak valid' }).optional(),
    q: z.string().trim().optional(),
    sort: z.enum(['terbaru', 'terpopuler']).default('terbaru'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10),
    user_id: z.string().uuid().optional(),
    username: z.string().trim().transform((v) => v.replace(/^@/, '').toLowerCase()).optional(),
    bookmarked: z.coerce.boolean().optional(),
  })
  .refine((d) => !d.from || !d.to || d.from <= d.to, {
    message: 'Tanggal "from" harus sebelum "to"',
  });

module.exports = {
  createReport,
  updateReport,
  getReportsQuery,
  mapQuery: z.object({
    category: z.enum(['kondisi_kampus', 'informasi_penting']).optional(),
  }),
};
