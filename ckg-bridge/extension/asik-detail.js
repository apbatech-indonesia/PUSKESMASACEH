// Berjalan di sehatindonesiaku.kemkes.go.id.
// 1) Di halaman "Detail Pemeriksaan": baca NIK & nama peserta -> simpan sebagai "pasien aktif".
// 2) Tombol "Isi & Kirim semua dari Klinik": buka form satu per satu; form-filler.js mengisi,
//    memvalidasi, lalu menekan Kirim; ASIK kembali ke halaman ini dan form berikutnya diproses.

(function () {
  const DETAIL = "/ckg-pelayanan/detail-pemeriksaan";
  const send = (type, data) =>
    new Promise((resolve) =>
      chrome.runtime.sendMessage({ type, data }, (r) => resolve(r || { ok: false, error: "no response" }))
    );
  const teks = (el) => (el && el.innerText ? el.innerText.trim() : "");

  let lastNik = null;
  let panel = null;
  let sibuk = false; // sedang membuka form (halaman akan pindah)

  function readPatient() {
    if (!location.pathname.startsWith(DETAIL)) return null;
    const main = document.querySelector("main") || document.body;
    const text = main.innerText || "";
    const nikMatch = text.match(/\bNIK\s*\n?\s*(\d{16})\b/);
    if (!nikMatch) return null;
    // Nama peserta tampil tepat sebelum tulisan "Detail Data"
    const lines = text.split("\n").map((s) => s.trim()).filter(Boolean);
    const idx = lines.indexOf("Detail Data");
    const nama = idx > 0 ? lines[idx - 1] : "";
    const tiketMatch = text.match(/Nomor Tiket\s*\n?\s*([A-Z0-9]{3}-[A-Z0-9]{3})\b/);
    return { nik: nikMatch[1], nama, tiket: tiketMatch ? tiketMatch[1] : "" };
  }

  // Nama layanan pada baris tombol "Input Data" di halaman Detail Pemeriksaan
  const BUKAN_LABEL = /^(Input Data|Selesai Pemeriksaan|Belum Pemeriksaan|Sedang Pemeriksaan|Layanan|Status|Aksi)$/i;
  function labelBaris(tombol) {
    const tr = tombol.closest("tr");
    if (tr && tr.children.length > 1) return teks(tr.children[0]);
    let el = tombol;
    for (let i = 0; i < 6 && el.parentElement; i++) {
      el = el.parentElement;
      const baris = (el.innerText || "").split("\n").map((x) => x.trim()).filter((x) => x && !BUKAN_LABEL.test(x));
      if (baris.length) return baris[0];
    }
    return "";
  }

  // Petakan judul form clenic -> indeks baris "Input Data" di Detail ASIK, satu-satu.
  // Nama baris ASIK kadang berbeda dari judul form (mis. "Kesehatan Jiwa Dewasa" vs "Kesehatan Jiwa").
  // Urutan: pasangan yang pernah terbukti (peta) > sama persis > saling memuat > kemiripan kata.
  const normal = (x) => (x || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function skorCocok(label, judul, peta) {
    if (peta[label]) return peta[label] === judul ? 100 : 0;
    const a = normal(label);
    const b = normal(judul);
    if (!a || !b) return 0;
    if (a === b) return 50;
    if (a.includes(b) || b.includes(a)) return 30 - Math.min(20, Math.abs(a.length - b.length) / 3);
    const ta = new Set(a.split(" "));
    const tb = new Set(b.split(" "));
    const sama = [...tb].filter((x) => ta.has(x)).length;
    const rasio = sama / Math.min(ta.size, tb.size);
    return sama >= 2 && rasio >= 0.6 ? 10 * rasio : 0;
  }
  function petakan(labels, judulList, peta) {
    const kandidat = [];
    judulList.forEach((j) => labels.forEach((l, i) => {
      const s = skorCocok(l, j, peta);
      if (s > 0) kandidat.push({ j, i, s });
    }));
    kandidat.sort((x, y) => y.s - x.s);
    const hasil = new Map(); // judul -> indeks
    const dipakai = new Set();
    for (const k of kandidat) {
      if (hasil.has(k.j) || dipakai.has(k.i)) continue;
      hasil.set(k.j, k.i);
      dipakai.add(k.i);
    }
    return hasil;
  }

  const tombolInput = () =>
    [...document.querySelectorAll("*")].filter((e) => e.children.length === 0 && teks(e) === "Input Data");

  // ---------- panel ----------
  function buatPanel() {
    panel = document.createElement("div");
    panel.style.cssText =
      "position:fixed;z-index:2147483000;left:16px;bottom:16px;width:360px;max-height:55vh;overflow:auto;" +
      "background:#fff;color:#202124;border-left:6px solid #1a73e8;border-radius:10px;padding:10px 12px;" +
      "font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.25)";
    panel.innerHTML =
      '<b>CKG Bridge</b><div class="ckg-msg" style="margin-top:4px"></div>' +
      '<div class="ckg-btn" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"></div>' +
      '<div class="ckg-hasil" style="margin-top:8px;font-size:12px"></div>';
    document.body.appendChild(panel);
  }

  function setPanel(pesan, warna = "#1a73e8") {
    panel.querySelector(".ckg-msg").textContent = pesan;
    panel.style.borderLeftColor = warna;
  }

  function tombol(label, warna, fn) {
    const box = panel.querySelector(".ckg-btn");
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = `border:0;border-radius:6px;padding:6px 10px;cursor:pointer;color:#fff;background:${warna}`;
    b.onclick = fn;
    box.appendChild(b);
  }

  function tampilHasil(batch) {
    const el = panel.querySelector(".ckg-hasil");
    el.innerHTML = "";
    if (!batch || !batch.hasil || !batch.hasil.length) return;
    const warna = { terkirim: "#1e8e3e", sama: "#1e8e3e", beda: "#e37400", dilewati: "#b06000", gagal: "#d93025" };
    batch.hasil.forEach((h) => {
      const d = document.createElement("div");
      d.style.cssText = "padding:2px 0;border-bottom:1px solid #f1f1f1";
      d.innerHTML = '<span style="font-weight:600"></span> — <span></span>';
      d.children[0].textContent = h.status;
      d.children[0].style.color = warna[h.status] || "#202124";
      d.children[1].textContent = `${h.form}${h.catatan ? " (" + h.catatan + ")" : ""}`;
      el.appendChild(d);
    });
  }

  function ringkas(batch) {
    const n = (s) => batch.hasil.filter((h) => h.status === s).length;
    return `${n("terkirim")} terkirim · ${n("sama")} sama · ${n("beda")} beda · ${n("dilewati")} dilewati · ${n("gagal")} gagal`;
  }

  async function renderPanel(pasien) {
    if (!panel) buatPanel();
    panel.querySelector(".ckg-btn").innerHTML = "";
    const cfg = (await send("getConfig")).data || {};
    const batch = (await send("batchGet")).data;
    const milikIni = batch && batch.nik === pasien.nik;

    if (milikIni && batch.aktif) {
      setPanel(`Isi & Kirim semua: ${Math.min(batch.idx + 1, batch.total)}/${batch.total} untuk ${pasien.nama}…`);
      tombol("Batal", "#d93025", async () => {
        await send("batchHenti", { batal: true });
        sibuk = false;
        renderPanel(pasien);
      });
    } else {
      if (!cfg.baseUrl || !cfg.token) {
        setPanel('Ekstensi belum terhubung. Buka clenic → menu CKG → "Hubungkan ekstensi".', "#d93025");
      } else if (milikIni && batch.hasil.length) {
        setPanel((batch.dibatalkan ? "Dihentikan. " : "Selesai. ") + ringkas(batch), batch.dibatalkan ? "#b06000" : "#1e8e3e");
      } else {
        setPanel(`Pasien: ${pasien.nama} (NIK …${pasien.nik.slice(-4)})`);
      }
      if (cfg.baseUrl && cfg.token && cfg.kirimSemua !== false) {
        tombol("Isi & Kirim semua dari Klinik", "#1a73e8", () => mulai(pasien));
      }
    }
    tampilHasil(milikIni ? batch : null);
  }

  async function mulai(pasien) {
    const total = tombolInput().length;
    if (!total) return setPanel("Daftar form belum termuat. Tunggu sebentar lalu coba lagi.", "#b06000");
    const ok = confirm(
      `Isi & Kirim semua form CKG untuk ${pasien.nama} dari data clenic?\n\n` +
        "• Form yang sudah diisi di ASIK dilewati\n" +
        "• Form tanpa data di clenic dilewati\n" +
        "• Form yang belum lengkap/tidak valid dilewati\n" +
        "• Ada jeda 3 detik sebelum setiap Kirim (bisa dibatalkan)"
    );
    if (!ok) return;
    await send("batchMulai", { nik: pasien.nik, nama: pasien.nama, total });
    lanjut(pasien);
  }

  // Buka form berikutnya (dipanggil setiap kali halaman detail tampil saat batch aktif)
  async function lanjut(pasien) {
    if (sibuk) return;
    const batch = (await send("batchGet")).data;
    if (!batch || !batch.aktif || batch.nik !== pasien.nik) return renderPanel(pasien);
    if (batch.idx >= batch.total) {
      await send("batchHenti", {});
      await selesaikanPerintah(pasien);
      return renderPanel(pasien);
    }
    await renderPanel(pasien);
    // Indeks tombol "Input Data" yang diproses (antrian = hanya form berisi data di clenic)
    const posisi = batch.antrian ? batch.antrian[batch.idx] : batch.idx;
    // Tunggu daftar form termuat (ASIK memuatnya setelah halaman tampil)
    let daftar = [];
    for (let i = 0; i < 40 && (daftar = tombolInput()).length <= posisi; i++) await new Promise((r) => setTimeout(r, 500));
    const t = daftar[posisi];
    if (!t) {
      await send("batchLapor", { form: `form ke-${posisi + 1}`, status: "gagal", catatan: "tombol Input Data tidak ditemukan" });
      return lanjut(pasien);
    }
    sibuk = true;
    await send("batchLabel", { label: labelBaris(t) });
    t.click();
    // Kalau 15 detik halaman tidak pindah, lepas kunci supaya bisa dicoba lagi/dibatalkan
    setTimeout(() => (sibuk = false), 15000);
  }

  // ---------- perintah "Kirim ke ASIK" dari clenic ----------
  let perintahDicek = false;

  async function cekPerintah(pasien) {
    if (perintahDicek) return;
    perintahDicek = true;
    const pr = (await send("perintahGet")).data;
    if (!pr || pr.tahap !== "buka_detail" || Date.now() - pr.dibuat > 10 * 60 * 1000) return;
    if (pr.nik !== pasien.nik) {
      await send("perintahSet", { tahap: "gagal", pesan: "Detail yang terbuka di ASIK bukan pasien yang diminta." });
      return;
    }
    // Tunggu daftar form termuat penuh
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const sekarang = tombolInput().length;
      if (sekarang && sekarang === n) break;
      n = sekarang;
      await new Promise((r) => setTimeout(r, 700));
    }
    if (!n) {
      await send("perintahSet", { tahap: "gagal", pesan: "Daftar form di Detail Pemeriksaan tidak termuat." });
      return;
    }
    // Hanya buka form yang ada isinya di clenic
    let antrian = null;
    let tidakCocok = [];
    if (Array.isArray(pr.forms)) {
      const peta = (await send("petaGet")).data || {};
      const tombol = tombolInput();
      const label = tombol.map(labelBaris);
      const peta2 = petakan(label, pr.forms, peta);
      antrian = [...new Set(peta2.values())].sort((x, y) => x - y); // urut seperti di halaman
      tidakCocok = pr.forms.filter((j) => !peta2.has(j));
      if (!antrian.length) {
        await send("perintahSet", {
          tahap: "gagal",
          pesan: "Form berisi data di clenic tidak ditemukan di Detail Pemeriksaan ASIK: " + pr.forms.slice(0, 5).join(", "),
        });
        return;
      }
    }
    await send("batchMulai", { nik: pasien.nik, nama: pasien.nama, total: n, antrian, tidakCocok, timpa: pr.timpa || [] });
    const jumlah = antrian ? antrian.length : n;
    await send("perintahSet", {
      tahap: "proses",
      pesan: `Mengisi & mengirim ${jumlah} dari ${n} form (hanya yang ada isinya di clenic)…` +
        (tidakCocok.length ? ` Tidak ditemukan di ASIK: ${tidakCocok.join(", ")}.` : ""),
    });
    lanjut(pasien);
  }

  /** Tandai perintah clenic selesai/dihentikan saat batch berakhir */
  async function selesaikanPerintah(pasien) {
    const pr = (await send("perintahGet")).data;
    const batch = (await send("batchGet")).data;
    if (!pr || pr.tahap !== "proses" || !batch || batch.nik !== pasien.nik || batch.aktif) return;
    await send("perintahSet", {
      tahap: batch.dibatalkan ? "batal" : "selesai",
      pesan: (batch.dibatalkan ? "Dihentikan. " : "Selesai. ") + ringkas(batch),
    });
  }

  // ---------- loop ----------
  let terakhirDiCek = 0;
  setInterval(async () => {
    const p = readPatient();
    if (!p) {
      if (panel && !location.pathname.startsWith(DETAIL)) {
        panel.remove();
        panel = null;
      }
      return;
    }
    if (p.nik !== lastNik) {
      lastNik = p.nik;
      chrome.runtime.sendMessage({ type: "setCurrent", data: p });
      await renderPanel(p);
      cekPerintah(p);
    }
    // Saat batch aktif, lanjutkan ke form berikutnya (cek tiap 2 detik)
    if (Date.now() - terakhirDiCek > 2000) {
      terakhirDiCek = Date.now();
      const batch = (await send("batchGet")).data;
      if (batch && batch.aktif && batch.nik === p.nik) lanjut(p);
      else if (batch && !batch.aktif && batch.nik === p.nik) selesaikanPerintah(p);
    }
  }, 1000);
})();
