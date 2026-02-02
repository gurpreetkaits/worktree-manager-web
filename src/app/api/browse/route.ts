import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
  isGitRepo: boolean;
}

async function isGitRepository(dirPath: string): Promise<boolean> {
  try {
    await execAsync('git rev-parse --git-dir', { cwd: dirPath });
    return true;
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  let dirPath = searchParams.get('path') || os.homedir();

  // Expand ~ to home directory
  if (dirPath.startsWith('~')) {
    dirPath = dirPath.replace('~', os.homedir());
  }

  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const dirs: DirEntry[] = [];

    for (const entry of entries) {
      // Only show directories, skip hidden files except common ones
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') && !['..'].includes(entry.name)) continue;

      // Skip common non-useful directories
      if (['node_modules', '__pycache__', '.git', 'dist', 'build', 'target'].includes(entry.name)) {
        continue;
      }

      const fullPath = path.join(dirPath, entry.name);
      const isGitRepo = await isGitRepository(fullPath);

      dirs.push({
        name: entry.name,
        path: fullPath,
        isDir: true,
        isGitRepo,
      });
    }

    // Sort: git repos first, then alphabetically
    dirs.sort((a, b) => {
      if (a.isGitRepo && !b.isGitRepo) return -1;
      if (!a.isGitRepo && b.isGitRepo) return 1;
      return a.name.localeCompare(b.name);
    });

    // Check if current directory is a git repo
    const currentIsGitRepo = await isGitRepository(dirPath);

    return NextResponse.json({
      currentPath: dirPath,
      parentPath: path.dirname(dirPath),
      isGitRepo: currentIsGitRepo,
      entries: dirs,
    });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
