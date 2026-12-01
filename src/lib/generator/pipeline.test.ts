import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mock the database boundary BEFORE importing the pipeline. This proves the
// pipeline's template selection never performs an unbounded template + section
// load (a real corpus here holds ~1953 templates with 100KB-500KB sections),
// and lets us run the full generation chain with no external services.
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  projectUpdate: vi.fn(),
  templateFindMany: vi.fn(),
  templateSectionFindMany: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    project: {
      findUnique: mocks.projectFindUnique,
      update: mocks.projectUpdate,
    },
    template: {
      findMany: mocks.templateFindMany,
    },
    templateSection: {
      findMany: mocks.templateSectionFindMany,
    },
  },
  default: {},
}));

import { GenerationPipeline, type PipelineOptions } from './pipeline';
import { AIContentEngine } from '../elementor/schemas';

const OPTIONS: PipelineOptions = {
  projectId: 'proj-1',
  businessData: {
    businessName: 'Acme Co',
    industry: 'Technology',
    description: 'Sells widgets',
    stylePreset: 'modern',
  },
};

const TEMPLATE_CORPUS = [
  { id: 't-hero', name: 'Hero Template', category: 'hero', industry: 'Technology', style: 'modern', compatibilityScore: 80 },
  { id: 't-about', name: 'About Template', category: 'about', industry: 'Technology', style: 'modern', compatibilityScore: 70 },
  { id: 't-services', name: 'Services Template', category: 'services', industry: 'Technology', style: 'modern', compatibilityScore: 75 },
  { id: 't-contact', name: 'Contact Template', category: 'contact', industry: 'Technology', style: 'modern', compatibilityScore: 60 },
];

/** A valid single-section Elementor tree with the widget types the pipeline fills. */
const SECTION_CONTENT = [
  {
    id: 'col-1',
    elType: 'column',
    elements: [
      { id: 'w-heading', elType: 'widget', widgetType: 'heading', settings: { heading: 'Placeholder' } },
      { id: 'w-text', elType: 'widget', widgetType: 'text-editor', settings: { editor: '<p>Placeholder</p>' } },
    ],
  },
];

function makePipeline(): GenerationPipeline {
  return new GenerationPipeline('test-key');
}

describe('GenerationPipeline template selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.projectFindUnique.mockResolvedValue({
      id: 'proj-1',
      createdAt: new Date(),
      updatedAt: new Date(),
      checkpointData: null,
      status: 'DRAFT',
      elementorData: null,
      generatedContent: null,
    });
    mocks.projectUpdate.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'proj-1', ...data })
    );
  });

  it('loads metadata-only candidates when no template is selected (no unbounded section load)', async () => {
    mocks.templateFindMany.mockResolvedValue(TEMPLATE_CORPUS);
    mocks.templateSectionFindMany.mockResolvedValue([{ id: 'sec-1', order: 0, content: SECTION_CONTENT }]);

    const pipeline = makePipeline();
    await pipeline.initialize('proj-1');
    await (pipeline as unknown as { stepSelectTemplates: (o: PipelineOptions) => Promise<void> })
      .stepSelectTemplates(OPTIONS);

    const findManyArgs = mocks.templateFindMany.mock.calls[0][0];
    // The regression: the old code hydrated every section's full content for
    // the whole corpus. The candidate query must never include sections.
    expect(findManyArgs).not.toHaveProperty('include');
    expect(findManyArgs).toHaveProperty('select');
    // Sections (with content) are loaded lazily only for the matched templates.
    expect(mocks.templateSectionFindMany).toHaveBeenCalled();
    const sectionCalls = mocks.templateSectionFindMany.mock.calls.map((c: unknown[]) =>
      (c[0] as { where: { templateId: string } }).where.templateId
    );
    expect(sectionCalls.length).toBeGreaterThan(0);
    // Section loads are lazy per-template for the matched candidates only -
    // the candidate query itself must never hydrate section content.
    for (const id of sectionCalls) {
      expect(TEMPLATE_CORPUS.some(t => t.id === id)).toBe(true);
    }
  });

  it('filters to the explicit selected templates when provided', async () => {
    mocks.templateFindMany.mockResolvedValue([TEMPLATE_CORPUS[0]]);
    mocks.templateSectionFindMany.mockResolvedValue([{ id: 'sec-1', order: 0, content: SECTION_CONTENT }]);

    const pipeline = makePipeline();
    await pipeline.initialize('proj-1');
    await (pipeline as unknown as { stepSelectTemplates: (o: PipelineOptions) => Promise<void> })
      .stepSelectTemplates({ ...OPTIONS, selectedTemplates: ['t-hero'] });

    const findManyArgs = mocks.templateFindMany.mock.calls[0][0];
    expect(findManyArgs).not.toHaveProperty('include');
    expect(findManyArgs.where).toEqual({ id: { in: ['t-hero'] } });
    // Sections are still lazy-loaded for the selected template only.
    expect(mocks.templateSectionFindMany.mock.calls[0][0]).toEqual({
      where: { templateId: 't-hero' },
      orderBy: { order: 'asc' },
    });
  });
});

describe('GenerationPipeline end-to-end (mocked DB, no secrets)', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    const dbState: Record<string, unknown> = {
      id: 'proj-1',
      createdAt: new Date(),
      updatedAt: new Date(),
      checkpointData: null,
      status: 'DRAFT',
      elementorData: null,
      generatedContent: null,
    };
    // Mirror a real DB: update mutates the row that findUnique later reads.
    mocks.projectFindUnique.mockImplementation(() => Promise.resolve(dbState));
    mocks.projectUpdate.mockImplementation(({ data }: { data: Record<string, unknown> }) => {
      Object.assign(dbState, data);
      return Promise.resolve(dbState);
    });
  });

  it('runs the full pipeline successfully with a metadata-only template selection', async () => {
    mocks.templateFindMany.mockResolvedValue(TEMPLATE_CORPUS);
    mocks.templateSectionFindMany.mockResolvedValue([{ id: 'sec-1', order: 0, content: SECTION_CONTENT }]);

    // Stub only the AI provider boundary - the rest of the chain (assembly,
    // validation, rendering) runs against the real production modules.
    vi.spyOn(AIContentEngine.prototype, 'generateHomepageContent').mockResolvedValue({
      success: true,
      data: {
        hero: { heading: 'Hero', subheading: 'Sub', ctaText: 'CTA' },
        about: { heading: 'About', paragraphs: ['Paragraph text long enough for the schema.'] },
        services: [{ title: 'Service', description: 'Service description text for the schema.' }],
      },
    });

    const pipeline = makePipeline();
    await pipeline.initialize('proj-1');
    const result = await pipeline.run(OPTIONS);

    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.completedSteps).toContain('READY_FOR_PUBLISH');
    expect(result.previewUrl).toBeTruthy();

    // The candidate query stayed metadata-only even at run time.
    expect(mocks.templateFindMany.mock.calls[0][0]).not.toHaveProperty('include');
  });
});