// Berjalan di form.kemkes.go.id/v2/skrining-form/* (form CKG berbasis SurveyJS).
// - Rekam struktur form (kode PPM/PPV) ke sistem klinik.
// - Isi field dari data klinik berdasarkan data-name (kode PPM).
// Tombol "Kirim" TIDAK pernah ditekan otomatis.

const send = (type, data) =>
  new Promise((resolve) =>
    chrome.runtime.sendMessage({ type, data }, (r) => resolve(r || { ok: false, error: "no response" }))
  );
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Panggil asik-main.js (MAIN world) yang bisa mengakses model SurveyJS halaman
function mainCall(cmd, data, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const onMsg = (ev) => {
      const m = ev.data;
      if (ev.source !== window || !m || m.src !== "ckg-bridge-main" || m.id !== id) return;
      window.removeEventListener("message", onMsg);
      clearTimeout(t);
      resolve(m);
    };
    const t = setTimeout(() => {
      window.removeEventListener("message", onMsg);
      resolve({ ok: false, error: "timeout" });
    }, timeoutMs);
    window.addEventListener("message", onMsg);
    window.postMessage({ src: "ckg-bridge", id, cmd, data }, "*");
  });
}
const clean = (s) =>
  (s || "").replace(/ClearMoreNo data to display/g, "").replace(/\s+/g, " ").trim();

function formTitle() {
  return clean(document.querySelector(".sd-title, h1, h2, h3")?.textContent);
}

function questionEls() {
  return [...document.querySelectorAll("[data-name]")];
}

function questionType(el) {
  if (el.querySelector(".sd-dropdown, .sd-tagbox")) return "dropdown";
  if (el.querySelector("textarea")) return "textarea";
  const input = el.querySelector("input:not([type=button])");
  return input ? input.type : "unknown";
}

function readStructure() {
  return {
    form: formTitle(),
    questions: questionEls().map((el) => ({
      code: el.getAttribute("data-name"),
      title: clean(el.querySelector(".sd-question__title")?.textContent).replace(/^\d+\.\s*/, "").replace(/\s*\*$/, ""),
      type: questionType(el),
      choices: [...el.querySelectorAll(".sd-item")].map((it) => ({
        code: it.querySelector("input")?.value || "",
        label: clean(it.textContent),
      })),
    })),
  };
}

function setNativeValue(input, value) {
  const proto = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(input, String(value));
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}

function mark(el, color, note) {
  el.style.outline = `3px solid ${color}`;
  el.style.outlineOffset = "4px";
  if (note) el.title = note;
}

// Isi satu pertanyaan. Return: "filled" | "skipped" | "manual"
function fillQuestion(el, value) {
  const type = questionType(el);
  if (type === "dropdown") {
    mark(el, "#f5b400", "Dropdown: isi manual. Nilai dari klinik: " + value);
    return "manual";
  }
  if (type === "radio") {
    const input = el.querySelector(`input[type=radio][value="${CSS.escape(String(value))}"]`);
    if (!input) return mark(el, "#d93025", "Kode pilihan tidak ditemukan: " + value), "manual";
    if (!input.checked) input.click();
    mark(el, "#1e8e3e");
    return "filled";
  }
  if (type === "checkbox") {
    const values = Array.isArray(value) ? value : String(value).split(",");
    let ok = 0;
    for (const v of values) {
      const input = el.querySelector(`input[type=checkbox][value="${CSS.escape(v.trim())}"]`);
      if (input) {
        if (!input.checked) input.click();
        ok++;
      }
    }
    mark(el, ok === values.length ? "#1e8e3e" : "#f5b400");
    return ok ? "filled" : "manual";
  }
  const input = el.querySelector("input:not([type=button]), textarea");
  if (!input) return "manual";
  if (input.value !== "" && input.value === String(value)) return mark(el, "#1e8e3e"), "skipped";
  setNativeValue(input, value);
  mark(el, "#1e8e3e");
  return "filled";
}

