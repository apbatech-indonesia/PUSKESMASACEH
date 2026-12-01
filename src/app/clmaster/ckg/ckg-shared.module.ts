import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { NgbDropdownModule } from "@ng-bootstrap/ng-bootstrap";
import { CkgComponent } from "./ckg.component";

/**
 * Modul bersama komponen CKG (tanpa routing), supaya <app-ckg> bisa dipakai di halaman lain,
 * mis. tab "CKG (ASIK)" di CPPT pasien (tuliserm).
 */
@NgModule({
  imports: [CommonModule, FormsModule, NgbDropdownModule],
  declarations: [CkgComponent],
  exports: [CkgComponent],
})
export class CkgSharedModule {}
