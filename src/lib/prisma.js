const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient({
  omit: { user: { passwordHash: true } },
  log: ['warn'],
});

module.exports = prisma;