async function fillFromClinic(banner) {
  const cur = (await send("getCurrent")).data;
  if (!cur) return banner.set("Pasien belum terdeteksi. Buka dulu halaman Detail Pemeriksaan di ASIK.", "warn");
  const tanggal = new URLSearchParams(location.search).get("tanggalPemeriksaan") || "";
  const res = await send("api", { path: "/ckg/hasil.php", query: { nik: cur.nik, tanggal } });
  if (!res.ok) return banner.set("Gagal ambil data klinik: " + res.error, "err");
  const data = res.data?.jawaban || {};

  // Pengaman: nama di klinik harus sama dengan nama di ASIK
  const norm = (s) => (s || "").toUpperCase().replace(/[^A-Z]/g, "");
  const namaKlinik = res.data?.pasien?.nama || "";
  if (cur.nama && namaKlinik && norm(cur.nama) !== norm(namaKlinik)) {
    const lanjut = confirm(
      `Nama berbeda!\nASIK: ${cur.nama}\nKlinik: ${namaKlinik}\n\nTetap isi form dengan data klinik?`
    );
    if (!lanjut) return banner.set("Dibatalkan: nama pasien ASIK dan klinik berbeda.", "warn");
  }

  const done = new Set();
  const stats = { filled: 0, manual: 0 };

  // Cara utama: isi langsung ke model SurveyJS (radio, checkbox, dropdown, angka, teks)
  const viaModel = await mainCall("fill", data);
  if (viaModel.ok) {
    (viaModel.terisi || []).forEach((c) => done.add(c));
    stats.filled = done.size;
    stats.manual = (viaModel.gagal || []).length;
    await sleep(300);
    questionEls().forEach((el) => {
      const c = el.getAttribute("data-name");
      if (done.has(c)) mark(el, "#1e8e3e");
      else if ((viaModel.gagal || []).includes(c)) mark(el, "#d93025", "Gagal diisi otomatis, isi manual");
    });
  }

  // Cadangan: isi lewat elemen halaman. Beberapa pertanyaan baru muncul setelah
  // pertanyaan lain dijawab (visibleIf), jadi isi dalam beberapa putaran.
  for (let pass = 0; !viaModel.ok && pass < 4; pass++) {
    let changed = false;
    for (const el of questionEls()) {
      const code = el.getAttribute("data-name");
      if (done.has(code) || !(code in data)) continue;
      const r = fillQuestion(el, data[code]);
      done.add(code);
      if (r === "filled") stats.filled++, (changed = true);
      if (r === "manual") stats.manual++;
    }
    if (!changed) break;
    await sleep(400);
  }
  const kosong = questionEls().filter((el) => !done.has(el.getAttribute("data-name"))).length;
  await send("api", {
    method: "POST",
    path: "/ckg/status.php",
    body: { nik: cur.nik, tanggal, form: formTitle(), filled: [...done] },
  });
  banner.set(
    `Pasien: ${cur.nama || "-"} (NIK …${cur.nik.slice(-4)}). Terisi ${stats.filled}, isi manual ${stats.manual}, ` +
      `tidak ada data ${kosong}. Periksa dulu, lalu klik Kirim.`,
    stats.manual || kosong ? "warn" : "ok"
  );
}

function makeBanner() {
  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;z-index:999999;right:16px;bottom:16px;max-width:360px;padding:12px 14px;border-radius:10px;" +
    "font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.2);background:#fff;color:#202124;border-left:6px solid #1a73e8";
  const msg = document.createElement("div");
  msg.textContent = "CKG Bridge siap.";
  const row = document.createElement("div");
  row.style.cssText = "margin-top:8px;display:flex;gap:8px";
  const btn = (label, fn) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "padding:6px 10px;border:0;border-radius:6px;background:#1a73e8;color:#fff;cursor:pointer";
    b.onclick = fn;
    row.appendChild(b);
  };
  box.append(msg, row);
  document.body.appendChild(box);
  const colors = { ok: "#1e8e3e", warn: "#f5b400", err: "#d93025", info: "#1a73e8" };
  const api = {
    set(text, kind = "info") {
      msg.textContent = text;
      box.style.borderLeftColor = colors[kind];
    },
    // Mode "Isi & Kirim semua": ganti tombol dengan satu tombol Batal
    modeBatch(onBatal) {
      row.innerHTML = "";
      btn("Batal (hentikan Kirim semua)", onBatal);
      row.lastChild.style.background = "#d93025";
    },
  };
  btn("Isi dari Klinik", () => fillFromClinic(api));
  btn("Rekam struktur", () => harvest(api));
  return api;
}

// ---------- "Isi & Kirim semua" (dipicu dari halaman Detail Pemeriksaan ASIK) ----------
let batchDibatalkan = false;

