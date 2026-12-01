import { Injectable } from "@angular/core";
import { HttpClient, HttpParams } from "@angular/common/http";
import { Observable } from "rxjs";
import { environment } from "src/environments/environment";

/** Form ASIK: definisi SurveyJS lengkap (pertanyaan, pilihan, visibleIf, validasi). */
export interface CkgForm {
  kode: string; // FRM000093
  form: string; // nama form
  jenis: "mandiri" | "nakes" | string;
  kelompok: string; // judul layanan di ASIK
  definisi: any;
}

export interface CkgPasienRow {
  norm: string;
  nama: string;
  nik: string;
  nik_valid: boolean;
  jeniskelamin: string;
  tgllahir: string;
  terisi: number;
  /** Status pendaftaran CKG di ASIK untuk tanggal ini (null = belum pernah diantrikan) */
  asik: CkgDaftarStatus | null;
}

export interface CkgPerangkat {
  id: number;
  nama: string;
  kduser: string | null;
  aktif: number | string;
  dibuat: string;
  terakhir_dipakai: string | null;
}

/** Status ekstensi CKG Bridge di browser ini (dari clenic-bridge.js). */
export interface CkgEkstensiInfo {
  versi: string;
  file: string;
  ukuran: number;
  tanggal: string;
}

export interface CkgEkstensiStatus {
  terdeteksi: boolean;
  versi?: string;
  terhubung?: boolean;
  baseUrl?: string;
  tokenId?: number | null;
  nama?: string;
}

export interface CkgDaftarStatus {
  id: number;
  status: "antri" | "diisi" | "terdaftar" | "gagal" | "batal" | string;
  tiket: string | null;
  catatan: string | null;
}

export interface CkgJawaban {
  pasien: { norm: string; nama: string; jeniskelamin: string; tgllahir: string };
  tanggal: string;
  jawaban: { [ppm: string]: string | string[] };
  asal: { [ppm: string]: string };
  cppt_tgl: { [kolom: string]: string };
  /** Status per nama form di ASIK (dicatat ekstensi): terkirim | gagal | isi */
  asik_form?: {
    [form: string]: {
      status: string; // isi | terkirim | gagal | sama | beda | timpa
      waktu: string;
      detail?: { beda: { ppm: string; judul: string; clenic: string; asik: string }[]; asik: { [ppm: string]: any } };
    };
  };
}

export interface CkgSimpanResult {
  ok: boolean;
  disimpan: number;
  dikosongkan: number;
  ditolak: { [ppm: string]: string };
}

/** Endpoint backend: clenic/ckg/app_*.php */
@Injectable({ providedIn: "root" })
export class CkgService {
  constructor(private http: HttpClient) {}

  private get base(): string {
    const url = localStorage.getItem("baseUrx") || environment.baseUrl || "";
    return url.endsWith("/") ? url : url + "/";
  }

  private get user(): { kdcabang: string; kduser: string } {
    const data = JSON.parse(localStorage.getItem("userDatacl") || "{}").userData || {};
    return { kdcabang: data.kdcabang || "", kduser: data.kduser || "" };
  }

  private params(extra: { [k: string]: string } = {}): HttpParams {
    return new HttpParams({ fromObject: { ...this.user, ...extra } });
  }

  kunjungan(tanggal: string, cari = ""): Observable<{ tanggal: string; data: CkgPasienRow[] }> {
    return this.http.get<any>(this.base + "ckg/app_kunjungan.php", {
      params: this.params({ tanggal, cari }),
    });
  }

  forms(): Observable<{ data: CkgForm[] }> {
    return this.http.get<any>(this.base + "ckg/app_form.php", { params: this.params() });
  }

  pasien(nik: string, tanggal: string): Observable<CkgJawaban> {
    return this.http.get<CkgJawaban>(this.base + "ckg/app_pasien.php", {
      params: this.params({ nik, tanggal }),
    });
  }

  /** URL backend tanpa garis miring di akhir, untuk disimpan di ekstensi (mis. https://x.clenicapp.com/clenic). */
  get baseUrl(): string {
    return this.base.replace(/\/+$/, "");
  }

  /** Buat token ekstensi untuk user yang login. ganti_id = token lama di browser ini (dinonaktifkan). */
  buatToken(perangkat: string, gantiId?: number | null): Observable<{ ok: boolean; id: number; token: string; nama: string }> {
    return this.http.post<any>(this.base + "ckg/app_token.php", { ...this.user, aksi: "buat", perangkat, ganti_id: gantiId || 0 });
  }

  daftarToken(): Observable<{ data: CkgPerangkat[] }> {
    return this.http.get<any>(this.base + "ckg/app_token.php", { params: this.params() });
  }

  putusToken(id: number): Observable<{ ok: boolean }> {
    return this.http.post<any>(this.base + "ckg/app_token.php", { ...this.user, aksi: "putus", id });
  }

  /** Keputusan atas perbedaan clenic vs ASIK: timpa | batal_timpa | sama */
  asikAksi(nik: string, tanggal: string, form: string, aksi: "timpa" | "batal_timpa" | "sama"): Observable<{ ok: boolean }> {
    return this.http.post<any>(this.base + "ckg/app_asik.php", { ...this.user, aksi, nik, tanggal, form });
  }

  /** Catat nomor tiket ASIK (pendaftaran dilakukan di ASIK). */
  simpanTiket(nik: string, tanggal: string, tiket: string): Observable<{ ok: boolean; id: number; tiket: string }> {
    return this.http.post<any>(this.base + "ckg/app_daftar.php", { ...this.user, aksi: "tiket", nik, tanggal, tiket });
  }

  /** Versi ekstensi CKG Bridge yang tersedia untuk diunduh (dibuat oleh ckg-bridge/paket.sh). */
  infoEkstensi(): Observable<CkgEkstensiInfo> {
    return this.http.get<CkgEkstensiInfo>("assets/ckg/ekstensi.json", { params: { t: String(Date.now()) } });
  }

  /** Masukkan pasien ke antrian pendaftaran ASIK (diisi ekstensi di form Daftar Baru ASIK). */
  antriAsik(nik: string, tanggal: string): Observable<{ ok: boolean; id: number; status: string; tiket?: string; sudah?: boolean }> {
    return this.http.post<any>(this.base + "ckg/app_daftar.php", { ...this.user, aksi: "antri", nik, tanggal });
  }

  /** Tandai manual: terdaftar (dengan nomor tiket) atau batal. */
  tandaiAsik(id: number, status: "terdaftar" | "batal", tiket?: string): Observable<{ ok: boolean }> {
    return this.http.post<any>(this.base + "ckg/app_daftar.php", { ...this.user, aksi: "tandai", id, status, tiket });
  }

  simpan(
    nik: string,
    tanggal: string,
    jawaban: { [ppm: string]: string | string[] | null }
  ): Observable<CkgSimpanResult> {
    return this.http.post<CkgSimpanResult>(this.base + "ckg/app_simpan.php", {
      ...this.user,
      nik,
      tanggal,
      jawaban,
    });
  }
}
