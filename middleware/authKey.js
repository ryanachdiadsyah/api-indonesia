// middleware/authKey.js
const crypto = require("crypto");

const verifyRiabKey = (req, res, next) => {
	const clientKey = req.headers["riab_key"];
	if (!clientKey) {
		return res.status(401).json({ message: "Missing RIAB_KEY header" });
	}

	// format tanggal YYYY-MM-DD
	const today = new Date().toISOString().slice(0, 10);
	const baseString = today + "Ruhul_Islam_2025";

	// deterministik hash: sha256 -> md5
	const sha256 = crypto.createHash("sha256").update(baseString).digest("hex");
	const serverKey = crypto.createHash("md5").update(sha256).digest("hex");

	if (clientKey !== serverKey) {
		return res.status(403).json({ message: "Invalid RIAB_KEY" });
	}

	next();
};

module.exports = verifyRiabKey;
