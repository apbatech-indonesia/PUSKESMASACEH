// Berjalan di "MAIN world" halaman form.kemkes.go.id (bisa mengakses model SurveyJS milik halaman).
// Dipanggil oleh form-filler.js lewat window.postMessage:
//   { src: "ckg-bridge", id, cmd: "def" }          -> definisi form (JSON SurveyJS)
//   { src: "ckg-bridge", id, cmd: "fill", data }   -> isi nilai { PPM: nilai } ke model
// Tombol "Kirim" TIDAK pernah ditekan di sini.

(function () {
  function cariModel() {
    const start = document.querySelector("[data-name]");
    let el = start;
    for (let n = 0; n < 4 && el; n++) {
      const k = Object.keys(el).find((x) => x.startsWith("__reactFiber$"));
      let f = k ? el[k] : null;
      for (let d = 0; f && d < 80; d++) {
        const p = f.memoizedProps;
        if (p && p.model && typeof p.model.toJSON === "function") return p.model;
        f = f.return;
      }
      el = el.parentElement;
    }
    return null;
  }

  function keNilai(q, v) {
    if (q.getType() === "text" && q.inputType === "number" && typeof v === "string" && v.trim() !== "") {
      const n = Number(v);
      return isNaN(n) ? v : n;
    }
    if (q.getType() === "checkbox" && !Array.isArray(v)) return [v];
    return v;
  }

  window.addEventListener("message", (ev) => {
    const m = ev.data;
    if (ev.source !== window || !m || m.src !== "ckg-bridge") return;
    const balas = (data) => window.postMessage({ src: "ckg-bridge-main", id: m.id, ...data }, "*");
    const model = cariModel();
    if (!model) return balas({ ok: false, error: "Model form tidak ditemukan" });

    if (m.cmd === "def") {
      const j = model.toJSON();
      const page = (j.pages || [])[0] || {};
      return balas({ ok: true, kode: page.name || "", nama: page.title || "", definisi: { pages: j.pages || [] } });
    }

    if (m.cmd === "state") {
      // Jawaban yang SUDAH ada di ASIK sebelum diisi ekstensi (form yang pernah dikirim)
      const d = model.data || {};
      const terisiAwal = Object.keys(d).filter((k) => {
        const v = d[k];
        return v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length);
      });
      const page = (model.toJSON().pages || [])[0] || {};
      // Info per pertanyaan untuk membandingkan dengan clenic (judul, nilai ASIK, teks pilihan)
      const pertanyaan = model.getAllQuestions(false).map((q) => {
        const pilihan = {};
        (q.choices || []).forEach((c) => (pilihan[c.value] = c.text));
        return { name: q.name, title: q.title, nilai: q.value === undefined ? null : q.value, pilihan };
      });
      return balas({ ok: true, terisiAwal, judul: page.title || "", pertanyaan });
    }

    if (m.cmd === "validate") {
      // Validasi persis seperti ASIK (wajib isi, batas angka, aturan ekspresi)
      const valid = model.validate(true);
      const errors = model
        .getAllQuestions(true)
        .filter((q) => q.errors && q.errors.length)
        .map((q) => ({ name: q.name, title: q.title, teks: q.errors.map((e) => e.getText()).join("; ") }));
      return balas({ ok: true, valid, errors });
    }

    if (m.cmd === "fill") {
      const data = m.data || {};
      const terisi = [];
      const gagal = [];
      // Urut sesuai definisi: pertanyaan induk diisi dulu supaya pertanyaan kondisional ikut tampil
      model.getAllQuestions(false).forEach((q) => {
        if (!(q.name in data)) return;
        try {
          q.value = keNilai(q, data[q.name]);
          terisi.push(q.name);
        } catch (e) {
          gagal.push(q.name);
        }
      });
      const tidakAdaDiForm = Object.keys(data).filter((k) => !model.getQuestionByName(k));
      return balas({ ok: true, terisi, gagal, tidakAdaDiForm });
    }
  });
})();
