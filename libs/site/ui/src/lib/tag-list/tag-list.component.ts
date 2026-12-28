import { Component, input } from '@angular/core';

/** Short words side by side, such as the technologies of a product. */
@Component({
  selector: 'jost-tag-list',
  template: `
    <ul [attr.aria-label]="label()">
      @for (tag of tags(); track tag) {
        <li>{{ tag }}</li>
      }
    </ul>
  `,
  styleUrl: './tag-list.component.scss',
})
export class TagListComponent {
  readonly tags = input.required<readonly string[]>();
  /** What the words are, for screen readers. */
  readonly label = input.required<string>();
}
