import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const repoPath = searchParams.get('repoPath');

  if (!repoPath) {
    return NextResponse.json({ error: 'repoPath is required' }, { status: 400 });
  }

  try {
    const { stdout } = await execAsync('git branch -a --format="%(refname:short)"', {
      cwd: repoPath,
    });

    const branches = stdout
      .split('\n')
      .map(b => b.trim())
      .filter(b => b && !b.includes('HEAD'));

    return NextResponse.json({ branches });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
