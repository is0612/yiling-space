// The test-only launcher is excluded from production packages.
try {
  await import("./b3-2-isolated/test-disposable.mjs");
} catch (error) {
  if (process.env.GITHUB_ACTIONS === "true") {
    // Publish only the source location, never subprocess output or assertion values.
    const location = error?.stack?.match(/\b(test-disposable|disposable|run)\.mjs:\d+:\d+/u)?.[0] ?? "unknown";
    console.error(`::error::N5 disposable test failed at ${location}`);
  }
  throw error;
}
