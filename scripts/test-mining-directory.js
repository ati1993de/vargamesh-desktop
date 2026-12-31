"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const html = read("src/renderer/index.html");
const main = read("src/main.js");
const app = read("src/renderer/app.js");
const mining = html.split('id="view-mining"')[1].split('id="view-node"')[0];
const endpoints = [
  "stratum+tcp://mininghashpool.com:4663",
  "stratum2+tcp://mininghashpool.com:5663/9bsDWEUxHdD4S7vNA6QZLcMiRsaGCQG93BpDBuFpwcqHqEVbs3h",
  "stratum+tcp://mergedsolo.vargamesh.com:3950",
  "stratum+tcp://vargamesh.com:3933"
];
const urls = [
  "https://mininghashpool.com/connect/",
  "https://mergedsolo.vargamesh.com/",
  "https://vargamesh.com/mining.html",
  "https://mininghashrent.de/",
  "https://hashrate.powermining.io/?ref=X1DYTE4J"
];
assert.deepEqual([...mining.matchAll(/data-pool-copy="([^"]+)"/g)].map(m=>m[1]), endpoints);
assert.deepEqual([...mining.matchAll(/data-url="([^"]+)"/g)].map(m=>m[1]), urls);
const allowed = main.split("const EXTERNAL_ALLOWLIST")[1].split("]);")[0];
for (const url of urls) assert.ok(allowed.includes(JSON.stringify(url)), url);
assert.match(mining, /data-i18n="mining_affiliate"/);
assert.match(mining, /data-i18n="mining_affiliate_note"/);
assert.match(mining, /data-i18n="mining_risk"/);
assert.match(mining, /data-i18n="mining_privacy"/);
assert.doesNotMatch(mining, /(?:src|href)="https?:\/\//i);
assert.match(app, /\$\$\('\[data-pool-copy\]'\)/);
assert.match(html, /connect-src 'none'/);
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size, ids.length, "duplicate HTML IDs");
console.log("Mining directory: exact endpoints, allowlisted links, disclosure, no remote resources and unique IDs verified.");
