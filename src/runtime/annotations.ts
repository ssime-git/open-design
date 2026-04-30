export interface AnnotationElementTarget {
  tagName: string;
  selector?: string;
  text?: string;
  id?: string;
  className?: string;
}

export interface PreviewAnnotation {
  id: string;
  fileName: string;
  slideIndex: number | null;
  xPct: number;
  yPct: number;
  comment: string;
  createdAt: number;
  element?: AnnotationElementTarget;
}

export interface AnnotationDocument {
  version: 1;
  annotations: PreviewAnnotation[];
}

export function annotationFileNameFor(fileName: string): string {
  const safe = fileName
    .replace(/[\\/]/g, '_')
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 120) || 'file';
  return `_od-annotations/${safe}.json`;
}

export function parseAnnotationDocument(raw: string | null | undefined): PreviewAnnotation[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Partial<AnnotationDocument>;
    if (!Array.isArray(parsed.annotations)) return [];
    return parsed.annotations.filter(isPreviewAnnotation);
  } catch {
    return [];
  }
}

export function serializeAnnotationDocument(
  annotations: PreviewAnnotation[],
): string {
  const document: AnnotationDocument = {
    version: 1,
    annotations,
  };
  return JSON.stringify(document, null, 2);
}

export function formatAnnotationsForAgent(
  fileName: string,
  annotations: PreviewAnnotation[],
): string {
  const visible = annotations.filter((annotation) => annotation.comment.trim());
  const lines = [
    `Apply this visual feedback to @${fileName}.`,
    '',
    'Use the coordinates as the durable source of truth. The detected HTML element is a best-effort hint and may be stale if the file has changed.',
    '',
  ];

  visible.forEach((annotation, index) => {
    const slide =
      annotation.slideIndex === null
        ? 'Page'
        : `Slide ${annotation.slideIndex + 1}`;
    lines.push(
      `${index + 1}. ${slide}, click at ${formatPct(annotation.xPct)}% x / ${formatPct(annotation.yPct)}% y.`,
      `   User comment: ${annotation.comment.trim()}`,
    );
    if (annotation.element?.selector) {
      lines.push(`   Suggested selector: ${annotation.element.selector}`);
    }
    if (annotation.element?.tagName) {
      const tag = annotation.element.tagName.toLowerCase();
      const id = annotation.element.id ? `#${annotation.element.id}` : '';
      const className = annotation.element.className
        ? `.${annotation.element.className.trim().split(/\s+/).join('.')}`
        : '';
      lines.push(`   Detected element: <${tag}${id}${className}>`);
    }
    if (annotation.element?.text) {
      lines.push(`   Nearby text: ${annotation.element.text}`);
    }
  });

  lines.push(
    '',
    'After applying the feedback, update the HTML file in place and summarize what changed.',
  );
  return lines.join('\n');
}

function isPreviewAnnotation(value: unknown): value is PreviewAnnotation {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.fileName === 'string' &&
    (typeof record.slideIndex === 'number' || record.slideIndex === null) &&
    typeof record.xPct === 'number' &&
    typeof record.yPct === 'number' &&
    typeof record.comment === 'string' &&
    record.comment.trim().length > 0 &&
    typeof record.createdAt === 'number'
  );
}

function formatPct(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
