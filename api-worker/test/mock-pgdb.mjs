export function pgdb(db) {
  const override = globalThis.__T2M_TEST_PGDB__;
  if (typeof override === "function") {
    return override(db);
  }
  throw new Error("Mock pgdb not configured: set globalThis.__T2M_TEST_PGDB__ in test");
}
