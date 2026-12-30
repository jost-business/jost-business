import { NgOptimizedImage } from '@angular/common';
import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type Profile, topicsOf } from '@jost/site/content';
import { PageHeadComponent, SectionComponent, TopicCardComponent } from '@jost/site/ui';

/** Who is behind the site. Parts of the profile that are not filled in are left out. */
@Component({
  selector: 'jost-about-page',
  imports: [NgOptimizedImage, PageHeadComponent, RouterLink, SectionComponent, TopicCardComponent],
  template: `
    @let me = profile();
    <jost-page-head kicker="About" [heading]="me.name" [intro]="me.claim">
      @if (me.cv) {
        <a class="on-dark strong" [href]="me.cv" download>Download CV (PDF)</a>
      }
      @if (me.linkedIn) {
        <a class="on-dark" [href]="me.linkedIn" rel="me noopener">LinkedIn</a>
      }
      @if (me.email) {
        <a class="on-dark" [href]="'mailto:' + me.email">Write to me</a>
      }
      @if (me.portrait; as portrait) {
        <img aside class="portrait" [ngSrc]="portrait.src" [alt]="portrait.alt" [width]="portrait.width" [height]="portrait.height" priority />
      }
    </jost-page-head>

    <jost-section heading="How I work">
      @for (paragraph of me.about; track paragraph) {
        <p>{{ paragraph }}</p>
      }
      <p><a routerLink="/products">See it in the products</a></p>
    </jost-section>

    <jost-section heading="Working with AI">
      <p class="lead">{{ me.ai }}</p>
      <div class="cards">
        @for (use of me.aiAtWork; track use.title) {
          <div>
            <h3>{{ use.title }}</h3>
            <p>{{ use.text }}</p>
          </div>
        }
      </div>
    </jost-section>

    <jost-section heading="How the AI is built in">
      <div class="cards">
        @for (topic of aiTopics; track topic.id) {
          <jost-topic-card [topic]="topic" />
        }
      </div>
    </jost-section>

    @if (me.career.length > 0) {
      <jost-section heading="Career">
        <ol class="decisions">
          @for (step of me.career; track step.period) {
            <li>
              <p class="problem">{{ step.period }}</p>
              <h3>{{ step.role }}, {{ step.company }}</h3>
              <p>{{ step.text }}</p>
            </li>
          }
        </ol>
      </jost-section>
    }

    <jost-section heading="Beyond code">
      <div class="cards">
        @for (hobby of me.hobbies; track hobby.name) {
          <div>
            @if (hobby.photo; as photo) {
              <img class="photo" [ngSrc]="photo.src" [alt]="photo.alt" [width]="photo.width" [height]="photo.height" />
            }
            <h3>{{ hobby.name }}</h3>
            <p>{{ hobby.text }}</p>
          </div>
        }
      </div>
    </jost-section>
  `,
  styleUrl: './pages.scss',
})
export class AboutPageComponent {
  /** From the route: the router's input binding would replace a default with undefined. */
  readonly profile = input.required<Profile>();

  protected readonly aiTopics = topicsOf({ topics: ['ai-models', 'ai-coding'] });
}
