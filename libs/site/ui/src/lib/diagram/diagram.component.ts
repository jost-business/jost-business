import { Component, computed, input } from '@angular/core';
import { type Diagram, DIAGRAM_WIDTH, type DiagramLine } from '@jost/site/content';

/**
 * A diagram drawn as SVG in the page: sharp at any size, in the site's own
 * colours and in the prerendered HTML. To screen readers it is one picture
 * with a description, not a heap of loose words.
 */
@Component({
  selector: 'jost-diagram',
  template: `
    @let picture = diagram();
    <figure>
      <svg role="img" [attr.aria-label]="picture.alt" [attr.viewBox]="viewBox()">
        @for (line of lines(); track $index) {
          <polyline [class.dashed]="line.dashed" [attr.points]="line.path" />
          @if (line.head; as head) {
            <path class="head" d="M0 0L-9 -5V5Z" [attr.transform]="head" />
          }
        }
        @for (box of picture.boxes; track $index) {
          <g [class]="box.kind ?? 'plain'">
            <rect rx="7" [attr.x]="box.x" [attr.y]="box.y" [attr.width]="box.width" [attr.height]="box.height" />
            <text class="title" [attr.x]="box.x + box.width / 2" [attr.y]="box.y + box.height / 2 + (box.text ? -4 : 5)">{{ box.title }}</text>
            @if (box.text; as text) {
              <text [attr.x]="box.x + box.width / 2" [attr.y]="box.y + box.height / 2 + 14">{{ text }}</text>
            }
          </g>
        }
        @for (label of picture.labels; track $index) {
          <text class="label" [class]="label.align ?? 'middle'" [attr.x]="label.x" [attr.y]="label.y">{{ label.text }}</text>
        }
      </svg>
      <figcaption>{{ picture.caption }}</figcaption>
    </figure>
  `,
  styleUrl: './diagram.component.scss',
})
export class DiagramComponent {
  readonly diagram = input.required<Diagram>();

  protected readonly viewBox = computed(() => `0 0 ${DIAGRAM_WIDTH} ${this.diagram().height}`);

  protected readonly lines = computed(() =>
    this.diagram().lines.map(line => ({ dashed: line.dashed ?? false, path: line.points.map(point => point.join(',')).join(' '), head: headOf(line) })),
  );
}

/**
 * Where the arrow's head goes and which way it points. Not an SVG marker: it
 * is found by its id, and two diagrams on a page would have the same one.
 */
function headOf({ arrow, points }: DiagramLine): string | null {
  if (!arrow) return null;
  const [[fromX, fromY], [x, y]] = points.slice(-2);
  const angle = (Math.atan2(y - fromY, x - fromX) * 180) / Math.PI;
  return `translate(${x} ${y}) rotate(${angle})`;
}
