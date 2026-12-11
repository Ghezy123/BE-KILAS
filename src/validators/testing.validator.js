const { z } = require('zod');
const { TEST_TYPES, MILESTONE_OPTIONS, MAX_DELAY_SECONDS } = require('../services/testNotification.service');

// POST /api/testing/notifications
const sendTestNotification = z
  .object({
    type: z.enum(TEST_TYPES, { message: 'Jenis notifikasi uji tidak dikenal' }),
    report_id: z.string().trim().min(1).optional(),
    milestone: z.coerce
      .number()
      .int()
      .refine((n) => MILESTONE_OPTIONS.includes(n), {
        message: `Milestone harus salah satu dari ${MILESTONE_OPTIONS.join(', ')}`,
      })
      .optional(),
    delay_seconds: z.coerce
      .number()
      .int()
      .min(0, 'Jeda tidak boleh negatif')
      .max(MAX_DELAY_SECONDS, `Jeda maksimal ${MAX_DELAY_SECONDS} detik`)
      .default(0),
  })
  .superRefine((val, ctx) => {
    if (val.type !== 'upvote_milestone') return;
    if (!val.report_id) {
      ctx.addIssue({ code: 'custom', path: ['report_id'], message: 'Pilih laporan untuk uji milestone' });
    }
    if (val.milestone === undefined) {
      ctx.addIssue({ code: 'custom', path: ['milestone'], message: 'Pilih angka milestone' });
    }
  });

module.exports = { sendTestNotification };
