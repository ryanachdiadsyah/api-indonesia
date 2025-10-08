const crypto = require("crypto");

const today = new Date().toISOString().slice(0, 10);
const baseString = today + "Ruhul_Islam_2025";

const sha256 = crypto.createHash("sha256").update(baseString).digest("hex");
const md5hash = crypto.createHash("md5").update(sha256).digest("hex");

console.log("Tanggal :", today);
console.log("RIAB_KEY:", md5hash);