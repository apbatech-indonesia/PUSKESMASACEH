// Service worker: menyimpan pasien aktif dan menjadi perantara ke API klinik
// (content script tidak memanggil API klinik langsung, supaya tidak terkena CORS).

const ASIK = "https://sehatindonesiaku.kemkes.go.id";

async function getConfig() {
  const { baseUrl = "", token = "", autoHarvest = true, kirimSemua = true } = await chrome.storage.local.get([
    "baseUrl",
    "token",
    "autoHarvest",
    "kirimSemua",
  ]);
  return { baseUrl: baseUrl.replace(/\/+$/, ""), token, autoHarvest, kirimSemua };
}

async function callApi({ method = "GET", path, query, body }) {
  const { baseUrl, token } = await getConfig();
  if (!baseUrl) throw new Error("URL API klinik belum diatur (buka Options ekstensi).");
  const url = new URL(baseUrl + path);
  if (query) Object.entries(query).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      // X-Ckg-Token: cadangan karena banyak server membuang header Authorization
      ...(token ? { Authorization: `Bearer ${token}`, "X-Ckg-Token": token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`API klinik ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case "setCurrent":
        // Pasien yang sedang dibuka di halaman Detail Pemeriksaan ASIK
        await chrome.storage.session.set({ current: { ...msg.data, ts: Date.now() } });
        return { ok: true };
      case "getCurrent": {
        const { current } = await chrome.storage.session.get("current");
        return { ok: true, data: current || null };
      }
      case "getConfig":
        return { ok: true, data: await getConfig() };

      // ----- "Kirim ke ASIK" dari clenic: kendalikan tab ASIK yang sudah login -----
      case "kirimAsik": {
        const d = msg.data || {};
        if (!/^\d{16}$/.test(d.nik || "")) throw new Error("NIK pasien tidak valid");
        const tabs = await chrome.tabs.query({ url: ASIK + "/*" });
        if (!tabs.length) throw new Error("Tab ASIK belum terbuka. Buka sehatindonesiaku.kemkes.go.id dan login dulu.");
        const tab = tabs.find((t) => t.url && !/\/auth\//.test(new URL(t.url).pathname));
        if (!tab) throw new Error("ASIK belum login. Login dulu di tab ASIK, lalu coba lagi.");
        const { batch } = await chrome.storage.session.get("batch");
        if (batch && batch.aktif && batch.nik !== d.nik) {
          throw new Error(`ASIK sedang memproses pasien lain (${batch.nama}). Tunggu selesai atau batalkan.`);
        }
        const perintah = {
          nik: d.nik,
          nama: d.nama || "",
          tiket: d.tiket || "",
          tanggal: d.tanggal || "",
          // Judul form yang ada isinya di clenic (hanya ini yang dibuka di ASIK)
          forms: Array.isArray(d.forms) ? d.forms.filter((x) => typeof x === "string").slice(0, 200) : null,
          modeCari: d.modeCari === "tiket" ? "tiket" : "nik",
          // Form yang boleh menimpa isi ASIK (dipilih nakes di clenic)
          timpa: Array.isArray(d.timpa) ? d.timpa.filter((x) => typeof x === "string").slice(0, 200) : [],
          tahap: "cari",
          pesan: "Membuka halaman Pelayanan ASIK…",
          tabId: tab.id,
          asalTabId: sender && sender.tab ? sender.tab.id : null, // tab clenic yang memerintah
          dibuat: Date.now(),
        };
        await chrome.storage.session.set({ perintah, batch: null });
        // Navigasi di tab yang sama: sesi login ASIK (per tab) tetap terpakai
        await chrome.tabs.update(tab.id, { url: ASIK + "/ckg-pelayanan" });
        return { ok: true, data: perintah };
      }
      // ----- "Daftar di ASIK" dari clenic: buka form Daftar Baru di tab ASIK yang sudah login -----
      case "daftarAsik": {
        const d = msg.data || {};
        const id = Number(d.id);
        if (!id) throw new Error("Antrian pendaftaran tidak valid");
        const tabs = await chrome.tabs.query({ url: ASIK + "/*" });
        if (!tabs.length) throw new Error("Tab ASIK belum terbuka. Buka sehatindonesiaku.kemkes.go.id dan login dulu.");
        const tab = tabs.find((t) => t.url && !/\/auth\//.test(new URL(t.url).pathname));
        if (!tab) throw new Error("ASIK belum login. Login dulu di tab ASIK, lalu coba lagi.");
        const { batch } = await chrome.storage.session.get("batch");
        if (batch && batch.aktif) throw new Error(`ASIK sedang mengirim form pasien ${batch.nama}. Tunggu selesai dulu.`);
        await chrome.storage.session.set({
          daftar: { id, asalTabId: sender && sender.tab ? sender.tab.id : null, tabId: tab.id, dibuat: Date.now() },
        });
        // Nakes harus memeriksa & menekan Selanjutnya/Daftar sendiri, jadi tab ASIK ditampilkan
        await chrome.tabs.update(tab.id, { url: ASIK + "/ckg-pendaftaran-individu#ckg-daftar=" + id, active: true });
        if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
        return { ok: true, data: { id } };
      }
      case "daftarSelesai": {
        const { daftar } = await chrome.storage.session.get("daftar");
        await chrome.storage.session.remove("daftar");
        if (daftar && daftar.asalTabId) await chrome.tabs.update(daftar.asalTabId, { active: true }).catch(() => {});
        return { ok: true };
      }
      // Cadangan: munculkan tab ASIK sebentar, lalu kembalikan ke tab clenic
      case "fokusAsik": {
        if (sender && sender.tab) {
          await chrome.tabs.update(sender.tab.id, { active: true });
          if (sender.tab.windowId !== undefined) await chrome.windows.update(sender.tab.windowId, { focused: true }).catch(() => {});
        }
        return { ok: true };
      }
      case "kembaliKeClenic": {
        const { perintah } = await chrome.storage.session.get("perintah");
        if (perintah && perintah.asalTabId) await chrome.tabs.update(perintah.asalTabId, { active: true }).catch(() => {});
        return { ok: true };
      }
      case "perintahGet": {
        const { perintah = null } = await chrome.storage.session.get("perintah");
        return { ok: true, data: perintah };
      }
      case "perintahSet": {
        const { perintah } = await chrome.storage.session.get("perintah");
        if (!perintah) return { ok: false, error: "tidak ada perintah" };
        Object.assign(perintah, msg.data || {}, { diubah: Date.now() });
        await chrome.storage.session.set({ perintah });
        return { ok: true, data: perintah };
      }
      case "statusKirim": {
        const { perintah = null, batch = null } = await chrome.storage.session.get(["perintah", "batch"]);
        return { ok: true, data: { perintah, batch } };
      }
      case "batalKirim": {
        const { perintah, batch } = await chrome.storage.session.get(["perintah", "batch"]);
        if (perintah && !["selesai", "gagal"].includes(perintah.tahap)) {
          perintah.tahap = "batal";
          perintah.pesan = "Dibatalkan dari clenic";
        }
        if (batch) {
          batch.aktif = false;
          batch.dibatalkan = true;
        }
        await chrome.storage.session.set({ perintah: perintah || null, batch: batch || null });
        return { ok: true, data: { perintah, batch } };
      }

      // ----- "Isi & Kirim semua" (status disimpan per sesi browser, dipakai lintas domain ASIK) -----
      case "batchGet": {
        const { batch = null } = await chrome.storage.session.get("batch");
        return { ok: true, data: batch };
      }
      case "batchMulai": {
        const d = msg.data || {};
        // antrian = indeks tombol "Input Data" yang diproses (null = semua)
        const antrian = Array.isArray(d.antrian) ? d.antrian : null;
        const batch = {
          aktif: true, nik: d.nik, nama: d.nama, total: antrian ? antrian.length : d.total,
          antrian, idx: 0, hasil: [], tidakCocok: d.tidakCocok || [], timpa: d.timpa || [], mulai: Date.now(),
        };
        await chrome.storage.session.set({ batch });
        return { ok: true, data: batch };
      }
      case "batchLapor": {
        // Hasil satu form; maju ke form berikutnya
        const { batch } = await chrome.storage.session.get("batch");
        if (!batch) return { ok: false, error: "tidak ada batch" };
        batch.hasil.push({ form: msg.data.form, status: msg.data.status, catatan: msg.data.catatan || "" });
        // Ingat pasangan "nama baris di Detail ASIK" -> "judul form" untuk pencocokan berikutnya
        if (batch.labelAktif && msg.data.form && !/^form ke-/.test(msg.data.form)) {
          const { petaForm = {} } = await chrome.storage.local.get("petaForm");
          petaForm[batch.labelAktif] = msg.data.form;
          await chrome.storage.local.set({ petaForm });
        }
        batch.labelAktif = null;
        batch.idx += 1;
        if (msg.data.stop) batch.aktif = false;
        await chrome.storage.session.set({ batch });
        return { ok: true, data: batch };
      }
      case "batchLabel": {
        const { batch } = await chrome.storage.session.get("batch");
        if (batch) {
          batch.labelAktif = msg.data.label || null;
          await chrome.storage.session.set({ batch });
        }
        return { ok: true };
      }
      case "petaGet": {
        const { petaForm = {} } = await chrome.storage.local.get("petaForm");
        return { ok: true, data: petaForm };
      }
      case "batchHenti": {
        const { batch } = await chrome.storage.session.get("batch");
        if (batch) {
          batch.aktif = false;
          batch.dibatalkan = !!(msg.data && msg.data.batal);
          await chrome.storage.session.set({ batch });
        }
        return { ok: true, data: batch || null };
      }
      case "status": {
        // Untuk menu CKG di clenic: apakah ekstensi sudah terhubung (tanpa membocorkan token)
        const cfg = await getConfig();
        const { tokenId = null, namaPerangkat = "" } = await chrome.storage.local.get(["tokenId", "namaPerangkat"]);
        return { ok: true, data: { terhubung: !!(cfg.baseUrl && cfg.token), baseUrl: cfg.baseUrl, tokenId, nama: namaPerangkat } };
      }
      case "pair": {
        // Dari tombol "Hubungkan ekstensi" di clenic: simpan URL API & token baru
        const d = msg.data || {};
        let base;
        try {
          base = new URL(d.baseUrl);
        } catch (e) {
          throw new Error("URL API tidak valid");
        }
        const lokal = (h) => h === "localhost" || h === "127.0.0.1";
        if (base.protocol !== "https:" && !lokal(base.hostname)) throw new Error("URL API harus https");
        // URL API harus satu domain induk dengan halaman clenic yang mengirim (cegah diarahkan ke server lain).
        // Pengecualian: clenic yang dijalankan di localhost (pengembangan).
        const asal = new URL(d.asal).hostname;
        const induk = (h) => h.split(".").slice(-2).join(".");
        if (!lokal(asal) && induk(asal) !== induk(base.hostname)) {
          throw new Error(`URL API (${base.hostname}) tidak satu domain dengan clenic (${asal})`);
        }
        if (!/^[a-f0-9]{64}$/.test(d.token || "")) throw new Error("Token tidak valid");
        await chrome.storage.local.set({
          baseUrl: d.baseUrl.replace(/\/+$/, ""),
          token: d.token,
          tokenId: d.tokenId || null,
          namaPerangkat: d.nama || "",
          autoHarvest: true,
        });
        return { ok: true, data: { terhubung: true, baseUrl: d.baseUrl, tokenId: d.tokenId || null } };
      }
      case "api":
        return { ok: true, data: await callApi(msg.data) };
      default:
        return { ok: false, error: "unknown message" };
    }
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, error: String(e.message || e) }));
  return true; // respons async
});
