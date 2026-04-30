import { describe, expect, it } from 'vitest';
import {
  annotationFileNameFor,
  formatAnnotationsForAgent,
  parseAnnotationDocument,
  type PreviewAnnotation,
} from '../src/runtime/annotations';
import { buildSrcdoc } from '../src/runtime/srcdoc';

const sample: PreviewAnnotation = {
  id: 'ann-1',
  fileName: 'slides.html',
  slideIndex: 2,
  xPct: 42.1,
  yPct: 58.4,
  comment: 'Make this chart larger.',
  createdAt: 1_000,
  element: {
    tagName: 'div',
    selector: 'section.slide:nth-of-type(3) .chart-panel',
    text: 'Revenue by segment',
    className: 'chart-panel',
  },
};

describe('preview annotations', () => {
  it('uses a stable project file name for annotation storage', () => {
    expect(annotationFileNameFor('slides/final deck.html')).toBe(
      '_od-annotations/slides_final-deck.html.json',
    );
  });

  it('parses valid annotation documents and drops malformed items', () => {
    expect(
      parseAnnotationDocument(
        JSON.stringify({ version: 1, annotations: [sample, { comment: '' }] }),
      ),
    ).toEqual([sample]);
  });

  it('formats annotations as actionable agent feedback', () => {
    expect(formatAnnotationsForAgent('slides.html', [sample])).toContain(
      'Slide 3, click at 42.1% x / 58.4% y.',
    );
    expect(formatAnnotationsForAgent('slides.html', [sample])).toContain(
      'Suggested selector: section.slide:nth-of-type(3) .chart-panel',
    );
  });

  it('injects a sandbox-safe annotation bridge into HTML previews', () => {
    expect(buildSrcdoc('<main>Preview</main>')).toContain('od:annotation-click');
  });

  it('keeps injected deck and annotation scripts syntactically valid together', () => {
    const doc = buildSrcdoc(
      '<section class="slide active">One</section><section class="slide">Two</section>',
      { deck: true },
    );
    expect(doc).toContain('od:annotation-click');
    expect(doc).toContain('od:slide-state');
    for (const script of doc.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
      expect(() => new Function(script[1])).not.toThrow();
    }
  });
});
