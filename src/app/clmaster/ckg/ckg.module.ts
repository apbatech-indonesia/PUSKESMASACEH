import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { RouterModule, Routes } from "@angular/router";
import { CkgComponent } from "./ckg.component";
import { CkgEkstensiComponent } from "./ckg-ekstensi.component";
import { CkgSharedModule } from "./ckg-shared.module";

const routes: Routes = [
  { path: "", component: CkgComponent, data: { title: "CKG" } },
  { path: "ekstensi", component: CkgEkstensiComponent, data: { title: "Ekstensi CKG" } },
];

@NgModule({
  imports: [CommonModule, CkgSharedModule, RouterModule.forChild(routes)],
  declarations: [CkgEkstensiComponent],
})
export class CkgModule {}
