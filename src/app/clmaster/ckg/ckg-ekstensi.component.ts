import { Component, OnDestroy, OnInit } from "@angular/core";
import { CkgEkstensiInfo, CkgService } from "./ckg.service";

/** Bandingkan versi "a.b.c": negatif kalau a < b. */
export function bandingVersi(a: string, b: string): number {
  const pa = String(a || "0").split(".").map((x) => parseInt(x, 10) || 0);
  const pb = String(b || "0").split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/**
 * Halaman petunjuk pemasangan & unduhan ekstensi Chrome "CKG Bridge".
 * File zip ikut ter-deploy bersama FE (src/assets/ckg, dibuat oleh ckg-bridge/paket.sh),
 * jadi setiap puskesmas mengunduh dari aplikasinya sendiri.
 */
@Component({
  selector: "app-ckg-ekstensi",
  templateUrl: "./ckg-ekstensi.component.html",
  styleUrls: ["./ckg-ekstensi.component.css"],
})
export class CkgEkstensiComponent implements OnInit, OnDestroy {
  info: CkgEkstensiInfo | null = null;
  gagalInfo = false;
  /** null = sedang dicek; "" = tidak terdeteksi */
  terpasang: string | null = null;
  terhubung = false;
  disalin = "";
  private cekBerkala: any;

  constructor(private ckg: CkgService) {}

  ngOnInit(): void {
    this.ckg.infoEkstensi().subscribe({
      next: (i) => (this.info = i),
      error: () => (this.gagalInfo = true),
    });
    this.cekTerpasang();
    // Setelah pengguna memasang/reload ekstensi lalu kembali ke tab ini, status ikut diperbarui
    this.cekBerkala = setInterval(() => {
      if (document.visibilityState === "visible") this.cekTerpasang();
    }, 4000);
  }

  ngOnDestroy(): void {
    clearInterval(this.cekBerkala);
  }

  get linkUnduh(): string {
    return this.info ? `assets/ckg/${this.info.file}?v=${encodeURIComponent(this.info.versi)}` : "";
  }

  get ukuranKb(): string {
    return this.info ? Math.max(1, Math.round(this.info.ukuran / 1024)) + " KB" : "";
  }

  get perluUpdate(): boolean {
    return !!this.info && !!this.terpasang && bandingVersi(this.terpasang, this.info.versi) < 0;
  }

  get sudahTerbaru(): boolean {
    return !!this.info && !!this.terpasang && bandingVersi(this.terpasang, this.info.versi) >= 0;
  }

  /** Tanya ekstensi lewat window.postMessage (dijawab clenic-bridge.js milik ekstensi). */
  cekTerpasang(): void {
    const id = Math.random().toString(36).slice(2);
    const onMsg = (ev: MessageEvent) => {
      const m = ev.data;
      if (ev.source !== window || !m || m.src !== "ckg-bridge-ext" || m.id !== id) return;
      window.removeEventListener("message", onMsg);
      clearTimeout(t);
      this.terpasang = m.versi || "?";
      this.terhubung = !!m.terhubung;
    };
    const t = setTimeout(() => {
      window.removeEventListener("message", onMsg);
      this.terpasang = "";
      this.terhubung = false;
    }, 1500);
    window.addEventListener("message", onMsg);
    window.postMessage({ src: "clenic-ckg", id, cmd: "ping" }, location.origin);
  }

  salin(teks: string): void {
    const selesai = () => {
      this.disalin = teks;
      setTimeout(() => (this.disalin = ""), 2000);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(teks).then(selesai, () => this.salinLama(teks, selesai));
    } else {
      this.salinLama(teks, selesai);
    }
  }

  private salinLama(teks: string, selesai: () => void): void {
    const ta = document.createElement("textarea");
    ta.value = teks;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      selesai();
    } finally {
      ta.remove();
    }
  }
}
