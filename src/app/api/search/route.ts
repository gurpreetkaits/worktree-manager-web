import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const worktreePath = searchParams.get('path');
  const query = searchParams.get('q');

  if (!worktreePath || !query) {
    return NextResponse.json({ error: 'path and q parameters are required' }, { status: 400 });
  }

  try {
    // Use find command to search for files matching the query
    // -type f: only files
    // -iname: case-insensitive name match
    // Exclude common directories
    const { stdout } = await execAsync(
      `find "${worktreePath}" -type f -iname "*${query}*" \
        -not -path "*/node_modules/*" \
        -not -path "*/.git/*" \
        -not -path "*/dist/*" \
        -not -path "*/build/*" \
        -not -path "*/__pycache__/*" \
        -not -path "*/target/*" \
        -not -path "*/.next/*" \
        2>/dev/null | head -100`,
      { cwd: worktreePath, maxBuffer: 1024 * 1024 }
    );

    const files = stdout
      .split('\n')
      .filter(f => f.trim())
      .map(f => ({
        path: f,
        name: f.split('/').pop() || f,
        relativePath: f.replace(worktreePath + '/', ''),
      }));

    return NextResponse.json({ files });
  } catch (error) {
    // If find returns no results, it might error - return empty array
    return NextResponse.json({ files: [] });
  }
}
