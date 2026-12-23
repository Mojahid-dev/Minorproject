import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { del } from "@vercel/blob";
import { getFileExtension, validateResourceFile } from "@/lib/resource-validation";
import { headers } from "next/headers";
import { NextResponse } from "next/server";

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const resources = await prisma.resource.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
      status: true,
      textExtractionStatus: true,
      pageCount: true,
      organizationStatus: true,
      organizationNote: true,
      studyYearId: true,
      semesterId: true,
      subjectId: true,
      chapterId: true,
      tags: true,
      awaitingOrganizationInput: true,
      studyYear: { select: { id: true, label: true } },
      semester: { select: { id: true, name: true } },
      subject: { select: { id: true, name: true } },
      chapter: { select: { id: true, name: true } },
      createdAt: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({ resources });
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body.name !== "string" || typeof body.size !== "number" || typeof body.type !== "string" || typeof body.checksum !== "string") {
    return NextResponse.json({ error: "Invalid resource metadata." }, { status: 400 });
  }

  if (!/^[a-f0-9]{64}$/i.test(body.checksum)) {
    return NextResponse.json({ error: "Invalid file checksum." }, { status: 400 });
  }

  const validationError = validateResourceFile(body);
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

  const existingResource = await prisma.resource.findUnique({
    where: { userId_checksum: { userId: session.user.id, checksum: body.checksum } },
    select: { id: true },
  });
  if (existingResource) {
    return NextResponse.json({ error: "This exact file is already in your library." }, { status: 409 });
  }

  const extension = getFileExtension(body.name);
  const safeFileName = body.name.replace(/[^a-zA-Z0-9._-]/g, "-");
  const resourceId = crypto.randomUUID();
  const storageKey = `resources/${session.user.id}/${resourceId}/${safeFileName}`;

  const resource = await prisma.resource.create({
    data: {
      id: resourceId,
      userId: session.user.id,
      originalName: body.name,
      mimeType: body.type || "application/octet-stream",
      extension,
      sizeBytes: body.size,
      checksum: body.checksum,
      storageKey,
      status: "PENDING",
      awaitingOrganizationInput: true,
    },
  });

  return NextResponse.json({ resource }, { status: 201 });
}

const BLOB_DELETE_BATCH = 100;

/**
 * Deletes every file in the signed-in student's library: first from Vercel Blob, then the rows
 * (and extracted text) from the database. Blobs go first on purpose: if storage fails nothing in
 * the database is touched, so the student can simply retry and never ends up with orphaned files.
 */
export async function DELETE(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body || body.confirm !== true)
    return NextResponse.json({ error: "Please confirm that you want to delete all files." }, { status: 400 });

  const userId = session.user.id;
  try {
    const resources = await prisma.resource.findMany({ where: { userId }, select: { id: true, storageKey: true } });
    if (resources.length === 0) return NextResponse.json({ success: true, deleted: 0 });

    const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
    if (!blobToken) return NextResponse.json({ error: "Vercel Blob is not configured." }, { status: 503 });

    const keys = resources.map((resource) => resource.storageKey);
    for (let i = 0; i < keys.length; i += BLOB_DELETE_BATCH) {
      await del(keys.slice(i, i + BLOB_DELETE_BATCH), { token: blobToken });
    }

    // Only rows we just cleared from storage are removed, so a file uploaded mid-delete survives.
    const removed = await prisma.resource.deleteMany({ where: { userId, id: { in: resources.map((resource) => resource.id) } } });
    return NextResponse.json({ success: true, deleted: removed.count });
  } catch (error) {
    console.error("Unable to delete all resources:", error);
    return NextResponse.json(
      { error: "Unable to finish deleting your files. Nothing was lost, please retry." },
      { status: 500 },
    );
  }
}
