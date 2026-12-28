const express = require('express');

function asyncHandler(handler) {
  return function handleAsyncRoute(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function createRouter() {
  const router = express.Router();
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    const register = router[method].bind(router);
    router[method] = (...args) => register(
      ...args.map((argument, index) =>
        index > 0 && typeof argument === 'function' ? asyncHandler(argument) : argument
      )
    );
  }
  return router;
}

module.exports = { createRouter };
