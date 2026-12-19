import { Component, input, output } from '@angular/core';

/**
 * The meanings offered for a card the user heard, to pick one (ADR 0016).
 * Once picked, the right one shows in green and a wrong pick in red, and
 * none can be picked again; revealed, the right one shows without a pick. Keys 1–4 are the page's to handle; the buttons
 * name them.
 */
@Component({
  selector: 'jost-answer-choices',
  templateUrl: './answer-choices.component.html',
  styleUrl: './answer-choices.component.scss',
})
export class AnswerChoicesComponent {
  readonly choices = input.required<readonly string[]>();
  /** The right meaning, one of the choices. */
  readonly answer = input.required<string>();
  /** The meaning picked; null until then. */
  readonly chosen = input<string | null>(null);
  /** Shows the right meaning without a pick, as for a question that was skipped. */
  readonly revealed = input(false);

  readonly picked = output<string>();
}
