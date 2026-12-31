// Entry for the vendor editor bundle (esbuild). Bundles Monaco + monaco-vim.
// Built output: app/web/vendor/editor/ (lazy-loaded by js/editor.js on first Editor open).
import * as monaco from 'monaco-editor/esm/vs/editor/editor.main.js';
import { initVimMode, VimMode } from 'monaco-vim';

export { monaco, initVimMode, VimMode };
