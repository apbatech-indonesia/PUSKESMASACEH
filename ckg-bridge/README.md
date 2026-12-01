# CKG Bridge — Sistem Klinik → ASIK (Sehat IndonesiaKu)

Tujuan: nakes **input sekali** di sistem klinik, lalu form CKG di ASIK
**terisi otomatis**. Nakes tetap memeriksa dan klik **Kirim** sendiri.

## 1. Temuan dari ASIK (27 Nov 2026)

| Bagian | Temuan |
|---|---|
| Aplikasi utama | `sehatindonesiaku.kemkes.go.id` (Nuxt). API internal `/api/pkg/ssi/*`, butuh login nakes. |
| Form pemeriksaan | Setiap layanan dibuka di `form.kemkes.go.id/v2/skrining-form/<id-terenkripsi>?...&tanggalPemeriksaan=YYYY-MM-DD` |
| Mesin form | **SurveyJS** (class `sd-*`). Tiap pertanyaan punya atribut `data-name` = **kode PPM** |
| Kode jawaban | Pilihan (radio/checkbox) bernilai **kode PPV** |
| Transport data | Request/response dienkripsi (`ciphertext`), jadi **tidak bisa** dikirim langsung lewat API dari server |
| Jumlah layanan (contoh laki-laki 50 th) | 8 form Pemeriksaan Mandiri + 23 form Pelayanan Nakes |

Kesimpulan: kunci integrasi adalah **kode PPM/PPV**. Kode ini tetap,
sedangkan tampilan form bisa berubah. Sistem klinik cukup menyimpan hasil
dengan kode PPM. Ekstensi browser lalu mengisi form berdasarkan `data-name`.

### Contoh kode yang sudah terbaca

| Form | Kode PPM | Pertanyaan | Tipe | Pilihan (PPV) |
|---|---|---|---|---|
| Demografi Dewasa Laki-Laki | PPM00000172 | Status Perkawinan | radio | PPV00000337 Belum Menikah · PPV00000338 Menikah · PPV00000339 Cerai Mati · PPV00000340 Cerai Hidup |
| Demografi Dewasa Laki-Laki | PPM00000299 | Penyandang disabilitas? | radio | PPV00000561 Non disabilitas · PPV00000562 Penyandang disabilitas |
| Gizi (BB-TB-LP) Laki-laki | PPM00000248 | Berat Badan (kg) | number | – |
| Gizi (BB-TB-LP) Laki-laki | PPM00000086 | Tinggi Badan (cm) | number | – |
| Gizi (BB-TB-LP) Laki-laki | PPM00000202 | Lingkar Perut (cm) | number | – |

Kode untuk form lain **tidak perlu dicatat manual**. Ekstensi punya mode
**"Rekam struktur form"**: setiap kali nakes membuka sebuah form, daftar PPM/PPV
form itu dikirim ke sistem klinik (endpoint `POST /ckg/master`). Setelah
beberapa hari dipakai, tabel master akan lengkap dengan sendirinya.

Daftar layanan nakes yang terlihat (laki-laki ≥40 th): X-Ray TB, Pemeriksaan TB,
Telinga & Mata, Kadar CO, Kusta, Frambusia, Skabies, Lanjutan Kanker Usus,
Gizi, Tekanan Darah, Gula Darah, Karies & Gigi Hilang, Periodontal, Hepatitis,
Fibrosis/Sirosis Hati, Fungsi Ginjal, Kerusakan Ginjal, POCT Lipid, PPOK (PUMA),
Kanker Paru, EKG, HIV, Sifilis. Daftarnya berbeda menurut umur dan jenis kelamin.

## 2. Arsitektur

```
 Sistem Klinik (input sekali)
   ├── modul pemeriksaan biasa (BB, TB, TD, GDS, lab…) ──┐
   ├── modul CKG (kuesioner sesuai master PPM)           │ mapping field → PPM
   │                                                     ▼
   │                                         tabel ckg_hasil (nik, tgl, ppm, nilai)
   ├── kirim FHIR ke SATUSEHAT (tetap, wajib)
   └── REST API /ckg/*  ◄──── Ekstensi Chrome di PC nakes
                                   │ baca NIK di halaman detail ASIK
                                   │ buka form → isi field by data-name (PPM)
                                   ▼
                            nakes cek → klik "Kirim" (manual)
```

