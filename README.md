# docx-view-engine

DOCX parser, exporter and paginated renderer. No application UI.

- `docx-view-engine` - `parseDocx`, `exportDocx` and types. Works in the browser and in Node, no React required.
- `docx-view-engine/react` - the `DocxPages` component.

## Installation (Next.js)

```bash
npm install github:lxthxrgx/docx-view-engine
```

The package ships TypeScript source, so add this to `next.config.ts`:

```ts
transpilePackages: ['docx-view-engine'],
```

## Usage

```tsx
'use client';
import { useEffect, useState } from 'react';
import { parseDocx, type DocModel } from 'docx-view-engine';
import { DocxPages } from 'docx-view-engine/react';

export function Preview({ blob }: { blob: Blob }) {
  const [doc, setDoc] = useState<DocModel | null>(null);
  useEffect(() => {
    let alive = true;
    blob.arrayBuffer()
      .then((b) => parseDocx(new Uint8Array(b)))
      .then((d) => { if (alive) setDoc(d); });
    return () => { alive = false; };
  }, [blob]);
  return doc && <DocxPages doc={doc} />;
}
```

## Development

```bash
npm install
npm run typecheck
npm test
```
