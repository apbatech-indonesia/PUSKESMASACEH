// Berjalan di sehatindonesiaku.kemkes.go.id (halaman Cari/Daftarkan Individu CKG).
// Menampilkan panel "Antrian daftar dari klinik" dan mengisi langkah 1 form "Daftar Baru"
// (NIK + Cek NIK, nama, tanggal lahir, jenis kelamin, no WA, tanggal pemeriksaan).
// Tombol "Selanjutnya" dan "Daftar" TIDAK ditekan otomatis: nakes memeriksa lalu mengklik sendiri.
// Setelah ASIK menampilkan pesan berhasil + nomor tiket, status dikirim balik ke clenic.

(function () {
  const PATH = "/ckg-pendaftaran-individu";
  const KEY_AKTIF = "ckgDaftarAktif"; // id antrian yang sedang diproses (per tab)
  const send = (type, data) =>
    new Promise((resolve) =>
      chrome.runtime.sendMessage({ type, data }, (r) => resolve(r || { ok: false, error: "no response" }))
    );
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const teks = (el) => (el && el.innerText ? el.innerText.trim() : "");
  const leaf = (t, root = document) =>
    [...root.querySelectorAll("*")].find((e) => e.children.length === 0 && teks(e) === t);

  // Klik dengan urutan event lengkap (komponen Vue ASIK mendengarkan pointer/mouse event)
  function klik(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach((t) =>
      el.dispatchEvent(new (t.startsWith("pointer") ? PointerEvent : MouseEvent)(t, o))
    );
    return true;
  }

  function isi(input, nilai) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    input.focus();
    set.call(input, String(nilai));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new FocusEvent("blur"));
  }

  async function tunggu(fn, ms = 10000) {
    for (let t = 0; t < ms / 200; t++) {
      const v = fn();
      if (v) return v;
      await sleep(200);
    }
    return null;
  }

  // ---------- panel ----------
  let panel = null;
  let logEl = null;
  let listEl = null;

  function log(pesan, jenis = "info") {
    if (!logEl) return;
    const warna = { ok: "#1e8e3e", warn: "#b06000", err: "#d93025", info: "#202124" }[jenis];
    const p = document.createElement("div");
    p.style.cssText = `color:${warna};margin-top:4px`;
    p.textContent = pesan;
    logEl.prepend(p);
  }

  function buatPanel() {
    panel = document.createElement("div");
    panel.style.cssText =
      "position:fixed;z-index:2147483000;left:16px;bottom:16px;width:340px;max-height:60vh;overflow:auto;" +
      "background:#fff;color:#202124;border-left:6px solid #1a73e8;border-radius:10px;padding:10px 12px;" +
      "font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.25)";
    const head = document.createElement("div");
    head.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px";
    head.innerHTML = "<b>Antrian daftar dari klinik</b>";
    const btnMuat = document.createElement("button");
    btnMuat.textContent = "Muat ulang";
    btnMuat.style.cssText = "border:1px solid #ccc;background:#fff;border-radius:6px;padding:2px 8px;cursor:pointer";
    btnMuat.onclick = muatAntrian;
    head.appendChild(btnMuat);
    listEl = document.createElement("div");
    listEl.style.marginTop = "6px";
    logEl = document.createElement("div");
    logEl.style.cssText = "margin-top:8px;border-top:1px solid #eee;padding-top:6px;font-size:12px";
    panel.append(head, listEl, logEl);
    document.body.appendChild(panel);
  }

  async function muatAntrian() {
    listEl.textContent = "Memuat…";
    const r = await send("api", { path: "/ckg/daftar_antrian.php" });
    if (!r.ok) {
      listEl.textContent = "Gagal memuat antrian: " + r.error;
      return [];
    }
    const data = (r.data && r.data.data) || [];
    // Pendaftaran sekarang dilakukan manual di ASIK; panel hanya muncul kalau masih ada antrian lama
    panel.style.display = data.length ? "" : "none";
    listEl.innerHTML = "";
    if (!data.length) listEl.textContent = "Tidak ada antrian.";
    data.forEach((it) => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid #f1f1f1";
      const info = document.createElement("div");
      info.innerHTML = `<b></b><div style="color:#666;font-size:12px"></div>`;
      info.querySelector("b").textContent = it.nama;
      info.querySelector("div").textContent = `NIK …${it.nik.slice(-4)} · periksa ${it.tanggal_periksa} · ${it.status}`;
      const b = document.createElement("button");
      b.textContent = "Isi form";
      b.style.cssText = "align-self:center;border:0;background:#1a73e8;color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer";
      b.onclick = () => isiPendaftaran(it);
      row.append(info, b);
      listEl.appendChild(row);
    });
    return data;
  }

  // ---------- pengisian ----------
  const BULAN = [/^jan/i, /^feb/i, /^mar/i, /^apr/i, /^(mei|may)/i, /^jun/i, /^jul/i, /^(agu|ags|agt|aug)/i, /^sep/i, /^(okt|oct)/i, /^nov/i, /^(des|dec)/i];
  const idxBulan = (s) => BULAN.findIndex((re) => re.test((s || "").trim()));

  function modal() {
    return [...document.querySelectorAll("div")].find(
      (e) => /fixed/.test(e.className) && teks(e).includes("Isi identitas") && teks(e).includes("Tanggal Pemeriksaan")
    );
  }

  async function bukaFormDaftar() {
    if (document.getElementById("nik")) return true;
    const cocok = (e) => teks(e) === "+ Daftar Baru" || teks(e) === "Daftar Baru";
    const btn = [...document.querySelectorAll("button")].find(cocok) || [...document.querySelectorAll("div")].find(cocok);
    if (!btn) return false;
    klik(btn);
    return !!(await tunggu(() => document.getElementById("nik")));
  }

  // Datepicker tanggal lahir DI DALAM form pendaftaran (halaman juga punya datepicker filter tanggal)
  function dpTanggalLahir() {
    const m = modal();
    return m ? m.querySelector(".mx-datepicker") : null;
  }

  const popupTampil = () =>
    [...document.querySelectorAll(".mx-datepicker-popup")].find((p) => p.offsetParent !== null);

  async function pilihTanggalLahir(ymd) {
    const dp = dpTanggalLahir();
    const wrap = dp && dp.querySelector(".mx-input-wrapper");
    if (!wrap) return false;
    klik(wrap);
    const pop = await tunggu(popupTampil, 3000);
    if (!pop) return false;
    const [ty, tm] = ymd.split("-").map(Number);
    for (let i = 0; i < 400; i++) {
      const sel = pop.querySelector(`.mx-calendar-panel-date td.cell[title="${ymd}"]`);
      if (sel && !sel.classList.contains("disabled")) {
        klik(sel);
        await sleep(200);
        return true;
      }
      const y = parseInt(teks(pop.querySelector(".mx-btn-current-year")), 10);
      const m = idxBulan(teks(pop.querySelector(".mx-btn-current-month"))) + 1;
      if (!y || !m) return false;
      let tombol;
      if (y !== ty) tombol = y > ty ? ".mx-btn-icon-double-left" : ".mx-btn-icon-double-right";
      else tombol = m > tm ? ".mx-btn-icon-left" : ".mx-btn-icon-right";
      klik(pop.querySelector(tombol));
      await sleep(25);
    }
    return false;
  }

  async function pilihJenisKelamin(jk) {
    const span = [...document.querySelectorAll("span")].find((e) => teks(e) === "Pilih jenis kelamin");
    if (!span) return true; // sudah terisi (mis. dari Cek NIK)
    klik(span);
    const label = jk === "P" ? "Perempuan" : "Laki-laki";
    const opsi = await tunggu(() => [...document.querySelectorAll("div")].find((e) => e.children.length === 0 && teks(e) === label), 3000);
    if (!opsi) return false;
    klik(opsi);
    await sleep(200);
    return true;
  }

  async function pilihTanggalPeriksa(ymd) {
    const m = modal();
    if (!m) return { ok: false, pesan: "form tidak ditemukan" };
    const [ty, tm, td] = ymd.split("-").map(Number);
    const hari = () =>
      [...m.querySelectorAll("button")].filter((b) => /^\d{1,2}\s*\n\s*\d+$/.test(teks(b)));
    for (let i = 0; i < 24; i++) {
      // Header kalender pemeriksaan: tombol bulan & tahun (bukan milik datepicker tanggal lahir)
      const hdr = [...m.querySelectorAll("button")].filter((b) => !b.closest(".mx-datepicker-popup"));
      const bBulan = hdr.find((b) => idxBulan(teks(b)) >= 0 && teks(b).length <= 4);
      const bTahun = hdr.find((b) => /^\d{4}$/.test(teks(b)));
      const y = bTahun ? parseInt(teks(bTahun), 10) : 0;
      const mo = bBulan ? idxBulan(teks(bBulan)) + 1 : 0;
      if (y === ty && mo === tm) break;
      if (!y || !mo) return { ok: false, pesan: "kalender pemeriksaan tidak terbaca" };
      const nav = hdr.filter((b) => !teks(b) && /border rounded/.test(b.className));
      const maju = y * 12 + mo < ty * 12 + tm;
      klik(nav[maju ? 1 : 0]);
      await sleep(400);
    }
    const tombol = hari().find((b) => parseInt(teks(b).split(/\s+/)[0], 10) === td);
    if (!tombol) return { ok: false, pesan: "tanggal tidak ada di kalender" };
    const kuota = parseInt(teks(tombol).split(/\s+/)[1], 10);
    if (!(kuota > 0)) return { ok: false, pesan: `kuota tanggal ${ymd} habis/tidak tersedia` };
    klik(tombol);
    await sleep(300);
    return { ok: true, kuota };
  }

  async function isiPendaftaran(it) {
    log(`Mengisi form untuk ${it.nama}…`);
    sessionStorage.setItem(KEY_AKTIF, String(it.id));

    if (!(await bukaFormDaftar())) return log("Tombol/form Daftar Baru tidak ditemukan.", "err");

    // 1. NIK + Cek NIK
    const nik = document.getElementById("nik");
    isi(nik, it.nik);
    await sleep(300);
    const sebelum = new Set([...(modal() || document).querySelectorAll("*")].map(teks));
    klik(leaf("Cek NIK"));
    await sleep(2500);
    const baru = [...(modal() || document).querySelectorAll("*")]
      .filter((e) => e.children.length === 0)
      .map(teks)
      .filter((t) => t && !sebelum.has(t) && t.length > 8);
    baru.slice(0, 3).forEach((t) => log("ASIK: " + t, /tidak|gagal|sudah|salah|invalid/i.test(t) ? "warn" : "info"));

    // 2. Nama (jangan timpa kalau sudah diisi dari Cek NIK)
    const nama = document.getElementById("Nama Lengkap");
    if (nama && !nama.value.trim()) isi(nama, it.nama);
    else if (nama && nama.value.trim().toUpperCase() !== it.nama.trim().toUpperCase())
      log(`Nama di ASIK "${nama.value}" berbeda dengan klinik "${it.nama}". Pastikan sesuai KTP.`, "warn");

    // 3. Tanggal lahir (hanya kalau masih kosong)
    const dp = dpTanggalLahir();
    if (it.tgllahir && dp && /Pilih tanggal lahir/i.test(teks(dp))) {
      const ok = await pilihTanggalLahir(it.tgllahir);
      await sleep(300);
      if (!ok || /Pilih tanggal lahir/i.test(teks(dpTanggalLahir()))) log("Tanggal lahir belum terpilih, isi manual.", "warn");
    }

    // 4. Jenis kelamin
    if (!(await pilihJenisKelamin(it.jk))) log("Jenis kelamin belum terpilih, isi manual.", "warn");

    // 5. Nomor WhatsApp
    const wa = document.getElementById("No Whatsapp");
    if (wa && !wa.value.trim() && it.hp) isi(wa, it.hp);

    // 6. Tanggal pemeriksaan
    const tp = await pilihTanggalPeriksa(it.tanggal_periksa);
    if (!tp.ok) log("Tanggal pemeriksaan: " + tp.pesan + ". Pilih manual.", "warn");

    await send("api", { method: "POST", path: "/ckg/daftar_antrian.php", body: { id: it.id, status: "diisi" } });
    log("Langkah 1 terisi. Periksa data (nama harus sesuai KTP), lalu klik Selanjutnya. Isi langkah berikutnya, lalu klik Daftar.", "ok");
  }

  // ---------- deteksi berhasil ----------
  const RE_TIKET = /\b([A-Z0-9]{3}-[A-Z0-9]{3})\b/;
  let melapor = false;
  async function cekBerhasil() {
    const id = sessionStorage.getItem(KEY_AKTIF);
    if (!id || melapor) return;
    const kotak = [...document.querySelectorAll("div")].find(
      (e) => /fixed|modal|dialog/i.test(e.className) && /berhasil/i.test(teks(e)) && RE_TIKET.test(teks(e))
    );
    if (!kotak) return;
    melapor = true;
    const tiket = teks(kotak).match(RE_TIKET)[1];
    const r = await send("api", {
      method: "POST",
      path: "/ckg/daftar_antrian.php",
      body: { id: Number(id), status: "terdaftar", tiket },
    });
    if (r.ok) {
      sessionStorage.removeItem(KEY_AKTIF);
      log(`Terdaftar di ASIK, tiket ${tiket}. Status di klinik sudah diperbarui.`, "ok");
      muatAntrian();
      if (location.hash.includes("ckg-daftar=")) {
        history.replaceState(null, "", location.pathname + location.search);
        setTimeout(() => send("daftarSelesai"), 2500); // beri waktu nakes melihat tiketnya
      }
    } else {
      log("Gagal melapor ke klinik: " + r.error, "err");
    }
    melapor = false;
  }

  // ---------- jalankan ----------
  // Perintah dari clenic datang lewat hash "#ckg-daftar=<id>" (bisa juga saat halaman ini sudah terbuka)
  let otomatisDari = null;
  let sibuk = false;
  setInterval(async () => {
    const diHalaman = location.pathname.startsWith(PATH);
    if (diHalaman && !panel) {
      buatPanel();
      await muatAntrian();
    } else if (!diHalaman && panel) {
      panel.remove();
      panel = null;
    }
    if (!panel) return;
    const m = location.hash.match(/ckg-daftar=(\d+)/);
    if (m && otomatisDari !== m[1] && !sibuk) {
      otomatisDari = m[1];
      sibuk = true;
      try {
        const data = await muatAntrian();
        const it = data.find((x) => String(x.id) === m[1]);
        if (it) {
          panel.style.display = "";
          await isiPendaftaran(it);
        } else log("Antrian dari klinik tidak ditemukan (mungkin sudah terdaftar).", "warn");
      } finally {
        sibuk = false;
      }
    }
    cekBerhasil();
  }, 1000);
})();
