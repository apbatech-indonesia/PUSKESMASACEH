// Berjalan di halaman aplikasi clenic. Jembatan antara menu CKG dan ekstensi:
//   { src: "clenic-ckg", id, cmd: "ping" }                                   -> status ekstensi
//   { src: "clenic-ckg", id, cmd: "pair", baseUrl, token, tokenId, nama }   -> simpan koneksi
//   { src: "clenic-ckg", id, cmd: "kirimAsik", nik, nama, tiket, tanggal }  -> kendalikan tab ASIK
//   { src: "clenic-ckg", id, cmd: "daftarAsik", id_antri, nik }             -> buka & isi form Daftar Baru ASIK
//   { src: "clenic-ckg", id, cmd: "statusKirim" } / { cmd: "batalKirim" }   -> progres / batalkan
// Balasan: { src: "ckg-bridge-ext", id, ... }. Token tidak pernah dikirim balik ke halaman.

window.addEventListener("message", (ev) => {
  const m = ev.data;
  if (ev.source !== window || ev.origin !== location.origin || !m || m.src !== "clenic-ckg") return;
  const balas = (data) =>
    window.postMessage({ src: "ckg-bridge-ext", id: m.id, versi: chrome.runtime.getManifest().version, ...data }, location.origin);
  const teruskan = (type, data) =>
    chrome.runtime.sendMessage({ type, data }, (r) =>
      balas(r && r.ok ? { ok: true, ...(r.data || {}) } : { ok: false, error: (r && r.error) || "gagal" })
    );

  switch (m.cmd) {
    case "ping":
      chrome.runtime.sendMessage({ type: "status" }, (r) => balas(r && r.ok ? r.data : { terhubung: false }));
      return;
    case "pair":
      teruskan("pair", { baseUrl: m.baseUrl, token: m.token, tokenId: m.tokenId, nama: m.nama, asal: location.origin });
      return;
    case "kirimAsik":
      teruskan("kirimAsik", { nik: m.nik, nama: m.nama, tiket: m.tiket, tanggal: m.tanggal, forms: m.forms, modeCari: m.modeCari, timpa: m.timpa });
      return;
    case "daftarAsik":
      teruskan("daftarAsik", { id: m.id_antri, nik: m.nik });
      return;
    case "statusKirim":
      teruskan("statusKirim", {});
      return;
    case "batalKirim":
      teruskan("batalKirim", {});
      return;
  }
});
