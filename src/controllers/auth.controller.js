const authService = require('../services/auth.service');
const { ok, created, noContent } = require('../utils/apiResponse');

async function register(req, res) {
  created(res, await authService.register(req.body));
}

async function login(req, res) {
  ok(res, await authService.login(req.body));
}

async function me(req, res) {
  ok(res, await authService.me(req.userId));
}

function logout(req, res) {
  noContent(res);
}

module.exports = { register, login, me, logout };
