const $ = (id) => document.getElementById(id);

chrome.storage.local.get(["baseUrl", "token", "autoHarvest", "kirimSemua"]).then((c) => {
  $("baseUrl").value = c.baseUrl || "";
  $("token").value = c.token || "";
  $("autoHarvest").checked = c.autoHarvest !== false;
  $("kirimSemua").checked = c.kirimSemua !== false;
});

$("save").onclick = async () => {
  const baseUrl = $("baseUrl").value.trim();
  try {
    const origin = new URL(baseUrl).origin;
    // Minta izin akses ke domain API klinik (harus dari klik pengguna)
    const granted = await chrome.permissions.request({ origins: [origin + "/*"] });
    if (!granted) throw new Error("Izin akses ke " + origin + " ditolak.");
    await chrome.storage.local.set({
      baseUrl,
      token: $("token").value.trim(),
      autoHarvest: $("autoHarvest").checked,
      kirimSemua: $("kirimSemua").checked,
    });
    $("status").textContent = "Tersimpan.";
  } catch (e) {
    $("status").textContent = "Gagal: " + e.message;
  }
};
