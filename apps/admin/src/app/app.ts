import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  // <jost-header> is defined by the header app at runtime, not known to this build
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <!-- The site header, a web element that index.html loads from /components/header/ -->
    <jost-header></jost-header>
    <main class="content">
      <router-outlet />
    </main>
  `,
  styleUrl: './app.scss',
})
export class App {}
