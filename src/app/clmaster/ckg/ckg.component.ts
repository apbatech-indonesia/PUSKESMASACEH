import { Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges } from "@angular/core";
import { ToastrService } from "ngx-toastr";
import { Model, Question, surveyLocalization } from "survey-core";
import "survey-core/i18n/indonesian";

// Pesan validasi berbahasa Indonesia (yang belum ada di paket bahasa SurveyJS)
const id = surveyLocalization.locales["id"] || {};
id.numericMinMax = "Nilai harus antara {1} dan {2}.";
id.numericMin = "Nilai minimal {1}.";
id.numericMax = "Nilai maksimal {1}.";
id.minError = id.minError || "Nilai tidak boleh kurang dari {0}.";
id.maxError = id.maxError || "Nilai tidak boleh lebih dari {0}.";
import {
  CkgEkstensiInfo,
  CkgEkstensiStatus,
  CkgForm,
  CkgJawaban,
  CkgPasienRow,
  CkgPerangkat,
  CkgService,
} from "./ckg.service";
import { bandingVersi } from "./ckg-ekstensi.component";

type Nilai = string | string[] | null;

interface KelompokTampil {
  judul: string;
  forms: CkgForm[];
}

/**
 * Menu CKG. Form dibangun dari definisi SurveyJS yang sama dengan ASIK,
 * jadi pertanyaan kondisional (visibleIf) dan validasi angka berlaku persis seperti di ASIK.
 * Tampilan memakai komponen Bootstrap aplikasi; SurveyJS hanya dipakai sebagai mesin form.
 */
@Component({
  selector: "app-ckg",
  templateUrl: "./ckg.component.html",
  styleUrls: ["./ckg.component.css"],
})
export class CkgComponent implements OnInit, OnChanges, OnDestroy {
  // ----- Mode sisip (mis. tab "CKG (ASIK)" di CPPT): satu pasien, tanpa daftar & pencarian -----
  @Input() embed = false;
  @Input() norm = "";
  @Input() nik = "";
  @Input() tanggalPeriksa = "";
  pesanEmbed = "";

  tanggal = this.hariIni();
  cari = "";
  pasienList: CkgPasienRow[] = [];
  loadingPasien = false;

  forms: CkgForm[] = [];
  loadingForm = false;
  filterForm = "";
  sesuaiJk = true;
  /** Form yang sedang dibuka di panel kanan */
  formAktif: CkgForm | null = null;
  /** Saringan daftar form: semua | belum (ada yang kosong) | terisi (lengkap) */
  filterStatus: "semua" | "belum" | "terisi" = "semua";

  pasien: CkgPasienRow | null = null;
  detail: CkgJawaban | null = null;
  loadingDetail = false;
  menyimpan: { [key: string]: boolean } = {};

  /** Model SurveyJS per form untuk pasien yang sedang dipilih */
  private models: { [key: string]: Model } = {};
  /** Nilai awal per kode PPM (untuk menentukan apa yang berubah) */
  private awal: { [ppm: string]: Nilai } = {};

  constructor(private ckg: CkgService, private toastr: ToastrService) {}

  ngOnInit(): void {
    this.muatForm();
    this.cekEkstensi();
    if (this.embed) this.muatPasienEmbed();
    else this.muatPasien();
  }

  ngOnChanges(c: SimpleChanges): void {
    if (this.embed && !c.embed?.firstChange && (c.norm || c.nik || c.tanggalPeriksa)) this.muatPasienEmbed();
  }