function kembaliKeDetail() {
  const r = new URLSearchParams(location.search).get("redirectUrl");
  if (r) location.href = r;
  else history.back();
}

async function batchSelesaiForm(status, catatan, opsi = {}) {
  await send("batchLapor", { form: formTitle(), status, catatan, stop: !!opsi.stop });
  if (!opsi.tetap) kembaliKeDetail();
}

/** Samakan bentuk nilai supaya bisa dibandingkan (angka, teks, pilihan ganda) */
function normalNilai(v) {
  if (v === undefined || v === null || v === "") return "";
  if (Array.isArray(v)) return v.map(String).sort().join("|");
  const n = Number(v);
  return typeof v !== "boolean" && String(v).trim() !== "" && !isNaN(n) ? String(n) : String(v).trim();
}

/** Bandingkan isi ASIK dengan data clenic, per pertanyaan di form ini */
function bandingkan(pertanyaan, jawabanKlinik) {
  const teks = (q, v) => {
    if (v === undefined || v === null || v === "") return "(kosong)";
    if (Array.isArray(v)) return v.map((x) => q.pilihan[x] || x).join(", ");
    return q.pilihan[v] || String(v);
  };
  const beda = [];
  const asik = {};
  pertanyaan.forEach((q) => {
    if (normalNilai(q.nilai) !== "") asik[q.name] = q.nilai;
    if (!(q.name in jawabanKlinik)) return; // clenic tidak punya data untuk pertanyaan ini
    const c = jawabanKlinik[q.name];
    if (normalNilai(c) === normalNilai(q.nilai)) return;
    beda.push({ ppm: q.name, judul: q.title, clenic: teks(q, c), asik: teks(q, q.nilai) });
  });
  return { beda, asik };
}

async function jalankanBatch(batch, banner) {
  banner.modeBatch(async () => {
    batchDibatalkan = true;
    await send("batchHenti", { batal: true });
    banner.set("Kirim semua dihentikan. Form ini tidak dikirim.", "warn");
  });
  const no = `${batch.idx + 1}/${batch.total}`;
  banner.set(`[${no}] Memproses "${formTitle()}"…`);
  const tanggal = new URLSearchParams(location.search).get("tanggalPemeriksaan") || "";
  await sleep(1200); // beri waktu ASIK memuat jawaban lama ke form

  // 1. Baca isi ASIK yang sudah ada
  const st = await mainCall("state");
  if (!st.ok) return batchSelesaiForm("gagal", "form tidak terbaca");
  const sudahAdaDiAsik = (st.terisiAwal || []).length > 0;
  const boleTimpa = (batch.timpa || []).includes(formTitle());

  // 2. Ambil data clenic
  const res = await send("api", { path: "/ckg/hasil.php", query: { nik: batch.nik, tanggal } });
  if (!res.ok) return batchSelesaiForm("gagal", res.error, { stop: true, tetap: true }).then(() =>
    banner.set("Gagal ambil data klinik: " + res.error + ". Kirim semua dihentikan.", "err"));

  // Form sudah ada isinya di ASIK dan nakes TIDAK memilih "Timpa": bandingkan saja, jangan kirim
  if (sudahAdaDiAsik && !boleTimpa) {
    const banding = bandingkan(st.pertanyaan || [], res.data?.jawaban || {});
    await send("api", {
      method: "POST",
      path: "/ckg/status.php",
      body: {
        nik: batch.nik, tanggal, form: formTitle(), filled: [],
        status: banding.beda.length ? "beda" : "sama",
        detail: { beda: banding.beda, asik: banding.asik },
      },
    });
    return batchSelesaiForm(
      banding.beda.length ? "beda" : "sama",
      banding.beda.length ? `${banding.beda.length} nilai beda dengan ASIK` : "sama dengan ASIK"
    );
  }

  // 3. Pengaman: nama ASIK harus sama dengan clenic
  const norm = (s) => (s || "").toUpperCase().replace(/[^A-Z]/g, "");
  const namaKlinik = res.data?.pasien?.nama || "";
  if (batch.nama && namaKlinik && norm(batch.nama) !== norm(namaKlinik)) {
    await batchSelesaiForm("gagal", `nama berbeda (ASIK: ${batch.nama}, klinik: ${namaKlinik})`, { stop: true, tetap: true });
    return banner.set("Nama pasien ASIK dan klinik berbeda. Kirim semua dihentikan.", "err");
  }

  // 4. Isi; form tanpa data clenic dilewati
  const data = res.data?.jawaban || {};
  const isi = await mainCall("fill", data);
  if (!isi.ok || !(isi.terisi || []).length) return batchSelesaiForm("dilewati", "tidak ada data di klinik");
  await sleep(500);

  // 5. Validasi ASIK harus lolos
  const v = await mainCall("validate");
  if (!v.ok || !v.valid) {
    const daftar = (v.errors || []).map((e) => e.title).slice(0, 3).join(", ");
    return batchSelesaiForm("dilewati", "belum lengkap/tidak valid: " + daftar);
  }

  // 6. Jeda 3 detik, bisa dibatalkan
  for (let i = 3; i > 0; i--) {
    if (batchDibatalkan) return;
    banner.set(`[${no}] "${formTitle()}" terisi ${isi.terisi.length} jawaban. Kirim dalam ${i} detik…`, "ok");
    await sleep(1000);
  }
  if (batchDibatalkan) return;

  // 7. Catat lalu tekan Kirim (halaman akan kembali ke Detail Pemeriksaan)
  await send("api", {
    method: "POST",
    path: "/ckg/status.php",
    body: { nik: batch.nik, tanggal, form: formTitle(), filled: isi.terisi, status: "terkirim" },
  });
  await send("batchLapor", { form: formTitle(), status: "terkirim", catatan: `${isi.terisi.length} jawaban` });
  const kirim = document.querySelector(".sd-navigation__complete-btn");
  if (!kirim) {
    return banner.set("Tombol Kirim tidak ditemukan. Klik Kirim manual.", "err");
  }
  kirim.click();
  // Kalau 12 detik tidak pindah halaman, anggap gagal (mis. ditolak server ASIK)
  await sleep(12000);
  await send("api", {
    method: "POST",
    path: "/ckg/status.php",
    body: { nik: batch.nik, tanggal, form: formTitle(), filled: isi.terisi, status: "gagal" },
  });
  await send("batchHenti", {});
  banner.set("ASIK tidak merespons setelah Kirim. Kirim semua dihentikan; periksa form ini.", "err");
}

