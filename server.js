const express = require("express");
const db = require("./db");
const cors = require("cors");
const verifyRiabKey = require("./middleware/authKey");
const path = require("path");

const app = express();
const port = 3000;

app.use(cors()); // ✅ aktifkan CORS
app.use(express.json());



let hasFulltext = false;
(async () => {
	try {
		const [result] = await db.query("SHOW INDEX FROM master_sekolah WHERE Index_type='FULLTEXT'");
		if (result.length > 0) {
			hasFulltext = true;
			console.log("✅ FULLTEXT index detected on master_sekolah");
		} else {
			console.log("⚠️ No FULLTEXT index found, using LIKE fallback");
		}
	} catch (err) {
		console.error("⚠️ Failed to check FULLTEXT index:", err.message);
	}
})();


// Root exlude from middleware
app.get("/", (req, res) => {
	res.sendFile(path.join(__dirname, "public", "index.html"));
});

// ✅ middleware global untuk semua endpoint API
app.use(verifyRiabKey);

// ------------------------------
// Wilayah
// ------------------------------
app.get("/provinces", async (req, res) => {
	if (req.query.id) {
		const [rows] = await db.query("SELECT * FROM provinces WHERE id = ?", [
			req.query.id,
		]);
		return res.json(rows[0] || {});
	}
	const [rows] = await db.query("SELECT * FROM provinces ORDER BY name");
	res.json(rows);
});

app.get("/cities", async (req, res) => {
	const { province_id } = req.query;
	let sql = "SELECT * FROM cities";
	if (province_id) sql += " WHERE province_id = ?";
	const [rows] = await db.query(sql, province_id ? [province_id] : []);
	res.json(rows);
});

app.get("/districts", async (req, res) => {
	const { city_id } = req.query;
	let sql = "SELECT * FROM districts";
	if (city_id) sql += " WHERE city_id = ?";
	const [rows] = await db.query(sql, city_id ? [city_id] : []);
	res.json(rows);
});

app.get("/villages", async (req, res) => {
	const { district_id } = req.query;
	let sql = "SELECT * FROM villages";
	if (district_id) sql += " WHERE district_id = ?";
	const [rows] = await db.query(sql, district_id ? [district_id] : []);
	res.json(rows);
});

// ------------------------------
// Master Al-Qur'an & Juz
// ------------------------------
app.get("/master_alqurans", async (req, res) => {
	const [rows] = await db.query(
		"SELECT * FROM master_alqurans ORDER BY nomor_surah"
	);
	res.json(rows);
});

app.get("/master_juzs", async (req, res) => {
	try {
		const [juzRows] = await db.query("SELECT * FROM master_juzs ORDER BY juz");
		if (juzRows.length === 0) return res.json([]);

		// Ambil semua surah dalam 1 query agar efisien
		const [alqurans] = await db.query(
			"SELECT id, nomor_surah, nama_surah FROM master_alqurans"
		);
		const mapSurah = Object.fromEntries(alqurans.map((s) => [s.id, s]));

		// Bentuk struktur data final
		const result = juzRows.map((juz) => ({
			id: juz.id,
			juz: juz.juz,
			from_surah: {
				nomor_surah: mapSurah[juz.from_surah]?.nomor_surah || null,
				nama_surah: mapSurah[juz.from_surah]?.nama_surah || null,
				from_ayat: juz.from_ayat,
			},
			to_surah: {
				nomor_surah: mapSurah[juz.to_surah]?.nomor_surah || null,
				nama_surah: mapSurah[juz.to_surah]?.nama_surah || null,
				to_ayat: juz.to_ayat,
			},
		}));

		res.json(result);
	} catch (err) {
		console.error(err);
		res.status(500).json({ message: "Error fetching master_juzs" });
	}
});

// ✅ NEW: Detail Juz - Join ke master_alqurans
app.get("/master_juzs/:juz_number", async (req, res) => {
	const { juz_number } = req.params;

	// ambil data juz
	const [juzRows] = await db.query("SELECT * FROM master_juzs WHERE juz = ?", [
		juz_number,
	]);
	if (juzRows.length === 0) {
		return res.status(404).json({ message: "Juz not found" });
	}
	const juz = juzRows[0];

	// ambil surah awal dan akhir dari master_alqurans
	const [[fromSurah]] = await db.query(
		"SELECT nomor_surah, nama_surah FROM master_alqurans WHERE id = ?",
		[juz.from_surah]
	);
	const [[toSurah]] = await db.query(
		"SELECT nomor_surah, nama_surah FROM master_alqurans WHERE id = ?",
		[juz.to_surah]
	);

	// bentuk struktur JSON sesuai permintaan
	const result = {
		id: juz.id,
		juz: juz.juz,
		from_surah: {
			nomor_surah: fromSurah?.nomor_surah || null,
			nama_surah: fromSurah?.nama_surah || null,
			from_ayat: juz.from_ayat,
		},
		to_surah: {
			nomor_surah: toSurah?.nomor_surah || null,
			nama_surah: toSurah?.nama_surah || null,
			to_ayat: juz.to_ayat,
		},
	};

	res.json(result);
});

// ------------------------------
// Master Sekolah (Optimized)
// ------------------------------
app.get("/master_sekolah", async (req, res) => {
	const { npsn, nama, prop, kab, kec, kel, status } = req.query;
	let sql = "SELECT * FROM master_sekolah WHERE 1=1";
	const params = [];

	// ❌ Tidak boleh return semua
	if (!npsn && !nama) {
		return res.status(400).json({
			message: "Please provide ?npsn=xxxx or ?nama=xxx (min 3 chars) to search",
		});
	}

	// 🔍 Filter by NPSN
	if (npsn) {
		sql += " AND npsn = ?";
		params.push(npsn);
	}

	// 🔍 Filter by Nama (min 3 huruf)
	if (nama) {
		if (nama.length < 3) {
			return res.status(400).json({ message: "Nama must be at least 3 characters" });
		}

		if (hasFulltext) {
			sql += " AND MATCH(nama) AGAINST(? IN NATURAL LANGUAGE MODE)";
			params.push(nama);
		} else {
			sql += " AND nama LIKE ?";
			params.push(`%${nama}%`);
		}
	}

	// 🏷️ Filter tambahan (opsional)
	if (prop) {
		sql += " AND kode_prop = ?";
		params.push(prop);
	}
	if (kab) {
		sql += " AND kode_kab = ?";
		params.push(kab);
	}
	if (kec) {
		sql += " AND kode_kec = ?";
		params.push(kec);
	}
	if (kel) {
		sql += " AND kelurahan = ?";
		params.push(kel);
	}
	if (status) {
		sql += " AND status = ?";
		params.push(status);
	}

	// 🔢 Batasi hasil biar aman (misal max 200 record)
	sql += " LIMIT 200";

	try {
		const [rows] = await db.query(sql, params);
		res.json(rows);
	} catch (err) {
		console.error(err);
		res.status(500).json({ message: "Error fetching master_sekolah" });
	}
});

// ------------------------------
app.listen(port, () => {
	console.log(`✅ Public API running at http://localhost:${port}`);
});
