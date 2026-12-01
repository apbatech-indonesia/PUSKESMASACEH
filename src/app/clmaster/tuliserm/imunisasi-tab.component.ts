import { Component, ComponentFactoryResolver, OnInit, ViewChild, ViewContainerRef } from "@angular/core";
import { TulisImunisasiComponent } from "src/app/satusehat/satusehat-imunisasi/form/tulis-imunisasi.component";

/**
 * Tab "Imunisasi (SATUSEHAT)" di CPPT pasien.
 * Memuat form imunisasi yang sudah ada (tulis-imunisasi) secara dinamis. Form itu membaca
 * :notrans dari rute — rute CPPT memakai nama parameter yang sama, jadi pasiennya otomatis cocok.
 */
@Component({
  selector: "app-imunisasi-tab",
  template: "<ng-container #wadah></ng-container>",
})
export class ImunisasiTabComponent implements OnInit {
  @ViewChild("wadah", { read: ViewContainerRef, static: true }) wadah!: ViewContainerRef;

  constructor(private cfr: ComponentFactoryResolver) {}

  ngOnInit(): void {
    const ref = this.wadah.createComponent(this.cfr.resolveComponentFactory(TulisImunisasiComponent));
    ref.instance.embed = true;
  }
}
