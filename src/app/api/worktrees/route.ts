import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs/promises';

const execAsync = promisify(exec);

async function checkWorktreeHealth(wtPath: string, repoPath: string, isMain: boolean): Promise<{ isHealthy: boolean; issues: string[]; linkedTo?: string; createdAt?: string }> {
  const issues: string[] = [];
  let linkedTo: string | undefined;
  let createdAt: string | undefined;

  try {
    // Check if directory exists
    await fs.access(wtPath);
  } catch {
    issues.push('Directory does not exist');
    return { isHealthy: false, issues };
  }

  if (isMain) {
    // Main worktree is always healthy if directory exists
    return { isHealthy: true, issues: [], linkedTo: 'Main repository' };
  }

  try {
    // Check .git file in worktree
    const gitFilePath = path.join(wtPath, '.git');
    const gitFileContent = await fs.readFile(gitFilePath, 'utf-8');
    const match = gitFileContent.match(/gitdir:\s*(.+)/);
    if (match) {
      linkedTo = match[1].trim();

      // Verify the linked path exists
      try {
        await fs.access(linkedTo);
      } catch {
        issues.push('Link to main repo is broken');
      }
    } else {
      issues.push('.git file has invalid format');
    }
  } catch {
    issues.push('Missing or unreadable .git file');
  }

  // Try to get creation time from the worktree metadata
  try {
    const worktreeName = path.basename(wtPath);
    const metadataPath = path.join(repoPath, '.git', 'worktrees', worktreeName);
    const stats = await fs.stat(metadataPath);
    createdAt = stats.birthtime.toISOString();
  } catch {
    // Creation time not available
  }

  return {
    isHealthy: issues.length === 0,
    issues,
    linkedTo,
    createdAt,
  };
}

export interface LocalDomain {
  url: string;
  source: string; // e.g., "package.json", ".env", "next.config.js"
  type: 'dev' | 'preview' | 'custom';
}

export interface Worktree {
  path: string;
  name: string;
  branch: string;
  commit: string;
  isMain: boolean;
  isPrunable: boolean;
  isLocked: boolean;
  lockReason?: string;
  isHealthy: boolean;
  healthIssues: string[];
  linkedTo?: string; // Path to main repo's .git/worktrees folder
  createdAt?: string;
  localDomains: LocalDomain[];
}

async function detectLocalDomains(wtPath: string): Promise<LocalDomain[]> {
  const domains: LocalDomain[] = [];

  // Check package.json for scripts with ports
  try {
    const pkgPath = path.join(wtPath, 'package.json');
    const pkgContent = await fs.readFile(pkgPath, 'utf-8');
    const pkg = JSON.parse(pkgContent);

    if (pkg.scripts) {
      // Look for port patterns in scripts
      for (const [scriptName, scriptCmd] of Object.entries(pkg.scripts)) {
        if (typeof scriptCmd !== 'string') continue;

        // Match patterns like -p 3000, --port 3000, PORT=3000, :3000
        const portMatches = scriptCmd.match(/(?:-p\s*|--port[=\s]*)(\d+)|PORT[=:](\d+)|localhost:(\d+)/gi);
        if (portMatches) {
          for (const match of portMatches) {
            const port = match.match(/(\d+)/)?.[1];
            if (port) {
              const type = scriptName.includes('dev') ? 'dev' : scriptName.includes('preview') ? 'preview' : 'custom';
              const url = `http://localhost:${port}`;
              if (!domains.find(d => d.url === url)) {
                domains.push({ url, source: `package.json (${scriptName})`, type });
              }
            }
          }
        }
      }

      // Check for common framework defaults
      if (pkg.dependencies || pkg.devDependencies) {
        const deps = { ...pkg.dependencies, ...pkg.devDependencies };

        // Next.js default port
        if (deps.next && !domains.find(d => d.url.includes(':3000'))) {
          domains.push({ url: 'http://localhost:3000', source: 'Next.js default', type: 'dev' });
        }
        // Vite default port
        if (deps.vite && !domains.find(d => d.url.includes(':5173'))) {
          domains.push({ url: 'http://localhost:5173', source: 'Vite default', type: 'dev' });
        }
        // Create React App default port
        if (deps['react-scripts'] && !domains.find(d => d.url.includes(':3000'))) {
          domains.push({ url: 'http://localhost:3000', source: 'CRA default', type: 'dev' });
        }
        // Angular default port
        if (deps['@angular/cli'] && !domains.find(d => d.url.includes(':4200'))) {
          domains.push({ url: 'http://localhost:4200', source: 'Angular default', type: 'dev' });
        }
        // Vue CLI default port
        if (deps['@vue/cli-service'] && !domains.find(d => d.url.includes(':8080'))) {
          domains.push({ url: 'http://localhost:8080', source: 'Vue CLI default', type: 'dev' });
        }
      }
    }
  } catch {
    // No package.json or parse error
  }

  // Check .env files for PORT
  const envFiles = ['.env', '.env.local', '.env.development', '.env.development.local'];
  for (const envFile of envFiles) {
    try {
      const envPath = path.join(wtPath, envFile);
      const envContent = await fs.readFile(envPath, 'utf-8');

      // Look for PORT= or HOST= variables
      const portMatch = envContent.match(/^PORT[=:](\d+)/m);
      const hostMatch = envContent.match(/^(?:HOST|HOSTNAME|DEV_HOST)[=:](.+)/m);

      if (portMatch) {
        const url = `http://localhost:${portMatch[1]}`;
        if (!domains.find(d => d.url === url)) {
          domains.push({ url, source: envFile, type: 'dev' });
        }
      }

      if (hostMatch) {
        let host = hostMatch[1].trim();
        if (!host.startsWith('http')) {
          host = `http://${host}`;
        }
        if (!domains.find(d => d.url === host)) {
          domains.push({ url: host, source: envFile, type: 'custom' });
        }
      }
    } catch {
      // File doesn't exist
    }
  }

  // Check for custom local domains in /etc/hosts style configs
  try {
    const hostsPath = path.join(wtPath, '.hosts');
    const hostsContent = await fs.readFile(hostsPath, 'utf-8');
    const lines = hostsContent.split('\n');
    for (const line of lines) {
      const match = line.match(/^\s*127\.0\.0\.1\s+(.+)/);
      if (match) {
        const host = match[1].trim().split(/\s+/)[0];
        if (host && host !== 'localhost') {
          domains.push({ url: `http://${host}`, source: '.hosts', type: 'custom' });
        }
      }
    }
  } catch {
    // No .hosts file
  }

  return domains;
}

