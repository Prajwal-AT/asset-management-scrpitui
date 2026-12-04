import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./components/wizard/wizard').then((m) => m.Wizard),
  },
  { path: '**', redirectTo: '' },
];