  /** Mode sisip: cari pasien dari NIK/No RM halaman CPPT, lalu langsung pilih */
  muatPasienEmbed(): void {
    // Tanggal kunjungan dari CPPT: "2026-11-27", "2026-11-27 08:00:00", "27-11-2026", atau "27/11/2026"
    const t = String(this.tanggalPeriksa || "").trim();
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) this.tanggal = `${m[1]}-${m[2]}-${m[3]}`;
    else if ((m = t.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/))) this.tanggal = `${m[3]}-${m[2]}-${m[1]}`;
    const nikAngka = String(this.nik || "").replace(/\D/g, "");
    const kunci = nikAngka.length === 16 ? nikAngka : String(this.norm || "").trim();
    if (kunci.length < 3) {
      this.pesanEmbed = "Data pasien belum termuat.";
      return;
    }
    this.pesanEmbed = "Memuat data CKG pasien…";
    this.ckg.kunjungan(this.tanggal, kunci).subscribe({
      next: (r) => {
        const semua = r.data || [];
        const p = semua.find((x) => x.norm === this.norm) || semua.find((x) => nikAngka && x.nik === nikAngka) || null;
        if (!p) {
          this.pesanEmbed = "Pasien tidak ditemukan di data CKG (periksa NIK di data pasien).";
          return;
        }
        if (!p.nik_valid) {
          this.pesanEmbed = `NIK pasien belum 16 angka ("${p.nik}"). Lengkapi dulu di data pasien.`;
          return;
        }
        this.pesanEmbed = "";
        this.pasienList = [p];
        this.pilihPasien(p);
      },
      error: (e) => {
        this.pesanEmbed = "Gagal memuat data CKG.";
        this.gagal("Gagal memuat pasien", e);
      },
    });
  }

  // ---------- data ----------
  muatForm(): void {
    this.loadingForm = true;
    this.ckg.forms().subscribe({
      next: (r) => {
        this.forms = r.data || [];
        this.models = {};
        this.susunForm();
        this.loadingForm = false;
      },
      error: (e) => {
        this.loadingForm = false;
        this.gagal("Gagal memuat form CKG", e);
      },
    });
  }

  muatPasien(): void {
    this.loadingPasien = true;
    this.ckg.kunjungan(this.tanggal, this.cari.trim()).subscribe({
      next: (r) => {
        this.pasienList = r.data || [];
        this.loadingPasien = false;
      },
      error: (e) => {
        this.loadingPasien = false;
        this.gagal("Gagal memuat daftar pasien", e);
      },
    });
  }

  pilihPasien(p: CkgPasienRow): void {
    if (!p.nik_valid) {
      this.toastr.warning("NIK pasien belum 16 digit. Lengkapi dulu di data pasien.");
      return;
    }
    const ganti = !this.pasien || this.pasien.nik !== p.nik || this.pasien.norm !== p.norm;
    this.pasien = p;
    if (ganti) {
      // Pasien baru: kosongkan tampilan pasien sebelumnya & jangan buka form apa pun
      this.detail = null;
      this.models = {};
      this.formAktif = null;
      this.tiketInput = "";
      this.ubahTiket = false;
      // Daftar form & panel isi kembali ke posisi paling atas
      setTimeout(() =>
        document.querySelectorAll(".ckg-kolom-form .ckg-scroll, .ckg-kolom-isi .ckg-scroll").forEach((el) => (el.scrollTop = 0))
      );
    }
    this.muatDetail();
  }

  muatDetail(): void {
    if (!this.pasien) return;
    this.loadingDetail = true;
    this.ckg.pasien(this.pasien.nik, this.tanggal).subscribe({
      next: (r) => {
        this.detail = r;
        this.awal = {};
        Object.keys(r.jawaban || {}).forEach((k) => {
          const v = r.jawaban[k];
          this.awal[k] = Array.isArray(v) ? [...v] : v;
        });
        this.models = {}; // dibuat ulang saat form dibuka
        this.susunForm();
        this.loadingDetail = false;
      },
      error: (e) => {
        this.loadingDetail = false;
        this.detail = null;
        this.gagal("Gagal memuat data CKG pasien", e);
      },
    });
  }

  gantiTanggal(): void {
    if (this.embed) {
      this.pasien = null;
      this.muatPasienEmbed();
      return;
    }
    this.muatPasien();
    if (this.pasien) this.muatDetail();
  }

  // ---------- model SurveyJS ----------
  key(f: CkgForm): string {
    return f.kode || f.form;
  }

  model(f: CkgForm): Model {
    const k = this.key(f);
    if (!this.models[k]) {
      const m = new Model(f.definisi);
      m.locale = "id";
      m.checkErrorsMode = "onValueChanged";
      const data: any = {};
      m.getAllQuestions(false).forEach((q) => {
        const v = this.awal[q.name];
        if (this.ada(v)) data[q.name] = this.keModel(q, v);
      });
      m.data = data;
      this.models[k] = m;
    }
    return this.models[k];
  }

  pertanyaan(f: CkgForm): Question[] {
    return this.model(f).getAllQuestions(true);
  }

  tipe(q: Question): string {
    const t = q.getType();
    if (t === "text") return (q as any).inputType === "number" ? "number" : "text";
    return t; // radiogroup | checkbox | dropdown | comment | boolean | ...
  }

  pilihan(q: Question): any[] {
    return (q as any).visibleChoices || []; // objek ItemValue milik SurveyJS (stabil)
  }

  setNilai(q: Question, v: any): void {
    if (this.tipe(q) === "number") {
      q.value = v === "" || v === null || v === undefined ? undefined : Number(v);
    } else {
      q.value = v === "" || v === null ? undefined : v;
    }
  }

  isChecked(q: Question, val: any): boolean {
    return Array.isArray(q.value) && q.value.includes(val);
  }

  toggleCheckbox(q: Question, val: any, checked: boolean): void {
    const arr = Array.isArray(q.value) ? [...q.value] : [];
    const i = arr.indexOf(val);
    if (checked && i < 0) arr.push(val);
    if (!checked && i >= 0) arr.splice(i, 1);
    q.value = arr.length ? arr : undefined;
  }

  kosongkan(q: Question): void {
    q.value = undefined;
  }

  galat(q: Question): string[] {
    return (q.errors || []).map((e: any) => e.getText());
  }

  // ---------- tampilan ----------
  // Disusun sekali (bukan getter) supaya *ngFor tidak membangun ulang input di setiap siklus render.
  mandiriTampil: CkgForm[] = [];
  nakesTampil: KelompokTampil[] = [];

  susunForm(): void {
    const q = this.filterForm.trim().toLowerCase();
    const jk = this.jk(this.detail?.pasien?.jeniskelamin || this.pasien?.jeniskelamin);
    const tampil = this.forms.filter((f) => {
      const teks = (f.form + " " + f.kelompok).toLowerCase();
      if (q && !teks.includes(q)) return false;
      if (this.sesuaiJk && jk === "L" && /wanita|perempuan|ibu hamil|nifas/.test(teks)) return false;
      if (this.sesuaiJk && jk === "P" && /laki-laki|\bpria\b/.test(teks)) return false;
      return this.lolosStatus(f);
    });
    this.mandiriTampil = tampil.filter((f) => f.jenis === "mandiri");
    const map = new Map<string, CkgForm[]>();
    tampil
      .filter((f) => f.jenis !== "mandiri")
      .forEach((f) => {
        const k = f.kelompok || "Lainnya";
        if (!map.has(k)) map.set(k, []);
        map.get(k)!.push(f);
      });
    this.nakesTampil = Array.from(map.entries()).map(([judul, forms]) => ({ judul, forms }));
    // Form yang sedang dibuka tetap terbuka selama masih tampil (mis. setelah Simpan);
    // tidak ada form yang dibuka otomatis.
    if (this.formAktif) {
      const k = this.key(this.formAktif);
      this.formAktif = this.urutanForm.find((f) => this.key(f) === k) || null;
    }
  }

  /** Lolos saringan status (dipakai saat menyusun daftar) */
  private lolosStatus(f: CkgForm): boolean {
    if (this.filterStatus === "semua" || !this.detail) return true;
    const s = this.status(f);
    const lengkap = s.total > 0 && s.isi === s.total;
    return this.filterStatus === "terisi" ? lengkap : !lengkap;
  }

  setFilterStatus(v: "semua" | "belum" | "terisi"): void {
    this.filterStatus = v;
    this.susunForm();
  }

  /** Semua form yang tampil, urut seperti di layar */
  get urutanForm(): CkgForm[] {
    return [...this.mandiriTampil, ...this.nakesTampil.reduce((a, k) => a.concat(k.forms), [] as CkgForm[])];
  }

  pilihForm(f: CkgForm): void {
    this.formAktif = f;
  }

  /** Warna badge isian: hijau lengkap, kuning sebagian, abu kosong */
  warnaStatus(f: CkgForm): string {
    const s = this.status(f);
    if (s.total && s.isi === s.total) return "bg-success";
    return s.isi ? "bg-warning text-dark" : "bg-light text-muted";
  }

  private formBerikutnya(f: CkgForm): CkgForm | null {
    const semua = this.urutanForm;
    const i = semua.findIndex((x) => this.key(x) === this.key(f));
    return i >= 0 && i + 1 < semua.length ? semua[i + 1] : null;
  }

  trackForm = (_: number, f: CkgForm) => this.key(f);
  trackKelompok = (_: number, k: KelompokTampil) => k.judul;
  trackQ = (_: number, q: Question) => q.name;
  trackPilihan = (_: number, c: any) => c.value;
  trackPasien = (_: number, p: CkgPasienRow) => p.norm + "|" + p.nik;

  jk(v: string | undefined): "L" | "P" | "" {
    const s = (v || "").trim().toUpperCase();
    if (s.startsWith("PR")) return "L"; // "Pria"
    if (s.startsWith("L")) return "L";
    if (s.startsWith("P") || s.startsWith("W")) return "P";
    return "";
  }

  umur(tgllahir: string): string {
    if (!tgllahir) return "-";
    const lahir = new Date(tgllahir);
    const acuan = new Date(this.tanggal);
    if (isNaN(lahir.getTime())) return "-";
    let th = acuan.getFullYear() - lahir.getFullYear();
    const m = acuan.getMonth() - lahir.getMonth();
    if (m < 0 || (m === 0 && acuan.getDate() < lahir.getDate())) th--;
    return th + " th";
  }

  /** "terisi/total" pertanyaan yang sedang tampil */
  status(f: CkgForm): { isi: number; total: number } {
    if (!this.detail) return { isi: 0, total: 0 };
    const qs = this.pertanyaan(f);
    return { isi: qs.filter((q) => this.ada(q.value)).length, total: qs.length };
  }

  asalLabel(code: string): string {
    const a = this.detail?.asal?.[code];
    if (!a) return "";
    if (a === "ckg_hasil") return "Input CKG";
    if (a.startsWith("cppt.")) return "CPPT";
    if (a.startsWith("pasien.")) return "Data pasien";
    return a;
  }

  berubah(f: CkgForm): boolean {
    return Object.keys(this.perubahan(f)).length > 0;
  }

  // ---------- ekstensi CKG Bridge ----------
  ekstensi: CkgEkstensiStatus = { terdeteksi: false };
  menghubungkan = false;
  perangkat: CkgPerangkat[] = [];
  tampilPerangkat = false;

  /** Kirim perintah ke ekstensi lewat window.postMessage (dijawab clenic-bridge.js). */
  private keEkstensi(cmd: string, data: any = {}, timeoutMs = 1500): Promise<any> {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const onMsg = (ev: MessageEvent) => {
        const m = ev.data;
        if (ev.source !== window || !m || m.src !== "ckg-bridge-ext" || m.id !== id) return;
        window.removeEventListener("message", onMsg);
        clearTimeout(t);
        resolve(m);
      };
      const t = setTimeout(() => {
        window.removeEventListener("message", onMsg);
        resolve(null);
      }, timeoutMs);
      window.addEventListener("message", onMsg);
      window.postMessage({ src: "clenic-ckg", id, cmd, ...data }, location.origin);
    });
  }

  /** Versi ekstensi terbaru yang bisa diunduh dari halaman Ekstensi CKG */
  infoEks: CkgEkstensiInfo | null = null;

  get ekstensiPerluUpdate(): boolean {
    return !!this.infoEks && !!this.ekstensi.versi && bandingVersi(this.ekstensi.versi, this.infoEks.versi) < 0;
  }

  private muatInfoEkstensi(): void {
    if (this.infoEks) return;
    this.ckg.infoEkstensi().subscribe({ next: (i) => (this.infoEks = i), error: () => {} });
  }

  async cekEkstensi(): Promise<void> {
    this.cekKirimBerjalan();
    this.muatInfoEkstensi();
    const r = await this.keEkstensi("ping");
    this.ekstensi = r
      ? { terdeteksi: true, versi: r.versi, terhubung: !!r.terhubung, baseUrl: r.baseUrl, tokenId: r.tokenId, nama: r.nama }
      : { terdeteksi: false };
  }

  private async cekKirimBerjalan(): Promise<void> {
    if (this.pollKirim) return;
    const r = await this.keEkstensi("statusKirim");
    const t = r && r.ok && r.perintah && r.perintah.tahap;
    if (t && !["selesai", "gagal", "batal"].includes(t)) {
      this.kirim = { nik: r.perintah.nik, nama: r.perintah.nama, tahap: t, pesan: r.perintah.pesan, berjalan: true, hasil: [] };
      this.mulaiPantauKirim();
    }
  }

  get ekstensiCocok(): boolean {
    return !!this.ekstensi.terhubung && this.ekstensi.baseUrl === this.ckg.baseUrl;
  }

  /** Buat token untuk user yang login lalu serahkan langsung ke ekstensi di browser ini. */
  async hubungkanEkstensi(): Promise<void> {
    await this.cekEkstensi();
    if (!this.ekstensi.terdeteksi) {
      this.toastr.warning("Pasang ekstensi CKG Bridge di Chrome ini dulu, lalu muat ulang halaman.", "Ekstensi tidak terdeteksi");
      return;
    }
    const user = JSON.parse(localStorage.getItem("userDatacl") || "{}").userData || {};
    const nama = `${user.nama || user.kduser || "User"} · ${this.namaBrowser()}`.slice(0, 100);
    this.menghubungkan = true;
    this.ckg.buatToken(nama, this.ekstensi.tokenId).subscribe({
      next: async (r) => {
        const hasil = await this.keEkstensi(
          "pair",
          { baseUrl: this.ckg.baseUrl, token: r.token, tokenId: r.id, nama: r.nama },
          3000
        );
        this.menghubungkan = false;
        if (hasil && hasil.ok) {
          this.toastr.success(`Ekstensi terhubung sebagai "${r.nama}"`, "Berhasil");
        } else {
          // Token tidak tersimpan di ekstensi: matikan lagi supaya tidak ada token yatim
          this.ckg.putusToken(r.id).subscribe();
          this.toastr.error((hasil && hasil.error) || "Ekstensi tidak menjawab", "Gagal menghubungkan");
        }
        this.cekEkstensi();
        if (this.tampilPerangkat) this.muatPerangkat();
      },
      error: (e) => {
        this.menghubungkan = false;
        this.gagal("Gagal membuat token", e);
      },
    });
  }

  muatPerangkat(): void {
    this.ckg.daftarToken().subscribe({
      next: (r) => (this.perangkat = r.data || []),
      error: (e) => this.gagal("Gagal memuat perangkat", e),
    });
  }

  togglePerangkat(): void {
    this.tampilPerangkat = !this.tampilPerangkat;
    if (this.tampilPerangkat) this.muatPerangkat();
  }

  putusPerangkat(p: CkgPerangkat): void {
    if (!confirm(`Putuskan "${p.nama}"? Ekstensi di perangkat itu tidak bisa mengambil data lagi.`)) return;
    this.ckg.putusToken(p.id).subscribe({
      next: () => {
        this.toastr.success("Perangkat diputuskan");
        this.muatPerangkat();
        this.cekEkstensi();
      },
      error: (e) => this.gagal("Gagal memutuskan", e),
    });
  }

  private namaBrowser(): string {
    const ua = navigator.userAgent;
    const os = /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android" : /Linux/.test(ua) ? "Linux" : "PC";
    const d = new Date();
    return `${os} ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
  }

  // ---------- "Kirim ke ASIK" (ekstensi mengendalikan tab ASIK yang sudah login) ----------
  kirim: {
    nik?: string;
    nama?: string;
    tahap?: string; // cari | buka_detail | proses | selesai | gagal | batal
    pesan?: string;
    idx?: number;
    total?: number;
    hasil?: { form: string; status: string; catatan?: string }[];
    berjalan?: boolean;
  } = {};
  private pollKirim: any = null;
  /** Cara mencari pasien di halaman Pelayanan ASIK (disimpan per browser) */
  modeCari: "nik" | "tiket" = this.bacaModeCari();

  private bacaModeCari(): "nik" | "tiket" {
    try {
      return localStorage.getItem("ckgModeCari") === "tiket" ? "tiket" : "nik";
    } catch (e) {
      return "nik";
    }
  }

  simpanModeCari(): void {
    try {
      localStorage.setItem("ckgModeCari", this.modeCari);
    } catch (e) {}
  }

  ngOnDestroy(): void {
    clearInterval(this.pollKirim);
    this.hentiTungguDaftar();
  }

  get kirimUntukPasienIni(): boolean {
    return !!this.pasien && this.kirim.nik === this.pasien.nik;
  }

  /** Kirim SATU form (yang sedang dibuka) ke ASIK, tidak massal */
  async kirimFormIni(f: CkgForm): Promise<void> {
    if (!this.pasien || !this.detail) return;
    if (this.berubah(f)) {
      this.toastr.warning("Simpan dulu perubahan form ini, baru kirim ke ASIK.");
      return;
    }
    if (!this.status(f).isi) {
      this.toastr.info("Form ini belum ada isinya di clenic.");
      return;
    }
    const st = this.asikStatus(f);
    let timpa: string[] = [];
    if (["terkirim", "sama", "beda", "timpa"].includes(st)) {
      // Sudah ada di ASIK: kirim ulang berarti menimpa isi ASIK
      if (!confirm(`"${f.form}" sudah ada isinya di ASIK.\n\nTimpa isi ASIK dengan data clenic?`)) return;
      timpa = [f.form];
    }
    return this.kirimKeAsik({ forms: [f.form], timpa, satuForm: f.form });
  }

  async kirimKeAsik(opsi?: { forms: string[]; timpa: string[]; satuForm?: string }): Promise<void> {
    if (!this.pasien || !this.detail) return;
    if (!this.ekstensiCocok) {
      this.toastr.warning('Hubungkan ekstensi CKG Bridge dulu (tombol "Hubungkan ekstensi").');
      return;
    }
    // ASIK hanya menerima NIK berupa angka 16 digit
    const nik = String(this.pasien.nik || "").replace(/\D/g, "");
    if (nik.length !== 16) {
      this.toastr.error(`NIK pasien harus 16 angka (sekarang: "${this.pasien.nik}"). Perbaiki di data pasien.`);
      return;
    }
    const tiket = this.terdaftar ? this.asik?.tiket : "";
    if (this.modeCari === "tiket" && !tiket) {
      this.toastr.warning("Pasien ini belum punya tiket ASIK. Isi tiketnya, atau ganti cara cari ke NIK.");
      return;
    }
    // Hanya form yang ada isinya di clenic dan belum terkirim ke ASIK
    // Hanya form berisi data di clenic yang belum terkirim/sama/beda — kecuali yang dipilih "Timpa"
    const st = (f: CkgForm) => this.detail?.asik_form?.[f.form]?.status || "";
    const forms = opsi
      ? opsi.forms
      : this.forms.filter((f) => this.status(f).isi > 0 && !["terkirim", "sama", "beda"].includes(st(f))).map((f) => f.form);
    const timpa = opsi ? opsi.timpa : this.forms.filter((f) => st(f) === "timpa").map((f) => f.form);
    if (!forms.length) {
      this.toastr.info("Tidak ada form berisi data yang belum terkirim ke ASIK.");
      return;
    }
    const ok = opsi?.satuForm
      ? confirm(
          `Kirim form "${opsi.satuForm}" milik ${this.pasien.nama} ke ASIK?\n\n` +
            "Ekstensi memakai tab ASIK yang sudah login: mencari pasien, membuka Detail Pemeriksaan, " +
            "lalu mengisi & mengirim form ini saja. Jangan pakai tab ASIK sampai selesai."
        )
      : confirm(
      `Kirim data CKG ${this.pasien.nama} ke ASIK?\n\n` +
        "Ekstensi akan memakai tab ASIK yang sudah login: mencari pasien" +
        (this.modeCari === "tiket" ? ` (Nomor Tiket ${tiket})` : ` (NIK ${this.pasien.nik})`) +
        `, membuka Detail Pemeriksaan, lalu mengisi & mengirim ${forms.length} form yang ada isinya di clenic.\n\n` +
        "• Form yang sudah diisi di ASIK dilewati\n" +
        "• Form tanpa data / belum lengkap dilewati\n" +
        "• Berhenti kalau nama pasien berbeda\n" +
        "• Jangan pakai tab ASIK sampai selesai"
    );
    if (!ok) return;
    const r = await this.keEkstensi(
      "kirimAsik",
      { nik, nama: this.pasien.nama, tiket, tanggal: this.tanggal, forms, timpa, modeCari: this.modeCari },
      5000
    );
    if (!r || !r.ok) {
      this.toastr.error((r && r.error) || "Ekstensi tidak menjawab", "Tidak bisa kirim ke ASIK");
      return;
    }
    this.kirim = { nik: this.pasien.nik, nama: this.pasien.nama, tahap: "cari", pesan: "Membuka halaman Pelayanan ASIK…", berjalan: true, hasil: [] };
    this.mulaiPantauKirim();
  }

  private mulaiPantauKirim(): void {
    clearInterval(this.pollKirim);
    this.pollKirim = setInterval(() => this.pantauKirim(), 2000);
  }

  private async pantauKirim(): Promise<void> {
    const r = await this.keEkstensi("statusKirim");
    if (!r || !r.ok) return;
    const pr = r.perintah || {};
    const b = r.batch || null;
    let tahap = pr.tahap;
    let pesan = pr.pesan;
    // Batch berhenti di halaman form (mis. nama berbeda) tanpa kembali ke detail
    if (tahap === "proses" && b && !b.aktif) {
      tahap = b.dibatalkan ? "batal" : "selesai";
      pesan = b.dibatalkan ? "Dihentikan." : "Selesai.";
    }
    const selesai = ["selesai", "gagal", "batal"].includes(tahap);
    this.kirim = {
      nik: pr.nik,
      nama: pr.nama,
      tahap,
      pesan,
      idx: b ? Math.min(b.idx, b.total) : 0,
      total: b ? b.total : 0,
      hasil: b ? b.hasil : [],
      berjalan: !selesai,
    };
    if (selesai) {
      clearInterval(this.pollKirim);
      this.pollKirim = null;
      if (tahap === "selesai") this.toastr.success(this.ringkasKirim(), "Kirim ke ASIK selesai");
      else if (tahap === "gagal") this.toastr.error(pesan || "Gagal", "Kirim ke ASIK");
      if (this.pasien && this.pasien.nik === pr.nik) this.muatDetail();
      this.muatPasien();
    }
  }

  async batalKirim(): Promise<void> {
    await this.keEkstensi("batalKirim");
    this.pantauKirim();
  }

  tutupKirim(): void {
    this.kirim = {};
  }

  ringkasKirim(): string {
    const h = this.kirim.hasil || [];
    const n = (s: string) => h.filter((x) => x.status === s).length;
    return `${n("terkirim")} terkirim · ${n("sama")} sama · ${n("beda")} beda · ${n("dilewati")} dilewati · ${n("gagal")} gagal`;
  }

  // ---------- perbedaan clenic vs ASIK ----------
  asikStatus(f: CkgForm): string {
    return this.detail?.asik_form?.[f.form]?.status || "";
  }

  asikBadge(f: CkgForm): { teks: string; kelas: string; ikon: string } | null {
    const m: any = {
      terkirim: { teks: "✓ ASIK", kelas: "bg-success", ikon: "✓" },
      sama: { teks: "✓ sama dengan ASIK", kelas: "bg-success", ikon: "✓" },
      beda: { teks: "⚠ beda dengan ASIK", kelas: "bg-warning text-dark", ikon: "⚠" },
      timpa: { teks: "↻ akan menimpa ASIK", kelas: "bg-info text-dark", ikon: "↻" },
      gagal: { teks: "ASIK gagal", kelas: "bg-danger", ikon: "✕" },
      isi: { teks: "diisi di ASIK", kelas: "bg-info text-dark", ikon: "" },
    };
    return m[this.asikStatus(f)] || null;
  }

  aksiAsik(f: CkgForm, aksi: "timpa" | "batal_timpa" | "sama", pesan: string): void {
    if (!this.pasien) return;
    this.ckg.asikAksi(this.pasien.nik, this.tanggal, f.form, aksi).subscribe({
      next: () => {
        this.toastr.success(pesan);
        this.muatDetail();
      },
      error: (e) => this.gagal("Gagal menyimpan pilihan", e),
    });
  }

  /** Salin isi ASIK ke clenic untuk form ini, lalu tandai sama */
  pakaiDataAsik(f: CkgForm): void {
    const d = this.detail?.asik_form?.[f.form]?.detail;
    if (!this.pasien || !d) return;
    const kode = new Set(this.model(f).getAllQuestions(false).map((q) => q.name));
    const jawaban: { [ppm: string]: any } = {};
    Object.keys(d.asik || {}).forEach((k) => {
      if (kode.has(k)) jawaban[k] = Array.isArray(d.asik[k]) ? d.asik[k].map(String) : String(d.asik[k]);
    });
    // Nilai yang ada di clenic tapi kosong di ASIK ikut dikosongkan
    (d.beda || []).forEach((b) => {
      if (!(b.ppm in jawaban)) jawaban[b.ppm] = null;
    });
    if (!confirm(`Ganti isian clenic untuk "${f.form}" dengan data dari ASIK?`)) return;
    this.ckg.simpan(this.pasien.nik, this.tanggal, jawaban).subscribe({
      next: (r) => {
        const ditolak = Object.keys(r.ditolak || {});
        if (ditolak.length) this.toastr.warning(ditolak.join(", "), "Sebagian tidak tersalin");
        this.aksiAsik(f, "sama", "Data ASIK disalin ke clenic");
      },
      error: (e) => this.gagal("Gagal menyalin data ASIK", e),
    });
  }

  // ---------- pendaftaran ASIK ----------
  // Pendaftaran dilakukan di ASIK; di sini cukup mencatat nomor tiketnya.
  // (Ekstensi juga mengirim tiket otomatis saat nakes membuka Detail Pemeriksaan pasien di ASIK.)
  tiketInput = "";
  ubahTiket = false;
  menyimpanTiket = false;

  get asik() {
    return this.pasien?.asik || null;
  }

  get terdaftar(): boolean {
    return this.asik?.status === "terdaftar" && !!this.asik?.tiket;
  }

  simpanTiket(): void {
    if (!this.pasien) return;
    const tiket = this.tiketInput.trim().toUpperCase();
    if (!/^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(tiket)) {
      this.toastr.warning("Format nomor tiket: XXX-XXX (mis. 3QV-NGP)");
      return;
    }
    this.menyimpanTiket = true;
    this.ckg.simpanTiket(this.pasien.nik, this.tanggal, tiket).subscribe({
      next: (r: any) => {
        // Pastikan server benar-benar mencatat tiketnya (backend lama menjawab "ok" tanpa menyimpan tiket)
        if (!r || r.status !== "terdaftar" || r.tiket !== tiket) {
          this.menyimpanTiket = false;
          this.toastr.error(
            "Server belum mencatat tiket. Pastikan file backend ckg/app_daftar.php & ckg/_lib.php di server sudah versi terbaru.",
            "Tiket tidak tersimpan"
          );
          return;
        }
        this.menyimpanTiket = false;
        this.tiketInput = "";
        this.ubahTiket = false;
        this.toastr.success(`Tiket ${tiket} tersimpan`);
        this.muatPasien();
        this.segarkanPasienTerpilih();
      },
      error: (e) => {
        this.menyimpanTiket = false;
        this.gagal("Gagal menyimpan tiket", e);
      },
    });
  }

  // ---------- Daftar di ASIK (ekstensi mengisi langkah 1 form Daftar Baru, nakes yang klik Selanjutnya & Daftar) ----------
  mendaftar = false;
  private tungguDaftar: any = null;
  private onKembali = () => {
    if (document.visibilityState === "visible") this.segarkanPasienTerpilih();
  };

  async daftarDiAsik(): Promise<void> {
    if (!this.pasien || this.mendaftar) return;
    if (!this.ekstensi.terhubung) {
      this.toastr.warning("Hubungkan ekstensi CKG Bridge dulu (tombol Hubungkan di atas).");
      return;
    }
    const nik = String(this.pasien.nik || "").replace(/\D/g, "");
    if (nik.length !== 16) {
      this.toastr.error(`NIK pasien harus 16 angka (sekarang: "${this.pasien.nik}"). Perbaiki di data pasien.`);
      return;
    }
    this.mendaftar = true;
    this.ckg.antriAsik(nik, this.tanggal).subscribe({
      next: async (r) => {
        if (r.status === "terdaftar") {
          this.mendaftar = false;
          this.toastr.info(`Pasien sudah terdaftar di ASIK (tiket ${r.tiket || "-"}).`);
          this.segarkanPasienTerpilih();
          return;
        }
        const e = await this.keEkstensi("daftarAsik", { id_antri: r.id, nik }, 5000);
        this.mendaftar = false;
        if (!e || !e.ok) {
          this.toastr.error((e && e.error) || "Ekstensi tidak menjawab (perbarui ekstensi ke versi terbaru).", "Tidak bisa membuka ASIK");
          return;
        }
        this.toastr.info(
          "Form Daftar Baru di ASIK sudah diisi. Periksa nama (harus sesuai KTP), klik Selanjutnya, lalu Daftar. Tiket akan tercatat otomatis.",
          "Lanjutkan di tab ASIK",
          { timeOut: 10000 }
        );
        this.mulaiTungguDaftar();
      },
      error: (err) => {
        this.mendaftar = false;
        this.gagal("Gagal memasukkan antrian pendaftaran", err);
      },
    });
  }

  /** Setelah daftar di ASIK, cek tiket saat nakes kembali ke tab clenic (dan berkala selama 15 menit). */
  private mulaiTungguDaftar(): void {
    this.hentiTungguDaftar();
    const p = this.pasien;
    const mulai = Date.now();
    document.addEventListener("visibilitychange", this.onKembali);
    this.tungguDaftar = setInterval(() => {
      if (this.pasien !== p && this.pasien?.nik !== p?.nik) return this.hentiTungguDaftar();
      if (this.terdaftar) {
        this.toastr.success(`Terdaftar di ASIK, tiket ${this.asik?.tiket}`);
        this.muatPasien();
        return this.hentiTungguDaftar();
      }
      if (Date.now() - mulai > 15 * 60000) return this.hentiTungguDaftar();
      if (document.visibilityState === "visible") this.segarkanPasienTerpilih();
    }, 4000);
  }

  private hentiTungguDaftar(): void {
    clearInterval(this.tungguDaftar);
    this.tungguDaftar = null;
    document.removeEventListener("visibilitychange", this.onKembali);
  }

  hapusTiket(): void {
    const a = this.asik;
    if (!a || !confirm(`Hapus tiket ${a.tiket} dari clenic? (Data di ASIK tidak berubah)`)) return;
    this.ckg.tandaiAsik(a.id, "batal").subscribe({
      next: () => {
        this.toastr.success("Tiket dihapus dari clenic");
        this.muatPasien();
        this.segarkanPasienTerpilih();
      },
      error: (e) => this.gagal("Gagal menghapus tiket", e),
    });
  }

  /** Ambil ulang status ASIK pasien terpilih dari daftar kunjungan/pencarian. */
  private segarkanPasienTerpilih(): void {
    if (!this.pasien) return;
    const p = this.pasien;
    this.ckg.kunjungan(this.tanggal, p.nik).subscribe((r) => {
      const baru = (r.data || []).find((x) => x.nik === p.nik && x.norm === p.norm);
      if (baru && this.pasien === p) this.pasien = { ...p, asik: baru.asik };
    });
  }

  // ---------- simpan ----------
  simpanForm(f: CkgForm, lanjut = false): void {
    if (!this.pasien) return;
    const berikut = lanjut ? this.formBerikutnya(f) : null;
    const m = this.model(f);
    m.validate(true);
    const salah = m
      .getAllQuestions(true)
      .filter((q) => (q.errors || []).some((e: any) => e.getErrorType() !== "required"));
    if (salah.length) {
      this.toastr.error("Periksa isian yang ditandai merah", "Belum bisa disimpan");
      return;
    }
    const wajibKosong = m
      .getAllQuestions(true)
      .filter((q) => q.isRequired && !this.ada(q.value)).length;

    const kirim = this.perubahan(f);
    if (!Object.keys(kirim).length) {
      if (lanjut) {
        if (berikut) this.formAktif = berikut;
      } else {
        this.toastr.info("Tidak ada perubahan");
      }
      return;
    }
    const k = this.key(f);
    this.menyimpan[k] = true;
    this.ckg.simpan(this.pasien.nik, this.tanggal, kirim).subscribe({
      next: (r) => {
        this.menyimpan[k] = false;
        const ditolak = Object.keys(r.ditolak || {});
        if (ditolak.length) {
          this.toastr.warning(ditolak.map((c) => c + ": " + r.ditolak[c]).join("; "), "Sebagian tidak tersimpan");
        } else {
          this.toastr.success(
            wajibKosong ? `${wajibKosong} pertanyaan wajib masih kosong` : "Lengkap",
            `${f.form} tersimpan`
          );
        }
        if (berikut) this.formAktif = berikut;
        this.muatDetail();
        this.muatPasien();
      },
      error: (e) => {
        this.menyimpan[k] = false;
        this.gagal("Gagal menyimpan", e);
      },
    });
  }

  /** Kode PPM yang nilainya berbeda dari awal. Pertanyaan tersembunyi dianggap kosong. */
  private perubahan(f: CkgForm): { [ppm: string]: Nilai } {
    const k = this.key(f);
    const m = this.models[k];
    if (!m) return {};
    const out: { [ppm: string]: Nilai } = {};
    m.getAllQuestions(false).forEach((q) => {
      const sekarang = q.isVisible ? this.dariModel(q.value) : null;
      if (!this.sama(sekarang, this.awal[q.name])) out[q.name] = sekarang;
    });
    return out;
  }

  // ---------- util ----------
  private keModel(q: Question, v: Nilai): any {
    if (q.getType() === "text" && (q as any).inputType === "number" && typeof v === "string") {
      const n = Number(v);
      return isNaN(n) ? v : n;
    }
    return v;
  }

  private dariModel(v: any): Nilai {
    if (v === undefined || v === null || v === "") return null;
    if (Array.isArray(v)) return v.length ? v.map(String) : null;
    return String(v);
  }

  private ada(v: any): boolean {
    if (v === null || v === undefined) return false;
    if (Array.isArray(v)) return v.length > 0;
    return String(v).trim() !== "";
  }

  private sama(a: Nilai | undefined, b: Nilai | undefined): boolean {
    const n = (v: Nilai | undefined) =>
      !this.ada(v) ? "" : Array.isArray(v) ? [...v].sort().join("|") : String(v).trim();
    return n(a) === n(b);
  }

  private hariIni(): string {
    const d = new Date();
    const p = (x: number) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  private gagal(judul: string, e: any): void {
    this.toastr.error(e?.error?.error || e?.message || "Periksa koneksi", judul);
  }
}
