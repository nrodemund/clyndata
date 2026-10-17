// Monaco setup for the Item Studio. Loaded lazily (the studio route is its own
// chunk) and bundled locally: no CDN, so it works in isolated environments.
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/languages/features/json/json.worker?worker';
import TsWorker from 'monaco-editor/languages/features/typescript/ts.worker?worker';
import { api } from '@/api/client';

let ready: Promise<typeof monaco> | null = null;

/** URI of the item document model; the item JSON schema is bound to it. */
export const ITEM_MODEL_URI = 'inmemory://clyndata/item.json';

export function loadMonaco(): Promise<typeof monaco> {
  ready ??= (async () => {
    (self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
      getWorker(_id: string, label: string) {
        if (label === 'json') return new JsonWorker();
        if (label === 'typescript' || label === 'javascript') return new TsWorker();
        return new EditorWorker();
      },
    };

    // Item JSON: validation and completion from the backend's schema.
    const schema = await api.schema('item').catch(() => null);
    monaco.json.jsonDefaults.setDiagnosticsOptions({
      validate: true,
      allowComments: false,
      enableSchemaRequest: false,
      schemas: schema ? [{ uri: 'https://clyndata.org/schemas/item.schema.json', fileMatch: [ITEM_MODEL_URI, '*.item.json'], schema }] : [],
    });

    // Item code is a function body: `data` and `ctx` are in scope and it returns a value.
    monaco.typescript.javascriptDefaults.setDiagnosticsOptions({
      noSemanticValidation: false,
      noSyntaxValidation: false,
      diagnosticCodesToIgnore: [1108 /* return outside of function */],
    });
    monaco.typescript.javascriptDefaults.setCompilerOptions({
      target: monaco.typescript.ScriptTarget.ES2020,
      allowNonTsExtensions: true,
      checkJs: false,
      lib: ["es2020"],
    });
    monaco.typescript.javascriptDefaults.addExtraLib(
      `/** Input of the transform: the item value so far (e.g. [[time, value], ...] for time series). */
declare const data: any;
/** Bound parameters and the granted, narrowed context (server transforms). */
declare const ctx: { params: Record<string, unknown>; context: Record<string, unknown> };`,
      'inmemory://clyndata/item-code.d.ts',
    );
    return monaco;
  })();
  return ready;
}

export type Monaco = typeof monaco;
