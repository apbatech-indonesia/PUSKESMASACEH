// Berjalan di sehatindonesiaku.kemkes.go.id/ckg-pelayanan.
// Menjalankan perintah "Kirim ke ASIK" dari clenic: cari pasien (Nomor Tiket, atau NIK),
// lalu klik tombol di kolom "Pemeriksaan" untuk membuka Detail Pemeriksaan.
// Di halaman detail, asik-detail.js melanjutkan dengan "Isi & Kirim semua".

(function () {
  if (location.pathname !== "/ckg-pelayanan") return;

  const send = (type, data) =>
    new Promise((resolve) =>
      chrome.runtime.sendMessage({ type, data }, (r) => resolve(r || { ok: false, error: "no response" }))
    );
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const teks = (el) => (el && el.innerText ? el.innerText.trim() : "");
  const tampil = (el) => !!el && el.offsetParent !== null;

  function klik(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach((t) =>
      el.dispatchEvent(new (t.startsWith("pointer") ? PointerEvent : MouseEvent)(t, o))
    );
    return true;
  }

  async function tunggu(fn, ms = 10000) {
    for (let t = 0; t < ms / 250; t++) {
      const v = fn();
      if (v) return v;
      await sleep(250);
    }
    return null;
  }

  const gagal = (pesan) => send("perintahSet", { tahap: "gagal", pesan });
  const lapor = (pesan) => send("perintahSet", { pesan });

  // Jendela "Pengaturan Pelayanan" (role & lokasi) wajib disimpan nakes sendiri tiap sesi
  function perluPengaturan() {
    const modal = [...document.querySelectorAll("div")].find(
      (e) => /fixed/.test(e.className) && teks(e).includes("Pengaturan Pelayanan") && teks(e).includes("Lokasi Pelaksanaan") && tampil(e)
    );
    const sudah = /Anda sedang melakukan pelayanan sebagai/i.test(teks(document.querySelector("main") || document.body));
    return !!modal && !sudah;
  }

  const isi = (el) => ((el && el.textContent) || "").replace(/\s+/g, " ").trim();
  const placeholderCocok = (label) => {
    const i = document.getElementById("searchNik");
    const re = label === "NIK" ? /nik/i : label === "Nomor Tiket" ? /tiket/i : /nama/i;
    return i && re.test(i.placeholder || "") ? i : null;
  };

  /**
   * Pilih jenis pencarian (Nama / NIK / Nomor Tiket). Mengembalikan true, atau teks alasan gagal.
   * Tidak bergantung pada elemen "tampil" (tab ASIK bisa sedang di latar belakang).
   */
  async function pilihJenisCari(label) {
    const input = document.getElementById("searchNik");
    if (!input) return "kolom cari tidak ada";
    if (placeholderCocok(label)) return true;
    let wadah = input;
    for (let i = 0; i < 6 && wadah.parentElement; i++) {
      wadah = wadah.parentElement;
      if (/^(Nama|NIK|Nomor Tiket)/.test(isi(wadah))) break;
    }
    const pemilih = [...wadah.querySelectorAll("span, div")].find(
      (e) => e.children.length === 0 && /^(Nama|NIK|Nomor Tiket)$/.test(isi(e))
    );
    if (!pemilih) return "pemilih jenis cari tidak ditemukan";
    const kotakPemilih = pemilih.closest("[data-v-cf5614bc]") || pemilih.parentElement;

    // Opsi di daftar dropdown (bukan teks yang sedang tampil di pemilih), elemen terdalam
    // PENTING: halaman juga punya judul kolom tabel "Nomor Tiket" — jangan pernah ambil dari tabel.
    const cariOpsi = () => {
      const semua = [...document.querySelectorAll("div, li, span")].filter(
        (e) =>
          isi(e) === label &&
          !kotakPemilih.contains(e) &&
          e !== pemilih &&
          !e.contains(input) &&
          !e.closest("table, thead, th")
      );
      const daun = semua.filter((e) => !semua.some((x) => x !== e && e.contains(x)));
      // Utamakan item dropdown komponen ASIK (baris "cursor-pointer" di komponen data-v-cf5614bc)
      const item = daun.filter((e) => e.closest(".cursor-pointer") && e.closest("[data-v-cf5614bc]"));
      return item.find(tampil) || item[0] || daun.find(tampil) || daun[0] || null;
    };

    // Buka dropdown: coba klik pemilih, induknya, lalu kakeknya
    let opsi = null;
    for (const target of [pemilih, pemilih.parentElement, pemilih.parentElement && pemilih.parentElement.parentElement]) {
      if (!target) continue;
      klik(target);
      opsi = await tunggu(cariOpsi, 1500);
      if (opsi) break;
    }
    if (!opsi) return "daftar pilihan tidak terbuka";

    // Pilih opsi: klik elemennya, induknya, atau .click() biasa
    for (const aksi of [() => klik(opsi), () => klik(opsi.parentElement), () => opsi.click()]) {
      aksi();
      if (await tunggu(() => placeholderCocok(label), 2500)) return true;
      if (!document.contains(opsi)) opsi = cariOpsi() || opsi;
    }
    return "kolom cari tidak berubah ke " + label;
  }

  /** Coba jenis cari berurutan; kembalikan { jenis } atau { alasan } */
  async function siapkanPencarian(p) {
    // Sesuai pilihan di clenic: "nik" (bawaan) atau "tiket" (cadangan ke NIK kalau gagal)
    const tiketValid = /^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(p.tiket || "");
    const urutan = p.modeCari === "tiket" && tiketValid ? ["Nomor Tiket", "NIK"] : ["NIK"];
    const alasan = [];
    for (const jenis of urutan) {
      const r = await pilihJenisCari(jenis);
      if (r === true) return { jenis };
      alasan.push(`${jenis}: ${r}`);
    }
    // Cadangan terakhir: munculkan tab ASIK sebentar (dropdown ASIK kadang butuh tab aktif)
    await send("fokusAsik", {});
    await sleep(1200);
    try {
      for (const jenis of urutan) {
        if ((await pilihJenisCari(jenis)) === true) return { jenis };
      }
    } finally {
      await send("kembaliKeClenic", {});
    }
    return { alasan: alasan.join("; ") + ` (tab ${document.visibilityState})` };
  }

  const setNative = (el, v) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);

  /**
   * Ketik nilai huruf demi huruf (ASIK memvalidasi kolom NIK per ketikan: "NIK hanya bisa angka";
   * mengisi value sekaligus tidak memicu pencarian), lalu tekan Enter.
   */
  async function cari(nilai) {
    const input = document.getElementById("searchNik");
    input.focus();
    setNative(input, "");
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
    for (const ch of nilai) {
      const kode = ch.charCodeAt(0);
      const code = /\d/.test(ch) ? "Digit" + ch : ch === "-" ? "Minus" : "Key" + ch.toUpperCase();
      input.dispatchEvent(new KeyboardEvent("keydown", { key: ch, code, keyCode: kode, which: kode, bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent("keypress", { key: ch, code, keyCode: kode, charCode: kode, which: kode, bubbles: true, cancelable: true }));
      input.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: ch }));
      setNative(input, input.value + ch);
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: ch }));
      input.dispatchEvent(new KeyboardEvent("keyup", { key: ch, code, keyCode: kode, which: kode, bubbles: true }));
      await sleep(20);
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(300);
    for (const t of ["keydown", "keypress", "keyup"]) {
      input.dispatchEvent(
        new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, charCode: t === "keypress" ? 13 : 0, bubbles: true, cancelable: true })
      );
    }
  }

  // Elemen tab status, mis. "Sedang Pemeriksaan" (teksnya bisa diikuti jumlah, mis. "Belum Pemeriksaan 0")
  function tabStatus(label) {
    const semua = [...document.querySelectorAll("div, button, a, span")]
      .filter((e) => isi(e).replace(/\s*\d+$/, "") === label)
      .sort((a, b) => a.children.length - b.children.length);
    return semua.find(tampil) || semua[0];
  }

  async function cariDiSemuaTab(p, pakaiTiket) {
    const cocok = () => {
      const rows = [...document.querySelectorAll("table tbody tr")].filter((r) => r.querySelector("button"));
      if (!rows.length) return null;
      if (pakaiTiket) return rows.find((r) => teks(r).includes(p.tiket)) || null;
      return rows[0];
    };
    const kosong = () => /tidak ditemukan|tidak ada data/i.test(teks(document.querySelector("table tbody")));
    for (const label of ["Belum Pemeriksaan", "Sedang Pemeriksaan", "Selesai Pemeriksaan"]) {
      const t = tabStatus(label);
      if (t) klik(t);
      await sleep(1500); // beri waktu tabel lama diganti hasil tab ini
      const hasil = await tunggu(() => cocok() || (kosong() ? "kosong" : null), 8000);
      if (hasil && hasil !== "kosong") return hasil;
      await lapor(`Tidak ada di tab "${label}", mencoba tab berikutnya…`);
    }
    return null;
  }

  /** Indeks kolom berdasarkan judul tabel */
  function kolom(tabel, judul) {
    const th = [...tabel.querySelectorAll("thead th, thead td")];
    return th.findIndex((h) => teks(h).replace(/\s+/g, " ") === judul);
  }

  async function jalankan(p) {
    await sleep(1500);
    if (perluPengaturan()) {
      return gagal('ASIK meminta "Pengaturan Pelayanan" (role & lokasi). Simpan dulu di tab ASIK, lalu klik Kirim ke ASIK lagi.');
    }

    if (!(await tunggu(() => document.getElementById("searchNik"), 15000))) return gagal("Halaman Pelayanan ASIK tidak termuat.");
    const siap = await siapkanPencarian(p);
    if (!siap.jenis) return gagal(`Tidak bisa memilih jenis pencarian di ASIK (${siap.alasan}).`);
    const pakaiTiket = siap.jenis === "Nomor Tiket";
    const jenis = siap.jenis;
    await lapor(`Mencari pasien di ASIK (${jenis})…`);
    // NIK harus 16 angka (ASIK menolak selain angka)
    const nikAngka = String(p.nik || "").replace(/\D/g, "");
    if (!pakaiTiket && nikAngka.length !== 16) return gagal(`NIK pasien harus 16 angka (sekarang: "${p.nik}").`);
    await cari(pakaiTiket ? p.tiket.toUpperCase() : nikAngka);

    // Pencarian ASIK hanya berlaku di tab status yang aktif; coba Belum → Sedang → Selesai Pemeriksaan
    const baris = await cariDiSemuaTab(p, pakaiTiket);
    if (!baris) {
      return gagal(
        `Pasien tidak ditemukan di Pelayanan ASIK (${jenis} ${pakaiTiket ? p.tiket : "…" + p.nik.slice(-4)}). ` +
          "Pastikan sudah terdaftar dan tanggal pemeriksaannya masuk rentang tanggal di halaman Pelayanan."
      );
    }

    // Tombol di kolom "Pemeriksaan" (mis. "Mulai") membuka Detail Pemeriksaan
    const tabel = baris.closest("table");
    const iKolom = kolom(tabel, "Pemeriksaan");
    const sel = iKolom >= 0 ? baris.children[iKolom] : null;
    const tombol = (sel && sel.querySelector("button")) ||
      [...baris.querySelectorAll("button")].find((b) => /^(Mulai|Lanjutkan|Periksa|Ubah)$/i.test(teks(b)));
    if (!tombol) return gagal("Tombol Pemeriksaan pasien tidak ditemukan di ASIK.");

    await send("perintahSet", { tahap: "buka_detail", pesan: "Membuka Detail Pemeriksaan…" });
    tombol.click();
    // Kalau halaman tidak pindah dalam 15 detik
    await sleep(15000);
    if (location.pathname === "/ckg-pelayanan") gagal("Detail Pemeriksaan tidak terbuka di ASIK.");
  }

  (async function init() {
    const p = (await send("perintahGet")).data;
    // Hanya perintah baru (≤ 3 menit) yang masih di tahap "cari"
    if (!p || p.tahap !== "cari" || Date.now() - p.dibuat > 3 * 60 * 1000) return;
    jalankan(p);
  })();
})();
