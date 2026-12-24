/* 打包小四门数据：deflateRaw + base64，追加到 miniprogram/data/packed.js 的 minor 块 */
const fs = require("fs");
const vm = require("vm");
const zlib = require("zlib");
const path = require("path");

const dir = __dirname;
const ctx = { console, Date, Math, JSON, Array, Object, String, Number, Boolean, RegExp, Error, Set, Map, Promise };
ctx.window = ctx;
vm.createContext(ctx);
["minor-core.js", "minor-morality.js", "minor-history.js", "minor-geography.js", "minor-biology.js"].forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx, { filename: f });
});
const minor = vm.runInContext("MINOR_DATA", ctx);
const raw = Buffer.from(JSON.stringify(minor), "utf8");
const b64 = zlib.deflateRawSync(raw, { level: 9 }).toString("base64");

const packedPath = path.join(dir, "..", "miniprogram", "data", "packed.js");
const packed = require(packedPath);
packed.minor = b64;

const chunk = s => s.match(/.{1,8192}/g).map(p => JSON.stringify(p)).join(" +\n    ");
const out = "/* 课程数据打包文件：deflateRaw + base64，运行时由 utils/unpack.js 解压，请勿直接编辑 */\nmodule.exports = {\n"
  + Object.keys(packed).map(k => `  ${k}: ${chunk(packed[k])}`).join(",\n")
  + "\n};\n";
fs.writeFileSync(packedPath, out, "utf8");

console.log("minor raw bytes:", raw.length, "compressed b64:", b64.length, "ratio:", (b64.length / raw.length).toFixed(3));
console.log("packed.js bytes:", Buffer.byteLength(out, "utf8"));
