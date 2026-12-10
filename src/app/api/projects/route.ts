import { validLogo } from '@/lib/brand/logo';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createServerSupabaseClient } from '@/lib/database/server-supabase';
import { requireUser } from '@/lib/auth/server';
import { canCreateProject } from '@/lib/usage/store';

interface ErrorResponse {
  error: string;
  message?: string;
  code?: string;
  details?: unknown;
}

export async function GET(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    
    // Get authenticated user from session
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    
    console.log('GET /api/projects - Auth check:', { 
      hasUser: !!user, 
      userId: user?.id,
      authError: authError?.message 
    });
    
    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Please sign in to view your projects', code: 'AUTH_REQUIRED' },
        { status: 401 }
      );
    }

    // Find our user record
    const appUser = await prisma.user.findUnique({
      where: { supabaseId: user.id },
    });

    if (!appUser) {
      return NextResponse.json({ projects: [] });
    }

    // Fetch user's projects
    const projects = await prisma.project.findMany({
      where: { userId: appUser.id },
      orderBy: { createdAt: 'desc' },
      include: {
        assets: true,
      },
    });

    return NextResponse.json({ projects });
  } catch (error) {
    console.error('Error fetching projects:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
    return NextResponse.json(
      { error: 'Failed to fetch projects', message: errorMessage, code: 'FETCH_ERROR' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  let userId: string | null = null;
  let appUserId: string | null = null;
  
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;
    const user = auth.authUser;
    const appUser = auth.appUser;
    userId = user.id;

    appUserId = appUser.id;
    const room = await canCreateProject({ id: appUser.id, isAdmin: auth.isAdmin });
    if (!room.ok) return NextResponse.json({ error: room.message, code: 'limit' }, { status: 429 });

    // Validate required fields
    const body = await request.json();
    const { 
      businessName, 
      industry, 
      description,
      templateId,
      kitId,
      templateSource,
      stylePreset,
      brandColors,
      businessInfo,
      services,
      mainService,
      contact,
      socialLinks,
      website,
      fonts,
      contentPreferences,
      websiteFeatures,
      designPreferences,
    } = body;

    // Detailed validation
    if (!businessName || typeof businessName !== 'string' || businessName.trim() === '') {
      const response: ErrorResponse = {
        error: 'Validation error',
        message: 'Business name is required and cannot be empty',
        code: 'VALIDATION_ERROR',
        details: { field: 'businessName', value: businessName },
      };
      return NextResponse.json(response, { status: 400 });
    }

    // Validate businessInfo if provided
    let parsedBusinessInfo = null;
    if (businessInfo) {
      if (typeof businessInfo === 'string') {
        try {
          parsedBusinessInfo = JSON.parse(businessInfo);
        } catch {
          const response: ErrorResponse = {
            error: 'Validation error',
            message: 'Invalid businessInfo format - must be valid JSON',
            code: 'VALIDATION_ERROR',
          };
          return NextResponse.json(response, { status: 400 });
        }
      } else {
        parsedBusinessInfo = businessInfo;
      }
    }

    // Validate brandColors if provided
    let parsedBrandColors = null;
    if (brandColors) {
      if (typeof brandColors === 'string') {
        try {
          parsedBrandColors = JSON.parse(brandColors);
        } catch {
          const response: ErrorResponse = {
            error: 'Validation error',
            message: 'Invalid brandColors format - must be valid JSON',
            code: 'VALIDATION_ERROR',
          };
          return NextResponse.json(response, { status: 400 });
        }
      } else {
        parsedBrandColors = brandColors;
      }
    }

    // Keep only ids that exist; a kit may be given by its slug (older library links).
    let templateRef: string | null = null;
    let kitRef: string | null = null;
    if (typeof templateId === 'string' && templateId) {
      const t = await prisma.template.findUnique({ where: { id: templateId }, select: { id: true, kitId: true } });
      if (t) { templateRef = t.id; kitRef = t.kitId; } else console.warn(`Template ${templateId} not found, proceeding without template`);
    }
    if (typeof kitId === 'string' && kitId) {
      const k = await prisma.templateKit.findFirst({ where: { OR: [{ id: kitId }, { slug: kitId }] }, select: { id: true } });
      if (k) kitRef = k.id;
    }

    // Validate templateSource if provided
    const validTemplateSources = ['template', 'kit'];
    if (templateSource && !validTemplateSources.includes(templateSource)) {
      const response: ErrorResponse = {
        error: 'Validation error',
        message: 'Invalid templateSource. Must be "template" or "kit"',
        code: 'VALIDATION_ERROR',
      };
      return NextResponse.json(response, { status: 400 });
    }

    console.log(`Creating project for user ${appUserId}:`, {
      businessName: businessName.trim(),
      industry,
      hasTemplate: !!templateId,
      hasKit: !!kitId,
      templateSource,
      hasBrandColors: !!parsedBrandColors,
    });

    // Create project
    const project = await prisma.project.create({
      data: {
        userId: appUser.id,
        businessName: businessName.trim(),
        industry: industry?.trim() || null,
        description: description?.trim() || null,
        status: 'DRAFT',
        templateId: templateRef,
        kitId: kitRef,
        templateSource: templateSource || null,
        stylePreset: stylePreset?.trim() || null,
        brandColors: parsedBrandColors,
        logo: validLogo(body?.logo) ?? null,
        // Everything the New Project form collects is kept, so generation can use it.
        businessInfo: {
          ...(parsedBusinessInfo && typeof parsedBusinessInfo === 'object' ? parsedBusinessInfo : {}),
          ...(Array.isArray(services) ? { services: services.filter((x: unknown) => typeof x === 'string').slice(0, 30) } : {}),
          ...(typeof mainService === 'string' && mainService.trim() ? { mainService: mainService.trim() } : {}),
          ...(contact && typeof contact === 'object' ? { contact } : {}),
          ...(socialLinks && typeof socialLinks === 'object' ? { socialLinks } : {}),
          ...(typeof website === 'string' && website.trim() ? { website: website.trim() } : {}),
          ...(fonts && typeof fonts === 'object' ? { fonts } : {}),
          ...(contentPreferences && typeof contentPreferences === 'object' ? { contentPreferences } : {}),
          ...(websiteFeatures && typeof websiteFeatures === 'object' ? { websiteFeatures } : {}),
          ...(designPreferences && typeof designPreferences === 'object' ? { designPreferences } : {}),
        },
      },
    });

    console.log(`Project created successfully: ${project.id}`);
    return NextResponse.json({ 
      project,
      message: 'Project created successfully',
    }, { status: 201 });
    
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
    const errorCode = error instanceof Error ? error.name : 'UNKNOWN_ERROR';
    const errorStack = error instanceof Error ? error.stack : undefined;
    
    console.error('Error creating project:', {
      error: errorMessage,
      code: errorCode,
      stack: errorStack,
      userId,
      appUserId,
    });

    // Check if it's a Prisma connection error
    const isPrismaInitError = errorCode === 'PrismaClientInitializationError' || 
      errorMessage.includes('connection') || 
      errorMessage.includes('ECONNREFUSED') ||
      errorMessage.includes('timeout') ||
      errorStack?.includes('PrismaClientInitializationError');
    
    // Handle specific Prisma errors
    if (isPrismaInitError) {
      const response: ErrorResponse = {
        error: 'Database connection error',
        message: `Unable to connect to the database: ${errorMessage}`,
        code: 'DB_CONNECTION_ERROR',
      };
      return NextResponse.json(response, { status: 503 });
    }

    if (errorCode === 'PrismaClientKnownRequestError') {
      const prismaError = error as { code?: string; meta?: { target?: string[] } };
      if (prismaError.code === 'P2002') {
        const response: ErrorResponse = {
          error: 'Duplicate entry',
          message: 'A project with this name already exists for your account',
          code: 'DUPLICATE_ERROR',
        };
        return NextResponse.json(response, { status: 409 });
      }
    }

    // Generic error - show the actual message
    const response: ErrorResponse = {
      error: 'Failed to create project',
      message: errorMessage,
      code: 'CREATE_ERROR',
    };
    return NextResponse.json(response, { status: 500 });
  }
}
