/**
 * [INPUT]: A validated marker path and bytes for an already verified DPoP proof.
 * [OUTPUT]: Acknowledges a synced, exclusively published marker or reports a duplicate or failure.
 * [POS]: Synchronous file operations here use this worker's thread instead of the shared libuv pool.
 * [PROTOCOL]: Update this header when making changes.
 */
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { parentPort } = require("node:worker_threads");

function publish(path, bytes) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  const fd = fs.openSync(temporary, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.chmodSync(temporary, 0o600);
    try {
      fs.linkSync(temporary, path);
      return "created";
    } catch (error) {
      if (error.code === "EEXIST") return "duplicate";
      throw error;
    }
  } finally {
    try {
      fs.unlinkSync(temporary);
    } catch {
      // Cleanup cannot change whether the final link was published.
    }
  }
}

parentPort.on("message", ({ path, bytes }) => {
  try {
    parentPort.postMessage(publish(path, bytes), []);
  } catch {
    parentPort.postMessage("failed", []);
  }
});