## 3. Tabel di sistem klinik (usulan)

```sql
CREATE TABLE ckg_parameter (          -- master pertanyaan (diisi otomatis oleh ekstensi)
  ppm_code    VARCHAR(20) PRIMARY KEY,
  judul       TEXT,
  tipe        VARCHAR(20),            -- number | text | radio | checkbox | dropdown | ...
  form_nama   TEXT,
  updated_at  TIMESTAMP
);

CREATE TABLE ckg_pilihan (            -- master jawaban
  ppv_code    VARCHAR(20) PRIMARY KEY,
  ppm_code    VARCHAR(20) REFERENCES ckg_parameter(ppm_code),
  label       TEXT
);

CREATE TABLE ckg_mapping_field (      -- field klinik yang sudah ada → PPM
  field_klinik VARCHAR(50),           -- mis. 'vital.berat_badan'
  ppm_code     VARCHAR(20),
  PRIMARY KEY (field_klinik, ppm_code)
);
-- contoh: ('vital.berat_badan','PPM00000248'), ('vital.tinggi_badan','PPM00000086'),
--         ('vital.lingkar_perut','PPM00000202')

CREATE TABLE ckg_hasil (              -- jawaban per pasien per tanggal
  id          BIGSERIAL PRIMARY KEY,
  nik         CHAR(16) NOT NULL,
  tanggal     DATE NOT NULL,
  ppm_code    VARCHAR(20) NOT NULL,
  nilai       TEXT NOT NULL,          -- angka/teks, atau kode PPV, atau JSON array PPV untuk checkbox
  status_asik VARCHAR(10) DEFAULT 'belum',  -- belum | terisi | terkirim
  UNIQUE (nik, tanggal, ppm_code)
);
```

## 4. Kontrak API klinik (dipanggil ekstensi)

Semua request memakai header `Authorization: Bearer <token-petugas>`, lewat HTTPS.

| Method | Path | Fungsi |
|---|---|---|
| GET  | `/ckg/hasil.php?nik=…&tanggal=YYYY-MM-DD` | Mengembalikan `{ pasien:{norm,nama}, jawaban:{ "PPM00000248": "90", "PPM00000172": "PPV00000338", "PPMxxxx": ["PPV…","PPV…"] }, asal:{…}, cppt_tgl:{…} }` |
| POST | `/ckg/master.php` | Body `{ form, questions:[{code,title,type,choices:[{code,label}]}] }`. Upsert ke `ckg_parameter`/`ckg_pilihan` |
| POST | `/ckg/status.php` | Body `{ nik, tanggal, form, filled:[ppm…] }`. Tandai `status_asik='terisi'` |

`/ckg/hasil` mengisi jawaban dari `ckg_hasil`, lalu menambahkan nilai dari
pemeriksaan biasa lewat `ckg_mapping_field`. Dengan begitu, BB, TB, dan TD
tidak perlu diketik ulang.

## 5. Batasan dan catatan

- Ekstensi **tidak** menekan tombol Kirim. Itu tetap keputusan nakes.
- Ekstensi **tidak** menyimpan password ASIK. Ekstensi bekerja di sesi browser
  nakes yang sudah login.
- Dropdown SurveyJS belum diisi otomatis (ditandai kuning, isi manual).
  Radio, checkbox, number, dan text sudah ditangani.
- Kalau Kemenkes membuka API resmi, cukup ganti "adapter" pengirim. Tabel
  `ckg_hasil` berbasis PPM tetap terpakai.
- Konsultasikan pemakaian ekstensi ini dengan dinkes/Pusdatin setempat.
- Prototipe **belum diuji** pada form ASIK sungguhan. Uji dulu dengan peserta
  uji, dan jangan klik Kirim selama uji coba.