async function parseWorktrees(repoPath: string): Promise<Worktree[]> {
  try {
    const { stdout } = await execAsync('git worktree list --porcelain', {
      cwd: repoPath,
    });

    const worktrees: Worktree[] = [];
    const blocks = stdout.trim().split('\n\n');

    for (const block of blocks) {
      if (!block.trim()) continue;

      const lines = block.split('\n');
      let wtPath = '';
      let commit = '';
      let branch = '';
      let isPrunable = false;
      let isLocked = false;
      let lockReason = '';

      for (const line of lines) {
        if (line.startsWith('worktree ')) {
          wtPath = line.substring(9);
        } else if (line.startsWith('HEAD ')) {
          commit = line.substring(5, 12);
        } else if (line.startsWith('branch ')) {
          branch = line.substring(7).replace('refs/heads/', '');
        } else if (line === 'prunable') {
          isPrunable = true;
        } else if (line === 'detached') {
          branch = 'detached';
        } else if (line === 'locked') {
          isLocked = true;
        } else if (line.startsWith('locked ')) {
          isLocked = true;
          lockReason = line.substring(7);
        }
      }

      if (wtPath) {
        const name = path.basename(wtPath);
        const isMain = wtPath === repoPath;
        const health = await checkWorktreeHealth(wtPath, repoPath, isMain);
        const localDomains = await detectLocalDomains(wtPath);

        worktrees.push({
          path: wtPath,
          name,
          branch: branch || 'unknown',
          commit,
          isMain,
          isPrunable,
          isLocked,
          lockReason: lockReason || undefined,
          isHealthy: health.isHealthy && !isPrunable,
          healthIssues: isPrunable ? ['Worktree is prunable (directory missing or moved)'] : health.issues,
          linkedTo: health.linkedTo,
          createdAt: health.createdAt,
          localDomains,
        });
      }
    }

    return worktrees;
  } catch (error) {
    console.error('Error parsing worktrees:', error);
    return [];
  }
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const repoPath = searchParams.get('repoPath');

  if (!repoPath) {
    return NextResponse.json({ error: 'repoPath is required' }, { status: 400 });
  }

  try {
    const worktrees = await parseWorktrees(repoPath);
    return NextResponse.json({ worktrees });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const { repoPath, action, worktreePath, branch, targetPath, newPath, reason, baseBranch } = body;

  if (!repoPath) {
    return NextResponse.json({ error: 'repoPath is required' }, { status: 400 });
  }

  try {
    switch (action) {
      case 'create': {
        if (!branch || !targetPath) {
          return NextResponse.json({ error: 'branch and targetPath are required' }, { status: 400 });
        }
        await execAsync(`git worktree add "${targetPath}" "${branch}"`, { cwd: repoPath });
        break;
      }
      case 'create-new-branch': {
        if (!branch || !targetPath) {
          return NextResponse.json({ error: 'branch and targetPath are required' }, { status: 400 });
        }
        // If baseBranch provided, create new branch from that base
        const cmd = baseBranch
          ? `git worktree add -b "${branch}" "${targetPath}" "${baseBranch}"`
          : `git worktree add -b "${branch}" "${targetPath}"`;
        await execAsync(cmd, { cwd: repoPath });
        break;
      }
      case 'delete': {
        if (!worktreePath) {
          return NextResponse.json({ error: 'worktreePath is required' }, { status: 400 });
        }
        await execAsync(`git worktree remove "${worktreePath}" --force`, { cwd: repoPath });
        break;
      }
      case 'prune': {
        await execAsync('git worktree prune', { cwd: repoPath });
        break;
      }
      case 'repair': {
        if (worktreePath) {
          await execAsync(`git worktree repair "${worktreePath}"`, { cwd: repoPath });
        } else {
          await execAsync('git worktree repair', { cwd: repoPath });
        }
        break;
      }
      case 'move': {
        if (!worktreePath || !newPath) {
          return NextResponse.json({ error: 'worktreePath and newPath are required' }, { status: 400 });
        }
        await execAsync(`git worktree move "${worktreePath}" "${newPath}"`, { cwd: repoPath });
        break;
      }
      case 'lock': {
        if (!worktreePath) {
          return NextResponse.json({ error: 'worktreePath is required' }, { status: 400 });
        }
        const lockCmd = reason
          ? `git worktree lock "${worktreePath}" --reason "${reason}"`
          : `git worktree lock "${worktreePath}"`;
        await execAsync(lockCmd, { cwd: repoPath });
        break;
      }
      case 'unlock': {
        if (!worktreePath) {
          return NextResponse.json({ error: 'worktreePath is required' }, { status: 400 });
        }
        await execAsync(`git worktree unlock "${worktreePath}"`, { cwd: repoPath });
        break;
      }
      default:
        return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
    }

    const worktrees = await parseWorktrees(repoPath);
    return NextResponse.json({ worktrees, success: true });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