async function harvest(banner) {
  // Utamakan definisi lengkap (dengan visibleIf & validasi) dari model SurveyJS
  const def = await mainCall("def");
  const body =
    def.ok && def.kode && def.definisi
      ? { form: def.nama || formTitle(), kode: def.kode, definisi: def.definisi }
      : readStructure();
  const res = await send("api", { method: "POST", path: "/ckg/master.php", body });
  if (banner) banner.set(res.ok ? "Struktur form tersimpan di sistem klinik." : "Gagal rekam struktur: " + res.error, res.ok ? "ok" : "err");
}

(async function init() {
  for (let i = 0; i < 40 && !questionEls().length; i++) await sleep(500);
  if (!questionEls().length) return;
  const banner = makeBanner();
  const cfg = (await send("getConfig")).data || {};
  if (cfg.autoHarvest && cfg.baseUrl) harvest(null);
  const cur = (await send("getCurrent")).data;

  // Catat nomor tiket ASIK pasien ke clenic (sekali per pasien per tanggal)
  const tglPeriksa = new URLSearchParams(location.search).get("tanggalPemeriksaan") || "";
  if (cur && cur.tiket && tglPeriksa && cfg.baseUrl) {
    const kunci = `ckgTiket:${cur.nik}:${tglPeriksa}`;
    let sudah = false;
    try {
      sudah = sessionStorage.getItem(kunci) === cur.tiket;
    } catch (e) {}
    if (!sudah) {
      send("api", {
        method: "POST",
        path: "/ckg/daftar_antrian.php",
        body: { nik: cur.nik, tanggal: tglPeriksa, tiket: cur.tiket },
      }).then((r) => {
        try {
          if (r.ok) sessionStorage.setItem(kunci, cur.tiket);
        } catch (e) {}
      });
    }
  }

  // Sedang "Isi & Kirim semua" untuk pasien ini? Jalankan otomatis.
  const batch = (await send("batchGet")).data;
  if (batch && batch.aktif && cur && batch.nik === cur.nik && batch.idx < batch.total) {
    return jalankanBatch(batch, banner);
  }
  if (cur) banner.set(`Pasien aktif: ${cur.nama || "-"} (NIK …${cur.nik.slice(-4)}). Klik "Isi dari Klinik".`);
})();
