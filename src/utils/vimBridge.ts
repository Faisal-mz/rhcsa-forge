// Pure bridge between the Vim editor buffer and the virtual RHEL filesystem.
// Kept dependency-free so engine tests can verify the :wq write path.
import { writeFile } from '../engine/virtualSystem';
import type { RhelVM } from '../engine/virtualSystem';

/** Normalize a buffer exactly like real vim does when writing (ensure trailing newline) and persist it. Returns the content written. */
export function vimWriteToVm(vm: RhelVM, path: string, buffer: string): string {
  const content = buffer.endsWith('\n') ? buffer : buffer + '\n';
  writeFile(vm, path, content);
  return content;
}

/** ':q' semantics — E37 when the buffer has unsaved changes */
export function vimQuitBlocked(dirty: boolean): string | null {
  return dirty ? 'E37: No write since last change (add ! to override)' : null;
}

export const VIM_CHEAT: { keys: string; meaning: string }[] = [
  { keys: 'i', meaning: 'insert mode' },
  { keys: 'Esc', meaning: 'back to NORMAL' },
  { keys: 'G', meaning: 'jump to bottom' },
  { keys: 'gg', meaning: 'jump to top' },
  { keys: 'o', meaning: 'new line below' },
  { keys: 'dd', meaning: 'delete line' },
  { keys: 'u', meaning: 'undo' },
  { keys: '/pat', meaning: 'search' },
  { keys: ':wq', meaning: 'save & quit' },
  { keys: ':q!', meaning: 'quit without saving' },
];
