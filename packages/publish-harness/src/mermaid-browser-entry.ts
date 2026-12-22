import mermaid from 'mermaid';

(globalThis as unknown as { mermaid: typeof mermaid }).mermaid = mermaid;
