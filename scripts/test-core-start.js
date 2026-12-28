"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { CoreManager } = require("../src/core-manager");

async function testStart() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desktop-start-"));
  try {
    const configFile = path.join(dir, "vargamesh.conf");
    fs.writeFileSync(configFile, "# user settings\n");
    const manager = new CoreManager({dataDir: dir, configFile, coreDir: dir});
    manager.isRpcReady = async () => false;
    manager.executable = () => path.join(dir, "nonexistent-daemon");
    await assert.rejects(manager.start(), {code: "ENOENT"});
    assert.equal(manager.child, null);
    assert.equal(manager.ownsProcess, false);
    assert.equal(manager.startPromise, null);
    manager.isRpcReady = async () => true;
    assert.deepEqual(await manager.start(), {running: true, external: true});
    assert.deepEqual(await manager.stop(), {stopped: false, external: true});
    assert.equal(fs.readFileSync(configFile, "utf8"), "# user settings\n");
    console.log("Core launch failure, external retry and config preservation: PASS");
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}
testStart().catch(err => { console.error(err); process.exitCode = 1; });
