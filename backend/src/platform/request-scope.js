// The warehouse a request works in, available to shared readers (store.js)
// without passing it through every function. Set by the warehouse API's
// warehouseScope middleware; background jobs run without a scope and see
// every warehouse.

const { AsyncLocalStorage } = require("node:async_hooks");

const storage = new AsyncLocalStorage();

// Runs the rest of the request with this scope.
function runInScope(scope, next) {
  storage.run(scope, next);
}

// The scoped warehouse id, or undefined outside a scoped request.
function scopedWarehouseId() {
  return storage.getStore()?.warehouseId;
}

module.exports = { runInScope, scopedWarehouseId };
