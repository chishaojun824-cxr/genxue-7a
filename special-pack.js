/* 打包九类专项积累数据：deflateRaw + base64，追加到 miniprogram/data/packed.js 的 special 块 */
const fs = require("fs");
const vm = require("vm");
const zlib = require("zlib");
const path = require("path");

const dir = __dirname;
const ctx = { console, Date, Math, JSON, Array, Object, String, Number, Boolean, RegExp, Error, Set, Map };
ctx.window = ctx;
vm.createContext(ctx);
const sources = [
  "special-data.js",
  "special-word.js",
  "special-grammar.js",
  "special-writing.js",
  "special-classical.js",
  "special-reading.js",
  "special-poetry.js",
  "special-famous.js",
  "special-idiom.js",
  "special-formula.js"
];
sources.forEach(f => vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx, { filename: f }));
const special = vm.runInContext("SPECIAL_DATA", ctx);
const raw = Buffer.from(JSON.stringify(special), "utf8");
const b64 = zlib.deflateRawSync(raw, { level: 9 }).toString("base64");

const packedPath = path.join(dir, "..", "miniprogram", "data", "packed.js");
const packed = require(packedPath);
packed.special = b64;

const chunk = s => s.match(/.{1,8192}/g).map(p => JSON.stringify(p)).join(" +\n    ");
const out = "/* 课程数据打包文件：deflateRaw + base64，运行时由 utils/unpack.js 解压，请勿直接编辑 */\nmodule.exports = {\n"
  + Object.keys(packed).map(k => `  ${k}: ${chunk(packed[k])}`).join(",\n")
  + "\n};\n";
fs.writeFileSync(packedPath, out, "utf8");

console.log("special raw bytes:", raw.length, "compressed b64:", b64.length, "ratio:", (b64.length / raw.length).toFixed(3));
console.log("items:", special.items.length, "categories:", special.categories.length);
console.log("packed.js bytes:", Buffer.byteLength(out, "utf8"));
