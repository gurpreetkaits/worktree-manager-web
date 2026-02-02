'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/components/ui/resizable';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface LocalDomain {
  url: string;
  source: string;
  type: 'dev' | 'preview' | 'custom';
}

interface Worktree {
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
  linkedTo?: string;
  createdAt?: string;
  localDomains: LocalDomain[];
}

interface FileEntry {
  path: string;
  name: string;
  isDir: boolean;
}

interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
  isGitRepo: boolean;
}

export default function Home() {
  const [repoPath, setRepoPath] = useState('');
  const [isHydrated, setIsHydrated] = useState(false);
  const [worktrees, setWorktrees] = useState<Worktree[]>([]);
  const [selectedWorktree, setSelectedWorktree] = useState<Worktree | null>(null);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [dirContents, setDirContents] = useState<Map<string, FileEntry[]>>(new Map());
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [originalContent, setOriginalContent] = useState('');
  const [isModified, setIsModified] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'modified' | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // File search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ path: string; name: string; relativePath: string }>>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Worktree search state
  const [worktreeSearchQuery, setWorktreeSearchQuery] = useState('');

  // Dialog states
  const [browseDialogOpen, setBrowseDialogOpen] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [lockDialogOpen, setLockDialogOpen] = useState(false);

  // Form states
  const [newBranch, setNewBranch] = useState('');
  const [newWorktreePath, setNewWorktreePath] = useState('');
  const [createNewBranch, setCreateNewBranch] = useState(false);
  const [baseBranch, setBaseBranch] = useState('');
  const [branchSearchQuery, setBranchSearchQuery] = useState('');
  const [defaultWorktreePath, setDefaultWorktreePath] = useState('');
  const [browseForWorktreePath, setBrowseForWorktreePath] = useState(false);
  const [movePath, setMovePath] = useState('');
  const [lockReason, setLockReason] = useState('');
  const [actionWorktree, setActionWorktree] = useState<Worktree | null>(null);

  // Browse state
  const [browsePath, setBrowsePath] = useState('');
  const [browseEntries, setBrowseEntries] = useState<DirEntry[]>([]);
  const [browseParent, setBrowseParent] = useState('');
  const [browseIsGitRepo, setBrowseIsGitRepo] = useState(false);

  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Search files
  const searchFiles = useCallback(async (query: string) => {
    if (!selectedWorktree || !query.trim()) {
      setSearchResults([]);
      setShowSearchResults(false);
      return;
    }
    setIsSearching(true);
    try {
      const res = await fetch(
        `/api/search?path=${encodeURIComponent(selectedWorktree.path)}&q=${encodeURIComponent(query)}`
      );
      const data = await res.json();
      setSearchResults(data.files || []);
      setShowSearchResults(true);
    } catch (err) {
      console.error('Search failed:', err);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [selectedWorktree]);

  // Debounced search
  useEffect(() => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    if (searchQuery.trim()) {
      searchTimeoutRef.current = setTimeout(() => {
        searchFiles(searchQuery);
      }, 300);
    } else {
      setSearchResults([]);
      setShowSearchResults(false);
    }
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, [searchQuery, searchFiles]);

  // Load worktrees
  const loadWorktrees = useCallback(async () => {
    if (!repoPath) return;
    try {
      const res = await fetch(`/api/worktrees?repoPath=${encodeURIComponent(repoPath)}`);
      const data = await res.json();
      if (data.error) {
        setError(data.error);
      } else {
        setWorktrees(data.worktrees);
        setError(null);
      }
    } catch (err) {
      setError(String(err));
    }
  }, [repoPath]);

  // Load branches
  const loadBranches = useCallback(async () => {
    if (!repoPath) return;
    try {
      const res = await fetch(`/api/branches?repoPath=${encodeURIComponent(repoPath)}`);
      const data = await res.json();
      if (!data.error) {
        setBranches(data.branches);
      }
    } catch (err) {
      console.error('Failed to load branches:', err);
    }
  }, [repoPath]);

  // Load directory contents
  const loadDirectory = useCallback(async (dirPath: string) => {
    try {
      const res = await fetch(`/api/files?path=${encodeURIComponent(dirPath)}`);
      const data = await res.json();
      if (!data.error) {
        return data.files as FileEntry[];
      }
    } catch (err) {
      console.error('Failed to load directory:', err);
    }
    return [];
  }, []);

  // Load file content
  const loadFile = useCallback(async (filePath: string) => {
    try {
      const res = await fetch(`/api/files?file=${encodeURIComponent(filePath)}`);
      const data = await res.json();
      if (!data.error) {
        setEditorContent(data.content);
        setOriginalContent(data.content);
        setSelectedFile(filePath);
        setIsModified(false);
        setSaveStatus(null);
      }
    } catch (err) {
      console.error('Failed to load file:', err);
    }
  }, []);

  // Save file
  const saveFile = useCallback(async () => {
    if (!selectedFile || !isModified) return;
    setSaveStatus('saving');
    try {
      const res = await fetch('/api/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: selectedFile, content: editorContent }),
      });
      const data = await res.json();
      if (data.success) {
        setOriginalContent(editorContent);
        setIsModified(false);
        setSaveStatus('saved');
        setTimeout(() => setSaveStatus(null), 2000);
      }
    } catch (err) {
      console.error('Failed to save file:', err);
    }
  }, [selectedFile, editorContent, isModified]);

  // Browse directories
  const loadBrowsePath = useCallback(async (path?: string) => {
    try {
      const url = path ? `/api/browse?path=${encodeURIComponent(path)}` : '/api/browse';
      const res = await fetch(url);
      const data = await res.json();
      if (!data.error) {
        setBrowsePath(data.currentPath);
        setBrowseEntries(data.entries);
        setBrowseParent(data.parentPath);
        setBrowseIsGitRepo(data.isGitRepo);
      }
    } catch (err) {
      console.error('Failed to browse:', err);
    }
  }, []);

  // Worktree actions
  const worktreeAction = useCallback(async (action: string, params: Record<string, string> = {}) => {
    try {
      const res = await fetch('/api/worktrees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoPath, action, ...params }),
      });
      const data = await res.json();
      if (data.error) {
        setError(data.error);
      } else {
        setWorktrees(data.worktrees);
        setSuccessMessage(`Action "${action}" completed successfully`);
        setTimeout(() => setSuccessMessage(null), 3000);
      }
      return data;
    } catch (err) {
      setError(String(err));
      return { error: String(err) };
    }
  }, [repoPath]);

  // Auto-save on content change
  useEffect(() => {
    if (isModified) {
      setSaveStatus('modified');
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = setTimeout(() => {
        saveFile();
      }, 1000);
    }
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [editorContent, isModified, saveFile]);

  // Load repo and default worktree path from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem('worktree-manager-repo');
    if (saved) {
      setRepoPath(saved);
    }
    const savedDefaultPath = localStorage.getItem('worktree-manager-default-path');
    if (savedDefaultPath) {
      setDefaultWorktreePath(savedDefaultPath);
    }
    setIsHydrated(true);
  }, []);

  // Save default worktree path to localStorage
  useEffect(() => {
    if (defaultWorktreePath) {
      localStorage.setItem('worktree-manager-default-path', defaultWorktreePath);
    }
  }, [defaultWorktreePath]);

  // Save repo to localStorage and load worktrees when repo changes
  useEffect(() => {
    if (repoPath) {
      localStorage.setItem('worktree-manager-repo', repoPath);
      loadWorktrees();
      loadBranches();
    }
  }, [repoPath, loadWorktrees, loadBranches]);

  // Load files when worktree is selected
  useEffect(() => {
    if (selectedWorktree) {
      loadDirectory(selectedWorktree.path).then(setFiles);
      setExpandedDirs(new Set());
      setDirContents(new Map());
      setSelectedFile(null);
      setEditorContent('');
      setOriginalContent('');
      setIsModified(false);
      setSaveStatus(null);
      setSearchQuery('');
      setSearchResults([]);
      setShowSearchResults(false);
    }
  }, [selectedWorktree, loadDirectory]);

  // Open browse dialog
  const openBrowseDialog = () => {
    loadBrowsePath();
    setBrowseDialogOpen(true);
  };

  const selectRepo = () => {
    setRepoPath(browsePath);
    setBrowseDialogOpen(false);
    setSelectedWorktree(null);
    setFiles([]);
  };

  const toggleDir = async (dirPath: string) => {
    const newExpanded = new Set(expandedDirs);
    if (newExpanded.has(dirPath)) {
      newExpanded.delete(dirPath);
    } else {
      newExpanded.add(dirPath);
      if (!dirContents.has(dirPath)) {
        const contents = await loadDirectory(dirPath);
        setDirContents(new Map(dirContents).set(dirPath, contents));
      }
    }
    setExpandedDirs(newExpanded);
  };

  const handleCreateWorktree = async () => {
    if (!newBranch || !newWorktreePath) return;
    const action = createNewBranch ? 'create-new-branch' : 'create';
    const params: Record<string, string> = { branch: newBranch, targetPath: newWorktreePath };
    if (createNewBranch && baseBranch) {
      params.baseBranch = baseBranch;
    }
    const result = await worktreeAction(action, params);
    if (!result.error) {
      setCreateDialogOpen(false);
      setNewBranch('');
      setNewWorktreePath('');
      setCreateNewBranch(false);
      setBaseBranch('');
      setBranchSearchQuery('');
      await loadWorktrees();
    }
  };

  // Auto-fill worktree path when branch changes
  useEffect(() => {
    if (newBranch && defaultWorktreePath) {
      const branchName = newBranch.replace(/\//g, '-');
      setNewWorktreePath(`${defaultWorktreePath}/${branchName}`);
    }
  }, [newBranch, defaultWorktreePath]);

  const handleDeleteWorktree = async (worktree: Worktree) => {
    if (worktree.isMain) {
      setError('Cannot delete main worktree');
      return;
    }
    if (!confirm(`Delete worktree "${worktree.name}"?`)) return;
    const result = await worktreeAction('delete', { worktreePath: worktree.path });
    if (!result.error) {
      if (selectedWorktree?.path === worktree.path) {
        setSelectedWorktree(null);
        setFiles([]);
      }
      // Refresh the list to ensure UI is updated
      await loadWorktrees();
    }
  };

  const handleMoveWorktree = async () => {
    if (!actionWorktree || !movePath) return;
    const result = await worktreeAction('move', { worktreePath: actionWorktree.path, newPath: movePath });
    if (!result.error) {
      setMoveDialogOpen(false);
      setMovePath('');
      setActionWorktree(null);
      await loadWorktrees();
    }
  };

  const handleLockWorktree = async () => {
    if (!actionWorktree) return;
    const result = await worktreeAction('lock', { worktreePath: actionWorktree.path, reason: lockReason });
    if (!result.error) {
      setLockDialogOpen(false);
      setLockReason('');
      setActionWorktree(null);
      await loadWorktrees();
    }
  };

  const handleUnlockWorktree = async (worktree: Worktree) => {
    const result = await worktreeAction('unlock', { worktreePath: worktree.path });
    if (!result.error) {
      await loadWorktrees();
    }
  };

  const handleRepairWorktree = async (worktree?: Worktree) => {
    if (worktree) {
      await worktreeAction('repair', { worktreePath: worktree.path });
    } else {
      await worktreeAction('repair');
    }
    await loadWorktrees();
  };

  const handlePrune = async () => {
    const result = await worktreeAction('prune');
    if (!result.error) {
      await loadWorktrees();
    }
  };

  const renderFileTree = (entries: FileEntry[], depth: number = 0) => {
    return entries.map((entry) => (
      <div key={entry.path}>
        <div
          className={`flex items-center gap-2 px-2 py-1 cursor-pointer hover:bg-accent rounded-sm ${
            selectedFile === entry.path ? 'bg-accent' : ''
          }`}
          style={{ paddingLeft: `${depth * 16 + 8}px` }}
          onClick={() => {
            if (entry.isDir) {
              toggleDir(entry.path);
            } else {
              loadFile(entry.path);
            }
          }}
        >
          <span className="text-muted-foreground">
            {entry.isDir ? (expandedDirs.has(entry.path) ? '📂' : '📁') : '📄'}
          </span>
          <span className="text-sm truncate">{entry.name}</span>
        </div>
        {entry.isDir && expandedDirs.has(entry.path) && dirContents.has(entry.path) && (
          <div>{renderFileTree(dirContents.get(entry.path)!, depth + 1)}</div>
        )}
      </div>
    ));
  };

  return (
    <TooltipProvider delayDuration={300}>
    <div className="h-screen flex flex-col bg-background">
      {/* Header */}
      <div className="border-b p-4 flex items-center gap-4">
        <h1 className="text-xl font-semibold">Worktree Manager</h1>
        <Button onClick={openBrowseDialog} variant="outline">
          Open Repository
        </Button>
        {repoPath && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-sm text-muted-foreground truncate max-w-md cursor-help">
                {repoPath}
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-lg">
              <p className="font-mono text-xs break-all">{repoPath}</p>
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {error && (
        <div className="bg-destructive/10 text-destructive px-4 py-2 text-sm flex items-center justify-between">
          <span>{error}</span>
          <button className="underline" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {successMessage && (
        <div className="bg-green-500/10 text-green-600 px-4 py-2 text-sm">
          {successMessage}
        </div>
      )}

      {/* Browse Dialog */}
      <Dialog open={browseDialogOpen} onOpenChange={setBrowseDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh]">
          <DialogHeader>
            <DialogTitle>Select Git Repository</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Input
                value={browsePath}
                onChange={(e) => setBrowsePath(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadBrowsePath(browsePath)}
                placeholder="Enter path..."
              />
              <Button onClick={() => loadBrowsePath(browsePath)} variant="outline">
                Go
              </Button>
            </div>
            {browseIsGitRepo && (
              <div className="flex items-center justify-between p-3 bg-green-500/10 rounded-md">
                <span className="text-green-600 font-medium">This is a Git repository</span>
                <Button onClick={selectRepo} size="sm">
                  Select This Repository
                </Button>
              </div>
            )}
            <ScrollArea className="h-[400px] border rounded-md">
              <div className="p-2">
                {browsePath !== browseParent && (
                  <div
                    className="flex items-center gap-2 px-2 py-2 cursor-pointer hover:bg-accent rounded-sm"
                    onClick={() => loadBrowsePath(browseParent)}
                  >
                    <span>📁</span>
                    <span className="text-sm">..</span>
                  </div>
                )}
                {browseEntries.map((entry) => (
                  <div
                    key={entry.path}
                    className={`flex items-center gap-2 px-2 py-2 cursor-pointer hover:bg-accent rounded-sm ${
                      entry.isGitRepo ? 'bg-green-500/5' : ''
                    }`}
                    onClick={() => loadBrowsePath(entry.path)}
                  >
                    <span>{entry.isGitRepo ? '📦' : '📁'}</span>
                    <span className="text-sm flex-1">{entry.name}</span>
                    {entry.isGitRepo && (
                      <span className="text-xs text-green-600 bg-green-500/10 px-2 py-0.5 rounded">
                        git
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        </DialogContent>
      </Dialog>

      {/* Create Worktree Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={(open) => {
        setCreateDialogOpen(open);
        if (!open) {
          setBranchSearchQuery('');
          setBrowseForWorktreePath(false);
        }
      }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Worktree</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Create new branch toggle */}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="createNewBranch"
                checked={createNewBranch}
                onChange={(e) => {
                  setCreateNewBranch(e.target.checked);
                  setNewBranch('');
                  setBranchSearchQuery('');
                }}
                className="rounded"
              />
              <Label htmlFor="createNewBranch">Create new branch</Label>
            </div>

            {createNewBranch ? (
              <>
                {/* New branch name */}
                <div className="space-y-2">
                  <Label>New Branch Name</Label>
                  <Input
                    placeholder="feature/my-branch"
                    value={newBranch}
                    onChange={(e) => setNewBranch(e.target.value)}
                  />
                </div>
                {/* Base branch selection */}
                <div className="space-y-2">
                  <Label>Base Branch (create from)</Label>
                  <Input
                    placeholder="Search branches..."
                    value={branchSearchQuery}
                    onChange={(e) => setBranchSearchQuery(e.target.value)}
                    className="mb-2"
                  />
                  <div className="max-h-32 overflow-y-auto border rounded-md">
                    {branches
                      .filter(b => !branchSearchQuery || b.toLowerCase().includes(branchSearchQuery.toLowerCase()))
                      .map((b) => (
                        <div
                          key={b}
                          className={`px-3 py-1.5 cursor-pointer text-sm hover:bg-accent ${baseBranch === b ? 'bg-primary/10 text-primary' : ''}`}
                          onClick={() => setBaseBranch(b)}
                        >
                          {b}
                          {(b === 'main' || b === 'master') && (
                            <span className="ml-2 text-[10px] text-muted-foreground">(default)</span>
                          )}
                        </div>
                      ))}
                    {branches.filter(b => !branchSearchQuery || b.toLowerCase().includes(branchSearchQuery.toLowerCase())).length === 0 && (
                      <div className="px-3 py-2 text-sm text-muted-foreground">No branches found</div>
                    )}
                  </div>
                  {baseBranch && (
                    <div className="text-xs text-muted-foreground">
                      Creating from: <span className="font-medium">{baseBranch}</span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Existing branch selection */
              <div className="space-y-2">
                <Label>Branch</Label>
                <Input
                  placeholder="Search branches..."
                  value={branchSearchQuery}
                  onChange={(e) => setBranchSearchQuery(e.target.value)}
                  className="mb-2"
                />
                <div className="max-h-40 overflow-y-auto border rounded-md">
                  {branches
                    .filter(b => !branchSearchQuery || b.toLowerCase().includes(branchSearchQuery.toLowerCase()))
                    .map((b) => (
                      <div
                        key={b}
                        className={`px-3 py-1.5 cursor-pointer text-sm hover:bg-accent ${newBranch === b ? 'bg-primary/10 text-primary' : ''}`}
                        onClick={() => setNewBranch(b)}
                      >
                        {b}
                      </div>
                    ))}
                  {branches.filter(b => !branchSearchQuery || b.toLowerCase().includes(branchSearchQuery.toLowerCase())).length === 0 && (
                    <div className="px-3 py-2 text-sm text-muted-foreground">No branches found</div>
                  )}
                </div>
                {newBranch && (
                  <div className="text-xs text-muted-foreground">
                    Selected: <span className="font-medium">{newBranch}</span>
                  </div>
                )}
              </div>
            )}

            {/* Default worktree path setting */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Default Worktree Location</Label>
                {defaultWorktreePath && (
                  <button
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => setDefaultWorktreePath('')}
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder="Set default path for worktrees..."
                  value={defaultWorktreePath}
                  onChange={(e) => setDefaultWorktreePath(e.target.value)}
                  className="flex-1"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setBrowseForWorktreePath(true);
                    loadBrowsePath(defaultWorktreePath || undefined);
                  }}
                >
                  Browse
                </Button>
              </div>
              {defaultWorktreePath && (
                <p className="text-[11px] text-muted-foreground">
                  Worktrees will be created in this folder with branch name as subfolder
                </p>
              )}
            </div>

            {/* Worktree path */}
            <div className="space-y-2">
              <Label>Worktree Path</Label>
              <div className="flex gap-2">
                <Input
                  placeholder="/path/to/worktree"
                  value={newWorktreePath}
                  onChange={(e) => setNewWorktreePath(e.target.value)}
                  className="flex-1"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setBrowseForWorktreePath(true);
                    loadBrowsePath(newWorktreePath || defaultWorktreePath || undefined);
                  }}
                >
                  Browse
                </Button>
              </div>
            </div>

            <Button
              onClick={handleCreateWorktree}
              className="w-full"
              disabled={!newBranch || !newWorktreePath}
            >
              Create Worktree
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Browse for Worktree Path Dialog */}
      <Dialog open={browseForWorktreePath} onOpenChange={setBrowseForWorktreePath}>
        <DialogContent className="max-w-2xl max-h-[80vh]">
          <DialogHeader>
            <DialogTitle>Select Folder for Worktree</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Input
                value={browsePath}
                onChange={(e) => setBrowsePath(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadBrowsePath(browsePath)}
                placeholder="Enter path..."
              />
              <Button onClick={() => loadBrowsePath(browsePath)} variant="outline">
                Go
              </Button>
            </div>
            <ScrollArea className="h-[350px] border rounded-md">
              <div className="p-2">
                {browsePath !== browseParent && (
                  <div
                    className="flex items-center gap-2 px-2 py-2 cursor-pointer hover:bg-accent rounded-sm"
                    onClick={() => loadBrowsePath(browseParent)}
                  >
                    <span>📁</span>
                    <span className="text-sm">..</span>
                  </div>
                )}
                {browseEntries.filter(e => e.isDir).map((entry) => (
                  <div
                    key={entry.path}
                    className="flex items-center gap-2 px-2 py-2 cursor-pointer hover:bg-accent rounded-sm"
                    onClick={() => loadBrowsePath(entry.path)}
                  >
                    <span>📁</span>
                    <span className="text-sm flex-1">{entry.name}</span>
                  </div>
                ))}
              </div>
            </ScrollArea>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setDefaultWorktreePath(browsePath);
                  setBrowseForWorktreePath(false);
                }}
              >
                Set as Default Location
              </Button>
              <Button
                className="flex-1"
                onClick={() => {
                  setNewWorktreePath(browsePath);
                  setBrowseForWorktreePath(false);
                }}
              >
                Select This Folder
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Move Worktree Dialog */}
      <Dialog open={moveDialogOpen} onOpenChange={setMoveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move Worktree</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="text-sm text-muted-foreground">
              Moving: {actionWorktree?.name}
            </div>
            <div className="space-y-2">
              <Label>New Path</Label>
              <Input
                placeholder="/new/path/to/worktree"
                value={movePath}
                onChange={(e) => setMovePath(e.target.value)}
              />
            </div>
            <Button onClick={handleMoveWorktree} className="w-full">
              Move Worktree
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Lock Worktree Dialog */}
      <Dialog open={lockDialogOpen} onOpenChange={setLockDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lock Worktree</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="text-sm text-muted-foreground">
              Locking: {actionWorktree?.name}
            </div>
            <div className="space-y-2">
              <Label>Reason (optional)</Label>
              <Input
                placeholder="e.g., Work in progress, do not delete"
                value={lockReason}
                onChange={(e) => setLockReason(e.target.value)}
              />
            </div>
            <Button onClick={handleLockWorktree} className="w-full">
              Lock Worktree
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Main content */}
      <ResizablePanelGroup direction="horizontal" className="flex-1">
        {/* Sidebar - Worktrees */}
        <ResizablePanel defaultSize={25} minSize={20}>
          <div className="h-full flex flex-col overflow-hidden">
            <div className="p-3 border-b space-y-2 flex-shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="font-medium text-sm">Worktrees ({worktrees.length})</h2>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setCreateDialogOpen(true)}
                    disabled={!repoPath}
                    title="Create worktree"
                  >
                    +
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" disabled={!repoPath}>
                        ⋯
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={handlePrune}>
                        Prune Stale
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleRepairWorktree()}>
                        Repair All
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={loadWorktrees}>
                        Refresh
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
              {repoPath && (
                <Input
                  placeholder="Search worktrees..."
                  value={worktreeSearchQuery}
                  onChange={(e) => setWorktreeSearchQuery(e.target.value)}
                  className="h-8 text-sm"
                />
              )}
            </div>
            <div className="flex-1 overflow-y-auto">
              <div className="p-2 space-y-2">
                {worktrees
                  .filter((wt) => {
                    if (!worktreeSearchQuery.trim()) return true;
                    const q = worktreeSearchQuery.toLowerCase();
                    return (
                      wt.name.toLowerCase().includes(q) ||
                      wt.branch.toLowerCase().includes(q) ||
                      wt.path.toLowerCase().includes(q)
                    );
                  })
                  .map((wt) => (
                  <div
                    key={wt.path}
                    className={`group border rounded p-2.5 cursor-pointer transition-all ${
                      selectedWorktree?.path === wt.path
                        ? 'border-primary bg-primary/5'
                        : 'hover:border-muted-foreground/30'
                    }`}
                    onClick={() => setSelectedWorktree(wt)}
                  >
                    {/* Row 1: Name + Health + Tags + Actions */}
                    <div className="flex items-center gap-2">
                      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${wt.isHealthy ? 'bg-green-500' : 'bg-red-500'}`} />
                      <span className="font-medium text-sm truncate flex-1">{wt.name}</span>
                      {wt.isMain && <span className="text-[9px] bg-blue-500/10 text-blue-600 px-1 rounded">main</span>}
                      {wt.isLocked && <span className="text-[9px] bg-red-500/10 text-red-500 px-1 rounded">locked</span>}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground p-0.5 rounded transition-opacity"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                              <path d="M3 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm6.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm6.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"/>
                            </svg>
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {!wt.isMain && (
                            <>
                              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setActionWorktree(wt); setMoveDialogOpen(true); }}>Move</DropdownMenuItem>
                              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); wt.isLocked ? handleUnlockWorktree(wt) : (setActionWorktree(wt), setLockDialogOpen(true)); }}>
                                {wt.isLocked ? 'Unlock' : 'Lock'}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          )}
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleRepairWorktree(wt); }}>Repair</DropdownMenuItem>
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(wt.path); }}>Copy Path</DropdownMenuItem>
                          {!wt.isMain && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" onClick={(e) => { e.stopPropagation(); handleDeleteWorktree(wt); }}>Delete</DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {/* Row 2: Branch + Path */}
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground">
                      <span className="truncate">{wt.branch}</span>
                      <span className="text-muted-foreground/40">•</span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="truncate font-mono text-muted-foreground/50 cursor-help">{wt.path.split('/').slice(-2).join('/')}</span>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="max-w-md">
                          <p className="font-mono text-xs break-all">{wt.path}</p>
                        </TooltipContent>
                      </Tooltip>
                    </div>

                    {/* Row 3: Local Domains */}
                    {wt.localDomains && wt.localDomains.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {wt.localDomains.slice(0, 3).map((domain, idx) => (
                          <Tooltip key={idx}>
                            <TooltipTrigger asChild>
                              <a
                                href={domain.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] bg-green-500/10 text-green-600 px-1.5 py-0.5 rounded hover:bg-green-500/20 transition-colors"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {domain.url.replace('http://', '').replace('https://', '')}
                              </a>
                            </TooltipTrigger>
                            <TooltipContent side="right">
                              <p className="text-xs">{domain.source}</p>
                            </TooltipContent>
                          </Tooltip>
                        ))}
                        {wt.localDomains.length > 3 && (
                          <span className="text-[10px] text-muted-foreground">+{wt.localDomains.length - 3}</span>
                        )}
                      </div>
                    )}

                    {/* Row 4: Linked + Created (compact) */}
                    {(wt.linkedTo || wt.createdAt) && (
                      <div className="flex items-center gap-2 mt-1.5 text-[10px] text-muted-foreground/50">
                        {wt.linkedTo && !wt.isMain && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="truncate cursor-help">→ {wt.linkedTo.split('/').slice(-2).join('/')}</span>
                            </TooltipTrigger>
                            <TooltipContent side="right" className="max-w-md">
                              <p className="font-mono text-xs break-all">{wt.linkedTo}</p>
                            </TooltipContent>
                          </Tooltip>
                        )}
                        {wt.createdAt && (
                          <span className="truncate">
                            {new Date(wt.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' })}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                {worktrees.length > 0 && worktreeSearchQuery && worktrees.filter((wt) => {
                  const q = worktreeSearchQuery.toLowerCase();
                  return wt.name.toLowerCase().includes(q) || wt.branch.toLowerCase().includes(q) || wt.path.toLowerCase().includes(q);
                }).length === 0 && (
                  <div className="text-sm text-muted-foreground text-center py-8">
                    No match for "{worktreeSearchQuery}"
                  </div>
                )}
                {worktrees.length === 0 && repoPath && (
                  <div className="text-sm text-muted-foreground text-center py-8">No worktrees found</div>
                )}
                {!repoPath && (
                  <div className="text-sm text-muted-foreground text-center py-8">Open a repository to start</div>
                )}
              </div>
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* File Panel */}
        <ResizablePanel defaultSize={25} minSize={15}>
          <div className="h-full flex flex-col border-x">
            <div className="p-3 border-b space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-medium text-sm">
                  {selectedWorktree ? selectedWorktree.name : 'Files'}
                </h2>
                {showSearchResults && (
                  <button
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                      setShowSearchResults(false);
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
              {selectedWorktree && (
                <div className="relative">
                  <Input
                    placeholder="Search files..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-8 text-sm"
                  />
                  {isSearching && (
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      ...
                    </span>
                  )}
                </div>
              )}
            </div>
            <ScrollArea className="flex-1">
              <div className="p-2">
                {showSearchResults ? (
                  searchResults.length > 0 ? (
                    <div className="space-y-1">
                      <div className="text-xs text-muted-foreground px-2 py-1">
                        {searchResults.length} result{searchResults.length !== 1 ? 's' : ''}
                      </div>
                      {searchResults.map((file) => (
                        <div
                          key={file.path}
                          className={`flex flex-col px-2 py-1.5 cursor-pointer hover:bg-accent rounded-sm ${
                            selectedFile === file.path ? 'bg-accent' : ''
                          }`}
                          onClick={() => loadFile(file.path)}
                        >
                          <span className="text-sm truncate">{file.name}</span>
                          <span className="text-xs text-muted-foreground truncate">
                            {file.relativePath}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-muted-foreground p-2">
                      No files found matching "{searchQuery}"
                    </div>
                  )
                ) : files.length > 0 ? (
                  renderFileTree(files)
                ) : selectedWorktree ? (
                  <div className="text-sm text-muted-foreground p-2">
                    No files found
                  </div>
                ) : (
                  <div className="text-sm text-muted-foreground p-2">
                    Select a worktree to view files
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* Editor Panel */}
        <ResizablePanel defaultSize={55} minSize={30}>
          <div className="h-full flex flex-col">
            <div className="p-3 border-b flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <h2 className="font-medium text-sm truncate">
                  {selectedFile ? selectedFile.split('/').pop() : 'Editor'}
                </h2>
                {selectedFile && (
                  <div className="text-xs text-muted-foreground truncate">
                    {selectedFile}
                  </div>
                )}
              </div>
              {saveStatus && (
                <span
                  className={`text-xs px-2 py-1 rounded ml-2 ${
                    saveStatus === 'saved'
                      ? 'bg-green-500/20 text-green-500'
                      : saveStatus === 'saving'
                      ? 'bg-blue-500/20 text-blue-500'
                      : 'bg-yellow-500/20 text-yellow-500'
                  }`}
                >
                  {saveStatus === 'saved'
                    ? 'Saved!'
                    : saveStatus === 'saving'
                    ? 'Saving...'
                    : 'Modified'}
                </span>
              )}
            </div>
            <div className="flex-1 p-2">
              {selectedFile ? (
                <textarea
                  className="w-full h-full bg-muted/50 p-4 font-mono text-sm rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-ring"
                  value={editorContent}
                  onChange={(e) => {
                    setEditorContent(e.target.value);
                    setIsModified(e.target.value !== originalContent);
                  }}
                  spellCheck={false}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                  Select a file to edit
                </div>
              )}
            </div>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
    </TooltipProvider>
  );
}
