import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MASTER_DATA } from './schema/master-data';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  protected readonly masterCount = Object.keys(MASTER_DATA).length;
}
