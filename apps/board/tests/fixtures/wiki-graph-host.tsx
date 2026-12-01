import { createRoot } from 'react-dom/client';
import { WikiBoardPage } from '../../src/wiki/index';

/**
 * The browser host for `wiki-graph-navigation.e2e.test.ts` (0480 AC1).
 *
 * It mounts the REAL reader component with React from this checkout, so the E2E drives production
 * code. It exists as a committed fixture rather than a temp file because Bun resolves `react` /
 * `react-dom` from the importing file's directory — a temp entry outside the repo cannot.
 */
const root = createRoot(document.getElementById('root') as HTMLElement);
root.render(<WikiBoardPage />);
