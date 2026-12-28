const url = process.env.DATABASE_URL ?? "";

if (!url.includes("_test")) {
  throw new Error("Refusing to run tests: DATABASE_URL must point at a database ending in _test.");
}

if (!/\/1$/.test(process.env.REDIS_URL ?? "")) {
  throw new Error("Refusing to run tests: REDIS_URL must use Redis database 1 (ends with /1).");
}
