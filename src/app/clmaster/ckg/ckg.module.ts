import { NgModule } from "@angular/core";
import { RouterModule, Routes } from "@angular/router";
import { CkgComponent } from "./ckg.component";
import { CkgSharedModule } from "./ckg-shared.module";

const routes: Routes = [{ path: "", component: CkgComponent, data: { title: "CKG" } }];

@NgModule({
  imports: [CkgSharedModule, RouterModule.forChild(routes)],
})
export class CkgModule {}
