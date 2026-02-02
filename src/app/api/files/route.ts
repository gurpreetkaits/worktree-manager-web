import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';

export interface FileEntry {
  path: string;
  name: string;
  isDir: boolean;
}

async function listDirectory(dirPath: string): Promise<FileEntry[]> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const files: FileEntry[] = [];

    for (const entry of entries) {
      // Skip hidden files and common ignored directories
      if (entry.name.startsWith('.') ||
          entry.name === 'node_modules' ||
          entry.name === 'target' ||
          entry.name === '__pycache__' ||
          entry.name === 'dist' ||
          entry.name === 'build') {
        continue;
      }

      files.push({
        path: path.join(dirPath, entry.name),
        name: entry.name,
        isDir: entry.isDirectory(),
      });
    }

    // Sort: directories first, then files, alphabetically
    files.sort((a, b) => {
      if (a.isDir && !b.isDir) return -1;
      if (!a.isDir && b.isDir) return 1;
      return a.name.localeCompare(b.name);
    });

    return files;
  } catch (error) {
    console.error('Error listing directory:', error);
    return [];
  }
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const dirPath = searchParams.get('path');
  const filePath = searchParams.get('file');

  if (filePath) {
    // Read file content
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      return NextResponse.json({ content });
    } catch (error) {
      return NextResponse.json({ error: String(error) }, { status: 500 });
    }
  }

  if (dirPath) {
    // List directory
    const files = await listDirectory(dirPath);
    return NextResponse.json({ files });
  }

  return NextResponse.json({ error: 'path or file parameter required' }, { status: 400 });
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const { filePath, content } = body;

  if (!filePath || content === undefined) {
    return NextResponse.json({ error: 'filePath and content are required' }, { status: 400 });
  }

  try {
    await fs.writeFile(filePath, content, 'utf-8');
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
